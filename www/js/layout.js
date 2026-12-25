// Редактор расположения кнопок: перетаскивание, размер и прозрачность каждого элемента управления.
// Позиции хранятся в settings.layout как центр элемента в процентах экрана: { id: { x, y, s, o } }.
import { G, clamp } from './state.js';
import { saveSettings } from './storage.js';
import { $, toast } from './ui.js';
import { input } from './input.js';
import { sfx } from './audio.js';
import { season } from './winter.js';

// grp: foot — только пешком, car — только в машине, both — всегда
export const LAYOUT_ITEMS = [
  { id: 'joystick', name: 'Джойстик', grp: 'foot' },
  { id: 'top-buttons', name: 'Верхние кнопки', grp: 'both' },
  { id: 'btn-action', name: 'Кнопка действия', grp: 'both' },
  { id: 'btn-enter', name: 'Сесть в транспорт', grp: 'foot' },
  { id: 'btn-fire', name: 'Огонь', grp: 'foot' },
  { id: 'btn-aim', name: 'Прицел', grp: 'foot' },
  { id: 'btn-punch', name: 'Удар', grp: 'foot' },
  ...(season().winter ? [{ id: 'btn-snow', name: 'Снежок', grp: 'foot' }] : []),
  { id: 'btn-run', name: 'Бег', grp: 'foot' },
  { id: 'btn-anim', name: 'Быстрое меню', grp: 'foot' },
  { id: 'btn-jump', name: 'Прыжок', grp: 'foot' },
  { id: 'btn-weapon', name: 'Оружие', grp: 'foot' },
  { id: 'btn-left', name: 'Руль влево', grp: 'car' },
  { id: 'btn-right', name: 'Руль вправо', grp: 'car' },
  { id: 'btn-gas', name: 'Газ', grp: 'car' },
  { id: 'btn-back', name: 'Тормоз / назад', grp: 'car' },
  { id: 'btn-exit', name: 'Выйти', grp: 'car' },
  { id: 'btn-engine', name: 'Двигатель', grp: 'car' },
  { id: 'btn-lock', name: 'Замок дверей', grp: 'car' },
  { id: 'btn-horn', name: 'Сигнал', grp: 'car' },
  { id: 'btn-handbrake', name: 'Ручник', grp: 'car' },
];

// в раскладках до 4.8 машина управлялась джойстиком: места её старых кнопок не подходят к педалям
const LAYOUT_V = 2;
const placeOf = (it, layout = G.settings?.layout) => (it.grp !== 'car' || layout?._v >= LAYOUT_V ? layout?.[it.id] : null);

const STYLE_KEYS = ['position', 'left', 'top', 'right', 'bottom', 'margin', 'translate', 'scale', 'opacity'];

// Применить сохранённую раскладку (или вернуть стандартную, если её нет)
export function applyLayout(layout = G.settings?.layout) {
  const game = $('game');
  let any = false;
  for (const it of LAYOUT_ITEMS) {
    const el = $(it.id);
    if (!el) continue;
    const L = placeOf(it, layout);
    if (!L) {
      for (const k of STYLE_KEYS) el.style[k] = '';
      delete el.dataset.lay;
      continue;
    }
    any = true;
    el.dataset.lay = '1';
    Object.assign(el.style, {
      position: 'fixed', right: 'auto', bottom: 'auto', margin: '0',
      left: clamp(L.x, 1, 99) + '%', top: clamp(L.y, 1, 99) + '%',
      translate: '-50% -50%', scale: String(L.s || 1),
      opacity: L.o != null ? String(L.o) : '',
    });
  }
  game?.classList.toggle('lay-custom', any);
}

// ---------- Редактор ----------
let ed = null; // состояние открытого редактора

function defOpacity(id) {
  return id === 'top-buttons' ? 1 : (G.settings?.buttonsOpacity ?? 0.8);
}

// Замер текущих позиций элементов в режиме «пешком» и «в машине»
const SOMETIMES = ['btn-fire', 'btn-aim', 'btn-action', ...(season().winter ? ['btn-snow'] : [])]; // кнопки, которые появляются только по ситуации
function measure() {
  const game = $('game');
  const res = {};
  const get = (it) => {
    const el = $(it.id);
    const r = el.getBoundingClientRect();
    const L = placeOf(it);
    return { cx: r.left + r.width / 2, cy: r.top + r.height / 2, w: el.offsetWidth, h: el.offsetHeight, s: L?.s || 1, o: L?.o ?? null, vis: r.width > 0 };
  };
  for (const mode of ['foot', 'car']) {
    game.classList.add('lay-edit', 'lay-' + mode);
    game.classList.remove('lay-' + (mode === 'foot' ? 'car' : 'foot'));
    for (const it of LAYOUT_ITEMS) {
      if (res[it.id] || (it.grp !== 'both' && it.grp !== mode) || !$(it.id)) continue;
      if (SOMETIMES.includes(it.id)) continue;
      res[it.id] = get(it);
    }
    if (mode !== 'foot') continue;
    // кнопки, которые видны не всегда, показываем только на время замера
    game.classList.add('lay-showx');
    for (const id of SOMETIMES) if ($(id)) res[id] = get(LAYOUT_ITEMS.find((it) => it.id === id));
    game.classList.remove('lay-showx');
  }
  game.classList.remove('lay-foot', 'lay-car');
  return res;
}

function makeProxy(it, st) {
  const px = document.createElement('div');
  px.className = 'lay-px';
  px.dataset.id = it.id;
  let vis;
  if (it.id === 'joystick') {
    vis = document.createElement('div');
    vis.className = 'lay-joy';
    vis.innerHTML = '<i></i>';
  } else {
    vis = $(it.id).cloneNode(true);
    vis.removeAttribute('id');
    vis.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
    vis.classList.remove('hidden', 'pressed', 'on');
    vis.removeAttribute('data-act'); vis.removeAttribute('data-hold'); vis.removeAttribute('data-press');
    if (it.id === 'top-buttons') vis.classList.add('lay-tb');
  }
  vis.classList.add('lay-vis');
  px.appendChild(vis);
  const lab = document.createElement('span');
  lab.className = 'lay-lab';
  lab.textContent = it.name;
  px.appendChild(lab);
  ed.layer.appendChild(px);
  ed.px[it.id] = px;
  placeProxy(it.id);
  // перетаскивание
  px.addEventListener('pointerdown', (e) => {
    e.preventDefault(); e.stopPropagation();
    select(it.id);
    const s = ed.st[it.id];
    ed.drag = { id: it.id, pid: e.pointerId, dx: e.clientX - s.cx, dy: e.clientY - s.cy };
    try { px.setPointerCapture(e.pointerId); } catch {}
    px.classList.add('drag');
  });
  px.addEventListener('pointermove', (e) => {
    const d = ed?.drag;
    if (!d || d.pid !== e.pointerId) return;
    const s = ed.st[d.id];
    const hw = (s.w * s.s) / 2, hh = (s.h * s.s) / 2;
    s.cx = clamp(e.clientX - d.dx, Math.min(hw, innerWidth / 2), Math.max(innerWidth - hw, innerWidth / 2));
    s.cy = clamp(e.clientY - d.dy, Math.min(hh, innerHeight / 2), Math.max(innerHeight - hh, innerHeight / 2));
    ed.dirty = true;
    placeProxy(d.id);
  });
  const up = (e) => {
    if (ed?.drag?.pid !== e.pointerId) return;
    ed.drag = null;
    px.classList.remove('drag');
  };
  px.addEventListener('pointerup', up);
  px.addEventListener('pointercancel', up);
}

function placeProxy(id) {
  const s = ed.st[id], px = ed.px[id];
  if (!px) return;
  px.style.left = s.cx + 'px';
  px.style.top = s.cy + 'px';
  px.style.width = s.w + 'px';
  px.style.height = s.h + 'px';
  px.firstChild.style.scale = String(s.s);
  px.firstChild.style.opacity = String(s.o ?? defOpacity(id));
  // рамка выделения повторяет масштаб
  px.style.setProperty('--sw', s.w * s.s + 'px');
  px.style.setProperty('--sh', s.h * s.s + 'px');
}

function buildProxies() {
  ed.layer.innerHTML = '';
  ed.px = {};
  for (const it of LAYOUT_ITEMS) {
    if (!ed.st[it.id]) continue;
    if (it.grp !== 'both' && it.grp !== ed.mode) continue;
    makeProxy(it, ed.st[it.id]);
  }
  if (ed.sel && !ed.px[ed.sel]) ed.sel = null;
  select(ed.sel);
}

function select(id) {
  ed.sel = id;
  for (const [k, p] of Object.entries(ed.px)) p.classList.toggle('sel', k === id);
  const it = LAYOUT_ITEMS.find((x) => x.id === id);
  const box = ed.root.querySelector('.lay-sel');
  box.classList.toggle('off', !it);
  ed.root.querySelector('.lay-name').textContent = it ? it.name : 'Нажмите на элемент, чтобы выбрать его';
  if (!it) return;
  const s = ed.st[id];
  ed.size.value = Math.round(s.s * 100);
  ed.sizeV.textContent = ed.size.value + '%';
  ed.op.value = Math.round((s.o ?? defOpacity(id)) * 100);
  ed.opV.textContent = ed.op.value + '%';
}

export const layoutEditorOpen = () => !!ed;

export function openLayoutEditor(onClose) {
  if (ed || !$('game')) return;
  const game = $('game');
  const prevInput = input.enabled;
  input.enabled = false;
  input.keys?.clear?.();
  input.mx = input.my = 0;

  const root = document.createElement('div');
  root.id = 'lay-ed';
  root.innerHTML = `
    <div class="lay-grid"></div>
    <div class="lay-layer"></div>
    <div class="lay-panel">
      <div class="lay-head">
        <b>Расположение кнопок</b>
        <div class="lay-seg"><button data-m="foot">Пешком</button><button data-m="car">В машине</button></div>
        <button class="lay-flip" title="Переместить панель">⇅</button>
      </div>
      <div class="lay-name"></div>
      <div class="lay-sel">
        <label><span>Размер</span><input type="range" class="lay-size" min="50" max="200" step="5"><small class="lay-size-v"></small></label>
        <label><span>Прозрачность</span><input type="range" class="lay-op" min="20" max="100" step="5"><small class="lay-op-v"></small></label>
      </div>
      <div class="lay-btns">
        <button class="btn primary lay-save">Сохранить</button>
        <button class="btn lay-reset">Сбросить</button>
        <button class="btn lay-cancel">Отмена</button>
      </div>
    </div>`;
  game.appendChild(root);
  ed = {
    root, layer: root.querySelector('.lay-layer'), px: {}, sel: null, mode: G.player?.vehicle ? 'car' : 'foot', drag: null, dirty: false,
    size: root.querySelector('.lay-size'), sizeV: root.querySelector('.lay-size-v'),
    op: root.querySelector('.lay-op'), opV: root.querySelector('.lay-op-v'),
  };
  // открыли из вертолёта, поезда или с джойстиком вместо стрелок: настраиваем всё равно полный набор кнопок машины
  const car = game.querySelector('.car-ctrl'), carWas = car?.className; if (car) car.className = 'car-ctrl hidden';
  ed.st = measure();
  game.classList.add('lay-edit');

  const seg = root.querySelectorAll('.lay-seg button');
  const setMode = (m) => { ed.mode = m; seg.forEach((b) => b.classList.toggle('on', b.dataset.m === m)); buildProxies(); };
  seg.forEach((b) => (b.onclick = () => { sfx.click?.(); setMode(b.dataset.m); }));
  setMode(ed.mode);

  ed.size.oninput = () => {
    if (!ed.sel) return;
    ed.st[ed.sel].s = Number(ed.size.value) / 100;
    ed.sizeV.textContent = ed.size.value + '%';
    ed.dirty = true;
    placeProxy(ed.sel);
  };
  ed.op.oninput = () => {
    if (!ed.sel) return;
    ed.st[ed.sel].o = Number(ed.op.value) / 100;
    ed.opV.textContent = ed.op.value + '%';
    ed.dirty = true;
    placeProxy(ed.sel);
  };
  root.querySelector('.lay-flip').onclick = () => root.querySelector('.lay-panel').classList.toggle('bottom');
  // тап по пустому месту — снять выделение
  root.addEventListener('pointerdown', (e) => { if (e.target === root || e.target.classList.contains('lay-grid') || e.target === ed.layer) select(null); });
  // не пропускаем касания к игре под редактором
  root.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });

  root.querySelector('.lay-save').onclick = () => {
    const W = innerWidth, H = innerHeight, L = { _v: LAYOUT_V };
    for (const it of LAYOUT_ITEMS) {
      const s = ed.st[it.id];
      if (!s) continue;
      L[it.id] = { x: +(s.cx / W * 100).toFixed(2), y: +(s.cy / H * 100).toFixed(2), s: +s.s.toFixed(2) };
      if (s.o != null) L[it.id].o = +s.o.toFixed(2);
    }
    // после «Сбросить» без новых правок сохраняем именно стандартную раскладку
    G.settings.layout = ed.reset && !ed.dirty ? null : L;
    saveSettings(G.settings);
    close();
    toast('Расположение кнопок сохранено');
  };
  root.querySelector('.lay-reset').onclick = () => {
    // стандартные позиции: временно снимаем раскладку и замеряем заново
    applyLayout(null);
    const saved = G.settings.layout;
    G.settings.layout = null;
    ed.st = measure();
    G.settings.layout = saved;
    applyLayout();
    game.classList.add('lay-edit');
    ed.reset = true;
    ed.dirty = false;
    buildProxies();
    toast('Стандартное расположение. Нажмите «Сохранить», чтобы применить');
  };
  root.querySelector('.lay-cancel').onclick = () => close();
  const onResize = () => { if (ed) { ed.st = measure(); game.classList.add('lay-edit'); buildProxies(); } };
  window.addEventListener('resize', onResize);

  function close() {
    window.removeEventListener('resize', onResize);
    game.classList.remove('lay-edit', 'lay-foot', 'lay-car');
    root.remove();
    if (car) car.className = carWas;
    ed = null;
    applyLayout();
    input.enabled = prevInput;
    onClose?.();
  }
}

// Сбросить сохранённую раскладку (стандартное расположение)
export function resetLayout() {
  if (!G.settings) return;
  G.settings.layout = null;
  saveSettings(G.settings);
  applyLayout();
}
