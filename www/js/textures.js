// Процедурные текстуры на canvas.
import * as THREE from '../lib/three.module.min.js';

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}

function tex(c, repeat = true) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

function speckle(g, w, h, n, colors) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = colors[i % colors.length];
    g.fillRect(Math.random() * w, Math.random() * h, 2, 2);
  }
}

// Фасад с окнами. Возвращает {map, emissive}. Одна ячейка = 1 этаж x 1 окно (4x3.5 м).
export function facade(wall, glass, frame, style = 0, residential = false) {
  const W = 512, H = 512, cell = 128;
  const [c, g] = canvas(W, H);
  const [e, ge] = canvas(W, H);
  const wallGrad = g.createLinearGradient(0, 0, W, H);
  wallGrad.addColorStop(0, wall); wallGrad.addColorStop(0.55, wall); wallGrad.addColorStop(1, '#555a60');
  g.fillStyle = wallGrad; g.fillRect(0, 0, W, H);
  speckle(g, W, H, 5200, ['rgba(0,0,0,0.035)', 'rgba(255,255,255,0.045)', 'rgba(255,255,255,0.02)']);
  if (residential) {
    // Горизонтальная обшивка и тень под каждой доской.
    for (let y = 0; y < H; y += 8) {
      g.fillStyle = '#ffffff22'; g.fillRect(0, y, W, 1);
      g.fillStyle = '#30241b33'; g.fillRect(0, y + 7, W, 1);
    }
  }
  ge.fillStyle = '#000'; ge.fillRect(0, 0, W, H);
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
    const px = x * cell, py = y * cell;
    const office = style === 1 || style === 4;
    const marginX = residential ? 34 : office ? 5 : 15;
    const marginY = residential ? 32 : office ? 5 : 13;
    const ww = cell - marginX * 2, wh = cell - marginY * 2 - (style === 3 ? 12 : 0);
    g.fillStyle = frame; g.fillRect(px + marginX - 4, py + marginY - 4, ww + 8, wh + 8);
    const glassGrad = g.createLinearGradient(px + marginX, py + marginY, px + marginX + ww, py + marginY + wh);
    glassGrad.addColorStop(0, style === 4 ? '#203b50' : glass); glassGrad.addColorStop(0.48, glass); glassGrad.addColorStop(1, '#101b28');
    g.fillStyle = glassGrad; g.fillRect(px + marginX, py + marginY, ww, wh);
    g.fillStyle = 'rgba(210,230,245,0.15)';
    g.beginPath(); g.moveTo(px + marginX + 5, py + marginY + 3); g.lineTo(px + marginX + ww * 0.35, py + marginY + 3); g.lineTo(px + marginX + ww * 0.12, py + marginY + wh - 3); g.lineTo(px + marginX + 5, py + marginY + wh - 3); g.fill();
    g.fillStyle = frame;
    if (office) {
      g.fillRect(px + cell * 0.48 - 2, py + marginY, 4, wh);
      g.fillRect(px + marginX, py + cell * 0.52 - 2, ww, 4);
    } else {
      g.fillRect(px + cell * 0.5 - 2, py + marginY, 4, wh);
      g.fillRect(px + marginX, py + cell * 0.58 - 2, ww, 4);
      g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(px + marginX - 5, py + marginY + wh + 4, ww + 10, 5);
      g.fillStyle = frame; g.fillRect(px + marginX - 5, py + marginY + wh, ww + 10, 4);
    }
    if (!office && ((x * 7 + y * 3 + style) % 4 === 0)) {
      g.fillStyle = 'rgba(220,210,190,0.2)';
      g.fillRect(px + marginX + 5, py + marginY + 6, ww * 0.22, wh - 12);
      g.fillRect(px + marginX + ww * 0.72, py + marginY + 6, ww * 0.22, wh - 12);
    }
    if (residential) {
      for (const dx of [marginX - 18, marginX + ww + 5]) {
        g.fillStyle = style === 2 ? '#853e32' : '#235355';
        g.fillRect(px + dx, py + marginY - 3, 13, wh + 6);
        g.fillStyle = '#ffffff33';
        for (let k = 0; k < wh; k += 5) g.fillRect(px + dx + 1, py + marginY + k, 11, 1);
      }
    } else if (style === 3) {
      const by = py + marginY + wh + 12;
      g.fillStyle = '#6f7479'; g.fillRect(px + 8, by, cell - 16, 5);
      g.strokeStyle = 'rgba(35,42,48,0.9)'; g.lineWidth = 3;
      g.beginPath(); g.moveTo(px + 12, by - 13); g.lineTo(px + cell - 12, by - 13); g.stroke();
      for (let k = 0; k < 7; k++) { const bx = px + 14 + k * 16; g.beginPath(); g.moveTo(bx, by - 13); g.lineTo(bx, by + 1); g.stroke(); }
    }
    const lit = ((x * 11 + y * 7 + style * 5) % 9) < 3;
    if (lit) {
      const glow = ge.createLinearGradient(px + marginX, py + marginY, px + marginX, py + marginY + wh);
      glow.addColorStop(0, '#5b4a31'); glow.addColorStop(0.5, '#ffd99a'); glow.addColorStop(1, '#8a6a3d');
      ge.fillStyle = glow; ge.fillRect(px + marginX + 3, py + marginY + 3, ww - 6, wh - 6);
      ge.fillStyle = 'rgba(255,230,170,0.25)'; ge.fillRect(px + marginX + 8, py + marginY + 8, ww - 16, 3);
    }
    g.fillStyle = 'rgba(0,0,0,0.10)'; g.fillRect(px + 3, py + cell - 4, cell - 6, 3);
    if ((x + y + style) % 3 === 0) { g.fillStyle = 'rgba(25,25,25,0.08)'; g.fillRect(px + marginX + ww * 0.18, py + marginY + wh + 8, 3, 18); }
  }
  g.fillStyle = 'rgba(0,0,0,0.12)';
  for (let y = 0; y <= H; y += cell) g.fillRect(0, y, W, 2);
  const map = tex(c), emissive = tex(e); map.anisotropy = emissive.anisotropy = 16;
  return { map, emissive };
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
