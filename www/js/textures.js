// Процедурные текстуры на canvas.
import * as THREE from '../lib/three.module.min.js';

function canvas(w, h, read = false) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: read })];
}

function tex(c, repeat = true) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

function speckle(g, w, h, n, colors) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = colors[i % colors.length];
    g.fillRect(Math.random() * w, Math.random() * h, 2, 2);
  }
}

// Фасад с окнами. Возвращает {map, emissive}. Одна ячейка = 1 этаж x 1 окно (4x3.5 м).
export function facade(wall, glass, frame, style = 0) {
  const W = 128, H = 128;
  const [c, g] = canvas(W, H);
  const [e, ge] = canvas(W, H);
  g.fillStyle = wall; g.fillRect(0, 0, W, H);
  speckle(g, W, H, 300, ['rgba(0,0,0,0.06)', 'rgba(255,255,255,0.05)']);
  ge.fillStyle = '#000'; ge.fillRect(0, 0, W, H);
  // 4x4 окон на текстуре
  const cw = W / 4, ch = H / 4;
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 4; x++) {
      const px = x * cw, py = y * ch;
      if (style === 1) {
        // сплошное стекло (офис)
        g.fillStyle = frame; g.fillRect(px, py, cw, ch);
        g.fillStyle = glass; g.fillRect(px + 2, py + 3, cw - 4, ch - 6);
      } else {
        g.fillStyle = frame; g.fillRect(px + 6, py + 6, cw - 12, ch - 10);
        g.fillStyle = glass; g.fillRect(px + 8, py + 8, cw - 16, ch - 14);
      }
      if (Math.random() < 0.45) {
        ge.fillStyle = Math.random() < 0.7 ? '#ffd890' : '#bfe4ff';
        if (style === 1) ge.fillRect(px + 2, py + 3, cw - 4, ch - 6);
        else ge.fillRect(px + 8, py + 8, cw - 16, ch - 14);
      }
    }
  }
  return { map: tex(c), emissive: tex(e) };
}

export function asphalt(withLine) {
  const [c, g] = canvas(128, 128);
  g.fillStyle = '#3a3c40'; g.fillRect(0, 0, 128, 128);
  speckle(g, 128, 128, 1500, ['#45474c', '#323438', '#4d4f55']);
  if (withLine) {
    g.fillStyle = '#e8e4d0';
    g.fillRect(62, 0, 4, 64); // пунктир по центру (вдоль V)
    g.fillStyle = '#d8d8d8';
    g.fillRect(2, 0, 3, 128);
    g.fillRect(123, 0, 3, 128);
  }
  return tex(c);
}

export function sidewalk() {
  const [c, g] = canvas(64, 64);
  g.fillStyle = '#a7a39a'; g.fillRect(0, 0, 64, 64);
  g.strokeStyle = '#8e8a82'; g.lineWidth = 2;
  for (let i = 0; i <= 64; i += 32) {
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 64); g.stroke();
    g.beginPath(); g.moveTo(0, i); g.lineTo(64, i); g.stroke();
  }
  speckle(g, 64, 64, 200, ['#b3afa6', '#9a968e']);
  return tex(c);
}

export function grass() {
  const [c, g] = canvas(128, 128);
  g.fillStyle = '#4f7a35'; g.fillRect(0, 0, 128, 128);
  speckle(g, 128, 128, 2500, ['#5b8a3c', '#456b2e', '#64923f', '#3f632a']);
  return tex(c);
}

export function dirt() {
  const [c, g] = canvas(128, 128);
  g.fillStyle = '#8a7356'; g.fillRect(0, 0, 128, 128);
  speckle(g, 128, 128, 2500, ['#7a6448', '#9a8364', '#6e5a40']);
  return tex(c);
}

export function crosswalk() {
  const [c, g] = canvas(128, 128);
  g.fillStyle = '#3a3c40'; g.fillRect(0, 0, 128, 128);
  speckle(g, 128, 128, 1500, ['#45474c', '#323438']);
  g.fillStyle = '#e6e6e6';
  for (let x = 6; x < 128; x += 20) g.fillRect(x, 0, 10, 128);
  return tex(c);
}

export function roof() {
  const [c, g] = canvas(64, 64);
  g.fillStyle = '#55565a'; g.fillRect(0, 0, 64, 64);
  speckle(g, 64, 64, 500, ['#5f6064', '#4a4b4f']);
  return tex(c);
}

export function brick() {
  const [c, g] = canvas(128, 128);
  g.fillStyle = '#9b5a43'; g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#c7b9a5';
  for (let y = 0; y < 128; y += 8) {
    g.fillRect(0, y, 128, 1);
    for (let x = (y / 8) % 2 ? 0 : 8; x < 128; x += 16) g.fillRect(x, y, 1, 8);
  }
  return tex(c);
}

// Текстура таблички/вывески
export function signTexture(text, bg = '#0d4fa8', fg = '#fff', w = 512, h = 128) {
  const [c, g] = canvas(w, h);
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.strokeStyle = 'rgba(255,255,255,0.6)'; g.lineWidth = 6;
  g.strokeRect(6, 6, w - 12, h - 12);
  g.fillStyle = fg;
  g.font = `bold ${Math.floor(h * 0.5)}px Arial, sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2 + 2, w - 30);
  return tex(c, false);
}

// Табличка ника над головой
export function nameTexture(text, color = '#ffffff', sub = '') {
  const [c, g] = canvas(256, 64);
  g.font = 'bold 24px Arial, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = 4; g.strokeStyle = 'rgba(0,0,0,0.85)';
  g.strokeText(text, 128, sub ? 22 : 32);
  g.fillStyle = color; g.fillText(text, 128, sub ? 22 : 32);
  if (sub) {
    g.font = 'bold 18px Arial, sans-serif';
    g.strokeText(sub, 128, 48);
    g.fillStyle = '#ffd34d'; g.fillText(sub, 128, 48);
  }
  return tex(c, false);
}

// Warm, sun-bleached colours with cooler shadows. Only process colour maps,
// never tangent normals, packed PBR channels or night-window masks.
const graded = new WeakMap();
const palette = {
  pavement: [1.05, 1.02, 0.99, 0.78],
  stucco: [1.08, 1.01, 0.91, 1.13],
  scrub: [1.27, 1.04, 0.77, 0.85],
  earth: [1.13, 1.01, 0.84, 1.08],
  inside: [1.055, 1.01, 0.95, 1.05],
  fabric: [1.025, 1.01, 0.985, 1.11],
};
// на телефонах и компьютерах с небольшой памятью картинки моделей не крупнее 512
export const compactDevice = () => typeof navigator !== 'undefined' && (Number(navigator.deviceMemory) || 4) <= 4;
export function gradeTexture(texture, name) {
  if (!texture?.image || texture.isDataTexture || texture.isCompressedTexture ||
      /_(n|e)$/.test(name) || texture.colorSpace !== THREE.SRGBColorSpace) return texture;
  if (graded.has(texture)) return graded.get(texture);
  const src = texture.image;
  if (!src.width || !src.height) return texture;
  const kind = /asphalt|crosswalk|sidewalk|concrete/.test(name) ? 'pavement'
    : name === 'grass' ? 'scrub' : /dirt|roof/.test(name) ? 'earth'
    : /facade|house|store/.test(name) ? 'stucco' : name === 'inside' ? 'inside' : 'fabric';
  const [red, green, blue, sat] = palette[kind];
  const soft = kind === 'fabric' || kind === 'inside';
  const compact = compactDevice();
  const scale = Math.min(1, (soft && !compact ? 1024 : 512) / Math.max(src.width, src.height));
  const w = Math.max(1, Math.round(src.width * scale)), h = Math.max(1, Math.round(src.height * scale));
  try {
    const [c, ctx] = canvas(w, h, true); // чтение пикселей без обращения к GPU
    ctx.drawImage(src, 0, 0, w, h);
    const pixels = ctx.getImageData(0, 0, w, h), data = pixels.data;
    const step = soft ? 3 : 7;
    let seed = 73;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i], g = data[i + 1], b = data[i + 2];
      const l = (r * 3 + g * 6 + b) / 10;
      const shade = Math.max(0, 1 - l / 140);
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const grain = (seed / 4294967296 - 0.5) * step;
      const base = (l - 112) * 1.06 + 112 + grain + (kind === 'pavement' ? 8 : 0);
      data[i] = Math.round(((base + (r - l) * sat) * red + 5 * shade) / step) * step;
      data[i + 1] = Math.round(((base + (g - l) * sat) * green + 9 * shade) / step) * step;
      data[i + 2] = Math.round(((base + (b - l) * sat) * blue + 17 * shade) / step) * step;
    }
    ctx.putImageData(pixels, 0, 0);
    // Broken bitumen seams and chipped paving joints, stable across reloads.
    if (kind === 'pavement') {
      const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
      ctx.lineWidth = Math.max(0.7, w / 540);
      ctx.lineJoin = 'round';
      for (let n = 0; n < 7; n++) {
        const x = w * (0.12 + random() * 0.76), y = h * (0.14 + random() * 0.72);
        ctx.beginPath();
        ctx.moveTo(x, y);
        for (let k = 1; k <= 8; k++) {
          ctx.lineTo(x + k * w * 0.009, y + h * ((random() - 0.5) * 0.022 + k * 0.008));
        }
        ctx.strokeStyle = 'rgba(40,30,26,0.35)';
        ctx.stroke();
      }
    }
    // Preserve GLTF UV transforms, orientation, wrapping and alpha.
    const result = texture.clone();
    result.source = new THREE.Source(c);
    result.needsUpdate = true;
    graded.set(texture, result);
    graded.set(result, result);
    return result;
  } catch {
    // WebViews may prohibit pixel access to a cross-origin image.
    return texture;
  }
}

// Seamless wind streaks in the sand and erosion strata on the canyon walls.
export function terrainTexture(rock) {
  const size = 256;
  const [c, g] = canvas(size, size);
  const pixels = g.createImageData(size, size);
  let seed = rock ? 101 : 302;
  for (let x = 0; x < size; x++) {
    const a = x * Math.PI * 2 / size;
    const warp = Math.sin(a * 2) * 3 + Math.sin(a * 5) * 1.4;
    for (let y = 0; y < size; y++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const noise = seed / 4294967296 - 0.5;
      const line = y + warp;
      const shade = rock ? 224 + 13 * Math.sin(line * Math.PI / 16) + noise * 24 - ((line + 256) % 32 < 3 ? 32 : 0)
        : 235 + 6 * Math.sin(line * Math.PI / 8) + noise * 24;
      const i = (y * size + x) * 4;
      pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = shade;
      pixels.data[i + 3] = 255;
    }
  }
  g.putImageData(pixels, 0, 0);
  return tex(c);
}
