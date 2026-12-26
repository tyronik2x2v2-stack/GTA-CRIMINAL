// Трёхмерные коллизии GTA SA: треугольники по ячейкам, внутри ячейки — сетка 4×4 м.
const BIN = 4;
const STEP = 0.62; // на такую высоту человек и машина поднимаются сами

export class Collision {
  constructor(base, cell, keys, water, load = null) { this.load = load; this.base = base; this.cell = cell; this.keys = keys; this.cells = new Map(); this.wait = new Map(); this.n = Math.ceil(cell / BIN); this.water = water; this.extra = []; this.normal = { x: 0, y: 1, z: 0 }; }
  key(x, z) { return Math.floor(x / this.cell) + '_' + Math.floor(z / this.cell); }
  at(x, z) { return this.cells.get(this.key(x, z)); }
  has(x, z) { return this.cells.has(this.key(x, z)) || !this.keys.has(this.key(x, z)); }

  update(x, z) {
    const k = this.key(x, z), now = performance.now(); if (k === this.last && !(now > (this.again || 0))) return; this.last = k; this.again = now + 1500;
    const cx = Math.floor(x / this.cell), cz = Math.floor(z / this.cell);
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) this.load(cx + i + '_' + (cz + j));
    for (const q of this.cells.keys()) { const [a, b] = q.split('_').map(Number); if (Math.abs(a - cx) > 3 || Math.abs(b - cz) > 3) this.cells.delete(q); }
  }
  async ensure(x, z) { const cx = Math.floor(x / this.cell), cz = Math.floor(z / this.cell), w = []; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) w.push(this.load(cx + i + '_' + (cz + j))); await Promise.all(w); }
  load(k) {
    if (this.cells.has(k) || !this.keys.has(k)) return null; let p = this.wait.get(k); if (p) return p;
    p = (this.load ? this.load(`col/${k}.bin`) : fetch(`${this.base}col/${k}.bin`).then((r) => { if (!r.ok) throw new Error('col ' + k); return r.arrayBuffer(); })).then((b) => { const C = this.index(k, b); this.onCell?.(k, C); this.cells.set(k, C); }).catch((e) => console.warn('[GTA SA]', e.message)).finally(() => this.wait.delete(k));
    this.wait.set(k, p); return p;
  }
  index(k, b) {
    const [nv, nt] = new Uint32Array(b, 0, 2), v = new Float32Array(b, 8, nv * 3), t = new Uint32Array(b, 8 + nv * 12, nt * 3), m = new Uint8Array(b, 8 + nv * 12 + nt * 12, nt);
    const [cx, cz] = k.split('_').map(Number), x0 = cx * this.cell, z0 = cz * this.cell, n = this.n, N = new Float32Array(nt * 3), cnt = new Uint32Array(n * n + 1), R = new Int16Array(nt * 4), pad = 1.6;
    for (let i = 0; i < nt; i++) {
      const a = t[i * 3] * 3, c = t[i * 3 + 1] * 3, d = t[i * 3 + 2] * 3;
      const ux = v[c] - v[a], uy = v[c + 1] - v[a + 1], uz = v[c + 2] - v[a + 2], wx = v[d] - v[a], wy = v[d + 1] - v[a + 1], wz = v[d + 2] - v[a + 2];
      const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx, l = Math.hypot(nx, ny, nz) || 1; N[i * 3] = nx / l; N[i * 3 + 1] = ny / l; N[i * 3 + 2] = nz / l;
      const q = (w) => Math.max(0, Math.min(n - 1, Math.floor(w / BIN)));
      const a0 = q(Math.min(v[a], v[c], v[d]) - pad - x0), a1 = q(Math.max(v[a], v[c], v[d]) + pad - x0), b0 = q(Math.min(v[a + 2], v[c + 2], v[d + 2]) - pad - z0), b1 = q(Math.max(v[a + 2], v[c + 2], v[d + 2]) + pad - z0);
      R[i * 4] = a0; R[i * 4 + 1] = a1; R[i * 4 + 2] = b0; R[i * 4 + 3] = b1; for (let z = b0; z <= b1; z++) for (let x = a0; x <= a1; x++) cnt[z * n + x + 1]++;
    }
    for (let i = 0; i < n * n; i++) cnt[i + 1] += cnt[i];
    const L = new Uint32Array(cnt[n * n]), p = cnt.slice(); for (let i = 0; i < nt; i++) for (let z = R[i * 4 + 2]; z <= R[i * 4 + 3]; z++) for (let x = R[i * 4]; x <= R[i * 4 + 1]; x++) L[p[z * n + x]++] = i;
    return { v, t, m, N, cnt, L, x0, z0 };
  }
  // f(ячейка, номер треугольника) по всем треугольникам рядом с точкой
  *near(x, z) { const C = this.at(x, z); if (!C) return; const i = Math.min(this.n - 1, Math.floor((z - C.z0) / BIN)) * this.n + Math.min(this.n - 1, Math.floor((x - C.x0) / BIN)); for (let k = C.cnt[i]; k < C.cnt[i + 1]; k++) yield [C, C.L[k]]; }

  // Высота поверхности под точкой: самая высокая, но не выше y + step. null — земли нет
  floor(x, z, y = 1e9, step = STEP, up = false) {
    const C = this.at(x, z); if (!C) return null;
    const { v, t, N, cnt, L } = C, bi = Math.min(this.n - 1, Math.floor((z - C.z0) / BIN)) * this.n + Math.min(this.n - 1, Math.floor((x - C.x0) / BIN));
    let best = up ? 1e9 : -1e9, hit = -1; const lim = y + step;
    for (let k = cnt[bi]; k < cnt[bi + 1]; k++) {
      const i = L[k], ny = N[i * 3 + 1]; if (!up && Math.abs(ny) < 0.35 || Math.abs(ny) < 0.05) continue;
      const a = t[i * 3] * 3, b = t[i * 3 + 1] * 3, c = t[i * 3 + 2] * 3, ax = v[a], az = v[a + 2], bx = v[b], bz = v[b + 2], cx = v[c], cz = v[c + 2];
      const d1 = (x - bx) * (az - bz) - (ax - bx) * (z - bz), d2 = (x - cx) * (bz - cz) - (bx - cx) * (z - cz), d3 = (x - ax) * (cz - az) - (cx - ax) * (z - az);
      if ((d1 < -1e-4 || d2 < -1e-4 || d3 < -1e-4) && (d1 > 1e-4 || d2 > 1e-4 || d3 > 1e-4)) continue;
      const h = v[a + 1] - ((x - ax) * N[i * 3] + (z - az) * N[i * 3 + 2]) / ny;
      if (up ? h > lim && h < best : h <= lim && h > best) { best = h; hit = i; this.mat = C.m[i]; }
    }
    for (const e of this.extra) if (!up && e.top && x > e.minX && x < e.maxX && z > e.minZ && z < e.maxZ && e.y1 <= lim && e.y1 > best) { best = e.y1; hit = -1; }
    const n = this.normal; if (hit < 0) { n.x = n.z = 0; n.y = 1; } else { const q = N[hit * 3 + 1] < 0 ? -1 : 1; n.x = N[hit * 3] * q; n.y = N[hit * 3 + 1] * q; n.z = N[hit * 3 + 2] * q; }
    return Math.abs(best) > 1e8 ? null : best;
  }
  // Короткий луч для колеса: расстояние до ближайшей поверхности или -1. Нормаль — в normal, покрытие — в mat
  probe(ox, oy, oz, dx, dy, dz, len) {
    const mx = ox + dx * len * 0.5, mz = oz + dz * len * 0.5, C = this.at(mx, mz); if (!C) return -1;
    const { v, t, N, cnt, L } = C, bi = Math.min(this.n - 1, Math.floor((mz - C.z0) / BIN)) * this.n + Math.min(this.n - 1, Math.floor((mx - C.x0) / BIN));
    let best = len, hit = -1, box = false;
    for (let k = cnt[bi]; k < cnt[bi + 1]; k++) {
      const i = L[k], T = i * 3, nx = N[T], ny = N[T + 1], nz = N[T + 2], nd = nx * dx + ny * dy + nz * dz; if (nd < 0.05 && nd > -0.05) continue;
      const a = t[T] * 3, s = ((v[a] - ox) * nx + (v[a + 1] - oy) * ny + (v[a + 2] - oz) * nz) / nd; if (s < 0 || s >= best) continue;
      const b = t[T + 1] * 3, c = t[T + 2] * 3, ax = nx < 0 ? -nx : nx, ay = ny < 0 ? -ny : ny, az = nz < 0 ? -nz : nz;
      const p = ay >= ax && ay >= az ? 0 : ax >= az ? 1 : 0, q = ay >= ax && ay >= az ? 2 : ax >= az ? 2 : 1, x = p ? oy + dy * s : ox + dx * s, z = q === 2 ? oz + dz * s : oy + dy * s;
      const d1 = (x - v[b + p]) * (v[a + q] - v[b + q]) - (v[a + p] - v[b + p]) * (z - v[b + q]), d2 = (x - v[c + p]) * (v[b + q] - v[c + q]) - (v[b + p] - v[c + p]) * (z - v[c + q]), d3 = (x - v[a + p]) * (v[c + q] - v[a + q]) - (v[c + p] - v[a + p]) * (z - v[a + q]);
      if ((d1 < -1e-4 || d2 < -1e-4 || d3 < -1e-4) && (d1 > 1e-4 || d2 > 1e-4 || d3 > 1e-4)) continue;
      best = s; hit = i;
    }
    if (dy < -0.3) for (const e of this.extra) { if (!e.top) continue; const s = (e.y1 - oy) / dy, x = ox + dx * s, z = oz + dz * s; if (s >= 0 && s < best && x > e.minX && x < e.maxX && z > e.minZ && z < e.maxZ) { best = s; box = true; } }
    if (box) { this.normal.x = this.normal.z = 0; this.normal.y = 1; this.mat = 0; return best; }
    if (hit < 0) return -1;
    const k = hit * 3, q = N[k] * dx + N[k + 1] * dy + N[k + 2] * dz > 0 ? -1 : 1; this.normal.x = N[k] * q; this.normal.y = N[k + 1] * q; this.normal.z = N[k + 2] * q; this.mat = C.m[hit]; return best;
  }
  ceiling(x, z, y) { return this.floor(x, z, y, 0.9, true) ?? 1e9; }
  waterY(x, z) {
    if (Math.abs(x) > 3000 || Math.abs(z) > 3000) return 0;
    for (const q of this.water) {
      if (q.length === 4) { if (x >= q[0][0] && x <= q[1][0] && z <= Math.max(q[0][2], q[2][2]) && z >= Math.min(q[0][2], q[2][2])) return q[0][1]; } else {
        const s = (a, b) => (b[0] - a[0]) * (z - a[2]) - (b[2] - a[2]) * (x - a[0]), a = s(q[0], q[1]), b = s(q[1], q[2]), c = s(q[2], q[0]); if (a >= 0 && b >= 0 && c >= 0 || a <= 0 && b <= 0 && c <= 0) return q[0][1];
      }
    }
    return null;
  }

  // Выталкивание круга из стен на высотах y+lo … y+hi
  collide(x, z, r, y, lo = STEP, hi = 1.65) {
    let hit = false; const C = this.at(x, z), y0 = y + lo, y1 = y + hi;
    if (C) {
      const { v, t, N, cnt, L } = C, bi = Math.min(this.n - 1, Math.floor((z - C.z0) / BIN)) * this.n + Math.min(this.n - 1, Math.floor((x - C.x0) / BIN));
      for (let pass = 0; pass < 2; pass++) {
        let moved = false;
        for (let k = cnt[bi]; k < cnt[bi + 1]; k++) {
          const i = L[k]; if (Math.abs(N[i * 3 + 1]) > 0.72) continue;
          const T = i * 3, ys = [v[t[T] * 3 + 1], v[t[T + 1] * 3 + 1], v[t[T + 2] * 3 + 1]]; if (Math.max(...ys) < y0 || Math.min(...ys) > y1) continue;
          let P = [0, 1, 2].map((q) => { const o = t[T + q] * 3; return [v[o], v[o + 1], v[o + 2]]; }); P = clip(clip(P, y0, 1), y1, -1); if (P.length < 2) continue;
          let bd = 1e9, bx = 0, bz = 0; for (let q = 0; q < P.length; q++) { const A = P[q], B = P[(q + 1) % P.length], dx = B[0] - A[0], dz = B[2] - A[2], l = dx * dx + dz * dz, u = l > 1e-9 ? Math.max(0, Math.min(1, ((x - A[0]) * dx + (z - A[2]) * dz) / l)) : 0, px = A[0] + dx * u, pz = A[2] + dz * u, d = (x - px) ** 2 + (z - pz) ** 2; if (d < bd) { bd = d; bx = px; bz = pz; } }
          if (bd >= r * r) continue; const d = Math.sqrt(bd); hit = moved = true;
          if (d > 1e-4) { x = bx + (x - bx) / d * r; z = bz + (z - bz) / d * r; } else { const l = Math.hypot(N[T], N[T + 2]) || 1; x = bx + N[T] / l * r; z = bz + N[T + 2] / l * r; }
        }
        if (!moved) break;
      }
    }
    for (const e of this.extra) { // коробки, добавленные игрой (арена, работы)
      if (y0 > e.y1 || y1 < e.y0) continue; const px = Math.max(e.minX, Math.min(x, e.maxX)), pz = Math.max(e.minZ, Math.min(z, e.maxZ)), dx = x - px, dz = z - pz, d = Math.hypot(dx, dz); if (d >= r) continue; hit = true;
      if (d > 1e-4) { x = px + dx / d * r; z = pz + dz / d * r; } else { const l = x - e.minX, q = e.maxX - x, a = z - e.minZ, b = e.maxZ - z, m = Math.min(l, q, a, b); if (m === l) x = e.minX - r; else if (m === q) x = e.maxX + r; else if (m === a) z = e.minZ - r; else z = e.maxZ + r; }
    }
    return { x, z, hit };
  }

  // Ближайший предмет улицы (breakables.js), которого касается круг: { o, ux, uz } — направление от предмета
  touch(x, z, r, y, lo, hi) {
    const C = this.at(x, z); if (!C?.own) return null;
    const { v, t, N, cnt, L, own } = C, y0 = y + lo, y1 = y + hi, bi = Math.min(this.n - 1, Math.floor((z - C.z0) / BIN)) * this.n + Math.min(this.n - 1, Math.floor((x - C.x0) / BIN)); let best = r * r, o = null, bx = 0, bz = 0;
    for (let k = cnt[bi]; k < cnt[bi + 1]; k++) {
      const i = L[k]; if (own[i] === 0xffff || Math.abs(N[i * 3 + 1]) > 0.72) continue;
      let P = [0, 1, 2].map((q) => { const s = t[i * 3 + q] * 3; return [v[s], v[s + 1], v[s + 2]]; }); P = clip(clip(P, y0, 1), y1, -1); if (P.length < 2) continue;
      for (let q = 0; q < P.length; q++) { const A = P[q], B = P[(q + 1) % P.length], dx = B[0] - A[0], dz = B[2] - A[2], l = dx * dx + dz * dz, u = l > 1e-9 ? Math.max(0, Math.min(1, ((x - A[0]) * dx + (z - A[2]) * dz) / l)) : 0, px = A[0] + dx * u, pz = A[2] + dz * u, d = (x - px) ** 2 + (z - pz) ** 2; if (d < best) { best = d; bx = px; bz = pz; o = C.items[own[i]]; } }
    }
    if (!o) return null; const d = Math.sqrt(best); return d > 1e-4 ? { o, ux: (x - bx) / d, uz: (z - bz) / d, d } : { o, ux: 1, uz: 0, d };
  }

  // Луч: доля пути до первого препятствия (1 — свободно). Для камеры и видимости
  ray(ax, ay, az, bx, by, bz) {
    const dx = bx - ax, dy = by - ay, dz = bz - az, len = Math.hypot(dx, dz), n = Math.max(1, Math.ceil(len / 1.5)); let best = 1; this.hitCos = 1; this.hitItem = null; const seen = new Set();
    for (let s = 0; s <= n; s++) {
      const C = this.at(ax + dx * s / n, az + dz * s / n); if (!C) continue; const { v, t, N } = C;
      for (const [, i] of this.near(ax + dx * s / n, az + dz * s / n)) {
        const id = i * 4 + (C === this.at(ax, az) ? 0 : 1); if (seen.has(id)) continue; seen.add(id);
        const nd = N[i * 3] * dx + N[i * 3 + 1] * dy + N[i * 3 + 2] * dz; if (Math.abs(nd) < 1e-6) continue;
        const a = t[i * 3] * 3, b = t[i * 3 + 1] * 3, c = t[i * 3 + 2] * 3, u = ((v[a] - ax) * N[i * 3] + (v[a + 1] - ay) * N[i * 3 + 1] + (v[a + 2] - az) * N[i * 3 + 2]) / nd; if (u < 0.001 || u >= best) continue;
        const p = [ax + dx * u, ay + dy * u, az + dz * u], side = (e, f) => { const ex = v[f] - v[e], ey = v[f + 1] - v[e + 1], ez = v[f + 2] - v[e + 2], qx = p[0] - v[e], qy = p[1] - v[e + 1], qz = p[2] - v[e + 2]; return (ey * qz - ez * qy) * N[i * 3] + (ez * qx - ex * qz) * N[i * 3 + 1] + (ex * qy - ey * qx) * N[i * 3 + 2]; };
        if (side(a, b) >= -1e-4 && side(b, c) >= -1e-4 && side(c, a) >= -1e-4) { best = u; this.hitCos = Math.abs(nd) / len; this.hitItem = C.own && C.own[i] !== 0xffff ? C.items[C.own[i]] : null; }
      }
      if (best < s / n) break;
    }
    return best;
  }
}
function clip(P, h, s) { const o = []; for (let i = 0; i < P.length; i++) { const A = P[i], B = P[(i + 1) % P.length], a = (A[1] - h) * s, b = (B[1] - h) * s; if (a >= 0) o.push(A); if (a >= 0 !== b >= 0) { const u = a / (a - b); o.push([A[0] + (B[0] - A[0]) * u, h, A[2] + (B[2] - A[2]) * u]); } } return o; }
