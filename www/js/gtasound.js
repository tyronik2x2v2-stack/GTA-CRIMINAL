// Звуки GTA SA: моторы, выстрелы, удары, гудки, сирены, шаги, вода, крики.
// Файлы лежат в assets/gta/snd; если какого-то звука нет, играет звук из audio.js.
import { G, clamp } from './state.js';
import { input } from './input.js';
import { gtaBytes, gtaJson } from './gtafiles.js';

const buf = new Map(), last = {};
let busy = false, X = null, index = null, vars = {}, voices = new Map(), loops = new Map(), pickT = 0;

export async function initGtaSound(ctx, out) {
  if (index || busy) return; X = { ctx, out }; busy = true;
  try { index = await gtaJson('snd/index.json'); } catch { return; } finally { busy = false; }
  for (const k in index) { const m = /^(.*)_(\d+)$/.exec(k); if (m && !/^e\d/.test(k)) (vars[m[1]] ??= []).push(k); }
  for (const k of ['step_hard', 'step_grass', 'gun_pistol', 'gun_smg', 'gun_rifle', 'gun_shotgun', 'punch', 'crash', 'thud', 'glass', 'explode', 'splash', 'pain_m', 'pain_f']) for (const v of vars[k] || []) load(v);
  for (const k of ['tail_pistol', 'tail_smg', 'tail_rifle', 'tail_shotgun', 'horn0', 'siren', 'skid', 'scrape', 'fire', 'explode_far']) load(k);
}
export const loadGtaSound = () => { if (X) initGtaSound(X.ctx, X.out); }; // файлы скачаны уже после запуска
export const gtaReady = () => !!index;
function load(n) {
  let b = buf.get(n); if (b !== undefined) return b instanceof Promise ? null : b;
  if (!index?.[n]) return null;
  buf.set(n, gtaBytes('snd/' + n + '.wav').then((a) => new Promise((ok, bad) => { const p = X.ctx.decodeAudioData(a, ok, bad); p?.catch?.(bad); })).then((v) => { buf.set(n, v); }).catch(() => buf.set(n, null)));
  return null;
}
function choose(n) { const l = vars[n]; if (!l) return n; let i = Math.random() * l.length | 0; if (l[i] === last[n]) i = (i + 1) % l.length; return (last[n] = l[i]); }
function source(n) { const b = load(n); if (!b) return null; const s = X.ctx.createBufferSource(), i = index[n]; s.buffer = b; if (Array.isArray(i)) { s.loop = true; s.loopStart = Math.min(i[1], b.duration - 0.01); s.loopEnd = b.duration; } return s; }

// один звук; at = {x,y,z} — место в мире: громкость и сторона считаются от игрока
export function gplay(name, { gain = 0.7, rate = 1, vary = 0.05, at = null, range = 60, delay = 0, dur = 0, wet = 0.08, pan = 0, lowpass = 0 } = {}) {
  if (!index) return false;
  const n = choose(name), s = source(n); if (!s) return !!index[n] && buf.get(n) !== null && at !== null;
  if (at) { const h = hear(at, range); if (h[0] < 0.01) return true; gain *= h[0]; pan = h[1]; if (h[2] > 45) lowpass ||= 2600; }
  const t = X.ctx.currentTime + delay, g = X.ctx.createGain(); s.playbackRate.value = rate * (1 + (Math.random() * 2 - 1) * vary); g.gain.value = gain;
  let o = s; if (lowpass) { const f = X.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lowpass; o.connect(f); o = f; }
  o.connect(g); X.out(g, wet, pan); s.start(t);
  if (s.loop) { const d = dur || 0.45; g.gain.setValueAtTime(gain, t + d - 0.05); g.gain.linearRampToValueAtTime(0, t + d); s.stop(t + d + 0.02); }
  s.onended = () => { try { g.disconnect(); } catch { /* уже отключён */ } };
  return true;
}
function hear(p, range) {
  const c = G.camera?.position || G.player; if (!c) return [1, 0, 0];
  const dx = p.x - c.x, dy = (p.y ?? c.y) - c.y, dz = p.z - c.z, d = Math.hypot(dx, dy, dz), k = d >= range ? 0 : (1 - d / range) ** 1.6, yaw = G.player?.camYaw || 0;
  return [k, clamp((dx * Math.cos(yaw) - dz * Math.sin(yaw)) / Math.max(d, 4) * 0.7, -0.7, 0.7), d];
}

// длящийся звук с целевой громкостью: сирена, визг, скрежет, огонь, дождь. Глохнет сам, если его не поддерживать
export function hold(key, name, gain, { rate = 1, pan = 0, keep = 0.3 } = {}) {
  if (!index) return false;
  let l = loops.get(key);
  if (!l) {
    if (gain < 0.01) return true; const s = source(name); if (!s) return !!index[name]; s.loop = true;
    const g = X.ctx.createGain(), p = X.ctx.createStereoPanner?.(); g.gain.value = 0; s.connect(g); if (p) { g.connect(p); X.out(p, 0.05); } else X.out(g, 0.05);
    s.start(0, Math.random() * s.buffer.duration * 0.8); loops.set(key, l = { s, g, p });
  }
  const t = X.ctx.currentTime; l.till = t + keep; l.g.gain.setTargetAtTime(gain, t, 0.07); l.s.playbackRate.setTargetAtTime(rate, t, 0.08); l.p?.pan.setTargetAtTime(pan, t, 0.1); return true;
}
function endLoop(l) { const t = X.ctx.currentTime; l.g.gain.cancelScheduledValues(t); l.g.gain.setTargetAtTime(0, t, 0.08); try { l.s.stop(t + 0.5); } catch { /* уже остановлен */ } setTimeout(() => { try { (l.p || l.g).disconnect(); } catch { /* уже отключён */ } }, 700); }

// ---------- моторы ----------
// банк холостых: _1 — холостой ход, _0 — накат; банк хода: _0 — под газом, _2 — переключение
class Voice {
  constructor(v) {
    this.v = v; this.sp = v.speed; this.load = 0; this.rpm = 0; this.gear = 0; const [drive, idle] = v.spec.snd || [-1, -1], c = X.ctx;
    this.air = v.spec.kind === 'heli' || v.spec.kind === 'plane'; this.g = c.createGain(); this.g.gain.value = 0; this.f = c.createBiquadFilter(); this.f.type = 'lowpass'; this.f.frequency.value = 6000; this.p = c.createStereoPanner?.();
    this.g.connect(this.f); if (this.p) { this.f.connect(this.p); X.out(this.p, 0.04); } else X.out(this.f, 0.04);
    const main = idle > 0 ? idle : drive > 0 && drive !== 2 ? drive : 107;
    this.names = this.air || v.spec.kind === 'boat' ? [`e${main}_0`] : drive === idle || drive < 0 ? [`e${main}_1`, `e${main}_0`] : [`e${idle}_1`, `e${idle}_0`, `e${drive}_0`]; this.shift = `e${drive}_2`; this.l = [];
  }
  ready() {
    if (this.l.length) return true;
    const names = this.names.filter((n) => index[n]); if (!names.length) return false; const b = names.map(load); if (b.some((x) => !x)) return false; load(this.shift);
    for (const n of names) { const s = source(n), g = X.ctx.createGain(); s.loop = true; g.gain.value = 0; s.connect(g).connect(this.g); s.start(0, Math.random() * s.buffer.duration * 0.7); this.l.push({ s, g }); } return true;
  }
  update(dt, vol, pan, lp) {
    if (!this.ready()) return false; const v = this.v, t = X.ctx.currentTime, set = (p, x, k = 0.08) => p.setTargetAtTime(x, t, k), s = Math.abs(v.speed), top = v.spec.maxSpeed || 40;
    const acc = (s - Math.abs(this.sp)) / Math.max(dt, 0.001); this.sp = v.speed; this.load += (clamp(acc / 3 + (s > top * 0.85 ? 0.6 : 0), 0, 1) - this.load) * Math.min(1, dt * 7);
    if (this.air) { const r = v.rotor ?? (v.engine ? 1 : 0); set(this.l[0].g.gain, r); set(this.l[0].s.playbackRate, 0.45 + r * 0.5 + clamp(s / top, 0, 1) * 0.15); }
    else if (this.l.length === 1) { const k = clamp(s / top, 0, 1); set(this.l[0].g.gain, 0.55 + k * 0.45); set(this.l[0].s.playbackRate, 0.6 + k * 0.7 + this.load * 0.12); }
    else {
      const G5 = 5, span = top / G5, gear = Math.min(G5 - 1, s / span | 0), n = clamp((s - gear * span) / span, 0, 1), rpm = s < 0.6 ? 0 : gear ? 0.38 + n * 0.62 : 0.12 + n * 0.88;
      if (gear > this.gear && this.load > 0.3 && s > 4) { const b = load(this.shift); if (b) { const o = X.ctx.createBufferSource(), g = X.ctx.createGain(); o.buffer = b; g.gain.value = 0.35; o.connect(g).connect(this.g); o.start(t); } } this.gear = gear;
      this.rpm += (rpm - this.rpm) * Math.min(1, dt * 9); const r = this.rpm, idle = clamp(1 - r * 5, 0, 1), on = this.l[2] ? this.load : 0;
      set(this.l[0].g.gain, idle * 0.7); set(this.l[0].s.playbackRate, 0.95 + r * 0.8);
      set(this.l[1].g.gain, (1 - idle) * Math.sqrt(1 - on) * 0.75); set(this.l[1].s.playbackRate, 0.65 + r * 0.75);
      if (this.l[2]) { set(this.l[2].g.gain, (1 - idle * 0.6) * Math.sqrt(on)); set(this.l[2].s.playbackRate, 0.62 + r * 0.6); }
    }
    set(this.g.gain, vol, 0.1); if (this.p) set(this.p.pan, pan, 0.12); set(this.f.frequency, lp, 0.1); return true;
  }
  stop() { const t = X.ctx.currentTime; this.g.gain.cancelScheduledValues(t); this.g.gain.setTargetAtTime(0, t, 0.12); for (const l of this.l) try { l.s.stop(t + 0.8); } catch { /* уже остановлен */ } setTimeout(() => { try { (this.p || this.f).disconnect(); } catch { /* уже отключён */ } }, 1000); }
}
let mine = null, muted = false;
// мотор машины игрока; false — звука GTA для неё нет, пусть играет прежний
export function playerEngine(on, v) {
  if (!index) return false;
  if (!on || !v) { if (mine) { voices.get(mine)?.stop(); voices.delete(mine); mine = null; } return false; }
  if (!v.spec.snd || (v.spec.snd[0] < 0 && v.spec.snd[1] < 0 && v.spec.kind !== 'plane')) return false;
  if (mine !== v) { if (mine) { voices.get(mine)?.stop(); voices.delete(mine); } mine = v; if (!voices.has(v)) voices.set(v, new Voice(v)); }
  return true;
}
export function muteWorld(m) { muted = m; if (m && index) { for (const o of voices.values()) o.stop(); voices.clear(); mine = null; for (const l of loops.values()) endLoop(l); loops.clear(); } }
export function updateGtaSound(dt) {
  if (!index || !G.player) return; const pl = G.player, t = X.ctx.currentTime;
  if (muted && !document.hidden) muted = false; if (muted) return;
  for (const [k, l] of loops) if (l.till < t) { endLoop(l); loops.delete(k); }
  if ((pickT -= dt) <= 0) { // слышны три ближайшие машины и все летающие рядом
    pickT = 0.4; const c = G.camera.position, near = [];
    if (!G.interior) for (const v of G.vehicles) { if (v === mine || !v.engine && !v.driver && v.kind !== 'traffic' && v.kind !== 'rail' || v.spec.snd == null || v.dead) continue; const r = v.spec.kind === 'heli' || v.spec.kind === 'plane' ? 190 : v.spec.kind === 'train' ? 90 : 42, d = Math.hypot(v.x - c.x, (v.y || 0) - c.y, v.z - c.z); if (d < r) near.push([d / r, v, r]); }
    near.sort((a, b) => a[0] - b[0]); near.length = Math.min(near.length, 3); const keep = new Set(near.map((n) => n[1])); if (mine) keep.add(mine);
    for (const [v, o] of voices) if (!keep.has(v)) { o.stop(); voices.delete(v); } for (const [, v, r] of near) { if (!voices.has(v)) voices.set(v, new Voice(v)); voices.get(v).r = r; }
  }
  for (const [v, o] of voices) { if (v === mine) o.update(dt, 0.5, 0, 9000); else { const h = hear(v, o.r || 42); o.update(dt, h[0] * 0.5, h[1], Math.max(400, 5000 - h[2] * 40)); } }
  const v = pl.vehicle;
  if (v && pl.vehicleSeat === 0 && !v.flying && ['car', 'bike'].includes(v.spec.kind) ) { // визг шин
    const s = Math.abs(v.speed), k = v.rig ? (v.slip > 0.2 && s + Math.hypot(v.slx, v.slz) > 3 ? 0.35 + 0.65 * v.slip : 0) : s < 5 ? 0 : input.handbrake || input.keys.has('KeyC') ? 1 : (input.brake || input.keys.has('Space')) && s > 9 ? 0.7 : Math.abs(v.slip || 0) > 0.25 ? 0.5 : 0; if (k) hold('skid', 'skid', 0.3 * k, { rate: 0.85 + Math.min(0.3, s / 100), keep: 0.12 });
  }
  let f = null, fd = 45; for (const q of G.vehicles) if (q.dmg?.state === 'fire') { const d = Math.hypot(q.x - pl.x, q.z - pl.z); if (d < fd) { fd = d; f = q; } } if (f) { const h = hear(f, 45); hold('fire', 'fire', h[0] * 0.8, { pan: h[1] }); }
}
export function siren(k, at) { if (!index) return false; const h = at ? hear(at, 150) : [k, 0]; return hold('siren', 'siren', Math.max(h[0], 0.03) * 0.55, { pan: h[1], keep: 0.8 }); }
export function horn(v, at) { if (!index) return false; const [i, r] = v?.spec?.horn || [0, 1]; if (i < 0) return v?.spec?.kind === 'bike'; const n = v?.spec?.len > 8 ? 'horn_truck' : 'horn' + i; return gplay(index[n] ? n : 'horn0', { gain: 0.55, rate: r || 1, vary: 0, dur: 0.5, at, range: 80 }); }
const GUN = { pistol: ['pistol', 1], glock: ['pistol', 1.05], deagle: ['pistol', 0.8], colt: ['pistol', 1], revolver: ['pistol', 0.85], smg: ['smg', 1], uzi: ['smg', 1.08], tec9: ['smg', 1.12], mp5: ['smg', 0.95], rifle: ['rifle', 1], ak: ['rifle', 0.92], ak47: ['rifle', 0.92], m4: ['rifle', 1.05], sniper: ['sniper', 1], shotgun: ['shotgun', 1], pump: ['shotgun', 1], silenced: ['silenced', 1] };
export function gun(kind, far, at) {
  if (!index) return false; const [n, r] = GUN[kind] || GUN.pistol; if (!gplay('gun_' + n, { gain: far ? 0.3 : 0.95, rate: r, vary: 0.03, at, range: 170, lowpass: far ? 2200 : 0, wet: 0.2 })) return false;
  const tail = n === 'sniper' ? 'tail_rifle' : 'tail_' + n; if (index[tail]) gplay(tail, { gain: far ? 0.3 : 0.45, rate: r, at, range: 220, delay: 0.02, wet: 0.2 }); return true;
}
export function pain(p) { if (!index) return false; return gplay(p === G.player ? (G.profile?.gender === 'f' ? 'pain_f' : 'pain_p') : G.skinOf?.(p)?.gender === 'f' ? 'pain_f' : 'pain_m', { gain: 0.8, at: p === G.player ? null : p, range: 45, vary: 0.04 }); }
