// Оружие в открытом мире: пистолет, дробовик, автомат, ПП, электрошокер, дубинка и бита.
// Склады оружия организаций, оружейный магазин (нужна лицензия), стрельба по NPC и игрокам
// (онлайн попадания проверяет сервер), ответный огонь полиции при высоком розыске.
import * as THREE from '../lib/three.module.min.js';
import { G, clamp, rand, randi, fmtMoney } from './state.js';
import { makeMarker } from './entities.js';
import { dialog, msgBox, confirmBox, notify, $ } from './ui.js';
import { chat } from './chat.js';
import { sfx } from './audio.js';
import { FX } from './fx.js';
import { weaponModel as makeWeaponModel } from './models.js';
import { input, on } from './input.js';
import { FACTIONS, isLaw, isGang, enemies } from './factions.js';

// type: gun | melee. cd — пауза между выстрелами (сек), mag — обойма, pack — патронов в пачке
export const WEAPONS = {
  pistol: { name: 'Пистолет', icon: '🔫', type: 'gun', dmg: [20, 26], range: 45, cd: 0.34, mag: 12, reload: 1.6, acc: 0.95, pack: 24, packPrice: 120, prop: 'pistol', muzzle: 0.75 },
  shotgun: { name: 'Дробовик', icon: '💥', type: 'gun', dmg: [38, 55], range: 18, cd: 0.9, mag: 6, reload: 2.6, acc: 1.0, wide: 0.12, pack: 12, packPrice: 180, prop: 'shotgun', muzzle: 1.05 },
  rifle: { name: 'Автомат', icon: '🎯', type: 'gun', dmg: [18, 24], range: 75, cd: 0.11, mag: 30, reload: 2.2, acc: 0.9, auto: true, pack: 60, packPrice: 360, prop: 'rifle', muzzle: 1.1 },
  smg: { name: 'Пистолет-пулемёт', icon: '🔥', type: 'gun', dmg: [12, 17], range: 35, cd: 0.085, mag: 25, reload: 1.8, acc: 0.85, auto: true, pack: 50, packPrice: 250, prop: 'smg', muzzle: 0.9 },
  // добавлены по weapon.dat из GTA San Andreas; prop — как держать, skin — модель
  silenced: { name: 'Пистолет с глушителем', icon: '🔫', type: 'gun', dmg: [22, 28], range: 45, cd: 0.4, mag: 17, reload: 1.6, acc: 0.96, pack: 34, packPrice: 220, prop: 'pistol', muzzle: 0.8, quiet: true },
  deagle: { name: 'Desert Eagle', icon: '🔫', type: 'gun', dmg: [42, 55], range: 50, cd: 0.7, mag: 7, reload: 1.7, acc: 0.92, pack: 21, packPrice: 300, prop: 'pistol', muzzle: 0.8 },
  sawnoff: { name: 'Обрез', icon: '💥', type: 'gun', dmg: [40, 60], range: 12, cd: 0.45, mag: 2, reload: 1.9, acc: 0.98, wide: 0.18, pack: 12, packPrice: 200, prop: 'shotgun', muzzle: 0.9 },
  spas: { name: 'SPAS-12', icon: '💥', type: 'gun', dmg: [34, 48], range: 22, cd: 0.5, mag: 7, reload: 2.4, acc: 1, wide: 0.12, pack: 14, packPrice: 320, prop: 'shotgun', muzzle: 1.05 },
  uzi: { name: 'Micro Uzi', icon: '🔥', type: 'gun', dmg: [10, 15], range: 32, cd: 0.075, mag: 50, reload: 1.8, acc: 0.78, auto: true, pack: 100, packPrice: 400, prop: 'smg', muzzle: 0.8 },
  tec9: { name: 'TEC-9', icon: '🔥', type: 'gun', dmg: [11, 15], range: 32, cd: 0.08, mag: 50, reload: 1.8, acc: 0.8, auto: true, pack: 100, packPrice: 400, prop: 'smg', muzzle: 0.9 },
  m4: { name: 'M4', icon: '🎯', type: 'gun', dmg: [20, 26], range: 90, cd: 0.1, mag: 50, reload: 2.2, acc: 0.94, auto: true, pack: 100, packPrice: 700, prop: 'rifle', muzzle: 1.1 },
  sniper: { name: 'Снайперская винтовка', icon: '🔭', type: 'gun', dmg: [95, 125], range: 220, cd: 1.6, mag: 5, reload: 2.6, acc: 1, pack: 10, packPrice: 900, prop: 'rifle', muzzle: 1.15, zoom: 47 },
  rpg: { name: 'Гранатомёт', icon: '🚀', type: 'gun', dmg: [120, 160], range: 120, cd: 1.6, mag: 1, reload: 2.6, acc: 1, pack: 2, packPrice: 6000, prop: 'rifle', muzzle: 1.1, boom: 9, fly: 34 },
  grenade: { name: 'Граната', icon: '💣', type: 'gun', dmg: [100, 140], range: 32, cd: 1.3, mag: 1, reload: 0.7, acc: 1, pack: 3, packPrice: 1500, prop: 'pistol', muzzle: 0.7, boom: 8, throws: true },
  molotov: { name: 'Коктейль Молотова', icon: '🍾', type: 'gun', dmg: [40, 60], range: 28, cd: 1.3, mag: 1, reload: 0.7, acc: 1, pack: 3, packPrice: 600, prop: 'pistol', muzzle: 0.7, boom: 5, throws: true, burn: true },
  knife: { name: 'Нож', icon: '🔪', type: 'melee', dmg: [26, 38], range: 1.9, cd: 0.55, prop: 'bat' },
  katana: { name: 'Катана', icon: '🗡️', type: 'melee', dmg: [40, 56], range: 2.4, cd: 0.8, prop: 'bat' },
  taser: { name: 'Электрошокер', icon: '⚡', type: 'gun', stun: true, dmg: [0, 0], range: 9, cd: 1.6, mag: 1, reload: 1.4, acc: 0.95, prop: 'taser', muzzle: 0.75, law: true },
  baton: { name: 'Дубинка', icon: '🏏', type: 'melee', dmg: [16, 24], range: 2.1, cd: 0.6, prop: 'baton', law: true },
  bat: { name: 'Бита', icon: '⚾', type: 'melee', dmg: [22, 32], range: 2.2, cd: 0.75, prop: 'bat' },
};
const ORDER = ['pistol', 'silenced', 'deagle', 'shotgun', 'sawnoff', 'spas', 'smg', 'uzi', 'tec9', 'rifle', 'm4', 'sniper', 'rpg', 'grenade', 'molotov', 'taser', 'baton', 'bat', 'knife', 'katana'];
const LICENSE_PRICE = 3000;
const LICENSE_LEVEL = 3;

// Склады оружия организаций: [оружие, мин. ранг, цена (0 — выдаётся бесплатно)]
const ARMORY = {
  police: [['pistol', 1, 0], ['taser', 1, 0], ['baton', 1, 0], ['deagle', 3, 0], ['shotgun', 3, 0], ['spas', 4, 0], ['rifle', 4, 0], ['m4', 5, 0], ['sniper', 6, 0]],
  fbi: [['pistol', 1, 0], ['taser', 1, 0], ['shotgun', 1, 0], ['silenced', 1, 0], ['m4', 3, 0], ['sniper', 4, 0], ['rifle', 2, 0]],
  army: [['pistol', 1, 0], ['rifle', 2, 0], ['m4', 3, 0], ['sniper', 4, 0], ['grenade', 4, 0], ['rpg', 6, 0], ['shotgun', 3, 0], ['baton', 1, 0]],
  mafia: [['bat', 1, 300], ['pistol', 1, 1800], ['smg', 2, 5000], ['shotgun', 3, 4500], ['silenced', 2, 3000], ['deagle', 3, 4500], ['rifle', 5, 9000], ['sniper', 6, 22000], ['grenade', 6, 4000]],
  gang: [['bat', 1, 250], ['pistol', 1, 1800], ['knife', 1, 400], ['sawnoff', 2, 4000], ['uzi', 2, 4500], ['tec9', 3, 5000], ['shotgun', 2, 4500], ['smg', 3, 5000], ['rifle', 5, 9000], ['molotov', 4, 1200]],
};
// оружейный магазин для гражданских: [оружие, цена, нужна лицензия]
const GUNSHOP = [['bat', 250, false], ['pistol', 2500, true], ['shotgun', 6000, true], ['knife', 500, false], ['katana', 3500, true], ['silenced', 4000, true], ['deagle', 6500, true], ['spas', 9500, true], ['uzi', 7000, true], ['tec9', 7500, true], ['rifle', 14000, true], ['m4', 19000, true], ['sniper', 32000, true]];

// пересечение отрезка (x1,z1)-(x2,z2) с прямоугольником (метод плит)
function segHitsBox(x1, z1, x2, z2, b) {
  let t0 = 0, t1 = 1;
  const dx = x2 - x1, dz = z2 - z1;
  for (const [p, d, lo, hi] of [[x1, dx, b.minX, b.maxX], [z1, dz, b.minZ, b.maxZ]]) {
    if (Math.abs(d) < 1e-9) { if (p < lo || p > hi) return false; continue; }
    let a = (lo - p) / d, c = (hi - p) / d;
    if (a > c) [a, c] = [c, a];
    t0 = Math.max(t0, a); t1 = Math.min(t1, c);
    if (t0 > t1) return false;
  }
  return true;
}

// прямая видимость: здания (сетка коллизий мира) и укрытия арены
export function lineOfSight(x1, z1, x2, z2, y1 = null, y2 = null) {
  const w = G.world;
  if (w?.gta) { const y = G.player.y; return w.free(x1, z1, (y1 ?? y) + 1.4, x2, z2, (y2 ?? y) + 1.2); }
  if (!w?.grid) return true;
  const cs = 24;
  const gx0 = Math.floor(Math.min(x1, x2) / cs), gx1 = Math.floor(Math.max(x1, x2) / cs);
  const gz0 = Math.floor(Math.min(z1, z2) / cs), gz1 = Math.floor(Math.max(z1, z2) / cs);
  if ((gx1 - gx0 + 1) * (gz1 - gz0 + 1) > 64) return true;
  for (let i = gx0; i <= gx1; i++) for (let j = gz0; j <= gz1; j++) {
    const list = w.grid.get(i + ',' + j);
    if (!list) continue;
    for (const b of list) {
      // сам стрелок или цель может стоять вплотную к стене — не считаем коробку, внутри которой точка
      if ((x1 >= b.minX && x1 <= b.maxX && z1 >= b.minZ && z1 <= b.maxZ) || (x2 >= b.minX && x2 <= b.maxX && z2 >= b.minZ && z2 <= b.maxZ)) continue;
      if (segHitsBox(x1, z1, x2, z2, b)) return false;
    }
  }
  return true;
}

// край ствола в координатах модели оружия
function muzzle(o) {
  const inv = new THREE.Matrix4(), v = new THREE.Vector3();
  let z = -1e9, y = 0;
  o.updateWorldMatrix(true, true); inv.copy(o.matrixWorld).invert();
  o.traverse((m) => {
    const p = m.isMesh && m.geometry.attributes.position;
    if (p) for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld).applyMatrix4(inv); if (v.z > z) { z = v.z; y = v.y; } }
  });
  o.userData.mz = z > -1e8 ? z : 0.3; o.userData.my = y;
}
const SHELL_GEO = new THREE.BoxGeometry(0.03, 0.03, 0.08);
const SHELL_MAT = new THREE.MeshBasicMaterial({ color: 0xd4a73a });
const FLASH_GEO = new THREE.SphereGeometry(0.09, 8, 6);
const FLASH_MAT = new THREE.MeshBasicMaterial({ color: '#ffd27a' });
const BLOOD_MAT = new THREE.MeshBasicMaterial({ color: '#a3121c' });
const TASER_MAT = new THREE.LineBasicMaterial({ color: '#8fd3ff' });
const TRACER_MAT = new THREE.LineBasicMaterial({ color: '#ffe8a0', transparent: true, opacity: 0.85 });

export class Weapons {
  constructor(gp, net) {
    this.gp = gp;
    this.net = net;
    this.fx = [];
    this.loaded = {};     // патронов в обойме (в памяти)
    this.cd = 0;
    this.reloadT = 0;
    this.aimT = 0;
    this.trigger = false;
    this.discCd = 0;
    this.lastHit = 0;
    this.wasArrested = false;
    const p = this.p;
    if (!p.weapons || typeof p.weapons !== 'object') p.weapons = {};
    if (!p.licenses) p.licenses = { car: false };
    if (p.wsel && !this.owns(p.wsel)) p.wsel = '';
    G.weapons = this;
    this.buildUi();
    this.setupShop();
    on('weapon', () => this.wheel(true));
  }

  get p() { return G.profile; }
  owns(k) { return !!WEAPONS[k] && (this.p.weapons[k] || 0) > 0; }
  get cur() { const k = this.p.wsel; return k && this.owns(k) ? k : null; }
  get def() { return WEAPONS[this.cur]; }
  isGun(k = this.cur) { return WEAPONS[k]?.type === 'gun'; }
  get lawOnDuty() { return isLaw(this.p.faction) && this.p.duty !== false; }
  // законно ли носить оружие: лицензия или служба в силовой структуре
  legal(k) {
    const p = this.p;
    if (k === 'bat') return true;
    if (isLaw(p.faction) || p.faction === 'army') return true;
    if (k === 'knife') return true;
    return !!p.licenses?.gun && GUNSHOP.some((g) => g[0] === k && g[2]);
  }

  // ---------- интерфейс ----------
  buildUi() {
    const css = document.createElement('style');
    css.textContent = `
#wpn-hud{position:absolute;right:calc(max(16px,env(safe-area-inset-right)) + 150px);bottom:140px;z-index:5;pointer-events:none;text-align:right;font-weight:800;color:#fff;text-shadow:0 1px 3px #000;font-size:12px;line-height:1.25}
#wpn-hud b{display:block;font-size:19px;color:#ffd43b}
#wpn-hud.reload b{color:#ff8787}
#wpn-wheel{position:absolute;inset:0;z-index:40;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;background:radial-gradient(rgba(0,0,0,.3),rgba(0,0,0,.72));animation:wwIn .14s ease-out}
@keyframes wwIn{from{opacity:0;transform:scale(.92)}to{opacity:1;transform:none}}
#wpn-wheel .ring{position:relative;width:300px;height:300px}
@media (max-height:380px){#wpn-wheel .ring{transform:scale(.82)}}
#wpn-wheel .wsvg{position:absolute;inset:0;width:100%;height:100%}
#wpn-wheel .sec{fill:rgba(16,18,26,.78);stroke:rgba(255,255,255,.14);stroke-width:1.2;transition:fill .12s}
#wpn-wheel .sec.cur{stroke:#ffd43b;stroke-width:2}
#wpn-wheel .sec.on{fill:rgba(224,49,49,.72)}
#wpn-wheel .ws{position:absolute;width:76px;margin:-24px 0 0 -38px;color:#dee2e6;font-size:10px;font-weight:700;text-align:center;display:flex;flex-direction:column;align-items:center;gap:2px;pointer-events:none;transition:transform .12s}
#wpn-wheel .ws i{font-style:normal;font-size:24px;filter:drop-shadow(0 2px 3px #000)}
#wpn-wheel .ws.on{color:#fff;transform:scale(1.15)}
#wpn-wheel .mid{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:108px;height:108px;border-radius:50%;background:radial-gradient(#22252f,#0d0e14);border:2px solid rgba(255,255,255,.15);color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center}
#wpn-wheel .mid i{font-style:normal;font-size:28px}
#wpn-wheel .mid b{font-size:11px;line-height:1.1;padding:0 6px}
#wpn-wheel .mid small{color:#ffd43b;font-weight:800;font-size:12px;margin-top:2px}
#wpn-wheel .wtip{color:#ced4da;font:600 11.5px system-ui;text-shadow:0 1px 2px #000}
body.in-duel #btn-weapon{display:none}
`;
    document.head.appendChild(css);
    const hud = document.createElement('div');
    hud.id = 'wpn-hud';
    hud.className = 'hidden';
    ($('game') || document.body).appendChild(hud);
    this.hud = hud;
    // удержание кнопки огня — автоматический огонь
    const fb = $('btn-fire');
    if (fb) {
      const down = () => { this.trigger = true; };
      const up = () => { this.trigger = false; };
      fb.addEventListener('touchstart', down, { passive: true });
      fb.addEventListener('mousedown', down);
      for (const e of ['touchend', 'touchcancel', 'mouseup', 'mouseleave']) fb.addEventListener(e, up);
    }
    // клавиатура: C — выбор оружия, 1–7 — быстрый выбор, 0 — убрать
    window.addEventListener('keydown', (e) => {
      if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
      if (e.code === 'KeyC' && document.getElementById('wpn-wheel')) { this.wheel(); return; }
      if (!input.enabled) return;
      if (e.code === 'KeyC') this.wheel();
      else if (/^Digit[0-7]$/.test(e.code)) {
        const n = Number(e.code.slice(5));
        if (n === 0) this.equip('');
        else { const owned = ORDER.filter((k) => this.owns(k)); if (owned[n - 1]) this.equip(owned[n - 1]); }
      }
    });
  }

  // Колесо оружия: секторы по кругу, выбор касанием или жестом (провести палец к сектору и отпустить)
  wheel(fromHold = false) {
    if (G.duel?.active || this.gp.dead) return;
    const old = document.getElementById('wpn-wheel');
    if (old) { old._pick?.(); return; }
    const owned = ORDER.filter((k) => this.owns(k));
    const slots = [''].concat(owned);
    const el = document.createElement('div');
    el.id = 'wpn-wheel';
    const R = 118, S = 300, n = slots.length;
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${S} ${S}`); svg.setAttribute('class', 'wsvg');
    const ring = document.createElement('div');
    ring.className = 'ring';
    ring.appendChild(svg);
    const secs = [];
    const arc = (a0, a1, r0, r1) => {
      const c = S / 2, p = (a, r) => `${c + Math.cos(a) * r} ${c + Math.sin(a) * r}`;
      const big = a1 - a0 > Math.PI ? 1 : 0;
      return `M${p(a0, r1)} A${r1} ${r1} 0 ${big} 1 ${p(a1, r1)} L${p(a1, r0)} A${r0} ${r0} 0 ${big} 0 ${p(a0, r0)}Z`;
    };
    const step = (Math.PI * 2) / n, gap = n > 1 ? 0.025 : 0;
    slots.forEach((k, i) => {
      const mid = i * step - Math.PI / 2;
      const path = document.createElementNS(NS, 'path');
      path.setAttribute('d', n > 1 ? arc(mid - step / 2 + gap, mid + step / 2 - gap, 58, 146) : arc(0, Math.PI * 2 - 0.001, 58, 146));
      path.setAttribute('class', 'sec' + ((this.cur || '') === k ? ' cur' : ''));
      svg.appendChild(path);
      const lab = document.createElement('div');
      lab.className = 'ws';
      lab.style.left = S / 2 + Math.cos(mid) * (R - 16) + 'px';
      lab.style.top = S / 2 + Math.sin(mid) * (R - 16) + 'px';
      const W = WEAPONS[k];
      lab.innerHTML = '<i></i><span></span>';
      lab.children[0].textContent = W ? W.icon : '✋';
      lab.children[1].textContent = W ? W.name : 'Кулаки';
      ring.appendChild(lab);
      secs.push({ k, path, lab, mid });
    });
    const center = document.createElement('div');
    center.className = 'mid';
    center.innerHTML = '<i></i><b></b><small></small>';
    ring.appendChild(center);
    el.appendChild(ring);
    const tip = document.createElement('div');
    tip.className = 'wtip';
    tip.textContent = owned.length ? 'Проведите к оружию и отпустите · или нажмите на него' : 'Нет оружия — склад организации или оружейный магазин';
    el.appendChild(tip);
    let sel = Math.max(0, slots.indexOf(this.cur || ''));
    const hi = (i) => {
      sel = i;
      secs.forEach((s2, j) => { s2.path.classList.toggle('on', j === i); s2.lab.classList.toggle('on', j === i); });
      const k = slots[i], W = WEAPONS[k];
      center.children[0].textContent = W ? W.icon : '✋';
      center.children[1].textContent = W ? W.name : 'Кулаки';
      center.children[2].textContent = W?.type === 'gun' ? `${this.loaded[k] ?? Math.min(W.mag, this.p.weapons[k] || 0)} / ${Math.max(0, (this.p.weapons[k] || 0) - (this.loaded[k] ?? 0))}` : W ? 'Ближний бой' : 'Убрать оружие';
    };
    hi(sel);
    const byPoint = (x, y) => {
      const r = ring.getBoundingClientRect();
      const dx = x - (r.left + r.width / 2), dy = y - (r.top + r.height / 2);
      if (Math.hypot(dx, dy) < 30 * (r.width / S)) return -1;
      let a = Math.atan2(dy, dx) + Math.PI / 2;
      a = ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      return Math.round(a / step) % n;
    };
    const t0 = performance.now();
    let moved = false;
    const move = (e) => {
      const pt = e.touches ? e.touches[0] : e;
      if (!pt) return;
      const i = byPoint(pt.clientX, pt.clientY);
      if (i >= 0 && i !== sel) { hi(i); moved = true; sfx.click?.(); }
    };
    const close = () => {
      el.remove(); input.enabled = true; input.keys.clear();
      window.removeEventListener('touchmove', move); window.removeEventListener('mousemove', move);
      window.removeEventListener('touchend', release); window.removeEventListener('mouseup', release);
    };
    const pick = () => { const k = slots[sel]; close(); this.equip(k); };
    el._pick = pick;
    // отпустили палец после жеста — выбираем; короткое нажатие оставляет колесо открытым
    const release = () => { if (fromHold && (moved || performance.now() - t0 > 350)) pick(); fromHold = false; };
    window.addEventListener('touchmove', move, { passive: true });
    window.addEventListener('mousemove', move);
    window.addEventListener('touchend', release);
    window.addEventListener('mouseup', release);
    el.addEventListener('click', (e) => {
      const i = byPoint(e.clientX, e.clientY);
      if (i >= 0 && e.target !== el) { hi(i); pick(); } else if (e.target.closest?.('.mid')) pick(); else close();
    });
    ($('game') || document.body).appendChild(el);
    input.enabled = false;
    sfx.click?.();
  }

  equip(k) {
    const p = this.p, pl = G.player;
    if (k && !this.owns(k)) return;
    if ((p.wsel || '') === (k || '')) return;
    p.wsel = k || '';
    this.reloadT = 0;
    this.aimT = 0;
    if (pl.anim === 'aim') pl.anim = 'walk';
    if (k) {
      if (this.loaded[k] == null) this.loaded[k] = Math.min(WEAPONS[k].mag || 1, p.weapons[k]);
      pl.h.drawT = 0.4;
      chat.me(p.name, `достал ${WEAPONS[k].name.toLowerCase()}`);
      G.net?.chat('me', `достал ${WEAPONS[k].name.toLowerCase()}`);
      sfx.reload?.();
      if (this.isGun(k)) notify('Прицел — кнопка с рамкой (Z или правая кнопка мыши), огонь — красная (X), перезарядка — R', 'info', 2500);
    } else chat.me(p.name, 'убрал оружие');
    G.net?.sendNow?.();
  }

  give(k, ammo, silent = false) {
    const p = this.p, W = WEAPONS[k];
    if (!W) return;
    const had = this.owns(k);
    p.weapons[k] = Math.min(999, (p.weapons[k] || 0) + (W.type === 'gun' ? Math.max(0, ammo) : 1));
    if (W.type === 'melee') p.weapons[k] = 1;
    if (this.loaded[k] == null || !had) this.loaded[k] = Math.min(W.mag || 1, p.weapons[k]);
    if (!silent) notify(had ? `${W.name}: +${ammo} патронов` : `Получено: ${W.name}`, 'ok');
    this.gp.save();
  }

  take(k) {
    const p = this.p;
    delete p.weapons[k];
    delete this.loaded[k];
    if (p.wsel === k) { p.wsel = ''; if (G.player.anim === 'aim') G.player.anim = 'walk'; }
  }

  // ---------- стрельба ----------
  canShoot() {
    const gp = this.gp, pl = G.player;
    return !(gp.dead || gp.arrested || pl.vehicle || pl.anim === 'cuffed' || (G.police?.jailT > 0) || pl.busy > 0);
  }

  // кнопка «огонь» / X
  fire() {
    if (G.duel?.active) { G.duel.fire(); return; }
    const k = this.cur;
    if (!k) { notify('Нет оружия в руках. Выбор оружия — кнопка с пистолетом (C)', 'err'); return; }
    if (WEAPONS[k].type === 'melee') { G.crime?.punch(); return; }
    this.shoot();
  }

  reload() {
    if (G.duel?.active) { G.duel.reload(); return; }
    const k = this.cur, W = this.def;
    if (!k || W.type !== 'gun' || this.reloadT > 0) return;
    const total = this.p.weapons[k] || 0;
    if ((this.loaded[k] || 0) >= Math.min(W.mag, total)) return;
    if (total <= (this.loaded[k] || 0)) { notify('Нет патронов', 'err'); return; }
    this.reloadT = W.reload;
    this.clickDone = false;
    sfx.reload?.();
  }

  shoot() {
    const k = this.cur, W = this.def, p = this.p, pl = G.player;
    if (!this.canShoot() || this.reloadT > 0 || this.cd > 0) return;
    if (G.police?.jailT > 0) return;
    if ((this.loaded[k] || 0) <= 0) {
      if ((p.weapons[k] || 0) > 0) this.reload(); else { notify('Нет патронов', 'err'); this.cd = 0.4; }
      return;
    }
    if (G.street?.begging) G.street.stopBeg(true);
    this.loaded[k]--;
    p.weapons[k] = Math.max(0, (p.weapons[k] || 0) - 1);
    this.cd = W.cd;
    this.aimT = Math.max(this.aimT, 1.6);
    pl.anim = 'aim';
    if (!this.aiming) { pl.ry = pl.camYaw + Math.PI; pl.group.rotation.y = pl.ry; }
    pl.h.recoil = 1;
    pl.kick = Math.min(1, (pl.kick || 0) + (W.prop === 'shotgun' ? 1 : W.prop === 'pistol' ? 0.6 : 0.3));
    pl.shake = Math.min(1.2, (pl.shake || 0) + (W.prop === 'shotgun' ? 1 : W.prop === 'rifle' ? 0.45 : W.prop === 'smg' ? 0.3 : 0.55));
    const ray = this.aiming ? this.aimRay(W) : null;
    if (W.boom) { this.launch(k, W, ray); if (this.loaded[k] <= 0 && p.weapons[k] > 0) this.reload(); return; }
    const t = ray ? ray.ped : this.findTarget(W);
    let hit = false, head = false, end;
    const fx = -Math.sin(pl.camYaw), fz = -Math.cos(pl.camYaw);
    if (t) {
      const d = Math.hypot(t.x - pl.x, t.z - pl.z);
      const moving = (t.speed || 0) > 2.5 ? 0.15 : 0;
      const far = d / W.range;
      // из прицела пуля летит точно в точку, навскидку — как повезёт
      hit = Math.random() < clamp(W.acc - far * (ray ? 0.15 : 0.35) - moving * (ray ? 0.4 : 1) - (pl.speed > 3 ? 0.1 : 0), ray ? 0.55 : 0.25, 0.98);
      head = hit && !W.stun && (ray ? ray.head : Math.random() < 0.12);
      end = hit ? new THREE.Vector3(t.x, (t.y || 0) + 1.3 + (head ? 0.35 : 0), t.z) : null;
    }
    if (!end && ray) {
      end = ray.point.clone();
      if (t) end.add(new THREE.Vector3(rand(-0.6, 0.6), rand(-0.3, 0.6), rand(-0.6, 0.6)));
      else if (ray.solid) this.spark(end);
      if (ray.car && !W.stun) this.hitCar(ray.car, W, ray.point);
    }
    if (!end) end = new THREE.Vector3(pl.x + fx * W.range + rand(-1, 1), (pl.y || 0) + 1.4 + rand(-0.4, 0.4), pl.z + fz * W.range + rand(-1, 1));
    this.shotFx(pl, end, k);
    if (t?.kind === 'remote') {
      this.net?.send({ t: 'gun', a: 'shot', w: k, to: t.id, hit });
    } else {
      this.net?.send({ t: 'gun', a: 'shot', w: k, to: 0, hit: false });
      if (t && hit) this.hitNpc(t, W, k, head);
    }
    if (!W.quiet) { if (!hit) this.scare(pl.x, pl.z, 22); if (!t || !hit) this.discharge(); }
    if (this.loaded[k] <= 0 && p.weapons[k] > 0) this.reload();
  }

  // Граната, бутылка или ракета: летит, отскакивает и взрывается. Урон игрокам считает сервер
  launch(k, W, ray) {
    const pl = G.player, fx = Math.sin(pl.ry), fz = Math.cos(pl.ry), from = new THREE.Vector3(pl.x + fx * 0.8 - fz * 0.2, (pl.y || 0) + 1.55, pl.z + fz * 0.8 + fx * 0.2), v = new THREE.Vector3();
    if (W.throws) { const d = clamp(ray ? ray.dist : 16, 5, W.range), sp = Math.sqrt(d * 9.8) * 1.02; v.set(fx, 0.95, fz).normalize().multiplyScalar(sp); sfx.swing?.(); } else {
      const to = ray?.point || new THREE.Vector3(pl.x + fx * W.range, (pl.y || 0) + 1.4, pl.z + fz * W.range); v.copy(to).sub(from).normalize().multiplyScalar(W.fly); sfx.sound?.('boom_launch', { gain: 0.9 }); FX.smoke(from.x, from.y, from.z, { size: 1 });
    }
    const o = k === 'rpg' ? new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.5, 8).rotateX(Math.PI / 2), SHELL_MAT) : makeWeaponModel(k); o.position.copy(from); o.lookAt(from.clone().add(v)); G.scene.add(o);
    (this.shots ??= []).push({ o, v, k, W, t: W.burn ? 6 : W.throws ? 2.6 : 5, trail: 0 }); this.scare(pl.x, pl.z, 22); this.discharge();
  }
  flyShots(dt) {
    for (let i = (this.shots?.length || 0) - 1; i >= 0; i--) {
      const s = this.shots[i], p = s.o.position, w = G.world; s.t -= dt; if (s.W.throws) s.v.y -= 9.8 * dt;
      const q = p.clone().addScaledVector(s.v, dt); let hit = false;
      if (w.gta && !G.interior) { const h = w.col.ray(p.x, p.y, p.z, q.x, q.y, q.z); if (h < 1) { hit = true; q.copy(p).addScaledVector(s.v, dt * Math.max(0, h - 0.05)); } const wy = w.col.waterY(q.x, q.z); if (wy != null && q.y < wy) { this.shots.splice(i, 1); G.scene.remove(s.o); sfx.splash?.({ x: q.x, y: q.y, z: q.z }); continue; } } else if (q.y < (G.player.y || 0) + 0.05) { hit = true; q.y = (G.player.y || 0) + 0.06; }
      for (const v of G.vehicles) if (!hit && v !== G.player.vehicle && Math.hypot(v.x - q.x, v.z - q.z) < v.spec.wid * 0.6 + 0.3 && q.y > v.y && q.y < v.y + v.spec.h) hit = true;
      if (hit && s.W.throws && !s.W.burn) { s.v.set(s.v.x * 0.45, Math.abs(s.v.y) * 0.32, s.v.z * 0.45); hit = false; if (s.v.length() > 1.5) sfx.sound?.('thud', { gain: 0.3, at: q }); }
      p.copy(q); if (s.W.throws) s.o.rotation.x += dt * 9; else if ((s.trail -= dt) <= 0) { s.trail = 0.03; FX.smoke(p.x, p.y, p.z, { size: 0.35, life: 0.9, alpha: 0.4, up: 0.2 }); }
      if (hit && (!s.W.throws || s.W.burn) || s.t <= 0) { this.shots.splice(i, 1); G.scene.remove(s.o); this.blast(p, s.W, s.k, true); }
    }
    for (let i = (this.fires?.length || 0) - 1; i >= 0; i--) { // огонь от бутылки
      const f = this.fires[i]; f.t -= dt; f.n -= dt; if (f.t <= 0) { this.fires.splice(i, 1); continue; }
      if (f.n <= 0) { f.n = 0.09; const a = Math.random() * 6.28, r = Math.random() * 2.4; FX.flame(f.x + Math.cos(a) * r, f.y + 0.1, f.z + Math.sin(a) * r, 0.9); }
      const pl = G.player, d = Math.hypot(pl.x - f.x, pl.z - f.z); if (d < 2.6 && Math.abs((pl.y || 0) - f.y) < 2 && (f.b = (f.b || 0) - dt) <= 0) { f.b = 0.5; pl.hurt(6, 'Огонь'); }
      if (f.mine && (f.c = (f.c || 0) - dt) <= 0) { f.c = 0.6; for (const q of [...G.peds]) if (!(q.down > 0) && Math.hypot(q.x - f.x, q.z - f.z) < 2.6) this.hitNpc(q, { dmg: [22, 30] }, 'molotov', false); }
    }
  }
  // взрыв: люди, машины, осколки. own — мой заряд: он бьёт по жителям и сообщает серверу
  blast(p, W, k, own) {
    if (W.burn) { sfx.glass?.(); (this.fires ??= []).push({ x: p.x, y: p.y, z: p.z, t: 9, n: 0, mine: own }); } else FX.explosion(p.x, p.y, p.z, { quiet: true }); // урон ниже: иначе он посчитается дважды
    const R = W.boom, me = G.player, dm = Math.hypot(me.x - p.x, me.z - p.z, (me.y || 0) - p.y);
    if (!W.burn) me.shake = Math.max(me.shake || 0, clamp(5 - dm * 0.12, 0, 5));
    // в сети игрокам, и мне тоже, урон присылает сервер; без сети считаем сами
    if (own && dm < R && !G.online && !this.gp.dead) me.hurt(Math.min(100, Math.round(W.dmg[0] * (1 - dm / R))), 'Взрыв');
    if (own) {
      this.net?.send({ t: 'gun', a: 'boom', w: k, x: +p.x.toFixed(1), y: +p.y.toFixed(1), z: +p.z.toFixed(1) });
      if (!W.burn) for (const q of [...G.peds]) { const d = Math.hypot(q.x - p.x, q.z - p.z, (q.y || 0) - p.y); if (d < R && !(q.down > 0) && !q.vehicle) this.hitNpc(q, { dmg: [Math.round(W.dmg[0] * (1 - d / R) + 15), Math.round(W.dmg[1] * (1 - d / R) + 25)] }, k, false); }
      this.scare(p.x, p.z, 45);
    }
    if (!W.burn) for (const v of [...G.vehicles]) { if (v.kind === 'remote') continue; const d = Math.hypot(v.x - p.x, v.z - p.z, v.y - p.y); if (d < R + 1.5) { v.damage(Math.round(950 * (1 - d / (R + 2)))); v.addVel?.((v.x - p.x) / Math.max(d, 1) * 5 * (1 - d / (R + 2)), (v.z - p.z) / Math.max(d, 1) * 5 * (1 - d / (R + 2))); } }
  }

  // Куда смотрит прицел: луч из камеры через перекрестие до человека, машины или стены
  aimRay(W) {
    const pl = G.player, cam = G.camera, w = G.world;
    cam.updateMatrixWorld();
    const o = cam.position, d = new THREE.Vector3(0, 0.16, 0.5).unproject(cam).sub(o).normalize();
    const near = Math.max(0, (pl.x - o.x) * d.x + (pl.z - o.z) * d.z) + 0.3; // то, что между камерой и стрелком, не цель
    const far = near + W.range;
    const at = (t) => new THREE.Vector3(o.x + d.x * t, o.y + d.y * t, o.z + d.z * t);
    let best = far, ped = null, head = false, car = null, solid = false;
    if (w.gta && !G.interior) {
      const a = at(near), b = at(far), h = w.col.ray(a.x, a.y, a.z, b.x, b.y, b.z);
      if (h < 1) { best = near + (far - near) * h; solid = true; }
    } else {
      const fl = pl.y; if (d.y < 0) { const t = (fl - o.y) / d.y; if (t > near && t < best) { best = t; solid = true; } }
    }
    const hh = d.x * d.x + d.z * d.z || 1e-6;
    for (const q of [...G.peds, ...G.remotes.values()]) {
      if (q === pl || q.vehicle || q.down > 0 || q.act || q.disposed || (G.sameSpace && !G.sameSpace(q))) continue;
      if (q.kind === 'remote' && (q.anim === 'lie' || q.car)) continue;
      const t = ((q.x - o.x) * d.x + (q.z - o.z) * d.z) / hh;
      if (t < near || t > best) continue;
      const side = Math.hypot(o.x + d.x * t - q.x, o.z + d.z * t - q.z), y = o.y + d.y * t - (q.y || 0);
      if (side > 0.38 + (W.wide || 0) * t * 0.25 || y < -0.1 || y > 1.92) continue;
      if (!w.gta && !lineOfSight(pl.x, pl.z, q.x, q.z, pl.y, q.y)) continue;
      best = t; ped = q; head = y > 1.5 && side < 0.24; solid = false; car = null;
    }
    for (const v of G.vehicles) {
      if (Math.abs(v.x - o.x) + Math.abs(v.z - o.z) > far + 8) continue;
      const s = Math.sin(v.ry), c = Math.cos(v.ry), rx = o.x - v.x, rz = o.z - v.z;
      const O = [rx * c - rz * s, o.y - v.y - 0.2, rx * s + rz * c], D = [d.x * c - d.z * s, d.y, d.x * s + d.z * c], lo = [-v.spec.wid / 2, 0, -v.spec.len / 2], hi = [v.spec.wid / 2, v.spec.h - 0.2, v.spec.len / 2];
      let t0 = near, t1 = best;
      for (let k = 0; k < 3 && t0 <= t1; k++) {
        if (Math.abs(D[k]) < 1e-9) { if (O[k] < lo[k] || O[k] > hi[k]) t0 = 1e9; continue; }
        const a = (lo[k] - O[k]) / D[k], b = (hi[k] - O[k]) / D[k];
        t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b));
      }
      if (t0 <= t1 && t0 < best) { best = t0; car = v; ped = null; solid = true; }
    }
    return { point: at(best), dist: best - near, ped, head, car, solid };
  }

  hitCar(v, W, at) {
    if (v.kind === 'remote') return;
    if (!v.dmg.shot(at)) v.damage(randi(W.dmg[0], W.dmg[1]));
    if (v.kind === 'traffic' || v.kind === 'owned') this.discharge();
  }

  spark(p) {
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(FLASH_GEO, FLASH_MAT);
      m.position.copy(p); m.scale.setScalar(rand(0.15, 0.3));
      G.scene.add(m);
      this.fx.push({ o: m, t: rand(0.12, 0.25), shared: true, v: new THREE.Vector3(rand(-2, 2), rand(0.5, 2.5), rand(-2, 2)) });
    }
  }

  // Прицеливание как в GTA San Andreas: захват цели, стрелка над ней, шаг боком
  aimMode(dt, W, k) {
    const pl = G.player, touch = input.touch ??= matchMedia?.('(pointer: coarse)').matches || 'ontouchstart' in window;
    if (!this.aiming) {
      this.aiming = true; this.lock = null; this.level = 0.45;
      if (touch) this.lock = this.findTarget({ ...W, wide: 0.45 });
    }
    pl.anim = 'aim'; this.aimT = Math.max(this.aimT, 0.2);
    pl.aimZoom = W.zoom || (W.prop === 'rifle' ? 22 : 13);
    // камера опускается на уровень глаз
    if (this.level > 0) { this.level -= dt; if (pl.lastCamInput > 0.1) pl.camPitch += (0.04 - pl.camPitch) * Math.min(1, dt * 7); }
    const L = this.lock;
    if (L) {
      const d = Math.hypot(L.x - pl.x, L.z - pl.z), lost = L.disposed || L.down > 0 || L.vehicle || L.anim === 'lie' || d > W.range * 1.1;
      this.losT = (this.losT || 0) - dt;
      if (this.losT <= 0) { this.losT = 0.3; this.seen = lineOfSight(pl.x, pl.z, L.x, L.z, pl.y, L.y) ? 0 : (this.seen || 0) + 1; }
      // точка плеча смещена вправо от стрелка — учитываем, чтобы перекрестие стояло на цели
      const rx = Math.cos(pl.camYaw) * 0.75, rz = -Math.sin(pl.camYaw) * 0.75, dx = L.x - pl.x - rx, dz = L.z - pl.z - rz;
      const dy = Math.atan2(Math.sin(Math.atan2(-dx, -dz) - pl.camYaw), Math.cos(Math.atan2(-dx, -dz) - pl.camYaw));
      if (lost || this.seen > 3) { this.lock = null; if (lost) this.lock = this.findTarget({ ...W, wide: 0.45 }); }
      else if (pl.lastCamInput < 0.1) { if (Math.abs(dy) > 0.3) this.lock = null; } else {
        pl.camYaw += dy * Math.min(1, dt * 10);
        const up = Math.atan2((L.y || 0) + 1.2 - (pl.y + 1.65), Math.max(1, d)); // грудь цели
        pl.camPitch += (0.105 * (G.camera.fov / 65) - up - pl.camPitch) * Math.min(1, dt * 8);
      }
    } else if (touch && pl.lastCamInput > 0.35) {
      // после свайпа ближайший к перекрестию человек снова захватывается
      this.seekT = (this.seekT || 0) - dt;
      if (this.seekT <= 0) { this.seekT = 0.35; this.lock = this.findTarget({ ...W, wide: 0.06 }); }
    }
    const ray = this.aimRay(W), p = ray.point, d = Math.hypot(p.x - pl.x, p.z - pl.z);
    pl.ry = d > 2 ? Math.atan2(p.x - pl.x, p.z - pl.z) : pl.camYaw + Math.PI;
    pl.group.rotation.y = pl.ry;
    const want = d > 1.5 ? clamp(Math.atan2(p.y - (pl.y + 1.45), d), -0.8, 0.8) : clamp(-pl.camPitch, -0.8, 0.8);
    pl.h.aimPitch = (pl.h.aimPitch || 0) + (want - (pl.h.aimPitch || 0)) * Math.min(1, dt * 14);
    const mark = this.lock || ray.ped;
    $('xhair')?.classList.toggle('lock', !!mark);
    this.marker(mark, dt);
  }

  // стрелка над целью: зелёная у здорового, красная у раненого
  marker(q, dt = 0) {
    if (!q) { if (this.arrow) this.arrow.visible = false; return; }
    if (!this.arrow) {
      this.arrow = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.26, 3), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.9, depthTest: false }));
      this.arrow.rotation.x = Math.PI; this.arrow.renderOrder = 12;
      G.scene.add(this.arrow);
    }
    this.arrow.visible = true;
    this.arrow.position.set(q.x, (q.y || 0) + 2.12, q.z);
    this.arrow.rotation.y += dt * 2.5;
    this.arrow.material.color.setHSL(clamp((q.health ?? 100) / 100, 0, 1) * 0.33, 1, 0.5);
  }

  endAim() {
    if (!this.aiming) return;
    this.aiming = false; this.lock = null;
    G.player.aimZoom = 0;
    this.marker(null);
    $('xhair')?.classList.remove('lock', 'scope');
  }

  // ближайшая к прицелу цель (с автонаведением для телефонов)
  findTarget(W, from = G.player) {
    const pl = from;
    const fx = -Math.sin(pl.camYaw), fz = -Math.cos(pl.camYaw);
    let best = null, bs = 1e9;
    const cands = [...G.peds, ...G.remotes.values()];
    for (const q of cands) {
      if (q === pl || q.vehicle || q.down > 0 || q.disposed || (G.sameSpace && !G.sameSpace(q))) continue;
      if (q.kind === 'remote' && (q.anim === 'lie' || q.car)) continue;
      const dx = q.x - pl.x, dz = q.z - pl.z, d = Math.hypot(dx, dz);
      if (d > W.range || d < 0.3) continue;
      const ang = Math.acos(clamp((dx * fx + dz * fz) / d, -1, 1));
      const tol = Math.atan(0.6 / Math.max(d, 1)) + 0.07 + (W.wide || 0);
      if (ang > tol) continue;
      const score = ang / tol + d / W.range * 0.3;
      if (score < bs && lineOfSight(pl.x, pl.z, q.x, q.z, pl.y, q.y)) { bs = score; best = q; }
    }
    return best;
  }

  hitNpc(t, W, k, head) {
    const pl = G.player;
    if (W.stun) {
      G.ai?.knockDown(t, 7);
      t.stunned = true;
      sfx.punch?.();
      chat.me(this.p.name, `применил электрошокер к ${t.name || 'гражданину'}`);
      this.hitMark(false);
      this.crimeFor(t, false, true);
      return;
    }
    let dmg = randi(W.dmg[0], W.dmg[1]);
    if (head) dmg = Math.round(dmg * 1.8);
    const wasDown = t.down > 0;
    G.ai?.hitPed(t, dmg, pl); sfx.pain?.(t);
    const killed = !wasDown && t.down > 0;
    if (killed) {
      t.down = rand(30, 45); // после ранения лежит дольше, чем после драки
      if (t.name) chat.addLine(`${t.name} тяжело ранен${head ? ' (в голову)' : ''}`, '#c2a2da');
      if (t.kind === 'cop' && G.police) { t.role = t.backup ? 'leave' : t.role; }
    }
    this.blood(t);
    this.hitMark(head);
    this.crimeFor(t, killed, false);
  }

  // юридические последствия выстрела
  crimeFor(t, killed, stun) {
    const C = G.crime, pl = G.player;
    if (!C) return;
    const law = this.lawOnDuty;
    const suspect = (t.wanted || 0) > 0 || (t.fight > 0 && t.target === pl) || t.special;
    if (law && suspect) {
      if (killed && Math.random() < 0.5) chat.addLine('[R] Диспетчер: подозреваемый нейтрализован, вызываю скорую.', '#8da2fb');
      return;
    }
    if (t.kind === 'cop') { C.commit(stun ? 'Нападение на полицейского' : 'Вооружённое нападение на полицейского', stun ? 2 : 3); return; }
    if (law) { C.commit(stun ? 'Превышение полномочий' : 'Превышение полномочий: стрельба по гражданину', stun ? 1 : 2); return; }
    if (t.kind === 'gang' && enemies(this.p.faction, t.gang)) { C.witnessed('Перестрелка банд', 1, 0.35); return; }
    if (stun) C.witnessed('Нападение с электрошокером', 1, 0.6);
    else if (killed) C.witnessed('Убийство', 3, 0.85);
    else C.witnessed('Вооружённое нападение', 2, 0.75);
  }

  // выстрел без попадания — стрельба в общественном месте
  discharge() {
    if (this.lawOnDuty || this.cur === 'taser' || this.discCd > 0) return;
    this.discCd = 25;
    if (G.duel?.active) return;
    G.crime?.witnessed('Стрельба в общественном месте', 1, 0.45);
  }

  scare(x, z, r) {
    for (const q of G.peds) {
      if (q.kind === 'cop' || q.kind === 'gang' || q.down > 0 || q.cuffed || q.fight > 0) continue;
      if (Math.hypot(q.x - x, q.z - z) < r) { q.flee = rand(6, 10); q.fleeFrom = G.player; if (q.beggar) q.anim = 'walk'; }
    }
  }

  // ---------- эффекты ----------
  shotFx(ped, end, k = 'pistol') {
    const W = WEAPONS[k] || WEAPONS.pistol;
    const d = Math.hypot(ped.x - G.player.x, ped.z - G.player.z);
    if (d > 160) return;
    if (W.stun) sfx.punch?.(); else sfx.shot?.(k, d > 50, ped === G.player ? null : ped);
    if (ped !== G.player) ped.h.recoil = 1;
    if (W.prop === 'shotgun') ped.h.pump = 1;
    const fx = Math.sin(ped.ry), fz = Math.cos(ped.ry);
    const m = W.muzzle || 0.75;
    const from = new THREE.Vector3(ped.x + fx * m - fz * 0.15, (ped.y || 0) + 1.42, ped.z + fz * m + fx * 0.15);
    // вспышка — у дула той модели, что в руке
    const gunObj = ped.h.prop;
    if (gunObj && ped.anim === 'aim' && ped.group.visible) {
      if (gunObj.userData.mz == null) muzzle(gunObj);
      ped.group.updateWorldMatrix(true, true);
      const tip = gunObj.localToWorld(new THREE.Vector3(0, gunObj.userData.my, gunObj.userData.mz));
      if (Math.hypot(tip.x - ped.x, tip.z - ped.z) < 2) from.copy(tip);
    }
    if (!W.stun) {
      const flash = new THREE.Mesh(FLASH_GEO, FLASH_MAT);
      flash.position.copy(from);
      flash.scale.setScalar(W.prop === 'shotgun' ? 1.8 : W.prop === 'rifle' ? 1.3 : 1);
      flash.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      G.scene.add(flash);
      // Гильза — небольшой временный визуальный эффект с гравитацией.
      const shell = new THREE.Mesh(SHELL_GEO, SHELL_MAT);
      shell.position.set(ped.x + fx * 0.55 - fz * 0.2, (ped.y || 0) + 1.4, ped.z + fz * 0.55 + fx * 0.2);
      G.scene.add(shell);
      this.fx.push({ o: shell, t: 0.6, shared: true, v: new THREE.Vector3(-fz * rand(1.2, 2), rand(1.5, 2.5), fx * rand(1.2, 2)) });
      this.fx.push({ o: flash, t: 0.05, shared: true });
    }
    const to = end || from.clone().add(new THREE.Vector3(fx * W.range, 0, fz * W.range));
    const g = new THREE.BufferGeometry().setFromPoints([from, to]);
    const line = new THREE.Line(g, W.stun ? TASER_MAT : TRACER_MAT);
    G.scene.add(line);
    this.fx.push({ o: line, t: W.stun ? 0.25 : 0.06 });
  }

  blood(t) {
    const m = new THREE.Mesh(FLASH_GEO, BLOOD_MAT);
    m.position.set(t.x, (t.y || 0) + 1.25, t.z);
    m.scale.setScalar(1.4);
    G.scene.add(m);
    this.fx.push({ o: m, t: 0.12, shared: true });
  }

  hitMark(head) {
    sfx.punch?.();
    const x = $('xhair');
    if (!x) return;
    x.classList.remove('hit', 'head'); void x.offsetWidth;
    x.classList.add(head ? 'head' : 'hit');
    if (head) notify('В голову!', 'ok', 1000);
  }

  // ---------- полиция открывает огонь (3+ звезды) ----------
  // вызывается из Police.chase; true — офицер стоит и стреляет
  copShoot(c, dt, d, W) {
    const pl = G.player;
    const armed = W >= 3 && d < 30 && d > 3.5 && !this.gp.dead && !this.gp.arrested;
    c.gunPhase = (c.gunPhase ?? rand(0.5, 1.5)) - dt;
    if (!armed) { if (c.anim === 'aim') c.anim = 'walk'; return false; }
    // чередование: 2.5 c стрельбы, 2 c перебежки
    if (c.gunPhase <= 0) { c.aiming = !c.aiming; c.gunPhase = c.aiming ? rand(2, 3) : rand(1.5, 2.5); }
    if (!c.aiming) { if (c.anim === 'aim') c.anim = 'walk'; return false; }
    c.anim = 'aim';
    c.h.weapon = c.swat ? 'rifle' : 'pistol';
    c.speed = 0;
    c.fireT = (c.fireT ?? rand(0.4, 0.9)) - dt;
    if (c.fireT > 0) return true;
    c.fireT = c.swat ? rand(0.35, 0.6) : rand(0.8, 1.4);
    const see = lineOfSight(c.x, c.z, pl.x, pl.z, c.y, pl.y);
    if (!see) { c.aiming = false; c.gunPhase = rand(1.5, 2.5); return false; }
    const hit = Math.random() < clamp(0.55 - d * 0.012 - (pl.speed > 3 ? 0.15 : 0) - (pl.vehicle ? 0.2 : 0), 0.12, 0.5);
    this.shotFx(c, hit ? new THREE.Vector3(pl.x, (pl.y || 0) + 1.3, pl.z) : null, c.swat ? 'rifle' : 'pistol');
    if (hit) {
      pl.hurt(c.swat ? randi(8, 13) : randi(6, 10), 'В вас стреляет полиция!');
      this.flash();
    }
    return true;
  }

  flash() {
    const f = $('duel-flash');
    if (!f) return;
    f.classList.remove('on'); void f.offsetWidth; f.classList.add('on');
  }

  // ---------- сеть ----------
  onNet(m) {
    const pl = G.player;
    switch (m.a) {
      case 'fire': {
        const r = G.remotes.get(m.id);
        if (!r) return;
        let end = null;
        const tgt = m.to === G.playerId ? pl : G.remotes.get(m.to);
        if (tgt && m.hit) end = new THREE.Vector3(tgt.x, (tgt.y || 0) + 1.3, tgt.z);
        this.shotFx(r, end, WEAPONS[m.w] ? m.w : 'pistol');
        if (!m.hit) this.scare(r.x, r.z, 20);
        break;
      }
      case 'boom': { const W = WEAPONS[m.w]; if (W?.boom) this.blast(new THREE.Vector3(Number(m.x) || 0, Number(m.y) || 0, Number(m.z) || 0), W, m.w, false); break; }
      case 'hurt':
        if (m.stun) {
          chat.addLine(`${m.name}[${m.from}] применил к вам электрошокер`, '#ff8787');
          pl.anim = 'lie'; pl.busy = Math.min(5, Number(m.stun) || 3);
          setTimeout(() => { if (pl.anim === 'lie' && !this.gp.dead) pl.anim = 'walk'; }, pl.busy * 1000);
          this.flash();
          break;
        }
        pl.hurt(clamp(Number(m.dmg) || 0, 0, 100), WEAPONS[m.w]?.boom ? 'Взрыв' : `В вас стреляет ${m.name}[${m.from}]`);
        sfx.punch?.();
        this.flash();
        break;
      case 'hitok':
        this.hitMark(!!m.head);
        if (!m.lawful) {
          const r = G.remotes.get(m.to);
          if (r && !this.lawOnDuty) G.crime?.witnessed(m.hp <= 0 ? 'Убийство' : 'Вооружённое нападение', m.hp <= 0 ? 3 : 2, 0.8);
          else if (r && this.lawOnDuty && !(r.wanted > 0)) G.crime?.commit('Превышение полномочий: стрельба', 2);
        }
        break;
      case 'deny':
        if (m.why) notify(m.why, 'err', 1500);
        break;
    }
  }

  // ---------- склады оружия организаций ----------
  armory(f = this.p.faction) {
    const p = this.p, F = FACTIONS[f];
    if (!F || p.faction !== f) { notify('Склад только для членов организации', 'err'); return; }
    const list = ARMORY[f] || (isGang(f) ? ARMORY.gang : null);
    if (!list) { notify('В этой организации нет склада оружия', 'err'); return; }
    const free = list.every((x) => !x[2]);
    if (free && p.duty === false) { notify('Сначала наденьте форму (раздевалка)', 'err'); return; }
    const rank = p.frank || 1;
    const items = [];
    for (const [k, r, price] of list) {
      const W = WEAPONS[k], have = this.owns(k);
      if (rank < r) { items.push({ label: `${W.icon} ${W.name}`, right: `с ${r} ранга`, color: '#868e96', k, lock: true }); continue; }
      if (W.type === 'melee') items.push({ label: `${W.icon} ${W.name}`, right: have ? 'есть' : price ? fmtMoney(price) : 'выдать', k, price, buy: !have });
      else {
        items.push({ label: `${W.icon} ${W.name}${have ? ` (${p.weapons[k]} пт.)` : ''}`, right: have ? (price ? `патроны ${fmtMoney(W.packPrice)}` : 'патроны') : price ? fmtMoney(price) : 'выдать', k, price, buy: !have });
      }
    }
    if (free) items.push({ label: 'Сдать служебное оружие', a: 'return', color: '#ffa94d' });
    dialog({ title: `Склад оружия · ${F.name}`, text: free ? `Служебное оружие выдаётся бесплатно по рангу (ваш ранг: ${rank}).` : `Оружие для своих. Ранг: ${rank}. Наличные: ${fmtMoney(p.cash)}`, items }).then((r) => {
      if (!r.ok || !r.item) return;
      const it = r.item;
      if (it.a === 'return') {
        for (const [k] of list) if (this.owns(k)) this.take(k);
        chat.me(p.name, 'сдал служебное оружие на склад');
        this.gp.save();
        return;
      }
      if (it.lock) { notify('Недостаточно высокий ранг', 'err'); return; }
      const W = WEAPONS[it.k];
      const ammo = W.type === 'gun' ? (W.pack || W.mag * 3) : 0;
      if (it.buy) {
        if (it.price && !this.gp.spend(it.price)) return;
        this.give(it.k, W.type === 'gun' ? W.mag + ammo : 1);
        chat.me(p.name, `${it.price ? 'купил' : 'получил'} на складе: ${W.name.toLowerCase()}`);
        if (!this.cur) this.equip(it.k);
      } else if (W.type === 'gun') {
        if (!it.price && p.weapons[it.k] >= W.mag * 5) { notify('Патронов достаточно', 'info'); return; }
        if (it.price && !this.gp.spend(W.packPrice)) return;
        this.give(it.k, ammo);
      }
      setTimeout(() => this.armory(f), 50);
    });
  }

  // ---------- лицензия на оружие ----------
  licenseMenu() {
    const p = this.p;
    if (p.licenses?.gun) { msgBox('Лицензия на оружие', 'У вас уже есть лицензия на оружие.\nПоказать документы: /lic [id]'); return; }
    confirmBox('Лицензия на оружие', `Разрешение на хранение и ношение гражданского оружия (пистолет, дробовик).\n\nТребования:\n• ${LICENSE_LEVEL} уровень\n• Не находиться в розыске\n\nСтоимость: ${fmtMoney(LICENSE_PRICE)}`, 'Оформить', 'Отмена').then((ok) => {
      if (!ok) return;
      if ((p.level || 1) < LICENSE_LEVEL) { notify(`Лицензия выдаётся с ${LICENSE_LEVEL} уровня`, 'err'); return; }
      if ((G.crime?.wanted || 0) > 0) { notify('Вы в розыске — в лицензии отказано', 'err'); return; }
      if (!this.gp.spend(LICENSE_PRICE)) return;
      p.licenses = { ...(p.licenses || {}), gun: true };
      chat.sys('Вы получили лицензию на оружие! Оружейный магазин отмечен на карте.');
      sfx.levelup?.();
      const s = this.shopPoi;
      if (s) G.waypoint = { x: s.x, z: s.z };
      this.gp.save();
    });
  }

  // ---------- оружейный магазин ----------
  setupShop() {
    const w = G.world;
    let poi = w.pois.find((x) => x.type === 'gunshop');
    if (!poi) {
      const shops = w.pois.filter((x) => x.type === 'shop');
      const base = shops[1] || shops[0] || w.pois.find((x) => x.type === 'police') || w.spawn;
      let spot = null;
      for (const [ox, oz] of [[-7, 0], [7, 0], [-11, 0], [11, 0], [0, 4], [-7, 3], [7, 3]]) {
        const x = base.x + ox, z = base.z + oz;
        if (!w.collide(x, z, 0.8).hit) { spot = { x, z }; break; }
      }
      spot = spot || { x: base.x + 4, z: base.z + 2 };
      poi = { type: 'gunshop', name: 'Оружейный магазин', x: spot.x, z: spot.z, color: '#e8590c', icon: '🔫' };
      w.pois.push(poi);
    }
    this.shopPoi = poi;
    for (const q of w.pois.filter((x) => x.type === 'gunshop')) {
      this.gp.points.push({ x: q.x, z: q.z, y: q.y, r: 2.2, label: 'Оружейный магазин', fn: () => this.gunShop(), type: 'gunshop', poi: q });
      const m = makeMarker('#e8590c', 1);
      m.position.set(q.x, w.groundY(q.x, q.z) + 0.6, q.z);
      this.gp.markers.push(m);
    }
  }

  gunShop() {
    const p = this.p;
    const items = [];
    for (const [k, price, lic] of GUNSHOP) {
      const W = WEAPONS[k], have = this.owns(k);
      items.push({ label: `${W.icon} ${W.name}${have && W.type === 'gun' ? ` (${p.weapons[k]} пт.)` : ''}`, right: have ? (W.type === 'gun' ? `патроны ${fmtMoney(W.packPrice)}` : 'есть') : fmtMoney(price) + (lic ? ' · лиц.' : ''), k, price, lic, buy: !have });
    }
    for (const k of ORDER) if (this.owns(k) && WEAPONS[k].packPrice && !GUNSHOP.some((g) => g[0] === k)) items.push({ label: `${WEAPONS[k].icon} Патроны: ${WEAPONS[k].name}`, right: fmtMoney(WEAPONS[k].packPrice), k, lic: true, ammoOnly: true });
    if (!p.licenses?.gun) items.push({ label: 'Как получить лицензию на оружие?', a: 'lic', color: '#ffd43b' });
    dialog({ title: 'Оружейный магазин «Калибр»', text: `Лицензия на оружие: ${p.licenses?.gun ? 'есть' : 'нет'} · Наличные: ${fmtMoney(p.cash)}`, items }).then((r) => {
      if (!r.ok || !r.item) return;
      const it = r.item;
      if (it.a === 'lic') { msgBox('Лицензия на оружие', `Оформляется в полицейском участке или мэрии: ${fmtMoney(LICENSE_PRICE)}, с ${LICENSE_LEVEL} уровня.\nБез лицензии продаётся только бита.\n\nОружие без лицензии — статья! Полиция изымет его при обыске (/frisk).`); return; }
      if (it.lic && !p.licenses?.gun) { notify('Нужна лицензия на оружие (полиция или мэрия)', 'err'); return; }
      if ((G.crime?.wanted || 0) > 0) { notify('Продавец: «Вы в розыске. Уходите!»', 'err'); return; }
      const W = WEAPONS[it.k];
      if (it.buy) {
        if (!this.gp.spend(it.price)) return;
        this.give(it.k, W.type === 'gun' ? W.mag + (W.pack || 0) : 1);
        chat.me(p.name, `купил ${W.name.toLowerCase()}`);
        if (!this.cur) this.equip(it.k);
      } else if (W.type === 'gun') {
        if (!this.gp.spend(W.packPrice)) return;
        this.give(it.k, W.pack);
      }
      setTimeout(() => this.gunShop(), 50);
    });
  }

  // ---------- изъятие ----------
  illegalList() { return ORDER.filter((k) => this.owns(k) && !this.legal(k)); }
  confiscate(by, all = false) {
    const list = all ? ORDER.filter((k) => this.owns(k) && WEAPONS[k].type === 'gun') : this.illegalList();
    if (!list.length) return [];
    for (const k of list) this.take(k);
    chat.addLine(`${by || 'Полиция'} изъял у вас: ${list.map((k) => WEAPONS[k].name).join(', ')}`, '#ff8787');
    this.gp.save();
    return list;
  }

  // ---------- кадр ----------
  update(dt) {
    this.flyShots(dt);
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const f = this.fx[i];
      f.t -= dt;
      if (f.v) { f.v.y -= 9.8 * dt; f.o.position.addScaledVector(f.v, dt); f.o.rotation.x += dt * 14; }
      if (f.t <= 0) { G.scene.remove(f.o); if (!f.shared) f.o.geometry.dispose(); this.fx.splice(i, 1); }
    }
    const pl = G.player, gp = this.gp, p = this.p;
    if (!pl) return;
    this.cd = Math.max(0, this.cd - dt);
    this.discCd = Math.max(0, this.discCd - dt);
    // служебное оружие полиции — только у сотрудников
    if (!isLaw(p.faction)) for (const k of ['taser']) if (this.owns(k)) this.take(k);
    // при аресте изымают незаконное оружие
    if (gp.arrested && !this.wasArrested) this.confiscate('Офицер');
    this.wasArrested = gp.arrested;
    // предметы в руках сетевых игроков
    for (const r of G.remotes.values()) {
      const W = WEAPONS[r.wp];
      r.h.gunSkin = W ? [W.prop, r.wp] : null;
      r.h.weapon = W && W.type === 'gun' ? W.prop : null;
      r.h.userProp = W && !r.car ? W.prop : null;
    }
    const duel = G.duel?.active;
    pl.h.aimPitch = this.aiming ? pl.h.aimPitch : (pl.h.aimPitch || 0) * Math.max(0, 1 - dt * 8);
    const k = this.cur, W = WEAPONS[k];
    if (duel) {
      this.endAim(); input.armed = false;
      pl.h.weapon = 'pistol'; pl.h.userProp = null;
      this.hud.classList.add('hidden');
      return;
    }
    const onFoot = !pl.vehicle && !gp.dead;
    pl.h.gunSkin = W ? [W.prop, k] : null;
    pl.h.weapon = W?.type === 'gun' ? W.prop : null;
    pl.h.userProp = W && onFoot && pl.anim !== 'cuffed' && !pl.carry ? W.prop : null;
    const gun = !!W && W.type === 'gun' && onFoot && pl.anim !== 'cuffed';
    $('btn-fire')?.classList.toggle('hidden', !gun);
    $('btn-aim')?.classList.toggle('hidden', !gun);
    input.armed = gun;
    if (!gun && input.aimBtn) { input.aimBtn = false; $('btn-aim')?.classList.remove('on', 'pressed'); }
    const want = gun && input.enabled && !!(input.aimBtn || input.aimMouse || input.keys.has('KeyZ')) && this.canShoot();
    if (want) this.aimMode(dt, W, k); else this.endAim();
    $('xhair')?.classList.toggle('hidden', !gun || !(this.aimT > 0));
    $('xhair')?.classList.toggle('scope', want);
    // перезарядка
    if (this.reloadT > 0) {
      this.reloadT -= dt;
      // поза перезарядки (models.js): держим стойку, прогресс 0..1
      pl.h.reloadP = clamp(1 - this.reloadT / W.reload, 0, 1);
      if (this.canShoot()) { this.aimT = Math.max(this.aimT, 0.35); pl.anim = 'aim'; }
      if (!this.clickDone && pl.h.reloadP > 0.6) { this.clickDone = true; sfx.click?.(); }
      if (this.reloadT <= 0) { this.reloadT = 0; pl.h.reloadP = -1; if (k) this.loaded[k] = Math.min(W.mag, p.weapons[k] || 0); }
    } else pl.h.reloadP = -1;
    // HUD патронов
    if (gun) {
      const mag = this.loaded[k] ?? 0, total = p.weapons[k] || 0;
      const txt = `${W.icon} ${W.name}|${this.reloadT > 0 ? 'Перезарядка' : `${mag} / ${Math.max(0, total - mag)}`}`;
      if (this.hudTxt !== txt) { this.hudTxt = txt; const [a, b] = txt.split('|'); this.hud.innerHTML = ''; this.hud.append(a); const bb = document.createElement('b'); bb.textContent = b; this.hud.appendChild(bb); }
      this.hud.classList.toggle('reload', this.reloadT > 0);
      this.hud.classList.remove('hidden');
    } else this.hud.classList.add('hidden');
    if (!gun) {
      this.trigger = false;
      if (pl.anim === 'aim') pl.anim = 'walk';
      this.aimT = 0;
      return;
    }
    // автоматический огонь: удержание кнопки или X
    const held = this.trigger || (input.fireMouse && this.aiming) || (input.enabled && input.keys.has('KeyX'));
    if (held) {
      this.aimT = Math.max(this.aimT, 0.4);
      if (W.auto || this.trigger || input.fireMouse) this.shoot();
    }
    // прицеливание: корпус смотрит туда же, куда камера; мягкое автонаведение
    if (this.aimT > 0) {
      this.aimT -= dt;
      if (this.canShoot() && !this.aiming) {
        pl.anim = 'aim';
        const t = this.findTarget(W);
        if (t && pl.lastCamInput > 0.25) {
          const want = Math.atan2(-(t.x - pl.x), -(t.z - pl.z));
          let dy = want - pl.camYaw;
          dy = Math.atan2(Math.sin(dy), Math.cos(dy));
          if (Math.abs(dy) < 0.3) pl.camYaw += dy * Math.min(1, dt * 3);
        }
        pl.ry = pl.camYaw + Math.PI;
        pl.group.rotation.y = pl.ry;
      }
      if (this.aimT <= 0 && pl.anim === 'aim') pl.anim = 'walk';
    }
  }

  commands() {
    return {
      gun: () => this.wheel(),
      weapons: () => this.wheel(),
      reload: () => this.reload(),
      holster: () => this.equip(''),
      armory: () => this.armory(),
      gunlic: () => notify('Лицензия на оружие — в полицейском участке или мэрии', 'info'),
    };
  }
}

export const weaponName = (k) => WEAPONS[k]?.name || k;
export { ORDER as WEAPON_ORDER, LICENSE_PRICE };
