// Приложение «Табель офиса». Этап 2: вход, смена пароля, выход.
(function () {
  'use strict';

  var cfg = window.TABEL_CONFIG;
  var URL = cfg.servers[cfg.env];
  var RETRIES = 3;          // повторов после первой попытки
  var TIMEOUT_MS = 10000;   // на одну попытку
  var PAUSE_MS = 1500;
  var KEY_TOKEN = 'tabel_token';
  var KEY_ADMIN = 'tabel_admin_contact';
  var KEY_NAME = 'tabel_name';

  var TEXT = {
    relogin: 'Войдите снова',
    offline: 'Нет интернета',
    noAnswer: 'Сервер не ответил. Повторите',
    iphoneInstall: 'Сначала установите приложение: нажмите «Поделиться», затем «На экран Домой». ' +
      'Входите уже из установленного приложения',
    inApp: 'Откройте ссылку в Safari или Chrome'
  };

  function $(id) { return document.getElementById(id); }

  var screens = ['screen-start', 'screen-login', 'screen-password', 'screen-main'];

  function showScreen(id) {
    for (var i = 0; i < screens.length; i++) $(screens[i]).hidden = screens[i] !== id;
  }

  // Одновременно показывается одно сообщение.
  function showMsg(el, kind, text) {
    el.className = 'msg ' + kind + (el.id === 'install-hint' ? ' bottom' : '');
    el.textContent = text;
    el.hidden = false;
  }

  function hideMsg(el) { el.hidden = true; }

  // ---------- Сервер ----------

  function sleep(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  function callOnce(body) {
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, TIMEOUT_MS);
    return fetch(URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body),
      redirect: 'follow',
      signal: ctrl.signal
    }).then(function (r) {
      if (!r.ok) throw new Error('http ' + r.status);
      return r.json();
    }).finally(function () { clearTimeout(timer); });
  }

  // Повтор до 3 раз при ошибке сети или ответе «сервер занят».
  async function call(op, params) {
    var body = { op: op, token: localStorage.getItem(KEY_TOKEN) || '' };
    for (var k in params || {}) body[k] = params[k];
    var attempts = 0;
    while (attempts <= RETRIES) {
      attempts++;
      try {
        var res = await callOnce(body);
        if (res.ok || res.code !== 'busy') return res;
      } catch (err) { /* сеть или время ожидания — повтор */ }
      if (attempts <= RETRIES) await sleep(PAUSE_MS);
    }
    return null;
  }

  function networkText() {
    return navigator.onLine === false ? TEXT.offline : TEXT.noAnswer;
  }

  // ---------- Вспомогательное ----------

  function standalone() {
    return window.navigator.standalone === true ||
      window.matchMedia('(display-mode: standalone)').matches;
  }

  function isIphone() {
    return /iPhone|iPad|iPod/.test(navigator.userAgent);
  }

  // Встроенный браузер мессенджера или соцсети.
  function inAppBrowser() {
    return /FBAN|FBAV|FB_IAB|Instagram|Line\/|MicroMessenger|Telegram|WhatsApp|; wv\)/.test(navigator.userAgent);
  }

  // «Иванов Ермек Серикович» → «Иванов Е.»
  function shortName(full) {
    var parts = String(full || '').trim().split(/\s+/);
    if (parts.length < 2) return parts[0] || '';
    return parts[0] + ' ' + parts[1].charAt(0) + '.';
  }

  // «2026-12-07» → «Пн, 7 декабря»
  function dateTitle(date) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date));
    if (!m) return '';
    var days = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
    var months = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября',
      'октября', 'ноября', 'декабря'];
    var wd = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).getUTCDay();
    return days[wd] + ', ' + Number(m[3]) + ' ' + months[Number(m[2]) - 1];
  }

  function bindShow(buttonId, inputId) {
    $(buttonId).addEventListener('click', function () {
      var input = $(inputId);
      var hidden = input.type === 'password';
      input.type = hidden ? 'text' : 'password';
      $(buttonId).textContent = hidden ? 'Скрыть' : 'Показать';
    });
  }

  // ---------- Экран входа ----------

  function showAdminContact(contact) {
    var el = $('admin-contact');
    if (!contact) { el.hidden = true; return; }
    el.textContent = 'Забыли пароль? Администратор: ' + contact;
    el.hidden = false;
  }

  function openLogin(kind, text) {
    showScreen('screen-login');
    $('password').value = '';
    if (text) showMsg($('login-msg'), kind, text); else hideMsg($('login-msg'));
    $('login-btn').disabled = false;

    if (inAppBrowser()) showMsg($('install-hint'), 'info', TEXT.inApp);
    else if (isIphone() && !standalone()) showMsg($('install-hint'), 'info', TEXT.iphoneInstall);
    else hideMsg($('install-hint'));

    showAdminContact(localStorage.getItem(KEY_ADMIN) || '');
    call('info').then(function (res) {
      if (res && res.ok) {
        localStorage.setItem(KEY_ADMIN, res.admin_contact || '');
        showAdminContact(res.admin_contact || '');
      }
    });
  }

  async function onLogin(e) {
    e.preventDefault();
    var btn = $('login-btn');
    if (btn.disabled) return;
    btn.disabled = true;
    hideMsg($('login-msg'));
    var res = await call('login', { phone: $('phone').value, password: $('password').value });
    btn.disabled = false;
    if (!res) { showMsg($('login-msg'), 'err', networkText()); return; }
    if (!res.ok) {
      showMsg($('login-msg'), 'err', res.message || TEXT.noAnswer);
      return;
    }
    localStorage.setItem(KEY_TOKEN, res.token);
    $('password').value = '';
    if (res.must_change) openPassword(); else start();
  }

  // ---------- Экран смены пароля ----------

  function openPassword() {
    showScreen('screen-password');
    $('new-password').value = '';
    $('new-password-repeat').value = '';
    hideMsg($('password-msg'));
    $('password-btn').disabled = false;
  }

  async function onPassword(e) {
    e.preventDefault();
    var btn = $('password-btn');
    if (btn.disabled) return;
    btn.disabled = true;
    hideMsg($('password-msg'));
    var res = await call('change_password', {
      new_password: $('new-password').value, repeat: $('new-password-repeat').value
    });
    btn.disabled = false;
    if (!res) { showMsg($('password-msg'), 'err', networkText()); return; }
    if (res.ok || res.code === 'not_needed') { start(); return; }
    if (res.code === 'session') { dropSession('info', TEXT.relogin); return; }
    if (res.code === 'temp_expired') { dropSession('err', res.message); return; }
    showMsg($('password-msg'), 'err', res.message || TEXT.noAnswer);
  }

  // ---------- Главный экран и запуск ----------

  function dropSession(kind, text) {
    localStorage.removeItem(KEY_TOKEN);
    localStorage.removeItem(KEY_NAME);
    openLogin(kind, text);
  }

  async function onLogout() {
    var btn = $('logout-btn');
    if (btn.disabled) return;
    btn.disabled = true;
    hideMsg($('main-msg'));
    var res = await call('logout');
    btn.disabled = false;
    // Сессия отзывается на сервере. Без ответа сервера выход не считается выполненным.
    if (!res) { showMsg($('main-msg'), 'err', networkText()); return; }
    dropSession('', '');
  }

  // Запуск приложения: проверка сохранённого входа и продление сессии.
  async function start() {
    if (!localStorage.getItem(KEY_TOKEN)) { openLogin('', ''); return; }
    // Главный экран показывается сразу по сохранённому имени; сервер проверяется следом.
    var savedName = localStorage.getItem(KEY_NAME) || '';
    hideMsg($('start-msg'));
    $('start-retry').hidden = true;
    if (savedName) {
      $('main-name').textContent = savedName;
      $('main-date').textContent = '';
      hideMsg($('main-msg'));
      showScreen('screen-main');
    } else {
      showScreen('screen-start');
    }
    var res = await call('get_today');
    if (!res) {
      if (savedName) { showMsg($('main-msg'), 'err', networkText()); return; }
      showMsg($('start-msg'), 'err', networkText());
      $('start-retry').hidden = false;
      return;
    }
    if (res.ok) {
      if (res.admin_contact) localStorage.setItem(KEY_ADMIN, res.admin_contact);
      localStorage.setItem(KEY_NAME, shortName(res.full_name));
      $('main-name').textContent = shortName(res.full_name);
      $('main-date').textContent = dateTitle(res.date);
      hideMsg($('main-msg'));
      showScreen('screen-main');
      return;
    }
    if (res.code === 'must_change') { openPassword(); return; }
    if (res.code === 'session') { dropSession('info', TEXT.relogin); return; }
    showScreen('screen-start');
    showMsg($('start-msg'), 'err', TEXT.noAnswer);
    $('start-retry').hidden = false;
  }

  // ---------- Установка ----------

  var installEvent = null;
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    installEvent = e;
    $('install-btn').hidden = false;
  });
  window.addEventListener('appinstalled', function () {
    installEvent = null;
    $('install-btn').hidden = true;
  });
  $('install-btn').addEventListener('click', function () {
    if (!installEvent) return;
    installEvent.prompt();
    installEvent = null;
    $('install-btn').hidden = true;
  });

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(function () { /* без сервис-воркера приложение работает */ });
  }

  bindShow('password-show', 'password');
  bindShow('new-password-show', 'new-password');
  $('login-form').addEventListener('submit', onLogin);
  $('password-form').addEventListener('submit', onPassword);
  $('logout-btn').addEventListener('click', onLogout);
  $('start-retry').addEventListener('click', start);

  if (!URL) {
    showScreen('screen-start');
    showMsg($('start-msg'), 'err', 'Адрес сервера не задан');
  } else {
    start();
  }
})();
