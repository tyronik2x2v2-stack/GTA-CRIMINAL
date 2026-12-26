// Сервер Vexorium: аккаунты, сохранение персонажей, синхронизация игроков, чат, дома и админка.
// Запуск: cd server && npm install && npm start → http://localhost:3000 (WebSocket: /ws)
// Переменные окружения:
//   PORT, MAX_PLAYERS, SERVER_NAME
//   ADMIN_NAMES=Ivan_Petrov,Anna_Volkova — эти аккаунты получают админку 5 уровня при входе
//   DONATE_URL=https://... — страница оплаты монет (кнопка «Пополнить» в донате)
//   DATABASE_URL=postgres://... — хранить аккаунты в Postgres (иначе файл server/data/db.json)
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { join, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scryptSync, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { openStore, als, dbProxy } from './db.js';
import { initTerritory, terrMsg, terrWelcome, terrReset } from './territory.js'; // территории банд
import { KG } from './kg.js';
import { initThings, thingsMsg, thingsJoin, dropsNow } from './things.js'; // вещи: передать, выбросить, багажник, дом
import { initDonate, donMsg, donCmd, DON_HELP, carMsg, initCars, mergeCars, stateOf, lookOf, vipOf, vipSay, skinAllowed, lookCar, push as donPush, showLook } from './donate.js'; // донат и личный транспорт
import { voiceFrame } from './voice.js'; // голос рядом
import { initMarket, marketMsg, marketJoin, marketRenamed } from './market.js'; // рынок игроков
import { initFamily, famMsg, famLeave, famRenamed, famCar, famSay, tagOf } from './family.js'; // семьи
import { initStart, startMsg, startState } from './start.js'; // новичок: первый день
import { blocks, shielded } from './shield.js'; // защита новичка до 2 уровня
import { initMentors, mentorsMsg, mentorState } from './mentors.js'; // наставники
import { initFriends, friendsMsg, friendsState } from './friends.js'; // приведи друга
import { initFun, funMsg, funState } from './fun.js'; // гонки, трюки, машины на заказ
import { initHoliday, holidayMsg, holidayState } from './holiday.js'; // Новый год: подарки, салюты, снежки
import { initCity, cityMsg, cityState, renamed, saleNear } from './city.js'; // бизнесы, достижения, рейтинг
import { initBank, bankMsg, bankState, bankAccrue, bankRenamed, WANT_MAX } from './bank.js'; // банк: депозит и кредит
import { worldAt } from './world.js'; // общее время и погода для всех игроков

const PORT = Number(process.env.PORT) || 3000;
const MAX = Number(process.env.MAX_PLAYERS) || 200;
const NAME = process.env.SERVER_NAME || 'Vexorium · Официальный сервер';
const RU_WORLD = process.env.VX_WORLD === 'ru'; // второй сервер: своя карта и вечная зима (см. render.yaml)
const APP_PUBLIC_URL = (process.env.APP_PUBLIC_URL || '').trim().replace(/\/+$/, '');
const EMAIL_READY = !!(process.env.RESEND_API_KEY && process.env.EMAIL_FROM)
  && (/^https:\/\//i.test(APP_PUBLIC_URL) || /^http:\/\/localhost(?::\d+)?$/i.test(APP_PUBLIC_URL));
// админы: из переменной ADMIN_NAMES (5 уровень) и из файла server/admins.json { "Ник": уровень }
const ADMIN_LEVELS = new Map((process.env.ADMIN_NAMES || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean).map((n) => [n, 5]));
try { for (const [n, l] of Object.entries(JSON.parse(await readFile(new URL('./admins.json', import.meta.url), 'utf8')))) ADMIN_LEVELS.set(n.toLowerCase(), Math.max(1, Math.min(5, Number(l) || 1))); } catch { /* нет файла */ }
const ADMINS = ADMIN_LEVELS;
const WWW = join(fileURLToPath(new URL('.', import.meta.url)), '..', 'www');
// Версия игры на сервере: клиенты старее не пускаются в сетевую игру (нужно обновить приложение)
let GAME_VER = '0';
try { GAME_VER = JSON.parse(await readFile(join(WWW, 'version.json'), 'utf8')).version || '0'; } catch { /* нет файла */ }
const cmpVer = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return Math.sign(d); } return 0; };
const sha = (t) => createHash('sha256').update(String(t)).digest('hex');
const TOKEN_TTL = 180 * 864e5;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.glb': 'model/gltf-binary', '.hdr': 'application/octet-stream', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml' };

const _mainDb = await openStore();
const _ruDb = await openStore({ ns: 'ru2' }); // «Русская зима»: тот же процесс и база, но всё с чистого листа
const db = dbProxy(() => curW().db); // стор текущего мира (см. WORLDS ниже)
// ---------- два мира в одном процессе: основной (/ws) и «Русская зима» (/wsru), всё изолировано ----------
const WORLDS = {
  MAIN: { id: 'main', db: _mainDb, players: new Map(), houses: {}, st: {} },
  RU: { id: 'ru', db: _ruDb, players: new Map(), houses: {}, st: {} },
};
for (const w of Object.values(WORLDS)) {
  w.houses = (await w.db.getKV('houses')) || {};
  w.st = { city: {}, fam: {}, market: {}, bank: {}, terr: {}, promos: {}, plates: {}, races: {} };
  w.st.famBy = new Map(); w.st.wars = new Map(); w.st.ground = new Map();
}
let W = WORLDS.MAIN;
let players = WORLDS.MAIN.players;
let houses = WORLDS.MAIN.houses;
const setW = (w) => { if (w) { W = w; players = w.players; houses = w.houses; } };
function curW() { return als.getStore() || W; }
const FORCED_W = RU_WORLD ? WORLDS.RU : null; // старый отдельный сервис VX_WORLD=ru: весь процесс — мир RU

// ---------- утилиты ----------
const NAME_RE = /^[A-Z][a-z]{1,15}_[A-Z][a-z]{1,15}$/;
const num = (v, d = 0) => (Number.isFinite(v) ? v : d);
// высота, наклон вперёд и вбок у машины
const tilt = (a) => (Array.isArray(a) && a.length === 3 && a.every(Number.isFinite) ? [Math.max(-300, Math.min(2000, a[0])), Math.max(-3.2, Math.min(3.2, a[1])), Math.max(-3.2, Math.min(3.2, a[2]))] : undefined);
const int = (v, lo, hi, d = lo) => Math.max(lo, Math.min(hi, Math.floor(num(v, d))));
const clip = (t, n) => String(t ?? '').replace(/[\u0000-\u001f]/g, '').slice(0, n);
const key = (name) => String(name).toLowerCase();
const FACS = ['', 'police', 'fbi', 'army', 'gov', 'news', 'fire', 'medic', 'mafia', 'gang_north', 'gang_south', 'gang_east'];
const FAC_NAMES = { police: 'Полиция', fbi: 'ФБР', army: 'Армия', gov: 'Правительство', news: 'СМИ', fire: 'Пожарные', medic: 'Больница', mafia: 'Мафия', gang_north: 'Северные', gang_south: 'Южные', gang_east: 'Восточные' };
const fac = (v) => (FACS.includes(v) ? v : '');
const skinNum = (v) => int(v, 0, 63);
// ---------- оружие (зеркало таблицы клиента www/js/weapons.js) ----------
// cd — минимальная пауза между выстрелами (мс), range — дальность (м), dmg — урон
const WPN = {
  pistol: { cd: 340, range: 45, dmg: [20, 26] },
  shotgun: { cd: 900, range: 18, dmg: [38, 55] },
  rifle: { cd: 110, range: 75, dmg: [18, 24] },
  smg: { cd: 85, range: 35, dmg: [12, 17] },
  silenced: { cd: 400, range: 45, dmg: [22, 28] },
  deagle: { cd: 700, range: 50, dmg: [42, 55] },
  sawnoff: { cd: 450, range: 12, dmg: [40, 60] },
  spas: { cd: 500, range: 22, dmg: [34, 48] },
  uzi: { cd: 75, range: 32, dmg: [10, 15] },
  tec9: { cd: 80, range: 32, dmg: [11, 15] },
  m4: { cd: 100, range: 90, dmg: [20, 26] },
  sniper: { cd: 1600, range: 220, dmg: [95, 125] },
  rpg: { cd: 1600, range: 120, dmg: [120, 160], boom: 9 },
  grenade: { cd: 1300, range: 32, dmg: [100, 140], boom: 8 },
  molotov: { cd: 1300, range: 28, dmg: [40, 60], boom: 5 },
  knife: { melee: true },
  katana: { melee: true },
  taser: { cd: 1600, range: 9, dmg: [0, 0], stun: 3, law: true },
  baton: { melee: true, law: true },
  bat: { melee: true },
};
const LAW = ['police', 'fbi'];
const DEP = ['police', 'fbi', 'army', 'gov', 'medic', 'fire'];

// дальность, на которую слышно сообщение (метры); 0 — слышно всем
const HEAR = { say: 22, me: 22, do: 22, try: 22, roll: 22, shout: 65, w: 5, todo: 28 };
const wkey = (v) => (typeof v === 'string' && Object.hasOwn(WPN, v) ? v : '');
// оружие из сохранения: только известные виды, патроны 0..999, шокер и дубинка — только у силовиков
function cleanWeapons(w, faction) {
  const out = {};
  if (!w || typeof w !== 'object' || Array.isArray(w)) return out;
  for (const k of Object.keys(WPN)) {
    const n = int(Number(w[k]), 0, 999, 0);
    if (n > 0 && (!WPN[k].law || LAW.includes(faction) || (k === 'baton' && faction === 'army'))) out[k] = n;
  }
  return out;
}
// предметы из сохранения: только известные, по 0..999 штук
const cleanInv = (o) => Object.fromEntries(Object.keys(KG).map((k) => [k, int(Number(o && typeof o === 'object' ? o[k] : 0), 0, 999, 0)]));
const cleanTreasures = (o) => { const out = {}; if (o && typeof o === 'object') for (const [k, v] of Object.entries(o).slice(0, 200)) { const id = int(k, 0, 999, -1), at = int(v, 0, 4e12, 0); if (id >= 0 && at > 0) out[id] = at; } return out; };
const send = (p, o) => { if (p?.ws.readyState === 1) p.ws.send(JSON.stringify(o)); };
const sys = (p, text, color) => send(p, { t: 'sys', text, color });
function broadcast(obj, except) {
  const s = JSON.stringify(obj);
  for (const [id, p] of curW().players) if (id !== except && p.ws.readyState === 1) p.ws.send(s);
}
const admins = () => [...curW().players.values()].filter((p) => p.acc.admin > 0);
const toAdmins = (text, color = '#ff8787') => { for (const a of admins()) send(a, { t: 'sys', text, color }); };
// аккаунт по нику; прежний ник ведёт к тому же аккаунту (смена ника в donate.js)
async function getAcc(name) { let a = await db.getAccount(key(name)); for (let i = 0; a?.moved && i < 20; i++) a = await db.getAccount(key(a.moved)); return a?.moved ? null : a; }
const byName = (n) => [...players.values()].find((p) => key(p.name) === key(n));
const findP = (arg) => { const id = Number(arg); return players.get(id) || (arg ? byName(arg) : null); };

function hashPass(pass, salt = randomBytes(16).toString('hex')) {
  return { salt, hash: scryptSync(String(pass), salt, 32).toString('hex') };
}
function checkPass(acc, pass) {
  const h = scryptSync(String(pass), acc.salt, 32);
  const want = Buffer.from(acc.hash, 'hex');
  return want.length === h.length && timingSafeEqual(h, want);
}

// ---------- профиль ----------
function newProfile(name, d) {
  const f = d?.gender === 'f';
  return {
    name, gender: f ? 'f' : 'm', skin: f ? 16 : 0, age: int(d?.age, 18, 70, 21),
    cash: 50, bank: 0, level: 1, exp: 0, playedMin: 0, health: 100, armor: 0, hunger: 100,
    licenses: { car: false }, treasures: {}, cars: [], house: null,
    inv: { burger: 1, water: 1, medkit: 0, repair: 0, canister: 0, lockpick: 0, bottle: 0 },
    faction: null, frank: 1, fexp: 0, civSkin: f ? 16 : 0, wardrobe: [], wanted: 0, jailT: 0, pos: null,
    jobStats: {}, jobXp: {}, payAt: 0, payNext: 0, payN: 0, created: Date.now(), bumStart: true, weapons: {}, wsel: '',
    fines: [], paidFines: [], fineTotal: 0, fineN: 0, treasury: 0, treasuryN: 0, bankLog: [],
  };
}

const wallet = (p) => `${p.acc.profile.cash}|${p.acc.profile.bank}`;
const ROOM = 60000;
// Время в городе и число заказов присылает игра, а за них дают достижения: растут не быстрее настоящих. Победы и захваты считает сам сервер.
function counters(p, np, inc) {
  const now = Date.now(), min = Math.max(0, now - (p.cntAt || p.joined)) / 60000; p.cntAt = now;
  const was = num(np.playedMin); np.playedMin = Math.min(Math.max(was, num(inc.playedMin)), was + min * 1.05);
  const done = num(np.jobStats?.done); p.jobRoom = Math.min(40, (p.jobRoom ?? 5) + min * 8); const add = Math.min(Math.max(0, Math.floor(num(inc.jobStats?.done)) - done), Math.floor(p.jobRoom)); p.jobRoom -= add; np.jobStats = { done: done + add };
  // опыт работы по каждой работе и отметки PayDay: клиент присылает, но расти они могут не быстрее настоящей игры
  np.jobXp = jobXpIn(inc.jobXp, np.jobXp, p, min);
  np.payAt = Math.max(num(np.payAt), Math.min(num(inc.payAt), np.playedMin));
  np.payNext = Math.max(0, Math.min(num(inc.payNext, np.payNext || 0), np.playedMin + 30));
  np.payN = Math.max(num(np.payN), Math.min(int(inc.payN, 0, 1e6, 0), num(np.payN) + 1));
  np.paySlot = Math.max(0, Math.min(int(inc.paySlot, 0, 1e9, 0), Math.floor(Date.now() / 1800000) + 1)); // номер серверного слота PayDay
}
// опыт работы: список работ с очками, рост ограничен (не больше 400 очков за минуту игры)
const JOB_KEYS = ['loader', 'miner', 'taxi', 'courier', 'garbage', 'bus', 'gardener', 'porter', 'pizza', 'thief', 'truck', 'guard', 'ownTaxi'];
function jobXpIn(inc, old, p, min) {
  const out = {}, src = inc && typeof inc === 'object' ? inc : {};
  let room = Math.floor(min * 400) + 60;
  for (const k of JOB_KEYS) {
    const was = num(old?.[k]?.xp), wasDone = num(old?.[k]?.done);
    const want = Math.max(0, Math.floor(num(src[k]?.xp)) - was);
    const add = Math.min(want, room); room -= add;
    const xp = was + add;
    if (xp > 0) out[k] = { xp: Math.min(xp, 1e6), done: Math.max(wasDone, Math.min(int(src[k]?.done, 0, 1e6, 0), wasDone + add + 1)) };
  }
  return out;
}
// Штрафы и выписка по счёту: список приходит от клиента, поэтому каждая запись проверяется и урезается до нужных полей
const fineKind = (k) => (k === 'light' || k === 'court' ? k : 'police');
function finesIn(np, inc, old) {
  const fine = (f) => f && typeof f === 'object' && int(f.sum, 0, 10000, 0) >= 50;
  const open = Array.isArray(inc.fines) ? inc.fines.slice(-25).filter(fine).map((f) => ({
    id: int(f.id, 0, 2e9, 0), sum: int(f.sum, 50, 10000), reason: clip(f.reason, 80) || 'Нарушение ПДД', by: clip(f.by, 40) || 'Полиция',
    kind: fineKind(f.kind), officer: int(f.officer, 0, 1e9, 0), at: int(f.at, 0, 4e12, 0),
  })) : null;
  if (open) np.fines = open;
  else if (!Array.isArray(old.fines)) np.fines = [];
  const paid = Array.isArray(inc.paidFines) ? inc.paidFines.slice(-20).filter((f) => f && typeof f === 'object' && int(f.sum, 0, 10000, 0) > 0).map((f) => ({
    sum: int(f.sum, 1, 10000), reason: clip(f.reason, 80), by: clip(f.by, 40), at: int(f.at, 0, 4e12, 0),
  })) : null;
  if (paid) np.paidFines = paid;
  else if (!Array.isArray(old.paidFines)) np.paidFines = [];
  // казна и счётчики только растут, и не быстрее чем может быть штрафов (25 новых штрафов по 10 000 за одно сохранение — с запасом)
  for (const k of ['fineTotal', 'fineN', 'treasury', 'treasuryN']) {
    const was = int(old[k], 0, 1e9, 0), v = int(inc[k], 0, 1e9, was);
    np[k] = v < was ? was : Math.min(v, was + (k.endsWith('N') ? 60 : 250000));
  }
  if (Array.isArray(inc.bankLog)) np.bankLog = inc.bankLog.slice(-30).filter((e) => e && typeof e === 'object').map((e) => ({ text: clip(e.text ?? e.t, 80), sum: int(e.sum, -1e9, 1e9, 0), at: int(e.at, 0, 4e12, 0) }));
  else if (!Array.isArray(old.bankLog)) np.bankLog = [];
}

// Проверка сохранения от клиента: деньги и уровень не могут вырасти больше, чем позволяет игра.
function acceptSave(p, incoming) {
  const acc = p.acc, old = acc.profile;
  if (!incoming || typeof incoming !== 'object') return;
  if (JSON.stringify(incoming).length > 24000) return;
  const np = { ...old };
  for (const k of [Date.now() - (p.invAt || 0) < 1500 ? '' : 'inv', 'licenses', 'wardrobe', 'pos', 'daily', 'streak', 'treasures']) if (incoming[k] !== undefined && JSON.stringify(incoming[k]).length < 6000) np[k] = incoming[k];
  if (np.inv !== old.inv) np.inv = cleanInv(np.inv);
  np.treasures = cleanTreasures(np.treasures);
  for (const k of ['tut', 'benefitTaken', 'introShown', 'bumStart', 'duty', 'civSkin', 'begTotal', 'captureCd', 'gender', 'age']) if (incoming[k] !== undefined && typeof incoming[k] !== 'object') np[k] = incoming[k];
  np.cars = mergeCars(acc, incoming.cars); // машины — только через сервер
  np.skin = skinNum(incoming.skin);
  if (!skinAllowed(acc, np.skin)) np.skin = skinNum(old.skin);
  if (!skinAllowed(acc, np.civSkin)) np.civSkin = 0;
  np.health = int(incoming.health, 0, 100);
  np.armor = int(incoming.armor, 0, 100);
  np.hunger = int(incoming.hunger, 0, 100);
  np.wanted = int(incoming.wanted, 0, 5);
  np.jailT = Math.max(num(incoming.jailT), p.adminJail > Date.now() ? (p.adminJail - Date.now()) / 1000 : 0);
  counters(p, np, incoming);
  const bi = bankAccrue(acc, np.playedMin); // депозит и кредит: проценты за PayDay-периоды
  if (bi && (bi.depInt || bi.crInt || bi.wantUp)) {
    if (bi.wantUp) { np.wanted = Math.min(WANT_MAX, (np.wanted || 0) + bi.wantUp); p.w = np.wanted; }
    send(p, { t: 'bank', depInt: bi.depInt, crInt: bi.crInt, wantUp: bi.wantUp, dep: bi.dep, left: bi.left, debt: bi.debt, wanted: np.wanted });
  }
  // уровень: не больше +1 за сохранение (админ может выставить через /setlevel)
  np.level = int(incoming.level, 1, 200, old.level);
  if (np.level > old.level + 1) { np.level = old.level + 1; flag(p, `уровень ${old.level}→${incoming.level}`); }
  // и не раньше, чем набирается опыт за PayDay: с запасом на бонусы за задания дня
  if (np.level > old.level) { if (acc.lvMin != null && np.playedMin - acc.lvMin < 5 * (4 + 2 * old.level) * 0.45) np.level = old.level; else acc.lvMin = np.playedMin; }
  np.exp = int(incoming.exp, 0, 1e7);
  // организация: ранг растёт не быстрее чем на 1
  const f = fac(incoming.faction || '');
  np.faction = f || null;
  np.frank = int(incoming.frank, 1, 6, 1);
  if (f && f === old.faction && np.frank > (old.frank || 1) + 1) np.frank = (old.frank || 1) + 1;
  if (f && f !== old.faction && !p.inviteOk?.[f]) np.frank = 1;
  if (acc.leader && acc.leader !== f) acc.leader = null;
  np.fexp = int(incoming.fexp, 0, 1e6);
  np.weapons = Date.now() - (p.gunAt || 0) < 1500 ? old.weapons || {} : cleanWeapons(incoming.weapons, np.faction);
  np.wsel = np.weapons[wkey(incoming.wsel)] ? wkey(incoming.wsel) : '';
  np.house = old.house; // дом — только через сервер
  finesIn(np, incoming, old);
  // деньги: рост ограничен (заработок в минуту + переводы и выдача от админа)
  const now = Date.now();
  const before = num(old.cash) + num(old.bank);
  const cash = Math.max(0, Math.floor(num(incoming.cash, old.cash)));
  const bank = Math.max(0, Math.floor(num(incoming.bank, old.bank)));
  if (now - (p.moneyAt || 0) < 1500) { acc.profile = np; db.putAccount(key(acc.name), acc); return; } // сервер только что менял деньги: ждём следующего сохранения
  // запас на рост: 6000 в минуту, копится до 60 000; потраченное возвращается в запас, поэтому частые сохранения денег не добавляют
  acc.room = Math.min(ROOM, (acc.room ?? ROOM) + 6000 * Math.max(0, now - (acc.roomAt || now)) / 60000); acc.roomAt = now;
  const diff = cash + bank - before, gift = Math.min(Math.max(0, diff), p.allowance || 0);
  if (diff - gift > acc.room) {
    flag(p, `деньги ${before} → ${cash + bank}, запас ${Math.round(acc.room)}`);
    send(p, { t: 'adm', a: 'money_set', cash: old.cash, bank: old.bank });
  } else {
    np.cash = cash; np.bank = bank;
    p.allowance = (p.allowance || 0) - gift; acc.room = Math.min(ROOM, acc.room - (diff - gift));
  }
  acc.profile = np;
  db.putAccount(key(acc.name), acc);
}

function flag(p, what) {
  console.log(`[античит] ${p.name}: ${what}`);
  toAdmins(`[Античит] ${p.name}[${p.id}]: ${what}`, '#ff6b6b');
}

const forgotIpRates = new Map(), forgotNameRates = new Map(), emailBindRates = new Map();
const resetIpRates = new Map(), verifyRates = new Map();
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const EMAIL_TOKEN_TTL = 30 * 60 * 1000;

function takeRate(map, id, limit, windowMs) {
  const now = Date.now();
  let r = map.get(id);
  if (!r || r.until <= now) { r = { count: 0, until: now + windowMs }; map.set(id, r); }
  if (r.count >= limit) return false;
  r.count++;
  if (map.size > 4000) for (const [k, v] of map) if (v.until <= now) map.delete(k);
  return true;
}
function normalizeEmail(v) {
  const email = clip(v, 254).trim().toLowerCase();
  return email.length <= 254 && EMAIL_RE.test(email) ? email : '';
}
function safeHashEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !/^[a-f0-9]{64}$/i.test(a) || !/^[a-f0-9]{64}$/i.test(b)) return false;
  return timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}
function escapeHtml(v) {
  return String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}
function accountActionUrl(mode, name, token) {
  return APP_PUBLIC_URL + '/account-email.html?mode=' + encodeURIComponent(mode) + '&name=' + encodeURIComponent(name) + '&token=' + encodeURIComponent(token);
}
async function sendAccountEmail(to, mode, name, token) {
  if (!EMAIL_READY) throw new Error('Email delivery is not configured');
  const url = accountActionUrl(mode, name, token), reset = mode === 'reset';
  const subject = reset ? 'Сброс пароля VEXORIUM' : 'Подтверждение почты VEXORIUM';
  const action = reset ? 'Задать новый пароль' : 'Подтвердить почту';
  const heading = reset ? 'Восстановление доступа' : 'Подтверждение адреса почты';
  const description = reset
    ? 'Для аккаунта ' + escapeHtml(name) + ' запрошен сброс пароля. Ссылка действует 30 минут и используется один раз.'
    : 'Подтвердите, что этот адрес принадлежит вам, чтобы восстановить доступ к аккаунту ' + escapeHtml(name) + '. Ссылка действует 30 минут.';
  const html = '<div style="margin:0;padding:32px 16px;background:#101014;color:#f5f5f5;font-family:Arial,sans-serif"><div style="max-width:520px;margin:auto;padding:28px;background:#1b1b22;border:1px solid #34343d;border-radius:16px"><div style="font-size:12px;letter-spacing:3px;color:#ff5353;font-weight:bold">VEXORIUM ROLEPLAY</div><h1>' + heading + '</h1><p style="color:#c8c8d0;line-height:1.6">' + description + '</p><p style="margin:28px 0"><a href="' + escapeHtml(url) + '" style="display:inline-block;padding:14px 22px;background:#d92e3b;color:white;text-decoration:none;border-radius:9px;font-weight:bold">' + action + '</a></p><p style="font-size:12px;color:#999">Если вы не запрашивали это действие, проигнорируйте письмо. Никому не сообщайте ссылку.</p></div></div>';
  const textBody = heading + '\n\n' + description + '\n\n' + action + ': ' + url + '\n\nЕсли вы не запрашивали это действие, проигнорируйте письмо.';
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'Content-Type': 'application/json', 'Idempotency-Key': (reset ? 'password-reset/' : 'email-verify/') + sha(token) },
    body: JSON.stringify({ from: process.env.EMAIL_FROM, to: [to], subject, html, text: textBody }),
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) { console.error('[email] provider error:', response.status); throw new Error('Email provider rejected the message'); }
}
async function readJsonBody(req) {
  const chunks = []; let size = 0;
  for await (const chunk of req) { size += chunk.length; if (size > 4096) { const e = new Error('Request too large'); e.status = 413; throw e; } chunks.push(chunk); }
  const raw = Buffer.concat(chunks).toString('utf8'), body = raw ? JSON.parse(raw) : {};
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Invalid JSON');
  return body;
}
async function requestPasswordReset(body, ip) {
  if (!EMAIL_READY) return { status: 503, body: { ok: false, message: 'Восстановление почты пока не настроено на сервере. Попробуйте позже.' } };
  if (!takeRate(forgotIpRates, ip, 5, 15 * 60 * 1000)) return { status: 429, body: { ok: false, message: 'Слишком много запросов. Попробуйте позже.' } };
  const name = clip(body.name, 32).trim();
  const generic = { ok: true, message: 'Если аккаунт существует и к нему привязана подтверждённая почта, письмо для сброса пароля отправлено.' };
  if (!NAME_RE.test(name) || !takeRate(forgotNameRates, key(name), 1, 60 * 1000)) return { status: 200, body: generic };
  const acc = await getAcc(name);
  if (!acc || !acc.email || !acc.emailVerifiedAt) return { status: 200, body: generic };
  const token = randomBytes(32).toString('hex');
  acc.passwordReset = { hash: sha(token), email: acc.email, expiresAt: Date.now() + EMAIL_TOKEN_TTL };
  await db.putAccount(key(acc.name), acc); if (db.flush) await db.flush();
  try { await sendAccountEmail(acc.email, 'reset', acc.name, token); }
  catch (e) { delete acc.passwordReset; await db.putAccount(key(acc.name), acc); if (db.flush) await db.flush(); console.error('[email] reset delivery failed:', e.message); }
  return { status: 200, body: generic };
}
async function resetAccountPassword(body, ip) {
  if (!takeRate(resetIpRates, ip, 10, 15 * 60 * 1000)) return { status: 429, body: { ok: false, message: 'Слишком много попыток. Попробуйте позже.' } };
  const name = clip(body.name, 32).trim(), token = typeof body.token === 'string' ? body.token.slice(0, 128) : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!NAME_RE.test(name) || password.length < 8 || password.length > 32) return { status: 400, body: { ok: false, message: 'Пароль должен содержать от 8 до 32 символов.' } };
  const acc = await getAcc(name), reset = acc?.passwordReset;
  if (!reset || !Number.isFinite(reset.expiresAt) || reset.expiresAt < Date.now() || !acc.emailVerifiedAt || reset.email !== acc.email || !safeHashEqual(reset.hash, sha(token)))
    return { status: 400, body: { ok: false, message: 'Ссылка недействительна или срок её действия истёк. Запросите новое письмо.' } };
  const credentials = hashPass(password);
  acc.salt = credentials.salt; acc.hash = credentials.hash; acc.tokens = []; delete acc.passwordReset;
  await db.putAccount(key(acc.name), acc); if (db.flush) await db.flush();
  const active = byName(acc.name); if (active) active.ws.close(4001, 'password-reset');
  return { status: 200, body: { ok: true, message: 'Пароль изменён. Теперь войдите в игру с новым паролем.' } };
}
async function verifyAccountEmail(body, ip) {
  if (!takeRate(verifyRates, ip, 12, 15 * 60 * 1000)) return { status: 429, body: { ok: false, message: 'Слишком много попыток. Попробуйте позже.' } };
  const name = clip(body.name, 32).trim(), token = typeof body.token === 'string' ? body.token.slice(0, 128) : '';
  if (!NAME_RE.test(name)) return { status: 400, body: { ok: false, message: 'Ссылка недействительна.' } };
  const acc = await getAcc(name), pending = acc?.emailVerification;
  if (!pending || !Number.isFinite(pending.expiresAt) || pending.expiresAt < Date.now() || !safeHashEqual(pending.hash, sha(token)))
    return { status: 400, body: { ok: false, message: 'Ссылка недействительна или срок её действия истёк. Запросите письмо повторно.' } };
  const all = await db.allAccounts();
  const owner = all.find((other) => other && key(other.name) !== key(acc.name) && other.emailVerifiedAt && normalizeEmail(other.email) === pending.email);
  if (owner) return { status: 409, body: { ok: false, message: 'Этот адрес уже привязан к другому аккаунту.' } };
  acc.email = pending.email; acc.emailVerifiedAt = Date.now(); delete acc.emailVerification; delete acc.passwordReset;
  await db.putAccount(key(acc.name), acc); if (db.flush) await db.flush();
  return { status: 200, body: { ok: true, message: 'Почта успешно подтверждена. Теперь она подходит для восстановления пароля.' } };
}
async function accountAction(p, m) {
  const id = clip(m.id, 64), reply = (data) => send(p, { t: 'account_result', id, ...data });
  if (m.a === 'email_status') return reply({ ok: true, email: p.acc.email || '', verified: !!p.acc.emailVerifiedAt, pendingEmail: p.acc.emailVerification?.email || '', pendingExpiresAt: p.acc.emailVerification?.expiresAt || 0 });
  if (m.a !== 'email_bind') return reply({ ok: false, error: 'Неизвестное действие аккаунта.' });
  if (!EMAIL_READY) return reply({ ok: false, error: 'Отправка почты пока не настроена на сервере. Обратитесь к администрации.' });
  const email = normalizeEmail(m.email);
  if (!email) return reply({ ok: false, error: 'Введите корректный адрес электронной почты.' });
  if (p.acc.emailVerifiedAt && p.acc.email === email) return reply({ ok: true, message: 'Эта почта уже подтверждена.' });
  if (!takeRate(emailBindRates, key(p.name), 1, 60000)) return reply({ ok: false, error: 'Повторно отправить письмо можно через минуту.' });
  const all = await db.allAccounts();
  const owner = all.find((other) => other && key(other.name) !== key(p.name) && other.emailVerifiedAt && normalizeEmail(other.email) === email);
  if (owner) return reply({ ok: false, error: 'Этот адрес уже привязан к другому аккаунту.' });
  const token = randomBytes(32).toString('hex'), previous = p.acc.emailVerification;
  p.acc.emailVerification = { email, hash: sha(token), expiresAt: Date.now() + EMAIL_TOKEN_TTL };
  await db.putAccount(key(p.name), p.acc); if (db.flush) await db.flush();
  try { await sendAccountEmail(email, 'verify', p.name, token); }
  catch (e) {
    if (previous) p.acc.emailVerification = previous; else delete p.acc.emailVerification;
    await db.putAccount(key(p.name), p.acc); if (db.flush) await db.flush();
    console.error('[email] verify delivery failed:', e.message);
    return reply({ ok: false, error: 'Не удалось отправить письмо. Проверьте настройки почты сервера или попробуйте позже.' });
  }
  return reply({ ok: true, message: 'Письмо отправлено. Откройте ссылку в письме, чтобы подтвердить адрес.' });
}

// ---------- файлы GTA для страницы ----------
// Google Диск не отдаёт файлы страницам браузера и iPhone, поэтому сервер передаёт их от себя, ничего не храня (www/js/gtafiles.js)
async function sendPack(id, req, res) {
  const cors = { 'access-control-allow-origin': '*' };
  let p = null;
  try { p = JSON.parse(await readFile(join(WWW, 'assets/private.json'), 'utf8')).packs.find((x) => ['gta', 'gtaru'].includes(x.dir) && x.id === id); } catch { /* нет списка */ }
  if (!p || req.method !== 'GET') { res.writeHead(404, cors); res.end('Not found'); return; }
  const ctl = new AbortController(); res.on('close', () => ctl.abort());
  try {
    const r = await fetch(p.url, { signal: ctl.signal });
    if (!r.ok || Number(r.headers.get('content-length') || p.size) !== p.size) throw new Error('HTTP ' + r.status);
    res.writeHead(200, { ...cors, 'content-type': 'application/octet-stream', 'content-length': p.size, 'cache-control': 'public, max-age=86400' });
    await pipeline(Readable.fromWeb(r.body), res);
  } catch (e) {
    if (!ctl.signal.aborted) console.error('[gtapack]', id, e.message);
    if (res.headersSent) res.destroy(); else { res.writeHead(502, cors); res.end('Bad gateway'); }
  }
}

// ---------- HTTP: статика клиента и /status ----------
const zipped = new Map();
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname.startsWith('/api/')) {
    const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'content-type' };
    if (req.method === 'OPTIONS') { res.writeHead(204, headers); res.end(); return; }
    if (req.method !== 'POST') { res.writeHead(405, headers); res.end(JSON.stringify({ ok: false, message: 'Method not allowed' })); return; }
    let body;
    try { body = await readJsonBody(req); } catch (e) { res.writeHead(e.status || 400, headers); res.end(JSON.stringify({ ok: false, message: e.status === 413 ? 'Слишком большой запрос.' : 'Некорректный запрос.' })); return; }
    const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
    let result;
    try {
      if (url.pathname === '/api/auth/forgot') result = await requestPasswordReset(body, ip);
      else if (url.pathname === '/api/auth/reset') result = await resetAccountPassword(body, ip);
      else if (url.pathname === '/api/account/verify-email') result = await verifyAccountEmail(body, ip);
      else result = { status: 404, body: { ok: false, message: 'Not found' } };
    } catch (e) { console.error('[account api]', e); result = { status: 500, body: { ok: false, message: 'Временная ошибка сервера. Попробуйте позже.' } }; }
    res.writeHead(result.status, headers); res.end(JSON.stringify(result.body)); return;
  }
  if (url.pathname === '/status' || url.pathname === '/statusru') {
    const ru = url.pathname === '/statusru' || !!FORCED_W;
    const w = ru ? WORLDS.RU : WORLDS.MAIN;
    res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'timing-allow-origin': '*', 'cache-control': 'no-store' }); // timing: лаунчер видит точное время ответа
    res.end(JSON.stringify({ name: ru ? 'Vexorium · Русская зима' : NAME, online: w.players.size, max: MAX, accounts: true, ru: ru ? 1 : 0 }));
    return;
  }
  if (url.pathname.startsWith('/gtapack/')) { await sendPack(url.pathname.slice(9), req, res); return; }
  let decoded;
  try { decoded = decodeURIComponent(url.pathname); } catch { res.writeHead(400); res.end(); return; }
  let path = normalize(decoded).replace(/^([/\\])+/, '');
  if (path === '' || path.endsWith('/')) path += 'index.html';
  if (path.includes('..')) { res.writeHead(400); res.end(); return; }
  try {
    const file = join(WWW, path);
    const st = await stat(file);
    // ETag: телефон не скачивает заново файлы, которые не менялись (ответ 304)
    const etag = `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`;
    const headers = { 'content-type': TYPES[extname(path)] || 'application/octet-stream', 'cache-control': path === 'version.json' ? 'no-store' : 'no-cache', 'access-control-allow-origin': '*', etag };
    if (req.headers['if-none-match'] === etag && path !== 'version.json') { res.writeHead(304, headers); res.end(); return; }
    let data = await readFile(file);
    // сжимаем код и тексты: на медленной сети они загружаются в разы быстрее
    if (/\.(html|js|css|json|webmanifest)$/.test(path)) {
      headers.vary = 'accept-encoding';
      if (/\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
        let z = zipped.get(file);
        if (z?.etag !== etag) zipped.set(file, (z = { etag, data: gzipSync(data) }));
        data = z.data;
        headers['content-encoding'] = 'gzip';
      }
    }
    res.writeHead(200, headers);
    res.end(data);
  } catch {
    res.writeHead(404); res.end('Not found');
  }
});

const wss = new WebSocketServer({ server, maxPayload: 32768 }); // путь /ws — основной мир, /wsru — «Русская зима»
let nextId = 1;
const freeIds = [];
const pub = (p) => ({ id: p.id, name: p.name, skin: p.skin, x: p.x, z: p.z, f: p.f, w: p.w, adm: p.acc.admin > 0 ? 1 : 0, ...lookOf(p.acc) });

wss.on('connection', (ws, req) => {
  const pathname = (() => { try { return new URL(req.url || '/ws', 'http://x').pathname; } catch { return '/ws'; } })();
  if (pathname !== '/ws' && pathname !== '/wsru') { ws.close(); return; }
  const w = FORCED_W || (pathname === '/wsru' ? WORLDS.RU : WORLDS.MAIN);
  // без этого обработчика ошибка одного соединения роняет весь сервер
  ws.on('error', (e) => console.warn('ws', e.message));
  let p = null;
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  let authTries = 0;
  ws.on('message', async (raw, bin) => {
    setW(p ? p.world : w);
    if (bin) { if (p) try { voiceFrame(p, raw, players); } catch (e) { console.error('voice', e); } return; }
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!p) {
      if (m.t !== 'auth' || ws.authBusy) return;
      ws.authBusy = true;
      try { p = await auth(ws, m, ip, ++authTries); } catch (e) { console.error('auth', e); } finally { ws.authBusy = false; }
      return;
    }
    if (m.t === 'account') {
      if (ws.accountActionBusy) { send(p, { t: 'account_result', id: clip(m.id, 64), ok: false, error: 'Предыдущий запрос ещё обрабатывается.' }); return; }
      ws.accountActionBusy = true;
      try { await accountAction(p, m); }
      catch (e) { console.error('account action', e); send(p, { t: 'account_result', id: clip(m.id, 64), ok: false, error: 'Не удалось выполнить действие. Попробуйте позже.' }); }
      finally { ws.accountActionBusy = false; }
      return;
    }
    try { handle(p, m); } catch (e) { console.error('handle', e); }
  });
  ws.on('close', () => {
    if (p) setW(p.world);
    if (!p || players.get(p.id) !== p) return;
    if (p.duel) duelEnd(p.duel, p.duel.a === p ? p.duel.b : p.duel.a, 'соперник вышел из игры');
    for (const q of players.values()) if (q !== p && q.v?.d === p.id && (q.v.seat || 0) > 0) { q.v = null; send(q, { t: 'seatfail', reason: 'Водитель отключился — вы вышли из автомобиля' }); }
    players.delete(p.id);
    freeIds.push(p.id);
    freeIds.sort((a, b) => a - b);
    p.acc.lastSeen = Date.now(); famLeave(p);
    db.putAccount(key(p.name), p.acc);
    broadcast({ t: 'leave', id: p.id });
    console.log(`- ${p.name} [${p.id}] (${players.size})`);
  });
});

async function auth(ws, m, ip, tries) {
  const fail = (error, extra = {}) => { ws.send(JSON.stringify({ t: 'authfail', error, ...extra })); if (tries > 5) ws.close(); return null; };
  if (cmpVer(m.v || '0', GAME_VER) < 0) return fail(`Вышло обновление Vexorium v${GAME_VER}. Обновите игру, чтобы играть по сети.`, { update: GAME_VER });
  const name = clip(m.name, 32);
  if (!NAME_RE.test(name)) return fail('Ник должен быть в формате Имя_Фамилия латиницей');
  if (m.mode !== 'token' && String(m.pass || '').length < 4) return fail('Пароль должен быть не короче 4 символов');
  const k = key(name);
  let acc = m.mode === 'reg' ? await db.getAccount(k) : await getAcc(name);
  let old = byName(acc?.name || name);
  if (m.mode === 'reg') {
    if (acc) return fail('Этот ник уже занят на сервере');
    if (players.size >= MAX) return fail('Сервер заполнен');
    acc = { name, ...hashPass(m.pass), admin: 0, created: Date.now(), ip, profile: newProfile(name, m.profile) };
    await db.putAccount(k, acc);
    console.log(`[рег] ${name} (${ip})`);
  } else {
    if (!acc) return fail('Аккаунт не найден. Зарегистрируйтесь.');
    if (m.mode === 'token') {
      const h = sha(m.token || '');
      acc.tokens = (acc.tokens || []).filter((x) => Date.now() - x.at < TOKEN_TTL);
      if (!m.token || !acc.tokens.some((x) => x.h === h)) return fail('Сохранённый вход устарел — введите пароль', { relogin: 1 });
    } else if (!checkPass(acc, m.pass)) return fail('Неверный пароль');
    if (players.size >= MAX && !old) return fail('Сервер заполнен');
  }
  // «Запомнить меня»: выдаём токен устройства (на сервере хранится только его хеш)
  let token = null;
  if (m.remember && m.mode !== 'token') {
    token = randomBytes(24).toString('hex');
    acc.tokens = [...(acc.tokens || []).filter((x) => Date.now() - x.at < TOKEN_TTL), { h: sha(token), at: Date.now() }].slice(-5);
  } else if (m.mode === 'token') token = m.token;
  if (acc.ban && acc.ban.until > Date.now()) {
    const left = acc.ban.until > 9e12 ? 'навсегда' : `до ${new Date(acc.ban.until).toLocaleString('ru-RU')}`;
    return fail(`Аккаунт заблокирован ${left}. Причина: ${acc.ban.reason} (админ ${acc.ban.by})`);
  }
  if (old) {
    sys(old, 'В ваш аккаунт выполнен вход с другого устройства');
    players.delete(old.id);
    freeIds.push(old.id);
    freeIds.sort((a, b) => a - b);
    old.ws.close(4002, 'session-replaced');
  }
  const own = key(acc.name);
  if (ADMINS.has(own) && (acc.admin || 0) < ADMINS.get(own)) acc.admin = ADMINS.get(own);
  const id = freeIds.length ? freeIds.shift() : nextId++;
  const pr = acc.profile;
  initCars(acc); if (pr.name !== acc.name) pr.name = acc.name; const back = thingsJoin(acc), news = marketJoin(acc);
  if (!skinAllowed(acc, pr.skin)) pr.skin = 0;
  const p = { id, ws, acc, world: W, name: acc.name, ip, skin: pr.skin, f: fac(pr.faction || ''), w: pr.wanted || 0, x: pr.pos?.x || 0, z: pr.pos?.z || 0, ry: 0, s: 0, a: 'walk', v: null, joined: Date.now(), lastChat: 0, lastAct: 0, allowance: 0, inviteOk: {}, hp: int(pr.health, 0, 100, 100), wp: '', lastShot: {}, vip: vipOf(acc) };
  players.set(id, p);
  acc.lastIp = ip; acc.lastSeen = Date.now();
  db.putAccount(own, acc);
  send(p, { t: 'welcome', id, token, ru: W.id === 'ru' ? 1 : 0, don: stateOf(acc), city: cityState(), bk: bankState(acc), ny: holidayState(acc), nb: startState(acc), fun: funState(acc), fr: friendsState(acc), mt: mentorState(p), things: { drops: dropsNow(), back }, news, vox: 1, room: Math.floor(Math.min(ROOM, (acc.room ?? ROOM) + 6000 * Math.max(0, Date.now() - (acc.roomAt || Date.now())) / 60000)), profile: pr, admin: acc.admin || 0, leader: acc.leader || null, houses, name: NAME, players: [...players.values()].filter((q) => q !== p).map(pub) });
  broadcast({ t: 'join', p: pub(p) }, id);
  terrWelcome(p); // территории банд
  if (acc.admin) toAdmins(`[A] Администратор ${acc.name} (${acc.admin} lvl) зашёл на сервер`, '#ffa8a8');
  console.log(`+ ${acc.name} [${id}] (${players.size})`);
  return p;
}

// число мест у транспорта GTA SA (у остальных — 4)
const SEATS = { scooter: 1, moto: 1, sport: 2, muscle: 2, van: 2, m5f90: 5, m5gold: 5, gaz3110: 5, vesta: 5, gazm1: 5, paz3205: 6, gaz66: 2 };
for (const [n, l] of Object.entries({ 1: 'predator rhino rcbandit squalo pizzaboy speeder reefer tropic pcj600 faggio freeway rcbaron rcraider sanchez quad coastg dinghy rustler bmx marquis baggage dozer jetmax rcgoblin bike mtbike cropdust stunt hydra fcr900 nrg500 copbike forklift tractor combine vortex rctiger kart mower sweeper bf400 tug wayfarer dodo rccam launch', 2: 'bravura buffalo linerun dumper firetruk trash manana infernus voodoo mule cheetah leviathn esperant bobcat mrwhoop bfinject hunter banshee barracks hotknife artict1 previon stallion romero packer monster seaspar tram artict2 turismo flatbed yankee caddy skimmer sparrow hermes sabre zr350 walton comet maverick vcnmav rancher virgo hotring sandking blistac polmav benson mesa hotrina hotrinb rnchlure supergt journey beagle petro rdtrain majestic buccanee shamal cement towtruck fortune cadrona fbitruck feltzer remingtn slamvan blade freight streak bullet clover sadler firela hustler cargobob tampa utility nevada yosemite windsor monstera monsterb uranus jester elegy raindanc flash bandito freiflat streakc duneride broadway tornado at400 dft30 petrotr euros hotdog club freibox artict3 androm copcarru picador swatvan alpha phoenix sadlshit bagboxa bagboxb tugstair farmtr1 utiltr1' })) for (const m of l.split(' ')) SEATS[m] = Math.max(1, Math.min(5, +n));

function handle(p, m) {
  setW(p.world);
  switch (m.t) {
    case 'st':
      if (p.frozen) return;
      p.mp = m.mp === 'sa' ? 'sa' : undefined; p.y = num(m.y); // карта и высота
      p.x = num(m.x); p.z = num(m.z); p.ry = num(m.ry); p.s = num(m.s); p.a = clip(m.a, 10);
      if (m.k != null && skinAllowed(p.acc, skinNum(m.k))) p.skin = skinNum(m.k);
      if (m.f != null) p.f = fac(m.f);
      if (m.w != null) p.w = int(m.w, 0, 5);
      p.wp = p.acc.profile.weapons?.[wkey(m.wp)] ? wkey(m.wp) : '';
      p.i = clip(m.i, 24); // интерьер здания
      if (m.h != null) {
        // здоровье: после урона от сервера клиент не может «вылечиться» мгновенно
        const h = int(Number(m.h), 0, 100, p.hp);
        p.hp = Date.now() - (p.hurtAt || 0) < 1500 ? Math.min(h, p.hp) : h;
      }
      if (!m.v || typeof m.v !== 'object') p.v = null;
      else {
        const model = clip(m.v.m, 10), seat = int(m.v.seat, 0, 4, 0), driverId = int(m.v.d, 1, 1000000, p.id);
        const seats = SEATS[model] || 4;
        const state = { m: model, c: clip(m.v.c, 9), ry: num(m.v.ry), sp: num(m.v.sp), em: LAW.includes(p.acc.profile?.faction) && !!m.v.em, lk: !!m.v.lk, d: driverId, seat, occ: int(m.v.occ, 0, 31, 0), dg: seat === 0 && driverId === p.id && typeof m.v.dg === 'string' ? clip(m.v.dg, 900) : undefined, tl: tilt(m.v.tl) };
        if (seat === 0 && driverId === p.id) p.v = Object.assign(state, lookCar(p, m.v.ci, model));
        else {
          const driver = players.get(driverId);
          const occupied = [...players.values()].some((q) => q !== p && q.v?.d === driverId && q.v?.seat === seat);
          const nearDriver = driver && Math.hypot(driver.x - p.x, driver.z - p.z) < 14;
          const alreadySeated = p.v?.d === driverId && p.v?.seat === seat;
          const valid = seat > 0 && seat < seats && driver && driver.v?.d === driverId && driver.v?.seat === 0 && driver.v?.m === model && (!driver.v.lk || alreadySeated) && (!(driver.v.occ & (1 << seat)) || alreadySeated) && nearDriver && !occupied;
          if (valid) p.v = state;
          else { p.v = null; if (Date.now() - (p.seatFailAt || 0) > 2500) { p.seatFailAt = Date.now(); send(p, { t: 'seatfail', reason: occupied ? 'Это место уже занял другой пассажир' : 'Не удалось занять пассажирское место' }); } }
        }
      }
      break;
    case 'save': { const green = shielded(p.acc); acceptSave(p, m.p); if (green && !shielded(p.acc)) showLook(p); break; }
    case 'vox': p.voxOff = !m.on; break; // голосовой чат выключен в настройках
    case 'chat': {
      const now = Date.now();
      if (now - p.lastChat < 600) return;
      p.lastChat = now;
      if (p.acc.mute > now) { sys(p, `У вас бан чата ещё ${Math.ceil((p.acc.mute - now) / 60000)} мин.`, '#ff6b6b'); return; }
      const k = ['say', 'shout', 'me', 'do', 'try', 'roll', 'ooc', 'ad', 'fac', 'w', 'todo', 'dep', 'vip', 'fam'].includes(m.k) ? m.k : 'say';
      const text = clip(m.text, 120);
      if (!text) return;
      if (k === 'dep' && !DEP.includes(p.f)) return;
      if (k === 'fam') { if (!famSay(p, text)) sys(p, 'Вы не состоите в семье: телефон → Семья', '#ffd43b'); return; }
      if (k === 'vip') { if (!vipSay(p, text)) sys(p, 'VIP-чат доступен владельцам VIP: /donate', '#ffd43b'); return; }
      const msg = JSON.stringify({ t: 'chat', id: p.id, name: p.name, k, text, ok: !!m.ok, x: p.x, z: p.z });
      // Слышимость как на RP-серверах: обычную речь и отыгрыш слышат только те, кто рядом, крик — через
      // квартал, шёпот — почти вплотную. НонРП, объявления и каналы организаций идут всем, кому положено.
      const far = HEAR[k] || 0;
      for (const [i, q] of players) {
        if (i === p.id || q.ws.readyState !== 1) continue;
        if (k === 'fac' && !(p.f && q.f === p.f)) continue;
        if (k === 'dep' && !DEP.includes(q.f)) continue;
        if (far && Math.hypot(q.x - p.x, q.z - p.z) > far) continue;
        q.ws.send(msg);
      }
      break;
    }
    case 'act': {
      const now = Date.now();
      if (now - p.lastAct < 300) return;
      p.lastAct = now;
      const a = ['hit', 'su', 'cuff', 'heal', 'pass', 'lic', 'askpass', 'fine', 'finepaid', 'frisk', 'friskres', 'takegun', 'givegun'].includes(m.a) ? m.a : null;
      const to = players.get(num(m.to));
      if (!a || !to || to === p) return;
      const why = blocks(p, to, a); if (why) { if (now - (p.whyAt || 0) > 2500) { p.whyAt = now; sys(p, why, '#ffd43b'); } return; }
      const d = Math.hypot(to.x - p.x, to.z - p.z);
      let n = int(m.n, 0, 100);
      let text = clip(m.text, 400);
      // полицейские действия — только сотрудникам полиции и ФБР и только вблизи
      if (['fine', 'frisk', 'takegun'].includes(a) && (!LAW.includes(p.f) || d > 10)) return;
      if (['pass', 'lic', 'heal', 'cuff', 'givegun'].includes(a) && d > 10) return;
      if (a === 'askpass' && (!LAW.includes(p.f) || d > 12)) return; // документы требовать может только полиция и только вблизи
      if (a === 'fine') {
        // штраф остаётся за нарушителем, пока не оплачен (сейчас или в банкомате) и подтверждён тому, кто его выписал
        n = int(m.n, 50, 10000);
        const list = (to.finesOut || []).filter((f) => f.by === p.id);
        if (list.length >= 5) list.shift();
        list.push({ by: p.id, sum: n });
        to.finesOut = (to.finesOut || []).filter((f) => f.by !== p.id).concat(list);
      } else if (a === 'finepaid') {
        // подтверждение оплаты только на штраф, который этот игрок действительно выписал
        const list = p.finesOut || [], k = list.findIndex((f) => f.by === to.id);
        if (k < 0) return;
        n = Math.min(list[k].sum, int(m.n, 0, 10000)); list.splice(k, 1);
      } else if (a === 'frisk') {
        to.friskBy = { id: p.id, until: now + 20000 };
      } else if (a === 'friskres') {
        if (!p.friskBy || p.friskBy.id !== to.id || p.friskBy.until < now) return;
        p.friskBy = null;
      } else if (a === 'takegun') {
        const pw = to.acc.profile.weapons || {};
        // изымается оружие без лицензии (у силовиков — служебное, его не трогаем)
        if (!LAW.includes(to.f) && to.f !== 'army') {
          const lic = !!to.acc.profile.licenses?.gun;
          for (const k of Object.keys(pw)) if (k !== 'bat' && !(lic && (k === 'pistol' || k === 'shotgun'))) delete pw[k];
        }
      } else if (a === 'givegun') {
        // передать можно только то, что есть в сохранении у отправителя
        const k = wkey(text), pw = p.acc.profile.weapons || {};
        if (!k || WPN[k].law || !pw[k] || d > 5) return;
        n = Math.min(int(m.n, 1, 999), pw[k]);
        delete pw[k];
        const tw = to.acc.profile.weapons = to.acc.profile.weapons || {};
        tw[k] = Math.min(999, (tw[k] || 0) + n);
        text = k;
      }
      send(to, { t: 'act', from: p.id, name: p.name, f: p.f, a, n, text });
      break;
    }
    case 'gun': gunMsg(p, m); break;
    // ===== Услуги между игроками: механик чинит машину, медик лечит, адвокат снижает штраф =====
    case 'svc': {
      const now = Date.now();
      if (now - (p.svcAt || 0) < 2500) return;
      p.svcAt = now;
      const to = players.get(num(m.to));
      const k = ['repair', 'treat', 'defend'].includes(m.k) ? m.k : null;
      const sum = int(m.sum, 0, 20000);
      if (!to || to === p || !k || sum < 50) return;
      if (Math.hypot(to.x - p.x, to.z - p.z) > 14) { sys(p, 'Подойдите к игроку ближе (12 м)', '#ffd43b'); return; }
      const lic = p.acc.profile?.licenses || {};
      if (k === 'treat' && p.f !== 'medic') { sys(p, 'Лечить других могут только медики: устройтесь в больницу', '#ff6b6b'); return; }
      if (k === 'repair' && !lic.mech) { sys(p, 'Нужна лицензия автомеханика — её продают в тюнинге', '#ff6b6b'); return; }
      if (k === 'defend' && !lic.law) { sys(p, 'Нужна лицензия адвоката — её продают в мэрии', '#ff6b6b'); return; }
      if (to.svc && now - to.svc.at < 45000) { sys(p, `${to.name} уже думает над другим предложением`, '#ffd43b'); return; }
      to.svc = { from: p.id, k, sum, at: now };
      send(to, { t: 'svcask', from: p.id, name: p.name, k, sum });
      sys(p, `Предложение отправлено: ${to.name}. Ждём ответа…`, '#8ce99a');
      break;
    }
    case 'svca': {
      const o = p.svc;
      const to = players.get(num(m.to));
      if (!o || !to || to.id !== o.from || o.k !== m.k) return;
      p.svc = null;
      if (Date.now() - o.at > 60000) { sys(p, 'Предложение устарело', '#ffd43b'); break; }
      if (!m.ok) { send(to, { t: 'svcno', name: p.name }); break; }
      const sum = o.sum;
      const have = num(p.acc.profile.cash) + (p.allowance || 0);
      if (have < sum) { sys(p, `Не хватает наличных: нужно $${sum}`, '#ff6b6b'); send(to, { t: 'svcno', name: p.name }); break; }
      p.allowance = (p.allowance || 0) - sum;   // заплатил
      to.allowance = (to.allowance || 0) + sum; // получил
      p.moneyAt = to.moneyAt = Date.now();
      if (o.k === 'treat') p.hp = 100;
      if (o.k === 'defend') {
        // штрафы уменьшаются вдвое по-настоящему — в аккаунте, а не только на экране
        const f = p.acc.profile.fines;
        if (Array.isArray(f)) for (const x of f) if (num(x.sum) > 0) { x.was = x.was || x.sum; x.sum = Math.max(50, Math.round(x.sum / 2)); }
      }
      send(to, { t: 'svcdone', role: 'seller', k: o.k, sum, name: p.name });
      send(p, { t: 'svcdone', role: 'buyer', k: o.k, sum, name: to.name });
      console.log(`[услуга] ${to.name} → ${p.name}: ${o.k} $${sum}`);
      break;
    }
    case 'pay': {
      const to = players.get(num(m.id));
      const sum = Math.floor(num(m.sum));
      if (!to || to === p || !(sum > 0) || sum > 100000) return;
      const pr = p.acc.profile;
      if (num(pr.cash) + num(pr.bank) + (p.allowance || 0) < sum) { flag(p, `перевод $${sum} без денег`); return; }
      to.allowance = (to.allowance || 0) + sum;
      send(to, { t: 'paid', from: p.id, name: p.name, sum });
      console.log(`[перевод] ${p.name} → ${to.name}: $${sum}`);
      break;
    }
    case 'buyhouse': {
      const id = int(m.id, 0, 100000), price = int(m.price, 0, 1e7);
      const pr = p.acc.profile;
      if (houses[id]) { send(p, { t: 'house', id, owner: houses[id], fail: 'Дом уже куплен' }); return; }
      if (pr.house != null) { send(p, { t: 'house', id, fail: 'У вас уже есть дом' }); return; }
      if (num(pr.cash) + num(pr.bank) < price || price < 20000) { send(p, { t: 'house', id, fail: 'Недостаточно денег' }); return; }
      houses[id] = p.name; db.putKV('houses', houses);
      const c = Math.min(pr.cash, price); pr.cash -= c; pr.bank -= price - c; pr.house = id;
      db.putAccount(key(p.name), p.acc);
      send(p, { t: 'house', id, owner: p.name, ok: 1, cash: pr.cash, bank: pr.bank });
      broadcast({ t: 'house', id, owner: p.name }, p.id);
      break;
    }
    case 'sellhouse': {
      const pr = p.acc.profile;
      if (pr.house == null || houses[pr.house] !== p.name) return;
      const price = int(m.price, 0, 1e7);
      delete houses[pr.house]; db.putKV('houses', houses);
      broadcast({ t: 'house', id: pr.house, owner: null });
      pr.house = null; p.allowance += Math.floor(price * 0.7);
      db.putAccount(key(p.name), p.acc);
      break;
    }
    case 'report': {
      const text = clip(m.text, 200);
      if (!text) return;
      if (Date.now() - (p.lastReport || 0) < 30000) { sys(p, 'Репорт можно отправлять раз в 30 секунд'); return; }
      p.lastReport = Date.now();
      if (!admins().length) { sys(p, 'Сейчас нет администраторов онлайн. Попробуйте позже.', '#ffa94d'); return; }
      toAdmins(`[Репорт] ${p.name}[${p.id}]: ${text}  → /ans ${p.id} [ответ]`, '#ffd43b');
      sys(p, 'Репорт отправлен администрации', '#ffd43b');
      break;
    }
    case 'accept': {
      const f = fac(m.f);
      if (!f || p.invite?.f !== f || p.invite.until < Date.now()) return;
      p.inviteOk[f] = true; p.invite = null;
      send(p, { t: 'adm', a: 'faction', f, rank: 1 });
      sys(p, `Вы приняты: ${FAC_NAMES[f]}`, '#51cf66');
      break;
    }
    // донат, личный транспорт, город: после них сохранение со старыми деньгами, которое уже летит, деньги не вернёт
    case 'don': case 'cars': case 'city': case 'market': case 'fam': case 'ny': case 'inv': case 'nb': case 'fun': case 'fr': case 'mt': case 'bank': { const b = wallet(p); ({ don: donMsg, cars: carMsg, city: cityMsg, market: marketMsg, fam: famMsg, ny: holidayMsg, inv: thingsMsg, nb: startMsg, fun: funMsg, fr: friendsMsg, mt: mentorsMsg, bank: bankMsg })[m.t](p, m); if (wallet(p) !== b) p.moneyAt = Date.now(); break; }
    case 'duel': duelMsg(p, m); break;
    case 'terr': terrMsg(p, m); break; // территории банд
    case 'cmd': command(p, clip(m.c, 20).toLowerCase(), (Array.isArray(m.a) ? m.a : []).slice(0, 30).map((x) => clip(x, 120))); break;
    case 'ev':
      if (m.e === 'horn') broadcast({ t: 'ev', id: p.id, e: 'horn' }, p.id);
      break;
    case 'taxi': taxiMsg(p, m); break; // заказы такси: пассажир зовёт, водители на смене видят заказ в телефоне
  }
}

// ---------- Такси: заказы игроков ----------
// Пассажир вызывает такси из телефона, заказ видят все, кто сейчас на смене такси (клиент сам решает, показывать ли).
// Заказ живёт три минуты; принявший его водитель получает пассажира, остальным заказ убирают.
const taxiOrders = new Map();
function taxiMsg(p, m) {
  const now = Date.now();
  for (const [k, o] of taxiOrders) if (now - o.at > 180000) taxiOrders.delete(k);
  const c = m.c, num = (v, lo, hi) => int(v, lo, hi, lo);
  if (c === 'call') {
    if (taxiOrders.has(p.id)) return;
    const o = { id: p.id, name: p.name, x: num(m.x, -20000, 20000), z: num(m.z, -20000, 20000), tx: num(m.tx, -20000, 20000), tz: num(m.tz, -20000, 20000), tname: clip(m.tname, 40) || 'Точка', sum: num(m.sum, 0, 20000), at: now };
    taxiOrders.set(p.id, o);
    broadcast({ t: 'taxi', e: 'order', o }, p.id);
  } else if (c === 'take') {
    const o = taxiOrders.get(int(m.id, 0, 1e9, 0));
    if (!o || o.by) return;
    o.by = p.id;
    const pas = players.get(o.id);
    if (pas) send(pas, { t: 'taxi', e: 'taken', id: p.id, name: p.name });
    broadcast({ t: 'taxi', e: 'gone', id: o.id }, p.id);
  } else if (c === 'near') {
    const o = taxiOrders.get(int(m.id, 0, 1e9, 0));
    if (!o || o.by !== p.id) return;
    const pas = players.get(o.id);
    if (pas) send(pas, { t: 'taxi', e: 'near', id: p.id });
  } else if (c === 'done') {
    const o = taxiOrders.get(int(m.id, 0, 1e9, 0));
    if (!o || o.by !== p.id) return;
    taxiOrders.delete(o.id);
    broadcast({ t: 'taxi', e: 'gone', id: o.id }, p.id);
  } else if (c === 'cancel') {
    // отменить может пассажир (свой заказ) или водитель (взятый им заказ)
    const own = taxiOrders.get(p.id);
    if (own) { taxiOrders.delete(p.id); broadcast({ t: 'taxi', e: 'gone', id: p.id }); return; }
    const o = taxiOrders.get(int(m.id, 0, 1e9, 0));
    if (o && o.by === p.id) { o.by = null; taxiOrders.delete(o.id); const pas = players.get(o.id); if (pas) send(pas, { t: 'taxi', e: 'cancel', id: p.id }); broadcast({ t: 'taxi', e: 'gone', id: o.id }, p.id); }
  }
}

// ---------- Стрельба в открытом мире ----------
// Клиент сообщает о выстреле и попадании, сервер проверяет оружие, скорострельность, дистанцию
// и что оба живы, сам считает урон (и попадание в голову), рассылает вспышку игрокам рядом.
function gunMsg(p, m) {
  if (m.a !== 'shot' && m.a !== 'boom') return;
  const k = wkey(m.w), w = WPN[k];
  if (!w || w.melee || p.duel || p.frozen || !w.boom !== (m.a !== 'boom')) return;
  const now = Date.now();
  if (!p.acc.profile.weapons?.[k]) { if (!p.gunWarned) { p.gunWarned = true; flag(p, `выстрел из ${k} без оружия в сохранении`); } return; }
  if (w.law && !LAW.includes(p.f)) return;
  if (p.hp <= 0) return;
  if (now - (p.lastShot[k] || 0) < w.cd * 0.8) {
    p.rateViol = (p.rateViol || 0) + 1;
    if (p.rateViol % 25 === 1) flag(p, `скорострельность ${k}`);
    return;
  }
  p.lastShot[k] = now;
  if (m.a === 'boom') { boomMsg(p, m, k, w, now); return; }
  const to = m.to ? players.get(num(m.to)) : null;
  const ev = JSON.stringify({ t: 'gun', a: 'fire', id: p.id, w: k, to: to ? to.id : 0, hit: !!(to && m.hit) });
  for (const q of players.values()) if (q !== p && q.ws.readyState === 1 && Math.hypot(q.x - p.x, q.z - p.z) < 160) q.ws.send(ev);
  if (!to || !m.hit || to === p || to.duel) return;
  const d = Math.hypot(to.x - p.x, to.z - p.z);
  if (d > w.range * 1.2 + 3) { send(p, { t: 'gun', a: 'deny', why: 'Слишком далеко' }); return; }
  if (to.hp <= 0) return;
  const why = blocks(p, to, w.stun ? 'stun' : 'gun'); if (why) { if (now - (p.whyAt || 0) > 2500) { p.whyAt = now; send(p, { t: 'gun', a: 'deny', why }); } return; }
  const lawful = LAW.includes(p.f) && to.w > 0;
  if (w.stun) {
    send(to, { t: 'gun', a: 'hurt', from: p.id, name: p.name, w: k, dmg: 0, stun: w.stun });
    send(p, { t: 'gun', a: 'hitok', to: to.id, hp: to.hp, lawful });
    return;
  }
  const head = Math.random() < 0.12;
  let dmg = w.dmg[0] + Math.floor(Math.random() * (w.dmg[1] - w.dmg[0] + 1));
  if (d > w.range * 0.6) dmg = Math.round(dmg * 0.75);
  if (head) dmg = Math.round(dmg * 1.8);
  to.hp = Math.max(0, to.hp - dmg);
  to.hurtAt = now;
  send(to, { t: 'gun', a: 'hurt', from: p.id, name: p.name, w: k, dmg, hp: to.hp });
  send(p, { t: 'gun', a: 'hitok', to: to.id, hp: to.hp, head, lawful });
  if (to.hp <= 0) {
    sys(to, `Вас застрелил ${p.name}[${p.id}]`, '#ff6b6b');
    sys(p, `Вы застрелили ${to.name}[${to.id}]`, '#ff8787');
    toAdmins(`[Убийство] ${p.name}[${p.id}] → ${to.name}[${to.id}] (${k}${lawful ? ', законно' : ''})`, '#ffa8a8');
  }
}

// Взрыв гранаты или ракеты: место проверяем по дальности броска, урон игрокам считаем здесь
function boomMsg(p, m, k, w, now) {
  const x = num(m.x), y = num(m.y), z = num(m.z);
  if (Math.hypot(x - p.x, z - p.z) > w.range * 1.6 + 25) return;
  const ev = JSON.stringify({ t: 'gun', a: 'boom', id: p.id, w: k, x, y, z });
  for (const q of players.values()) {
    if (q.ws.readyState !== 1 || q.mp !== p.mp) continue;
    const d = Math.hypot(q.x - x, q.z - z, num(q.y) - y);
    if (q !== p && d < 260) q.ws.send(ev);
    if (d >= w.boom || q.hp <= 0 || q.duel || q.i !== p.i) continue;
    const dmg = Math.round((w.dmg[0] + Math.random() * (w.dmg[1] - w.dmg[0])) * (1 - d / w.boom));
    if (dmg < 1 || (q !== p && blocks(p, q, 'boom'))) continue;
    q.hp = Math.max(0, q.hp - dmg); q.hurtAt = now;
    send(q, { t: 'gun', a: 'hurt', from: p.id, name: p.name, w: k, dmg, hp: q.hp });
    if (q === p) continue;
    send(p, { t: 'gun', a: 'hitok', to: q.id, hp: q.hp, lawful: LAW.includes(p.f) && q.w > 0 });
    if (q.hp <= 0) { sys(q, `Вас взорвал ${p.name}[${p.id}]`, '#ff6b6b'); toAdmins(`[Убийство] ${p.name}[${p.id}] → ${q.name}[${q.id}] (${k})`, '#ffa8a8'); }
  }
}

// ---------- Арена: дуэли 1 на 1 на пистолетах ----------
// Здоровье в дуэли считает сервер: клиент сообщает только о попадании, урон назначается здесь.
const DUEL_HP = 100;
function duelMsg(p, m) {
  const now = Date.now();
  if (m.a === 'invite') {
    const to = players.get(num(m.to));
    if (!to || to === p) { sys(p, 'Игрок не найден', '#ff6b6b'); return; }
    if (p.duel || to.duel) { sys(p, 'Кто-то из вас уже на дуэли', '#ff6b6b'); return; }
    if (now - (p.lastDuelInv || 0) < 5000) { sys(p, 'Подождите несколько секунд', '#ff6b6b'); return; }
    p.lastDuelInv = now;
    to.duelInv = { from: p.id, until: now + 30000 };
    send(to, { t: 'duel', a: 'invite', from: p.id, name: p.name });
    sys(p, `Вы вызвали ${to.name} на дуэль. Ждём ответа (30 сек)...`, '#ffa8a8');
  } else if (m.a === 'accept' || m.a === 'decline') {
    const inv = p.duelInv;
    p.duelInv = null;
    const from = inv && inv.until > now ? players.get(inv.from) : null;
    if (!from) { sys(p, 'Приглашение устарело', '#ff6b6b'); return; }
    if (m.a === 'decline') { sys(from, `${p.name} отказался от дуэли`, '#ffa8a8'); return; }
    if (p.duel || from.duel) { sys(p, 'Кто-то из вас уже на дуэли', '#ff6b6b'); return; }
    const d = { a: from, b: p, hp: new Map([[from, DUEL_HP], [p, DUEL_HP]]), start: now + 3500, done: false, lastShot: new Map() };
    from.duel = d; p.duel = d;
    send(from, { t: 'duel', a: 'start', opp: p.id, name: p.name, side: 0, hp: DUEL_HP });
    send(p, { t: 'duel', a: 'start', opp: from.id, name: from.name, side: 1, hp: DUEL_HP });
    broadcast({ t: 'sys', text: `[Арена] ${from.name} и ${p.name} начинают дуэль 1 на 1!`, color: '#ff8787' });
  } else if (m.a === 'shot') {
    const d = p.duel;
    if (!d || d.done || now < d.start) return;
    if (now - (d.lastShot.get(p) || 0) < 380) return; // скорострельность пистолета
    d.lastShot.set(p, now);
    const o = d.a === p ? d.b : d.a;
    send(o, { t: 'duel', a: 'fire', from: p.id });
    if (!m.hit) return;
    if (Math.hypot(o.x - p.x, o.z - p.z) > 70) return;
    const dmg = m.head ? 45 : 18 + Math.floor(Math.random() * 10);
    const hp = Math.max(0, d.hp.get(o) - dmg);
    d.hp.set(o, hp);
    send(o, { t: 'duel', a: 'hurt', hp, dmg, from: p.id });
    send(p, { t: 'duel', a: 'hitok', hp, dmg, head: !!m.head });
    if (hp <= 0) duelEnd(d, p, 'победа');
  } else if (m.a === 'leave') {
    const d = p.duel;
    if (d && !d.done) duelEnd(d, d.a === p ? d.b : d.a, 'соперник сдался');
  }
}
function duelEnd(d, winner, why) {
  if (d.done) return;
  d.done = true;
  const loser = d.a === winner ? d.b : d.a;
  d.a.duel = null; d.b.duel = null;
  for (const q of [d.a, d.b]) send(q, { t: 'duel', a: 'end', win: q === winner, winner: winner.name, loser: loser.name, why });
  const w = winner.acc.profile;
  w.duelWins = (w.duelWins || 0) + 1;
  broadcast({ t: 'sys', text: `[Арена] ${winner.name} победил ${loser.name} в дуэли (${why})`, color: '#ff8787' });
}

// ---------- админ-команды и команды лидеров ----------
const ADMIN_HELP = [
  [1, '/a [текст] — админ-чат · /ans [id] [ответ] — ответ на репорт · /admins · /goto [id] · /gethere [id] · /toroad [id] — на дорогу · /spec [id] — следить'],
  [1, '/kick [id] [причина] · /mute [id] [мин] [причина] · /unmute [id] · /freeze [id] · /unfreeze [id] · /slap [id]'],
  [2, '/jail [id] [мин] [причина] (деморган) · /unjail [id] · /sethp [id] [hp] · /tpc [x] [z] · /ann [текст] — объявление'],
  [3, '/ban [id или ник] [дней, 0 = навсегда] [причина] · /unban [ник] · /setskin [id] [скин] · /getstats [id]'],
  [4, '/givemoney [id] [сумма] · /setlevel [id] [lvl] · /makeleader [id] [орг] · /setfaction [id] [орг] [ранг]'],
  [5, '/makeadmin [id или ник] [0-5] · /freehouse [номер дома] · /terreset — сброс территорий банд · /payday — выдать общий PayDay всем онлайн'],
  [5, DON_HELP],
];

function command(p, c, a) {
  const lvl = p.acc.admin || 0;
  const need = (n) => { if (lvl < n) { sys(p, n === 1 ? 'Команда доступна только администрации' : `Нужен ${n} уровень админки`, '#ff6b6b'); return false; } return true; };
  const target = (arg) => { const t = findP(arg); if (!t) sys(p, 'Игрок не найден (укажите ID или ник)', '#ff6b6b'); return t; };
  const rest = (i) => a.slice(i).join(' ').trim();
  const pr = p.acc.profile;
  const leader = pr.faction && (p.acc.leader === pr.faction || lvl >= 4);
  // ---- лидеры организаций ----
  switch (c) {
    case 'invite': {
      if (!leader) { sys(p, 'Приглашать могут только лидеры организаций', '#ff6b6b'); return; }
      const t = target(a[0]); if (!t) return;
      if (t.acc.profile.faction) { sys(p, 'Игрок уже состоит в организации'); return; }
      t.invite = { f: pr.faction, until: Date.now() + 60000 };
      send(t, { t: 'adm', a: 'invite', f: pr.faction, from: p.name });
      sys(p, `Приглашение отправлено ${t.name}`);
      return;
    }
    case 'uninvite': case 'giverank': {
      if (!leader) { sys(p, 'Только для лидеров организаций', '#ff6b6b'); return; }
      const t = target(a[0]); if (!t) return;
      if (t.acc.profile.faction !== pr.faction) { sys(p, 'Игрок не в вашей организации'); return; }
      if (c === 'uninvite') { send(t, { t: 'adm', a: 'faction', f: null }); sys(t, `${p.name} уволил вас из организации. ${rest(1)}`, '#ff8787'); }
      else { const r = int(Number(a[1]), 1, 5); t.acc.profile.frank = r; send(t, { t: 'adm', a: 'faction', f: pr.faction, rank: r }); sys(t, `${p.name} установил вам ранг ${r}`, '#51cf66'); }
      sys(p, 'Готово');
      return;
    }
    case 'lmembers': {
      if (!pr.faction) { sys(p, 'Вы не в организации'); return; }
      const list = [...players.values()].filter((q) => q.f === pr.faction).map((q) => `${q.name}[${q.id}] ранг ${q.acc.profile.frank || 1}`);
      sys(p, `Онлайн в организации (${list.length}): ${list.join(', ') || 'никого'}`);
      return;
    }
  }
  if (!need(1)) return;
  const t0 = a[0];
  switch (c) {
    case 'ahelp': for (const [n, line] of ADMIN_HELP) if (lvl >= n) sys(p, `[${n}] ${line}`, '#ffa8a8'); return;
    case 'a': for (const q of admins()) sys(q, `[A] ${p.name} (${lvl}): ${rest(0)}`, '#ffa8a8'); return;
    case 'admins': sys(p, 'Админы онлайн: ' + admins().map((q) => `${q.name}[${q.id}] (${q.acc.admin})`).join(', ')); return;
    case 'ans': { const t = target(t0); if (!t) return; sys(t, `[Ответ администратора ${p.name}]: ${rest(1)}`, '#ffd43b'); toAdmins(`[A] ${p.name} ответил ${t.name}: ${rest(1)}`, '#ffa8a8'); return; }
    case 'goto': { const t = target(t0); if (!t) return; send(p, { t: 'adm', a: 'tp', x: t.x + 1.5, y: t.mp ? t.y : undefined, z: t.z }); return; }
    case 'gethere': { const t = target(t0); if (!t) return; send(t, { t: 'adm', a: 'tp', x: p.x + 1.5, y: p.mp ? p.y : undefined, z: p.z }); sys(t, `Администратор ${p.name} телепортировал вас`); return; }
    case 'toroad': { const t = a[0] ? target(t0) : p; if (a[0] && !t) return; send(t, { t: 'adm', a: 'toroad', by: p.name }); if (t !== p) { sys(t, `Администратор ${p.name} поставил вас на дорогу`); sys(p, 'Готово'); } return; }
    case 'spec': { const t = target(t0); if (!t) return; toAdmins(`[A] ${p.name} следит за ${t.name}`); sys(p, `Вы следите за ${t.name}. Камера — мышью, выход в панели администратора`); return; }
    case 'kick': { const t = target(t0); if (!t) return; broadcast({ t: 'sys', text: `Администратор ${p.name} кикнул ${t.name}. Причина: ${rest(1) || 'не указана'}`, color: '#ff6b6b' }); setTimeout(() => t.ws.close(4000, 'admin-kick'), 300); return; }
    case 'mute': case 'unmute': {
      const t = target(t0); if (!t) return;
      const mins = c === 'mute' ? int(Number(a[1]), 1, 1440, 10) : 0;
      t.acc.mute = mins ? Date.now() + mins * 60000 : 0;
      db.putAccount(key(t.name), t.acc);
      broadcast({ t: 'sys', text: mins ? `Администратор ${p.name} выдал бан чата ${t.name} на ${mins} мин. Причина: ${rest(2) || '—'}` : `${p.name} снял бан чата с ${t.name}`, color: '#ff8787' });
      return;
    }
    case 'freeze': case 'unfreeze': { const t = target(t0); if (!t) return; t.frozen = c === 'freeze'; send(t, { t: 'adm', a: 'freeze', on: t.frozen }); sys(p, 'Готово'); return; }
    case 'slap': { const t = target(t0); if (!t) return; send(t, { t: 'adm', a: 'slap' }); sys(t, `Администратор ${p.name} дал вам пинка`); return; }
  }
  if (!need(2)) return;
  switch (c) {
    case 'jail': case 'unjail': {
      const t = target(t0); if (!t) return;
      const mins = c === 'jail' ? int(Number(a[1]), 1, 600, 10) : 0;
      t.adminJail = mins ? Date.now() + mins * 60000 : 0;
      send(t, { t: 'adm', a: 'jail', sec: mins * 60 });
      broadcast({ t: 'sys', text: mins ? `Администратор ${p.name} посадил ${t.name} в деморган на ${mins} мин. Причина: ${rest(2) || '—'}` : `${p.name} выпустил ${t.name} из деморгана`, color: '#ff8787' });
      return;
    }
    case 'sethp': { const t = target(t0); if (!t) return; send(t, { t: 'adm', a: 'hp', hp: int(Number(a[1]), 0, 100, 100) }); sys(p, 'Готово'); return; }
    case 'tpc': send(p, { t: 'adm', a: 'tp', x: num(Number(a[0])), z: num(Number(a[1])) }); return;
    case 'ann': broadcast({ t: 'sys', text: `[Объявление] ${p.name}: ${rest(0)}`, color: '#ffd43b' }); return;
  }
  if (!need(3)) return;
  switch (c) {
    case 'ban': case 'unban': banCmd(p, c, a); return;
    case 'setskin': { const t = target(t0); if (!t) return; send(t, { t: 'adm', a: 'skin', skin: skinNum(Number(a[1])) }); sys(p, 'Готово'); return; }
    case 'getstats': {
      const t = target(t0); if (!t) return;
      const q = t.acc.profile;
      sys(p, `${t.name}[${t.id}]: lvl ${q.level}, $${q.cash} нал., $${q.bank} банк, орг: ${q.faction || '—'} (${q.frank}), дом: ${q.house ?? '—'}, IP: ${t.ip}, админ: ${t.acc.admin || 0}`);
      return;
    }
  }
  if (!need(4)) return;
  switch (c) {
    case 'givemoney': {
      const t = target(t0); if (!t) return;
      const sum = int(Number(a[1]), -1e7, 1e7, 0);
      t.allowance = (t.allowance || 0) + Math.max(0, sum);
      send(t, { t: 'adm', a: 'money', sum });
      toAdmins(`[A] ${p.name} выдал $${sum} игроку ${t.name}`, '#ffa8a8');
      return;
    }
    case 'setlevel': { const t = target(t0); if (!t) return; const l = int(Number(a[1]), 1, 200, 1); t.acc.profile.level = l; showLook(t); send(t, { t: 'adm', a: 'level', level: l }); sys(p, 'Готово'); return; }
    case 'makeleader': case 'setfaction': {
      const t = target(t0); if (!t) return;
      const f = fac(a[1] || '');
      if (a[1] && !f) { sys(p, 'Организации: ' + FACS.filter(Boolean).join(', ')); return; }
      const rank = c === 'makeleader' ? 6 : int(Number(a[2]), 1, 6, 1);
      t.acc.leader = c === 'makeleader' ? f || null : null;
      if (f) t.inviteOk[f] = true;
      t.acc.profile.faction = f || null; t.acc.profile.frank = rank;
      db.putAccount(key(t.name), t.acc);
      send(t, { t: 'adm', a: 'faction', f: f || null, rank, leader: c === 'makeleader' && !!f });
      broadcast({ t: 'sys', text: f ? `${t.name} назначен ${c === 'makeleader' ? 'лидером' : 'членом'} организации «${FAC_NAMES[f]}»` : `${t.name} снят с организации`, color: '#51cf66' });
      return;
    }
  }
  if (!need(5)) return;
  switch (c) {
    case 'makeadmin': {
      const lv = int(Number(a[1]), 0, 5, 0);
      const t = findP(t0);
      const apply = (acc) => { acc.admin = lv; db.putAccount(key(acc.name), acc); };
      if (t) { apply(t.acc); sys(t, lv ? `Вам выдана админка ${lv} уровня. Команды: /ahelp` : 'С вас снята админка', '#ffa8a8'); send(t, { t: 'adm', a: 'admin', level: lv }); sys(p, 'Готово'); return; }
      getAcc(t0 || '').then((acc) => { if (!acc) { sys(p, 'Аккаунт не найден'); return; } apply(acc); sys(p, `Админка ${lv} выдана ${acc.name} (оффлайн)`); });
      return;
    }
    case 'givevc': case 'setvip': case 'promo': case 'promos': case 'delpromo': donCmd(p, c, a).catch((e) => { console.error('donate', e); sys(p, 'Не удалось выполнить команду'); }); return; // донат
    case 'payday': broadcast({ t: 'payday' }); broadcast({ t: 'sys', text: `[PayDay] ${p.name} выдал общий PayDay по всему серверу`, color: '#ffd43b' }); toAdmins(`[A] ${p.name} выдал общий PayDay`); console.log(`[payday] ${p.name} выдал общий PayDay`); return;
    case 'terreset': terrReset(); sys(p, 'Территории банд сброшены к стартовым'); return; // территории банд
    case 'freehouse': { const id = int(Number(t0), 0, 1e5); delete houses[id]; db.putKV('houses', houses); broadcast({ t: 'house', id, owner: null }); sys(p, `Дом №${id} освобождён`); return; }
  }
  sys(p, `Неизвестная команда /${c}. Список: /ahelp`, '#ff6b6b');
}

async function banCmd(p, c, a) {
  const t = findP(a[0]);
  const acc = t ? t.acc : await getAcc(a[0] || '');
  if (!acc) { sys(p, 'Аккаунт не найден'); return; }
  if (acc !== p.acc && (acc.admin || 0) >= p.acc.admin) { sys(p, 'Нельзя забанить администратора своего уровня или выше'); return; }
  if (c === 'unban') { acc.ban = null; db.putAccount(key(acc.name), acc); toAdmins(`[A] ${p.name} разбанил ${acc.name}`, '#ffa8a8'); return; }
  const days = int(Number(a[1]), 0, 3650, 0);
  const reason = a.slice(2).join(' ').trim() || 'нарушение правил';
  acc.ban = { until: days ? Date.now() + days * 86400000 : 9.9e12, reason, by: p.name };
  db.putAccount(key(acc.name), acc);
  broadcast({ t: 'sys', text: `Администратор ${p.name} забанил ${acc.name} ${days ? 'на ' + days + ' дн.' : 'навсегда'}. Причина: ${reason}`, color: '#ff6b6b' });
  if (t) setTimeout(() => t.ws.close(), 300);
}

// рассылка состояний 10 раз в секунду
setInterval(() => {
  for (const w of Object.values(WORLDS)) als.run(w, () => {
    if (!w.players.size) return;
    const list = [...w.players.values()].map((p) => ({ id: p.id, mp: p.mp, x: p.x, y: p.y, z: p.z, ry: p.ry, s: p.s, a: p.a, v: p.v, k: p.skin, f: p.f, w: p.w, wp: p.wp || undefined, i: p.i || undefined }));
    broadcast({ t: 'st', list });
  });
}, 100);

// объявления сервера
const TIPS = ['Не забывайте про PayDay каждые 5 минут!', 'Права можно получить в автошколе.', 'Соблюдайте правила RP. Вопрос администрации — /report', 'Аренда скутеров — у вокзала.', 'Организации набирают сотрудников — телефон → Организация'];
let tip = 0;
setInterval(() => { for (const w of Object.values(WORLDS)) als.run(w, () => broadcast({ t: 'sys', text: TIPS[tip++ % TIPS.length] })); }, 10 * 60 * 1000);

// общий мир: время и погода одни для всех игроков — рассылаем раз в 2 секунды
setInterval(() => { for (const w of Object.values(WORLDS)) als.run(w, () => { if (w.players.size) broadcast({ t: 'world', ...worldAt() }); }); }, 2000);

// общий прокси-контекст модулей: db/players/houses/st всегда указывают на ТЕКУЩИЙ мир
const WCTX = {
  get db() { return curW().db; }, get players() { return curW().players; }, get houses() { return curW().houses; },
  send, sys, broadcast, toAdmins, key, findP, byName, getAcc, takeRate, nameRe: NAME_RE,
  reserved: (k) => ADMINS.has(k),
  renamed: (a, b) => { renamed(a, b); marketRenamed(a, b); famRenamed(a, b); bankRenamed(a, b); },
  sale: saleNear, tagOf, famCar, look: showLook, push: donPush,
  muted: (p) => p.acc.mute > Date.now(),
  st: (k) => curW().st[k],
};
// модули инициализируются в КАЖДОМ мире отдельно (внутри als.run мира): их таймеры
// и сохранённое состояние (city/families/market/bank/territory/promos/races) — свои у каждого мира
for (const w of Object.values(WORLDS)) {
  await als.run(w, async () => {
    await initDonate(WCTX);
    await initMarket(WCTX);
    await initFamily(WCTX);
    initStart(WCTX);
    initMentors(WCTX);
    initFriends(WCTX);
    await initFun(WCTX);
    await initHoliday(WCTX);
    initThings(WCTX);
    await initCity(WCTX);
    await initBank(WCTX);
    await initTerritory(WCTX, WWW); // территории банд
  });
}

server.listen(PORT, () => console.log(`Vexorium сервер: http://localhost:${PORT}  (ws: /ws)  админы: ${[...ADMINS.keys()].join(', ') || 'не заданы'}`));
