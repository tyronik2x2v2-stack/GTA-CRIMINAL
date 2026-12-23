// Дороги и тротуары GTA SA (NODES*.DAT): ближайший узел, движение по полосам, маршрут GPS.
const BIN = 60;
export class Paths {
  constructor(b) {
    const [n, l] = new Uint32Array(b, 0, 2); let o = 8; this.n = n;
    this.p = new Float32Array(b, o, n * 4); o += n * 16; this.s = new Uint32Array(b, o, n + 1); o += (n + 1) * 4; this.to = new Uint32Array(b, o, l); o += l * 4;
    this.f = new Uint8Array(b, o, n); o += n + 3 & ~3; this.lane = new Uint8Array(b, o, l);
    this.bins = new Map(); for (let i = 0; i < n; i++) { if (this.f[i] & 2 || this.s[i] === this.s[i + 1]) continue; const k = Math.floor(this.p[i * 4] / BIN) + '_' + Math.floor(this.p[i * 4 + 2] / BIN); let a = this.bins.get(k); if (!a) this.bins.set(k, a = []); a.push(i); }
  }
  x(i) { return this.p[i * 4]; } y(i) { return this.p[i * 4 + 1]; } z(i) { return this.p[i * 4 + 2]; }
  car(i) { return (this.f[i] & 1) === 1; }
  links(i) { const r = []; for (let k = this.s[i]; k < this.s[i + 1]; k++) if (!(this.f[this.to[k]] & 2)) r.push(k); return r; }
  *around(x, z, R) { const a = Math.floor((x - R) / BIN), b = Math.floor((x + R) / BIN), c = Math.floor((z - R) / BIN), d = Math.floor((z + R) / BIN); for (let i = a; i <= b; i++) for (let j = c; j <= d; j++) { const l = this.bins.get(i + '_' + j); if (l) yield* l; } }
  // ближайший узел (car: true — проезжая часть, false — тротуар)
  nearest(x, z, y = null, car = true, R = 60) {
    for (; R < 4000; R *= 2.5) { let b = -1, bd = R * R; for (const i of this.around(x, z, R)) { if (this.car(i) !== car) continue; const d = (this.x(i) - x) ** 2 + (this.z(i) - z) ** 2 + (y == null ? 0 : (this.y(i) - y) ** 2 * 4); if (d < bd) { bd = d; b = i; } } if (b >= 0) return b; }
    return -1;
  }
  // случайный узел на расстоянии a…b
  random(x, z, a, b, car = true, y = null) { const l = []; for (const i of this.around(x, z, b)) { if (this.car(i) !== car || this.f[i] & 8) continue; const d = Math.hypot(this.x(i) - x, this.z(i) - z); if (d >= a && d <= b && (y == null || Math.abs(this.y(i) - y) < 40)) l.push(i); } return l.length ? l[Math.random() * l.length | 0] : -1; }
  // точка на своей полосе связи k из узла i: доля u, вправо от оси
  lanePoint(i, k, u, want = 0) {
    const j = this.to[k], dx = this.x(j) - this.x(i), dz = this.z(j) - this.z(i), l = Math.hypot(dx, dz) || 1, L = this.lane[k], n = Math.max(1, L & 7), op = L >> 3, w = 5, off = op ? (this.p[i * 4 + 3] / 2 + (0.5 + Math.min(want, n - 1)) * w) : (Math.min(want, n - 1) - (n - 1) / 2) * w;
    return { x: this.x(i) + dx * u - dz / l * off, z: this.z(i) + dz * u + dx / l * off, y: this.y(i) + (this.y(j) - this.y(i)) * u, ry: Math.atan2(dx, dz), len: l };
  }
  // ближайшая точка дороги: {x,z,y,dx,dz,half,d}
  road(x, z, y = null, R = 60) {
    let b = null, bd = 1e9; for (const i of this.around(x, z, R)) { if (!this.car(i)) continue; for (let k = this.s[i]; k < this.s[i + 1]; k++) { const j = this.to[k]; if (j < i && this.car(j)) continue; const ax = this.x(i), az = this.z(i), dx = this.x(j) - ax, dz = this.z(j) - az, l = dx * dx + dz * dz || 1, u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l)), px = ax + dx * u, pz = az + dz * u, py = this.y(i) + (this.y(j) - this.y(i)) * u, d = Math.hypot(px - x, pz - z) + (y == null ? 0 : Math.abs(py - y) * 2); if (d < bd) { const s = Math.sqrt(l), La = this.lane[k]; bd = d; b = { x: px, z: pz, y: py, dx: dx / s, dz: dz / s, half: this.p[i * 4 + 3] / 2 + Math.max(1, (La & 7) + (La >> 3)) / ((La >> 3) && (La & 7) ? 2 : 2) * 5, d: Math.hypot(px - x, pz - z), i, k }; } } }
    return b;
  }
  // A* по дорогам с учётом одностороннего движения (против — дорого, но можно)
  route(ax, az, bx, bz, ay = null, by = null) {
    const s = this.nearest(ax, az, ay), t = this.nearest(bx, bz, by), end = [[ax, az], [bx, bz]]; if (s < 0 || t < 0 || s === t) return end;
    const g = new Map([[s, 0]]), from = new Map(), done = new Set(), H = [], tx = this.x(t), tz = this.z(t);
    const push = (f, i) => { let k = H.length; H.push([f, i]); while (k) { const p = k - 1 >> 1; if (H[p][0] <= H[k][0]) break; [H[p], H[k]] = [H[k], H[p]]; k = p; } };
    const pop = () => { const r = H[0], e = H.pop(); if (H.length) { H[0] = e; let k = 0; for (;;) { let c = k * 2 + 1; if (c >= H.length) break; if (c + 1 < H.length && H[c + 1][0] < H[c][0]) c++; if (H[k][0] <= H[c][0]) break;[H[k], H[c]] = [H[c], H[k]]; k = c; } } return r[1]; };
    push(0, s); let it = 0;
    while (H.length && it++ < 40000) {
      const i = pop(); if (i === t) break; if (done.has(i)) continue; done.add(i); const gi = g.get(i);
      for (let k = this.s[i]; k < this.s[i + 1]; k++) { const j = this.to[k]; if (!this.car(j) || this.f[j] & 2 || done.has(j)) continue; const hw = this.f[j] & 4 ? 0.8 : 1, c = gi + Math.hypot(this.x(j) - this.x(i), this.z(j) - this.z(i)) * hw * (this.lane[k] & 7 ? 1 : 6); if (c < (g.get(j) ?? 1e18)) { g.set(j, c); from.set(j, i); push(c + Math.hypot(this.x(j) - tx, this.z(j) - tz) * 0.8, j); } }
    }
    if (!from.has(t)) return end; const r = []; for (let i = t; i !== undefined; i = from.get(i)) r.push([this.x(i), this.z(i)]); r.reverse(); return [end[0], ...r, end[1]];
  }
}
