// Ввод: сенсорный джойстик, свайп камеры, кнопки и клавиатура.
import { G, clamp } from './state.js';

export const input = {
  mx: 0, my: 0,          // движение (-1..1), my>0 = вперёд
  camDX: 0, camDY: 0,    // накопленное смещение камеры
  run: false,
  jump: false,
  brake: false,
  handbrake: false,
  keys: new Set(),
  handlers: {},           // action -> fn
  enabled: true,
};

export function on(action, fn) { input.handlers[action] = fn; }
function fire(action) { if (!input.enabled) return; input.onAny?.(action); if (input.handlers[action]) input.handlers[action](); }

export function initInput(root) {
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
      if (joyId === null && !input.noStick && (joy.dataset.lay ? inZone(zone, t.clientX, t.clientY) : t.clientX < zone.r)) {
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
  // с оружием в руках: правая кнопка — прицел, левая вместе с ней — огонь
  area.addEventListener('mousedown', (e) => { if (input.armed && e.button === 2) input.aimMouse = true; if (e.button === 0 && input.aimMouse) input.fireMouse = true; mouseDown = true; camX = e.clientX; camY = e.clientY; });
  window.addEventListener('mouseup', (e) => { if (e.button === 2) input.aimMouse = false; if (e.button === 0) input.fireMouse = false; mouseDown = e.buttons > 0; });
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
    if (input.enabled && !input.armed && !e.target.closest?.('button,.cb')) input.onLongPress?.(e.clientX, e.clientY);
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
      down = true; t0 = e.timeStamp; // время самого касания: на медленном телефоне обработчик опаздывает
      b.classList.add('pressed');
      if (hold) { wasOn = !!input[hold]; input[hold] = true; } else fire(act);
      if (G.settings?.vibration && navigator.vibrate) navigator.vibrate(8);
    };
    // удержание — пока держишь; короткий тап — включить/выключить (как переключатель)
    const stop = (e) => {
      if (!down) return;
      down = false;
      if (!hold) { b.classList.remove('pressed'); return; }
      const tap = e.timeStamp - t0 < 250;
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

  // Педали, руль и ▲▼: работают, только пока палец на них; палец можно вести с одной кнопки пары на другую
  const pads = [...root.querySelectorAll('[data-press]')], held = new Map();
  const press = () => {
    const now = new Set(held.values());
    for (const b of pads) {
      const on = now.has(b); if (on === !!input[b.dataset.press]) continue;
      input[b.dataset.press] = on; b.classList.toggle('pressed', on);
      if (on && G.settings?.vibration && navigator.vibrate) navigator.vibrate(8);
    }
  };
  const padAt = (b, x, y) => {
    if (!b.dataset.grp) return b;
    let best = b, bd = 1e9;
    for (const o of pads) if (o.dataset.grp === b.dataset.grp) { const r = o.getBoundingClientRect(); if (!r.width) continue; const d = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom)); if (d < bd) { bd = d; best = o; } }
    return best;
  };
  for (const b of pads) {
    b.addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); if (!input.enabled) return; for (const t of e.changedTouches) held.set(t.identifier, b); press(); }, { passive: false });
    b.addEventListener('touchmove', (e) => { e.preventDefault(); for (const t of e.changedTouches) if (held.has(t.identifier)) held.set(t.identifier, padAt(b, t.clientX, t.clientY)); press(); }, { passive: false });
    const up = (e) => { for (const t of e.changedTouches) held.delete(t.identifier); press(); };
    b.addEventListener('touchend', up); b.addEventListener('touchcancel', up);
    b.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); if (input.enabled) { held.set('mouse', b); press(); } });
  }
  window.addEventListener('mouseup', () => { if (held.delete('mouse')) press(); });
  // вышел из машины, открыл меню — всё отпущено
  input.release = () => { held.clear(); press(); for (const b of pads) { input[b.dataset.press] = false; b.classList.remove('pressed'); } };
  document.addEventListener('visibilitychange', () => { if (document.hidden) input.release(); });

  // Клавиатура
  window.addEventListener('keydown', (e) => {
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
    if (document.activeElement && ['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;
    const k = e.code;
    input.keys.add(k);
    const map = { KeyF: 'enter', KeyE: 'action', KeyT: 'chat', Enter: 'chat', KeyM: 'map', KeyP: 'phone', KeyH: 'horn', KeyL: 'lock', KeyN: 'engine', Escape: 'menu', KeyI: 'inventory', KeyY: 'yes', KeyQ: 'punch', KeyB: 'quick', KeyU: 'city', KeyG: 'interact', KeyV: 'camera', KeyX: 'fire', KeyR: 'reload', KeyC: 'handbrake' };
    if (k === 'Slash') { fire('chatSlash'); e.preventDefault(); return; }
    if (map[k]) { fire(map[k]); e.preventDefault(); }
    if (k === 'Space') input.jump = true;
  });
  window.addEventListener('keyup', (e) => {
    input.keys.delete(e.code);
  });
  window.addEventListener('blur', () => { input.release(); input.keys.clear(); input.aimMouse = input.fireMouse = false; });
}

// Сводный ввод с клавиатуры поверх джойстика
export function readMove() {
  const k = input.keys;
  let mx = input.mx, my = input.my, run = !!input.runBtn;
  if (input.driving) { // педали и стрелки руля важнее джойстика; педаль назад на ходу тормозит, с места — задний ход
    if (input.gas || input.back) my = input.gas ? 1 : -1;
    if (input.left || input.right) mx = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  }
  if (k.size) {
    const kx = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const ky = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    if (kx || ky) { mx = kx; my = ky; }
    if (k.has('ShiftLeft') || k.has('ShiftRight')) run = true;
  }
  return { mx, my, run, brake: input.brake || k.has('Space'), handbrake: input.handbrake || k.has('KeyC') };
}

// Вертолёт и самолёт: газ/высота, наклон носа, крен. На клавиатуре как в GTA: W/S — вверх и вниз, стрелки — нос, A/D — поворот
export function readFly() {
  const k = input.keys, has = (...c) => c.some((x) => k.has(x));
  let lift = (input.flyUp ? 1 : 0) - (input.flyDown ? 1 : 0), pitch = input.my, roll = input.mx;
  if (has('KeyW', 'Space', 'PageUp')) lift = 1; else if (has('KeyS', 'KeyC', 'PageDown')) lift = -1;
  if (has('ArrowUp', 'Numpad8')) pitch = 1; else if (has('ArrowDown', 'Numpad2', 'Numpad5')) pitch = -1;
  if (has('KeyA', 'ArrowLeft', 'Numpad4')) roll = -1; else if (has('KeyD', 'ArrowRight', 'Numpad6')) roll = 1;
  return { lift, pitch, roll };
}

export function consumeCam() {
  const dx = input.camDX, dy = input.camDY;
  input.camDX = input.camDY = 0;
  const z = input.zoom || 0; input.zoom = 0;
  return [dx, dy, z];
}
