// Территории банд на сервере: владельцы, войны за территорию (капт), доход. Сервер — единственный источник правды.
// Геометрия зон общая с клиентом: www/js/zones.js (загружаем как ES-модуль через data: URL —
// так файл работает с любой версией Node и без package.json в www).
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

let Z = null;
let ctx = null;       // { db, players, send, sys, broadcast }
import { stProxy } from './db.js';
const _fb = {}, _fbWars = new Map();
const state = stProxy(() => ctx?.st?.('terr') || _fb); // { owners: {zoneId: gang}, cd: {zoneId: ts} } текущего мира
const WM = () => (ctx.st ? ctx.st('wars') : _fbWars); // zoneId -> война (текущий мир)
const GANG_RANK_OK = (p) => (p.acc.profile.frank || 1) >= Z.CAPTURE.minRank;

export async function initTerritory(c, wwwDir) {
  ctx = c;
  const src = await readFile(join(wwwDir, 'js', 'zones.js'), 'utf8');
  Z = await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'));
  Object.assign(state, (await ctx.db.getKV('territory')) || {});
  if (typeof state.owners !== 'object') Object.assign(state, { owners: Z.initialOwners(), cd: {} });
  state.cd ||= {};
  // старая база знала только территории встроенного города — добавляем карту GTA SA
  if (!Object.keys(state.owners).some((k) => Number(k) >= 1000)) for (const [k, g] of Object.entries(Z.initialOwners())) if (Number(k) >= 1000) state.owners[k] = g;
  // чистим мусор (зоны, которых больше нет, и неизвестные банды)
  for (const k of Object.keys(state.owners)) if (!Z.ZONE_BY_ID.has(Number(k)) || !Z.GANGS.includes(state.owners[k])) delete state.owners[k];
  save();
  setInterval(tick, 1000).unref();
  setInterval(payIncome, Z.CAPTURE.incomeEveryMin * 60000).unref();
}

const save = () => ctx.db.putKV('territory', state);
const pubWar = (w) => ({ zone: w.zone, att: w.att, def: w.def, left: Math.max(0, w.end - Date.now()), dur: w.dur, na: w.na, nd: w.nd });
const snapshot = () => ({ t: 'terr', a: 'state', owners: state.owners, wars: [...WM().values()].map(pubWar) });

export function terrWelcome(p) { if (Z) ctx.send(p, snapshot()); }

const alive = (q) => q.a !== 'lie' && !q.frozen;
function countIn(zn, g) {
  let n = 0;
  for (const q of ctx.players.values()) if (q.f === g && alive(q) && (q.mp || 'v') === zn.map && Z.inZone(zn, q.x, q.z)) n++;
  return n;
}

export function terrMsg(p, m) {
  if (!Z) return;
  if (m.a === 'state') { ctx.send(p, snapshot()); return; }
  if (m.a !== 'capture') return;
  const fail = (text) => ctx.send(p, { t: 'terr', a: 'fail', text });
  const g = p.f;
  if (!Z.GANGS.includes(g)) return fail('Захватывать территории могут только банды и мафия');
  if (!GANG_RANK_OK(p)) return fail(`Начать захват можно с ${Z.CAPTURE.minRank} ранга`);
  const zn = Z.zoneAt(p.x, p.z, p.mp || 'v');
  if (!zn) return fail('Здесь нет территории банд');
  if (state.owners[zn.id] === g) return fail('Это уже ваша территория');
  if (WM().has(zn.id)) return fail('За эту территорию уже идёт война');
  if ([...WM().values()].some((w) => w.att === g || w.def === g)) return fail('Ваша банда уже участвует в войне');
  if (WM().size >= Z.CAPTURE.maxWars) return fail('Сейчас идёт слишком много войн — подождите');
  const now = Date.now();
  if ((state.cd[zn.id] || 0) > now) return fail(`Территорию можно атаковать через ${Math.ceil((state.cd[zn.id] - now) / 60000)} мин.`);
  if ((p.captureCd || 0) > now) return fail(`Вы сможете начать захват через ${Math.ceil((p.captureCd - now) / 1000)} сек.`);
  p.captureCd = now + Z.CAPTURE.playerCdMin * 60000;
  const def = state.owners[zn.id] || null;
  const dur = (Number(process.env.CAPTURE_SEC) || Z.CAPTURE.onlineSec) * 1000; // CAPTURE_SEC — для тестов
  const w = { zone: zn.id, att: g, def, start: now, end: now + dur, dur, by: p.name, na: 0, nd: 0 };
  WM().set(zn.id, w);
  ctx.broadcast({ t: 'terr', a: 'war', war: pubWar(w) });
  ctx.broadcast({ t: 'sys', text: `[Война] ${Z.GANG_SHORT[g]} начали захват территории ${zn.code}${def ? ' у банды ' + Z.GANG_SHORT[def] : ''}! (${dur >= 60000 ? Math.round(dur / 60000) + ' мин.' : Math.round(dur / 1000) + ' сек.'})`, color: '#ff6b6b' });
  console.log(`[капт] ${p.name} (${g}) → ${zn.code} (${def || 'ничья'})`);
}

function tick() {
  if (!WM().size) return;
  const now = Date.now();
  for (const w of [...WM().values()]) {
    const zn = Z.ZONE_BY_ID.get(w.zone);
    const na = countIn(zn, w.att), nd = w.def ? countIn(zn, w.def) : 0;
    if (na !== w.na || nd !== w.nd) { w.na = na; w.nd = nd; ctx.broadcast({ t: 'terr', a: 'war', war: pubWar(w) }); }
    if (now < w.end) continue;
    WM().delete(w.zone);
    // атакующие побеждают, если живых бойцов на территории больше, чем у защитников
    const win = na > nd && na > 0;
    state.cd[w.zone] = now + Z.CAPTURE.zoneCdMin * 60000;
    if (win) state.owners[w.zone] = w.att;
    save();
    ctx.broadcast({ t: 'terr', a: 'end', zone: w.zone, att: w.att, def: w.def, win, owner: state.owners[w.zone] || null, na, nd });
    const text = win
      ? `[Война] ${Z.GANG_SHORT[w.att]} захватили территорию ${zn.code} (${na}:${nd})`
      : `[Война] Захват ${zn.code} провален — ${w.def ? Z.GANG_SHORT[w.def] + ' удержали территорию' : 'на территории не осталось бойцов'} (${na}:${nd})`;
    ctx.broadcast({ t: 'sys', text, color: win ? '#51cf66' : '#ff8787' });
    // награда участникам-победителям на территории (через allowance — античит учитывает)
    const winner = win ? w.att : w.def;
    if (winner) for (const q of ctx.players.values()) if (q.f === winner && (q.mp || 'v') === zn.map && Z.inZone(zn, q.x, q.z)) { if (win) q.acc.profile.turfs = (Number(q.acc.profile.turfs) || 0) + 1; q.allowance = (q.allowance || 0) + 1500; ctx.send(q, { t: 'terr', a: 'reward', sum: 1500, zone: w.zone }); }
  }
}

function payIncome() {
  const counts = { v: Z.countZones(state.owners, 'v'), sa: Z.countZones(state.owners, 'sa') };
  for (const q of ctx.players.values()) {
    const k = counts[q.mp || 'v'][q.f];
    if (!k) continue;
    const sum = k * Z.CAPTURE.incomePerZone;
    q.allowance = (q.allowance || 0) + sum;
    ctx.send(q, { t: 'terr', a: 'pay', sum, zones: k });
  }
}

// для админов: /terreset — вернуть стартовое распределение
export function terrReset() {
  if (!Z) return;
  Object.assign(state, { owners: Z.initialOwners(), cd: {} });
  WM().clear();
  save();
  ctx.broadcast(snapshot());
}
