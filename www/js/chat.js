// Чат в стиле RP-серверов: локальный чат, /me, /do, /try, /s, /b, объявления, команды.
import { G, pick, randi, fmtMoney } from './state.js';
import { track } from './daily.js';
import { $, notify } from './ui.js';
import { input } from './input.js';
import { sfx } from './audio.js';
import { sayDebt, markAtm } from './fines.js';

const COLORS = {
  say: '#ffffff', me: '#c2a2da', do: '#c2a2da', ooc: '#b9b9b9', shout: '#ffffff', ad: '#4fc864',
  sys: '#ffd166', info: '#74c0fc', err: '#ff6b6b', admin: '#ff6347', news: '#ffb000', money: '#51cf66', pay: '#33aa33',
};

// Дальность слышимости чата (в метрах). Как на RP-серверах: обычную речь и отыгрыш слышно только
// рядом, крик — через квартал, шёпот — почти вплотную. НонРП и объявления слышны всем.
export const HEAR = { say: 20, me: 20, do: 20, try: 20, roll: 20, shout: 60, w: 4, todo: 25 };

const history = [];
const sent = [];
let sentIdx = -1;
let seq = 0;

// Категории сообщений: подпись-плашка и цвет полоски слева
const CATS = {
  say: { tag: '', name: 'Чат' }, shout: { tag: '', name: 'Чат' },
  rp: { tag: 'RP', name: 'RP' }, ooc: { tag: 'OOC', name: 'OOC' }, ad: { tag: 'AD', name: 'Объявления' },
  sys: { tag: '', name: 'Система' }, info: { tag: '', name: 'Система' }, err: { tag: '', name: 'Система' },
  admin: { tag: 'A', name: 'Админ' }, news: { tag: 'NEWS', name: 'Новости' }, money: { tag: '$', name: 'Деньги' },
  radio: { tag: '', name: 'Рация' }, misc: { tag: '', name: 'Прочее' },
};
// Фильтры окна истории
const FILTERS = [
  ['all', 'Все', null],
  ['chat', 'Чат', ['say', 'shout', 'rp']],
  ['ooc', 'OOC', ['ooc', 'ad']],
  ['radio', 'Рация', ['radio']],
  ['sys', 'Система', ['sys', 'info', 'err', 'admin', 'news', 'money', 'misc']],
];
let histFilter = 'all';

// Угадываем категорию строки, добавленной через addLine(text, color) из других модулей
function guessCat(text, color) {
  const c = (color || '').toLowerCase();
  if (/^\[(r|f|102)\]/i.test(text)) return 'radio';
  if (/^\[a\]/i.test(text) || c === '#ff6347' || c === '#ffa8a8') return 'admin';
  if (c === COLORS.me) return 'rp';
  if (c === COLORS.money || c === COLORS.pay || c === '#8ce99a') return 'money';
  if (c === COLORS.err || c === '#ff8787') return 'err';
  if (c === COLORS.sys || c === '#ffd43b') return 'sys';
  if (c === COLORS.info || c === '#8da2fb') return 'info';
  if (c === '#ffffff' || c === '#fff') return 'say';
  return 'misc';
}

const pad2 = (n) => String(n).padStart(2, '0');
const hhmm = (t) => { const d = new Date(t); return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };

// Строка чата: [время] [плашка] Имя_Фамилия[id] текст — без innerHTML (безопасно для чужих сообщений)
function lineEl(m, withTime) {
  const d = document.createElement('div');
  d.className = 'cl cat-' + m.cat;
  d.style.setProperty('--lc', m.color);
  if (withTime) {
    const t = document.createElement('i');
    t.className = 'cl-time';
    t.textContent = hhmm(m.t);
    d.appendChild(t);
  }
  let text = m.text;
  const br = /^\[([^\]]{1,12})\]\s*/.exec(text);
  let tag = CATS[m.cat]?.tag || '';
  if (br) { tag = br[1]; text = text.slice(br[0].length); }
  if (tag) {
    const b = document.createElement('b');
    b.className = 'cl-tag';
    b.textContent = tag;
    d.appendChild(b);
  }
  const span = document.createElement('span');
  span.className = 'cl-txt';
  const nm = /^((?:\(\( )?)([A-Za-zА-Яа-яЁё]+_[A-Za-zА-Яа-яЁё]+(?:\[\d+\])?)/.exec(text);
  if (nm && m.cat !== 'sys') {
    if (nm[1]) span.append(nm[1]);
    const n = document.createElement('em');
    n.textContent = nm[2];
    span.append(n, text.slice(nm[0].length));
  } else span.textContent = text;
  d.appendChild(span);
  return d;
}

const fadeMs = () => {
  const v = G.settings?.chatFade;
  return v === 0 ? 0 : (v ?? 15) * 1000;
};
const chatActive = () => !$('chat-input-wrap')?.classList.contains('hidden') || !$('chat-hist')?.classList.contains('hidden');

function updateH() {
  const lines = $('chat-lines');
  if (lines) document.documentElement.style.setProperty('--chat-h', lines.offsetHeight + 'px');
}

// Полная перерисовка ленты (смена настроек, /clear)
function render() {
  const lines = $('chat-lines');
  if (!lines) return;
  const n = G.settings?.chatLines ?? 7;
  const now = Date.now(), fm = fadeMs();
  lines.innerHTML = '';
  for (const m of history.slice(-n)) {
    const el = lineEl(m, !!G.settings?.chatTime);
    el.dataset.seq = m.seq;
    if (fm && now - m.t > fm) el.classList.add('faded');
    lines.appendChild(el);
  }
  updateH();
}

export function addLine(text, color = '#fff', cat) {
  if (!text) { render(); return; } // addLine('') — просто перерисовать
  const m = { text: String(text), color, cat: cat || guessCat(String(text), color), t: Date.now(), seq: ++seq };
  history.push(m);
  if (history.length > 200) history.shift();
  const lines = $('chat-lines');
  if (!lines) return;
  const el = lineEl(m, !!G.settings?.chatTime);
  el.dataset.seq = m.seq;
  el.classList.add('new');
  lines.appendChild(el);
  const n = G.settings?.chatLines ?? 7;
  while (lines.children.length > n) lines.firstElementChild.remove();
  updateH();
  if (!$('chat-hist').classList.contains('hidden') && passFilter(m)) {
    const list = $('chat-hist-list');
    const stick = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
    list.appendChild(lineEl(m, true));
    if (stick) list.scrollTop = list.scrollHeight;
  }
}

// Плавное скрытие старых строк, пока чат не открыт
setInterval(() => {
  const lines = $('chat-lines');
  if (!lines || !lines.children.length) return;
  const fm = fadeMs(), now = Date.now(), active = chatActive();
  const bySeq = new Map(history.slice(-30).map((m) => [String(m.seq), m]));
  for (const el of lines.children) {
    const m = bySeq.get(el.dataset.seq);
    el.classList.toggle('faded', !!(fm && !active && m && now - m.t > fm));
  }
}, 1000);

// Дистанционное затухание цвета для локального чата
function fadeColor(base, d, range) {
  if (d < range * 0.35) return base;
  if (d < range * 0.65) return '#d0d0d0';
  return '#9a9a9a';
}

function distTo(ped) {
  if (!ped || !G.player) return 0;
  return Math.hypot(ped.x - G.player.x, ped.z - G.player.z);
}

export const chat = {
  addLine,
  sys: (t) => addLine(t, COLORS.sys, 'sys'),
  info: (t) => addLine(t, COLORS.info, 'info'),
  err: (t) => addLine(t, COLORS.err, 'err'),
  say(name, id, text, ped) {
    const d = distTo(ped);
    if (d > HEAR.say) return;
    addLine(`${name}[${id}] говорит: ${text}`, fadeColor(COLORS.say, d, HEAR.say), 'say');
    if (ped && ped !== G.player) sfx.msg();
  },
  shout(name, id, text, ped) {
    const d = distTo(ped);
    if (d > HEAR.shout) return;
    // издалека крик слышно глуше — так понятно, что человек не рядом
    const far = d > 25 ? ' (издалека)' : '';
    addLine(`${name}[${id}] кричит: ${text}!!${far}`, fadeColor(COLORS.shout, d, HEAR.shout), 'shout');
  },
  // отыгрыш тоже слышен только рядом; ped не передан — значит это своё сообщение, его видно всегда
  me(name, text, ped) {
    const d = ped ? distTo(ped) : 0;
    if (d > HEAR.me) return;
    addLine(`${name} ${text}`, ped ? fadeColor(COLORS.me, d, HEAR.me) : COLORS.me, 'rp');
  },
  doo(name, text, ped) {
    const d = ped ? distTo(ped) : 0;
    if (d > HEAR.do) return;
    addLine(`${text} (( ${name} ))`, ped ? fadeColor(COLORS.do, d, HEAR.do) : COLORS.do, 'rp');
  },
  tryy(name, text, ok, ped) {
    const d = ped ? distTo(ped) : 0;
    if (d > HEAR.try) return;
    addLine(`${name} ${text} | ${ok ? 'Удачно' : 'Неудачно'}`, ped ? fadeColor(COLORS.me, d, HEAR.try) : COLORS.me, 'rp');
  },
  roll(name, n, of, ped) {
    const d = ped ? distTo(ped) : 0;
    if (d > HEAR.roll) return;
    addLine(`${name} бросил кубик (1-${of}). Выпало: ${n}`, ped ? fadeColor(COLORS.me, d, HEAR.roll) : COLORS.me, 'rp');
  },
  ooc: (name, id, text) => addLine(`(( ${name}[${id}]: ${text} ))`, COLORS.ooc, 'ooc'),
  ad: (name, id, text) => addLine(`Объявление: ${text}. Отправил: ${name}[${id}]`, COLORS.ad, 'ad'),
  admin: (text) => addLine(`[A] Администратор: ${text}`, COLORS.admin, 'admin'),
  news: (text) => addLine(`[Новости] ${text}`, COLORS.news, 'news'),
  money: (text) => addLine(text, COLORS.money, 'money'),
};
G.chat = chat;

// ---------- История ----------
function passFilter(m) {
  const f = FILTERS.find((x) => x[0] === histFilter);
  return !f?.[2] || f[2].includes(m.cat);
}

function fillHistory() {
  const list = $('chat-hist-list');
  list.innerHTML = '';
  const items = history.filter(passFilter);
  if (!items.length) {
    const e = document.createElement('div');
    e.className = 'ch-empty';
    e.textContent = 'Сообщений пока нет';
    list.appendChild(e);
  }
  for (const m of items) list.appendChild(lineEl(m, true));
  $('chat-hist-tabs').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.f === histFilter));
  list.scrollTop = list.scrollHeight;
}

export function openHistory() {
  closeChat();
  $('chat-hist').classList.remove('hidden');
  input.enabled = false;
  input.keys.clear();
  fillHistory();
  sfx.click?.();
}

export function closeHistory() {
  if ($('chat-hist').classList.contains('hidden')) return;
  $('chat-hist').classList.add('hidden');
  input.enabled = true;
}

// ---------- Ввод ----------
export function openChat(prefix = '') {
  $('chat-hist').classList.add('hidden');
  const w = $('chat-input-wrap');
  w.classList.remove('hidden');
  $('chat').classList.add('active');
  for (const el of $('chat-lines').children) el.classList.remove('faded');
  updateH();
  const inp = $('chat-input');
  inp.value = prefix;
  input.enabled = false;
  input.keys.clear();
  setTimeout(() => inp.focus(), 30);
}

export function closeChat() {
  $('chat-input-wrap').classList.add('hidden');
  $('chat').classList.remove('active');
  $('chat-input').blur();
  input.enabled = true;
}

// Быстрые команды под строкой ввода
const CHIPS = [
  ['/me ', '/me', 'действие', 'rp'],
  ['/do ', '/do', 'описание', 'rp'],
  ['/try ', '/try', 'попытка', 'rp'],
  ['/b ', '/b', 'OOC', 'ooc'],
  ['/s ', '/s', 'крик', 'say'],
  ['/report ', '/report', 'админам', 'admin'],
];

let cmdsRef = null;
export function runCommand(text) { if (cmdsRef) handle(text, cmdsRef); }
export function initChat(commands) {
  cmdsRef = commands;
  const inp = $('chat-input');
  const send = () => {
    const t = inp.value.trim();
    closeChat();
    if (!t) return;
    sent.push(t); sentIdx = sent.length;
    handle(t, commands);
  };
  $('chat-send').onclick = send;
  $('chat-close').onclick = closeChat;
  $('chat-hist-btn').onclick = openHistory;
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); send(); }
    else if (e.key === 'Escape') closeChat();
    else if (e.key === 'ArrowUp' && sent.length) { sentIdx = Math.max(0, sentIdx - 1); inp.value = sent[sentIdx]; }
    else if (e.key === 'ArrowDown' && sent.length) { sentIdx = Math.min(sent.length, sentIdx + 1); inp.value = sent[sentIdx] || ''; }
  });

  // чипы: pointerdown не отнимает фокус у поля (клавиатура на телефоне не прячется)
  const chips = $('chat-chips');
  chips.innerHTML = '';
  for (const [pre, label, hint, cat] of CHIPS) {
    const b = document.createElement('button');
    b.className = 'ci-chip cat-' + cat;
    b.type = 'button';
    const l = document.createElement('b'); l.textContent = label;
    const h = document.createElement('small'); h.textContent = hint;
    b.append(l, h);
    b.addEventListener('pointerdown', (e) => e.preventDefault());
    b.onclick = () => {
      const rest = inp.value.replace(/^\/\S*\s*/, '');
      inp.value = pre + rest;
      inp.focus();
      try { inp.setSelectionRange(inp.value.length, inp.value.length); } catch {}
    };
    chips.appendChild(b);
  }

  // лента: тап — открыть историю
  $('chat-lines').addEventListener('click', openHistory);
  $('chat-lines').addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });

  // окно истории
  const tabs = $('chat-hist-tabs');
  tabs.innerHTML = '';
  for (const [id, name] of FILTERS) {
    const b = document.createElement('button');
    b.dataset.f = id; b.textContent = name;
    b.onclick = () => { histFilter = id; fillHistory(); };
    tabs.appendChild(b);
  }
  $('chat-hist-close').onclick = closeHistory;
  $('chat-hist-write').onclick = () => { closeHistory(); openChat(); };
  $('chat-hist').addEventListener('click', (e) => { if (e.target.id === 'chat-hist') closeHistory(); });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeHistory(); });
  render();
}

let lastMsg = 0;
function handle(text, commands) {
  const now = performance.now();
  if (now - lastMsg < 700) { chat.err('Не флудите!'); return; }
  lastMsg = now;
  const p = G.profile, pl = G.player;
  if (text[0] !== '/') {
    chat.say(p.name, G.playerId, text, pl);
    G.net?.chat('say', text);
    G.ai?.reactTo(text);
    return;
  }
  const [cmdRaw, ...rest] = text.slice(1).split(' ');
  const cmd = cmdRaw.toLowerCase();
  const arg = rest.join(' ').trim();
  const fn = commands[cmd];
  if (!fn) { chat.err(`Неизвестная команда /${cmd}. Список: /help`); return; }
  fn(arg, rest);
}

// Базовые RP-команды (остальные регистрирует gameplay)
export function rpCommands() {
  const p = () => G.profile;
  const need = (arg, usage) => { if (!arg) { chat.info('Используйте: ' + usage); return false; } return true; };
  return {
    me: (a) => { if (need(a, '/me [действие]')) { chat.me(p().name, a); G.net?.chat('me', a); track('rp'); } },
    do: (a) => { if (need(a, '/do [описание]')) { chat.doo(p().name, a); G.net?.chat('do', a); track('rp'); } },
    try: (a) => {
      if (!need(a, '/try [действие]')) return;
      const ok = Math.random() < 0.5;
      chat.tryy(p().name, a, ok); G.net?.chat('try', a, ok); track('rp');
    },
    s: (a) => { if (need(a, '/s [текст]')) { chat.shout(p().name, G.playerId, a, G.player); G.net?.chat('shout', a); } },
    roll: (a) => {
      const of = Math.max(2, Math.min(1000, Math.floor(Number(a) || 100)));
      const n = randi(1, of);
      chat.roll(p().name, n, of); G.net?.chat('roll', `${n}/${of}`); track('rp');
    },
    кубик: (a) => cmds.roll(a),
    b: (a) => { if (need(a, '/b [текст]')) { chat.ooc(p().name, G.playerId, a); G.net?.chat('ooc', a); } },
    ad: (a) => {
      if (!need(a, '/ad [текст объявления]')) return;
      if (p().cash < 50) { chat.err('Объявление стоит $50'); return; }
      p().cash -= 50;
      chat.ad(p().name, G.playerId, a); G.net?.chat('ad', a);
    },
    report: (a) => {
      if (!need(a, '/report [вопрос администрации]')) return;
      chat.info('Ваш репорт отправлен администрации. Ожидайте ответа.');
      setTimeout(() => chat.admin(`${p().name}, ${pick(['ответ дан в /help', 'приятной игры!', 'по игровым вопросам смотрите телефон → Помощь', 'принято, разберёмся'])}`), 4000);
    },
    fines: () => { if (sayDebt()) markAtm('Ближайший банкомат: '); },
    штрафы: () => { if (sayDebt()) markAtm('Ближайший банкомат: '); },
    atm: () => { markAtm('Ближайший банкомат: '); },
    банкомат: () => { markAtm('Ближайший банкомат: '); },
    clear: () => { history.length = 0; render(); },
    time: () => {
      const d = new Date();
      chat.sys(`Реальное время: ${d.toLocaleTimeString('ru-RU')} | Игровое: ${String(Math.floor(G.time / 60)).padStart(2, '0')}:${String(Math.floor(G.time % 60)).padStart(2, '0')}`);
    },
    help: () => {
      chat.sys('————— Помощь —————');
      chat.info('Чат: /me /do /try /todo фраза*действие /s (крик) /w (шёпот) /b или /n (НонРП) /ad (объявление $50) /report');
      chat.info('Слышимость: обычная речь и отыгрыш — 20 м, крик — 60 м, шёпот — 4 м. /roll [число] — бросить кубик для спора');
      chat.info('Арена: /duel [id] — вызвать игрока на дуэль 1 на 1 на пистолетах (стрелять — кнопка-прицел или X)');
      chat.info('Новичку: /tutorial — пройти обучение заново, /daily — задания дня');
      chat.info('Персонаж: /stats /pay [id] [сумма] /eat /heal /pass [id] /lic [id] /dice /id [ник] /time');
      chat.info('Оружие: /gun (выбор, кнопка 🔫 или C) /reload /holster /seeweapons /givegun [id]. Лицензия — полиция или мэрия, склад оружия — в штабе организации');
      chat.info('Анимации: /anim (меню, кнопка 🎭) /beg /handsup /sit /lie /wave /stand');
      chat.info('Улица: /beg (милостыня) /search (мусорка) /rob (ограбить 24/7) /lockpick /wanted /surrender');
      chat.info('Транспорт: /car (вызвать свой) /engine /lock /fill (на АЗС) /repair');
      chat.info('Фракции: /r рация /f чат банды /d волна департаментов /duty /armory /quitfaction /capture /heal [id] /revive');
      chat.info('Полиция: /su /cuff /uncuff /arrest /m (мегафон) /fine [id] [сумма] [причина] /frisk [id] /takegun [id] /wanted');
      chat.info('Прочее: /gps /time /quitjob /home /online /clear. Драка — 👊 или Q');
      chat.info('Деньги: /fines (или /штрафы) — неоплаченные штрафы и метка на банкомат, /atm (или /банкомат) — где ближайший банкомат. Оплата штрафов — в банкомате или в банке');
    },
    online: () => {
      const list = [`${p().name}[${G.playerId}]`, ...[...G.remotes.values()].map((r) => `${r.name}[${r.id}]`), ...G.ai.bots.map((b) => `${b.name}[${b.id}]`)];
      chat.sys(`Игроков в сети: ${list.length}`);
      chat.info(list.slice(0, 12).join(', ') + (list.length > 12 ? '...' : ''));
    },
    id: (a) => {
      if (!need(a, '/id [часть ника]')) return;
      const q = a.toLowerCase();
      const all = [...G.remotes.values(), ...G.ai.bots].filter((x) => x.name.toLowerCase().includes(q));
      if (!all.length) chat.err('Игрок не найден');
      all.slice(0, 5).forEach((x) => chat.info(`${x.name} — ID ${x.id}`));
    },
    stats: () => {
      const s = p();
      chat.sys(`————— Статистика ${s.name} —————`);
      chat.info(`Уровень: ${s.level} | Опыт: ${s.exp} | Наличные: ${fmtMoney(s.cash)} | Банк: ${fmtMoney(s.bank)}`);
      chat.info(`Возраст: ${s.age} | Права: ${s.licenses.car ? 'есть' : 'нет'} | Дом: ${s.house != null ? '№' + s.house : 'нет'} | Машин: ${s.cars.length}`);
    },
  };
}
