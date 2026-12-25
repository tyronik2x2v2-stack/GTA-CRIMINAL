// Штрафы игрока и казна штата. Штрафы лежат в профиле (p.fines) и сохраняются вместе с ним, поэтому не пропадают после
// перезахода. Оплатить их можно в банкомате или в банке (store.js) — деньгами с карты или наличными. Нарушения, которые
// ловят камеры на светофорах (traffic.js), попадают сюда же.
import { G, fmtMoney } from './state.js';
import { chat } from './chat.js';
import { notify } from './ui.js';
import { sfx } from './audio.js';

const MAX_OPEN = 25;   // больше неоплаченных не копится: старые уходят в казну сами
const KEEP = 20;       // сколько оплаченных помним (чеки)

export const fineSum = (p = G.profile) => (p?.fines || []).reduce((s, f) => s + (f.sum || 0), 0);
export const fineCount = (p = G.profile) => (p?.fines || []).length;

// новый штраф: → запись штрафа. kind: 'light' | 'police' | 'court'; by — кто выписал (имя или «Камера»)
export function addFine({ sum, reason, by = 'Полиция', kind = 'police', officer = 0 }) {
  const p = G.profile;
  sum = Math.max(50, Math.min(10000, Math.floor(Number(sum) || 0)));
  p.fines ||= [];
  let id = Date.now() % 1e9 + (p.fineN || 0) * 7919;
  while (p.fines.some((x) => x.id === id)) id++;
  const f = { id, sum, reason: String(reason || 'Нарушение ПДД').slice(0, 80), by: String(by || 'Полиция').slice(0, 40), kind, officer: Number(officer) || 0, at: Date.now() };
  p.fines.push(f);
  while (p.fines.length > MAX_OPEN) { const old = p.fines.shift(); treasury(old.sum); }
  p.fineTotal = (p.fineTotal || 0) + sum;
  p.fineN = (p.fineN || 0) + 1;
  return f;
}

export function treasury(sum) {
  const p = G.profile;
  p.treasury = (p.treasury || 0) + Math.max(0, Math.floor(sum || 0));
  p.treasuryN = (p.treasuryN || 0) + 1;
}

// оплата из источника 'bank' | 'cash'; → { ok, sum, paid } или { ok: false, err }
export function payFines(list, from) {
  const p = G.profile;
  p.fines ||= [];
  const ids = new Set(list.map((f) => f.id)), paying = p.fines.filter((f) => ids.has(f.id)), sum = paying.reduce((s, f) => s + f.sum, 0);
  if (!paying.length) return { ok: false, err: 'Нет штрафов к оплате' };
  if (from !== 'bank' && from !== 'cash') return { ok: false, err: 'Неизвестно, чем платить' };
  if (p[from] < sum) return { ok: false, err: from === 'bank' ? 'На карте недостаточно денег' : 'Недостаточно наличных' };
  p[from] -= sum;
  p.fines = p.fines.filter((f) => !ids.has(f.id));
  p.paidFines ||= [];
  for (const f of paying) p.paidFines.push({ sum: f.sum, reason: f.reason, by: f.by, at: Date.now() });
  if (p.paidFines.length > KEEP) p.paidFines.splice(0, p.paidFines.length - KEEP);
  treasury(sum);
  // штраф выписал живой полицейский — ему приходит подтверждение оплаты и премия
  if (G.net?.connected) for (const f of paying) if (f.officer && G.remotes.has(f.officer)) G.net.act(f.officer, 'finepaid', f.sum);
  sfx.money?.();
  return { ok: true, sum, paid: paying };
}

// На PayDay банк сам списывает часть долга по штрафам с карты (что есть — то и спишет)
export function autoPayFines() {
  const p = G.profile;
  if (!p.fines?.length || !(p.bank > 0)) return 0;
  let left = p.bank, sum = 0; const rest = [], paid = [];
  for (const f of p.fines) {
    if (f.sum <= left) { left -= f.sum; sum += f.sum; paid.push(f); } else rest.push(f);
  }
  if (!sum) return 0;
  p.bank -= sum; p.fines = rest;
  p.paidFines ||= [];
  for (const f of paid) p.paidFines.push({ sum: f.sum, reason: f.reason, by: f.by, at: Date.now() });
  if (p.paidFines.length > KEEP) p.paidFines.splice(0, p.paidFines.length - KEEP);
  treasury(sum);
  for (const f of paid) if (f.officer && G.net?.connected && G.remotes.has(f.officer)) G.net.act(f.officer, 'finepaid', f.sum);
  return sum;
}

// коротко показать долг (для чата и подсказок)
export function sayDebt(prefix = '[Штрафы]', p = G.profile) {
  const n = fineCount(p), s = fineSum(p);
  if (!n) { chat.info(`${prefix} Неоплаченных штрафов нет.`); return false; }
  chat.info(`${prefix} Неоплачено: ${n} на ${fmtMoney(s)}. Оплатить можно в банкомате или в банке (метка на карте).`);
  return true;
}

export function owedHint() {
  const s = fineSum();
  if (!s) return;
  notify(`Неоплаченные штрафы: ${fmtMoney(s)}. Оплатить — в банкомате`, 'info', 3500);
}

// ближайший банкомат или банк: → точка карты или null
export function nearestAtm(x = G.player?.x ?? 0, z = G.player?.z ?? 0) {
  let best = null, bd = Infinity;
  for (const q of G.world?.pois || []) {
    if (q.type !== 'atm' && q.type !== 'bank') continue;
    const d = Math.hypot(q.x - x, q.z - z);
    if (d < bd) { bd = d; best = q; }
  }
  return best;
}

// поставить метку GPS на ближайший банкомат
export function markAtm(text = 'Метка: ') {
  const q = nearestAtm();
  if (!q) { notify('Банкоматов поблизости нет', 'err'); return null; }
  G.waypoint = { x: q.x, z: q.z, y: q.y };
  notify(text + q.name, 'info');
  return q;
}
