// Лодки, вертолёты, самолёты и поезда: своя физика вместо автомобильной.
// Высота, вода и рельсы есть только на карте GTA San Andreas; во встроенном городе эта техника стоит на месте.
import { G, clamp, angleLerp } from './state.js';
import { nearbyVehicles } from './entities.js';
import { FX } from './fx.js';

const KINDS = new Set(['boat', 'heli', 'plane', 'train']);
export const special = (v) => KINDS.has(v.spec.kind);
export const flies = (v) => v.spec.kind === 'heli' || v.spec.kind === 'plane';
const FLOATS = new Set(['skimmer', 'seaspar', 'leviathn']); // садятся на воду
const near = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));

function burn(v, dt, k) { if (v.engine && !v.spec.noFuel) { v.fuel = Math.max(0, v.fuel - dt * k); if (v.fuel <= 0) v.engine = false; } }
const works = (v) => v.engine && v.fuel > 0 && v.hp > 0 && v.dmg.state !== 'wreck';

// опора под машиной: земля или вода
function ground(v) {
  const c = G.world.col;
  let g = c.floor(v.x, v.z, v.y + 0.6, 0.9);
  const w = c.waterY(v.x, v.z);
  if (w != null && (g == null || g < w)) { v.onWater = true; return FLOATS.has(v.model) || v.spec.kind === 'boat' ? w : Math.max(g ?? -1e9, w - 1.6); }
  v.onWater = false;
  return g;
}

export function driveSpecial(v, dt, throttle, steer, brake, fly) {
  if (!G.world.gta || v.m.blank) { v.speed = 0; v.sync(dt); return; }
  if (v.spec.kind === 'train') return; // поездами управляет Trains
  if (!v.driver) { throttle = steer = 0; fly = null; brake = v.spec.kind === 'boat' || !v.flying; }
  const c = fly || { lift: 0, pitch: throttle, roll: steer };
  if (v.spec.kind === 'boat') boat(v, dt, throttle, steer, brake);
  else if (v.spec.kind === 'heli') heli(v, dt, c);
  else plane(v, dt, c);
  v.crashT = Math.max(0, v.crashT - dt); v.sync(dt);
}

// шаг по горизонтали со стенами; true — ударились
function step(v, dt, vx, vz) {
  const nx = v.x + vx * dt, nz = v.z + vz * dt, w = G.world;
  if (!w.loaded(nx, nz)) { if (flies(v) && v.y > 40) { v.x = nx; v.z = nz; } else v.speed = 0; return false; }
  const s = w.sweep(v, nx, nz);
  if (s.hold) { v.speed = 0; return false; }
  v.x = s.hit ? s.x : nx; v.z = s.hit ? s.z : nz;
  if (s.hit) { const sp = Math.abs(v.speed); v.wallHit(s.px, s.pz, dt, s.end); v.slx = v.slz = 0; v.spin = 0; if (flies(v) && sp > 14 && v.flying) crash(v, sp); }
  for (const o of nearbyVehicles(v.x, v.z, 14)) {
    if (o === v || o.kind === 'remote' || Math.abs(o.y - v.y) > 2.2) continue;
    const dx = v.x - o.x, dz = v.z - o.z, d = Math.hypot(dx, dz), m = (v.spec.len + o.spec.len) * 0.3;
    if (d >= m || d < 1e-4) continue;
    v.x += (dx / d) * (m - d); v.z += (dz / d) * (m - d);
    if (Math.abs(v.speed) > 6 && v.crashT <= 0) { v.crashT = 0.3; o.impact(-dx / d, -dz / d, Math.min(12, Math.abs(v.speed) * 0.5), dt, v); v.speed *= 0.5; }
  }
  return s.hit;
}
// воздушное судно на полной скорости встретило стену или землю
function crash(v, sp) {
  if (v.crashed || v.kind === 'remote') return;
  if (sp > 24) { v.crashed = true; v.dmg.explode(); if (v.driver === G.player) G.player.hurt(200, 'Авиакатастрофа'); } else v.damage(sp * 16);
}

function boat(v, dt, th, st, brake) {
  const col = G.world.col, sp = v.spec, w = col.waterY(v.x, v.z), g = col.floor(v.x, v.z, v.y + 0.6, 0.9);
  const wet = w != null && (g == null || g < w - 0.25);
  if (!works(v) || !wet) th = 0;
  const max = sp.maxSpeed, a = 5 + max * 0.12;
  if (brake) v.speed = near(v.speed, 0, 1.6, dt);
  else if (th) v.speed += a * th * dt * (th > 0 ? 1 - v.speed / max : 0.5);
  else v.speed = near(v.speed, 0, 0.35, dt);
  v.speed = clamp(v.speed, -max * 0.25, max);
  if (!wet) v.speed = near(v.speed, 0, 5, dt);
  v.steer = angleLerp(v.steer, st * 0.48, 1 - Math.exp(-dt * 5));
  const turn = v.steer * 2.1 * clamp(v.speed / 9, -1, 1) * (1.25 - Math.min(1, Math.abs(v.speed) / max) * 0.5) * clamp(12 / sp.len, 0.45, 1.1);
  v.ry -= turn * dt;
  // нос вышел на берег — дальше не идём
  const dir = Math.sign(v.speed) || 1, fx = Math.sin(v.ry), fz = Math.cos(v.ry), bx = v.x + fx * dir * sp.len * 0.4, bz = v.z + fz * dir * sp.len * 0.4;
  if (wet && Math.abs(v.speed) > 0.3) {
    const bw = col.waterY(bx, bz), bf = col.floor(bx, bz, v.y + 0.6, 0.9);
    if (bw == null || (bf != null && bf > bw - 0.2)) { if (Math.abs(v.speed) > 9 && v.crashT <= 0) { v.crashT = 0.6; v.damage(Math.abs(v.speed) * 6); v.playCrashSound(0.6); } v.speed *= -0.25; }
  }
  step(v, dt, fx * v.speed + v.slx, fz * v.speed + v.slz);
  v.slx *= Math.exp(-dt * 2); v.slz *= Math.exp(-dt * 2);
  const t = performance.now() / 1000, k = Math.abs(v.speed) / max;
  v.vy = 0;
  if (w != null && (g == null || g < w)) v.y = near(v.y, w + Math.sin(t * 1.3 + v.id) * 0.06, 8, dt); else if (g != null) v.y = near(v.y, g, 8, dt);
  v.pitch = near(v.pitch || 0, -k * 0.09 + Math.sin(t * 1.1 + v.id * 2) * 0.015, 3, dt);
  v.roll = near(v.roll || 0, turn * 0.22 + Math.sin(t * 0.9 + v.id) * 0.02, 3, dt);
  if (k > 0.15 && wet) wake(v, dt, k);
  burn(v, dt, 0.02 + Math.abs(v.speed) * 0.002);
}
function wake(v, dt, k) {
  v.wakeT = (v.wakeT || 0) - dt; if (v.wakeT > 0 || !FX.near(v.x, v.z, 120)) return; v.wakeT = 0.05;
  const s = Math.sin(v.ry), c = Math.cos(v.ry), l = v.spec.len * 0.45;
  for (const q of [-1, 1]) FX.smoke(v.x - s * l + c * q * v.spec.wid * 0.3, v.y + 0.15, v.z - c * l - s * q * v.spec.wid * 0.3, { tone: 0.02, alpha: 0.35 * k + 0.1, size: 0.6 + k, life: 0.9, up: 0.5, spread: 0.8 });
}

function heli(v, dt, c) {
  const on = works(v), sp = v.spec, max = Math.min(sp.maxSpeed, 55), col = G.world.col;
  v.rotor = clamp((v.rotor || 0) + (on ? dt / 4.5 : -dt / 7), 0, 1);
  const g = ground(v) ?? -1e9, h = v.y - g, ready = v.rotor > 0.92, fly = v.flying;
  let vf = v.speed;
  if (ready && on) {
    const up = c.lift > 0 ? 11 : -Math.min(9, 1.2 + h * 0.55);
    v.vy = near(v.vy || 0, fly || c.lift > 0 ? Math.abs(c.lift) * (c.lift ? up : 0) : 0, 1.8, dt);
    if (v.y > 550) v.vy = Math.min(v.vy, 0);
  } else v.vy = Math.max(-45, (v.vy || 0) - 9.8 * dt * (v.dmg.state === 'wreck' ? 1 : 0.55)); // авторотация: без двигателя падает медленнее
  if (h > 0.25 || v.vy > 0.3) v.flying = true;
  if (v.flying) {
    vf = near(vf, on ? c.pitch * (c.pitch > 0 ? max : max * 0.35) : 0, on ? 0.75 : 0.25, dt);
    v.steer = near(v.steer, c.roll * 0.48, 5, dt);
    v.ry -= v.steer * 2.3 * (on ? 1 : 0.3) * dt;
    if (v.dmg.state === 'wreck' || v.hp < 120) v.ry += 3 * dt;
  } else { vf = 0; v.steer = near(v.steer, 0, 5, dt); }
  v.speed = vf;
  step(v, dt, Math.sin(v.ry) * vf, Math.cos(v.ry) * vf);
  let y = v.y + (v.flying ? v.vy * dt : 0);
  if (v.vy > 0 && col.ceiling(v.x, v.z, v.y + Math.min(sp.h, 4) - 0.9) < y + Math.min(sp.h, 4)) { y = v.y; v.vy = 0; }
  if (y < g || (y <= g + 0.02 && v.vy <= 0)) {
    if (v.flying) { const hard = -v.vy; if (hard > 6) { v.damage((hard - 5) * 45); v.playCrashSound(clamp(hard / 14, 0.3, 1)); if (hard > 20) crash(v, 99); if (v.driver === G.player && hard > 9) G.player.hurt((hard - 8) * 5, 'Жёсткая посадка'); } }
    y = g; v.vy = 0; v.flying = false; v.speed = near(v.speed, 0, 4, dt);
    if (v.onWater && !FLOATS.has(v.model)) { v.engine = false; if (v.hp > 0 && v.kind !== 'remote') v.damage(60 * dt); }
  }
  v.y = y;
  v.pitch = near(v.pitch || 0, v.flying ? (v.speed / max) * 0.3 : 0, 3, dt);
  v.roll = near(v.roll || 0, v.flying ? v.steer * (0.25 + Math.abs(v.speed) / max * 0.75) : 0, 3, dt);
  burn(v, dt, 0.06);
  if (v.rotor > 0.7 && h < 9 && h > -1) { v.wakeT = (v.wakeT || 0) - dt; if (v.wakeT <= 0) { v.wakeT = 0.12; const a = Math.random() * 6.28, r = 2 + Math.random() * 3; FX.smoke(v.x + Math.sin(a) * r, g + 0.2, v.z + Math.cos(a) * r, { tone: v.onWater ? 0.02 : 0.5, alpha: 0.22, size: 1.2, life: 1.2, up: 0.4, spread: 2 }); } }
}

function plane(v, dt, c) {
  const on = works(v), sp = v.spec, max = sp.maxSpeed, vr = Math.min(24, max * 0.42), g = ground(v) ?? -1e9, jet = v.model === 'hydra';
  v.rotor = clamp((v.rotor || 0) + (on ? dt / 2.5 : -dt / 5), 0, 1);
  const gas = on && v.rotor > 0.6 ? c.lift : Math.min(0, c.lift);
  const onGround = !v.flying;
  if (gas > 0) v.speed += (jet ? 14 : 8.5) * dt * gas * (1 - v.speed / max * 0.75);
  else if (gas < 0) v.speed = onGround && v.speed < 0.5 && on ? Math.max(-4, v.speed - 3 * dt) : v.speed - (onGround ? 11 : 6) * dt;
  else v.speed = near(v.speed, on && !onGround ? max * 0.62 : 0, onGround ? 0.25 : 0.12, dt); // в полёте без газа держит крейсерскую скорость
  if (v.speed > max) v.speed = near(v.speed, max, 1.5, dt);
  if (!onGround) v.speed = Math.max(v.speed, 4);
  let p = v.climb || 0;
  v.steer = near(v.steer, c.roll * 0.48, 4, dt);
  if (onGround) {
    v.ry -= v.steer * 1.7 * clamp(v.speed / 9, -1, 1) * dt * (v.speed > vr ? 0.4 : 1);
    v.roll = near(v.roll || 0, 0, 5, dt);
    p = v.speed > vr ? (c.pitch < -0.15 ? 0.16 : v.speed > vr * 1.35 ? 0.07 : 0) : 0;
    v.vy = 0;
    if (p > 0) { v.flying = true; v.vy = 1.5; }
  } else {
    const lift = jet ? 1 : clamp(v.speed / vr, 0, 1);
    p = near(p, clamp(-c.pitch * 0.75, -0.95, 0.75) * lift - (1 - lift) * 0.7, 1.5, dt);
    if (v.y > 700) p = Math.min(p, 0);
    v.roll = near(v.roll || 0, v.steer * 2.1, 2.2, dt);
    v.ry -= v.roll * 0.5 * clamp(v.speed / vr, 0.3, 1.2) * clamp(18 / sp.len, 0.45, 1.1) * dt;
    v.speed -= Math.sin(p) * 7 * dt;
    v.vy = Math.sin(p) * v.speed - (1 - lift * lift) * 9 - (on ? 0 : 1.2);
    if (v.dmg.state === 'wreck') v.vy -= 14;
  }
  v.climb = p;
  const f = v.speed * (onGround ? 1 : Math.cos(p));
  step(v, dt, Math.sin(v.ry) * f, Math.cos(v.ry) * f);
  let y = v.y + v.vy * dt;
  if (onGround) {
    const d = v.y - g;
    if (d > 1.2) { v.flying = true; v.climb = -0.05; } else y = g > v.y ? near(v.y, g, 14, dt) : g;
  } else if (y <= g) {
    const hard = -v.vy, bank = Math.abs(v.roll || 0);
    if (hard > 9 || (hard > 5 && bank > 0.7)) crash(v, 20 + hard); else if (hard > 4.5) { v.damage(hard * 25); v.playCrashSound(0.5); }
    y = g; v.vy = 0; v.flying = false; v.climb = 0;
  }
  if (v.onWater && !FLOATS.has(v.model) && y <= g + 0.05) { v.speed = near(v.speed, 0, 2.5, dt); v.engine = false; }
  v.y = y;
  v.pitch = near(v.pitch || 0, v.flying ? -v.climb : 0, 4, dt);
  burn(v, dt, 0.05 + v.speed * 0.0012);
}

// вид: винты, высота, наклон
export function syncSpecial(v, dt) {
  const w = G.world;
  if (w.gta && v.spec.kind !== 'train') {
    if (v.kind === 'remote') { v.rotor = clamp((v.rotor || 0) + dt / 4, 0, 1); }
    else if (v._sx == null || Math.hypot(v.x - v._sx, v.z - v._sz) > 60 || v._hold) {
      if (!w.loaded(v.x, v.z)) { v._hold = !v.flying; if (!v.flying && v.hintY != null) v.y = v.hintY; }
      else if (!v.flying) {
        const wy = w.col.waterY(v.x, v.z), g = w.col.floor(v.x, v.z, (v.hintY ?? 900) + 1.5, 0.9);
        v.y = wy != null && (g == null || g < wy) ? wy : g ?? v.hintY ?? 0; v._hold = false; v.hintY = null;
      }
    }
    v._sx = v.x; v._sz = v.z;
  } else if (!w.gta) v.y = w.groundY(v.x, v.z);
  if (v.m.rotors?.length) {
    v.rotA = ((v.rotA || 0) + (v.rotor || 0) * dt * 38) % (Math.PI * 2);
    const fast = (v.rotor || 0) > 0.6;
    for (const r of v.m.rotors) { r.o.visible = r.fast === fast; r.o.rotation[r.axis] = v.rotA * (r.fast ? 0.35 : 1); }
  }
  v.group.rotation.order = 'YXZ'; v.group.rotation.x = v.pitch || 0; v.group.rotation.z = v.roll || 0;
}

// брошенный в воздухе вертолёт падает, самолёт планирует, лодка качается
export function idleCrafts(dt) {
  for (const v of G.vehicles) if (!v.driver && v.kind !== 'remote' && special(v) && v.spec.kind !== 'train' && (v.flying || v.rotor > 0 || (v.spec.kind === 'boat' && Math.abs(v.x - G.player.x) + Math.abs(v.z - G.player.z) < 160))) { if (!v.flying) v.engine = false; driveSpecial(v, dt, 0, 0, true, null); }
}

// ---------- поезда ----------
// Ходят по настоящим рельсам GTA по расписанию от часов: у всех игроков поезд в одном и том же месте.
const LINES = [
  { track: 0, cars: ['streak', 'streakc', 'streakc'], v: 24, wait: 18, shift: 0 },
  { track: 0, cars: ['freight', 'freiflat', 'freibox', 'freiflat'], v: 19, wait: 0, shift: 0.5 },
  { track: 2, cars: ['tram'], v: 10, wait: 0, shift: 0 },
  { track: 2, cars: ['tram'], v: 10, wait: 0, shift: 0.5 },
  { track: 3, cars: ['freight', 'freibox', 'freibox'], v: 18, wait: 0, shift: 0.2 },
];
const GAP = 0.7, ACC = 2.2;
export class Trains {
  constructor(rails, Vehicle) {
    this.Vehicle = Vehicle; this.tracks = (rails || []).map((r) => {
      const s = [0]; for (let i = 1; i <= r.length; i++) { const a = r[i - 1], b = r[i % r.length]; s.push(s[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])); }
      return { p: r, s, len: s[r.length], stops: r.flatMap((q, i) => (q[3] ? [s[i]] : [])) };
    });
    this.trains = LINES.filter((l) => this.tracks[l.track]?.len > 200).map((l) => {
      const T = this.tracks[l.track], st = l.wait && T.stops.length ? T.stops : null, legs = [];
      let t = 0;
      if (st) for (let i = 0; i < st.length; i++) { const D = (st[(i + 1) % st.length] - st[i] + T.len) % T.len || T.len, go = D / l.v + l.v / ACC; legs.push({ t, s: st[i], D, go }); t += l.wait + go; }
      return { ...l, T, legs, cycle: st ? t : T.len / l.v, veh: [], pt: 0 };
    });
  }
  at(T, s) {
    s = ((s % T.len) + T.len) % T.len; let a = 0, b = T.p.length; while (b - a > 1) { const m = (a + b) >> 1; if (T.s[m] <= s) a = m; else b = m; }
    const p = T.p[a], q = T.p[(a + 1) % T.p.length], k = (s - T.s[a]) / Math.max(1e-3, T.s[a + 1] - T.s[a]);
    return [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k, p[2] + (q[2] - p[2]) * k];
  }
  // где сейчас поезд по расписанию: [путь, скорость]
  plan(t) {
    const now = Date.now() / 1000 + t.shift * t.cycle, c = now % t.cycle;
    if (!t.legs.length) return [c * t.v, t.v];
    let L = t.legs[0]; for (const l of t.legs) if (l.t <= c) L = l;
    const u = c - L.t - t.wait; if (u <= 0) return [L.s, 0];
    const r = t.v / ACC, end = L.go - r;
    if (u < r) return [L.s + ACC * u * u / 2, ACC * u];
    if (u < end) return [L.s + t.v * (u - r / 2), t.v];
    const q = L.go - u; return [L.s + L.D - ACC * q * q / 2, ACC * Math.max(0, q)];
  }
  update(dt) {
    const pl = G.player; if (!pl || !G.world.gta) return;
    for (const t of this.trains) {
      let [s, sp] = this.plan(t);
      const lead = t.veh[0], drv = lead?.driver;
      if (drv === pl) t.manual ??= { s, sp };
      if (t.manual) {
        const m = t.manual;
        if (drv !== pl) { m.sp = near(m.sp, 0, 0.6, dt); if (Math.abs(m.sp) < 0.1) m.sp = 0; if (Math.hypot(lead.x - pl.x, lead.z - pl.z) > 260 && !pl.vehicle) t.manual = null; }
        m.s += m.sp * dt; s = m.s; sp = m.sp;
      }
      const h = this.at(t.T, s), d = Math.hypot(h[0] - pl.x, h[2] - pl.z), riding = pl.vehicle && t.veh.includes(pl.vehicle);
      if (!riding && (d > 330 || G.interior)) { if (t.veh.length && (d > 390 || G.interior)) { for (const v of t.veh) v.dispose(); t.veh = []; t.manual = null; } continue; }
      if (!t.veh.length) { if (d > 320) continue; t.veh = t.cars.map((m) => { const v = new this.Vehicle(m, null, h[0], h[2], 0, { kind: 'rail', y: h[1] }); v.engine = true; v.rail = t; return v; }); }
      let q = s;
      t.veh.forEach((v, i) => {
        const L = v.spec.len, mid = q - L / 2; q -= L + GAP;
        const a = this.at(t.T, mid + L * 0.33), b = this.at(t.T, mid - L * 0.33);
        v.x = (a[0] + b[0]) / 2; v.y = (a[1] + b[1]) / 2; v.z = (a[2] + b[2]) / 2;
        v.ry = Math.atan2(a[0] - b[0], a[2] - b[2]); v.pitch = -Math.atan2(a[1] - b[1], Math.hypot(a[0] - b[0], a[2] - b[2])); v.roll = 0;
        v.speed = sp; v.wheelRot = (v.wheelRot + sp * dt / 0.5) % (Math.PI * 2); v.sync(dt);
        if (i === 0 && Math.abs(sp) > 4) this.ram(v, sp, dt);
      });
    }
  }
  // всё, что стоит на рельсах, получает удар
  ram(v, sp, dt) {
    const s = Math.sin(v.ry), c = Math.cos(v.ry), k = Math.sign(sp);
    for (const o of nearbyVehicles(v.x + s * k * v.spec.len / 2, v.z + c * k * v.spec.len / 2, 10)) {
      if (o.spec.kind === 'train' || o.kind === 'remote' || Math.abs(o.y - v.y) > 3 || o.crashT > 0) continue;
      const dx = o.x - v.x, dz = o.z - v.z, f = (dx * s + dz * c) * k, l = dx * c - dz * s;
      if (f < 0 || f > v.spec.len / 2 + o.spec.len * 0.45 || Math.abs(l) > 1.7 + o.spec.wid / 2) continue;
      o.crashT = 0.5; o.impact(s * k + c * Math.sign(l || 1) * 0.4, c * k - s * Math.sign(l || 1) * 0.4, Math.min(26, Math.abs(sp) * 0.9), dt, null);
    }
  }
  throttle(v, th, dt) {
    const m = v.rail?.manual; if (!m) return;
    const max = 38;
    if (th > 0) m.sp += (m.sp < 0 ? 5 : 2.4) * th * dt * (1 - Math.max(0, m.sp) / max); else if (th < 0) m.sp += (m.sp > 0 ? 6 : 2) * th * dt; else m.sp = near(m.sp, 0, 0.05, dt);
    m.sp = clamp(m.sp, -8, max);
  }
}
