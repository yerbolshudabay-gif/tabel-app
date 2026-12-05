// ПРОТОТИП ЭТАПА 0. Правил учёта здесь нет.
(function () {
  'use strict';

  var cfg = window.TABEL_CONFIG;
  var URL = cfg.servers[cfg.env];
  var RETRIES = 3;          // повторов после первой попытки
  var TIMEOUT_MS = 10000;   // на одну попытку
  var PAUSE_MS = 1500;

  var elWho = document.getElementById('who');
  var elBtn = document.getElementById('mark');
  var elMsg = document.getElementById('msg');
  var elInfo = document.getElementById('info');

  elWho.value = localStorage.getItem('proto_who') || '';

  function standalone() {
    return window.navigator.standalone === true ||
      window.matchMedia('(display-mode: standalone)').matches;
  }

  function platform() {
    var ua = navigator.userAgent;
    if (/iPhone|iPad|iPod/.test(ua)) return 'iPhone';
    if (/Android/.test(ua)) return 'Android';
    return 'other';
  }

  function show(kind, text) {
    elMsg.hidden = false;
    elMsg.className = 'msg ' + kind;
    elMsg.textContent = text;
  }

  function sleep(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  function getPositionOnce(high, timeout) {
    return new Promise(function (resolve, reject) {
      if (!navigator.geolocation) { reject({ code: 0 }); return; }
      navigator.geolocation.getCurrentPosition(resolve, reject,
        { enableHighAccuracy: high, timeout: timeout, maximumAge: 0 });
    });
  }

  // Сначала быстрое определение по сети; точное по спутникам — только если точность хуже порога.
  var ACCURACY_MAX_M = 100;
  var geoMode = '';
  // Прогрев: место определяется, пока экран открыт. К нажатию оно уже известно.
  var WARM_MAX_AGE_MS = 30000;
  var warm = null;
  var warmAt = 0;
  var watchId = null;
  var WARM_EVERY_MS = 10000;
  var warmTimer = null;
  var warmOpts = { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 }; // точное, по спутникам
  function onWarm(p) { warm = p; warmAt = Date.now(); }
  function startWarm() {
    if (!navigator.geolocation || watchId !== null) return;
    watchId = navigator.geolocation.watchPosition(onWarm, function () {}, warmOpts);
    // Неподвижный телефон новых мест через watchPosition не присылает — переспрашиваем сами.
    warmTimer = setInterval(function () {
      navigator.geolocation.getCurrentPosition(onWarm, function () {}, warmOpts);
    }, WARM_EVERY_MS);
  }
  function stopWarm() {
    if (watchId !== null) { navigator.geolocation.clearWatch(watchId); watchId = null; }
    if (warmTimer !== null) { clearInterval(warmTimer); warmTimer = null; }
  }
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') startWarm(); else stopWarm();
  });
  startWarm();

  async function getPosition() {
    if (warm && Date.now() - warmAt <= WARM_MAX_AGE_MS && warm.coords.accuracy <= ACCURACY_MAX_M) {
      geoMode = 'заранее';
      return warm;
    }
    var quick = null;
    try {
      quick = await getPositionOnce(false, 5000);
      if (quick.coords.accuracy <= ACCURACY_MAX_M) { geoMode = 'быстрое'; return quick; }
    } catch (err) {
      if (err && err.code === 1) throw err; // доступ запрещён — точное определение не поможет
    }
    try {
      var exact = await getPositionOnce(true, 15000);
      geoMode = 'точное';
      return exact;
    } catch (err2) {
      if (quick) { geoMode = 'быстрое'; return quick; }
      throw err2;
    }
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

  // Повтор при ошибке сети или ответе «сервер занят».
  async function call(body) {
    var attempts = 0;
    var lastError = 'network';
    while (attempts <= RETRIES) {
      attempts++;
      try {
        var res = await callOnce(body);
        if (res.ok || res.code !== 'busy') return { res: res, attempts: attempts };
        lastError = 'busy';
      } catch (err) {
        lastError = err && err.name === 'AbortError' ? 'timeout' : 'network';
      }
      if (attempts <= RETRIES) await sleep(PAUSE_MS);
    }
    return { res: null, attempts: attempts, error: lastError };
  }

  async function onMark() {
    var who = elWho.value.trim();
    if (!who) { show('err', 'Укажите имя для проверки'); return; }
    if (!URL) { show('err', 'Адрес сервера не задан'); return; }
    localStorage.setItem('proto_who', who);

    var t0 = performance.now();
    elBtn.disabled = true;
    elMsg.hidden = true;
    elBtn.textContent = 'Определяем геолокацию…';

    var pos = null;
    var result = '';
    try {
      pos = await getPosition();
    } catch (err) {
      result = err && err.code === 1 ? 'geo_denied' : 'geo_failed';
    }
    var tGeo = performance.now();

    var out = { res: null, attempts: 0 };
    if (pos) {
      elBtn.textContent = 'Записываем отметку…';
      out = await call({
        op: 'mark', who: who, type: 'in',
        lat: pos.coords.latitude, lon: pos.coords.longitude, accuracy: pos.coords.accuracy
      });
      if (out.res && out.res.ok) result = out.res.repeat ? 'repeat' : 'ok';
      else result = out.res ? out.res.code : out.error;
    }
    var tEnd = performance.now();

    elBtn.disabled = false;
    elBtn.textContent = 'Пришёл';

    if (result === 'ok' || result === 'repeat') {
      show('ok', 'Приход записан, ' + String(out.res.time).slice(11));
    } else if (result === 'geo_denied') {
      show('err', 'Приложению запрещён доступ к геолокации. Разрешите доступ в настройках телефона и повторите');
    } else if (result === 'geo_failed') {
      show('err', 'Отметка не прошла: геолокация неточная. Подойдите к окну или ко входу и повторите');
    } else if (result === 'network' && !navigator.onLine) {
      show('err', 'Нет интернета. Отметка без связи не записывается');
    } else {
      show('err', 'Сервер не ответил. Отметка не записана. Повторите');
    }

    var timing = {
      geo_ms: Math.round(tGeo - t0),
      net_ms: Math.round(tEnd - tGeo),
      total_ms: Math.round(tEnd - t0)
    };
    elInfo.textContent = 'Замер: геолокация ' + timing.geo_ms + ' мс, сервер ' + timing.net_ms +
      ' мс, всего ' + timing.total_ms + ' мс, попыток ' + out.attempts +
      (pos ? ', точность ' + Math.round(pos.coords.accuracy) + ' м' : '') +
      (geoMode ? ', определение ' + geoMode : '') +
      (standalone() ? ', с экрана «Домой»' : ', в браузере');

    // Замер уходит на сервер отдельным запросом; на отметку не влияет.
    call({
      op: 'timing', who: who, platform: platform(), standalone: standalone(), result: result,
      geo_ms: timing.geo_ms, net_ms: timing.net_ms, total_ms: timing.total_ms, attempts: out.attempts
    });
  }

  elBtn.addEventListener('click', onMark);
})();
