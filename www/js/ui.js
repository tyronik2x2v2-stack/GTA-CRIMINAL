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
let lastCash = null, driveMode = 'foot', lockShown = null;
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
  const air = v?.spec?.kind === 'heli' || v?.spec?.kind === 'plane', rider = !!v && (pl.vehicleSeat || 0) > 0;
  const mode = !v ? 'foot' : (rider ? 'rider' : air ? 'air' : v.spec?.kind === 'train' ? 'rail' : v.spec?.kind === 'boat' ? 'boat' : 'car') + (G.settings?.steering === 'joystick' ? ' stick' : '');
  if (mode !== driveMode) { // сменился вид управления: пешком, пассажир, машина, поезд, вертолёт
    driveMode = mode; input.release?.(); input.driving = !!v && !rider; input.noStick = !!v && !air && (rider || !/stick/.test(mode));
    const cc = document.querySelector('.car-ctrl'); cc.classList.toggle('hidden', !v);
    for (const k of ['air', 'rail', 'rider', 'boat', 'stick']) cc.classList.toggle(k, mode.split(' ').includes(k));
    document.querySelector('.foot-ctrl').classList.toggle('hidden', !!v);
    $('game').classList.toggle('no-stick', input.noStick); $('game').classList.toggle('in-car', !!v);
  }
  if (v) {
    $('btn-engine').classList.toggle('on', !!v.engine); if (v.locked !== lockShown) { lockShown = v.locked; $('lock-ico').setAttribute('href', v.locked ? '#i-lockc' : '#i-locko'); }
    if (air) $('sp-gear').textContent = '';
    const kmh = Math.round(Math.abs(v.speed) * 3.6);
    $('sp-speed').textContent = kmh;
    const top = (v.spec?.maxSpeed || 30) * 3.6 * 1.1;
    $('sp-arc').style.strokeDasharray = `${(clamp(kmh / top, 0, 1) * 235.6).toFixed(1)} 314.2`;
    $('sp-gear').textContent = air ? Math.max(0, Math.round(v.y)) + 'м' : !v.engine ? 'P' : v.speed < -0.3 ? 'R' : kmh < 2 ? 'N' : String(Math.min(6, 1 + Math.floor(kmh / (top / 6))));
    $('sp-fuel').textContent = '⛽ ' + Math.round(v.fuel) + ' л';
    $('sp-fuelbar').style.width = clamp(v.fuel / (v.spec?.tank || 60) * 100, 0, 100) + '%';
    $('sp-eng').className = v.engine ? 'on' : 'off';
    $('sp-eng').textContent = v.engine ? 'ДВС ВКЛ' : 'ДВС ВЫКЛ';
    $('sp-lock').textContent = v.locked ? '🔒' : '🔓';
    $('sp-hp').textContent = '🔧 ' + Math.round(v.hp / 10) + '%';
    $('sp-hp').style.color = v.hp < 250 ? '#ff5a4a' : v.hp < 650 ? '#ffb347' : '';
  }
}
export const expNeed = (lvl) => 4 + lvl * 2;

// ---------- Миникарта и большая карта — в map.js ----------
export { drawMinimap, openBigMap, closeBigMap } from './map.js';
