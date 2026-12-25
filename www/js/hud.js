// HUD: здоровье, броня, сытость и силы с цифрами, оружие с патронами, деньги, розыск, уровень;
// всплывающие суммы, новый уровень, название района и машины, красный край экрана при уроне.
import { G, clamp, fmtMoney } from './state.js';
import { gunPic, gunPicReady, gunPicSoon } from './gunpics.js';

const $ = (id) => document.getElementById(id);
export const expNeed = (lvl) => 4 + lvl * 2;
const again = (el, cls) => { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); };
const digits = (v) => Math.round(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

let last = '', cash = null, bank = null, hp = null, lvl = null, gunKey = '', why = '', zoneT = 0, zone = null, car = null, areaT = 0;

// причина следующего изменения наличных: «за ящик», «зарплата»
export const moneyWhy = (s) => { why = s || ''; };

function bar(id, v, low = -1) {
  const el = $('hb-' + id), n = clamp(Math.round(v), 0, 100); el.style.width = n + '%';
  const row = el.parentElement.parentElement; row.classList.toggle('low', n <= low); row.classList.toggle('zero', n === 0);
  const t = row.querySelector('b'); if (t) t.textContent = n;
}

// «+$500 за ящик» слева от денег
function delta(v, text) {
  const box = $('hud-deltas'), d = document.createElement('div'); d.className = 'hd ' + (v > 0 ? 'up' : 'down');
  d.append(`${v > 0 ? '+' : '−'}$${digits(Math.abs(v))}`); if (text) { const s = document.createElement('small'); s.textContent = text; d.append(s); }
  box.append(d); while (box.children.length > 3) box.firstChild.remove(); setTimeout(() => d.remove(), 2600);
}

// Крупная надпись сверху: новый уровень, PayDay
const queue = []; let showing = false;
export function banner(title, sub = '', kind = '') { queue.push([title, sub, kind]); if (!showing) next(); }
function next() {
  const q = queue.shift(), el = $('hud-banner'); showing = !!q; if (!q || !el) { showing = false; return; }
  el.className = 'on ' + q[2]; el.children[0].textContent = q[0]; el.children[1].textContent = q[1]; again(el, 'on');
  setTimeout(() => { el.classList.remove('on'); setTimeout(next, 250); }, 3400);
}

// Название района (или машины) снизу, как в GTA
export function areaTitle(text, kind = '') { const el = $('area-title'); if (!el || !text) return; el.textContent = text; el.className = kind; again(el, 'on'); clearTimeout(areaT); areaT = setTimeout(() => el.classList.remove('on'), 4000); }

// Красный край: сила — от потерянного здоровья
export function hurtFlash(k = 0.5) { const el = $('hurt'); if (!el) return; el.style.setProperty('--h', clamp(k, 0.25, 1)); again(el, 'hit'); }

function drawGun() {
  const g = G.weapons?.hudInfo?.() || {}, key = [g.k, g.mag, g.left, Math.round((g.reload ?? -1) * 20)].join('|'); if (key === gunKey) return;
  const swap = gunKey.split('|')[0] !== (g.k || ''); gunKey = key;
  if (swap) {
    const show = (u) => { const im = $('gun-pic'); im.classList.toggle('hidden', !u); if (u) im.src = u; $('gun-fist').classList.toggle('hidden', !!u); again($('hud-gun'), 'swap'); };
    show(g.k && gunPicReady(g.k) ? gunPic(g.k) : null);
    if (g.k && !gunPicReady(g.k)) gunPicSoon(g.k).then((u) => { if (u && gunKey.split('|')[0] === g.k) show(u); });
  }
  const gun = g.mag != null, re = g.reload >= 0;
  $('gun-ammo').classList.toggle('hidden', !gun); if (gun) { $('gun-mag').textContent = re ? '…' : g.mag; $('gun-left').textContent = g.left; }
  $('hud-gun').classList.toggle('reload', re); $('hud-gun').classList.toggle('empty', gun && !re && !g.mag);
  $('gun-ring').style.strokeDashoffset = 100 - 100 * (re ? g.reload : gun ? clamp(g.mag / g.max, 0, 1) : 0);
}

// под звёздами розыска — сколько осталось до снятия следующей (каждая гаснет через 15 минут игры)
export function drawStarTimer(sec) {
  const el = $('hud-wanted'); if (!el) return;
  let t = el.querySelector('b');
  if (!sec) { if (t) t.remove(); return; }
  const m = Math.ceil(sec / 60), txt = m + ' мин';
  if (!t) { t = document.createElement('b'); el.append(t); }
  if (t.textContent !== txt) t.textContent = txt;
}

export function drawStars(n) {
  const el = $('hud-wanted'); if (!el) return;
  if (el.dataset.n !== String(n)) { el.dataset.n = n; el.innerHTML = ''; for (let i = 0; i < 5; i++) { const s = document.createElement('i'); if (i < n) s.className = 'on'; el.append(s); } if (n) again(el, 'pop'); }
  el.classList.toggle('hidden', !n);
}

export function drawHud() {
  const p = G.profile, pl = G.player, hh = Math.floor(G.time / 60), mm = Math.floor(G.time % 60), time = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  const key = [time, p.name, G.playerId, p.cash, p.bank, Math.round(p.health), Math.round(p.armor || 0), Math.round(p.hunger), Math.round(pl.stamina), p.level, p.exp].join('|');
  if (key !== last) {
    last = key;
    $('hud-time').textContent = $('ph-time').textContent = time; $('hud-name').textContent = p.name; $('hud-id').textContent = 'ID ' + (G.playerId ?? '—');
    if (cash != null && Math.round(p.cash) !== Math.round(cash)) { const d = p.cash - cash; delta(d, why); again($('hud-money'), d > 0 ? 'up' : 'down'); }
    why = ''; cash = p.cash; $('hud-money').textContent = '$ ' + digits(p.cash);
    if (bank !== p.bank) { bank = p.bank; $('hud-bank').textContent = '$ ' + digits(p.bank || 0); }
    bar('health', p.health, 25); bar('armor', p.armor || 0); bar('hunger', p.hunger, 20); $('hb-stam').style.width = pl.stamina + '%'; $('hb-stam').parentElement.classList.toggle('full', pl.stamina >= 99);
    if (hp != null && hp - p.health >= 2) hurtFlash((hp - p.health) / 30); hp = p.health; $('hurt').classList.toggle('low', p.health > 0 && p.health <= 25);
    if (lvl != null && p.level > lvl) banner('Новый уровень', `Теперь у вас ${p.level} уровень`, 'lvl'); lvl = p.level;
    $('hud-lvl').textContent = p.level; $('hud-exp').textContent = `${p.exp}/${expNeed(p.level)}`; $('hb-exp').style.width = clamp((p.exp / expNeed(p.level)) * 100, 0, 100) + '%';
  }
  drawGun();
  const v = pl.vehicle; if (v !== car) { car = v; if (v?.spec?.name) areaTitle(v.spec.name, 'car'); }
  const now = performance.now(); if (now - zoneT < 700) return; zoneT = now;
  const z = G.world?.gta && !G.interior ? G.world.zoneName(pl.x, pl.z) : null; if (z && z !== zone) { zone = z; if (!v || Math.abs(v.speed) > 0.5) areaTitle(z); }
}
