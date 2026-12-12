var mode = 't', tpT = null, spd = 2;

function readHistory() {
  try {
    var a = JSON.parse(localStorage.getItem('sh') || '[]');
    return Array.isArray(a) ? a.filter(x => x && ['t', 'g', 'r'].every(k => typeof x[k] === 'string' && x[k].length <= 16000)).slice(0, 20) : [];
  } catch { return []; }
}

function updateLimitUI() {
  fetch('/api/status').then(r => r.json()).then(s => {
    document.getElementById('limit-info').textContent = s.demo
      ? 'Учебный режим: без API и расходов'
      : 'Настоящий API: осталось запросов сегодня — ' + s.remaining;
  }).catch(() => { document.getElementById('limit-info').textContent = 'Нет связи с сервером'; });
}

function setM(m) {
  mode = m;
  document.getElementById('m1').style.cssText = m === 't' ? 'background:#7c3aed;color:#fff' : 'background:transparent;color:#9ca3af';
  document.getElementById('m2').style.cssText = m === 'c' ? 'background:#7c3aed;color:#fff' : 'background:transparent;color:#9ca3af';
  document.getElementById('box-t').classList.toggle('hidden', m !== 't');
  document.getElementById('box-c').classList.toggle('hidden', m !== 'c');
  document.getElementById('res-box').classList.add('hidden');
  document.getElementById('err').classList.add('hidden');
}

function tab(p) {
  var pages = ['g', 'h'];
  pages.forEach(function(x) {
    document.getElementById('pg-' + x).classList.toggle('hidden', p !== x);
    document.getElementById('n' + x).className = p === x ? 'act' : '';
  });
  if (p === 'h') upd();
}

function clearHist() {
  localStorage.removeItem('sh');
  upd();
}

async function copyRes(b) {
  try {
    await navigator.clipboard.writeText(document.getElementById('res').textContent);
    b.textContent = '✅ Готово';
  } catch { b.textContent = 'Не удалось скопировать'; }
  setTimeout(() => { b.textContent = '📋 Копировать'; }, 1500);
}

function upd() {
  var a = readHistory();
  document.getElementById('cnt').textContent = a.length;
  var list = document.getElementById('hlist');
  list.replaceChildren();
  if (!a.length) list.textContent = 'История пуста';
  a.forEach(x => {
    var card = document.createElement('div');
    card.className = 'card';
    var title = document.createElement('div');
    title.textContent = x.t + ' • ' + x.g;
    var result = document.createElement('div');
    result.className = 'res-txt';
    result.textContent = x.r;
    card.append(title, result);
    list.append(card);
  });
}

function chgSpd(d) {
  spd = Math.max(1, Math.min(8, spd + d));
  document.getElementById('spd-val').textContent = spd;
}

function openTP() {
  var v = document.getElementById('tp-view');
  v.textContent = document.getElementById('res').textContent;
  v.scrollTop = 0;
  document.getElementById('tp-modal').classList.remove('hidden');
}

function toggleTP() {
  var b = document.getElementById('tp-play'), v = document.getElementById('tp-view');
  if (tpT) {
    clearInterval(tpT);
    tpT = null;
    b.textContent = '▶️ Старт';
  } else {
    b.textContent = '⏸ Пауза';
    tpT = setInterval(function() { v.scrollTop += spd; }, 30);
  }
}

function closeTP() {
  if (tpT) {
    clearInterval(tpT);
    tpT = null;
    document.getElementById('tp-play').textContent = '▶️ Старт';
  }
  document.getElementById('tp-modal').classList.add('hidden');
}

async function run() {
  if (document.getElementById('btn').disabled) return;
  var t = (mode === 't' ? document.getElementById('inp-t') : document.getElementById('inp-c')).value.trim();
  var g = document.getElementById('goal').value, err = document.getElementById('err'), btn = document.getElementById('btn');
  err.classList.add('hidden');
  if (!t) {
    err.textContent = mode === 't' ? 'Напиши тему видео!' : 'Вставь ссылку или описание ролика!';
    err.classList.remove('hidden');
    return;
  }
  btn.disabled = true;
  btn.textContent = '⏳ Пишем сценарий...';
  try {
    var r = await fetch('/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode, topic: t, goal: g }),
      signal: AbortSignal.timeout(35000)
    });
    var d = await r.json();
    if (!r.ok) throw new Error(d.error || 'Не удалось создать сценарий');
    var out = d.text;
    document.getElementById('res').textContent = out;
    document.getElementById('res-box').classList.remove('hidden');
    var a = readHistory();
    a.unshift({ t: t, g: g, r: out });
    try { localStorage.setItem('sh', JSON.stringify(a.slice(0, 20))); }
    catch { err.textContent = 'Сценарий готов, но браузер не смог сохранить историю.'; err.classList.remove('hidden'); }
    upd();
  } catch (e) {
    err.textContent = e.message;
    err.classList.remove('hidden');
  } finally {
    updateLimitUI();
    btn.disabled = false;
    btn.textContent = '✨ Сгенерировать сценарий';
  }
}

upd();
updateLimitUI();
  
document.querySelector('[data-action="generator"]').addEventListener("click", function () { tab('g') });
document.querySelector('[data-action="history"]').addEventListener("click", function () { tab('h') });
document.querySelector('[data-action="topic-mode"]').addEventListener("click", function () { setM('t') });
document.querySelector('[data-action="competitor-mode"]').addEventListener("click", function () { setM('c') });
document.querySelector('[data-action="generate"]').addEventListener("click", function () { run() });
document.querySelector('[data-action="open-teleprompter"]').addEventListener("click", function () { openTP() });
document.querySelector('[data-action="copy"]').addEventListener("click", function () { copyRes(this) });
document.querySelector('[data-action="clear-history"]').addEventListener("click", function () { clearHist() });
document.querySelector('[data-action="play-pause"]').addEventListener("click", function () { toggleTP() });
document.querySelector('[data-action="slower"]').addEventListener("click", function () { chgSpd(-1) });
document.querySelector('[data-action="faster"]').addEventListener("click", function () { chgSpd(1) });
document.querySelector('[data-action="close-teleprompter"]').addEventListener("click", function () { closeTP() });
