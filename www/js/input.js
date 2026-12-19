// Ввод: сенсорный джойстик, свайп камеры, кнопки, клавиатура и мышь (ПК).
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
  locked: false,          // мышь захвачена (pointer lock)
  onStateChange: null,    // колбэк при смене enabled / захвата мыши
};

// ---------- Режим управления: ПК или сенсор ----------
export function isPC() {
  const mode = G.settings?.controlsMode || 'auto';
  if (mode === 'pc') return true;
  if (mode === 'touch') return false;
  if (typeof window !== 'undefined' && window.crpDesktop) return true;
  return !!(window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches);
}

export function applyControlMode() {
  const pc = isPC();
  document.documentElement.classList.toggle('pc', pc);
  document.documentElement.classList.toggle('touch', !pc);
  if (!pc && document.pointerLockElement) document.exitPointerLock?.();
  return pc;
}

// Блокировка ввода (диалоги, телефон, чат) автоматически отпускает мышь,
// чтобы можно было пользоваться курсором.
let _enabled = true;
Object.defineProperty(input, 'enabled', {
  get: () => _enabled,
  set: (v) => {
    v = !!v;
    if (v === _enabled) return;
    _enabled = v;
    if (!v) {
      input.keys.clear();
      if (document.pointerLockElement) document.exitPointerLock?.();
    }
    input.onStateChange?.();
  },
});

// Стек блокировок: окна/диалоги/чат могут открываться друг поверх друга,
// поэтому ввод разблокируется, только когда закрыто последнее окно.
let lockCount = 0;
export function lockInput() { lockCount++; input.enabled = false; }
export function unlockInput() { lockCount = Math.max(0, lockCount - 1); if (!lockCount) input.enabled = true; }
export function resetInput() { lockCount = 0; input.enabled = true; }

export function on(action, fn) { input.handlers[action] = fn; }
function fire(action) { if (input.enabled && input.handlers[action]) input.handlers[action](); }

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
  area.addEventListener('touchstart', (e) => {
    for (const t of e.changedTouches) {
      if (t.clientX < window.innerWidth * 0.42 && joyId === null) {
        joyId = t.identifier;
        const rect = joy.getBoundingClientRect();
        joyR = rect.width * 0.42;
        // плавающий джойстик: центр там, где коснулись (в пределах левой зоны)
        joy.style.left = clamp(t.clientX - rect.width / 2, 10, window.innerWidth * 0.42 - rect.width) + 'px';
        joy.style.top = clamp(t.clientY - rect.height / 2, 60, window.innerHeight - rect.height - 10) + 'px';
        joy.style.bottom = 'auto';
        const r2 = joy.getBoundingClientRect();
        joyCx = r2.left + r2.width / 2; joyCy = r2.top + r2.height / 2;
        joy.classList.add('active');
        setJoy(t.clientX, t.clientY);
      } else if (camId === null) {
        camId = t.identifier; camX = t.clientX; camY = t.clientY;
      }
    }
    e.preventDefault();
  }, { passive: false });
  area.addEventListener('touchmove', (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === joyId) setJoy(t.clientX, t.clientY);
      else if (t.identifier === camId) {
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
        joy.style.left = ''; joy.style.top = ''; joy.style.bottom = '';
      } else if (t.identifier === camId) camId = null;
    }
  };
  area.addEventListener('touchend', end);
  area.addEventListener('touchcancel', end);

  // ---------- Мышь (ПК) ----------
  // Клик по игре захватывает мышь (pointer lock) — камера крутится движением мыши.
  // Если захват отключён в настройках или недоступен — камера вращается перетаскиванием
  // (левой или правой кнопкой). Колесо мыши — зум.
  let dragging = false, dragBtn = -1, mx = 0, my = 0;
  const inv = () => (G.settings?.invertY ? -1 : 1);

  area.addEventListener('mousedown', (e) => {
    if (!isPC() || !input.enabled) return;
    if (e.button === 0) {
      if (G.settings?.mouseLock !== false && !document.pointerLockElement && area.requestPointerLock) {
        try {
          const p = area.requestPointerLock();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } catch { /* перетаскивание ниже */ }
        return;
      }
      dragging = true; dragBtn = 0; mx = e.clientX; my = e.clientY;
    } else if (e.button === 2) {
      dragging = true; dragBtn = 2; mx = e.clientX; my = e.clientY;
      e.preventDefault();
    }
  });
  area.addEventListener('contextmenu', (e) => { if (isPC()) e.preventDefault(); });
  window.addEventListener('mouseup', (e) => {
    if (e.button === dragBtn) { dragging = false; dragBtn = -1; }
  });
  window.addEventListener('mousemove', (e) => {
    if (document.pointerLockElement) {
      if (input.enabled && document.pointerLockElement === area) {
        input.camDX += e.movementX || 0;
        input.camDY += (e.movementY || 0) * inv();
      }
      return;
    }
    if (!dragging || !input.enabled) return;
    input.camDX += e.clientX - mx;
    input.camDY += (e.clientY - my) * inv();
    mx = e.clientX; my = e.clientY;
  });
  document.addEventListener('pointerlockchange', () => {
    input.locked = document.pointerLockElement === area;
    document.documentElement.classList.toggle('mouse-locked', input.locked);
    input.onStateChange?.();
  });
  area.addEventListener('wheel', (e) => {
    if (!input.enabled) return;
    input.zoom = (input.zoom || 0) + Math.sign(e.deltaY);
    e.preventDefault();
  }, { passive: false });

  // Кнопки
  root.querySelectorAll('[data-act]').forEach((b) => {
    const act = b.dataset.act;
    const hold = b.dataset.hold;
    const start = (e) => {
      e.preventDefault(); e.stopPropagation();
      b.classList.add('pressed');
      if (hold) input[hold] = true; else fire(act);
      if (G.settings?.vibration && navigator.vibrate) navigator.vibrate(8);
    };
    const stop = (e) => { b.classList.remove('pressed'); if (hold) input[hold] = false; };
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
    if (input.enabled) input.keys.add(k);
    const map = {
      KeyF: 'enter', KeyE: 'action', KeyT: 'chat', Enter: 'chat', KeyM: 'map', KeyP: 'phone',
      KeyH: 'horn', KeyL: 'lock', KeyN: 'engine', KeyI: 'inventory', KeyY: 'yes', F1: 'hints',
    };
    if (k === 'Slash') { fire('chatSlash'); e.preventDefault(); return; }
    if (k === 'F1') { fire('hints'); e.preventDefault(); return; }
    if (k === 'Space' && input.enabled) { input.jump = true; e.preventDefault(); return; }
    if (map[k]) { fire(map[k]); e.preventDefault(); }
  });
  window.addEventListener('keyup', (e) => {
    input.keys.delete(e.code);
  });
  window.addEventListener('blur', () => { input.keys.clear(); input.mx = input.my = 0; });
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
