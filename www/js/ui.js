// Интерфейс: уведомления, диалоги, HUD, миникарта, большая карта.
import { G, fmtMoney, clamp } from './state.js';
import { sfx } from './audio.js';
import { input } from './input.js';
import { drawHud } from './hud.js';
import { road } from './roadgrip.js';
import { serviceBadge } from './service.js';

const $ = (id) => document.getElementById(id);
export { $ };

export function toast(text, ms = 2200) {
  const t = $('toast');
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.remove('show'), ms);
}

// Короткие сообщения игры — «Дверь закрыта», «Бак полон», «Оплата пришла».
// Раньше это были большие чёрные плашки прямо посреди экрана: на телефоне они закрывали пол-экрана,
// из-за них не было видно ни машину, ни дорогу. Теперь это компактные карточки внизу по центру, над
// полоской задания, как в GTA: значок, одна короткая строка и тонкая полоска, по которой видно,
// сколько сообщению осталось жить. Три штуки занимают около трёх процентов экрана вместо четверти.
const NIC = { ok: '✔', err: '✕', info: 'i' };
// Куда их класть: низ экрана по центру, стопкой вверх — как в GTA. Сверху на телефоне уже занято
// радаром, чатом и карточкой игрока, а внизу свободно. Полоску задания, спидометр и название района
// сообщения не закрывают: место считается по ним каждый раз.
function placeNotices(box) {
  // высота окна есть не всегда (проверки запускают код без браузера) — тогда просто ничего не двигаем
  const H = Number.isFinite(globalThis.innerHeight) ? globalThis.innerHeight : 0;
  const boxR = box.getBoundingClientRect && box.getBoundingClientRect();
  if (!H || !boxR || !Number.isFinite(boxR.top)) return;
  const rect = (el) => {
    const r = el && el.getBoundingClientRect && el.getBoundingClientRect();
    return r && Number.isFinite(r.top) && Number.isFinite(r.height) && Number.isFinite(r.width) ? r : null;
  };
  let top = H;                                // выше этого места сообщения не поднимаются
  for (const id of ['job-bar', 'speedo', 'area-title', 'toast']) {
    const r = rect($(id));
    if (r && r.width > 2 && r.height > 2 && r.top > H * 0.4) top = Math.min(top, r.top);
  }
  let floor = 6;                              // а ниже чата не опускаются — чат читают
  const cr = rect($('chat-lines'));
  if (cr && cr.height > 2) floor = Math.max(floor, cr.bottom + 4);
  box.style.bottom = Math.max(8, Math.min(H * 0.42, H - top + 10)) + 'px';
  // на маленьком экране между чатом и спидометром бывает всего пара строк — тогда старые сообщения
  // просто уходят, зато новые всегда видно и они ничего не закрывают
  for (let i = 0; i < 3 && box.children.length > 1; i++) {
    const r = box.getBoundingClientRect();
    if (!Number.isFinite(r.top) || r.top >= floor) break;
    box.firstChild.remove();
  }
}

export function notify(text, type = '', ms = 3500) {
  const box = $('notices');
  if (!box) return;
  const n = document.createElement('div');
  n.className = 'notice ' + (type || 'plain');
  const i = document.createElement('i');
  i.className = 'ni'; i.textContent = NIC[type] || '•';
  const t = document.createElement('span');
  t.className = 'nt'; t.textContent = text;
  const bar = document.createElement('u');
  bar.className = 'np'; bar.style.animationDuration = Math.max(600, ms) + 'ms';
  n.append(i, t, bar);
  box.appendChild(n);
  while (box.children.length > 3) box.firstChild.remove();
  placeNotices(box);
  setTimeout(() => { n.classList.add('out'); setTimeout(() => n.remove(), 220); }, ms);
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
let driveMode = 'foot', lockShown = null;
export function updateHud() {
  const pl = G.player; drawHud();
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
    // Состояние дороги: мокрый асфальт, снег, гололёд. Видно сразу, потому что тормозить надо заранее.
    const rd = $('sp-road');
    if (rd) { rd.textContent = road.name; rd.className = 'sp-road ' + road.kind + (road.name ? '' : ' hidden'); }
    // Обслуживание: самая изношенная деталь своей машины. Появляется, когда уже пора в мастерскую.
    const sb = $('sp-svc'), badge = serviceBadge(v);
    if (sb) { sb.textContent = badge ? badge.text : ''; sb.className = 'sp-svc' + (badge ? (badge.bad ? ' bad' : ' warn') : ' hidden'); }
  }
}
export { expNeed } from './hud.js';

// ---------- Миникарта и большая карта — в map.js ----------
export { drawMinimap, openBigMap, closeBigMap } from './map.js';
