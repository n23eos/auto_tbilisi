ALTER TABLE bookings
ADD COLUMN comment TEXT
CHECK (
  comment IS NULL
  OR (
    pii_erased_at IS NULL
    AND length(comment) BETWEEN 1 AND 500
  )
);
