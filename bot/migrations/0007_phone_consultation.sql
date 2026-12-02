-- Временно сохраняем ссылки outbox отдельно, чтобы сохранить все уведомления
-- и пересоздать bookings с работающей проверкой внешних ключей.
CREATE TABLE consultation_migration_outbox_links AS
SELECT id, booking_id FROM outbox WHERE booking_id IS NOT NULL;

UPDATE outbox SET booking_id = NULL WHERE booking_id IS NOT NULL;

DROP TRIGGER groups_capacity_not_below_confirmed;

CREATE TABLE bookings_new (
  id TEXT PRIMARY KEY,
  public_reference TEXT NOT NULL UNIQUE,
  group_id TEXT REFERENCES groups(id),
  name TEXT,
  phone TEXT,
  student_chat_id INTEGER,
  source TEXT NOT NULL CHECK (source IN ('telegram', 'site_form', 'site_chat', 'legacy')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'declined', 'cancelled', 'completed')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  consent_version TEXT NOT NULL CHECK (length(trim(consent_version)) > 0),
  consent_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  terminal_at TEXT,
  pii_erased_at TEXT,
  comment TEXT CHECK (comment IS NULL OR (pii_erased_at IS NULL AND length(comment) BETWEEN 1 AND 500)),
  CHECK (group_id IS NOT NULL OR source = 'legacy' OR (source = 'site_form' AND student_chat_id IS NULL AND status != 'confirmed')),
  CHECK (
    (pii_erased_at IS NULL
      AND name IS NOT NULL AND length(trim(name)) BETWEEN 1 AND 100
      AND phone IS NOT NULL AND length(phone) BETWEEN 8 AND 16
      AND substr(phone, 1, 1) = '+'
      AND substr(phone, 2) NOT GLOB '*[^0-9]*')
    OR (pii_erased_at IS NOT NULL AND name IS NULL AND phone IS NULL AND student_chat_id IS NULL)
  ),
  CHECK (
    (status IN ('pending', 'confirmed') AND terminal_at IS NULL)
    OR (status IN ('declined', 'cancelled', 'completed') AND terminal_at IS NOT NULL)
  )
);

INSERT INTO bookings_new (
  id, public_reference, group_id, name, phone, student_chat_id, source,
  status, revision, consent_version, consent_at, created_at, updated_at,
  terminal_at, pii_erased_at, comment
)
SELECT
  id, public_reference, group_id, name, phone, student_chat_id, source,
  status, revision, consent_version, consent_at, created_at, updated_at,
  terminal_at, pii_erased_at, comment
FROM bookings;

DROP TABLE bookings;
ALTER TABLE bookings_new RENAME TO bookings;

CREATE INDEX idx_bookings_group_status ON bookings(group_id, status);
CREATE INDEX idx_bookings_phone ON bookings(phone);
CREATE INDEX idx_bookings_retention ON bookings(created_at, terminal_at);

CREATE TRIGGER bookings_immutable_identity
BEFORE UPDATE OF id, public_reference, source, consent_version, consent_at, created_at ON bookings
WHEN NEW.id != OLD.id
  OR NEW.public_reference != OLD.public_reference
  OR NEW.source != OLD.source
  OR NEW.consent_version != OLD.consent_version
  OR NEW.consent_at != OLD.consent_at
  OR NEW.created_at != OLD.created_at
BEGIN
  SELECT RAISE(ABORT, 'booking_identity_immutable');
END;

CREATE TRIGGER bookings_terminal_at_immutable
BEFORE UPDATE OF terminal_at ON bookings
WHEN OLD.terminal_at IS NOT NULL AND NEW.terminal_at IS NOT OLD.terminal_at
BEGIN
  SELECT RAISE(ABORT, 'booking_terminal_at_immutable');
END;

CREATE TRIGGER bookings_terminal_status_immutable
BEFORE UPDATE OF status ON bookings
WHEN OLD.status IN ('declined', 'cancelled', 'completed') AND NEW.status != OLD.status
BEGIN
  SELECT RAISE(ABORT, 'booking_terminal_status_immutable');
END;

CREATE TRIGGER bookings_group_admission_insert
BEFORE INSERT ON bookings
WHEN NEW.source != 'legacy'
  AND NOT (NEW.source = 'site_form' AND NEW.group_id IS NULL)
  AND NOT EXISTS (
    SELECT 1 FROM groups g
    WHERE g.id = NEW.group_id
      AND g.lifecycle = 'scheduled'
      AND g.enrollment_open = 1
      AND datetime(g.starts_at_utc) > datetime('now')
      AND g.capacity > (
        SELECT COUNT(*) FROM bookings b
        WHERE b.group_id = g.id AND b.status = 'confirmed'
      )
  )
BEGIN
  SELECT RAISE(ABORT, 'booking_group_unavailable');
END;

CREATE TRIGGER bookings_group_admission_update
BEFORE UPDATE OF group_id, status ON bookings
WHEN NEW.status IN ('pending', 'confirmed')
  AND (NEW.group_id IS NOT OLD.group_id OR NEW.status = 'confirmed' AND OLD.status != 'confirmed')
  AND NOT EXISTS (
    SELECT 1 FROM groups g
    WHERE g.id = NEW.group_id
      AND g.lifecycle = 'scheduled'
      AND g.enrollment_open = 1
      AND datetime(g.starts_at_utc) > datetime('now')
      AND g.capacity > (
        SELECT COUNT(*) FROM bookings b
        WHERE b.group_id = g.id AND b.status = 'confirmed' AND b.id != NEW.id
      )
  )
BEGIN
  SELECT RAISE(ABORT, 'booking_group_unavailable');
END;

CREATE TRIGGER groups_capacity_not_below_confirmed
BEFORE UPDATE OF capacity ON groups
WHEN NEW.capacity < (
  SELECT COUNT(*) FROM bookings WHERE group_id = OLD.id AND status = 'confirmed'
)
BEGIN
  SELECT RAISE(ABORT, 'group_capacity_below_confirmed');
END;

UPDATE outbox SET booking_id = links.booking_id
FROM consultation_migration_outbox_links AS links
WHERE outbox.id = links.id;

DROP TABLE consultation_migration_outbox_links;
