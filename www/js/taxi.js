// Такси на своей машине, как в Arizona RP: игрок ставит на свою машину шашку такси и принимает заказы в телефоне.
// Заказы двух видов: от ботов (живут по всей карте, в разных городах и районах) и от других игроков — заказ игрока
// уходит на сервер и его видят все таксисты на смене. Работать можно только на своей машине и только с шашкой на крыше.
import { addJobXp, jobBonus } from './jobxp.js';
import * as THREE from '../lib/three.module.min.js';
import { G, rand, randi, pick, fmtMoney, clamp } from './state.js';
import { Ped } from './entities.js';
import { civilSkins } from './ai.js';
import { chat } from './chat.js';
import { notify } from './ui.js';
import { sfx } from './audio.js';

export // опыт работы «Такси на своей машине»: разряд поднимает оплату ровно так же, как на обычных работах
function taxiPay(sum) {
  const b = jobBonus(G.profile, 'ownTaxi');
  const v = b > 1 ? Math.round(sum * b) : sum;
  const up = addJobXp('ownTaxi', v);
  if (up) { notify(`Новый разряд: Такси на своей машине ${up} · оплата выросла`, 'ok'); chat.info(`[Работа] Такси на своей машине: разряд ${up}`); }
  return v;
}

export const SIGN_PRICE = 2000; // шашка такси: покупается один раз, дальше ставится на любую свою машину бесплатно
// строка состояния внизу экрана (та же, что у работ, но своя: такси — не работа по найму)
function status(text) {
  const bar = document.getElementById('job-bar'), t = document.getElementById('job-text'), pr = document.getElementById('job-prog');
  if (!bar || !t || G.job) return;
  if (!text) { bar.classList.add('hidden'); return; }
  bar.classList.remove('hidden');
  t.textContent = 'Такси: ' + text;
  if (pr?.parentElement) pr.parentElement.classList.add('hidden');
}

const BOT_NAMES = ['Артём', 'Мария', 'Никита', 'Ольга', 'Денис', 'Алина', 'Сергей', 'Ксения', 'Павел', 'Ирина', 'Тимур', 'Дарья', 'Егор', 'Полина'];
// Пассажир должен стоять там, где машина сможет подъехать и остановиться. Места на карте и дома часто лежат
// внутри здания или за забором, поэтому каждая точка ищется на свободном месте у дороги; если такого места нет —
// оно вообще не предлагается в заказе.
const roadNear = (x, z) => {
  const w = G.world;
  if (typeof w?.isOnRoad !== 'function') return true; // в родном городе дороги рядом всегда
  if (w.isOnRoad(x, z)) return true;
  for (let r = 2; r <= 15; r += 3) for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; if (w.isOnRoad(x + Math.cos(a) * r, z + Math.sin(a) * r)) return true; }
  return false;
};
const KERB_CACHE = new Map();
function kerb(x, z) {
  const key = Math.round(x / 4) + ':' + Math.round(z / 4);
  if (KERB_CACHE.has(key)) return KERB_CACHE.get(key);
  const r0 = kerbFind(x, z);
  if (KERB_CACHE.size > 400) KERB_CACHE.clear();
  KERB_CACHE.set(key, r0);
  return r0;
}
function kerbFind(x, z) {
  const w = G.world, col = w?.col;
  const free = (px, pz) => {
    const y = w?.groundY ? w.groundY(px, pz) : 0;
    if (!Number.isFinite(y)) return null;
    if (col?.collide && col.collide(px, pz, 1.2, y, 1.2, 2.2).hit) return null; // машине тут не встать
    return y;
  };
  let y = free(x, z);
  if (y != null && roadNear(x, z)) return { x, y, z };
  for (let r = 3; r <= 18; r += 3) {
    for (let k = 0; k < 8; k++) {
      const a = k * Math.PI / 6, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      y = free(px, pz);
      if (y != null && roadNear(px, pz)) return { x: px, y, z: pz };
    }
  }
  return null;
}
// ВАЖНО: сам список мест считается дёшево и запоминается. Проверку «у дороги и не в стене» делает kerb(), и она
// тяжёлая, поэтому раньше список из пятисот мест проверялся целиком на КАЖДЫЙ заказ — игра замирала на секунду.
// Теперь проверяются только два выбранных места: откуда и куда.
let RAW_CACHE = null, RAW_AT = 0;
const PLACES = () => {
  const now = Date.now();
  if (RAW_CACHE && now - RAW_AT < 60000) return RAW_CACHE;
  const w = G.world, out = [];
  const add = (q, name) => { if (Number.isFinite(q?.x)) out.push({ x: q.x, z: q.z, y: q.y, name }); };
  for (const q of w?.pois || []) if (['shop', 'gas', 'bank', 'hospital', 'police', 'station', 'casino', 'cityhall', 'dealer', 'park', 'arena', 'tuning'].includes(q.type)) add(q, q.name || 'Место');
  for (const h of w?.houses || []) add(h, 'Дом №' + h.id);
  RAW_CACHE = out; RAW_AT = now;
  return out;
};

export class TaxiService {
  constructor() {
    G.taxi = this;
    this.on = false; this.orders = []; this.order = null; this.earned = 0; this.done = 0;
    this.botT = 0; this.offerT = 0; this.ride = null; this.call = null; this.seq = 1;
  }

  // ---------- шашка такси ----------
  // своя машина игрока: та, что сейчас рядом или за рулём (купленная в салоне — owncars.js)
  ownCar() {
    const pl = G.player;
    const mine = (G.gp?.ownedVeh && G.gp.ownedVeh.group?.parent) ? G.gp.ownedVeh : null;
    if (pl.vehicle && this.mine(pl.vehicle)) return pl.vehicle;
    if (mine && Math.hypot(mine.x - pl.x, mine.z - pl.z) < 25) return mine;
    let best = null, bd = 22;
    for (const v of G.vehicles || []) { if (!this.mine(v)) continue; const d = Math.hypot(v.x - pl.x, v.z - pl.z); if (d < bd) { bd = d; best = v; } }
    return best;
  }
  mine(v) { const p = G.profile; return !!v && (v.own || v === G.gp?.ownedVeh || (p.cars || []).some((c) => c && c.id && c.id === v.ownId)); }

  // шапка такси на крышу: → '' если получилось, иначе почему нет
  putSign() {
    const p = G.profile, v = this.ownCar();
    if (!v) return 'Нужна своя машина рядом: купите её в автосалоне и поставьте рядом';
    if (!p.taxiSign) {
      if (p.cash + p.bank < SIGN_PRICE) return `Шашка такси стоит ${fmtMoney(SIGN_PRICE)}`;
      const c = Math.min(p.cash, SIGN_PRICE); p.cash -= c; p.bank -= SIGN_PRICE - c; p.taxiSign = true;
      G.gp?.save?.(); sfx.money?.();
    }
    this.sign(v, true);
    v.taxiSign = true;
    chat.sys('[Такси] Шашка такси поставлена на машину. Заказы — в телефоне, приложение «Такси».');
    return '';
  }

  sign(v, on) {
    if (!v?.m?.root) return;
    if (!on) { if (v.signMesh) { v.m.root.remove(v.signMesh); v.signMesh.traverse((o) => o.geometry?.dispose()); v.signMesh = null; } return; }
    if (v.signMesh) return;
    const b = new THREE.Box3().setFromObject(v.m.root), s = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3());
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(s.x * 0.52, 0.17, 0.3), new THREE.MeshStandardMaterial({ color: '#ffcf33', roughness: 0.5, emissive: '#7a5c00', emissiveIntensity: 0.6 }));
    const tex = signTexture(), face = new THREE.Mesh(new THREE.PlaneGeometry(s.x * 0.5, 0.15), new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
    face.position.z = 0.16;
    const back = face.clone(); back.position.z = -0.16; back.rotation.y = Math.PI;
    g.add(body, face, back);
    g.position.set(c.x, b.max.y + 0.14, c.z);
    g.traverse((o) => { o.castShadow = true; });
    v.m.root.add(g); v.signMesh = g;
  }

  // ---------- смена ----------
  duty(on) {
    if (on) {
      const v = this.ownCar();
      if (!v) { notify('Нужна своя машина рядом — такси работают на своей', 'err'); return false; }
      if (!v.taxiSign) { const e = this.putSign(); if (e) { notify(e, 'err'); return false; } }
      if (!G.profile.licenses?.car) { notify('Нужны водительские права', 'err'); return false; }
      this.on = true; this.earned = 0; this.done = 0; this.orders = []; this.botT = 6;
      chat.sys('[Такси] Вы на смене. Заказы приходят в приложение «Такси» в телефоне.');
      notify('Такси: смена началась', 'ok');
    } else {
      this.on = false; this.cancelOrder('Смена окончена');
      this.orders = []; this.clearRide();
      chat.sys(`[Такси] Смена окончена. Заработано: ${fmtMoney(this.earned)}, поездок: ${this.done}.`);
    }
    return true;
  }

  // ---------- заказы ----------
  // заказ бота: откуда и куда — в разных частях карты, далеко друг от друга
  botOrder() {
    const pl = G.player, all = PLACES();
    if (all.length < 4) return null;
    // пассажир садится недалеко от водителя, а едет в другую часть карты
    const near = all.filter((q) => { const d = Math.hypot(q.x - pl.x, q.z - pl.z); return d > 40 && d < 900; });
    const far = all.filter((q) => { const d = Math.hypot(q.x - pl.x, q.z - pl.z); return d > 1200; });
    // выбираем места, а проверяем только их — по одной паре за раз, пока не найдём обе точки у дороги
    const pickFrom = near.length ? near : all, pickTo = far.length ? far : all;
    for (let i = 0; i < 14; i++) {
      const f0 = pick(pickFrom), t0 = pick(pickTo.filter((q) => q !== f0).length ? pickTo.filter((q) => q !== f0) : pickTo);
      if (!f0 || !t0 || f0 === t0) continue;
      const kf = kerb(f0.x, f0.z); if (!kf) continue;
      const kt = kerb(t0.x, t0.z); if (!kt) continue;
      const from = { x: kf.x, z: kf.z, y: kf.y, name: f0.name };
      const to = { x: kt.x, z: kt.z, y: kt.y, name: t0.name };
      const way = Math.hypot(to.x - from.x, to.z - from.z);
      return { id: 'b' + this.seq++, bot: true, who: pick(BOT_NAMES), from, to, way, sum: fare(way), at: Date.now() };
    }
    return null;
  }

  get list() {
    const now = Date.now();
    this.orders = this.orders.filter((o) => o.bot || now - o.at < 180000); // заказы игроков живут три минуты
    return this.orders;
  }

  // ---------- заказ от игрока ----------
  callTaxi() {
    const pl = G.player;
    if (!G.online && !G.mp) { notify('Заказы от игроков есть только в сетевой игре', 'err'); return false; }
    if (this.call) { notify('Вы уже вызвали такси', 'info'); return false; }
    const all = PLACES(), here = { x: pl.x, z: pl.z, y: pl.y, name: 'Где я стою' };
    const far = all.filter((q) => Math.hypot(q.x - pl.x, q.z - pl.z) > 700);
    let to = G.waypoint ? { x: G.waypoint.x, z: G.waypoint.z, name: 'Моя метка' } : pick(far.length ? far : all);
    if (!to) return null;
    const kt = kerb(to.x, to.z); if (kt) to = { ...to, x: kt.x, z: kt.z, y: kt.y };
    const way = Math.hypot(to.x - here.x, to.z - here.z);
    const o = { x: Math.round(here.x), z: Math.round(here.z), tx: Math.round(to.x), tz: Math.round(to.z), tname: String(to.name || 'Точка').slice(0, 40), sum: fare(way) };
    this.call = { ...o, at: Date.now(), toName: to.name };
    G.net?.taxi?.('call', o);
    chat.sys(`[Такси] Заказ отправлен. Ближайший водитель увидит его в приложении. Поездка: ${to.name}, около ${fmtMoney(o.sum)}.`);
    return true;
  }

  cancelCall() {
    if (!this.call) return;
    G.net?.taxi?.('cancel', {});
    this.call = null;
    notify('Вызов такси отменён', 'info');
  }

  // сообщения сервера
  onNet(m) {
    if (!m) return;
    if (m.e === 'order') {
      if (!this.on) return;
      const o = m.o || {};
      const ord = { id: 'p' + o.id, bot: false, who: o.name || 'Игрок', pid: o.id, from: { x: o.x, z: o.z, name: 'Вызов игрока' }, to: { x: o.tx, z: o.tz, name: o.tname || 'Точка' }, way: Math.hypot(o.tx - o.x, o.tz - o.z), sum: clamp(o.sum || 0, 300, 20000), at: Date.now() };
      if (!this.orders.some((x) => x.id === ord.id)) this.orders.unshift(ord);
      notify(`Новый заказ такси от ${ord.who} · ${fmtMoney(ord.sum)}`, 'ok', 4000);
      sfx.checkpoint?.();
    } else if (m.e === 'gone') {
      this.orders = this.orders.filter((o) => o.pid !== m.id);
    } else if (m.e === 'taken') {
      if (!this.call) return;
      this.call.by = m.name; this.call.state = 'едет к вам';
      chat.sys(`[Такси] Водитель ${m.name} принял заказ и едет к вам.`);
      notify(`Такси ${m.name} едет к вам`, 'ok', 4000);
    } else if (m.e === 'near') {
      if (!this.call) return;
      this.call.state = 'приехал';
      notify('Такси приехало и ждёт вас', 'ok', 5000);
      chat.sys('[Такси] Машина подана. Садитесь — и поездка начнётся.');
    } else if (m.e === 'cancel') {
      if (this.order && this.order.pid === m.id) { this.cancelOrder('Пассажир отменил заказ'); }
      this.orders = this.orders.filter((o) => o.pid !== m.id);
    }
  }

  // водитель берёт заказ
  take(id) {
    const o = this.list.find((x) => x.id === id);
    if (!o) { notify('Заказ уже забрал другой водитель', 'err'); return false; }
    if (this.order) { notify('Сначала закончите текущую поездку', 'err'); return false; }
    const v = this.ownCar();
    if (!v || G.player.vehicle !== v) { notify('Сядьте в свою машину — заказы берут за рулём', 'err'); return false; }
    this.orders = this.orders.filter((x) => x !== o);
    this.order = o;
    if (!o.bot) G.net?.taxi?.('take', { id: o.pid });
    this.toPickup();
    status(`заберите пассажира: ${o.from.name}`);
    chat.sys(`[Такси] Заказ принят: ${o.who}. Заберите пассажира — метка на карте.`);
    return true;
  }

  cancelOrder(why = 'Заказ отменён') {
    const o = this.order;
    status(null);
    if (!o) return;
    if (!o.bot) G.net?.taxi?.('cancel', { id: o.pid });
    this.clearRide();
    this.order = null;
    G.gp?.setAction?.(null);
    notify(why, 'info');
  }

  clearRide() {
    if (this.ride?.ped) { this.ride.ped.dispose?.(); this.ride.ped = null; }
    this.ride = null;
    status(null);
    if (G.gp?.gpsMarker) G.gp.gpsMarker.visible = false;
  }

  toPickup() {
    const o = this.order;
    if (!o) return;
    if (o.bot) {
      if (!this.ride) this.ride = {};
      if (this.ride.ped) this.ride.ped.dispose?.();
      const ped = new Ped(pick(civilSkins()), { kind: 'npc' });
      const kf = kerb(o.from.x, o.from.z);
      if (kf) { o.from.x = kf.x; o.from.z = kf.z; o.from.y = kf.y; }
      ped.x = o.from.x; ped.z = o.from.z; ped.y = o.from.y ?? ped.y; ped.anim = 'wave'; ped.sync?.(0);
      this.ride.ped = ped;
    } else if (!this.ride) this.ride = {};
    this.ride.phase = 'pickup';
    G.waypoint = { x: o.from.x, z: o.from.z };
    notify(`Пассажир ждёт: ${o.from.name}. Метка GPS поставлена`, 'info');
  }

  // ---------- каждый кадр ----------
  update(dt) {
    const pl = G.player, o = this.order, v = this.ownCar();
    if (this.call && !this.call.by && Date.now() - this.call.at > 240000) { this.call = null; notify('Никто не взял заказ — попробуйте ещё раз', 'info'); }
    if (!this.on) return;
    // шашка пропала (машину продали или разбили) — смена заканчивается
    if (!v || !v.taxiSign) { if (this.on) { this.on = false; this.clearRide(); this.order = null; notify('Шашка такси не на машине — смена окончена', 'err'); } return; }
    // боты заказывают такси по всей карте
    this.botT -= dt;
    if (this.botT <= 0) {
      this.botT = rand(14, 26);
      if (!this.order && this.orders.length < 4) { const b = this.botOrder(); if (b) { this.orders.unshift(b); notify(`Заказ: ${b.who}, ${b.from.name} → ${b.to.name} · ${fmtMoney(b.sum)}`, 'info', 3500); sfx.blip?.(); } }
    }
    if (!o || !this.ride) return;
    if (G.player.vehicle !== v) { status('вернитесь в свою машину'); return; }

    if (this.ride.phase === 'pickup') {
      const d = Math.hypot(o.from.x - pl.x, o.from.z - pl.z);
      if (this.ride.ped) this.ride.ped.sync?.(dt);
      if (d < 10 && !o.bot && !this.ride.said) { this.ride.said = true; G.net?.taxi?.('near', { id: o.pid }); }
      if (d < 7 && Math.abs(v.speed) < 2) {
        if (o.bot) {
          const ped = this.ride.ped;
          if (ped) { ped.vehicle = v; ped.vehicleSeat = 1; v.passengers?.set(1, ped); if (ped.group) ped.group.visible = false; }
          chat.say(o.who, '-', pick(['Здравствуйте, мне вот сюда', 'Привет, довезёшь?', 'Добрый день, побыстрее, пожалуйста', 'Спасибо, что приехали!']), pl);
        } else {
          chat.sys(`[Такси] Пассажир ${o.who} садится. Везите: ${o.to.name}.`);
        }
        this.ride.phase = 'drive';
        this.ride.dist = 0;
        this.ride.hp0 = v.hp;
        const k = kerb(o.to.x, o.to.z) || o.to;
        o.to = { ...o.to, x: k.x, z: k.z, y: k.y ?? o.to.y };
        G.waypoint = { x: o.to.x, z: o.to.z };
        notify(`Везите пассажира: ${o.to.name}`, 'info');
        sfx.door?.();
      } else {
        status(`заберите пассажира · ${Math.round(d)} м`);
      }
      return;
    }
    // везём
    this.ride.dist = (this.ride.dist || 0) + Math.abs(v.speed) * dt;
    const d = Math.hypot(o.to.x - pl.x, o.to.z - pl.z);
    status(`пассажир в салоне · до места ${Math.round(d)} м · ${fmtMoney(fare(this.ride.dist))}`);
    if (d < 13 && Math.abs(v.speed) < 2) this.finish();
  }

  finish() {
    const o = this.order, v = this.ownCar(), p = G.profile;
    const way = Math.max(this.ride.dist || 0, o.way * 0.6);
    const hurt = Math.max(0, (this.ride.hp0 ?? v.hp) - v.hp);
    const tip = hurt < 40 && Math.random() < 0.5 ? randi(50, 250) : 0;
    let sum = Math.max(300, Math.round(fare(way) + tip));
    this.earned += sum; this.done++;
    sum = taxiPay(sum);
    if (o.bot) { G.gp?.addMoney?.(sum, 'за поездку на такси'); chat.say(o.who, '-', pick(['Спасибо большое!', 'Вот, держите. Хорошего дня!', 'Быстро доехали, спасибо!']), G.player); }
    else { G.gp?.addMoney?.(sum, 'за поездку на такси'); G.net?.taxi?.('done', { id: o.pid, sum }); chat.sys(`[Такси] Пассажир ${o.who} вышел. Оплата ${fmtMoney(sum)}.`); }
    chat.info(`[Такси] Поездка окончена: ${Math.round(way)} м, ${fmtMoney(sum)}${tip ? ` · чаевые ${fmtMoney(tip)}` : ''}. Всего за смену: ${fmtMoney(this.earned)}.`);
    sfx.money?.();
    if (this.ride?.ped) { v.passengers?.delete(1); this.ride.ped.dispose?.(); }
    this.ride = null; this.order = null;
    G.waypoint = null;
    status(null);
  }
}

// цена поездки: посадка плюс за метр — дальше, значит дороже, как в настоящем такси
export const fare = (m) => Math.round((150 + m * 0.85) / 10) * 10;

// табличка «ТАКСИ» на шашке
let SIGN_TEX = null;
function signTexture() {
  if (SIGN_TEX) return SIGN_TEX;
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#ffcf33'; g.fillRect(0, 0, 256, 64);
  g.fillStyle = '#141414'; g.font = 'bold 44px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('ТАКСИ', 128, 35);
  SIGN_TEX = new THREE.CanvasTexture(c);
  return SIGN_TEX;
}
