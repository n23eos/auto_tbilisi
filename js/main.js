const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// Помечаем, что JS работает — только тогда прячем блоки до появления
document.documentElement.classList.add('has-js');

// Видео в шапке: плавно проявляется поверх стоп-кадра.
// При экономии трафика и отключённой анимации не грузим его вовсе.
(function () {
  const video = document.querySelector('.marquee__video');
  if (!video) return;

  const savesData = navigator.connection && navigator.connection.saveData;

  // Источник лежит в data-src, а не в <source src>: иначе браузер начинал
  // качать видео ещё до выполнения этого скрипта, и отказ ниже опаздывал.
  if (savesData || prefersReducedMotion) {
    video.removeAttribute('autoplay');
    // Остаётся стоп-кадр — статичная панорама города
    return;
  }

  function showVideo() {
    video.classList.add('is-ready');
  }

  video.addEventListener('loadeddata', showVideo, { once: true });

  const source = document.createElement('source');
  source.src = video.dataset.src;
  source.type = video.dataset.type;
  video.append(source);
  video.load();
})();

// Блоки проявляются, когда доходят до экрана. Один раз, без повторов.
(function () {
  const items = document.querySelectorAll('[data-reveal]');
  if (!items.length) return;

  // Без поддержки наблюдателя показываем всё сразу
  if (prefersReducedMotion || !('IntersectionObserver' in window)) {
    items.forEach(function (item) {
      item.classList.add('is-visible');
    });
    return;
  }

  const observer = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (!entry.isIntersecting) return;
      entry.target.classList.add('is-visible');
      observer.unobserve(entry.target);
    });
  }, { rootMargin: '0px 0px -12% 0px', threshold: 0.1 });

  items.forEach(function (item) {
    observer.observe(item);
  });

  // Страховка для поисковых роботов: они не прокручивают страницу, поэтому
  // наблюдатель у нижних блоков может не сработать и текст останется
  // прозрачным. Через 3 секунды после загрузки показываем всё, что осталось.
  const REVEAL_FALLBACK_MS = 3000;
  window.addEventListener('load', function () {
    window.setTimeout(function () {
      items.forEach(function (item) {
        if (item.classList.contains('is-visible')) return;
        item.classList.add('is-visible');
        observer.unobserve(item);
      });
    }, REVEAL_FALLBACK_MS);
  });
})();

// Форма записи: единственный writer работает через booking API.
(function () {
  const form = document.getElementById('callback-form');
  if (!form) return;

  const bookingLoader = document.querySelector('script[data-booking-api]');
  const bookingApi = (bookingLoader?.dataset.bookingApi || '').replace(/\/$/, '');
  const params = new URLSearchParams(window.location.search);
  const source = ['exam', 'training'].includes(params.get('from')) ? params.get('from') : null;
  const goal = ['theory', 'practice'].includes(params.get('goal')) ? params.get('goal') : null;
  const learningContext = source && goal ? { source, goal } : null;
  let consultationHref = '';
  if (learningContext) {
    const origin = source === 'exam' ? 'экзамена' : 'тренажера';
    const subject = goal === 'practice' ? 'практическому вождению' : 'занятиям по теории';
    const consultation = document.querySelector('[data-consultation-link]');
    {
      const href = new URL('https://wa.me/995599987707');
      href.searchParams.set('text', `Здравствуйте! После ${origin} ПДД хочу проконсультироваться по ${subject}.`);
      consultationHref = href.href;
      if (consultation) consultation.href = consultationHref;
    }
  }
  if (learningContext && bookingApi) {
    form.addEventListener('submit', function (event) {
      event.preventDefault();
    });
    form.querySelectorAll('.callback__field, .callback__consent, .callback__captcha, [data-booking-submit]').forEach(function (node) {
      node.hidden = true;
    });
    form.querySelector('.callback__title').textContent = goal === 'practice'
      ? 'Консультация по вождению'
      : 'Консультация по теории';
    const fallback = document.createElement('section');
    fallback.className = 'booking-fallback';
    fallback.dataset.consultationFallback = '';
    const message = document.createElement('p');
    message.textContent = 'Выбирать группу и оставлять персональные данные не нужно. Свяжитесь со школой напрямую.';
    const actions = document.createElement('div');
    actions.className = 'booking-fallback__actions';
    const whatsapp = document.createElement('a');
    whatsapp.className = 'booking-fallback__link';
    whatsapp.href = consultationHref;
    whatsapp.target = '_blank';
    whatsapp.rel = 'noopener';
    whatsapp.textContent = 'Написать в WhatsApp';
    const phone = document.createElement('a');
    phone.className = 'booking-fallback__link';
    phone.href = 'tel:+995599987707';
    phone.textContent = 'Позвонить: +995 599 98 77 07';
    actions.append(whatsapp, phone);
    fallback.append(message, actions);
    form.append(fallback);
    document.querySelector('[data-booking-lede]').textContent = 'Свяжитесь со школой, чтобы обсудить занятия. Консультация бесплатная, выбирать группу заранее не нужно.';
    const entry = new AbortController();
    const openBooking = groupId => {
      entry.abort();
      startBooking(groupId);
    };
    window.addEventListener('group-booking:select', event => openBooking(event.detail?.groupId), {signal: entry.signal});
    document.querySelector('[data-hero-booking]')?.addEventListener('click', () => openBooking(), {signal: entry.signal});
    return;
  }
  if (bookingApi) {
    form.addEventListener('submit', function (event) {
      event.preventDefault();
    });
    startBooking();
    return;
  }
  showBookingUnavailable();
  return;

  function startBooking(groupId) {
    return Promise.all([
      import('./booking-form.js?v=8'),
      import('./groups.js?v=6'),
    ]).then(([booking, groups]) => {
      form.querySelector('[data-consultation-fallback]')?.remove();
      const mounted = booking.mountBookingForm(form, {
        api: bookingApi,
        sitekey: bookingLoader.dataset.turnstileSitekey || '',
        source: 'site_form',
        initialSnapshot: groups.currentGroupsSnapshot(),
        initialStatus: groups.currentGroupsStatus(),
      });
      if (groupId) {
        mounted.renderGroups(groups.currentGroupsSnapshot(), groupId, groups.currentGroupsStatus());
        form.scrollIntoView({behavior: 'smooth', block: 'center'});
        form.querySelector('[data-booking-group]')?.focus({preventScroll: true});
      }
    }).catch(showBookingUnavailable);
  }

  function showBookingUnavailable() {
    form.addEventListener('submit', function (event) {
      event.preventDefault();
    });
    const controls = [
      form.querySelector('[data-booking-group]')?.closest('[data-booking-only], .callback__field'),
      form.querySelector('[data-booking-name]')?.closest('.callback__field'),
      form.querySelector('[data-booking-phone]')?.closest('.callback__field'),
      form.querySelector('[data-booking-comment]')?.closest('[data-booking-only], .callback__field'),
      form.querySelector('[data-booking-consent]')?.closest('[data-booking-only], label'),
      form.querySelector('[data-booking-captcha]'),
      form.querySelector('[data-booking-submit]'),
    ].filter(Boolean);
    controls.forEach(node => { node.hidden = true; });
    form.querySelector('[data-consultation-fallback]')?.remove();
    if (form.querySelector('[data-booking-import-fallback]')) return;
    form.querySelector('.callback__title').textContent = 'Связаться со школой';
    document.querySelector('[data-booking-lede]').textContent = 'Напишите нам или позвоните, чтобы обсудить обучение и ближайшие группы.';
    const fallback = document.createElement('section');
    fallback.className = 'booking-fallback';
    fallback.dataset.bookingImportFallback = '';
    const message = document.createElement('p');
    message.textContent = 'Онлайн-запись временно недоступна. Напишите нам или позвоните.';
    const actions = document.createElement('div');
    actions.className = 'booking-fallback__actions';
    const whatsapp = document.createElement('a');
    whatsapp.className = 'booking-fallback__link';
    whatsapp.href = 'https://wa.me/995599987707';
    whatsapp.textContent = 'Написать в WhatsApp';
    const phone = document.createElement('a');
    phone.className = 'booking-fallback__link';
    phone.href = 'tel:+995599987707';
    phone.textContent = 'Позвонить: +995 599 98 77 07';
    const retry = document.createElement('button');
    retry.className = 'booking-fallback__link booking-fallback__retry';
    retry.type = 'button';
    retry.textContent = 'Обновить страницу';
    retry.addEventListener('click', () => window.location.reload());
    actions.append(whatsapp, phone, retry);
    fallback.append(message, actions);
    form.append(fallback);
  }
})();

// Плавающая кнопка контактов: раскрытие списка, закрытие по Esc и клику вне
(function () {
  const fab = document.querySelector('[data-fab]');
  if (!fab) return;

  // Пока виден блок с формой заявки — кнопку убираем с экрана,
  // иначе она накрывает кнопку «Перезвоните мне».
  const contactSection = document.getElementById('contact');
  if (contactSection && 'IntersectionObserver' in window) {
    new IntersectionObserver(function (entries) {
      fab.classList.toggle('is-hidden', entries[0].isIntersecting);
    }, { threshold: 0.12 }).observe(contactSection);
  }

  const toggle = fab.querySelector('[data-fab-toggle]');
  const menu = fab.querySelector('#fab-menu');
  const formBtn = fab.querySelector('[data-fab-form]');

  function setOpen(isOpen) {
    fab.classList.toggle('is-open', isOpen);
    toggle.setAttribute('aria-expanded', String(isOpen));
    menu.hidden = !isOpen;
  }

  toggle.addEventListener('click', function () {
    setOpen(menu.hidden);
  });

  // Клик по любому пункту — закрываем список.
  // Событие в GA отправляет общий обработчик в analytics.js.
  menu.addEventListener('click', function (event) {
    const item = event.target.closest('.fab__item');
    if (!item) return;
    setOpen(false);
  });

  // Клик вне кнопки — закрываем
  document.addEventListener('click', function (event) {
    if (!menu.hidden && !fab.contains(event.target)) setOpen(false);
  });

  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape' || menu.hidden) return;
    setOpen(false);
    toggle.focus();
  });

  // «Оставить заявку» — прокрутка к форме и фокус в первое поле.
  // На страницах без формы этой кнопки нет — там вместо неё обычная ссылка.
  if (formBtn) formBtn.addEventListener('click', function () {
    // Целимся в саму форму, а не в секцию: на телефоне выше неё идёт блок контактов
    const form = document.getElementById('callback-form');
    const nameInput = document.getElementById('cb-name');
    if (form) form.scrollIntoView({ behavior: prefersReducedMotion ? 'auto' : 'smooth', block: 'start' });
    if (nameInput) {
      // Ждём окончания прокрутки, иначе браузер дёрнет страницу обратно
      setTimeout(function () {
        nameInput.focus({ preventScroll: true });
      }, prefersReducedMotion ? 0 : 600);
    }
  });
})();
