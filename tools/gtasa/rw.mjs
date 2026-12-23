// Чтение форматов GTA San Andreas: IMG v2, DFF, TXD (D3D9), COL1-3, бинарные IPL. Без внешних зависимостей.
import fs from 'node:fs';

const latin = (b, o, n) => { let e = o; while (e < o + n && b[e]) e++; return b.toString('latin1', o, e); };

export class ImgSet {
  constructor(files) {
    this.map = new Map();
    for (const f of files) {
      const fd = fs.openSync(f, 'r'), h = Buffer.alloc(8);
      fs.readSync(fd, h, 0, 8, 0);
      if (h.toString('latin1', 0, 4) !== 'VER2') throw new Error('Не IMG v2: ' + f);
      const n = h.readUInt32LE(4), dir = Buffer.alloc(n * 32);
      fs.readSync(fd, dir, 0, dir.length, 8);
      for (let i = 0; i < n; i++) this.map.set(latin(dir, i * 32 + 8, 24).toLowerCase(), { fd, off: dir.readUInt32LE(i * 32) * 2048, size: dir.readUInt16LE(i * 32 + 4) * 2048 });
    }
  }
  has(n) { return this.map.has(n.toLowerCase()); }
  names(ext) { return [...this.map.keys()].filter((k) => k.endsWith(ext)); }
  get(n) {
    const e = this.map.get(n.toLowerCase());
    if (!e) return null;
    const b = Buffer.alloc(e.size);
    fs.readSync(e.fd, b, 0, e.size, e.off);
    return b;
  }
}

function* chunks(b, o, e) {
  while (o + 12 <= e) {
    const t = b.readUInt32LE(o), s = b.readUInt32LE(o + 4);
    if (o + 12 + s > e + 4) return;
    yield { t, o: o + 12, s, e: o + 12 + s };
    o += 12 + s;
  }
}
const child = (b, c, t) => { for (const x of chunks(b, c.o, c.e)) if (x.t === t) return x; return null; };

// → [{ pos:Float32Array, uv, day:Uint8Array|null, night, normal, tris:Uint32Array(4n: a,b,c,mat), mats:[{color,tex}], frame }]
// Дерево узлов модели: [{ name, parent, world: [3 оси, сдвиг], geo }] — для машин с дверями и колёсами
export const parseDffNodes = (b) => parseDff(b, true, true);
export function parseDff(b, withFrames = false, tree = false) {
  let clump = null;
  for (const c of chunks(b, 0, b.length)) if (c.t === 0x10) { clump = c; break; }
  if (!clump) return [];
  const frames = [], geos = [], atoms = [];
  for (const c of chunks(b, clump.o, clump.e)) {
    if (c.t === 0x0e) {
      const st = child(b, c, 1), n = b.readUInt32LE(st.o);
      for (let i = 0; i < n; i++) {
        const o = st.o + 4 + i * 56, m = [];
        for (let k = 0; k < 12; k++) m.push(b.readFloatLE(o + k * 4));
        frames.push({ m, parent: b.readInt32LE(o + 48), name: '' });
      }
      let i = 0;
      for (const x of chunks(b, c.o, c.e)) if (x.t === 3) { const nm = child(b, x, 0x253f2fe); if (nm && frames[i]) frames[i].name = b.toString('latin1', nm.o, nm.e).replace(/\0.*$/, '').toLowerCase(); i++; }
    } else if (c.t === 0x1a) {
      for (const g of chunks(b, c.o, c.e)) if (g.t === 0x0f) geos.push(parseGeo(b, g));
    } else if (c.t === 0x14) {
      const st = child(b, c, 1);
      atoms.push({ f: b.readUInt32LE(st.o), g: b.readUInt32LE(st.o + 4) });
    }
  }
  if (tree) {
    for (const f of frames) {
      const p = frames[f.parent]?.world;
      f.world = !p ? f.m : [0, 3, 6, 9].flatMap((r) => [0, 1, 2].map((k) => f.m[r] * p[k] + f.m[r + 1] * p[3 + k] + f.m[r + 2] * p[6 + k] + (r === 9 ? p[9 + k] : 0)));
    }
    for (const a of atoms) if (frames[a.f] && geos[a.g]) frames[a.f].geo = geos[a.g];
    return frames;
  }
  const out = [];
  for (const a of atoms) {
    const g = geos[a.g];
    if (!g || /_dam$/.test(frames[a.f]?.name || '')) continue;
    if (withFrames) {
      let p = g.pos;
      for (let f = a.f; f >= 0 && frames[f]; f = frames[f].parent) {
        const m = frames[f].m, q = new Float32Array(p.length);
        for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) q[i + k] = p[i] * m[k] + p[i + 1] * m[3 + k] + p[i + 2] * m[6 + k] + m[9 + k];
        p = q;
      }
      out.push({ ...g, pos: p });
    } else out.push(g);
  }
  return out;
}

function parseGeo(b, c) {
  const st = child(b, c, 1);
  let o = st.o;
  const fmt = b.readUInt32LE(o), nt = b.readUInt32LE(o + 4), nv = b.readUInt32LE(o + 8);
  o += 16;
  const ver = b.readUInt32LE(c.o - 4), v = (((ver >>> 14) & 0x3ff00) + 0x30000) | ((ver >>> 16) & 0x3f);
  if (v < 0x34000) o += 12;
  let day = null, uv = null, normal = null;
  let nuv = (fmt >>> 16) & 255; if (!nuv) nuv = fmt & 0x80 ? 2 : fmt & 4 ? 1 : 0;
  if (fmt & 8) { day = new Uint8Array(b.subarray(o, o + nv * 4)); o += nv * 4; }
  const f32 = (n) => { const a = new Float32Array(n); for (let i = 0; i < n; i++, o += 4) a[i] = b.readFloatLE(o); return a; };
  if (nuv) { uv = f32(nv * 2); o += (nuv - 1) * nv * 8; }
  const tris = new Uint32Array(nt * 4);
  for (let i = 0; i < nt; i++, o += 8) { tris[i * 4 + 1] = b.readUInt16LE(o); tris[i * 4] = b.readUInt16LE(o + 2); tris[i * 4 + 3] = b.readUInt16LE(o + 4); tris[i * 4 + 2] = b.readUInt16LE(o + 6); }
  o += 16;
  const hv = b.readUInt32LE(o), hn = b.readUInt32LE(o + 4); o += 8;
  const pos = hv ? f32(nv * 3) : new Float32Array(nv * 3);
  if (hn) normal = f32(nv * 3);
  const mats = [], ml = child(b, c, 8);
  if (ml) for (const m of chunks(b, ml.o, ml.e)) if (m.t === 7) {
    const s = child(b, m, 1), t = child(b, m, 6);
    let tex = null;
    if (t) { const nm = child(b, t, 2); if (nm) tex = b.toString('latin1', nm.o, nm.e).replace(/\0.*$/s, '').toLowerCase(); }
    mats.push({ color: [b[s.o + 4], b[s.o + 5], b[s.o + 6], b[s.o + 7]], tex: tex || null });
  }
  let night = null; const ext = child(b, c, 3);
  if (ext) { const n = child(b, ext, 0x253f2f9); if (n && n.s >= 4 + nv * 4 && b.readUInt32LE(n.o)) night = new Uint8Array(b.subarray(n.o + 4, n.o + 4 + nv * 4)); }
  return { pos, uv, day, night, normal, tris, mats };
}

// → [{ name, w, h, fmt, raw(level 0), rgba() }]
export function parseTxd(b) {
  const out = [], root = chunks(b, 0, b.length).next().value;
  if (!root || root.t !== 0x16) return out;
  for (const c of chunks(b, root.o, root.e)) {
    if (c.t !== 0x15) continue;
    const s = child(b, c, 1); let o = s.o;
    if (b.readUInt32LE(o) !== 9 && b.readUInt32LE(o) !== 8) continue;
    const name = latin(b, o + 8, 32).toLowerCase(), rf = b.readUInt32LE(o + 72), df = b.toString('latin1', o + 76, o + 80);
    const w = b.readUInt16LE(o + 80), h = b.readUInt16LE(o + 82), depth = b[o + 84];
    o += 88;
    let pal = null;
    if (rf & 0x2000) { pal = b.subarray(o, o + 1024); o += 1024; } else if (rf & 0x4000) { pal = b.subarray(o, o + 64); o += 64; }
    const size = b.readUInt32LE(o), raw = b.subarray(o + 4, o + 4 + size);
    const fmt = pal ? 'PAL' : /^DXT[135]$/.test(df) ? df : depth === 32 ? '8888' : depth === 16 ? '16' : '?';
    out.push({ name, w, h, fmt, rf, pal, raw });
  }
  return out;
}

export function decodeTex(t) {
  const { w, h, raw } = t, out = new Uint8Array(w * h * 4);
  if (t.fmt.startsWith('DXT')) {
    const one = t.fmt === 'DXT1', bs = one ? 8 : 16, c = new Uint8Array(16), al = new Uint8Array(16), at = new Uint8Array(8);
    let o = 0;
    for (let y = 0; y < h; y += 4) for (let x = 0; x < w; x += 4, o += bs) {
      if (o + bs > raw.length) return out;
      const q = one ? o : o + 8, c0 = raw[q] | raw[q + 1] << 8, c1 = raw[q + 2] | raw[q + 3] << 8;
      const ex = (v, i) => { const r = v >> 11, g = v >> 5 & 63, bl = v & 31; c[i] = r << 3 | r >> 2; c[i + 1] = g << 2 | g >> 4; c[i + 2] = bl << 3 | bl >> 2; c[i + 3] = 255; };
      ex(c0, 0); ex(c1, 4);
      for (let k = 0; k < 3; k++) if (c0 > c1 || !one) { c[8 + k] = (2 * c[k] + c[4 + k]) / 3; c[12 + k] = (c[k] + 2 * c[4 + k]) / 3; } else { c[8 + k] = (c[k] + c[4 + k]) / 2; c[12 + k] = 0; }
      c[11] = 255; c[15] = c0 > c1 || !one ? 255 : 0;
      if (t.fmt === 'DXT3') for (let i = 0; i < 16; i++) al[i] = (raw[o + (i >> 1)] >> (i & 1 ? 4 : 0) & 15) * 17;
      else if (t.fmt === 'DXT5') {
        const a0 = raw[o], a1 = raw[o + 1]; at[0] = a0; at[1] = a1;
        for (let i = 1; i < 7; i++) at[i + 1] = a0 > a1 ? ((7 - i) * a0 + i * a1) / 7 : i < 5 ? ((5 - i) * a0 + i * a1) / 5 : i === 5 ? 0 : 255;
        for (let i = 0; i < 16; i++) { const bit = i * 3, by = o + 2 + (bit >> 3), v = raw[by] | (by + 1 < o + 8 ? raw[by + 1] << 8 : 0); al[i] = at[v >> (bit & 7) & 7]; }
      }
      const bits = raw[q + 4] | raw[q + 5] << 8 | raw[q + 6] << 16 | raw[q + 7] << 24;
      for (let i = 0; i < 16; i++) {
        const px = x + (i & 3), py = y + (i >> 2); if (px >= w || py >= h) continue;
        const k = (bits >>> i * 2 & 3) * 4, p = (py * w + px) * 4;
        out[p] = c[k]; out[p + 1] = c[k + 1]; out[p + 2] = c[k + 2]; out[p + 3] = one ? c[k + 3] : al[i];
      }
    }
    // DXT1 без альфы в rasterFormat: «прозрачные» тексели на самом деле чёрные
    if (one && (t.rf & 0xf00) !== 0x100 && (t.rf & 0xf00) !== 0x300) for (let i = 3; i < out.length; i += 4) out[i] = 255;
  } else if (t.fmt === 'PAL') for (let i = 0; i < w * h; i++) for (let k = 0; k < 4; k++) out[i * 4 + k] = t.pal[raw[i] * 4 + k];
  else if (t.fmt === '8888') { const a = (t.rf & 0xf00) === 0x500; for (let i = 0; i < w * h * 4; i += 4) { out[i] = raw[i + 2]; out[i + 1] = raw[i + 1]; out[i + 2] = raw[i]; out[i + 3] = a ? raw[i + 3] : 255; } }
  else out.fill(255);
  return out;
}

// → Map(name → { tris: [x,y,z ×3 , mat]… }) сферы и коробки превращаются в треугольники
export function parseCols(b, into = new Map()) {
  let o = 0;
  while (o + 32 <= b.length) {
    const sig = b.toString('latin1', o, o + 4);
    if (!/^COL[L234]$/.test(sig)) break;
    const size = b.readUInt32LE(o + 4), name = latin(b, o + 8, 22).toLowerCase(), v = [], idx = [], mat = [];
    const box = (x0, y0, z0, x1, y1, z1, m) => {
      const s = v.length / 3;
      for (let i = 0; i < 8; i++) v.push(i & 1 ? x1 : x0, i & 2 ? y1 : y0, i & 4 ? z1 : z0);
      for (const t of [0, 2, 1, 1, 2, 3, 4, 5, 6, 5, 7, 6, 0, 1, 4, 1, 5, 4, 2, 6, 3, 3, 6, 7, 0, 4, 2, 2, 4, 6, 1, 3, 5, 3, 7, 5]) idx.push(s + t);
      for (let i = 0; i < 12; i++) mat.push(m);
    };
    const F = (p) => b.readFloatLE(p);
    if (sig === 'COLL') {
      let p = o + 72; let n = b.readUInt32LE(p); p += 4;
      for (; n--; p += 20) { const r = F(p), x = F(p + 4), y = F(p + 8), z = F(p + 12); box(x - r * .8, y - r * .8, z - r, x + r * .8, y + r * .8, z + r, b[p + 16]); }
      p += 4; n = b.readUInt32LE(p); p += 4;
      for (; n--; p += 28) box(F(p), F(p + 4), F(p + 8), F(p + 12), F(p + 16), F(p + 20), b[p + 24]);
      n = b.readUInt32LE(p); p += 4; const s = v.length / 3; for (; n--; p += 12) v.push(F(p), F(p + 4), F(p + 8));
      n = b.readUInt32LE(p); p += 4; for (; n--; p += 16) { idx.push(s + b.readUInt32LE(p), s + b.readUInt32LE(p + 4), s + b.readUInt32LE(p + 8)); mat.push(b[p + 12]); }
    } else {
      const h = o + 72, ns = b.readUInt16LE(h), nb = b.readUInt16LE(h + 2), nf = b.readUInt16LE(h + 4);
      const os = b.readUInt32LE(h + 12), ob = b.readUInt32LE(h + 16), ov = b.readUInt32LE(h + 24), of = b.readUInt32LE(h + 28), base = o + 4;
      for (let i = 0; i < ns; i++) { const p = base + os + i * 20, x = F(p), y = F(p + 4), z = F(p + 8), r = F(p + 12); box(x - r * .8, y - r * .8, z - r, x + r * .8, y + r * .8, z + r, b[p + 16]); }
      for (let i = 0; i < nb; i++) { const p = base + ob + i * 28; box(F(p), F(p + 4), F(p + 8), F(p + 12), F(p + 16), F(p + 20), b[p + 24]); }
      const s = v.length / 3; let mx = -1;
      for (let i = 0; i < nf; i++) { const p = base + of + i * 8, q = [b.readUInt16LE(p), b.readUInt16LE(p + 2), b.readUInt16LE(p + 4)]; mx = Math.max(mx, ...q); idx.push(s + q[0], s + q[1], s + q[2]); mat.push(b[p + 6]); }
      for (let i = 0; i <= mx; i++) { const p = base + ov + i * 6; v.push(b.readInt16LE(p) / 128, b.readInt16LE(p + 2) / 128, b.readInt16LE(p + 4) / 128); }
    }
    into.set(name, { v: Float32Array.from(v), idx: Uint32Array.from(idx), mat: Uint8Array.from(mat) });
    o += 8 + size;
  }
  return into;
}

export function parseBinIpl(b) {
  const out = []; if (b.toString('latin1', 0, 4) !== 'bnry') return out;
  const n = b.readUInt32LE(4), o0 = b.readUInt32LE(28);
  for (let i = 0; i < n; i++) { const o = o0 + i * 40, f = []; for (let k = 0; k < 7; k++) f.push(b.readFloatLE(o + k * 4)); out.push({ id: b.readInt32LE(o + 28), interior: b.readInt32LE(o + 32) & 255, p: f.slice(0, 3), q: f.slice(3), lod: b.readInt32LE(o + 36) }); }
  return out;
}

// генераторы припаркованных машин из двоичного IPL: [x, y, z, угол, id модели]
export function parseBinCars(b) {
  const out = []; if (b.toString('latin1', 0, 4) !== 'bnry') return out;
  const n = b.readUInt32LE(20), o0 = b.readUInt32LE(60);
  for (let i = 0; i < n; i++) { const o = o0 + i * 48; if (o + 48 > b.length) break; out.push([0, 1, 2, 3].map((k) => b.readFloatLE(o + k * 4)).concat(b.readInt32LE(o + 16))); }
  return out;
}
