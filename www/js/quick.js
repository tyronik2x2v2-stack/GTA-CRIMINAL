// Быстрое меню: круг с частыми действиями — документы, анимации, машина, телефон. Кнопка у прыжка, на ПК — B.
import { G } from './state.js';
import { input } from './input.js';
import { sfx } from './audio.js';
import { isNewYear } from './winter.js';

const P = { // контуры 24×24
  doc: 'M4 5h16v14H4zM8 10.5a1.8 1.8 0 1 0 .01 0M5.8 16c.4-1.7 3.9-1.7 4.4 0M13 9h5M13 12h5M13 15h3', anim: 'M12 3.5a1.8 1.8 0 1 0 .01 0M12 8v6M12 9 6.5 6M12 9l5.5-3M12 14l-3.5 6.5M12 14l3.5 6.5',
  bag: 'M5 8h14l1 12H4zM8.5 8a3.5 3.5 0 0 1 7 0', phone: 'M8 2.5h8v19H8zM11 18.5h2', map: 'M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14', task: 'M5 4h14v16H5zM8 9l1.5 1.5L12 8M14 9h2.5M8 15l1.5 1.5L12 14M14 15h2.5',
  car: 'M3 16v-3.5l2-1 2-4.5h9l3 4.5 2 1V16zM7 16a1.7 1.7 0 1 0 .01 0M17 16a1.7 1.7 0 1 0 .01 0', lic: 'M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6zM9 12l2 2 4-4',
  vx: 'M12 2.5 20.2 7.2v9.6L12 21.5l-8.2-4.7V7.2zM8 9l4 7.5L16 9',
  ny: 'M12 2v20M3.3 7l17.4 10M20.7 7 3.3 17M12 6l-2.5-2.5M12 6l2.5-2.5M12 18l-2.5 2.5M12 18l2.5 2.5',
  lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3', eng: 'M6 9h3l1.5-2H15v2h2l2 2v6h-3l-1.5 2H9l-3-3zM3 10v5M6 12.5H3M11 4.5h4', exit: 'M10 4H5v16h5M13 8l4 4-4 4M17 12H9', fix: 'M14.5 6.5a4 4 0 0 0-5 5L4 17l3 3 5.5-5.5a4 4 0 0 0 5-5L15 12l-3-3z',
};
const foot = (gp) => [
  ['Документы', 'doc', () => gp.passport()], ['Анимации', 'anim', () => gp.animMenu()], ['Инвентарь', 'bag', () => gp.inventory()], ['Мой транспорт', 'car', () => gp.carMenu()],
  ['Телефон', 'phone', () => G.phone?.open()], ['Донат', 'vx', () => G.don?.open()], ['Замок машины', 'lock', () => gp.toggleLock()], ['Задания дня', 'task', async () => (await import('./daily.js')).openDaily()],
  ...(isNewYear() ? [['Новый год', 'ny', () => G.holiday.open()]] : []),
];
const drive = (gp) => [
  ['Двигатель', 'eng', () => gp.toggleEngine()], ['Замок', 'lock', () => gp.toggleLock()], ['Починить', 'fix', () => gp.useItem('repair')], ['Выйти', 'exit', () => gp.exitVehicle()],
  ['Телефон', 'phone', () => G.phone?.open()], ['Документы', 'doc', () => gp.passport()], ['Инвентарь', 'bag', () => gp.inventory()], ['Мой транспорт', 'car', () => gp.carMenu()],
];
let el = null;
export function closeQuick() { if (!el) return; el.remove(); el = null; input.enabled = true; }
export function openQuick() {
  const gp = G.gp; if (el) { closeQuick(); return; } if (!gp || gp.dead || gp.arrested || G.duel?.active || !input.enabled) return;
  const list = (G.player.vehicle ? drive : foot)(gp), n = list.length; el = document.createElement('div'); el.id = 'quick'; const ring = document.createElement('div'); ring.className = 'q-ring'; let on = -1; const its = [];
  const mid = document.createElement('div'); mid.className = 'q-mid'; mid.textContent = 'Быстрое меню'; ring.append(mid);
  list.forEach(([name, ic], i) => {
    const b = document.createElement('button'), a = (i / n) * Math.PI * 2 - Math.PI / 2; b.className = 'q-it'; b.style.left = 50 + Math.cos(a) * 38 + '%'; b.style.top = 50 + Math.sin(a) * 38 + '%';
    b.innerHTML = `<svg viewBox="0 0 24 24"><path d="${P[ic]}"/></svg><span></span>`; b.lastChild.textContent = name; ring.append(b); its.push(b);
  });
  el.append(ring); const hi = (i) => { on = i; its.forEach((b, j) => b.classList.toggle('on', i === j)); mid.textContent = list[i]?.[0] || 'Быстрое меню'; };
  const at = (e) => { const r = ring.getBoundingClientRect(), dx = e.clientX - r.left - r.width / 2, dy = e.clientY - r.top - r.height / 2, d = Math.hypot(dx, dy) / r.width; if (d < 0.17 || d > 0.62) return -1; return Math.round(((Math.atan2(dy, dx) + Math.PI / 2) / (Math.PI * 2)) * n + n) % n; };
  const done = (i) => { closeQuick(); if (i >= 0) { sfx.click(); list[i][2](); } }, born = performance.now();
  el.addEventListener('pointermove', (e) => hi(at(e))); el.addEventListener('pointerdown', (e) => { e.preventDefault(); hi(at(e)); });
  el.addEventListener('pointerup', (e) => { if (performance.now() - born < 220) return; done(at(e)); });
  input.enabled = false; input.keys.clear(); input.release?.(); $game().append(el); sfx.open();
}
const $game = () => document.getElementById('game') || document.body;
export function initQuick(on) {
  on('quick', openQuick);
  addEventListener('keydown', (e) => { if (el && (e.code === 'KeyB' || e.code === 'Escape')) { e.stopImmediatePropagation(); closeQuick(); } }, true);
}
