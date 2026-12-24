// Гонки на время, трюки на машине и машины на заказ. Трассы, трамплины и места сдачи — races.js,
// время, награды и рекорды считает сервер (server/fun.js).
import { G, clamp } from './state.js';
import { el, esc } from './podium.js';
import { Wide, tile, btn, ic } from './store.js';
import { RACES, SPOTS } from './races.js';
import { CAR_MODELS } from './models.js';
import { Vehicle, makeMarker } from './entities.js';
import { fleetColor } from './district.js';
import { loadFleet } from './assets.js';
import { isLaw } from './factions.js';
import { banner } from './hud.js';
import { notify, $ } from './ui.js';
import { chat } from './chat.js';
import { sfx } from './audio.js';

const FLAG = 'M6 21V4M6 5c4-2 8 2 13 0v9c-5 2-9-2-13 0', JUMP = 'M3 18h7l4-5M14 13l7-2M13 6l5-2-1 5M4 13c2-5 6-7 12-6', KEY = 'M8 11a4 4 0 1 0 .01 0M11 13l9-9M17 7l2.5 2.5M14.5 9.5l2 2';
const COL = ['#8d96a3', '#d08a4e', '#cfd6df', '#ffc53d'], MED = ['без медали', 'бронза', 'серебро', 'золото'];
export const clock = (ms) => { const t = Math.max(0, Math.round(ms / 100)); return `${Math.floor(t / 600)}:${String(Math.floor(t / 10) % 60).padStart(2, '0')},${t % 10}`; };
const mmss = (s) => clock(s * 1000).slice(0, -2), num = (v) => String(Math.round(v * 10) / 10).replace('.', ','), usd = (n) => '$' + Number(n).toLocaleString('ru-RU').replace(/\s/g, ' ');
const name = (m) => CAR_MODELS[m]?.name || m, R_CP = 16;
const wheel = () => { const pl = G.player, v = pl.vehicle; return v && v.driver === pl && !pl.vehicleSeat ? v : null; };

class Fun extends Wide {
  tab = 'race'; s = null; race = null; o = null; air = null;
  set(s) { this.s = s || null; this.draw(); }
  send(m) { if (!G.net?.connected || !this.s) { notify('Это работает только на сервере', 'err'); return false; } G.gp.save(); G.net.send({ t: 'fun', ...m }); return true; }
  // куда ведёт GPS: следующие ворота, угоняемая машина или покупатель
  get target() { const r = this.race, o = this.o; if (r) { const c = r.r.cp[r.i]; return { x: c[0], z: c[2] }; } return o ? o.phase === 'drive' ? { x: o.to[1], z: o.to[3] } : o.v ? { x: o.v.x, z: o.v.z } : o.at : null; }

  // ---------- гонка ----------
  gate(poi) {
    const v = wheel(), r = RACES.find((x) => x.id === poi?.race); if (!r) return; if (this.race) return; if (!v) { this.open('race'); notify('Гонка начинается за рулём: подъезжайте к воротам на машине или мотоцикле', 'info'); return; }
    if (!v.rig) { notify('В гонке участвуют машины и мотоциклы', 'err'); return; } if (G.job || this.o) { notify(G.job ? 'Сначала закончите работу' : 'Сначала закончите заказ', 'err'); return; } if (!v.engine) { notify('Сначала заведите двигатель', 'err'); return; }
    if (performance.now() < (this.askT || 0)) return; this.askT = performance.now() + 2000; this.tries = 0; this.send({ a: 'race', id: r.id });
  }
  lineUp(id) {
    const r = RACES.find((x) => x.id === id), v = wheel(); if (!r || !v?.rig) { this.send({ a: 'quit' }); return; } const [x, y, z] = r.cp[0], g = G.world.col.floor(x, z, y + 2);
    if (g != null && Math.abs(g - y) < 3) v.rig.put(x, g, z, r.ry); G.player.x = v.x; G.player.z = v.z; this.race = { r, i: 1, t0: performance.now() + 3000, n: 4, v, out: 0 }; G.waypoint = null; this.marks();
  }
  marks() {
    const r = this.race; this.m1 ||= makeMarker('#ffc53d', 5); this.m2 ||= makeMarker('#4dabf7', 4); this.m1.scale.y = 4; this.m2.scale.y = 2.5; this.m2.material.opacity = 0.2; const put = (m, c) => { m.visible = !!c; if (c) m.position.set(c[0], c[1] + 1.8, c[2]); };
    put(this.m1, r && r.r.cp[r.i]); put(this.m2, r && r.r.cp[r.i + 1]); if (r) this.m1.material.color.set(r.i === r.r.cp.length - 1 ? '#ff3045' : '#ffc53d');
  }
  stop(why) { if (!this.race) return; this.race = null; this.marks(); if (why) { this.send({ a: 'quit' }); banner('Гонка окончена', why, 'bad'); sfx.error(); } }
  runRace() {
    const r = this.race, now = performance.now(), ms = now - r.t0, v = wheel(), pl = G.player, N = r.r.cp.length;
    if (G.gp.dead || G.gp.arrested) return this.stop('Вы выбыли'); if (v !== r.v) { r.out ||= now; const left = 15 - (now - r.out) / 1000; if (left <= 0) return this.stop('Вы бросили машину'); this.bar(`Вернитесь в машину: ${Math.ceil(left)} с`, 1 - left / 15); return; } r.out = 0;
    if (ms < 0) { v.speed = v.slx = v.slz = 0; if (v.rig) v.rig.spin0 = 0; const n = Math.ceil(-ms / 1000); if (n !== r.n) { r.n = n; this.count(n); sfx.click(); } this.bar('Приготовьтесь', 0); return; }
    if (r.n) { r.n = 0; this.count('Вперёд!'); sfx.checkpoint(); }
    const c = r.r.cp[r.i]; if (Math.hypot(pl.x - c[0], pl.z - c[2]) < R_CP && Math.abs(pl.y - c[1]) < 9) { this.send({ a: 'cp', i: r.i, ms: Math.round(ms) }); sfx.checkpoint(); if (++r.i >= N) { this.race = null; this.marks(); this.bar(); return; } this.marks(); }
    const s = ms / 1000, k = s <= r.r.gold ? 3 : s <= r.r.silver ? 2 : s <= r.r.bronze ? 1 : 0; if (s > r.r.bronze * 2) return this.stop('Время вышло');
    this.bar(`${clock(ms)} · ворота ${r.i} из ${N - 1}${k ? ` · ${MED[k]} до ${mmss([0, r.r.bronze, r.r.silver, r.r.gold][k])}` : ' · время медалей вышло'}`, (r.i - 1) / (N - 1));
  }

  count(t) { const e = el('', String(t), 'div'); e.id = 'fun-count'; $('fun-count')?.remove(); $('game').append(e); setTimeout(() => e.remove(), 950); }

  // ---------- трюки ----------
  jump() {
    const v = wheel(), a = this.air, now = performance.now(); if (!v?.rig || v.sunk) { this.air = null; return; }
    if (a && Math.hypot(v.x - a.lx, v.z - a.lz) > 12) { this.air = null; return; } if (a) { a.lx = v.x; a.lz = v.z; } // машину перенесли, это не полёт
    if (v.air) { if (!a || a.v !== v) { this.air = { v, x: v.x, y: v.y, z: v.z, t: now, top: v.y, turn: 0, lx: v.x, lz: v.z, low: false, flips: 0 }; return; } a.land = 0; a.top = Math.max(a.top, v.y); if (v.rig.up < -0.4) a.low = true; else if (a.low && v.rig.up > 0.4) { a.low = false; a.flips++; } return; }
    if (!a) return; if (!a.land) { a.land = now; a.x1 = v.x; a.z1 = v.z; a.t1 = now; a.y1 = v.y; return; } if (now - a.land < 350) return; this.air = null;
    const d = Math.hypot(a.x1 - a.x, a.z1 - a.z), t = (a.t1 - a.t) / 1000; if (t < 0.45 || d < 15 || v.rig.up < 0.5 || v.dmg.state === 'wreck' || G.interior || !this.s) return;
    this.send({ a: 'stunt', d: Math.round(d * 10) / 10, h: Math.round(Math.max(0, a.top - Math.min(a.y, a.y1)) * 10) / 10, f: a.flips });
  }

  // ---------- машина на заказ ----------
  ask() { if (G.job || this.race) { notify('Сначала закончите работу или гонку', 'err'); return; } if (isLaw(G.profile.faction)) { notify('Сотрудникам полиции такие заказы не дают', 'err'); return; } if (this.send({ a: 'order' })) this.close(); }
  begin1(m) {
    const P = G.world.paths, pl = G.player, i = [[230, 480], [150, 900], [60, 2500]].reduce((b, [a, c]) => (b >= 0 ? b : P.random(pl.x, pl.z, a, c, true)), -1); if (i < 0) { this.cancel(); notify('Рядом нет подходящей улицы', 'err'); return; }
    this.o = { ...m, until: performance.now() + m.left, at: { x: P.x(i), y: P.y(i), z: P.z(i) }, phase: 'find', v: null }; loadFleet(m.model)?.catch?.(() => {});
    banner('Заказ: ' + name(m.model), `Покупатель даёт ${usd(m.pay)}`, 'lvl'); chat.sys(`[Заказ] Нужна машина ${name(m.model)}. Она стоит в отмеченном месте, замок закрыт: подойдите и нажмите «Взломать». Отвезите её: ${m.to[0]}. Чем целее машина, тем больше денег`); if (m.inv) chat.info('[Заказ] Вам дали отмычку'); sfx.checkpoint();
  }
  cancel(say) { const o = this.o; if (!o) return; this.o = null; this.m3 && (this.m3.visible = false); if (o.v && !o.v.driver && !o.v.disposed) o.v.dispose(); G.net?.send({ t: 'fun', a: 'cancel' }); if (say) { banner('Заказ сорван', say, 'bad'); sfx.error(); } this.bar(); this.draw(); }
  runOrder() {
    const o = this.o, pl = G.player, now = performance.now(), left = o.until - now, v = wheel(); if (G.gp.dead) return this.cancel('Вы погибли'); if (G.gp.arrested) return this.cancel('Вас задержали'); if (left <= 0) return this.cancel('Покупатель не дождался');
    if (o.v && (o.v.disposed || o.v.dmg.state === 'wreck' || o.v.sunk)) return this.cancel('Машина уничтожена');
    if (!o.v && !G.interior && Math.hypot(o.at.x - pl.x, o.at.z - pl.z) < 130 && G.world.loaded(o.at.x, o.at.z)) {
      const s = G.world.roadSpotNear(o.at.x, o.at.z) || o.at, C = G.world.col, sx = -Math.cos(s.ry || 0), sz = Math.sin(s.ry || 0); let k = 0; for (const q of [0.8, 1.6, 2.4, 3.2]) { const g = C.floor(s.x + sx * q, s.z + sz * q, s.y + 1); if (g == null || Math.abs(g - s.y) > 0.12 || C.collide(s.x + sx * q, s.z + sz * q, 1.3, g, 0.62, 1.6).hit) break; k = q; } // к обочине
      o.v = new Vehicle(o.model, fleetColor(o.model), s.x + sx * k, s.z + sz * k, s.ry || 0, { kind: 'parked', locked: true, y: s.y }); o.v.order = true;
    }
    if (v && v.model === o.model && v.kind === 'stolen' && v !== o.v) { if (o.v && !o.v.driver) o.v.dispose(); o.v = v; } // подойдёт и любая другая такая же угнанная
    const drive = !!v && v === o.v && v.kind === 'stolen'; if (drive && o.phase !== 'drive') { o.phase = 'drive'; notify(`Отвезите машину: ${o.to[0]}`, 'ok', 4000); } else if (!drive && o.phase === 'drive' && !pl.vehicle) o.phase = 'back';
    const m = (this.m3 ||= makeMarker('#6df08a', 4)); m.visible = o.phase === 'drive'; if (m.visible) m.position.set(o.to[1], o.to[2] + 0.6, o.to[3]);
    const pill = !drive && o.v && o.v.locked && !pl.vehicle && !G.crime.lockpick && Math.hypot(o.v.x - pl.x, o.v.z - pl.z) < 4.6; if (pill && !this.btn) { this.btn = el('biz-near', `<span>Взломать ${esc(name(o.model))}</span><kbd>K</kbd>`, 'button'); this.btn.onclick = (e) => { e.stopPropagation(); this.pick(); }; $('game').append(this.btn); } else if (!pill) this.unpill();
    const T = mmss(left / 1000); this.bar(drive ? `${o.to[0]} · ${T} · целость ${Math.round(o.v.hp / 10)} %` : o.v ? (o.v.locked ? `Угоните ${name(o.model)} · ${T}` : `Садитесь в ${name(o.model)} · ${T}`) : `Найдите ${name(o.model)} · ${T}`, clamp(1 - left / o.left, 0, 1));
    if (drive && Math.hypot(v.x - o.to[1], v.z - o.to[3]) < 14 && Math.abs(v.speed) < 3 && now > (o.ask || 0)) { o.ask = now + 1500; this.send({ a: 'drop', hp: clamp(v.hp / 1000, 0, 1) }); }
  }
  pick() { if (!this.o?.v) return; this.unpill(); G.crime.startLockpick(this.o.v); }
  unpill() { this.btn?.remove(); this.btn = null; }

  // ---------- ответы сервера ----------
  onNet(m) {
    if (m.err) { notify(m.err, 'err', 4500); if (m.over) { if (this.race) this.stop(); if (this.o) this.cancel(); this.bar(); } return; } if (m.st) this.s = m.st;
    if (m.a === 'race') this.lineUp(m.id); else if (m.a === 'again') { if ((this.tries = (this.tries || 0) + 1) < 60) setTimeout(() => this.send({ a: 'cp', i: m.i, ms: m.ms }), 250); } // сервер ещё не увидел машину у ворот
    else if (m.a === 'order') { G.nb.gain(m); this.begin1(m); }
    else if (m.a === 'record') { if (m.name !== G.profile.name) chat.sys(`[Гонки] ${m.name} — новый рекорд «${RACES.find((r) => r.id === m.id)?.name}»: ${clock(m.ms)}`); }
    else if (m.a === 'finish') {
      const r = RACES.find((x) => x.id === m.id); G.nb.gain(m); sfx.levelup(); banner(m.md ? `${MED[m.md][0].toUpperCase() + MED[m.md].slice(1)}! ${clock(m.ms)}` : `Финиш: ${clock(m.ms)}`, [m.money && usd(m.money), m.record && 'личный рекорд', m.place && `место на сервере: ${m.place}`].filter(Boolean).join(' · ') || `До бронзы: ${mmss(r.bronze)}`, 'lvl');
      chat.sys(`[Гонки] «${r.name}»: ${clock(m.ms)}, ${MED[m.md]}${m.money ? `, ${usd(m.money)}` : ''}. Лучшее время: ${clock(m.best)}`);
    } else if (m.a === 'stunt') {
      G.nb.gain(m); sfx.checkpoint(); banner(m.spot ? `Трамплин ${m.spot} из ${SPOTS.length}` : m.f ? `Переворот${m.f > 1 ? ' ×' + m.f : ''}!` : 'Трюк!', `${num(m.d)} м · высота ${num(m.h)} м${m.money ? ` · ${usd(m.money)}` : ''}${m.vc ? ` · ${m.vc} VC` : ''}`, 'lvl');
    } else if (m.a === 'sold') {
      const o = this.o, v = o?.v; this.o = null; this.m3 && (this.m3.visible = false); this.bar(); G.nb.gain(m); sfx.levelup(); banner('Машина продана', `${usd(m.money || 0)} · целость ${Math.round(m.hp * 100)} %`, 'lvl'); chat.sys(`[Заказ] ${name(m.model)} у покупателя: ${usd(m.money || 0)}. Новый заказ — через 2 минуты`);
      if (v && G.player.vehicle === v) G.gp.exitVehicle(true); setTimeout(() => { if (v && !v.driver && !v.disposed) v.dispose(); }, 2500);
    }
    this.draw();
  }

  bar(text, k = 0) { let b = $('fun-bar'); if (!text) { b?.classList.add('hidden'); this.barT = ''; return; } if (!b) { b = el('', '<div></div><div class="bar small"><div class="bar-fill"></div></div>'); b.id = 'fun-bar'; $('game').append(b); } b.classList.remove('hidden'); b.classList.toggle('foot', !G.player.vehicle); if (this.barT !== text) { this.barT = text; b.firstChild.textContent = text; } b.querySelector('.bar-fill').style.width = k * 100 + '%'; }
  update(dt) {
    if (!G.world?.gta || !G.gp) return; this.jump(); if (this.race) this.runRace(); else if (this.o) this.runOrder(); else if (this.btn) this.unpill();
    const t = performance.now() / 1000; for (const m of [this.m1, this.m3]) if (m?.visible) { m.userData.arrow.rotation.y = t * 2; m.userData.arrow.position.y = 2.4 + Math.sin(t * 3) * 0.25; }
    if (this.root && this.tab === 'order' && this.o && (this.dt1 = (this.dt1 || 0) + dt) > 1) { this.dt1 = 0; this.draw(); }
  }

  // ---------- окно ----------
  tabs() { return [['race', 'Гонки', FLAG], ['stunt', 'Трюки', JUMP], ['order', 'Угон на заказ', KEY]]; }
  open(tab) { const gp = G.gp; if (!gp || gp.dead || G.duel?.active) return; if (this.root) { this.close(); return; } if (!G.world.gta) { notify('Гонки есть только на большой карте', 'err'); return; } this.begin('fun', 'ГОНКИ<i>И ТРЮКИ</i>', this.tabs(), tab || this.tab); if (this.s) G.net.send({ t: 'fun', a: 'state' }); }
  draw(top) { if (!this.root) return; const s = this.sec('goods nb', top), note = (t) => s.append(el('bz-note', t, 'p')); if (!this.s) note('Гонки, трюки и заказы работают только на сервере.'); else this['tab_' + this.tab](s, note); s.scrollTop = this.keep; }
  gps(x, z, t) { this.close(); G.waypoint = { x, z }; notify('GPS: ' + t, 'ok'); }
  tab_race(s, note) {
    const f = this.s; note(`Подъезжайте к старту на машине или мотоцикле и нажмите «Гонка». Бронза — ${usd(400)}, серебро — ${usd(800)}, золото — ${usd(1500)}. За повтор тоже платят.`); if (this.race) s.append(btn('Прервать гонку', () => { this.stop('Вы сошли с трассы'); this.bar(); this.close(); }, 'vs-red'));
    for (const r of RACES) { const b = f.best[r.id], md = f.md[r.id] || 0, l = f.top[r.id] || [], d = Math.hypot(r.cp[0][0] - G.player.x, r.cp[0][2] - G.player.z); s.append(tile(ic(FLAG, COL[md]), r.name, `${r.city} · ${num(r.len / 1000)} км<br><em>золото ${mmss(r.gold)} · серебро ${mmss(r.silver)} · бронза ${mmss(r.bronze)}</em><br>${b ? `Ваше время: ${clock(b)}` : 'Вы ещё не ездили'}${l[0] ? `<br>Рекорд: ${esc(l[0][0])}, ${clock(l[0][1])}` : ''}`, btn(d < 1000 ? `К старту: ${Math.round(d)} м` : `К старту: ${num(d / 1000)} км`, () => this.gps(r.cp[0][0], r.cp[0][2], r.name)), md ? MED[md] : '')); }
  }
  tab_stunt(s, note) {
    const f = this.s; note(`Разгонитесь и взлетите: считается прыжок от 15 метров с приземлением на колёса. Платят за дальность, высоту и перевороты. Найдено трамплинов: ${f.sp.length} из ${SPOTS.length}, за все — 100 VC.`);
    const L = SPOTS.map((q, i) => [i, q, Math.hypot(q[0] - G.player.x, q[2] - G.player.z)]).sort((a, b) => f.sp.includes(a[0]) - f.sp.includes(b[0]) || a[2] - b[2]);
    for (const [i, q, d] of L) { const ok = f.sp.includes(i); s.append(tile(ic(JUMP, ok ? '#6df08a' : '#b197fc'), `Трамплин №${i + 1}`, `${esc(G.world.zoneName(q[0], q[2]) || 'За городом')}<br><em>${num(d / 1000)} км от вас</em>`, btn(ok ? 'Пройден' : 'На карте', () => this.gps(q[0], q[2], `трамплин №${i + 1}`), ok ? 'ok' : ''), ok ? '' : usd(600))); }
  }
  tab_order(s, note) {
    const o = this.o, n = 8 - (this.s.n.order || 0); note('Покупатель просит угнать машину определённой модели. Найдите её по метке, вскройте замок отмычкой и привезите целой. Водительские права не нужны, но полиция может заметить.');
    if (o) s.append(tile(ic(KEY, '#ffc53d'), name(o.model), `Куда: ${esc(o.to[0])}<br><em>до ${usd(o.pay)} · осталось ${mmss((o.until - performance.now()) / 1000)}</em>`, btn('Отменить заказ', () => { this.cancel(); notify('Заказ отменён', 'info'); }), 'В работе'));
    else s.append(tile(ic(KEY, '#6df08a'), 'Новый заказ', `От ${usd(700)} до ${usd(3000)} за машину<br><em>осталось сегодня: ${Math.max(0, n)}</em>`, btn(n > 0 ? 'Взять заказ' : 'Завтра', () => this.ask(), 'gold', n <= 0)));
  }
}
export const fun = G.fun = new Fun();
addEventListener('keydown', (e) => { if (e.code === 'KeyK' && fun.btn && !e.repeat && !['INPUT', 'TEXTAREA'].includes(e.target.tagName)) fun.pick(); });
