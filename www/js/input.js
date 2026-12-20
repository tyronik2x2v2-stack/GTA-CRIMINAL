// Ввод: сенсорный джойстик, свайп камеры, кнопки и клавиатура.
import { G, clamp } from './state.js';

export const input = {
  mx: 0, my: 0,          // движение (-1..1), my>0 = вперёд
  camDX: 0, camDY: 0,    // накопленное смещение камеры
  run: false,
  jump: false,
  brake: false,
  keys: new Set(),
  handlers: {},           // action -> fn
  enabled: true,
};

export function on(action, fn) { input.handlers[action] = fn; }
function fire(action) { if (!input.enabled) return; input.onAny?.(action); if (input.handlers[action]) input.handlers[action](); }

export function initInput(root) {
  const isPC = !!window.vxPC;
  if (isPC) document.documentElement.classList.add('vx-pc');
  const joy = root.querySelector('#joystick');
  const knob = root.querySelector('#joy-knob');
  let joyId = null, joyCx = 0, joyCy = 0, joyR = 60;
  let camId = null, camX = 0, camY = 0;

  const setJoy = (x, y) => {
    let dx = x - joyCx, dy = y - joyCy;
    const d = Math.hypot(dx, dy);
    if (d > joyR) { dx = (dx / d) * joyR; dy = (dy / d) * joyR; }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    input.mx = dx / joyR;
    input.my = -dy / joyR;
  };

  const area = root.querySelector('#touch-area');
  let joyPrev = null;
  const lockMouse = () => {
    if (!isPC || document.pointerLockElement === area || !area?.requestPointerLock) return;
    try {
      const result = area.requestPointerLock();
      result?.catch?.(() => {});
    } catch {}
  };
  if (isPC) {
    document.addEventListener('pointerlockchange', () => {
      document.documentElement.classList.toggle('vx-mouse-locked', document.pointerLockElement === area);
    });
  }
  // Зона джойстика: по умолчанию — левые 42% экрана; если игрок передвинул джойстик
  // в «Расположении кнопок» — область вокруг его нового места.
  const joyZone = (rect) => {
    const W = window.innerWidth, H = window.innerHeight;
    if (!joy.dataset.lay) return { l: 10, r: W * 0.42, t: 60, b: H - 10 };
    const pad = Math.max(rect.width * 0.6, 60);
    return { l: Math.max(0, rect.left - pad), r: Math.min(W, rect.right + pad), t: Math.max(0, rect.top - pad), b: Math.min(H, rect.bottom + pad) };
  };
  const inZone = (z, x, y) => x >= z.l && x <= z.r && y >= z.t && y <= z.b;
  // долгое нажатие на человека — меню взаимодействия
  let lp = null;
  input.longPressMs = 450;
  const lpCancel = () => { if (lp) { clearTimeout(lp.h); lp = null; input.onPressEnd?.(); } };
  const lpStart = (x, y) => {
    lpCancel();
    if (!input.enabled) return;
    lp = { x, y, h: setTimeout(() => { const q = lp; lp = null; input.onPressEnd?.(); if (q && input.enabled) input.onLongPress?.(q.x, q.y); }, input.longPressMs) };
    setTimeout(() => { if (lp) input.onPressStart?.(x, y); }, 120);
  };
  area.addEventListener('touchstart', (e) => {
    for (const t of e.changedTouches) {
      const rect = joy.getBoundingClientRect();
      const zone = joyZone(rect);
      if (joyId === null && (joy.dataset.lay ? inZone(zone, t.clientX, t.clientY) : t.clientX < zone.r)) {
        joyId = t.identifier;
        joyR = rect.width * 0.42;
        joyPrev = { left: joy.style.left, top: joy.style.top, bottom: joy.style.bottom, translate: joy.style.translate };
        // плавающий джойстик: центр там, где коснулись (в пределах зоны)
        const hw = rect.width / 2, hh = rect.height / 2;
        const cx = zone.r - zone.l > rect.width ? clamp(t.clientX, zone.l + hw, zone.r - hw) : (zone.l + zone.r) / 2;
        const cy = zone.b - zone.t > rect.height ? clamp(t.clientY, zone.t + hh, zone.b - hh) : (zone.t + zone.b) / 2;
        // offsetWidth — размер без масштаба (scale из раскладки масштабирует вокруг центра)
        joy.style.translate = 'none';
        joy.style.left = cx - joy.offsetWidth / 2 + 'px';
        joy.style.top = cy - joy.offsetHeight / 2 + 'px';
        joy.style.bottom = 'auto';
        const r2 = joy.getBoundingClientRect();
        joyCx = r2.left + r2.width / 2; joyCy = r2.top + r2.height / 2;
        joy.classList.add('active');
        setJoy(t.clientX, t.clientY);
      } else if (camId === null) {
        camId = t.identifier; camX = t.clientX; camY = t.clientY;
        lpStart(t.clientX, t.clientY);
      }
    }
    e.preventDefault();
  }, { passive: false });
  area.addEventListener('touchmove', (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === joyId) setJoy(t.clientX, t.clientY);
      else if (t.identifier === camId) {
        if (lp && Math.hypot(t.clientX - lp.x, t.clientY - lp.y) > 14) lpCancel();
        input.camDX += t.clientX - camX; input.camDY += t.clientY - camY;
        camX = t.clientX; camY = t.clientY;
      }
    }
    e.preventDefault();
  }, { passive: false });
  const end = (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === joyId) {
        joyId = null; input.mx = input.my = 0;
        knob.style.transform = '';
        joy.classList.remove('active');
        if (joyPrev) Object.assign(joy.style, joyPrev);
        joyPrev = null;
      } else if (t.identifier === camId) { camId = null; lpCancel(); }
    }
  };
  area.addEventListener('touchend', end);
  area.addEventListener('touchcancel', end);

  // Мышь (ПК): перетаскивание камеры
  let mouseDown = false;
  area.addEventListener('mousedown', (e) => {
    if (isPC) {
      // Одного щелчка по игровому полю достаточно: дальше камера следует за движением мыши без зажатия кнопки.
      if (e.button === 0 && !e.target.closest?.('button,input,textarea,select,a,[role="button"]')) lockMouse();
      return;
    }
    mouseDown = true; camX = e.clientX; camY = e.clientY;
  });
  window.addEventListener('mouseup', () => { mouseDown = false; });
  window.addEventListener('mousemove', (e) => {
    if (document.pointerLockElement) { input.camDX += e.movementX; input.camDY += e.movementY; return; }
    if (!mouseDown) return;
    input.camDX += e.clientX - camX; input.camDY += e.clientY - camY;
    camX = e.clientX; camY = e.clientY;
  });
  // ПК: правая кнопка мыши по человеку (кроме кнопок и окон интерфейса)
  window.addEventListener('contextmenu', (e) => {
    if (e.target.closest?.('input,textarea,#phone,#dialog-layer,#ia,#wpn-wheel,#bigmap,#menu,#auth,#pause')) return;
    e.preventDefault();
    if (input.enabled && !e.target.closest?.('button,.cb')) input.onLongPress?.(e.clientX, e.clientY);
  });
  area.addEventListener('wheel', (e) => { input.zoom = (input.zoom || 0) + Math.sign(e.deltaY); }, { passive: true });

  // Кнопки
  root.querySelectorAll('[data-act],[data-hold]').forEach((b) => {
    const act = b.dataset.act;
    const hold = b.dataset.hold;
    let t0 = 0, wasOn = false, down = false;
    const start = (e) => {
      e.preventDefault(); e.stopPropagation();
      if (down) return;
      down = true; t0 = performance.now();
      b.classList.add('pressed');
      if (hold) { wasOn = !!input[hold]; input[hold] = true; } else fire(act);
      if (G.settings?.vibration && navigator.vibrate) navigator.vibrate(8);
    };
    // удержание — пока держишь; короткий тап — включить/выключить (как переключатель)
    const stop = () => {
      if (!down) return;
      down = false;
      if (!hold) { b.classList.remove('pressed'); return; }
      const tap = performance.now() - t0 < 250;
      input[hold] = tap ? !wasOn : false;
      b.classList.toggle('pressed', !!input[hold] && hold !== 'runBtn');
      b.classList.toggle('on', !!input[hold]);
    };
    b.addEventListener('touchstart', start, { passive: false });
    b.addEventListener('touchend', stop);
    b.addEventListener('touchcancel', stop);
    b.addEventListener('mousedown', start);
    b.addEventListener('mouseup', stop);
    b.addEventListener('mouseleave', stop);
  });

  // Клавиатура
  window.addEventListener('keydown', (e) => {
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
    if (document.activeElement && ['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;
    const k = e.code;
    input.keys.add(k);
    if (isPC && ['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','ShiftLeft','ShiftRight','Space'].includes(k)) e.preventDefault();
    const map = { KeyF: 'enter', KeyE: 'action', KeyT: 'chat', Enter: 'chat', KeyM: 'map', KeyP: 'phone', KeyH: 'horn', KeyL: 'lock', KeyN: 'engine', Escape: 'menu', KeyI: 'inventory', KeyY: 'yes', KeyQ: 'punch', KeyB: 'anim', KeyG: 'interact', KeyV: 'camera', KeyX: 'fire', KeyR: 'reload' };
    if (k === 'Slash') { fire('chatSlash'); e.preventDefault(); return; }
    if (map[k]) { fire(map[k]); e.preventDefault(); }
    if (k === 'Space') input.jump = true;
  });
  window.addEventListener('keyup', (e) => {
    input.keys.delete(e.code);
  });
  window.addEventListener('blur', () => input.keys.clear());
}

// Сводный ввод с клавиатуры поверх джойстика
export function readMove() {
  const k = input.keys;
  let mx = input.mx, my = input.my, run = !!input.runBtn;
  if (k.size) {
    const kx = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const ky = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    if (kx || ky) { mx = kx; my = ky; }
    if (k.has('ShiftLeft') || k.has('ShiftRight')) run = true;
  }
  return { mx, my, run, brake: input.brake || k.has('Space') };
}

export function consumeCam() {
  const dx = input.camDX, dy = input.camDY;
  input.camDX = input.camDY = 0;
  const z = input.zoom || 0; input.zoom = 0;
  return [dx, dy, z];
}
