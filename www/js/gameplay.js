// RP-механики: места взаимодействия, работы, экономика, транспорт, дома, PayDay.
import * as THREE from '../lib/three.module.min.js';
import { track } from './daily.js';
import { G, rand, randi, pick, fmtMoney, clamp } from './state.js';
import { Vehicle, Ped, makeMarker } from './entities.js';
import { CAR_MODELS, CAR_COLORS, SKINS } from './models.js';
import { dialog, msgBox, confirmBox, notify, expNeed, $ } from './ui.js';
import { chat } from './chat.js';
import { sfx, engineSound } from './audio.js';
import { N, LOT, roadLine, blockCenter } from './world.js';
import { randomRpName, civilSkins } from './ai.js';
import { on } from './input.js';
import { Crime } from './crime.js';
import { Police } from './police.js';
import { Factions, FACTIONS } from './factions.js';
import { Street } from './street.js';

const ITEMS = {
  burger: { name: 'Бургер', price: 40, desc: '+35 сытости' },
  water: { name: 'Вода', price: 15, desc: '+10 сытости, +5 HP' },
  medkit: { name: 'Аптечка', price: 250, desc: '+60 HP' },
  repair: { name: 'Ремкомплект', price: 400, desc: 'Чинит транспорт' },
  canister: { name: 'Канистра 10л', price: 120, desc: 'Заправляет транспорт' },
  lockpick: { name: 'Отмычка', price: 150, desc: 'Взлом машин (/lockpick)' },
};
// предметы, которые нельзя купить, но можно носить
const EXTRA_ITEMS = { bottle: { name: 'Пустая бутылка', desc: 'Сдать в магазине 24/7 по $3' } };
const itemInfo = (k) => ITEMS[k] || EXTRA_ITEMS[k];
const ANIMS = [['beg', 'Просить милостыню (табличка)'], ['handsup', 'Руки вверх'], ['sit', 'Сесть'], ['phone', 'Говорить по телефону'], ['lie', 'Лечь'], ['wave', 'Помахать рукой'], ['stand', 'Встать']];

export class Gameplay {
  constructor() {
    this.points = [];
    this.markers = [];
    this.near = null;
    this.hungerT = 0;
    this.starveT = 0;
    this.payT = 0;
    this.saveT = 0;
    this.ownedVeh = null;
    this.rentVeh = null;
    this.dead = false;
    this.houseOwners = {};
    this.arrested = false;
    G.gp = this;
    G.chat = chat;
    this.setup();
    this.p.inv.lockpick = this.p.inv.lockpick || 0;
    G.crime = new Crime();
    G.police = new Police();
    G.factions = new Factions(this);
    G.street = new Street(this);
    on('punch', () => G.crime.punch());
    on('anim', () => this.animMenu());
    if (!this.p.introShown) {
      this.p.introShown = true;
      // новичка встречает пошаговое обучение (tutorial.js) — окно приветствия только для тех, кто его уже прошёл
      if (this.p.tut) setTimeout(() => msgBox('Добро пожаловать в город', 'Вы приехали в город на поезде без гроша в кармане — в старой одежде и с $50.\n\nС чего начать:\n• Просите милостыню — /beg или кнопка 🎭 → «Просить милостыню»\n• Ищите бутылки в мусорках (/search) и сдавайте в магазине 24/7\n• Бесплатный суп — в лагере бездомных (⛺ на карте)\n• Пособие и работа — в мэрии\n• Накопите на одежду в магазине 24/7\n\nНе нарушайте закон: за преступления вас объявят в розыск ★ и полиция поедет за вами!'), 1500);
    }
  }

  get p() { return G.profile; }

  setup() {
    const w = G.world;
    const H = {
      cityhall: () => this.cityHall(), bank: () => this.bank(false), atm: () => this.bank(true), shop: () => this.shop(),
      gas: () => this.gasStation(), dealer: () => this.dealer(), school: () => this.drivingSchool(), hospital: () => this.hospital(),
      police: () => this.police(), rent: () => this.rent(), loader: () => this.jobMenu('loader'), miner: () => this.jobMenu('miner'),
      taxi: () => this.jobMenu('taxi'), courier: () => this.jobMenu('courier'),
      garbage: () => this.jobMenu('garbage'), bus: () => this.jobMenu('bus'), gardener: () => this.jobMenu('gardener'),
      gang_north: () => G.factions.gangMenu('gang_north'), gang_south: () => G.factions.gangMenu('gang_south'), camp: () => G.street.camp(),
      gang_east: () => G.factions.gangMenu('gang_east'), mafia: () => G.factions.orgMenu('mafia'), fbi: () => G.factions.orgMenu('fbi'),
      army: () => G.factions.orgMenu('army'), gov: () => G.factions.orgMenu('gov'), news: () => G.factions.orgMenu('news'),
      fire: () => G.factions.orgMenu('fire'), casino: () => this.casino(), arena: () => G.duel?.menu(),
    };
    const labels = {
      cityhall: 'Мэрия', bank: 'Банк', atm: 'Банкомат', shop: 'Магазин', gas: 'Заправить', dealer: 'Автосалон', school: 'Автошкола',
      hospital: 'Больница', police: 'Полиция', rent: 'Аренда', loader: 'Работа', miner: 'Работа', taxi: 'Работа', courier: 'Работа',
      garbage: 'Работа', bus: 'Работа', gardener: 'Работа',
      gang_north: 'Штаб банды', gang_south: 'Штаб банды', camp: 'Суп и ночлег',
      gang_east: 'Штаб банды', mafia: 'Особняк', fbi: 'ФБР', army: 'Воинская часть', gov: 'Правительство', news: 'Редакция СМИ',
      fire: 'Пожарная часть', casino: 'Казино', arena: 'Арена: дуэль',
    };
    for (const poi of w.pois) {
      if (!H[poi.type]) continue;
      this.points.push({ x: poi.x, z: poi.z, r: poi.type === 'gas' ? 7 : 2.2, label: labels[poi.type], fn: H[poi.type], car: poi.type === 'gas', type: poi.type, poi });
      if (poi.type !== 'gas') {
        const col = poi.type === 'atm' ? '#3ddc84' : FACTIONS[poi.type]?.color || (poi.type === 'police' ? '#4c6ef5' : '#ffcc00');
        const m = makeMarker(col, poi.type === 'atm' ? 0.6 : 1);
        m.position.set(poi.x, w.groundY(poi.x, poi.z) + 0.6, poi.z);
        this.markers.push(m);
      }
    }
    // дома: часть уже куплена ботами
    for (const h of w.houses) {
      if (!G.online && !G.mp && Math.random() < 0.45) this.houseOwners[h.id] = randomRpName();
      const m = makeMarker('#51cf66', 0.6);
      m.position.set(h.x, w.groundY(h.x, h.z) + 0.6, h.z);
      m.visible = false;
      h.marker = m;
      this.points.push({ x: h.x, z: h.z, r: 1.8, label: 'Дом №' + h.id, fn: () => this.house(h), house: h });
    }
    this.jobMarker = makeMarker('#ff3b3b', 1.4);
    this.jobMarker.visible = false;
    this.gpsMarker = makeMarker('#ffd43b', 1.6);
    this.gpsMarker.visible = false;
  }

  // ---------- Главный цикл ----------
  update(dt) {
    const p = this.p, pl = G.player;
    G.crime.update(dt);
    G.police.update(dt);
    G.factions.update(dt);
    G.street.update(dt);
    if (this.dead) return;
    // маркеры
    const t = performance.now() / 1000;
    for (const m of [...this.markers, this.jobMarker, this.gpsMarker]) {
      m.userData.arrow.position.y = 2.4 + Math.sin(t * 3) * 0.25;
      m.userData.arrow.rotation.y = t * 2;
    }
    for (const h of G.world.houses) h.marker.visible = Math.hypot(h.x - pl.x, h.z - pl.z) < 45;
    // GPS
    if (G.waypoint) {
      this.gpsMarker.visible = true;
      this.gpsMarker.position.set(G.waypoint.x, G.world.groundY(G.waypoint.x, G.waypoint.z) + 0.6, G.waypoint.z);
      if (Math.hypot(G.waypoint.x - pl.x, G.waypoint.z - pl.z) < 6) { G.waypoint = null; notify('Вы прибыли к метке GPS', 'ok'); sfx.checkpoint(); }
    } else this.gpsMarker.visible = false;
    // ближайшая точка
    let best = null, bd = 1e9;
    const inCar = !!pl.vehicle;
    const here = G.interior?.id;
    for (const pt of this.points) {
      if (inCar && !pt.car) continue;
      if (pt.int !== here) continue; // точки внутри зданий — только там (interiors.js)
      const d = Math.hypot(pt.x - pl.x, pt.z - pl.z);
      if (d < pt.r && d < bd) { bd = d; best = pt; }
    }
    if (G.job) this.updateJob(dt, best);
    else this.setAction(best);
    // голод
    this.hungerT += dt;
    if (this.hungerT > 25) { this.hungerT = 0; p.hunger = Math.max(0, p.hunger - 1); if (p.hunger === 20) notify('Вы проголодались. Купите еду в магазине 24/7', 'err'); }
    if (p.hunger <= 0) { this.starveT += dt; if (this.starveT > 3) { this.starveT = 0; pl.hurt(1, 'Голод'); } }
    // PayDay каждые 5 минут
    this.payT += dt;
    p.playedMin += dt / 60;
    track('time', dt / 60);
    if (this.payT >= 300) { this.payT = 0; this.payday(); }
    if (this.arrested) this.setAction(null);
    // смерть
    if (p.health <= 0) this.die();
    // авто-сохранение
    this.saveT += dt;
    if (this.saveT > 15) { this.saveT = 0; this.save(); }
  }

  setAction(pt, labelOverride) {
    this.near = pt;
    const b = $('btn-action');
    if (pt) {
      b.classList.remove('hidden');
      $('action-label').textContent = labelOverride || pt.label;
    } else b.classList.add('hidden');
  }

  action() {
    if (this.dead) return;
    if (this.near) { sfx.click(); this.near.fn(); }
  }

  // ---------- Казино ----------
  casino() {
    const p = this.p;
    if (p.level < 2) { notify('Вход в казино с 2 уровня', 'err'); return; }
    const bets = [100, 500, 1000, 5000];
    dialog({
      title: 'Казино «Золотая фишка»', text: `Наличные: ${fmtMoney(p.cash)}. Выберите игру и ставку.`,
      items: [
        ...bets.map((b) => ({ label: `Рулетка: красное/чёрное`, right: fmtMoney(b), g: 'roul', b })),
        ...bets.slice(0, 3).map((b) => ({ label: 'Кости: больше 7 (x2.4)', right: fmtMoney(b), g: 'dice', b })),
        ...bets.slice(0, 3).map((b) => ({ label: 'Слоты «777» (до x10)', right: fmtMoney(b), g: 'slot', b })),
      ],
    }).then((r) => {
      if (!r.ok) return;
      const { g, b } = r.item;
      if (!this.spend(b)) return;
      let win = 0, txt = '';
      if (g === 'roul') {
        const n = randi(0, 36), red = n && [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36].includes(n);
        const mine = pick(['красное', 'чёрное']);
        const res = n === 0 ? 'зеро' : red ? 'красное' : 'чёрное';
        txt = `Вы поставили на ${mine}. Выпало ${n} (${res}).`;
        if (res === mine) win = b * 2;
      } else if (g === 'dice') {
        const a = randi(1, 6), c = randi(1, 6);
        txt = `Кубики: ${a} + ${c} = ${a + c}.`;
        if (a + c > 7) win = Math.round(b * 2.4);
      } else {
        const sym = ['🍒', '🍋', '🔔', '💎', '7️⃣'];
        const s3 = [pick(sym), pick(sym), pick(sym)];
        txt = s3.join(' ');
        if (s3[0] === s3[1] && s3[1] === s3[2]) win = b * (s3[0] === '7️⃣' ? 10 : 5);
        else if (s3[0] === s3[1] || s3[1] === s3[2]) win = Math.round(b * 1.5);
      }
      chat.me(p.name, g === 'roul' ? 'сделал ставку на рулетке' : g === 'dice' ? 'бросил кости' : 'дёрнул ручку игрового автомата');
      if (win) { this.addMoney(win, 'выигрыш'); msgBox('Казино', `${txt}\n\nВыигрыш: ${fmtMoney(win)}!`); }
      else msgBox('Казино', `${txt}\n\nСтавка проиграна.`);
      this.save();
    });
  }

  save() {
    const pl = G.player;
    this.p.pos = pl.vehicle ? { x: pl.vehicle.x, z: pl.vehicle.z } : { x: pl.x, z: pl.z };
    if (this.ownedVeh) this.ownedVeh.rec.fuel = this.ownedVeh.fuel;
    G.saveProfile?.();
  }

  addMoney(v, reason = '') {
    this.p.cash += v;
    if (v > 0) { sfx.money(); notify(`+${fmtMoney(v)} ${reason}`, 'ok', 2500); track('earn', v); }
  }

  spend(v) {
    if (this.p.cash < v) { notify(`Недостаточно денег. Нужно ${fmtMoney(v)}`, 'err'); return false; }
    this.p.cash -= v;
    return true;
  }

  // ---------- PayDay ----------
  payday() {
    const p = this.p;
    sfx.levelup();
    track('payday');
    chat.sys('__________Банковский чек__________');
    const interest = Math.min(500, Math.floor(p.bank * 0.005));
    const benefit = p.level <= 3 ? 150 : 0;
    const salary = G.job ? 100 : 0;
    const fsal = G.factions?.salary() || 0;
    p.bank += interest + benefit + salary + fsal;
    p.exp += 1;
    chat.info(`Проценты по вкладу: ${fmtMoney(interest)}${benefit ? ` | Пособие новичку: ${fmtMoney(benefit)}` : ''}${salary ? ` | Надбавка от работы: ${fmtMoney(salary)}` : ''}`);
    if (fsal) chat.info(`Зарплата (${FACTIONS[p.faction].name}, ${G.factions.rankName()}): ${fmtMoney(fsal)}`);
    chat.info(`Баланс в банке: ${fmtMoney(p.bank)} | Опыт: ${p.exp}/${expNeed(p.level)}`);
    chat.sys('___________________________________');
    if (p.exp >= expNeed(p.level)) {
      p.exp = 0; p.level++;
      notify(`Поздравляем! Новый уровень: ${p.level}`, 'ok', 5000);
      chat.sys(`Поздравляем! Вы достигли ${p.level} уровня!`);
    } else notify('PayDay! Опыт +1', 'info');
  }

  // ---------- Смерть / здоровье ----------
  die() {
    if (this.dead) return;
    this.dead = true;
    const pl = G.player;
    if (pl.vehicle) this.exitVehicle(true);
    pl.setCarry(null);
    if (G.job && (G.job.type === 'loader' || G.job.type === 'miner')) G.job.step = 0;
    if (G.street?.begging) G.street.stopBeg(true);
    if (G.crime?.wanted) { G.crime.clear(true); chat.info('Вы потеряли сознание. Розыск снят.'); }
    G.crime?.robbery && G.crime.endRobbery(false);
    pl.anim = 'lie';
    $('death').classList.remove('hidden');
    setTimeout(() => G.interiors?.leave(true, false), 3900);
    setTimeout(() => {
      $('death').classList.add('hidden');
      const hosp = G.world.pois.find((x) => x.type === 'hospital');
      pl.x = hosp.x; pl.z = hosp.z + 4;
      const fee = Math.min(this.p.cash, 100);
      this.p.cash -= fee;
      this.p.health = 100;
      this.p.hunger = Math.max(this.p.hunger, 30);
      this.dead = false;
      pl.anim = 'walk';
      chat.info(`Вас вылечили в больнице. Счёт за лечение: ${fmtMoney(fee)}`);
    }, 4000);
  }

  // ---------- Транспорт ----------
  tryEnter(target = null) {
    const pl = G.player;
    if (this.dead || this.arrested || pl.anim === 'cuffed' || (G.police?.jailT > 0)) return;
    if (pl.vehicle) { this.exitVehicle(); return; }
    if (G.duel?.active || G.interior) return;
    if (pl.carry) { notify('Сначала отнесите груз', 'err'); return; }
    let best = target && G.vehicles.includes(target) ? target : null;
    let bd = best ? Math.hypot(best.x - pl.x, best.z - pl.z) - best.spec.len * 0.3 : 4.5;
    if (!best) for (const v of G.vehicles) { const d = Math.hypot(v.x - pl.x, v.z - pl.z) - v.spec.len * 0.3; if (d < bd) { bd = d; best = v; } }
    if (!best) { notify('Рядом нет транспорта', 'err'); return; }
    if (bd >= 7) { notify('Подойдите ближе к транспорту', 'err'); return; }
    const v = best;
    if (v.kind === 'remote' || (v.driver && v.driver !== pl)) { this.enterPassenger(v); return; }
    const mine = v.owner === this.p.name;
    if (v.kind === 'remote') { notify('Это транспорт другого игрока', 'err'); return; }
    let stolen = false;
    if (v.kind === 'traffic') {
      // угон с водителем
      if (v.pursuit) { const i = G.police.cars.indexOf(v); if (i >= 0) G.police.cars.splice(i, 1); v.pursuit = null; }
      G.crime.carjack(v);
      stolen = true;
    } else if (v.kind === 'parked') {
      if (v.locked) { notify('Машина закрыта. Взломать: /lockpick (нужна отмычка, магазин 24/7)', 'err'); return; }
      v.kind = 'stolen'; stolen = true;
    } else if (v.kind === 'stolen') stolen = true;
    else if (v.kind === 'job' && v.faction && v.faction !== this.p.faction) { notify('Это служебный транспорт', 'err'); return; }
    if (!mine && !stolen) { notify('Это не ваш транспорт', 'err'); return; }
    if (v.locked) { notify('Транспорт закрыт. Нажмите 🔒 рядом с машиной (/lock)', 'err'); return; }
    if (G.street?.begging) G.street.stopBeg(true);
    pl.anim = 'walk';
    if (!stolen && v.kind !== 'rent' && !this.p.licenses.car && v.spec.kind !== 'bike') {
      notify('У вас нет водительских прав! Получите их в автошколе', 'err');
      return;
    }
    // Персонаж подходит к водительской двери и садится с плавной анимацией.
    if (v.entering && v.entering !== pl) { notify('Кто-то уже садится в эту машину', 'err'); return; }
    const [doorX, doorZ] = v.exitPoint();
    v.entering = pl;
    pl.x = doorX; pl.z = doorZ;
    pl.ry = Math.atan2(v.x - doorX, v.z - doorZ);
    pl.vehicleAction = { type: 'enter', vehicle: v, time: 1.15, duration: 1.15, stolen };
    pl.anim = 'enterCar';
    pl.busy = 1.15;
    pl.h.actionP = 0;
    sfx.door();
    v.onDamage = () => {};
    if (!v.engine) notify(stolen ? 'Заведите напрямую: 🔑 (/engine)' : 'Нажмите 🔑 чтобы завести двигатель (/engine)', 'info');
  }

  enterPassenger(v) {
    const pl = G.player;
    if (this.dead || this.arrested || pl.anim === 'cuffed' || G.police?.jailT > 0 || G.duel?.active || G.interior || pl.carry) {
      notify('Сейчас нельзя садиться в транспорт', 'err'); return false;
    }
    if (!v || !v.driver || v.driver === pl || !G.net?.connected) { notify('В этой машине нет водителя', 'err'); return false; }
    if (v.locked) { notify('Машина закрыта', 'err'); return false; }
    if (v.spec.kind === 'bike' || v.spec.seats <= 1) { notify('В этом транспорте нет пассажирских мест', 'err'); return false; }
    if (Math.hypot(v.x - pl.x, v.z - pl.z) > 7) { notify('Подойдите ближе к пассажирской двери', 'err'); return false; }
    let seat = 0;
    for (let n = 1; n < v.spec.seats; n++) {
      const occupant = v.passengers.get(n);
      const remoteOccupied = [...G.remotes.values()].some((r) => r !== pl && r.vehicle === v && r.vehicleSeat === n);
      const reserved = !!(v.networkBlockedSeats & (1 << n));
      if ((!occupant || occupant === pl) && !remoteOccupied && !reserved) { seat = n; break; }
    }
    if (!seat) { notify('Все пассажирские места заняты', 'err'); return false; }
    const [doorX, doorZ] = v.exitPoint(seat);
    pl.x = doorX; pl.z = doorZ;
    pl.ry = Math.atan2(v.x - doorX, v.z - doorZ);
    pl.vehicleAction = { type: 'enter', vehicle: v, seat, time: 0.9, duration: 0.9 };
    pl.anim = 'enterCar'; pl.busy = 0.9; pl.h.actionP = 0;
    v.passengers.set(seat, pl);
    sfx.door();
    return true;
  }

  exitVehicle(force = false) {
    const pl = G.player, v = pl.vehicle;
    if (!v) return;
    if (!force && Math.abs(v.speed) > 4) { notify('Остановитесь, чтобы выйти', 'err'); return; }
    const seat = pl.vehicleSeat || 0;
    const [x, z] = v.exitPoint(seat);
    const r = G.world.collide(x, z, 0.4);
    if (seat === 0) { v.driver = null; v.speed = 0; }
    else v.passengers.delete(seat);
    pl.vehicle = null; pl.vehicleSeat = null;
    pl.x = r.x; pl.z = r.z; pl.ry = v.ry;
    if (!force) {
      pl.vehicleAction = { type: 'exit', vehicle: v, time: 0.95, duration: 0.95 };
      pl.anim = 'exitCar'; pl.busy = 0.95; pl.h.actionP = 0;
      if (seat === 0) engineSound(false);
      sfx.door();
      return;
    }
    pl.anim = 'walk'; pl.busy = 0;
    if (seat === 0) engineSound(false);
    sfx.door();
  }

  toggleEngine() {
    const v = G.player.vehicle;
    if (!v) return;
    if (v.fuel <= 0) { notify('Бак пуст! Используйте канистру или доберитесь до АЗС', 'err'); return; }
    if ((G.player.vehicleSeat || 0) > 0 || v.driver !== G.player) { notify('Двигателем управляет водитель', 'err'); return; }
    v.engine = !v.engine;
    chat.me(this.p.name, v.engine ? 'вставил ключ в замок зажигания и завёл двигатель' : 'заглушил двигатель');
    if (!v.engine) engineSound(false);
    sfx.click();
  }

  toggleLock(target = null) {
    const pl = G.player;
    let v = target || pl.vehicle;
    if (!v) {
      v = G.vehicles.find((x) => x.owner === this.p.name && Math.hypot(x.x - pl.x, x.z - pl.z) < 12);
    }
    if (!v || v.owner !== this.p.name || (target && Math.hypot(v.x - pl.x, v.z - pl.z) > 12)) { notify('Рядом нет вашего транспорта', 'err'); return; }
    v.locked = !v.locked;
    sfx.lock();
    notify(v.locked ? 'Транспорт закрыт' : 'Транспорт открыт', 'info', 1500);
  }

  horn() { if (G.player.vehicle) { sfx.horn(); G.net?.event('horn'); } }

  // точка на дороге рядом с (x,z)
  roadSpotNear(x, z) {
    let best = null, bd = 1e9;
    for (let i = 0; i <= N; i++) for (let j = 0; j < N; j++) {
      const cands = [[roadLine(i) + 3.4, blockCenter(j), 0], [blockCenter(j), roadLine(i) + 3.4, Math.PI / 2]];
      for (const [cx, cz, ry] of cands) {
        for (const off of [-20, 0, 20]) {
          const px = ry === 0 ? cx : cx + off, pz = ry === 0 ? cz + off : cz;
          const d = Math.hypot(px - x, pz - z);
          if (d < bd && d > 5) {
            const busy = G.vehicles.some((v) => Math.hypot(v.x - px, v.z - pz) < 6);
            if (!busy) { bd = d; best = { x: px, z: pz, ry }; }
          }
        }
      }
    }
    return best;
  }

  spawnOwnedCar(index = 0) {
    const rec = this.p.cars[index];
    if (!rec) { notify('У вас нет личного транспорта', 'err'); return; }
    if (this.ownedVeh) {
      if (G.player.vehicle === this.ownedVeh) { notify('Вы уже в своём транспорте', 'err'); return; }
      this.ownedVeh.rec.fuel = this.ownedVeh.fuel;
      this.ownedVeh.dispose();
    }
    const s = this.roadSpotNear(G.player.x, G.player.z);
    const v = new Vehicle(rec.model, rec.color, s.x, s.z, s.ry, { kind: 'owned', owner: this.p.name, fuel: rec.fuel ?? CAR_MODELS[rec.model].tank });
    v.rec = rec;
    this.ownedVeh = v;
    G.waypoint = { x: s.x, z: s.z };
    notify(`${CAR_MODELS[rec.model].name} доставлен. Метка на карте`, 'ok');
  }

  carMenu() {
    if (!this.p.cars.length) { msgBox('Мой транспорт', 'У вас нет личного транспорта.\nКупить машину можно в автосалоне (иконка 🚗 на карте).'); return; }
    dialog({
      title: 'Мой транспорт',
      items: this.p.cars.map((c) => ({ label: CAR_MODELS[c.model].name, right: Math.round(c.fuel ?? 0) + 'л' })),
      ok: 'Вызвать',
    }).then((r) => { if (r.ok) this.spawnOwnedCar(r.index); });
  }

  fill() {
    const v = G.player.vehicle;
    if (!v) { notify('Заправлять можно только находясь в транспорте', 'err'); return; }
    const need = Math.ceil(v.spec.tank - v.fuel);
    if (need <= 0) { notify('Бак полон', 'info'); return; }
    const cost = need * 3;
    confirmBox('АЗС', `Заправить ${need} л за ${fmtMoney(cost)}?\nЦена: $3 за литр`, 'Заправить', 'Отмена').then((ok) => {
      if (!ok || !this.spend(cost)) return;
      v.fuel = v.spec.tank;
      sfx.money();
      chat.me(this.p.name, 'вставил пистолет в бак и заправил транспорт');
    });
  }

  // ---------- Места ----------
  cityHall() {
    const p = this.p;
    dialog({
      title: 'Мэрия',
      items: [
        { label: 'Центр занятости (список работ)' },
        { label: 'Пособие для новичков', right: p.benefitTaken ? 'получено' : '$300' },
        { label: 'Сменить имя', right: '$5.000' },
        { label: 'Информация о городе' },
        { label: 'Лицензия на оружие', right: p.licenses?.gun ? 'есть' : '$3.000' },
      ],
    }).then((r) => {
      if (!r.ok) return;
      if (r.index === 0) this.jobsList();
      if (r.index === 1) {
        if (p.benefitTaken) { notify('Вы уже получали пособие', 'err'); return; }
        p.benefitTaken = true; this.addMoney(300, 'пособие');
        chat.info('Вы получили пособие для новичков. Удачи в городе!');
      }
      if (r.index === 2) {
        dialog({ title: 'Смена имени', text: 'Введите новое имя в формате Имя_Фамилия.\n(Смена имени отразится в чате и над головой)', input: { placeholder: 'Ivan_Petrov' }, ok: 'Сменить' }).then((r2) => {
          if (!r2.ok) return;
          if (!/^[A-Z][a-z]{1,15}_[A-Z][a-z]{1,15}$/.test(r2.value)) { notify('Неверный формат имени (пример: Ivan_Petrov)', 'err'); return; }
          if (!this.spend(5000)) return;
          G.renameProfile?.(r2.value);
        });
      }
      if (r.index === 4) G.weapons?.licenseMenu();
      if (r.index === 3) msgBox('Город', 'Добро пожаловать в штат Vexorium!\n\n• Начните с работы грузчика на складе или шахтёра.\n• Получите права в автошколе, чтобы работать таксистом и доставщиком.\n• Каждые 5 минут — PayDay: опыт и проценты по вкладу.\n• Следите за сытостью — покупайте еду в магазине 24/7.\n• Отыгрывайте роль: используйте /me, /do, /try.');
    });
  }

  jobsList() {
    const jobs = [['loader', 'Грузчик (склад)', '1 lvl'], ['miner', 'Шахтёр (шахта)', '1 lvl'], ['taxi', 'Таксист (нужны права)', '2 lvl'], ['courier', 'Доставщик (нужны права)', '2 lvl'], ['garbage', 'Мусорщик (переработка)', '1 lvl'], ['gardener', 'Садовник (Вексор-Хиллз)', '1 lvl'], ['bus', 'Водитель маршрутки (нужны права)', '2 lvl']];
    dialog({ title: 'Центр занятости', text: 'Выберите работу — на карте появится метка.', items: jobs.map((j) => ({ label: j[1], right: j[2] })), ok: 'Метка GPS' }).then((r) => {
      if (!r.ok) return;
      const poi = G.world.pois.find((x) => x.type === jobs[r.index][0]);
      G.waypoint = { x: poi.x, z: poi.z };
      notify('Метка установлена: ' + poi.name, 'info');
    });
  }

  bank(atm) {
    const p = this.p;
    const items = [{ label: 'Баланс' }, { label: 'Снять наличные' }, { label: 'Положить на счёт' }];
    if (!atm) items.push({ label: 'Перевод игроку (по ID)' });
    dialog({ title: atm ? 'Банкомат' : 'Банк', text: `Наличные: ${fmtMoney(p.cash)}\nНа счёте: ${fmtMoney(p.bank)}`, items }).then(async (r) => {
      if (!r.ok) return;
      if (r.index === 0) msgBox('Баланс', `На счёте: ${fmtMoney(p.bank)}\nНаличные: ${fmtMoney(p.cash)}`);
      if (r.index === 1 || r.index === 2) {
        const r2 = await dialog({ title: r.index === 1 ? 'Снять' : 'Положить', text: 'Введите сумму', input: { type: 'number', placeholder: '1000' }, ok: 'Готово' });
        const v = Math.floor(Number(r2.value));
        if (!r2.ok || !(v > 0)) return;
        if (r.index === 1) {
          if (p.bank < v) { notify('Недостаточно средств на счёте', 'err'); return; }
          p.bank -= v; p.cash += v;
        } else {
          if (p.cash < v) { notify('Недостаточно наличных', 'err'); return; }
          p.cash -= v; p.bank += v;
        }
        sfx.money();
        notify(`Операция выполнена. На счёте: ${fmtMoney(p.bank)}`, 'ok');
      }
      if (r.index === 3) this.transferDialog(true);
    });
  }

  async transferDialog(fromBank) {
    const r = await dialog({ title: 'Перевод', text: 'Введите ID и сумму через пробел\nПример: 12 500', input: { placeholder: 'ID сумма' }, ok: 'Перевести' });
    if (!r.ok) return;
    const [id, sum] = r.value.split(/\s+/).map(Number);
    this.pay(id, sum, fromBank);
  }

  pay(id, sum, fromBank = false) {
    const p = this.p;
    sum = Math.floor(sum);
    if (!(id > 0) || !(sum > 0)) { chat.info('Используйте: /pay [id] [сумма]'); return; }
    if (sum > 100000) { notify('Максимум $100.000 за раз', 'err'); return; }
    const remote = G.remotes.get(id);
    const bot = G.ai.bots.find((b) => b.id === id);
    const target = remote || bot;
    if (!target) { notify('Игрок с таким ID не найден', 'err'); return; }
    if (!fromBank && Math.hypot(target.x - G.player.x, target.z - G.player.z) > 6) { notify('Игрок слишком далеко', 'err'); return; }
    if (fromBank) { if (p.bank < sum) { notify('Недостаточно средств', 'err'); return; } p.bank -= sum; }
    else { if (p.cash < sum) { notify('Недостаточно наличных', 'err'); return; } p.cash -= sum; }
    if (!fromBank) chat.me(p.name, `передал ${target.name} деньги`);
    chat.money(`Вы передали ${fmtMoney(sum)} игроку ${target.name}[${id}]`);
    if (remote) { this.save(); G.net?.pay(id, sum); }
    else setTimeout(() => chat.say(bot.name, bot.id, pick(['Спасибо!', 'О, благодарю', 'Спасибо, брат']), bot), 1200);
  }

  shop() {
    const p = this.p;
    const keys = Object.keys(ITEMS);
    dialog({
      title: 'Магазин 24/7',
      items: [...keys.map((k) => ({ label: `${ITEMS[k].name} — ${ITEMS[k].desc}`, right: fmtMoney(ITEMS[k].price) })), { label: 'Магазин одежды (смена скина)', right: '👕' }, { label: 'Сдать бутылки', right: `${p.inv.bottle || 0} шт × $3` }, { label: 'Ограбить кассу (/rob)', color: '#ff8787' }],
      ok: 'Купить',
    }).then((r) => {
      if (!r.ok) return;
      if (r.index === keys.length) { this.clothes(); return; }
      if (r.index === keys.length + 1) { G.street.sellBottles(); return; }
      if (r.index === keys.length + 2) { G.crime.rob(); return; }
      const k = keys[r.index];
      if (!this.spend(ITEMS[k].price)) return;
      p.inv[k] = (p.inv[k] || 0) + 1;
      sfx.money();
      notify(`Куплено: ${ITEMS[k].name}. Инвентарь: 🎒`, 'ok');
      setTimeout(() => this.shop(), 200);
    });
  }

  clothes() {
    const list = SKINS.filter((s) => !s.hidden && !s.start);
    const owned = this.p.wardrobe || (this.p.wardrobe = []);
    dialog({ title: 'Магазин одежды', text: `Наличные: ${fmtMoney(this.p.cash)}`, items: list.map((s) => ({ label: `${s.name} (${s.gender === 'f' ? 'жен.' : 'муж.'})`, right: s.id === this.p.skin ? 'надето' : owned.includes(s.id) ? 'куплено' : fmtMoney(s.price ?? 500) })), ok: 'Купить' }).then((r) => {
      if (!r.ok) return;
      const s = list[r.index];
      if (s.id === this.p.skin) return;
      if (!owned.includes(s.id)) { if (!this.spend(s.price ?? 500)) return; owned.push(s.id); }
      if (this.p.faction && this.p.duty) { this.p.civSkin = s.id; notify('Одежда куплена. Снимите форму, чтобы её надеть', 'info'); return; }
      this.p.skin = s.id;
      this.p.civSkin = s.id;
      G.player.setSkin(s.id);
      sfx.money();
      chat.me(this.p.name, 'переоделся в новую одежду');
      G.net?.sendNow?.();
    });
  }

  inventory() {
    const p = this.p;
    const keys = Object.keys({ ...ITEMS, ...EXTRA_ITEMS }).filter((k) => p.inv[k] > 0);
    if (!keys.length) { msgBox('Инвентарь', 'Инвентарь пуст.\nКупите еду и предметы в магазине 24/7.'); return; }
    dialog({ title: 'Инвентарь', items: keys.map((k) => ({ label: itemInfo(k).name + ' — ' + itemInfo(k).desc, right: 'x' + p.inv[k] })), ok: 'Использовать' }).then((r) => {
      if (r.ok) this.useItem(keys[r.index]);
    });
  }

  useItem(k) {
    const p = this.p, pl = G.player;
    if (!p.inv[k]) { notify('У вас нет: ' + itemInfo(k).name, 'err'); return; }
    if (k === 'bottle') { notify('Бутылки сдаются в магазине 24/7', 'info'); return; }
    if (k === 'lockpick') { G.crime.startLockpick(); return; }
    if (k === 'burger') { p.hunger = Math.min(100, p.hunger + 35); chat.me(p.name, 'съел бургер'); sfx.eat(); track('eat'); }
    else if (k === 'water') { p.hunger = Math.min(100, p.hunger + 10); p.health = Math.min(100, p.health + 5); chat.me(p.name, 'выпил воды'); sfx.eat(); track('eat'); }
    else if (k === 'medkit') { if (p.health >= 100) { notify('Вы здоровы', 'info'); return; } p.health = Math.min(100, p.health + 60); chat.me(p.name, 'использовал аптечку'); }
    else if (k === 'repair' || k === 'canister') {
      const v = pl.vehicle || G.vehicles.find((x) => x.owner === p.name && Math.hypot(x.x - pl.x, x.z - pl.z) < 6);
      if (!v) { notify('Рядом нет вашего транспорта', 'err'); return; }
      if (k === 'repair') { v.hp = 1000; chat.me(p.name, 'достал ремкомплект и починил транспорт'); }
      else { v.fuel = Math.min(v.spec.tank, v.fuel + 10); chat.me(p.name, 'залил бензин из канистры'); }
    }
    p.inv[k]--;
  }

  gasStation() { this.fill(); }

  dealer() {
    const list = Object.entries(CAR_MODELS).filter(([, s]) => s.price > 0);
    dialog({
      title: 'Автосалон',
      text: `Наличные: ${fmtMoney(this.p.cash)} · Банк: ${fmtMoney(this.p.bank)}\nОплата с банковского счёта или наличными.`,
      items: list.map(([k, s]) => ({ label: `${s.name} · ${Math.round(s.maxSpeed * 3.6)} км/ч`, right: fmtMoney(s.price) })),
      ok: 'Купить',
    }).then(async (r) => {
      if (!r.ok) return;
      const [model, spec] = list[r.index];
      if (!this.p.licenses.car) { notify('Для покупки нужны водительские права (автошкола)', 'err'); return; }
      if (this.p.cars.length >= 3) { notify('Максимум 3 машины', 'err'); return; }
      const rc = await dialog({ title: 'Цвет', items: CAR_COLORS.map((c, i) => ({ label: '■■■■■■  цвет ' + (i + 1), color: c })), ok: 'Далее' });
      if (!rc.ok) return;
      const total = this.p.cash + this.p.bank;
      if (total < spec.price) { notify(`Недостаточно денег. Нужно ${fmtMoney(spec.price)}`, 'err'); return; }
      if (!(await confirmBox('Покупка', `Купить ${spec.name} за ${fmtMoney(spec.price)}?`, 'Купить', 'Отмена'))) return;
      const fromCash = Math.min(this.p.cash, spec.price);
      this.p.cash -= fromCash;
      this.p.bank -= spec.price - fromCash;
      this.p.cars.push({ model, color: CAR_COLORS[rc.index], fuel: spec.tank });
      sfx.levelup();
      chat.sys(`Поздравляем с покупкой ${spec.name}! Вызвать транспорт: телефон → Транспорт или /car`);
      this.spawnOwnedCar(this.p.cars.length - 1);
    });
  }

  async drivingSchool() {
    const p = this.p;
    if (p.licenses.car) { msgBox('Автошкола', 'У вас уже есть водительские права категории B.'); return; }
    const ok = await confirmBox('Автошкола', 'Теоретический экзамен на права категории B.\nСтоимость: $300\nНужно ответить правильно минимум на 4 из 5 вопросов.', 'Начать', 'Отмена');
    if (!ok || !this.spend(300)) return;
    const Q = [
      ['На красный сигнал светофора нужно:', ['Остановиться', 'Ускориться', 'Посигналить'], 0],
      ['Максимальная скорость в городе:', ['60 км/ч', '120 км/ч', 'Без ограничений'], 0],
      ['По какой стороне дороги движение в штате?', ['По правой', 'По левой', 'По центру'], 0],
      ['Пешеход на переходе. Ваши действия:', ['Пропустить пешехода', 'Объехать', 'Посигналить'], 0],
      ['Можно ли водить в нетрезвом виде?', ['Нет', 'Да, если недалеко', 'Да, ночью'], 0],
      ['Перед выездом с парковки нужно:', ['Убедиться в безопасности манёвра', 'Включить музыку', 'Резко газануть'], 0],
    ];
    const qs = Q.sort(() => Math.random() - 0.5).slice(0, 5);
    let correct = 0;
    for (let i = 0; i < qs.length; i++) {
      const [q, ans, right] = qs[i];
      const order = ans.map((a, j) => [a, j]).sort(() => Math.random() - 0.5);
      const r = await dialog({ title: `Вопрос ${i + 1}/5`, text: q, items: order.map(([a]) => ({ label: a })), ok: 'Ответить', cancel: null });
      if (order[r.index][1] === right) correct++;
    }
    if (correct >= 4) {
      p.licenses.car = true;
      sfx.levelup();
      msgBox('Автошкола', `Экзамен сдан (${correct}/5)!\nВы получили водительские права категории B.\nТеперь доступны работы таксиста и доставщика, а также покупка машин.`);
      chat.sys('Вы получили водительские права!');
    } else msgBox('Автошкола', `Экзамен не сдан (${correct}/5). Попробуйте снова.`);
  }

  hospital() { G.factions.hospitalMenu(() => this.heal()); }

  heal() {
    const p = this.p;
    if (p.health >= 100) { msgBox('Больница', 'Врач: «Вы полностью здоровы!»'); return; }
    const cost = Math.ceil((100 - p.health) * 3);
    confirmBox('Больница', `Лечение до 100 HP стоит ${fmtMoney(cost)}`, 'Лечиться', 'Отмена').then((ok) => {
      if (ok && this.spend(cost)) { p.health = 100; chat.me(p.name, 'прошёл курс лечения'); }
    });
  }

  police() { G.factions.policeMenu(); }

  rent() {
    if (this.rentVeh) { notify('У вас уже есть арендованный скутер', 'err'); return; }
    confirmBox('Аренда', 'Арендовать скутер «Шмель» за $15?\nПрава не нужны.', 'Арендовать', 'Отмена').then((ok) => {
      if (!ok || !this.spend(15)) return;
      const poi = G.world.pois.find((x) => x.type === 'rent');
      const s = this.roadSpotNear(poi.x, poi.z);
      this.rentVeh = new Vehicle('scooter', '#ffd43b', s.x, s.z, s.ry, { kind: 'rent', owner: this.p.name });
      G.waypoint = { x: s.x, z: s.z };
      notify('Скутер ждёт вас на дороге (метка GPS)', 'ok');
    });
  }

  house(h) {
    const p = this.p;
    const owner = this.houseOwners[h.id];
    if (p.house === h.id) {
      dialog({ title: `Дом №${h.id}`, items: [{ label: 'Отдохнуть (восстановить HP и сытость)' }, { label: 'Продать государству', right: fmtMoney(h.price * 0.7) }] }).then(async (r) => {
        if (!r.ok) return;
        if (r.index === 0) { p.health = 100; p.hunger = 100; chat.me(p.name, 'зашёл домой и отдохнул'); notify('Вы отдохнули дома', 'ok'); }
        if (r.index === 1 && (await confirmBox('Продажа', `Продать дом за ${fmtMoney(h.price * 0.7)}?`))) {
          if (G.net?.isServer) G.net.send({ t: 'sellhouse', price: h.price });
          p.house = null; p.bank += Math.floor(h.price * 0.7); notify('Дом продан. Деньги на счёте', 'ok');
        }
      });
      return;
    }
    if (owner) { msgBox(`Дом №${h.id}`, `Класс: ${h.cls}\nВладелец: ${owner}`); return; }
    dialog({ title: `Дом №${h.id}`, text: `Класс: ${h.cls}\nЦена: ${fmtMoney(h.price)}\nДом продаётся!`, ok: 'Купить', cancel: 'Закрыть' }).then((r) => {
      if (!r.ok) return;
      if (p.house != null) { notify('У вас уже есть дом', 'err'); return; }
      if (p.level < 2) { notify('Покупка дома доступна со 2 уровня', 'err'); return; }
      if (p.cash + p.bank < h.price) { notify(`Недостаточно денег. Нужно ${fmtMoney(h.price)}`, 'err'); return; }
      if (G.net?.isServer) { this.save(); G.net.send({ t: 'buyhouse', id: h.id, price: h.price }); return; }
      const c = Math.min(p.cash, h.price); p.cash -= c; p.bank -= h.price - c;
      p.house = h.id;
      sfx.levelup();
      chat.sys(`Поздравляем! Вы купили дом №${h.id}. Теперь вы появляетесь здесь после входа.`);
    });
  }

  // сервер подтвердил покупку дома
  houseBought(m) {
    const p = this.p;
    p.house = m.id; p.cash = m.cash; p.bank = m.bank;
    this.houseOwners[m.id] = p.name;
    sfx.levelup();
    chat.sys(`Поздравляем! Вы купили дом №${m.id}. Теперь вы появляетесь здесь после входа.`);
    this.save();
  }

  goHome() {
    if (this.p.house == null) { notify('У вас нет дома', 'err'); return; }
    const h = G.world.houses[this.p.house];
    G.waypoint = { x: h.x, z: h.z };
    notify('Метка GPS: ваш дом', 'info');
  }

  // ---------- Работы ----------
  jobMenu(type) {
    const names = { loader: 'Грузчик', miner: 'Шахтёр', taxi: 'Таксист', courier: 'Доставщик', garbage: 'Мусорщик', bus: 'Водитель маршрутки', gardener: 'Садовник' };
    const desc = {
      loader: 'Переносите ящики со склада в фургон.\nОплата: $90–120 за ящик.',
      miner: 'Добывайте руду и относите её в вагонетку.\nОплата: $130–170 за руду.',
      taxi: 'Получайте вызовы диспетчера, забирайте пассажира и везите к точке назначения.\nОплата по счётчику за фактическое расстояние; за аккуратную поездку бывают чаевые и бонус.\nТребуются права и 2 уровень.',
      courier: 'Развозите товары по магазинам и домам на фургоне.\nОплата: $220 за точку + бонус $300 за рейс.\nТребуются права и 2 уровень.',
      garbage: 'Собирайте мешки с мусором у баков на улицах и относите их в контейнер на базе.\nОплата: $80–115 за мешок.',
      bus: 'Возите пассажиров по маршруту из 6 остановок на маршрутке.\nОплата: $120 за остановку + бонус $350 за круг.\nТребуются права и 2 уровень.',
      gardener: 'Ухаживайте за газонами вилл в Вексор-Хиллз: стрижка и полив.\nОплата: $140–180 за участок.',
    };
    if (G.job && G.job.type === type) {
      confirmBox(names[type], `Вы работаете: ${names[type]}.\nЗаработано за смену: ${fmtMoney(G.job.earned)}\nЗакончить рабочий день?`, 'Уволиться', 'Продолжить').then((ok) => ok && this.quitJob());
      return;
    }
    if (G.job) { notify('Сначала закончите текущую работу (/quitjob)', 'err'); return; }
    confirmBox(names[type], desc[type], 'Начать работу', 'Отмена').then((ok) => {
      if (!ok) return;
      if ((type === 'taxi' || type === 'courier' || type === 'bus')) {
        if (!this.p.licenses.car) { notify('Нужны водительские права', 'err'); return; }
        if (this.p.level < 2) { notify('Работа доступна со 2 уровня', 'err'); return; }
      }
      this.startJob(type, names[type]);
    });
  }

  startJob(type, name) {
    const w = G.world;
    G.job = { type, name, step: 0, earned: 0, count: 0, target: null };
    chat.sys(`Вы начали работу: ${name}. Закончить: /quitjob или в месте устройства.`);
    G.player.anim = 'walk';
    if (type === 'taxi' || type === 'courier' || type === 'bus') {
      const sp = type === 'taxi' ? w.taxiSpawn : type === 'bus' ? w.busSpawn : w.vanSpawn;
      const s = this.roadSpotNear(sp.x, sp.z);
      const v = new Vehicle(type === 'taxi' ? 'taxi' : 'van', type === 'taxi' ? '#f5c518' : type === 'bus' ? '#f2c230' : '#ffffff', s.x, s.z, s.ry, { kind: 'job', owner: this.p.name });
      G.job.vehicle = v;
      G.job.step = -1;
      G.job.target = { x: s.x, z: s.z };
      this.jobText('Сядьте в рабочий транспорт (метка)');
    } else this.nextJobStep();
  }

  quitJob() {
    if (!G.job) { notify('Вы нигде не работаете', 'err'); return; }
    const j = G.job;
    if (j.vehicle) {
      if (G.player.vehicle === j.vehicle) this.exitVehicle(true);
      j.vehicle.dispose();
    }
    if (j.passenger) j.passenger.dispose();
    G.player.setCarry(null);
    chat.sys(`Рабочий день окончен. Заработано: ${fmtMoney(j.earned)}`);
    G.job = null;
    this.jobMarker.visible = false;
    $('job-bar').classList.add('hidden');
  }

  jobText(t, prog = null) {
    $('job-bar').classList.remove('hidden');
    $('job-text').textContent = `${G.job.name}: ${t}`;
    $('job-prog').parentElement.classList.toggle('hidden', prog === null);
    if (prog !== null) $('job-prog').style.width = prog * 100 + '%';
  }

  setJobTarget(x, z) {
    G.job.target = { x, z };
    this.jobMarker.visible = true;
    this.jobMarker.position.set(x, G.world.groundY(x, z) + 0.6, z);
  }

  nextJobStep() {
    const j = G.job, w = G.world;
    if (j.type === 'loader') {
      if (j.step === 0) { this.setJobTarget(w.loaderPick.x, w.loaderPick.z); this.jobText('Возьмите ящик на складе'); }
      else { this.setJobTarget(w.loaderDrop.x, w.loaderDrop.z); this.jobText('Отнесите ящик к фургону'); }
    } else if (j.type === 'miner') {
      if (j.step === 0) { const r = pick(w.minerRocks); j.rock = r; this.setJobTarget(r.x, r.z); this.jobText('Подойдите к породе и добывайте'); }
      else { this.setJobTarget(w.mineDrop.x, w.mineDrop.z); this.jobText('Отнесите руду к вагонетке'); }
    } else if (j.type === 'garbage') {
      if (j.step === 0) {
        // мусорный бак на тротуаре соседних кварталов
        const b = w.garbageBase, o = LOT / 2 - 1.5;
        const k = randi(0, 3), t = rand(-18, 18);
        const off = [[t, -o], [o, t], [t, o], [-o, t]][k];
        const bx = b.x + randi(-1, 1) * (LOT + 14), bz = b.z + randi(-1, 1) * (LOT + 14);
        this.setJobTarget(bx + off[0], bz + off[1]);
        this.jobText(`Соберите мусор у бака (мешок ${j.count + 1})`);
      } else { this.setJobTarget(w.garbageDrop.x, w.garbageDrop.z); this.jobText('Отнесите мешок в контейнер на базе'); }
    } else if (j.type === 'gardener') {
      const vill = w.houses.filter((h) => /Вексор/.test(h.cls || ''));
      const h = pick(vill.length ? vill : w.houses);
      this.setJobTarget(h.x + rand(-3, 3), h.z + 4);
      this.jobText(`Подстригите газон у виллы (участок ${j.count + 1})`);
    }
  }

  randomSidewalk(minD, maxD) {
    const pl = G.player;
    for (let k = 0; k < 60; k++) {
      const bx = randi(0, N - 1), bz = randi(0, N - 1);
      const side = randi(0, 3);
      const o = LOT / 2 - 1.5;
      const t = rand(-20, 20);
      const off = [[t, -o], [o, t], [t, o], [-o, t]][side];
      const x = blockCenter(bx) + off[0], z = blockCenter(bz) + off[1];
      const d = Math.hypot(x - pl.x, z - pl.z);
      if (d > minD && d < maxD) return { x, z };
    }
    return { x: blockCenter(randi(0, N - 1)) + LOT / 2 - 1.5, z: blockCenter(randi(0, N - 1)) };
  }

  updateJob(dt, best) {
    const j = G.job, pl = G.player;
    const t = j.target;
    const d = t ? Math.hypot(t.x - pl.x, t.z - pl.z) : 1e9;
    switch (j.type) {
      case 'loader':
      case 'garbage':
      case 'gardener':
      case 'miner': {
        if (d < 1.8 && !pl.vehicle) {
          const label = j.type === 'gardener' ? 'Стричь газон' : j.type === 'garbage' ? (j.step === 0 ? 'Собрать мусор' : 'Выбросить') : j.step === 0 ? (j.type === 'miner' ? 'Добывать' : 'Взять ящик') : 'Положить';
          this.setAction({ label, fn: () => this.jobAct() }, label);
        } else this.setAction(best);
        if (j.mining) {
          j.mining -= dt;
          pl.anim = 'mine';
          this.jobText(j.type === 'gardener' ? 'Стрижка газона...' : j.type === 'garbage' ? 'Сбор мусора...' : 'Добыча...', 1 - j.mining / (j.type === 'garbage' ? 1.5 : 3));
          if (Math.random() < dt * 3) (j.type === 'miner' ? sfx.mine() : sfx.swing?.());
          if (j.mining <= 0) {
            j.mining = 0; pl.anim = 'walk';
            if (j.type === 'gardener') { const pay = randi(140, 180); j.earned += pay; j.count++; this.addMoney(pay, 'за участок'); j.step = 0; }
            else if (j.type === 'garbage') { pl.setCarry('bag'); j.step = 1; }
            else { pl.setCarry('ore'); j.step = 1; }
            this.nextJobStep();
          }
        }
        break;
      }
      case 'taxi':
      case 'bus':
      case 'courier': {
        this.setAction(best);
        const v = j.vehicle;
        if (j.passenger && !j.passenger.vehicle) j.passenger.sync(dt);
        if (j.step === -1) {
          if (pl.vehicle === v) { j.step = 0; this.jobNextVehicleTarget(); }
          return;
        }
        if (pl.vehicle !== v) {
          this.jobText('Вернитесь в рабочий транспорт');
          j.target = { x: v.x, z: v.z };
          j.away = (j.away || 0) + dt;
          if (j.away > 90) { notify('Вы слишком долго отсутствовали — работа окончена', 'err'); this.quitJob(); }
          return;
        }
        if (j.away) { j.away = 0; this.jobNextVehicleTarget(true); }
        if (j.type === 'taxi' && j.phase === 'drive') {
          j.rideDistance = (j.rideDistance || 0) + Math.abs(v.speed) * dt;
          j.rideSeconds = (j.rideSeconds || 0) + dt;
          j.meterUiT = (j.meterUiT || 0) + dt;
          if (j.meterUiT >= 0.5) {
            j.meterUiT = 0;
            this.jobText(`Пассажир в салоне · ${Math.round(j.rideDistance)} м · счётчик ${fmtMoney(Math.round(80 + j.rideDistance * 0.55))}`);
          }
        }
        const dd = Math.hypot(j.target.x - v.x, j.target.z - v.z);
        if (dd < 7 && Math.abs(v.speed) < 2) this.jobVehicleArrive();
        break;
      }
    }
  }

  jobAct() {
    const j = G.job, pl = G.player;
    if (j.type === 'loader') {
      if (j.step === 0) { pl.busy = 0.6; pl.setCarry('box'); j.step = 1; sfx.click(); }
      else { pl.setCarry(null); const pay = randi(90, 120); j.earned += pay; j.count++; this.addMoney(pay, 'за ящик'); j.step = 0; }
      this.nextJobStep();
    } else if (j.type === 'garbage') {
      if (j.step === 0) { if (!j.mining) { j.mining = 1.5; pl.busy = 1.5; sfx.click(); } }
      else { pl.setCarry(null); const pay = randi(80, 115); j.earned += pay; j.count++; this.addMoney(pay, 'за мешок'); j.step = 0; this.nextJobStep(); }
    } else if (j.type === 'gardener') {
      if (!j.mining) { j.mining = 3; pl.busy = 3; }
    } else if (j.type === 'miner') {
      if (j.step === 0) { if (!j.mining) { j.mining = 3; pl.busy = 3; const rk = j.rock.mesh.position; pl.ry = Math.atan2(rk.x - pl.x, rk.z - pl.z); } }
      else { pl.setCarry(null); const pay = randi(130, 170); j.earned += pay; j.count++; this.addMoney(pay, 'за руду'); track('mine'); j.step = 0; this.nextJobStep(); }
    }
  }

  jobNextVehicleTarget(resume = false) {
    const j = G.job;
    if (j.type === 'bus') {
      if (!j.route) {
        j.route = [];
        for (let i = 0; i < 6; i++) { const p = this.randomSidewalk(70, 420); j.route.push(this.roadSpotNear(p.x, p.z) || p); }
        j.stop = 0;
      }
      const sp = G.world.busSpawn;
      const t = j.stop < j.route.length ? j.route[j.stop] : { x: sp.x, z: sp.z };
      j.dest = t;
      this.setJobTarget(t.x, t.z);
      this.jobText(j.stop < j.route.length ? `Остановка ${j.stop + 1}/${j.route.length} (метка)` : 'Вернитесь в автопарк за бонусом', j.stop / (j.route.length + 1));
      return;
    }
    if (j.type === 'taxi') {
      if (resume && j.dest) { this.setJobTarget(j.dest.x, j.dest.z); this.jobText(j.passenger?.vehicle ? 'Отвезите пассажира' : 'Заберите пассажира'); return; }
      // новый пассажир
      const s = this.randomSidewalk(60, 260);
      if (j.passenger) j.passenger.dispose();
      const ped = new Ped(pick(civilSkins()), { kind: 'npc' });
      ped.x = s.x; ped.z = s.z; ped.anim = 'wave';
      ped.sync(0);
      j.passenger = ped;
      j.rideDistance = 0; j.rideSeconds = 0; j.meterUiT = 0; j.rideStartHp = j.vehicle.hp;
      j.phase = 'pickup';
      j.dest = s;
      this.setJobTarget(s.x, s.z);
      this.jobText('Заберите пассажира (метка на карте)');
      chat.info('[Диспетчер] Поступил вызов. Клиент ожидает, метка на карте.');
    } else {
      if (resume && j.dest) { this.setJobTarget(j.dest.x, j.dest.z); this.jobText(`Доставка ${j.count % 5 + 1}/5`); return; }
      if (j.phase === 'return') {
        const sp = G.world.vanSpawn;
        j.dest = { x: sp.x, z: sp.z };
      } else {
        const shops = G.world.pois.filter((x) => ['shop', 'gas', 'bank', 'hospital', 'cityhall', 'dealer', 'police'].includes(x.type));
        const pool = [...shops.map((x) => ({ x: x.x, z: x.z })), ...G.world.houses.map((h) => ({ x: h.x, z: h.z }))];
        const p = pick(pool);
        const sp = this.roadSpotNear(p.x, p.z) || p;
        j.dest = { x: sp.x, z: sp.z };
      }
      this.setJobTarget(j.dest.x, j.dest.z);
      this.jobText(j.phase === 'return' ? 'Вернитесь на базу за бонусом' : `Доставьте товар (${j.count % 5 + 1}/5)`);
    }
  }

  jobVehicleArrive() {
    const j = G.job;
    if (j.type === 'bus') {
      if (j.stop < j.route.length) {
        const inn = randi(0, 5), out = randi(0, 4);
        j.earned += 120; this.addMoney(120, 'за остановку');
        chat.info(`[Маршрутка] Остановка ${j.stop + 1}: вышло ${out}, зашло ${inn} пассажиров`);
        j.stop++;
      } else {
        j.earned += 350; this.addMoney(350, 'бонус за круг');
        chat.sys('[Автопарк] Круг пройден! Новый маршрут готов.');
        j.route = null;
      }
      sfx.door();
      this.jobNextVehicleTarget();
      return;
    }
    if (j.type === 'taxi') {
      if (j.phase === 'pickup') {
        j.passenger.vehicle = j.vehicle;
        j.passenger.vehicleSeat = 1;
        j.vehicle.passengers.set(1, j.passenger);
        j.passenger.group.visible = false;
        const dst = this.randomSidewalk(120, 380);
        j.from = { x: j.vehicle.x, z: j.vehicle.z };
        j.phase = 'drive';
        j.dest = dst;
        this.setJobTarget(dst.x, dst.z);
        this.jobText('Отвезите пассажира');
        chat.say(j.passenger.name || 'Пассажир', '-', pick(['Здравствуйте, мне вот сюда', 'Привет, довезёшь?', 'Добрый день, побыстрее пожалуйста']), G.player);
        sfx.door();
      } else {
        const dist = Math.max(j.rideDistance || 0, Math.hypot(j.dest.x - j.from.x, j.dest.z - j.from.z));
        const pay = Math.round(80 + dist * 0.55);
        const damage = Math.max(0, (j.rideStartHp ?? j.vehicle.hp) - j.vehicle.hp);
        const serviceBonus = damage < 25 ? 45 : damage < 100 ? 20 : 0;
        const tip = Math.random() < (damage < 60 ? 0.45 : 0.2) ? randi(20, 100) : 0;
        const total = pay + serviceBonus + tip;
        j.earned += total; j.count++;
        const fareReason = `за поездку · счётчик ${Math.round(dist)} м` + (serviceBonus ? ` · аккуратная езда +${fmtMoney(serviceBonus)}` : '') + (tip ? ` · чаевые ${fmtMoney(tip)}` : '');
        this.addMoney(total, fareReason);
        j.vehicle.passengers.delete(1);
        j.passenger.vehicle = null; j.passenger.vehicleSeat = null;
        j.passenger.dispose(); j.passenger = null;
        sfx.door();
        this.jobNextVehicleTarget();
      }
    } else {
      if (j.phase === 'return') {
        j.earned += 300; this.addMoney(300, 'бонус за рейс');
        j.phase = null;
      } else {
        j.count++;
        j.earned += 220; this.addMoney(220, 'за доставку');
        if (j.count % 5 === 0) j.phase = 'return';
      }
      this.jobNextVehicleTarget();
    }
  }

  // ---------- Анимации ----------
  animMenu() {
    if (G.player.vehicle || this.dead || this.arrested) return;
    dialog({ title: 'Анимации', items: ANIMS.map(([, l]) => ({ label: l })), ok: 'Выбрать' }).then((r) => { if (r.ok) this.emote(ANIMS[r.index][0]); });
  }

  emote(a) {
    const pl = G.player;
    if (pl.vehicle || this.dead || this.arrested || pl.anim === 'cuffed') return;
    if (a === 'beg') { G.street.beg(); return; }
    if (G.street.begging) G.street.stopBeg(true);
    pl.anim = a === 'stand' ? 'walk' : a;
    if (a === 'handsup') { chat.me(this.p.name, 'поднял руки вверх'); if (G.crime.wanted) G.police.surrender(); }
    if (a === 'phone') chat.me(this.p.name, 'достал телефон и кому-то позвонил');
    if (a === 'lie') chat.me(this.p.name, 'лёг на землю');
    if (a === 'sit') chat.me(this.p.name, 'присел');
    if (a === 'wave') { chat.me(this.p.name, 'помахал рукой'); setTimeout(() => { if (pl.anim === 'wave') pl.anim = 'walk'; }, 2500); }
  }

  commands() {
    return {
      pay: (a, r) => this.pay(Number(r[0]), Number(r[1])),
      eat: () => this.useItem('burger'),
      inv: () => this.inventory(),
      car: () => this.carMenu(),
      engine: () => this.toggleEngine(),
      lock: () => this.toggleLock(),
      fill: () => {
        const gas = G.world.pois.filter((x) => x.type === 'gas').some((g) => Math.hypot(g.x - G.player.x, g.z - G.player.z) < 10);
        if (!gas) { notify('Вы не на АЗС', 'err'); return; }
        this.fill();
      },
      repair: () => this.useItem('repair'),
      quitjob: () => this.quitJob(),
      gps: () => G.phone?.open('gps'),
      home: () => this.goHome(),
      sit: () => this.emote('sit'),
      wave: () => this.emote('wave'),
      stand: () => this.emote('stand'),
      anim: (a) => { const f = ANIMS.find(([k]) => k === a); if (f) this.emote(a); else this.animMenu(); },
      handsup: () => this.emote('handsup'),
      hu: () => this.emote('handsup'),
      lie: () => this.emote('lie'),
      surrender: () => G.police.surrender(),
      pass: (a) => this.passport(a),
      dice: () => { const n = randi(1, 6); chat.me(this.p.name, `бросил кубик. Выпало: ${n}`); G.net?.chat('me', `бросил кубик. Выпало: ${n}`); },
      call: (a) => G.phone?.open(a === '102' ? 'police102' : undefined),
      ...G.crime.commands(),
      ...G.street.commands(),
      ...G.factions.commands(),
      ...(G.net?.isServer ? this.serverCommands() : {}),
    };
  }

  // команды, которые выполняет сервер: админка, лидеры, репорты
  serverCommands() {
    const out = {};
    const list = ['ahelp', 'a', 'admins', 'ans', 'goto', 'gethere', 'kick', 'mute', 'unmute', 'freeze', 'unfreeze', 'slap', 'jail', 'unjail', 'sethp', 'tpc', 'ann', 'ban', 'unban', 'setskin', 'getstats', 'givemoney', 'setlevel', 'makeleader', 'setfaction', 'makeadmin', 'freehouse', 'invite', 'uninvite', 'giverank', 'lmembers'];
    for (const c of list) out[c] = (a, r) => { this.save(); G.net.cmd(c, r.filter(Boolean)); };
    out.report = (a) => { if (!a) chat.info('Используйте: /report [вопрос администрации]'); else G.net.send({ t: 'report', text: a }); };
    return out;
  }

  passportText(p = this.p) {
    const f = p.faction ? `${FACTIONS[p.faction].name} (${G.factions.rankName(p)})` : 'нет';
    return `Имя: ${p.name.replace('_', ' ')}\nВозраст: ${p.age} лет\nПол: ${p.gender === 'f' ? 'женский' : 'мужской'}\nУровень: ${p.level}\nПрописка: ${p.house != null ? 'дом №' + p.house : 'без определённого места жительства'}\nВодительские права: ${p.licenses.car ? 'есть' : 'нет'}\nОрганизация: ${f}\nРозыск: ${G.crime?.wanted ? '★'.repeat(G.crime.wanted) : 'нет'}`;
  }

  passport(arg) {
    const pl = G.player;
    if (!arg) { msgBox('Паспорт', this.passportText()); return; }
    const id = Number(arg);
    const t = [...G.remotes.values(), ...G.ai.bots].find((x) => x.id === id);
    if (!t || Math.hypot(t.x - pl.x, t.z - pl.z) > 5) { notify('Игрок не рядом', 'err'); return; }
    chat.me(this.p.name, `показал паспорт ${t.name}`);
    if (t.kind === 'remote') G.net?.act(id, 'pass', 0, this.passportText());
    else setTimeout(() => chat.say(t.name, t.id, pick(['Понял, спасибо', 'Всё в порядке', 'Ага, вижу']), t), 1200);
  }

}
 + serviceBonus : ''}${tip ? ' · чаевые ' + fmtMoney(tip) : ''}`);
        j.vehicle.passengers.delete(1);
        j.passenger.vehicle = null; j.passenger.vehicleSeat = null;
        j.passenger.dispose(); j.passenger = null;
        sfx.door();
        this.jobNextVehicleTarget();
      }
    } else {
      if (j.phase === 'return') {
        j.earned += 300; this.addMoney(300, 'бонус за рейс');
        j.phase = null;
      } else {
        j.count++;
        j.earned += 220; this.addMoney(220, 'за доставку');
        if (j.count % 5 === 0) j.phase = 'return';
      }
      this.jobNextVehicleTarget();
    }
  }

  // ---------- Анимации ----------
  animMenu() {
    if (G.player.vehicle || this.dead || this.arrested) return;
    dialog({ title: 'Анимации', items: ANIMS.map(([, l]) => ({ label: l })), ok: 'Выбрать' }).then((r) => { if (r.ok) this.emote(ANIMS[r.index][0]); });
  }

  emote(a) {
    const pl = G.player;
    if (pl.vehicle || this.dead || this.arrested || pl.anim === 'cuffed') return;
    if (a === 'beg') { G.street.beg(); return; }
    if (G.street.begging) G.street.stopBeg(true);
    pl.anim = a === 'stand' ? 'walk' : a;
    if (a === 'handsup') { chat.me(this.p.name, 'поднял руки вверх'); if (G.crime.wanted) G.police.surrender(); }
    if (a === 'phone') chat.me(this.p.name, 'достал телефон и кому-то позвонил');
    if (a === 'lie') chat.me(this.p.name, 'лёг на землю');
    if (a === 'sit') chat.me(this.p.name, 'присел');
    if (a === 'wave') { chat.me(this.p.name, 'помахал рукой'); setTimeout(() => { if (pl.anim === 'wave') pl.anim = 'walk'; }, 2500); }
  }

  commands() {
    return {
      pay: (a, r) => this.pay(Number(r[0]), Number(r[1])),
      eat: () => this.useItem('burger'),
      inv: () => this.inventory(),
      car: () => this.carMenu(),
      engine: () => this.toggleEngine(),
      lock: () => this.toggleLock(),
      fill: () => {
        const gas = G.world.pois.filter((x) => x.type === 'gas').some((g) => Math.hypot(g.x - G.player.x, g.z - G.player.z) < 10);
        if (!gas) { notify('Вы не на АЗС', 'err'); return; }
        this.fill();
      },
      repair: () => this.useItem('repair'),
      quitjob: () => this.quitJob(),
      gps: () => G.phone?.open('gps'),
      home: () => this.goHome(),
      sit: () => this.emote('sit'),
      wave: () => this.emote('wave'),
      stand: () => this.emote('stand'),
      anim: (a) => { const f = ANIMS.find(([k]) => k === a); if (f) this.emote(a); else this.animMenu(); },
      handsup: () => this.emote('handsup'),
      hu: () => this.emote('handsup'),
      lie: () => this.emote('lie'),
      surrender: () => G.police.surrender(),
      pass: (a) => this.passport(a),
      dice: () => { const n = randi(1, 6); chat.me(this.p.name, `бросил кубик. Выпало: ${n}`); G.net?.chat('me', `бросил кубик. Выпало: ${n}`); },
      call: (a) => G.phone?.open(a === '102' ? 'police102' : undefined),
      ...G.crime.commands(),
      ...G.street.commands(),
      ...G.factions.commands(),
      ...(G.net?.isServer ? this.serverCommands() : {}),
    };
  }

  // команды, которые выполняет сервер: админка, лидеры, репорты
  serverCommands() {
    const out = {};
    const list = ['ahelp', 'a', 'admins', 'ans', 'goto', 'gethere', 'kick', 'mute', 'unmute', 'freeze', 'unfreeze', 'slap', 'jail', 'unjail', 'sethp', 'tpc', 'ann', 'ban', 'unban', 'setskin', 'getstats', 'givemoney', 'setlevel', 'makeleader', 'setfaction', 'makeadmin', 'freehouse', 'invite', 'uninvite', 'giverank', 'lmembers'];
    for (const c of list) out[c] = (a, r) => { this.save(); G.net.cmd(c, r.filter(Boolean)); };
    out.report = (a) => { if (!a) chat.info('Используйте: /report [вопрос администрации]'); else G.net.send({ t: 'report', text: a }); };
    return out;
  }

  passportText(p = this.p) {
    const f = p.faction ? `${FACTIONS[p.faction].name} (${G.factions.rankName(p)})` : 'нет';
    return `Имя: ${p.name.replace('_', ' ')}\nВозраст: ${p.age} лет\nПол: ${p.gender === 'f' ? 'женский' : 'мужской'}\nУровень: ${p.level}\nПрописка: ${p.house != null ? 'дом №' + p.house : 'без определённого места жительства'}\nВодительские права: ${p.licenses.car ? 'есть' : 'нет'}\nОрганизация: ${f}\nРозыск: ${G.crime?.wanted ? '★'.repeat(G.crime.wanted) : 'нет'}`;
  }

  passport(arg) {
    const pl = G.player;
    if (!arg) { msgBox('Паспорт', this.passportText()); return; }
    const id = Number(arg);
    const t = [...G.remotes.values(), ...G.ai.bots].find((x) => x.id === id);
    if (!t || Math.hypot(t.x - pl.x, t.z - pl.z) > 5) { notify('Игрок не рядом', 'err'); return; }
    chat.me(this.p.name, `показал паспорт ${t.name}`);
    if (t.kind === 'remote') G.net?.act(id, 'pass', 0, this.passportText());
    else setTimeout(() => chat.say(t.name, t.id, pick(['Понял, спасибо', 'Всё в порядке', 'Ага, вижу']), t), 1200);
  }

}
