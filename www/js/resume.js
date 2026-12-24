// Обрыв связи не отнимает сделанное: после переподключения изменения игрока накладываются на данные сервера.
// Каждое сохранение получает метку (pos.sv — это поле хранят и старые серверы). По ней видно, какое сохранение сервер
// получил последним: всё, что изменилось после него, — ещё не учтённое. Поэтому ничего не теряется и не засчитывается дважды.
const KEY = 'vx_unsent', MAX = 40;
const num = (v) => typeof v === 'number' && Number.isFinite(v), obj = (v) => !!v && typeof v === 'object' && !Array.isArray(v), copy = (v) => JSON.parse(JSON.stringify(v));
const eq = (a, b) => (a ?? null) === (b ?? null) || (!!a && !!b && typeof a === 'object' && JSON.stringify(a) === JSON.stringify(b));
export const idOf = (p) => p?.pos?.sv || 'm' + (p?.playedMin ?? '');

// s — что на сервере, b — что игра сохраняла в прошлый раз, l — что в игре сейчас
export function merge(s, b, l) {
  if (eq(l, b)) return s;
  if (eq(s, b)) return l;
  if (num(s) && num(l)) return Math.max(0, s + l - (num(b) ? b : 0));
  if (obj(s) && obj(l)) { const o = {}; for (const k of new Set([...Object.keys(s), ...Object.keys(l)])) { const v = merge(s[k], b?.[k], l[k]); if (v !== undefined) o[k] = v; } return o; }
  return l === undefined ? s : l;
}
const add = (o, d) => { for (const [k, v] of Object.entries(d)) { if (obj(v)) { o[k] = { ...o[k] }; add(o[k], v); } else o[k] = (o[k] || 0) + v; } };
const SERVER = new Set(['name', 'house', 'duelWins', 'turfs']); // этим распоряжается только сервер
const money = (p) => Math.floor(p.cash || 0) + Math.floor(p.bank || 0);

export class Resume {
  constructor(url) { this.url = url; this.ring = []; this.n = 0; this.tag = Date.now().toString(36) + Math.random().toString(36).slice(2, 5) + '-'; }
  // сервер прислал профиль: с него начинается новый отсчёт
  base(s) { this.ring = [{ id: idOf(s), p: JSON.stringify(s) }]; }
  // сохранение уходит на сервер
  stamp(p) { if (p.pos) p.pos.sv = this.tag + (this.n++).toString(36); this.ring.push({ id: idOf(p), p: JSON.stringify(p) }); if (this.ring.length > MAX) this.ring.shift(); }
  // сервер сам изменил профиль (рынок, семья, донат…): это уже учтено у него, к несохранённому не относится
  tied(p, fn, reset) {
    const was = copy(p), old = [...this.ring]; fn(); const now = copy(p); if (JSON.stringify(was) === JSON.stringify(now)) return;
    for (const r of old) { const q = merge(JSON.parse(r.p), was, now); if (reset) { q.cash = now.cash; q.bank = now.bank; } r.p = JSON.stringify(q); }
  }
  // отправлено вслед за последним сохранением: не дошло сохранение — не дошло и это, тогда вернуть
  undo(d) { const r = this.ring[this.ring.length - 1]; if (r) (r.undo ||= []).push(d); }

  // s — профиль с сервера, l — профиль в игре; null — сервер знает что-то более новое, чем эта игра
  join(s, l, { owned = false, room = 21000 } = {}) {
    const id = idOf(s), i = this.ring.map((r) => r.id).lastIndexOf(id); if (i < 0) return null;
    const b = JSON.parse(this.ring[i].p), out = {}; l = { ...l }; let back = 0;
    for (const r of this.ring.slice(i + 1)) for (const d of r.undo || []) { add(l, d); back += d.bank || 0; }
    for (const k of new Set([...Object.keys(s), ...Object.keys(l)])) {
      const v = SERVER.has(k) ? s[k] : k === 'pos' ? l.pos || s.pos : k === 'cars' && owned ? s.cars?.map((c) => { const m = l.cars?.find((x) => x.id === c.id); return m ? { ...c, fuel: m.fuel } : c; }) : k === 'level' && s.level < b.level ? l.level : merge(s[k], b[k], l[k]); // уровень сервер засчитывает с задержкой
      if (v !== undefined) out[k] = v;
    }
    for (const k of ['health', 'armor', 'hunger']) if (out[k] > 100) out[k] = 100;
    // за раз сервер принимает прибавку не больше room, иначе отклоняет её целиком
    const lost = Math.max(0, money(out) - money(s) - room); if (lost) { const c = Math.min(lost, Math.floor(out.bank || 0)); out.bank -= c; out.cash -= lost - c; }
    return { profile: out, lost, back, gain: money(out) - money(s) };
  }

  // игру закрыли, пока связи не было: доложим при следующем входе
  store(p) { try { localStorage.setItem(KEY, JSON.stringify({ url: this.url, name: p.name, ring: this.ring, l: p })); } catch { /* нет места */ } }
  // записанное подходит, только если сервер с тех пор не получал других сохранений
  load(s) {
    let d; try { d = JSON.parse(localStorage.getItem(KEY)); } catch { /* */ } if (!d || d.url !== this.url || d.name !== s.name) return null;
    if (!d.ring?.some((r) => r.id === idOf(s))) { try { localStorage.removeItem(KEY); } catch { /* */ } return null; }
    this.ring = d.ring; return d.l;
  }
}
