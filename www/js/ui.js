// Интерфейс: уведомления, диалоги, HUD, миникарта, большая карта.
import { G, fmtMoney, clamp } from './state.js';
import { sfx } from './audio.js';
import { input } from './input.js';

const $ = (id) => document.getElementById(id);
export { $ };

export function toast(text, ms = 2200) {
  const t = $('toast');
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.remove('show'), ms);
}

export function notify(text, type = '', ms = 3500) {
  const n = document.createElement('div');
  n.className = 'notice ' + type;
  n.textContent = text;
  $('notices').appendChild(n);
  while ($('notices').children.length > 3) $('notices').firstChild.remove();
  setTimeout(() => n.remove(), ms);
  if (type === 'err') sfx.error();
}

// ---------- Диалог в стиле RP-серверов ----------
let dlgResolve = null;
export function dialogOpen() { return !!dlgResolve; }
export function dialog({ title, text = '', items = null, input: inp = null, ok = 'Выбрать', cancel = 'Закрыть' }) {
  if (dlgResolve) dlgResolve({ ok: false });
  sfx.open();
  input.enabled = false;
  $('dlg-title').textContent = title;
  $('dlg-body').textContent = text;
  const list = $('dlg-list');
  list.innerHTML = '';
  let sel = items && items.length ? 0 : -1;
  if (items) {
    items.forEach((it, i) => {
      const d = document.createElement('div');
      d.className = 'dlg-item' + (i === 0 ? ' sel' : '');
      d.innerHTML = `<span></span><span class="r"></span>`;
      d.children[0].textContent = it.label;
      d.children[1].textContent = it.right || '';
      if (it.color) d.children[0].style.color = it.color;
      d.onclick = () => {
        if (sel === i) { finish(true); return; }
        list.querySelectorAll('.dlg-item').forEach((e) => e.classList.remove('sel'));
        d.classList.add('sel'); sel = i; sfx.click();
      };
      list.appendChild(d);
    });
  }
  const inEl = $('dlg-input');
  inEl.classList.toggle('hidden', !inp);
  if (inp) {
    inEl.value = inp.value || '';
    inEl.type = inp.type || 'text';
    inEl.placeholder = inp.placeholder || '';
    setTimeout(() => inEl.focus(), 50);
  }
  $('dlg-ok').textContent = ok;
  $('dlg-ok').classList.toggle('hidden', !ok);
  $('dlg-cancel').textContent = cancel;
  $('dlg-cancel').classList.toggle('hidden', !cancel);
  $('dialog-layer').classList.remove('hidden');

  function finish(okPressed) {
    const r = dlgResolve;
    dlgResolve = null;
    $('dialog-layer').classList.add('hidden');
    input.enabled = true;
    input.keys.clear();
    if (r) r({ ok: okPressed, index: sel, item: items ? items[sel] : null, value: inEl.value.trim() });
  }
  $('dlg-ok').onclick = () => { sfx.click(); finish(true); };
  $('dlg-cancel').onclick = () => { sfx.click(); finish(false); };
  inEl.onkeydown = (e) => { if (e.key === 'Enter') finish(true); };
  return new Promise((res) => { dlgResolve = res; });
}

export const msgBox = (title, text, ok = 'Понятно') => dialog({ title, text, ok, cancel: null });
export const confirmBox = (title, text, ok = 'Да', cancel = 'Нет') => dialog({ title, text, ok, cancel }).then((r) => r.ok);

// ---------- HUD ----------
let lastHud = '';
let lastCash = null;
export function updateHud() {
  const p = G.profile, pl = G.player;
  const hh = Math.floor(G.time / 60), mm = Math.floor(G.time % 60);
  const time = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  const key = [time, p.cash, Math.round(p.health), Math.round(p.armor || 0), Math.round(p.hunger), Math.round(pl.stamina), p.level, p.exp].join('|');
  if (key !== lastHud) {
    lastHud = key;
    $('hud-time').textContent = time;
    $('hud-name').textContent = p.name;
    $('hud-id').textContent = 'ID ' + (G.playerId ?? '—');
    $('ph-time').textContent = time;
    const m = $('hud-money');
    if (lastCash != null && p.cash !== lastCash) { m.classList.remove('up', 'down'); void m.offsetWidth; m.classList.add(p.cash > lastCash ? 'up' : 'down'); }
    lastCash = p.cash;
    m.innerHTML = '<span class="cur">$</span>';
    m.append(fmtMoney(p.cash).slice(1));
    $('hb-health').style.width = p.health + '%';
    $('hb-health').classList.toggle('low', p.health < 25);
    $('hbar-armor').classList.toggle('hidden', !(p.armor > 0));
    $('hb-armor').style.width = (p.armor || 0) + '%';
    $('hb-hunger').style.width = p.hunger + '%';
    $('hb-hunger').classList.toggle('low', p.hunger < 20);
    $('hb-stam').style.width = pl.stamina + '%';
    $('hud-lvl').textContent = p.level;
    $('hud-exp').textContent = `${p.exp}/${expNeed(p.level)}`;
    $('hb-exp').style.width = clamp((p.exp / expNeed(p.level)) * 100, 0, 100) + '%';
  }
  const v = pl.vehicle;
  $('speedo').classList.toggle('hidden', !v);
  document.querySelector('.car-ctrl').classList.toggle('hidden', !v);
  document.querySelector('.foot-ctrl').classList.toggle('hidden', !!v);
  if (v) {
    $('sp-speed').textContent = Math.round(Math.abs(v.speed) * 3.6);
    $('sp-fuel').textContent = '⛽ ' + Math.round(v.fuel) + ' л';
    $('sp-fuelbar').style.width = clamp(v.fuel / (v.spec?.tank || 60) * 100, 0, 100) + '%';
    $('sp-eng').className = v.engine ? 'on' : 'off';
    $('sp-eng').textContent = v.engine ? 'ДВС ВКЛ' : 'ДВС ВЫКЛ';
    $('sp-lock').textContent = v.locked ? '🔒' : '🔓';
    $('sp-hp').textContent = '🔧 ' + Math.round(v.hp / 10) + '%';
  }
}
export const expNeed = (lvl) => 4 + lvl * 2;

// ---------- Миникарта ----------
let mmCtx = null;
export function drawMinimap() {
  const c = $('minimap');
  if (!mmCtx) {
    c.width = c.height = 200;
    mmCtx = c.getContext('2d');
  }
  const g = mmCtx, W = 200;
  const w = G.world, pl = G.player;
  const zoom = pl.vehicle ? 1.0 : 1.6; // пикселей минимапы на пиксель карты
  const sc = w.mapScale * zoom;      // пиксели на метр
  g.save();
  g.fillStyle = '#4a6b3a'; g.fillRect(0, 0, W, W);
  g.translate(W / 2, W / 2);
  // карта вращается вместе с камерой
  const rot = G.player.camYaw;
  g.rotate(rot);
  g.scale(zoom, zoom);
  g.drawImage(w.mapCanvas, -w.toMap(pl.x), -w.toMap(pl.z));
  g.restore();
  const toScreen = (x, z) => {
    const dx = (x - pl.x) * sc, dz = (z - pl.z) * sc;
    const cs = Math.cos(rot), sn = Math.sin(rot);
    return [W / 2 + dx * cs - dz * sn, W / 2 + dx * sn + dz * cs];
  };
  // иконки
  g.font = 'bold 13px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (const p of w.pois) {
    if (p.type === 'atm') continue;
    let [sx, sy] = toScreen(p.x, p.z);
    const dx = sx - W / 2, dy = sy - W / 2, d = Math.hypot(dx, dy);
    if (d > W / 2 - 10) continue;
    blip(g, sx, sy, p.color, p.icon);
  }
  // другие игроки (сеть)
  for (const r of G.remotes.values()) {
    const [sx, sy] = toScreen(r.x, r.z);
    g.fillStyle = '#fff'; g.beginPath(); g.arc(sx, sy, 3, 0, 7); g.fill();
  }
  // полиция (при розыске — мигает), задержанные и разыскиваемые для полицейских
  if (G.police) {
    const wanted = G.crime?.wanted > 0;
    const blink = Math.floor(performance.now() / 250) % 2;
    for (const c of G.police.cops) {
      if (!wanted && c.role === 'guard') continue;
      const [sx, sy] = toScreen(c.x, c.z);
      if (Math.hypot(sx - W / 2, sy - W / 2) > W / 2 - 6) continue;
      g.fillStyle = wanted && blink ? '#ff3b3b' : '#4c6ef5';
      g.beginPath(); g.arc(sx, sy, 3.5, 0, 7); g.fill();
    }
    for (const v of G.police.cars) {
      const [sx, sy] = toScreen(v.x, v.z);
      if (Math.hypot(sx - W / 2, sy - W / 2) > W / 2 - 6) continue;
      g.fillStyle = blink ? '#ff3b3b' : '#4c6ef5';
      g.fillRect(sx - 4, sy - 4, 8, 8);
    }
  }
  if (G.profile?.faction === 'police' && G.ai) {
    for (const b of G.ai.bots) {
      if (!b.wanted) continue;
      const [sx, sy] = toScreen(b.x, b.z);
      if (Math.hypot(sx - W / 2, sy - W / 2) > W / 2 - 6) continue;
      g.fillStyle = '#ff8787'; g.strokeStyle = '#000'; g.lineWidth = 1;
      g.beginPath(); g.arc(sx, sy, 3.5, 0, 7); g.fill(); g.stroke();
    }
  }
  // метка GPS / работы
  const target = G.job?.target || G.waypoint;
  if (target) {
    let [sx, sy] = toScreen(target.x, target.z);
    const dx = sx - W / 2, dy = sy - W / 2, d = Math.hypot(dx, dy);
    if (d > W / 2 - 10) { sx = W / 2 + (dx / d) * (W / 2 - 10); sy = W / 2 + (dy / d) * (W / 2 - 10); }
    g.fillStyle = G.job?.target ? '#ff3b3b' : '#ffd43b';
    g.strokeStyle = '#000'; g.lineWidth = 2;
    g.beginPath(); g.arc(sx, sy, 6, 0, 7); g.fill(); g.stroke();
  }
  // игрок — стрелка
  g.save();
  g.translate(W / 2, W / 2);
  const heading = (pl.vehicle ? pl.vehicle.ry : pl.ry);
  g.rotate(rot - heading + Math.PI);
  g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(0, -9); g.lineTo(6, 7); g.lineTo(0, 3); g.lineTo(-6, 7); g.closePath();
  g.fill(); g.stroke();
  g.restore();
}

function blip(g, x, y, color, icon, k = 1) {
  g.fillStyle = 'rgba(0,0,0,0.75)';
  g.beginPath(); g.arc(x, y, 9 * k, 0, 7); g.fill();
  g.strokeStyle = color; g.lineWidth = 2 * k; g.stroke();
  g.fillStyle = color;
  g.font = `bold ${Math.round(11 * k)}px Arial`;
  g.fillText(icon, x, y + 1);
}

// ---------- Большая карта ----------
export function openBigMap() {
  const wrap = $('bigmap');
  wrap.classList.remove('hidden');
  input.enabled = false;
  const c = $('bigmap-canvas');
  const w = G.world;
  const S = w.mapSize;
  c.width = S; c.height = S;
  const g = c.getContext('2d');
  const draw = () => {
    g.drawImage(w.mapCanvas, 0, 0);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    // названия районов
    g.font = 'bold 64px Arial'; g.lineWidth = 9;
    for (const [name, x, z] of w.districtLabels || []) {
      g.strokeStyle = 'rgba(0,0,0,0.55)'; g.fillStyle = 'rgba(255,255,255,0.55)';
      g.strokeText(name, w.toMap(x), w.toMap(z)); g.fillText(name, w.toMap(x), w.toMap(z));
    }
    for (const p of w.pois) {
      if (p.type === 'atm') continue;
      blip(g, w.toMap(p.x), w.toMap(p.z), p.color, p.icon, 2);
      g.font = 'bold 22px Arial';
      g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = 5;
      g.strokeText(p.name, w.toMap(p.x), w.toMap(p.z) + 34);
      g.fillText(p.name, w.toMap(p.x), w.toMap(p.z) + 34);
    }
    if (G.profile.house != null) {
      const h = w.houses[G.profile.house];
      blip(g, w.toMap(h.x), w.toMap(h.z), '#51cf66', '⌂', 2);
    }
    const t = G.job?.target || G.waypoint;
    if (t) { g.fillStyle = '#ffd43b'; g.beginPath(); g.arc(w.toMap(t.x), w.toMap(t.z), 14, 0, 7); g.fill(); }
    g.fillStyle = '#fff'; g.strokeStyle = '#e03131'; g.lineWidth = 4;
    g.beginPath(); g.arc(w.toMap(G.player.x), w.toMap(G.player.z), 14, 0, 7); g.fill(); g.stroke();
  };
  draw();
  c.onclick = (e) => {
    const r = c.getBoundingClientRect();
    // object-fit: contain — вычисляем реальную область
    const s = Math.min(r.width, r.height);
    const ox = r.left + (r.width - s) / 2, oy = r.top + (r.height - s) / 2;
    const mx = ((e.clientX - ox) / s) * S, my = ((e.clientY - oy) / s) * S;
    if (mx < 0 || my < 0 || mx > S || my > S) return;
    const x = mx / w.mapScale - (w.toMap(0) / w.mapScale), z = my / w.mapScale - (w.toMap(0) / w.mapScale);
    G.waypoint = { x, z };
    notify('Метка GPS установлена', 'info');
    draw();
  };
  $('bigmap-close').onclick = () => { wrap.classList.add('hidden'); input.enabled = true; };
}
