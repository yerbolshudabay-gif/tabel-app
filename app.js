// Приложение «Табель офиса». Этап 2: вход, смена пароля, выход. Этап 3: отметка.
// Этап 4: баннер незакрытого дня, заявка на исправление, «Мои отметки», «О данных».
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
  var KEY_STATE = 'tabel_state';
  var KEY_MONTH = 'tabel_month';

  var TEXT = {
    relogin: 'Войдите снова',
    offline: 'Нет интернета',
    noAnswer: 'Сервер не ответил. Повторите',
    iphoneInstall: 'Сначала установите приложение: нажмите «Поделиться», затем «На экран Домой». ' +
      'Входите уже из установленного приложения',
    inApp: 'Откройте ссылку в Safari или Chrome'
  };

  function $(id) { return document.getElementById(id); }

  var screens = ['screen-start', 'screen-login', 'screen-password', 'screen-main', 'screen-fix', 'screen-month',
    'screen-about'];
  var TABBED = { 'screen-main': true, 'screen-month': true, 'screen-about': true };

  function showScreen(id) {
    for (var i = 0; i < screens.length; i++) $(screens[i]).hidden = screens[i] !== id;
    $('tabs').hidden = !TABBED[id];
    var tabs = $('tabs').querySelectorAll('button');
    for (var j = 0; j < tabs.length; j++) tabs[j].className = tabs[j].getAttribute('data-screen') === id ? 'on' : '';
    syncWarm(); // место определяется заранее только на экране отметки
    window.scrollTo(0, 0);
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

  function callOnce(body, timeoutMs) {
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, timeoutMs);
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
  // totalMs — общий предел ожидания вместе с повторами; без него предел — на каждую попытку.
  async function call(op, params, totalMs) {
    var body = { op: op, token: localStorage.getItem(KEY_TOKEN) || '' };
    for (var k in params || {}) body[k] = params[k];
    var started = Date.now();
    var attempts = 0;
    while (attempts <= RETRIES) {
      var left = totalMs ? totalMs - (Date.now() - started) : TIMEOUT_MS;
      if (left <= 0) break;
      attempts++;
      try {
        var res = await callOnce(body, Math.min(TIMEOUT_MS, left));
        if (res.ok || res.code !== 'busy') return res;
      } catch (err) { /* сеть или время ожидания — повтор */ }
      if (attempts <= RETRIES) await sleep(totalMs ? Math.min(PAUSE_MS, Math.max(0, totalMs - (Date.now() - started))) : PAUSE_MS);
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
    if (!$('phone').value) $('phone').value = '+7 '; // код страны подставлен заранее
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

  // После подставленного «+7» номер могли набрать целиком: «+7 8705…» или «+7 7705…» — лишняя цифра убирается.
  function loginPhone(value) {
    if (!/^[\d\s()+\-]*$/.test(value)) return value;
    var d = value.replace(/\D/g, '');
    if (d.length === 12 && d.charAt(0) === '7' && (d.charAt(1) === '8' || d.charAt(1) === '7') && d.charAt(2) === '7') {
      return '7' + d.slice(2);
    }
    return value;
  }

  async function onLogin(e) {
    e.preventDefault();
    var btn = $('login-btn');
    if (btn.disabled) return;
    btn.disabled = true;
    hideMsg($('login-msg'));
    var res = await call('login', { phone: loginPhone($('phone').value), password: $('password').value });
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
    $('password-user').value = $('phone').value; // чтобы телефон сохранил новый пароль к этому номеру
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

  // ---------- Главный экран ----------

  var REASONS = { vacation: 'отпуск', sick: 'больничный', trip: 'командировка', dayoff: 'отгул', unpaid: 'за свой счёт' };

  var state = null;      // состояние дня с сервера; null — ещё не известно
  var busy = false;      // идёт отметка
  var refusal = null;    // { type, mode: 'retry' | 'howto' } — на месте кнопки «Повторить» или «Как разрешить»
  var lastDay = null;    // итог дня, закрытого последней отметкой
  var fixOffer = null;   // { type, time } — после отказа показана кнопка «Подать заявку»
  var stateAt = 0;       // когда состояние получено с сервера

  function phoneDate() {
    var d = new Date();
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }

  function hm(dt) { return String(dt).slice(11, 16); }
  function nowHm() {
    var d = new Date();
    return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
  }
  // 1 день, 2 дня, 5 дней
  function plural(n, one, few, many) {
    var a = n % 100;
    var b = n % 10;
    if (a >= 11 && a <= 14) return many;
    if (b === 1) return one;
    if (b >= 2 && b <= 4) return few;
    return many;
  }
  function dm(dt) { return String(dt).slice(8, 10) + '.' + String(dt).slice(5, 7); }

  // 470 → «7 ч 50 мин», 6 → «6 мин»
  function duration(min) {
    var m = Number(min) || 0;
    if (m < 60) return m + ' мин';
    return Math.floor(m / 60) + ' ч ' + ('0' + (m % 60)).slice(-2) + ' мин';
  }

  function saveState() {
    if (state) localStorage.setItem(KEY_STATE, JSON.stringify(state));
  }

  function loadState() {
    try {
      var s = JSON.parse(localStorage.getItem(KEY_STATE) || 'null');
      return s && s.date === phoneDate() ? s : null;
    } catch (err) { return null; }
  }

  // Какие кнопки показывать: US-08.
  function buttons() {
    var s = state || {};
    if (s.in && s.out) return { main: '', second: '' };          // день закрыт
    if (s.in) return { main: 'out', second: '' };                // приход есть
    if (s.y_in) return { main: 'out', second: 'in' };            // вчера приход без ухода, меньше 16 часов
    return { main: 'in', second: '' };
  }

  function renderClock() {
    var d = new Date();
    $('main-clock').textContent = ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
  }

  function showSummary(day) {
    $('sum-in').textContent = hm(day.time_in);
    $('sum-out').textContent = hm(day.time_out);
    $('sum-work').textContent = duration(day.tabel_min);
    $('sum-over').textContent = duration(day.over_min);
    $('main-summary').hidden = false;
  }

  function render() {
    var s = state || {};
    var b = buttons();
    var closed = !b.main;
    $('main-name').textContent = localStorage.getItem(KEY_NAME) || '';
    $('main-date').textContent = s.date ? dateTitle(s.date) : '';

    var sub = '';
    if (closed) sub = 'День закрыт';
    else if (s.schedule === 'off') sub = 'Сегодня выходной';
    else if (s.absence && REASONS[s.absence]) sub = 'Сегодня: ' + REASONS[s.absence];
    else if (s.schedule) sub = 'График ' + String(s.schedule).replace('-', '–');
    $('main-sub').textContent = sub;

    var btn = $('mark-btn');
    $('main-slot').hidden = closed;
    if (!closed && !busy) {
      btn.disabled = false;
      if (refusal) {
        btn.className = 'big go';
        btn.textContent = refusal.mode === 'howto' ? 'Как разрешить' : 'Повторить';
      } else {
        btn.className = 'big ' + (b.main === 'out' ? 'out' : 'go');
        btn.textContent = b.main === 'out' ? 'Ушёл' : 'Пришёл';
      }
    }
    $('mark-second').hidden = closed || !b.second;
    $('mark-second').disabled = busy;

    var st = $('main-state');
    st.hidden = closed;
    if (s.in) { st.className = 'state'; st.textContent = 'Приход ' + hm(s.in) + ' ✓'; }
    else if (s.y_in) { st.className = 'state'; st.textContent = 'Приход ' + dm(s.y_in) + ' ' + hm(s.y_in) + ' ✓'; }
    else { st.className = 'state empty'; st.textContent = 'Отметок сегодня нет'; }

    // Итог дня: закрытый сегодняшний день либо день, закрытый последней отметкой.
    var day = closed ? s.day : lastDay;
    if (day) showSummary(day); else $('main-summary').hidden = true;

    var admin = $('main-admin');
    if (closed) {
      var contact = s.admin_contact || localStorage.getItem(KEY_ADMIN) || '';
      admin.textContent = 'Ошибка в отметке? Обратитесь к администратору' + (contact ? ': ' + contact : '');
      admin.hidden = false;
    } else {
      admin.hidden = true;
    }
    $('main-note').hidden = closed;
    $('main-fix').hidden = !fixOffer;
    renderBanner();
    renderClock();
    syncWarm();
  }

  // ---------- Баннер незакрытого дня: US-09 ----------

  function openDays() { return (state && state.open_days) || []; }

  function renderBanner() {
    var days = openDays();
    $('banner').hidden = !days.length;
    if (!days.length) return;
    var dates = [];
    for (var i = 0; i < days.length; i++) dates.push(dm(days[i].work_date));
    $('banner-text').textContent = days.length === 1 ? 'Нет ухода за ' + dates[0] :
      'Нет ухода за ' + days.length + ' ' + plural(days.length, 'день', 'дня', 'дней') + ': ' + dates.join(', ');
    // Кнопки относятся к самому раннему дню. В выходной конца графика нет — остаётся «Другое время».
    $('banner-quick').hidden = !days[0].end;
    $('banner-quick').textContent = 'Ушёл в ' + days[0].end;
  }

  function fixDoneText(res) {
    return res.status === 'auto_approved' ? 'Уход за ' + dm(res.work_date) + ' записан' :
      'Заявка подана, решение — у администратора';
  }

  // Заявка на уход подана — день из баннера убирается сразу, сервер подтвердит следом.
  function dropOpenDay(res) {
    if (!state || !state.open_days || res.mark_type !== 'out') return;
    state.open_days = state.open_days.filter(function (d) { return d.work_date !== res.work_date; });
    saveState();
  }

  var bannerBusy = false;
  async function onBannerQuick() {
    var d = openDays()[0];
    if (!d || !d.end || bannerBusy) return;
    bannerBusy = true;
    $('banner-quick').disabled = $('banner-other').disabled = true;
    hideMsg($('main-msg'));
    var res = await call('create_fix_request', {
      work_date: d.work_date, mark_type: 'out', mark_time: d.end, reason: 'Забыл отметить уход'
    });
    bannerBusy = false;
    $('banner-quick').disabled = $('banner-other').disabled = false;
    if (!res) { showMsg($('main-msg'), 'err', networkText()); return; }
    if (!res.ok) {
      if (res.code === 'session') { dropSession('info', TEXT.relogin); return; }
      if (res.code === 'must_change') { openPassword(); return; }
      showMsg($('main-msg'), 'err', res.message || TEXT.noAnswer);
      refresh();
      return;
    }
    dropOpenDay(res);
    showMsg($('main-msg'), 'ok', fixDoneText(res));
    render();
    refresh();
  }

  function onBannerOther() {
    var d = openDays()[0];
    if (!d) return;
    openFix({ date: d.work_date, type: 'out', time: d.end, reason: 'Забыл отметить уход' }, 'screen-main');
  }

  // ---------- Исправление отметки: US-10 ----------

  var fixBack = 'screen-main';

  function openFix(pre, back) {
    fixBack = back;
    $('fix-date').max = phoneDate();
    $('fix-date').value = pre.date || '';
    $('fix-type').value = pre.type || 'in';
    $('fix-time').value = pre.time || '';
    $('fix-reason').value = pre.reason || '';
    hideMsg($('fix-msg'));
    $('fix-btn').disabled = false;
    showScreen('screen-fix');
  }

  function closeFix(kind, text) {
    showScreen(fixBack);
    if (fixBack === 'screen-month') {
      if (text) showMsg($('month-msg'), kind, text);
      loadMonth();
    } else {
      if (text) showMsg($('main-msg'), kind, text);
      render();
      if (text) refresh();
    }
  }

  async function onFix(e) {
    e.preventDefault();
    var btn = $('fix-btn');
    if (btn.disabled) return;
    var date = $('fix-date').value;
    var time = $('fix-time').value;
    var reason = $('fix-reason').value.trim();
    if (!date) { $('fix-date').focus(); return; }
    if (!time) { $('fix-time').focus(); return; }
    if (!reason) { showMsg($('fix-msg'), 'err', 'Укажите причину'); return; }
    btn.disabled = true;
    hideMsg($('fix-msg'));
    var res = await call('create_fix_request', {
      work_date: date, mark_type: $('fix-type').value, mark_time: time.slice(0, 5), reason: reason
    });
    btn.disabled = false;
    if (!res) { showMsg($('fix-msg'), 'err', networkText()); return; }
    if (!res.ok) {
      if (res.code === 'session') { dropSession('info', TEXT.relogin); return; }
      if (res.code === 'must_change') { openPassword(); return; }
      showMsg($('fix-msg'), 'err', res.message || TEXT.noAnswer);
      return;
    }
    dropOpenDay(res);
    refusal = null;
    fixOffer = null;
    closeFix('ok', fixDoneText(res));
  }

  // ---------- Мои отметки: US-11 ----------

  var MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь',
    'Ноябрь', 'Декабрь'];
  var WEEKDAYS = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
  var STATUS = {
    pending: ['На рассмотрении', 'p'], approved: ['Утверждена', 'a'], auto_approved: ['Утверждена автоматически', 'a'],
    rejected: ['Отклонена', 'r'], withdrawn: ['Отозвана', 'w']
  };
  var monthShown = '';
  // Полученные месяцы: экран показывает их сразу, свежие данные с сервера подставляются следом.
  var monthCache = {};
  try {
    var savedMonth = JSON.parse(localStorage.getItem(KEY_MONTH) || 'null');
    if (savedMonth && savedMonth.month) monthCache[savedMonth.month] = savedMonth;
  } catch (err) { /* сохранённого месяца нет */ }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  function weekday(date) {
    return new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)))).getUTCDay();
  }

  function monthShift(month, delta) {
    var n = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + delta;
    return Math.floor(n / 12) + '-' + ('0' + (n % 12 + 1)).slice(-2);
  }

  function renderMonthNav() {
    $('month-title').textContent = MONTHS[Number(monthShown.slice(5, 7)) - 1] + ' ' + monthShown.slice(0, 4);
    $('month-next').disabled = monthShown >= phoneDate().slice(0, 7);
  }

  function dayRow(d) {
    var row = el('div', 'day');
    var line = el('div', 'l');
    line.appendChild(el('span', '', dm(d.work_date) + ' ' + WEEKDAYS[weekday(d.work_date)]));
    line.appendChild(el('span', '', d.time_in ? hm(d.time_in) + '–' + (d.time_out ? hm(d.time_out) : '…') : '—'));
    line.appendChild(el('span', '', d.status === 'open' || !(d.tabel_min > 0) ? '—' : duration(d.tabel_min)));
    row.appendChild(line);
    // Пометки — текстом, не только цветом. Значок — только у незакрытого дня.
    if (d.late_min > 0) row.appendChild(el('div', 'n', 'опоздание ' + duration(d.late_min)));
    if (d.early_min > 0) row.appendChild(el('div', 'n', 'ранний уход ' + duration(d.early_min)));
    if (d.over_min > 0) row.appendChild(el('div', 'n', '+' + duration(d.over_min) + ' сверх графика'));
    if (d.status === 'open') {
      row.appendChild(el('div', 'n w', '⚠ не закрыт'));
      // «Указать уход» открывает ту же форму заявки, что и «Подать заявку».
      var fix = el('button', 'link', 'Указать уход');
      fix.type = 'button';
      fix.addEventListener('click', function () { openFix({ date: d.work_date, type: 'out' }, 'screen-month'); });
      row.appendChild(fix);
    }
    if (d.status === 'no_marks') row.appendChild(el('div', 'n', 'нет отметок'));
    if (d.absence_reason && REASONS[d.absence_reason]) row.appendChild(el('div', 'n', REASONS[d.absence_reason]));
    return row;
  }

  function requestItem(r) {
    // Заявка стоит под своим днём. Раскрыта сразу, если ждёт решения или отклонена; остальные свёрнуты.
    var item = el('details', 'item');
    item.open = r.status === 'pending' || r.status === 'rejected';
    var head = el('summary');
    head.appendChild(el('div', 'h', 'Исправление: ' + dm(r.work_date) + ', ' +
      (r.mark_type === 'in' ? 'приход' : 'уход') + ' ' + r.mark_time));
    var st = STATUS[r.status] || [r.status, 'w'];
    head.appendChild(el('span', 'tag ' + st[1], st[0]));
    item.appendChild(head);
    item.appendChild(el('div', 'd', '«' + r.reason + '»'));
    if (r.decision_comment) item.appendChild(el('div', 'd', r.decision_comment));
    if (r.status === 'pending') {
      var foot = el('div', 'f');
      var back = el('button', 'link', 'Отозвать');
      back.type = 'button';
      back.addEventListener('click', function () { onWithdraw(r.id, back); });
      foot.appendChild(back);
      item.appendChild(foot);
    }
    return item;
  }

  var monthDrawn = ''; // что сейчас нарисовано: те же данные заново не рисуются, экран не мигает
  function renderMonth(data) {
    var key = monthShown + JSON.stringify(data ? [data.days, data.totals, data.requests] : null);
    if (key === monthDrawn) return;
    monthDrawn = key;
    renderMonthNav();
    var daysEl = $('month-days');
    // Самый новый день закреплён вверху вместе с итогами и «Подать заявку»; остальные дни листаются.
    var lastEl = $('month-last') || daysEl; // страница старой версии: без закрепления
    daysEl.textContent = '';
    lastEl.textContent = '';
    $('month-empty').hidden = true;
    var lates = data ? data.totals.late_count : 0;
    var opens = data ? data.totals.open_count : 0;
    $('kpi-work').textContent = data ? duration(data.totals.tabel_min) : '—';
    $('kpi-info').textContent = data ? lates + ' ' + plural(lates, 'опоздание', 'опоздания', 'опозданий') + ' · ' +
      opens + ' ' + (opens === 1 ? 'не закрыт' : 'не закрыто') : '';
    if (!data) return;
    var byDate = {}; // заявки по дням
    for (var j = 0; j < data.requests.length; j++) {
      var r = data.requests[j];
      (byDate[r.work_date] = byDate[r.work_date] || []).push(r);
    }
    var rows = [];
    var seen = {};
    for (var i = 0; i < data.days.length; i++) {
      var d = data.days[i];
      if (d.status === 'dayoff' && !byDate[d.work_date]) continue; // выходной без отметок в список не идёт
      rows.push(d);
      seen[d.work_date] = true;
    }
    // Заявка на день, которого в списке нет: строка с датой и прочерками.
    for (var date in byDate) if (!seen[date]) rows.push({ work_date: date });
    rows.sort(function (a, b) { return a.work_date < b.work_date ? 1 : (a.work_date > b.work_date ? -1 : 0); }); // новые сверху
    for (var k = 0; k < rows.length; k++) {
      var row = dayRow(rows[k]);
      var reqs = byDate[rows[k].work_date] || [];
      for (var m = 0; m < reqs.length; m++) row.appendChild(requestItem(reqs[m]));
      (k === 0 ? lastEl : daysEl).appendChild(row);
    }
    $('month-empty').hidden = rows.length > 0;
  }

  // Месяц с сервера — в память; текущий месяц ещё и сохраняется на телефоне.
  async function fetchMonth(month) {
    var res = await call('get_my_month', { month: month });
    if (res && res.ok && localStorage.getItem(KEY_TOKEN)) {
      monthCache[res.month] = res;
      if (res.month === phoneDate().slice(0, 7)) localStorage.setItem(KEY_MONTH, JSON.stringify(res));
    }
    return res;
  }

  async function loadMonth() {
    var month = monthShown;
    var res = await fetchMonth(month);
    if ($('screen-month').hidden || month !== monthShown) return; // экран или месяц уже другой
    if (!res) {
      if (!monthCache[month]) renderMonth(null);
      showMsg($('month-msg'), 'err', networkText());
      return;
    }
    if (!res.ok) {
      if (res.code === 'session') { dropSession('info', TEXT.relogin); return; }
      if (res.code === 'must_change') { openPassword(); return; }
      if (!monthCache[month]) renderMonth(null);
      showMsg($('month-msg'), 'err', TEXT.noAnswer);
      return;
    }
    renderMonth(res);
  }

  function openMonth() {
    monthShown = phoneDate().slice(0, 7);
    hideMsg($('month-msg'));
    showScreen('screen-month');
    renderMonth(monthCache[monthShown] || null);
    loadMonth();
  }

  function onMonthNav(delta) {
    monthShown = monthShift(monthShown, delta);
    hideMsg($('month-msg'));
    renderMonth(monthCache[monthShown] || null);
    loadMonth();
  }

  async function onWithdraw(id, btn) {
    if (btn.disabled) return;
    btn.disabled = true;
    hideMsg($('month-msg'));
    var res = await call('withdraw_request', { id: id });
    if (!res) { btn.disabled = false; showMsg($('month-msg'), 'err', networkText()); return; }
    if (!res.ok && res.code === 'session') { dropSession('info', TEXT.relogin); return; }
    loadMonth(); // список покажет, что стало с заявкой
  }

  // ---------- О данных: US-12 ----------

  function openAbout() {
    hideMsg($('about-msg'));
    $('about-admin').textContent = (state && state.admin_contact) || localStorage.getItem(KEY_ADMIN) || '';
    showScreen('screen-about');
  }

  function onTab(id) {
    if (id === 'screen-month') { openMonth(); return; }
    if (id === 'screen-about') { openAbout(); return; }
    showScreen('screen-main');
    render();
    if (!busy) refreshMain(); // баннер и отметки сверяются с сервером при каждом открытии вкладки
  }

  function refreshMain() {
    refresh().then(function (res) {
      if (res && !res.ok && res.code === 'session') dropSession('info', TEXT.relogin);
    });
  }

  // ---------- Геолокация: US-05 ----------

  var WARM_MAX_AGE_MS = 30000;   // место берётся, если получено не раньше чем за 30 секунд до нажатия
  var WARM_EVERY_MS = 10000;
  var WARM_LIMIT_MS = 120000;    // дольше 2 минут подряд место заранее не определяется
  var GEO_WAIT_MS = 10000;
  var GEO_OPTS = { enableHighAccuracy: true, maximumAge: 0, timeout: GEO_WAIT_MS };
  var warm = null;
  var warmAt = 0;
  var watchId = null;
  var warmTimer = null;
  var warmStop = null;

  function accuracyMax() { return (state && Number(state.accuracy_max_m)) || 100; }
  function onWarm(p) { warm = p; warmAt = Date.now(); }
  function warmFresh() { return warm && Date.now() - warmAt <= WARM_MAX_AGE_MS; }

  function startWarm() {
    if (!navigator.geolocation || watchId !== null) return;
    watchId = navigator.geolocation.watchPosition(onWarm, function () {}, GEO_OPTS);
    // Неподвижный телефон новых мест сам не присылает — переспрашиваем.
    warmTimer = setInterval(function () {
      navigator.geolocation.getCurrentPosition(onWarm, function () {}, GEO_OPTS);
    }, WARM_EVERY_MS);
    warmStop = setTimeout(stopWarm, WARM_LIMIT_MS);
  }

  function stopWarm() {
    if (watchId !== null) { navigator.geolocation.clearWatch(watchId); watchId = null; }
    if (warmTimer !== null) { clearInterval(warmTimer); warmTimer = null; }
    if (warmStop !== null) { clearTimeout(warmStop); warmStop = null; }
  }

  // Место определяется заранее, только пока открыт главный экран с кнопкой отметки.
  var warmWanted = false;
  function syncWarm() {
    var want = !$('screen-main').hidden && !!buttons().main && document.visibilityState === 'visible';
    if (want && !warmWanted) startWarm();
    if (!want) stopWarm();
    warmWanted = want;
  }

  // Место для отметки. Отказ: { denied: true } — доступ запрещён; null в результате — место не получено.
  function getPosition() {
    if (warmFresh() && warm.coords.accuracy <= accuracyMax()) return Promise.resolve(warm);
    return new Promise(function (resolve, reject) {
      if (!navigator.geolocation) { resolve(null); return; }
      navigator.geolocation.getCurrentPosition(function (p) {
        // Из свежих мест берётся более точное.
        resolve(warmFresh() && warm.coords.accuracy < p.coords.accuracy ? warm : p);
      }, function (err) {
        if (err && err.code === 1) reject({ denied: true });
        else resolve(warmFresh() ? warm : null);
      }, GEO_OPTS);
    });
  }

  // ---------- Отметка: US-05, US-06, US-07 ----------

  var MARK_WAIT_MS = 10000; // через 10 секунд без ответа — «Сервер не ответил…»
  var MARK_TEXT = {
    out_of_zone: 'Отметка не прошла: телефон определил место за пределами офиса. Подойдите ко входу и повторите',
    accuracy: 'Отметка не прошла: геолокация неточная. Подойдите к окну или ко входу и повторите',
    denied: 'Приложению запрещён доступ к геолокации. Разрешите доступ в настройках телефона и повторите',
    offline: 'Нет интернета. Отметка без связи не записывается',
    no_in: 'Нет прихода за сегодня',
    noAnswer: 'Сервер не ответил. Отметка не записана. Повторите',
    howto: 'Android: Настройки телефона → Приложения → «Табель» или Chrome → Разрешения → Местоположение → Разрешить. ' +
      'iPhone: Настройки → Конфиденциальность и безопасность → Службы геолокации → включить, затем «Сайты Safari» → ' +
      '«При использовании». После этого вернитесь в приложение и нажмите «Повторить»'
  };

  // offer — показать «Подать заявку»: дата, тип отметки и текущее время подставятся в форму.
  function refuse(type, mode, text, offer) {
    refusal = { type: type, mode: mode };
    fixOffer = offer ? { type: type, time: nowHm() } : null;
    showMsg($('main-msg'), 'err', text);
    render();
  }

  // Ответ сервера с отметками → в состояние.
  function applyMarks(res) {
    if (!state || state.date !== res.date) state = { date: res.date, admin_contact: localStorage.getItem(KEY_ADMIN) || '' };
    state.in = res.in || '';
    state.out = res.out || '';
    state.y_in = res.y_in || '';
    if (res.day && res.day.work_date === res.date) state.day = res.day;
    saveState();
  }

  async function onMark(type) {
    if (busy) return;
    busy = true;
    refusal = null;
    fixOffer = null;
    lastDay = null;
    hideMsg($('main-msg'));
    $('main-fix').hidden = true;
    var btn = $('mark-btn');
    btn.disabled = true;
    btn.className = 'big';
    $('mark-second').disabled = true;

    if (navigator.onLine === false) { busy = false; refuse(type, 'retry', MARK_TEXT.offline); return; }

    btn.textContent = 'Определяем геолокацию…';
    var pos = null;
    try {
      pos = await getPosition();
    } catch (err) {
      busy = false;
      refuse(type, 'howto', MARK_TEXT.denied, true);
      return;
    }

    btn.textContent = 'Записываем отметку…';
    var params = { type: type };
    if (pos) { params.lat = pos.coords.latitude; params.lon = pos.coords.longitude; params.accuracy = pos.coords.accuracy; }
    var res = await call('mark', params, MARK_WAIT_MS);
    busy = false;

    if (!res) {
      refuse(type, 'retry', navigator.onLine === false ? MARK_TEXT.offline : MARK_TEXT.noAnswer);
      refresh(); // отметка могла дойти до сервера — экран покажет, что записано на самом деле
      return;
    }
    if (res.ok) {
      applyMarks(res);
      if (res.day && res.day.work_date !== res.date) lastDay = res.day; // закрыт вчерашний день
      showMsg($('main-msg'), 'ok', (res.type === 'out' ? 'Уход записан, ' : 'Приход записан, ') + hm(res.time));
      render();
      if ((state.in && state.out && !state.day) || !state.schedule) refresh(); // итог дня и график — с сервера
      return;
    }
    if (res.code === 'session') { dropSession('info', TEXT.relogin); return; }
    if (res.code === 'must_change') { openPassword(); return; }
    if (res.code === 'out_of_zone') { refuse(type, 'retry', MARK_TEXT.out_of_zone, true); return; }
    if (res.code === 'accuracy' || res.code === 'no_coords') { refuse(type, 'retry', MARK_TEXT.accuracy, true); return; }
    if (res.code === 'no_in') {
      fixOffer = { type: 'in', time: '' }; // не хватает прихода — заявка на него, время вводит сотрудник
      showMsg($('main-msg'), 'err', MARK_TEXT.no_in);
      render();
      refresh();
      return;
    }
    refuse(type, 'retry', res.message || MARK_TEXT.noAnswer);
  }

  function onMainButton() {
    if (refusal && refusal.mode === 'howto') {
      refusal.mode = 'retry';
      showMsg($('main-msg'), 'info', MARK_TEXT.howto);
      render();
      return;
    }
    onMark(refusal ? refusal.type : buttons().main);
  }

  // ---------- Запуск и обновление состояния ----------

  function dropSession(kind, text) {
    localStorage.removeItem(KEY_TOKEN);
    localStorage.removeItem(KEY_NAME);
    localStorage.removeItem(KEY_STATE);
    localStorage.removeItem(KEY_MONTH);
    monthCache = {};
    state = null;
    refusal = null;
    fixOffer = null;
    stopWarm();
    warmWanted = false;
    openLogin(kind, text);
  }

  async function onLogout() {
    var btn = $('logout-btn');
    if (btn.disabled) return;
    btn.disabled = true;
    var res = await call('logout');
    btn.disabled = false;
    // Сессия отзывается на сервере. Без ответа сервера выход не считается выполненным.
    if (!res) { showMsg($('about-msg'), 'err', networkText()); return; }
    dropSession('', '');
  }

  // Состояние дня с сервера. Возвращает ответ или null.
  var refreshing = false;
  async function refresh() {
    if (refreshing) return null;
    refreshing = true;
    var res = await call('get_today');
    refreshing = false;
    if (!res || !res.ok) return res;
    stateAt = Date.now();
    if (res.admin_contact) localStorage.setItem(KEY_ADMIN, res.admin_contact);
    localStorage.setItem(KEY_NAME, shortName(res.full_name));
    if (busy && state) {
      // Идёт отметка: её ответ новее. Берётся только то, что от отметок не зависит.
      state.schedule = res.schedule;
      state.absence = res.absence;
      state.accuracy_max_m = res.accuracy_max_m;
      state.admin_contact = res.admin_contact;
    } else {
      state = res;
    }
    saveState();
    if (!$('screen-main').hidden) render();
    return res;
  }

  // Запуск приложения: главный экран показывается сразу, сервер проверяется следом.
  async function start() {
    if (!localStorage.getItem(KEY_TOKEN)) { openLogin('', ''); return; }
    hideMsg($('start-msg'));
    $('start-retry').hidden = true;
    var known = !!localStorage.getItem(KEY_NAME);
    if (known) {
      state = loadState(); // сегодняшнее сохранённое состояние; нового дня ещё нет — кнопка «Пришёл»
      refusal = null;
      fixOffer = null;
      lastDay = null;
      hideMsg($('main-msg'));
      showScreen('screen-main');
      render();
    } else {
      showScreen('screen-start');
    }
    var res = await refresh();
    if (!res) {
      if (known) { showMsg($('main-msg'), 'err', networkText()); return; }
      showMsg($('start-msg'), 'err', networkText());
      $('start-retry').hidden = false;
      return;
    }
    if (res.ok) {
      if (!known) { hideMsg($('main-msg')); showScreen('screen-main'); render(); }
      fetchMonth(phoneDate().slice(0, 7)); // «Мои отметки» готовятся заранее
      return;
    }
    if (res.code === 'must_change') { stopWarm(); warmWanted = false; openPassword(); return; }
    if (res.code === 'session') { dropSession('info', TEXT.relogin); return; }
    if (known) { showMsg($('main-msg'), 'err', TEXT.noAnswer); return; }
    showMsg($('start-msg'), 'err', TEXT.noAnswer);
    $('start-retry').hidden = false;
  }

  // Приложение вернулось на экран: новый день или давнее состояние — обновить.
  document.addEventListener('visibilitychange', function () {
    if ($('screen-main').hidden) return;
    if (document.visibilityState !== 'visible') { syncWarm(); return; }
    if (busy) return;
    if (state && state.date !== phoneDate()) {
      state = null; refusal = null; fixOffer = null; lastDay = null; hideMsg($('main-msg'));
    }
    render();
    if (!state || Date.now() - stateAt > 15000) refreshMain();
  });

  setInterval(function () { if (!$('screen-main').hidden) renderClock(); }, 10000);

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
  $('mark-btn').addEventListener('click', onMainButton);
  $('mark-second').addEventListener('click', function () { onMark('in'); });
  $('start-retry').addEventListener('click', start);
  $('main-fix').addEventListener('click', function () {
    if (fixOffer) openFix({ date: (state && state.date) || phoneDate(), type: fixOffer.type, time: fixOffer.time }, 'screen-main');
  });
  $('banner-quick').addEventListener('click', onBannerQuick);
  $('banner-other').addEventListener('click', onBannerOther);
  $('fix-form').addEventListener('submit', onFix);
  $('fix-cancel').addEventListener('click', function () { closeFix('', ''); });
  $('month-prev').addEventListener('click', function () { onMonthNav(-1); });
  $('month-next').addEventListener('click', function () { onMonthNav(1); });
  $('month-fix').addEventListener('click', function () { openFix({ date: phoneDate(), type: 'in' }, 'screen-month'); });
  var tabButtons = $('tabs').querySelectorAll('button');
  for (var t = 0; t < tabButtons.length; t++) {
    tabButtons[t].addEventListener('click', function () { onTab(this.getAttribute('data-screen')); });
  }

  if (!URL) {
    showScreen('screen-start');
    showMsg($('start-msg'), 'err', 'Адрес сервера не задан');
  } else {
    start();
  }
})();
