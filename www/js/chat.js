// Чат в стиле RP-серверов: локальный чат, /me, /do, /try, /s, /b, объявления, команды.
import { G, pick, fmtMoney } from './state.js';
import { track } from './daily.js';
import { $, notify } from './ui.js';
import { input } from './input.js';
import { sfx } from './audio.js';

const COLORS = {
  say: '#ffffff', me: '#c2a2da', do: '#c2a2da', ooc: '#b9b9b9', shout: '#ffffff', ad: '#4fc864',
  sys: '#ffd166', info: '#74c0fc', err: '#ff6b6b', admin: '#ff6347', news: '#ffb000', money: '#51cf66', pay: '#33aa33',
};

const history = [];
const sent = [];
let sentIdx = -1;

function render() {
  const lines = $('chat-lines');
  const n = G.settings?.chatLines ?? 7;
  lines.innerHTML = '';
  for (const m of history.slice(-n)) {
    const d = document.createElement('div');
    d.className = 'cl';
    d.style.color = m.color;
    d.textContent = m.text;
    lines.appendChild(d);
  }
  document.documentElement.style.setProperty('--chat-h', lines.offsetHeight + 'px');
}

export function addLine(text, color = '#fff') {
  history.push({ text, color });
  if (history.length > 80) history.shift();
  render();
}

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
  sys: (t) => addLine(t, COLORS.sys),
  info: (t) => addLine(t, COLORS.info),
  err: (t) => addLine(t, COLORS.err),
  say(name, id, text, ped) {
    const d = distTo(ped);
    if (d > 25) return;
    addLine(`${name}[${id}] говорит: ${text}`, fadeColor(COLORS.say, d, 25));
    if (ped && ped !== G.player) sfx.msg();
  },
  shout(name, id, text, ped) {
    if (distTo(ped) > 50) return;
    addLine(`${name}[${id}] кричит: ${text}!!`, COLORS.shout);
  },
  me: (name, text) => addLine(`${name} ${text}`, COLORS.me),
  doo: (name, text) => addLine(`${text} (( ${name} ))`, COLORS.do),
  tryy: (name, text, ok) => addLine(`${name} ${text} | ${ok ? 'Удачно' : 'Неудачно'}`, COLORS.me),
  ooc: (name, id, text) => addLine(`(( ${name}[${id}]: ${text} ))`, COLORS.ooc),
  ad: (name, id, text) => addLine(`Объявление: ${text}. Отправил: ${name}[${id}]`, COLORS.ad),
  admin: (text) => addLine(`[A] Администратор: ${text}`, COLORS.admin),
  news: (text) => addLine(`[Новости] ${text}`, COLORS.news),
  money: (text) => addLine(text, COLORS.money),
};
G.chat = chat;

// ---------- Ввод ----------
export function openChat(prefix = '') {
  const w = $('chat-input-wrap');
  w.classList.remove('hidden');
  const inp = $('chat-input');
  inp.value = prefix;
  input.enabled = false;
  input.keys.clear();
  setTimeout(() => inp.focus(), 30);
}

export function closeChat() {
  $('chat-input-wrap').classList.add('hidden');
  $('chat-input').blur();
  input.enabled = true;
}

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
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); send(); }
    else if (e.key === 'Escape') closeChat();
    else if (e.key === 'ArrowUp' && sent.length) { sentIdx = Math.max(0, sentIdx - 1); inp.value = sent[sentIdx]; }
    else if (e.key === 'ArrowDown' && sent.length) { sentIdx = Math.min(sent.length, sentIdx + 1); inp.value = sent[sentIdx] || ''; }
  });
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
    clear: () => { history.length = 0; render(); },
    time: () => {
      const d = new Date();
      chat.sys(`Реальное время: ${d.toLocaleTimeString('ru-RU')} | Игровое: ${String(Math.floor(G.time / 60)).padStart(2, '0')}:${String(Math.floor(G.time % 60)).padStart(2, '0')}`);
    },
    help: () => {
      chat.sys('————— Помощь —————');
      chat.info('Чат: /me /do /try /todo фраза*действие /s (крик) /w (шёпот) /b или /n (НонРП) /ad (объявление $50) /report');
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
