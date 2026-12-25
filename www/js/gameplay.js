// RP-механики: места взаимодействия, работы, экономика, транспорт, дома, PayDay.
import * as THREE from '../lib/three.module.min.js';
import { track } from './daily.js';
import { G, rand, randi, pick, fmtMoney, clamp } from './state.js';
import { enterCar, leaveCar, canAnimate } from './carentry.js';
import { dealer, tuning, tickTrial } from './garage.js';
import { serviceDo, serviceApply, serviceState, startEngine, svcOf } from './service.js';
import { shop, bank } from './store.js';
import { addJobPlaces, isExtra, extraMenu, updateExtra, extraAct, endExtra, EXTRA_NAME } from './jobs2.js';
import { addJobXp, jobBonus, jobXpText, jobXpList, jobLevel, jobXpOf, JOB_NAME } from './jobxp.js';
const JOB_PAY = /^за (участок|ящик|мешок|чемодан|руду|остановку|поездку|доставку|угон|рейс|охрану|маршрут|подачу)/;
import { openDocs, docData, packDoc } from './docs.js';
// у этих точек есть вход в здание: метка крупнее и ставится там, где до двери можно дойти
const TYPE_DOOR = { cityhall: 1, bank: 1, shop: 1, police: 1, hospital: 1, gunshop: 1, dealer: 1, casino: 1, school: 1, gov: 1, news: 1, army: 1, fire: 1, fbi: 1, mafia: 1, bar: 1, food: 1, clothes: 1, gym: 1, service: 1, warehouse: 1 };
import { bag } from './inventory.js';
import { TREASURE_CD, quizOf, rewardOf, normAns } from './treasures.js'; // клады: викторина и награды
import { ITEMS, itemInfo } from './items.js';
import { Vehicle, Ped, makeMarker, poiDeco } from './entities.js';
import { CAR_MODELS, CAR_COLORS, SKINS } from './models.js';
import { special, flies } from './crafts.js';
import { fleetHas } from './assets.js';
import { dialog, dialogOpen, msgBox, confirmBox, notify, expNeed, $ } from './ui.js';
import { autoPayFines, fineSum, fineCount, markAtm, sayDebt, owedHint } from './fines.js';
import { moneyWhy, banner, drawStarTimer } from './hud.js';
import { initQuick } from './quick.js';
import { chat } from './chat.js';
import { sfx, engineSound } from './audio.js';
import { FX } from './fx.js';
import { STANDS } from './fleet.js';
import { startFall } from './parachute.js';
import { N, LOT, roadLine, blockCenter } from './world.js';
import { randomRpName, civilSkins } from './ai.js';
import { on, input } from './input.js';
import { Crime } from './crime.js';
import { Police } from './police.js';
import { Factions, FACTIONS } from './factions.js';
import { Street } from './street.js';

const ANIMS = [['beg', 'Просить милостыню (табличка)'], ['handsup', 'Руки вверх'], ['sit', 'Сесть'], ['phone', 'Говорить по телефону'], ['lie', 'Лечь'], ['wave', 'Помахать рукой'], ['stand', 'Встать']];

export class Gameplay {
  constructor() {
    this.points = [];
    this.markers = [];
    this.near = null;
    this.hungerT = 0;
    this.starveT = 0;
    this.payT = 0;
    this.PAY_EVERY = 30; // PayDay раз в 30 минут ОБЩЕГО времени игры
    this.PAY_NEED = 15;  // но выплату нужно отыграть: минимум 15 минут игры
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
    on('anim', () => this.animMenu()); initQuick(on); G.voice.init(); on('city', () => { if (input.enabled) G.biz.openNear(); });
    if (!this.p.introShown) {
      this.p.introShown = true;
      // новичка встречает пошаговое обучение (tutorial.js) — окно приветствия только для тех, кто его уже прошёл
      if (this.p.tut) setTimeout(() => msgBox('Добро пожаловать в город', 'Вы приехали в город на поезде без гроша в кармане — в старой одежде и с $50.\n\nС чего начать:\n• Просите милостыню — /beg или кнопка 🎭 → «Просить милостыню»\n• Ищите бутылки в мусорках (/search) и сдавайте в магазине 24/7\n• Бесплатный суп — в лагере бездомных (⛺ на карте)\n• Пособие и работа — в мэрии\n• Накопите на одежду в магазине 24/7\n\nНе нарушайте закон: за преступления вас объявят в розыск ★ и полиция поедет за вами!'), 1500);
    }
  }

  get p() { return G.profile; }

  // Куда вести игрока к зданию: к двери, а не в центр дома (центр дома часто стоит внутри стены)
  static poiSpot(poi) {
    return { x: Number.isFinite(poi.doorX) ? poi.doorX : poi.x, z: Number.isFinite(poi.doorZ) ? poi.doorZ : poi.z };
  }

  // Точка действия на карте: по ней игроку предлагается действие («Банкомат», «Банк», «Магазин»…). Мир добавляет новые точки уже
  // после начала игры (так появляются банкоматы, которые он ставит, когда вокруг загрузилась земля) — для них этот же вызов
  addPoiPoint(poi) {
    const w = G.world;
    if (!this.H?.[poi.type] || this.points.some((q) => q.poi === poi)) return null;
    const pt = { x: poi.x, z: poi.z, y: poi.y, r: poi.type === 'gas' ? 7 : poi.type === 'race' ? 9 : poi.type === 'tuning' ? 5 : 2.2, label: this.labels[poi.type], fn: this.H[poi.type], car: ['gas', 'tuning', 'race'].includes(poi.type), type: poi.type, poi };
    if (poi.type !== 'gas') {
      const col = poi.type === 'atm' ? '#3ddc84' : FACTIONS[poi.type]?.color || (poi.type === 'police' ? '#4c6ef5' : '#ffcc00');
      const door = TYPE_DOOR[poi.type];
      const m = makeMarker(poi.type === 'race' ? '#ff3045' : col, poi.type === 'atm' ? 0.6 : poi.type === 'race' ? 3 : door ? 1.5 : 1); // у входа в здание метка крупнее — её видно с улицы
      m.position.set(poi.x, w.groundY(poi.x, poi.z) + 0.6, poi.z);
      poiDeco(m, poi.type, (poi.name || '').split(' · ')[0], poi.type === 'race' ? '#ff3045' : col, poi.type === 'atm' ? 0.6 : poi.type === 'race' ? 3 : door ? 1.5 : 1, this.labels[poi.type] || ''); // столб света, иконка и название как на RP-серверах
      m.userData.poi = true; pt.marker = m; this.markers.push(m);
    }
    this.points.push(pt);
    G.interiors?.hookPoint?.(pt); // точка пришла после старта игры — вход в здание цепляем сразу
    return pt;
  }

  // точка переехала (аппарат банкомата нашёл своё место на земле) — действие предлагается там, где он теперь стоит
  syncPoint(poi) {
    for (const q of this.points) {
      if (q.poi !== poi) continue;
      q.x = poi.x; q.z = poi.z; q.y = poi.y;
      if (q.marker) q.marker.position.set(poi.x, G.world.groundY(poi.x, poi.z) + 0.6, poi.z);
    }
  }

  setup() {
    const w = G.world;
    const H = {
      cityhall: () => this.cityHall(), bank: () => this.bank(false), atm: () => this.bank(true), shop: () => this.shop(),
      gas: () => this.gasStation(), dealer: () => this.dealer(), tuning: () => this.workshop(), school: () => this.drivingSchool(), hospital: () => this.hospital(),
      police: () => this.police(), rent: () => this.rent(), loader: () => this.jobMenu('loader'), miner: () => this.jobMenu('miner'),
      taxi: () => this.jobMenu('taxi'), courier: () => this.jobMenu('courier'),
      garbage: () => this.jobMenu('garbage'), bus: () => this.jobMenu('bus'), gardener: () => this.jobMenu('gardener'), porter: () => this.jobMenu('porter'), pizza: () => this.jobMenu('pizza'),
      thief: () => this.jobMenu('thief'), truck: () => this.jobMenu('truck'), guard: () => this.jobMenu('guard'),
      gang_north: () => G.factions.gangMenu('gang_north'), gang_south: () => G.factions.gangMenu('gang_south'), camp: () => G.street.camp(),
      gang_east: () => G.factions.gangMenu('gang_east'), mafia: () => G.factions.orgMenu('mafia'), fbi: () => G.factions.orgMenu('fbi'),
      army: () => G.factions.orgMenu('army'), gov: () => G.factions.orgMenu('gov'), news: () => G.factions.orgMenu('news'),
      fire: () => G.factions.orgMenu('fire'), casino: () => this.casino(), arena: () => G.duel?.menu(), race: (poi) => G.fun.gate(poi),
      bar: () => this.barMenu(), food: () => this.shop(), clothes: () => this.clothesMenu(), gym: () => this.gymStub(), service: () => this.workshop(), warehouse: () => G.biz?.openNear(),
    };
    const labels = {
      cityhall: 'Мэрия', bank: 'Банк', atm: 'Банкомат', shop: 'Магазин', gas: 'Заправить', dealer: 'Автосалон', tuning: 'Мастерская', school: 'Автошкола',
      hospital: 'Больница', police: 'Полиция', rent: 'Аренда', loader: 'Работа', miner: 'Работа', taxi: 'Работа', courier: 'Работа',
      garbage: 'Работа', bus: 'Работа', gardener: 'Работа', porter: 'Работа', pizza: 'Работа',
      gang_north: 'Штаб банды', gang_south: 'Штаб банды', camp: 'Суп и ночлег',
      gang_east: 'Штаб банды', mafia: 'Особняк', fbi: 'ФБР', army: 'Воинская часть', gov: 'Правительство', news: 'Редакция СМИ',
      fire: 'Пожарная часть', casino: 'Казино', arena: 'Арена: дуэль', race: 'Гонка', thief: 'Угон', truck: 'Автобаза', guard: 'Инкассация',
      bar: 'Бар', food: 'Кафе', clothes: 'Одежда', gym: 'Спортзал', service: 'Автосервис', warehouse: 'Склад',
    };
    this.H = H; this.labels = labels;
    addJobPlaces(w); // угон, автобаза и инкассация: места устройства ставятся рядом с тем, что уже есть на карте
    for (const poi of w.pois) this.addPoiPoint(poi);
    // дома: часть уже куплена ботами
    for (const h of w.houses) {
      if (!G.online && !G.mp && Math.random() < 0.45) this.houseOwners[h.id] = randomRpName();
      const m = makeMarker('#51cf66', 0.6);
      m.position.set(h.x, w.groundY(h.x, h.z) + 0.6, h.z);
      m.visible = false;
      h.marker = m;
      this.points.push({ x: h.x, z: h.z, y: h.y, r: 1.8, label: 'Дом №' + h.id, fn: () => this.house(h), house: h });
    for (const [i, t] of (G.world.treasures || []).entries()) this.points.push({ x: t.x, z: t.z, r: 2.8, label: 'Копать', fn: () => this.digTreasure(i) }); // холмики кладов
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
    drawStarTimer(G.crime.wanted ? G.crime.starLeft : 0); // под звёздами: сколько осталось до снятия следующей
    G.police.update(dt);
    G.factions.update(dt);
    G.street.update(dt); tickTrial(dt); G.biz.update(dt); G.voice.update(dt);
    if (this.dead) return;
    // маркеры
    const t = performance.now() / 1000, seen = Math.min(1500, G.scene.fog.far + 20);
    for (const m of this.markers) {
      if (m.userData.poi) m.visible = Math.hypot(m.position.x - pl.x, m.position.z - pl.z) < seen; // дальше сплошной туман
      if (!m.visible) continue;
      m.userData.arrow.position.y = 2.4 + Math.sin(t * 3) * 0.25;
      m.userData.arrow.rotation.y = t * 2;
      if (m.userData.icon) m.userData.icon.position.y = 4.3 + Math.sin(t * 3 + 1.2) * 0.18; // иконка покачивается
    }
    for (const m of [this.jobMarker, this.gpsMarker]) {
      m.userData.arrow.position.y = 2.4 + Math.sin(t * 3) * 0.25;
      m.userData.arrow.rotation.y = t * 2;
    }
    for (const h of G.world.houses) {
      const dx = h.x - pl.x, dz = h.z - pl.z;
      h.marker.visible = dx * dx + dz * dz < 45 * 45;
    }
    // GPS
    if (G.waypoint) {
      this.gpsMarker.visible = true;
      this.gpsMarker.position.set(G.waypoint.x, G.world.groundY(G.waypoint.x, G.waypoint.z) + 0.6, G.waypoint.z);
      if (Math.hypot(G.waypoint.x - pl.x, G.waypoint.z - pl.z) < 6) { G.waypoint = null; notify('Вы прибыли к метке GPS', 'ok'); sfx.checkpoint(); }
    } else this.gpsMarker.visible = false;
    // ближайшая точка
    let best = null, bd2 = Infinity;
    const inCar = !!pl.vehicle;
    const here = G.interior?.id;
    for (const pt of this.points) {
      if (inCar && !pt.car && !pt.door || G.fun.race && pt.type === 'race') continue; // в машине дверь тоже предлагается: из машины выходят и входят
      if (pt.y != null && !here && Math.abs(pt.y - pl.y) > 3.5) continue; // другой этаж или мост над точкой
      if (pt.int !== here) continue; // точки внутри зданий — только там (interiors.js)
      const dx = pt.x - pl.x, dz = pt.z - pl.z, d2 = dx * dx + dz * dz;
      if (d2 < pt.r * pt.r && d2 < bd2) { bd2 = d2; best = pt; }
    }
    if (this.dig && !G.job) { // копаем клад: анимация и прогресс; отошли далеко — копание срывается
      const d = this.dig, t = G.world.treasures?.[d.i];
      if (t && Math.hypot(t.x - pl.x, t.z - pl.z) > 4) { this.dig = null; pl.anim = 'walk'; $('job-bar').classList.add('hidden'); notify('Вы отошли от холмика — клад не выкопан', 'err'); }
      else {
        d.t -= dt; pl.anim = 'mine'; this.jobText('Копаем клад...', 1 - Math.max(0, d.t) / 3);
        if (Math.random() < dt * 3) sfx.swing?.();
        if (d.t <= 0) { this.dig = null; pl.anim = 'walk'; $('job-bar').classList.add('hidden'); this.openTreasure(d.i); }
      }
    } else if (G.job) this.updateJob(dt, best);
    else this.setAction(best);
    G.taxi?.update(dt);
    // голод
    this.hungerT += dt;
    if (this.hungerT > 25) { this.hungerT = 0; p.hunger = Math.max(0, p.hunger - 1); if (p.hunger === 20) notify('Вы проголодались. Купите еду в магазине 24/7', 'err'); }
    if (p.hunger <= 0) { this.starveT += dt; if (this.starveT > 3) { this.starveT = 0; pl.hurt(1, 'Голод'); } }
    // PayDay каждые 5 минут
    this.payT += dt;
    p.playedMin += dt / 60;
    track('time', dt / 60);
    this.paydayTick();
    // о неоплаченных штрафах напоминаем один раз вскоре после входа
    if (!this.debtTold && (this.debtT = (this.debtT || 0) + dt) > 20) { this.debtTold = true; if (!dialogOpen()) owedHint(); }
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
    if (this.near) { sfx.click(); this.near.fn(this.near.poi); }
  }
  // ---------- Клады (как в Arizona: холмик, копание, иногда вопрос викторины) ----------
  digTreasure(i) {
    const p = this.p, pl = G.player;
    if (pl.vehicle || this.dig || G.job) return;
    if (!p.licenses?.treasure) { notify('Нужна лицензия на клады — $4 000 в мэрии', 'err'); return; }
    if (Date.now() - ((p.treasures || {})[i] || 0) < TREASURE_CD) { notify('Здесь недавно копали. Место пустое, приходите через несколько часов', 'info'); return; }
    this.dig = { i, t: 3 };
    sfx.swing?.();
  }

  openTreasure(i) {
    const p = this.p, q = quizOf(i);
    const done = () => {
      const sum = rewardOf(i);
      p.treasures = { ...(p.treasures || {}), [i]: Date.now() };
      this.addMoney(sum, 'за клад');
      if (i % 7 === 3) { p.inv.lockpick = (p.inv.lockpick || 0) + 1; chat.info('[Клад] В ящике, кроме денег, ещё и отмычка'); }
      sfx.money(); this.save();
      notify(`Вы откопали клад: ${fmtMoney(sum)}`, 'ok');
    };
    if (!q) return done();
    dialog({ title: 'Тайник', text: `${q[0]}\n\nОтветьте правильно — под холмиком что-то закопано.`, input: { placeholder: 'Ваш ответ' } }).then((r) => {
      if (!r.ok) return;
      if (q[1].includes(normAns(r.value))) done();
      else { notify('Неверно. Холмик остался закрыт', 'err'); chat.info(`[Клад] Правильный ответ: ${q[1][0]}`); }
    });
  }


  // Бар: выпивка и закуска; та же функция зовётся от стойки внутри интерьера
  barMenu() {
    const p = this.p;
    dialog({
      title: 'Бар', items: [
        { label: 'Бутылка пива', right: '$25' },
        { label: 'Закуска — бургер', right: '$40' },
        { label: 'Вода', right: '$15' },
      ],
    }).then((r) => {
      if (!r.ok) return;
      const buy = (it, price, what) => { if (this.spend(price)) { p.inv[it] = (p.inv[it] || 0) + 1; G.biz?.sale(price); notify(what + ' — в инвентаре (B)', 'ok'); sfx.money(); this.save(); } };
      if (r.index === 0) buy('bottle', 25, 'Бутылка у вас');
      if (r.index === 1) buy('burger', 40, 'Бургер у вас');
      if (r.index === 2) buy('water', 15, 'Вода у вас');
    });
  }

  clothesMenu() { shop.open(); } // окно магазина: вкладка одежды — там весь гардероб

  gymStub() { msgBox('Спортзал', 'Сила удара и выносливость скоро появятся: тренировки будут качать характеристики персонажа. Пока загляните внутрь — зал уже открыт для посещения.'); }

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
    this.p.pos = pl.vehicle ? { x: pl.vehicle.x, y: pl.vehicle.y, z: pl.vehicle.z } : { x: pl.x, y: pl.y, z: pl.z };
    this.p.pos.map = G.world.gta ? 'sa' : 'v';
    if (this.ownedVeh) { this.ownedVeh.rec.fuel = this.ownedVeh.fuel; const sv = svcOf(this.ownedVeh); if (sv) this.ownedVeh.rec.svc = sv; }
    G.saveProfile?.();
  }

  // PayDay идёт по общему серверному расписанию: слоты каждые 30 минут от эпохи — одинаково для всех,
  // а не от момента входа. Выплата — только если игрок отыграл 15 минут с прошлого PayDay.
  // Ручной PayDay владельца (paydayNow) расписание не сдвигает: слот и payAt он не трогает.
  paydayTick() {
    const p = this.p, min = p.playedMin || 0;
    const slot = Math.floor(Date.now() / (this.PAY_EVERY * 60000));
    if (!p.paySlot) p.paySlot = slot;
    if (slot <= p.paySlot) return;
    if (min - (p.payAt || 0) < this.PAY_NEED) return; // не отыграл 15 минут — ждём, деньги не сгорают
    p.paySlot = slot; p.payAt = min; p.payN = (p.payN | 0) + 1;
    this.payday();
  }

  // сколько минут осталось до следующего PayDay
  paydayLeft() {
    const p = this.p, min = p.playedMin || 0;
    const slotMs = this.PAY_EVERY * 60000, now = Date.now();
    const wait = Math.max(0, ((Math.floor(now / slotMs) + 1) * slotMs - now) / 60000), need = Math.max(0, this.PAY_NEED - (min - (p.payAt || 0)));
    return { min: Math.ceil(Math.max(wait, need)), need: Math.ceil(need), every: this.PAY_EVERY, played: Math.floor(min) };
  }

  addMoney(v, reason = '') {
    // надбавка за разряд работы: +3 % за каждый разряд выше первого
    const jobPay = v > 0 && G.job && JOB_PAY.test(reason) && !/на такси/.test(reason); // такси на своей машине — не работа по найму
    if (jobPay) {
      const b = jobBonus(this.p, G.job.type);
      if (b > 1) { const add = Math.round(v * (b - 1)); v += add; reason += ` · разряд +${Math.round((b - 1) * 100)} %`; }
    }
    this.p.cash += v; moneyWhy(reason);
    if (jobPay) {
      const up = addJobXp(G.job.type, v);
      if (up) {
        const nm = JOB_NAME[G.job.type] || G.job.type;
        notify(`Новый разряд: ${nm} ${up} · оплата выросла`, 'ok'); sfx.levelup?.();
        chat.info(`[Работа] ${nm}: разряд ${up}. Надбавка к оплате +${Math.round((jobBonus(this.p, G.job.type) - 1) * 100)} %`);
      }
    }
    if (v > 0 && !/на такси/.test(reason) && /^за (участок|ящик|мешок|чемодан|руду|остановку|поездку|доставку|угон|рейс|охрану|маршрут|подачу)/.test(reason)) (this.p.jobStats ||= {}).done = (this.p.jobStats.done || 0) + 1; // заказы — для достижений
    if (v > 0) { sfx.money(); track('earn', v); }
  }

  off(v) { return G.don?.off(v) ?? v; } // цена со скидкой VIP

  spend(v) {
    if (this.p.cash < v) { notify(`Недостаточно денег. Нужно ${fmtMoney(v)}`, 'err'); return false; }
    this.p.cash -= v;
    return true;
  }

  gainExp(n) {
    const p = this.p; p.exp += n; if (p.exp < expNeed(p.level)) return;
    p.exp = 0; p.level++; chat.sys(`Поздравляем! Вы достигли ${p.level} уровня!`);
  }

  // ---------- PayDay ----------
  payday() {
    const p = this.p;
    sfx.levelup();
    track('payday');
    chat.sys('__________Банковский чек__________');
    let interest = Math.min(500 + p.level * 150, Math.floor(p.bank * 0.005)); // вклад: 0,5% за PayDay, потолок растёт с уровнем
    let benefit = p.level <= 3 ? 150 : 0;
    // выплата штата: платят всем, кто отыграл 15 минут, — растёт с уровнем
    let state = 200 + p.level * 100;
    // надбавка за работу: чем выше разряд на этой работе, тем больше платят в PayDay
    let salary = G.job ? 100 + jobLevel(jobXpOf(p, G.job.type)) * 100 : 0;
    let fsal = G.factions?.salary() || 0;
    let vip = Math.round((state + benefit + salary + fsal) * ((G.don?.pay || 1) - 1));
    if ((G.bankSrv?.debt || 0) > 0) { if (vip) chat.info('[Банк] Надбавка VIP не работает, пока есть долг в банке'); vip = 0; }
    if (G.serverWorld?.x2) { interest *= 2; benefit *= 2; state *= 2; salary *= 2; fsal *= 2; vip *= 2; chat.info('[Выходные] Выплата PayDay ×2 — с пятницы до понедельника по Москве'); }
    p.bank += state + interest + benefit + salary + fsal + vip;
    p.exp += 1;
    chat.info(`Выплата штата: ${fmtMoney(state)} (уровень ${p.level}) | Проценты по вкладу: ${fmtMoney(interest)}${benefit ? ` | Пособие новичку: ${fmtMoney(benefit)}` : ''}${salary ? ` | Надбавка от работы: ${fmtMoney(salary)}` : ''}`);
    if (fsal) chat.info(`Зарплата (${FACTIONS[p.faction].name}, ${G.factions.rankName()}): ${fmtMoney(fsal)}`);
    if (vip) chat.info(`Надбавка VIP: ${fmtMoney(vip)}`);
    chat.info(`Баланс в банке: ${fmtMoney(p.bank)} | Опыт: ${p.exp}/${expNeed(p.level)}`);
    const auto = autoPayFines();
    if (auto) chat.info(`Штрафы списаны с карты: ${fmtMoney(auto)}.`);
    else if (fineSum()) sayDebt('[Банк]');
    chat.sys('___________________________________');
    this.gainExp(0);
    banner('PAYDAY', `На счёт: ${fmtMoney(state + interest + benefit + salary + fsal + vip)} · опыт +1 · следующий по серверному расписанию`, 'pay');
  }

  // Ручной PayDay владельца сервера: выплата сейчас всем онлайн, без сдвига серверного расписания
  paydayNow() { chat.sys('[PayDay] Владелец сервера выдал общий PayDay'); this.payday(); }

  // ---------- Смерть / здоровье ----------
  die() {
    if (this.dead) return;
    this.dead = true;
    const pl = G.player;
    if (pl.vehicle) this.exitVehicle(true);
    pl.setCarry(null);
    if (G.job && ['loader', 'miner', 'garbage', 'porter'].includes(G.job.type)) { G.job.step = 0; G.job.mining = 0; this.nextJobStep(); }
    if (G.street?.begging) G.street.stopBeg(true);
    if (G.crime?.wanted) { G.crime.clear(true); chat.info('Вы потеряли сознание. Розыск снят.'); }
    G.crime?.robbery && G.crime.endRobbery(false);
    pl.anim = 'lie';
    $('death').classList.remove('hidden');
    setTimeout(() => G.interiors?.leave(true, false), 3900);
    setTimeout(() => {
      $('death').classList.add('hidden');
      const hosp = G.world.pois.filter((x) => x.type === 'hospital').sort((a, b) => Math.hypot(a.x - G.player.x, a.z - G.player.z) - Math.hypot(b.x - G.player.x, b.z - G.player.z))[0];
      pl.x = hosp.x; pl.z = hosp.z + (G.world.gta ? 0 : 4);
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
    if (v.tipped && v.rig && !v.driver && v.kind !== 'traffic') { // сначала поставить на колёса
      if (v.dmg.state === 'wreck') { notify('Машина сгорела', 'err'); return; }
      if (v.rig.right()) { sfx.door('close'); notify('Вы поставили машину на колёса', 'ok', 2000); }
      return;
    }
    if (v.kind === 'remote' || (v.driver && v.driver !== pl)) { this.enterPassenger(v); return; }
    if (v.kind === 'rail') { this.boardTrain(v); return; }
    if (v.spec.kind === 'trailer') { notify('Это прицеп: у него нет кабины', 'err'); return; }
    const mine = v.owner === this.p.name;
    if (v.kind === 'remote') { notify('Это транспорт другого игрока', 'err'); return; }
    let stolen = false, jack = null;
    if (v.kind === 'traffic') {
      // угон с водителем
      if (v.pursuit) { const i = G.police.cars.indexOf(v); if (i >= 0) G.police.cars.splice(i, 1); v.pursuit = null; }
      jack = canAnimate(pl, v) && v.spec.kind !== 'bike';
      const eject = G.crime.carjack(v, jack);
      if (jack) jack = eject;
      stolen = true;
    } else if (v.kind === 'parked') {
      if (v.locked) { notify('Машина закрыта. Взломать: /lockpick (нужна отмычка, магазин 24/7)', 'err'); return; }
      v.kind = 'stolen'; stolen = true;
    } else if (v.kind === 'stolen') stolen = true;
    else if (v.kind === 'job' && v.faction && v.faction !== this.p.faction) { notify('Это служебный транспорт', 'err'); return; }
    // служебный транспорт своей работы всегда свой: фура дальнобойщика, машина инкассатора, такси, маршрутка
    const jobRide = v.kind === 'job' && (G.job?.vehicle === v || v.jobOf === this.p.name);
    if (!mine && !stolen && !jobRide) { notify('Это не ваш транспорт', 'err'); return; }
    if (v.locked) { notify('Транспорт закрыт. Нажмите 🔒 рядом с машиной (/lock)', 'err'); return; }
    if (G.street?.begging) G.street.stopBeg(true);
    pl.anim = 'walk';
    if (!stolen && v.kind !== 'rent' && !this.p.licenses.car && v.spec.kind !== 'bike' && !special(v)) {
      notify('У вас нет водительских прав! Получите их в автошколе', 'err');
      return;
    }
    // Персонаж подходит к водительской двери и садится с плавной анимацией.
    if (v.entering && v.entering !== pl) { notify('Кто-то уже садится в эту машину', 'err'); return; }
    v.entering = pl;
    v.onDamage = () => {};
    if (v.spec.noFuel || special(v)) v.engine = true;
    if (flies(v) || v.spec.kind === 'boat') this.craftHint(v);
    else if (!v.engine) notify(stolen ? 'Заведите напрямую: кнопка с мотором (/engine)' : 'Нажмите кнопку с мотором, чтобы завести двигатель (/engine)', 'info');
    if (canAnimate(pl, v) && !special(v)) {
      pl.anim = 'enterCar'; pl.busy = 1;
      const act = enterCar(pl, v, 0, jack ? { onPull: () => jack() } : {});
      pl.vehicleAction = { type: 'enter', vehicle: v, seat: 0, time: 1, duration: 1, stolen, act };
      return;
    }
    const [doorX, doorZ] = v.exitPoint();
    pl.x = doorX; pl.z = doorZ;
    pl.ry = Math.atan2(v.x - doorX, v.z - doorZ);
    pl.vehicleAction = { type: 'enter', vehicle: v, time: 1.4, duration: 1.4, stolen };
    pl.anim = 'enterCar';
    pl.busy = 1.4;
    pl.h.actionP = 0;
    sfx.door('open');
  }

  // подсказка по управлению при первой посадке за штурвал
  craftHint(v) {
    const k = 'hint_' + v.spec.kind, seen = (this.p.tips ??= {}); if (seen[k]) return; seen[k] = 1;
    const touch = matchMedia?.('(pointer: coarse)').matches;
    const T = {
      heli: touch ? 'Кнопка ▲ — вверх, ▼ — вниз, джойстик — полёт и поворот. Винт раскручивается несколько секунд' : 'W — вверх, S — вниз, ↑ ↓ — вперёд и назад, A D — поворот. Винт раскручивается несколько секунд',
      plane: touch ? 'Держите ▲ — газ. На скорости потяните джойстик на себя, чтобы взлететь; ▼ — тормоз' : 'W — газ, S — тормоз, ↓ — нос вверх (взлёт), ↑ — нос вниз, A D — крен',
      boat: 'Управление как у машины. Причаливайте на малой скорости',
    };
    notify(T[v.spec.kind], 'info', 7000);
  }
  boardTrain(v) {
    const pl = G.player;
    if (Math.abs(v.speed) > 2.5) { notify('Поезд едет. Садитесь на станции, когда он остановится', 'err'); return; }
    const lead = v.rail.veh[0] === v && !v.driver, seat = lead ? 0 : 1;
    pl.anim = 'walk'; pl.vehicle = v; pl.vehicleSeat = seat;
    if (lead) { v.driver = pl; notify('Вы машинист: вперёд — ход, назад — тормоз', 'info', 4000); }
    else { v.passengers.set(1, pl); notify('Вы в поезде. Выйти можно на станции', 'info', 3500); }
    sfx.door('close');
  }

  enterPassenger(v) {
    const pl = G.player;
    if (this.dead || this.arrested || pl.anim === 'cuffed' || G.police?.jailT > 0 || G.duel?.active || G.interior || pl.carry) {
      notify('Сейчас нельзя садиться в транспорт', 'err'); return false;
    }
    if (!v || !v.driver || v.driver === pl || !G.net?.connected) { notify('В этой машине нет водителя', 'err'); return false; }
    if (v.locked) { notify('Машина закрыта', 'err'); return false; }
    if (v.kind === 'rail') { this.boardTrain(v); return true; }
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
    if (canAnimate(pl, v)) {
      v.passengers.set(seat, pl);
      pl.anim = 'enterCar'; pl.busy = 1;
      pl.vehicleAction = { type: 'enter', vehicle: v, seat, time: 1, duration: 1, act: enterCar(pl, v, seat) };
      return true;
    }
    const [doorX, doorZ] = v.exitPoint(seat);
    pl.x = doorX; pl.z = doorZ;
    pl.ry = Math.atan2(v.x - doorX, v.z - doorZ);
    pl.vehicleAction = { type: 'enter', vehicle: v, seat, time: 1.25, duration: 1.25 };
    pl.anim = 'enterCar'; pl.busy = 1.25; pl.h.actionP = 0;
    v.passengers.set(seat, pl);
    sfx.door('open');
    return true;
  }

  exitVehicle(force = false) {
    const pl = G.player, v = pl.vehicle;
    if (!v) { if (force && pl.vehicleAction?.act) { pl.anim = 'walk'; pl.update(0); } return; }
    const jump = flies(v) && v.flying && v.y - (G.world.col?.floor(v.x, v.z, v.y) ?? 0) > 6; // прыжок с парашютом
    if (!force && !jump && Math.abs(v.speed) > 4) { notify(v.kind === 'rail' ? 'Дождитесь остановки поезда' : 'Остановитесь, чтобы выйти', 'err'); return; }
    if (v.tipped) force = true; // из лежащей машины выбираются без анимации двери
    const seat = pl.vehicleSeat || 0;
    const [x, z] = v.exitPoint(seat, true);
    if (jump) { v.driver = null; v.passengers.delete(seat); pl.vehicle = null; pl.vehicleSeat = null; pl.x = x; pl.z = z; pl.y = v.y - 1; pl._sx = x; pl._sz = z; pl.fall = 0; pl.anim = 'walk'; pl.busy = 0; engineSound(false); startFall(pl, v); return; }
    const r = G.world.collide(x, z, 0.4, v.gy ?? v.y);
    if (seat === 0) { v.driver = null; v.speed = 0; if (v.rig && v.awake()) FX.movers.add(v); }
    else v.passengers.delete(seat);
    pl.vehicle = null; pl.vehicleSeat = null;
    pl.x = r.x; pl.z = r.z; pl.ry = v.ry; if (v.tipped) pl.y = v.gy;
    if (!force && canAnimate(pl, v) && !special(v)) {
      if (seat === 0) engineSound(false);
      pl.anim = 'exitCar'; pl.busy = 1;
      const a = pl.vehicleAction = { type: 'exit', vehicle: v, seat, time: 1, duration: 1 };
      // дверь можно не закрывать: достаточно пойти дальше, как в GTA
      a.act = leaveCar(pl, v, seat, { skipClose: () => a.push, done: () => { const q = G.world.collide(pl.x, pl.z, 0.4, v.y); pl.x = q.x; pl.z = q.z; } });
      return;
    }
    if (!force) {
      pl.vehicleAction = { type: 'exit', vehicle: v, time: 1.2, duration: 1.2 };
      pl.anim = 'exitCar'; pl.busy = 1.2; pl.h.actionP = 0;
      if (seat === 0) engineSound(false);
      sfx.door('open');
      return;
    }
    pl.anim = 'walk'; pl.busy = 0;
    if (seat === 0) engineSound(false);
    sfx.door('close');
  }

  toggleEngine() {
    const v = G.player.vehicle;
    if (!v) return;
    if (v.fuel <= 0) { notify('Бак пуст! Используйте канистру или доберитесь до АЗС', 'err'); return; }
    if ((G.player.vehicleSeat || 0) > 0 || v.driver !== G.player) { notify('Двигателем управляет водитель', 'err'); return; }
    if (!v.engine) {
      // аккумулятор: разряженный, а зимой и замёрзший, крутит стартер через раз
      const st = startEngine(v);
      if (!st.ok) { notify(st.why, 'err', 5000); sfx.error(); return; }
      if (st.slow) notify('Стартер крутит тяжело — аккумулятор почти сел', 'info', 3500);
    }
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

  horn() { if (G.player.vehicle) { sfx.horn(G.player.vehicle); G.net?.event('horn'); } }

  // точка на дороге рядом с (x,z)
  roadSpotNear(x, z) {
    if (G.world.gta) return G.world.roadSpotNear(x, z);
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

  // ближайший причал или стоянка самолётов: места из карты GTA SA
  berthNear(spec) {
    const pl = G.player, sea = CAR_MODELS.skimmer; let best = null, bd = 1e12; // гидроплан — только на воду
    for (const [m, l] of Object.entries(STANDS)) if (CAR_MODELS[m]?.kind === spec.kind && (CAR_MODELS[m] === sea || spec !== sea && CAR_MODELS[m] !== sea || spec === sea && !STANDS.skimmer)) for (const [x, y, z, ry] of l) {
      const d = (x - pl.x) ** 2 + (z - pl.z) ** 2; if (d < bd && !G.vehicles.some((v) => Math.hypot(v.x - x, v.z - z) < 7 && v !== this.ownedVeh && v.kind !== 'parked')) { bd = d; best = { x, y, z, ry }; }
    }
    if (best) for (const v of [...G.vehicles]) if (v.kind === 'parked' && !v.driver && Math.hypot(v.x - best.x, v.z - best.z) < 7) v.dispose();
    return best;
  }

  // номер в гараже или сама запись: общая машина семьи (rec.fam)
  spawnOwnedCar(index = 0) {
    const rec = typeof index === 'object' ? index : this.p.cars?.[index];
    if (!rec) { notify('У вас нет личного транспорта', 'err'); return; }
    const spec = CAR_MODELS[rec.model];
    if (!spec) { notify('Не удалось вызвать транспорт: модель не найдена. Обратитесь в поддержку.', 'err'); return; }
    if (this.ownedVeh && G.player.vehicle === this.ownedVeh) {
      notify('Вы уже в своём транспорте', 'err'); return;
    }

    // Сначала ищем место: roadSpotNear может вернуть null, если все точки заняты.
    const s = ['boat', 'plane'].includes(spec.kind) && G.world.gta ? this.berthNear(spec) : this.roadSpotNear(G.player.x, G.player.z);
    if (!s || !Number.isFinite(s.x) || !Number.isFinite(s.z) || !Number.isFinite(s.ry)) {
      notify('Рядом нет свободного места для транспорта. Отойдите от дороги и попробуйте ещё раз.', 'err');
      return;
    }

    const color = rec.color || spec.colors?.[0] || '#c0392b', savedFuel = rec.fuel == null ? NaN : Number(rec.fuel);
    const fuel = Number.isFinite(savedFuel) ? clamp(savedFuel, 0, spec.tank) : spec.tank;
    let v;
    try {
      v = new Vehicle(rec.model, color, s.x, s.z, s.ry, {
        kind: 'owned', owner: this.p.name, fuel, y: s.y, tn: rec.tn, pl: rec.pl,
      });
    } catch (err) {
      console.error('[Vexorium] Не удалось создать личный транспорт:', err);
      notify('Не удалось создать транспорт. Попробуйте ещё раз.', 'err');
      return;
    }

    if (this.ownedVeh) {
      this.ownedVeh.rec.fuel = this.ownedVeh.fuel;
      if (this.ownedVeh.rec.id !== rec.id) G.fam?.park(this.ownedVeh);
      this.ownedVeh.dispose();
    }
    v.rec = rec;
    this.ownedVeh = v;
    G.waypoint = { x: s.x, z: s.z };
    notify(spec.kind === 'boat' ? `${spec.name} ждёт у причала. Метка на карте` : spec.kind === 'plane' ? `${spec.name} ждёт на аэродроме. Метка на карте` : `${spec.name} доставлен. Метка на карте`, 'ok');
  }

  carMenu() {
    if (!this.p.cars.length) { msgBox('Мой транспорт', 'У вас нет личного транспорта.\nКупить машину можно в автосалоне (иконка 🚗 на карте).'); return; }
    dialog({
      title: 'Мой транспорт',
      text: G.don?.has ? `Гараж: ${this.p.cars.length} из ${G.don.slots}` : '',
      items: this.p.cars.map((c) => ({ label: CAR_MODELS[c.model]?.name || c.model, right: (c.until ? `ещё ${Math.max(1, Math.ceil((c.until - Date.now()) / 36e5))} ч · ` : '') + Math.round(c.fuel ?? CAR_MODELS[c.model]?.tank ?? 0) + 'л' })),
      ok: 'Выбрать',
    }).then(async (r) => {
      if (!r.ok) return; const c = this.p.cars[r.index], s = CAR_MODELS[c.model]; if (!G.don?.has || !s) { this.spawnOwnedCar(r.index); return; }
      const sell = Math.floor(s.price / 2), a = await dialog({ title: s.name, items: [{ label: 'Вызвать' }, { label: 'Продать автосалону', right: c.until ? 'выдана на время' : c.vc ? 'эксклюзив' : fmtMoney(sell) }] }); if (!a.ok) return;
      if (a.index === 0) this.spawnOwnedCar(this.p.cars.indexOf(c)); else if (c.vc) notify(c.until ? 'Машина выдана на время' : 'Эксклюзивную машину продать нельзя', 'err'); else if (await confirmBox('Продажа', `Продать ${s.name} за ${fmtMoney(sell)}?`, 'Продать', 'Отмена')) G.don.sellCar(c.id);
    });
  }

  fill() {
    const v = G.player.vehicle;
    if (!v) { notify('Заправлять можно только находясь в транспорте', 'err'); return; }
    const need = Math.ceil(v.spec.tank - v.fuel);
    if (need <= 0) { notify('Бак полон', 'info'); return; }
    const cost = this.off(need * 3);
    confirmBox('АЗС', `Заправить ${need} л за ${fmtMoney(cost)}?\nЦена: $3 за литр`, 'Заправить', 'Отмена').then((ok) => {
      if (!ok || !this.spend(cost)) return; G.biz.sale(cost);
      v.fuel = v.spec.tank;
      sfx.money();
      chat.me(this.p.name, 'вставил пистолет в бак и заправил транспорт');
    });
  }

  // ---------- Места ----------
  // лицензия на оказание услуг другим игрокам
  buyLicense(key, price, name, text) {
    const p = this.p;
    if (p.licenses?.[key]) { notify(`Лицензия «${name}» у вас уже есть`, 'info'); return; }
    confirmBox(name, `${text}\n\nСтоимость: ${fmtMoney(price)}`, 'Купить', 'Отмена').then((ok) => {
      if (!ok || !this.spend(price)) return;
      p.licenses ||= {};
      p.licenses[key] = true;
      sfx.money();
      chat.info(`Получена лицензия: ${name}. Список ваших услуг — команда /услуга`);
      G.net?.send({ t: 'save', p });
      this.addJobXp?.(1);
    });
  }

  cityHall() {
    const p = this.p;
    dialog({
      title: 'Мэрия',
      items: [
        { label: 'Центр занятости (список работ)' },
        { label: 'Пособие для новичков', right: p.benefitTaken ? 'получено' : '$300' },
        { label: 'Сменить имя', right: G.don?.has ? 'донат' : '$5.000' },
        { label: 'Информация о городе' },
        { label: 'Лицензия на оружие', right: p.licenses?.gun ? 'есть' : '$3.000' },
        { label: 'Лицензия адвоката — снижать штрафы другим', right: p.licenses?.law ? 'есть' : '$2.500' },
        { label: 'Лицензия автомеханика — чинить машины другим', right: p.licenses?.mech ? 'есть' : '$3.000' },
        { label: 'Лицензия на клады — откапывать тайники', right: p.licenses?.treasure ? 'есть' : '$4.000' },
      ],
    }).then((r) => {
      if (!r.ok) return;
      if (r.index === 0) this.jobsList();
      if (r.index === 1) {
        if (p.benefitTaken) { notify('Вы уже получали пособие', 'err'); return; }
        p.benefitTaken = true; this.addMoney(300, 'пособие');
        chat.info('Вы получили пособие для новичков. Удачи в городе!');
      }
      if (r.index === 2 && G.don?.has) G.don.open('srv');
      else if (r.index === 2) {
        dialog({ title: 'Смена имени', text: 'Введите новое имя в формате Имя_Фамилия.\n(Смена имени отразится в чате и над головой)', input: { placeholder: 'Ivan_Petrov' }, ok: 'Сменить' }).then((r2) => {
          if (!r2.ok) return;
          if (!/^[A-Z][a-z]{1,15}_[A-Z][a-z]{1,15}$/.test(r2.value)) { notify('Неверный формат имени (пример: Ivan_Petrov)', 'err'); return; }
          if (G.net?.offline() || !this.spend(5000)) return;
          G.renameProfile?.(r2.value);
        });
      }
      if (r.index === 4) G.weapons?.licenseMenu();
      if (r.index === 5) this.buyLicense('law', 2500, 'Адвокат', 'Вы сможете предлагать другим игрокам защиту в суде: /defend [id] [цена]. Штрафы ваших клиентов станут вдвое меньше.');
      if (r.index === 6) this.buyLicense('mech', 3000, 'Автомеханик', 'Вы сможете чинить машины других игроков за деньги: /repair [id] [цена].');
      if (r.index === 7) this.buyLicense('treasure', 4000, 'Клады', 'Вы сможете откапывать клады: по всему штату разбросаны холмики земли. Подойдите и копайте. Часть тайников откроется только после правильного ответа на вопрос.');
      if (r.index === 3) msgBox('Город', 'Добро пожаловать в штат Vexorium!\n\n• Начните с работы носильщика на вокзале, грузчика на складе или шахтёра.\n• Получите права в автошколе, чтобы работать таксистом и доставщиком.\n• Каждые 5 минут — PayDay: опыт и проценты по вкладу.\n• Следите за сытостью — покупайте еду в магазине 24/7.\n• Отыгрывайте роль: используйте /me, /do, /try.');
    });
  }

  jobsList() {
    const jobs = [['porter', 'Носильщик (вокзал)', '1 lvl'], ['pizza', 'Развозчик пиццы (без прав)', '1 lvl'], ['loader', 'Грузчик (склад)', '1 lvl'], ['miner', 'Шахтёр (шахта)', '1 lvl'], ['taxi', 'Таксист (нужны права)', '2 lvl'], ['courier', 'Доставщик (нужны права)', '2 lvl'], ['garbage', 'Мусорщик (переработка)', '1 lvl'], ['gardener', 'Садовник (Вексор-Хиллз)', '1 lvl'], ['bus', 'Водитель маршрутки (нужны права)', '2 lvl']];
    dialog({ title: 'Центр занятости', text: 'Выберите работу — на карте появится метка.', items: jobs.map((j) => ({ label: j[1], right: j[2] })), ok: 'Метка GPS' }).then((r) => {
      if (!r.ok) return;
      const poi = G.world.pois.find((x) => x.type === jobs[r.index][0]);
      G.waypoint = { x: poi.x, z: poi.z };
      notify('Метка установлена: ' + poi.name, 'info');
    });
  }

  bank(atm) { bank.open(atm); }
  bankDep() { bank.open(false, 'dep'); } // вкладка депозита из телефона
  bankPay() { bank.open(false, 'pay'); }

  // Штрафы: есть долг — сразу вкладка «Штрафы» в банке, нет — метка на ближайший банкомат
  fines() {
    if (fineCount()) { bank.open(false, 'fine'); return; }
    markAtm('Неоплаченных штрафов нет. Ближайший банкомат: ');
  }

  pay(id, sum, fromBank = false) {
    const p = this.p;
    sum = Math.floor(sum);
    if (!(id > 0) || !(sum > 0)) { chat.info('Используйте: /pay [id] [сумма]'); return; }
    if (sum > 100000) { notify('Максимум $100.000 за раз', 'err'); return; }
    if (G.net?.offline()) return;
    const remote = G.remotes.get(id);
    const bot = G.ai.bots.find((b) => b.id === id);
    const target = remote || bot;
    if (!target) { notify('Игрок с таким ID не найден', 'err'); return; }
    if (!fromBank && Math.hypot(target.x - G.player.x, target.z - G.player.z) > 6) { notify('Игрок слишком далеко', 'err'); return; }
    if (fromBank) { if (p.bank < sum) { notify('Недостаточно средств', 'err'); return; } p.bank -= sum; }
    else { if (p.cash < sum) { notify('Недостаточно наличных', 'err'); return; } p.cash -= sum; }
    if (!fromBank) chat.me(p.name, `передал ${target.name} деньги`);
    chat.money(`Вы передали ${fmtMoney(sum)} игроку ${target.name}[${id}]`);
    if (remote) { this.save(); G.net?.pay(id, sum); G.net?.resume.undo({ bank: sum }); }
    else setTimeout(() => chat.say(bot.name, bot.id, pick(['Спасибо!', 'О, благодарю', 'Спасибо, брат']), bot), 1200);
  }

  shop() { shop.open(); }
  buyItem(k) {
    if (bag.full(k)) return false;
    const cost = this.off(ITEMS[k].price); if (!this.spend(cost)) return false;
    G.biz.sale(cost); this.p.inv[k] = (this.p.inv[k] || 0) + 1; sfx.money(); notify(`Куплено: ${ITEMS[k].name}`, 'ok', 1600); return true;
  }

  // надеть облик; новый сначала покупается
  wear(id) {
    const s = SKINS.find((x) => x.id === id), p = this.p, owned = p.wardrobe || (p.wardrobe = []); if (!s || id === p.skin) return;
    if (!owned.includes(id) && !G.don?.s?.skins.includes(id)) { const cost = this.off(s.price ?? 500); if (!this.spend(cost)) return; G.biz.sale(cost); sfx.money(); owned.push(id); }
    if (p.faction && p.duty) { p.civSkin = id; notify('Снимите форму, чтобы надеть эту одежду', 'info'); return; }
    p.skin = p.civSkin = id; G.player.setSkin(id); chat.me(p.name, 'переоделся в новую одежду'); G.net?.sendNow?.(); this.save();
  }

  inventory() { bag.open(); }

  useItem(k) {
    const p = this.p, pl = G.player;
    if (!p.inv[k]) { notify('У вас нет: ' + itemInfo(k).name, 'err'); return; }
    if (k === 'bottle') { notify('Бутылки сдаются в магазине 24/7', 'info'); return; }
    if (k === 'lockpick') { G.crime.startLockpick(); return; }
    if (k === 'salut' || k === 'sparkler') { G.holiday.use(k); return; }
    if (k === 'mandarin') { p.hunger = Math.min(100, p.hunger + 15); p.health = Math.min(100, p.health + 3); chat.me(p.name, 'съел мандарин'); sfx.eat(); track('eat'); }
    else if (k === 'burger') { p.hunger = Math.min(100, p.hunger + 35); chat.me(p.name, 'съел бургер'); sfx.eat(); track('eat'); }
    else if (k === 'water') { p.hunger = Math.min(100, p.hunger + 10); p.health = Math.min(100, p.health + 5); chat.me(p.name, 'выпил воды'); sfx.eat(); track('eat'); }
    else if (k === 'medkit') { if (p.health >= 100) { notify('Вы здоровы', 'info'); return; } p.health = Math.min(100, p.health + 60); chat.me(p.name, 'использовал аптечку'); }
    else if (k === 'repair' || k === 'canister') {
      const v = pl.vehicle || G.vehicles.find((x) => x.owner === p.name && Math.hypot(x.x - pl.x, x.z - pl.z) < 6);
      if (!v) { notify('Рядом нет вашего транспорта', 'err'); return; }
      if (k === 'repair') { v.hp = 1000; chat.me(p.name, 'достал ремкомплект и починил транспорт'); notify('Кузов и двигатель починены. Масло, колодки и шины меняют в мастерской', 'info', 4000); }
      else { v.fuel = Math.min(v.spec.tank, v.fuel + 10); chat.me(p.name, 'залил бензин из канистры'); }
    }
    p.inv[k]--;
  }

  gasStation() { this.fill(); }

  // Мастерская: тюнинг и обслуживание в одном месте — приезжаешь и выбираешь, что нужно.
  workshop() {
    const v = this.ownNear();
    dialog({
      title: 'Мастерская', text: v ? 'Что делаем с машиной?' : 'Мастерская принимает свои машины из гаража. Пригоните машину и остановитесь рядом.',
      items: v ? [{ label: 'Тюнинг', right: 'цвет, диски, номера' }, { label: 'Обслуживание', right: 'масло, колодки, шины, АКБ' }] : null,
      ok: v ? 'Выбрать' : 'Понятно',
    }).then((r) => { if (!r.ok || !v) return; if (r.index === 1) this.serviceMenu(); else tuning.open(); });
  }

  // Своя машина рядом с игроком: на ней приехали или она стоит в паре метров
  ownNear() {
    const pl = G.player, v = pl.vehicle;
    if (v && v.rec) return v;
    return G.vehicles.find((x) => x.rec && Math.hypot(x.x - pl.x, x.z - pl.z) < 8) || null;
  }

  // Обслуживание машины: список деталей, их состояние и цена замены.
  serviceMenu() {
    const v = this.ownNear(), p = this.p;
    if (!v) { notify('Пригоните свою машину из гаража и остановитесь рядом', 'err', 4000); return; }
    if (!svcOf(v)) { notify('Обслуживать можно только свою машину из гаража', 'err'); return; }
    if (Math.abs(v.speed) > 1) { notify('Остановитесь', 'err'); return; }
    const list = serviceState(v), all = serviceDo(v, 'all');
    const items = list.map((d) => ({
      label: `${d.ico} ${d.name}`,
      right: d.now > 92 ? 'как новая' : `${d.now} % · ${fmtMoney(serviceDo(v, d.k).sum)}`,
      color: d.bad ? '#ff8787' : d.now < 60 ? '#ffd43b' : undefined,
    }));
    items.push({ label: '🔧 Полное ТО', right: all.ok ? fmtMoney(all.sum) : 'не требуется', color: '#8ce99a' });
    const km = Math.round(svcOf(v).km);
    dialog({
      title: 'Обслуживание', text: `Пробег: ${km} км. Деньги: ${fmtMoney(p.cash + p.bank)}.\nИзношенные детали портят езду: старое масло не тянет, стёртые колодки длиннее тормозят, лысые шины не держат дорогу, а севший аккумулятор зимой не заводит машину.`,
      items, ok: 'Заменить', cancel: 'Уйти',
    }).then((r) => {
      if (!r.ok) return;
      const key = r.index >= list.length ? 'all' : list[r.index].k;
      const res = serviceDo(v, key);
      if (!res.ok) { notify(res.why, 'info'); return; }
      if (!this.spend(res.sum)) return;
      serviceApply(v, res.list);
      notify(`Готово: ${res.names.join(', ')} — ${fmtMoney(res.sum)}`, 'ok', 4000);
      this.save();
    });
  }

  // Автосалон: разделы как в San Andreas; у катеров и авиации свои
  dealer() { dealer.open(); }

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
    const cost = this.off(Math.ceil((100 - p.health) * 3));
    confirmBox('Больница', `Лечение до 100 HP стоит ${fmtMoney(cost)}`, 'Лечиться', 'Отмена').then((ok) => {
      if (ok && this.spend(cost)) { p.health = 100; chat.me(p.name, 'прошёл курс лечения'); }
    });
  }

  police() { G.factions.policeMenu(); }

  // скутер из проката: первый час в городе — бесплатно; повторный вызов подаёт его к игроку
  freeRide() { return (this.p.playedMin || 0) < 60; }
  rent() {
    const v = this.rentVeh, live = v && !v.disposed && G.vehicles.includes(v) && v.hp > 0, free = this.freeRide();
    if (live && !v.driver) { confirmBox('Аренда', 'Скутер у вас уже есть. Подать его сюда?', 'Подать', 'Отмена').then((ok) => ok && this.callRent()); return; }
    if (live) { notify('У вас уже есть арендованный скутер', 'err'); return; }
    confirmBox('Аренда', free ? `Скутер «Шмель» для новичка — бесплатно.\nПрава не нужны. Бесплатный прокат действует ещё ${Math.max(1, Math.ceil(60 - (this.p.playedMin || 0)))} мин. игры.` : 'Арендовать скутер «Шмель» за $15?\nПрава не нужны.', free ? 'Взять бесплатно' : 'Арендовать', 'Отмена').then((ok) => { if (ok && (free || this.spend(15))) this.callRent(); });
  }
  callRent() {
    const pl = G.player, s = this.roadSpotNear(pl.x, pl.z); if (!s) { notify('Рядом нет дороги. Подойдите к улице', 'err'); return; }
    const old = this.rentVeh; if (old && !old.disposed) { if (pl.vehicle === old) return; old.dispose(); }
    this.rentVeh = new Vehicle('scooter', '#ffd43b', s.x, s.z, s.ry, { kind: 'rent', owner: this.p.name });
    G.waypoint = { x: s.x, z: s.z };
    notify('Скутер ждёт вас на дороге (метка GPS)', 'ok');
  }

  house(h) {
    const p = this.p;
    const owner = this.houseOwners[h.id];
    if (p.house === h.id) {
      dialog({ title: `Дом №${h.id}`, items: [{ label: 'Отдохнуть (восстановить HP и сытость)' }, { label: 'Продать государству', right: fmtMoney(h.price * 0.7) }] }).then(async (r) => {
        if (!r.ok) return;
        if (r.index === 0) { p.health = 100; p.hunger = 100; chat.me(p.name, 'зашёл домой и отдохнул'); notify('Вы отдохнули дома', 'ok'); }
        if (r.index === 1 && (await confirmBox('Продажа', `Продать дом за ${fmtMoney(h.price * 0.7)}?`))) {
          this.selling = { id: h.id, sum: Math.floor(h.price * 0.7) };
          if (G.net?.isServer) G.net.send({ t: 'sellhouse', price: h.price }); else this.houseSold(h.id); // на сервере деньги — после его ответа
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

  houseSold(id) {
    const s = this.selling; if (s?.id !== id || this.p.house !== id) return;
    this.selling = null; this.p.house = null; this.p.bank += s.sum; notify('Дом продан. Деньги на счёте', 'ok'); this.save();
  }

  goHome() {
    if (this.p.house == null) { notify('У вас нет дома', 'err'); return; }
    const h = G.world.houses[this.p.house];
    G.waypoint = { x: h.x, z: h.z };
    notify('Метка GPS: ваш дом', 'info');
  }

  // ---------- Работы ----------
  jobMenu(type) {
    if (isExtra(type)) return extraMenu(this, type);
    const names = { loader: 'Грузчик', miner: 'Шахтёр', taxi: 'Таксист', courier: 'Доставщик', garbage: 'Мусорщик', bus: 'Водитель маршрутки', gardener: 'Садовник', porter: 'Носильщик', pizza: 'Развозчик пиццы' };
    const desc = {
      loader: 'Переносите ящики со склада в фургон.\nОплата: $90–120 за ящик.',
      porter: 'Помогайте пассажирам у вокзала: берите чемоданы и относите их к стоянке такси.\nОплата: $70–95 за чемодан.',
      pizza: 'Развозите горячую пиццу на скутере. Права не нужны, уровень любой.\nОплата: $90–190 за заказ, чаевые — если пицца не остыла, и бонус $200 за пять заказов.',
      miner: 'Добывайте руду и относите её в вагонетку.\nОплата: $130–170 за руду.',
      taxi: 'Получайте вызовы диспетчера, забирайте пассажира и везите к точке назначения.\nОплата по счётчику за фактическое расстояние; за аккуратную поездку бывают чаевые и бонус.\nТребуются права и 2 уровень.',
      courier: 'Развозите товары по магазинам и домам на фургоне.\nОплата: $220 за точку + бонус $300 за рейс.\nТребуются права и 2 уровень.',
      garbage: 'Собирайте мешки с мусором у баков на улицах и относите их в контейнер на базе.\nОплата: $80–115 за мешок.',
      bus: 'Возите пассажиров по маршруту из 6 остановок на маршрутке.\nОплата: $120 за остановку + бонус $350 за круг.\nТребуются права и 2 уровень.',
      gardener: G.world.gta ? 'Ухаживайте за газонами вилл Вайнвуда: стрижка и полив.\nОплата: $140–180 за участок.' : 'Ухаживайте за газонами вилл в Вексор-Хиллз: стрижка и полив.\nОплата: $140–180 за участок.',
    };
    if (G.job && G.job.type === type) {
      confirmBox(names[type], `Вы работаете: ${names[type]}.\nЗаработано за смену: ${fmtMoney(G.job.earned)}\n${jobXpText(this.p, type)}\nЗакончить рабочий день?`, 'Уволиться', 'Продолжить').then((ok) => ok && this.quitJob());
      return;
    }
    if (G.job) { notify('Сначала закончите текущую работу (/quitjob)', 'err'); return; }
    confirmBox(names[type], desc[type] + '\n\n' + jobXpText(this.p, type), 'Начать работу', 'Отмена').then((ok) => {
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
    if (type === 'pizza') { const pl = G.player, D = (q) => Math.hypot(q.x - pl.x, q.z - pl.z), q = w.pois.filter((x) => x.type === 'pizza').sort((a, b) => D(a) - D(b))[0]; G.job.base = { x: q.x, z: q.z, y: q.y }; G.job.left = 5; }
    if (type === 'taxi' || type === 'courier' || type === 'bus' || type === 'pizza') {
      const sp = type === 'pizza' ? G.job.base : type === 'taxi' ? w.taxiSpawn : type === 'bus' ? w.busSpawn : w.vanSpawn;
      const s = this.roadSpotNear(sp.x, sp.z);
      if (!s) { notify('Парковка занята — подойдите чуть позже', 'err'); this.quitJob(); return; }
      const v = new Vehicle(type === 'taxi' ? (Math.random() < 0.5 ? 'taxi' : 'taxi2109') : type === 'bus' ? 'paz3205' : type === 'pizza' ? (w.gta ? 'pizzaboy' : 'scooter') : 'van', type === 'pizza' ? '#b3121c' : type === 'taxi' ? '#f5c518' : '#ffffff', s.x, s.z, s.ry, { kind: 'job', owner: this.p.name });
      G.job.vehicle = v;
      G.job.step = -1;
      G.job.target = { x: s.x, z: s.z };
      this.jobText(type === 'pizza' ? 'Садитесь на скутер с пиццей (метка)' : 'Сядьте в рабочий транспорт (метка)');
    } else this.nextJobStep();
  }

  quitJob() {
    if (!G.job) { notify('Вы нигде не работаете', 'err'); return; }
    const j = G.job;
    if (j.extra) endExtra(this);
    if (j.vehicle) {
      if (G.player.vehicle === j.vehicle) this.exitVehicle(true);
      j.vehicle.dispose();
    }
    if (j.passenger) j.passenger.dispose(); j.client?.dispose();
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
    } else if (j.type === 'porter') {
      if (j.step === 0) {
        const s = pick(w.porter.pick.filter((q) => q !== j.spot && Math.hypot(q.x - G.player.x, q.z - G.player.z) > 6)); j.spot = s; j.client?.dispose();
        const c = j.client = new Ped(pick(civilSkins()), { kind: 'npc' }); c.x = s.x; c.z = s.z; c.y = s.y ?? c.y; c.hintY = s.y; c.anim = 'wave'; c.ry = Math.atan2(G.player.x - s.x, G.player.z - s.z); c.sync(0);
        this.setJobTarget(s.x, s.z); this.jobText(`Возьмите чемодан у пассажира (${j.count + 1})`);
      } else { this.setJobTarget(w.porter.drop.x, w.porter.drop.z); this.jobText('Отнесите чемодан к стоянке такси'); }
    } else if (j.type === 'miner') {
      if (j.step === 0) { const r = pick(w.minerRocks); j.rock = r; this.setJobTarget(r.x, r.z); this.jobText('Подойдите к породе и добывайте'); }
      else { this.setJobTarget(w.mineDrop.x, w.mineDrop.z); this.jobText('Отнесите руду к вагонетке'); }
    } else if (j.type === 'garbage') {
      if (j.step === 0) {
        if (w.gta) { const l = w.trashBins.filter((b) => { const d = Math.hypot(b.x - w.garbageBase.x, b.z - w.garbageBase.z); return d > 15 && d < 260; }); const b = l.length ? pick(l) : w.garbageBase; w.note(b); this.setJobTarget(b.x, b.z); this.jobText(`Соберите мусор у бака (мешок ${j.count + 1})`); return; }
        // мусорный бак на тротуаре соседних кварталов
        const b = w.garbageBase, o = LOT / 2 - 1.5;
        const k = randi(0, 3), t = rand(-18, 18);
        const off = [[t, -o], [o, t], [t, o], [-o, t]][k];
        const bx = b.x + randi(-1, 1) * (LOT + 14), bz = b.z + randi(-1, 1) * (LOT + 14);
        this.setJobTarget(bx + off[0], bz + off[1]);
        this.jobText(`Соберите мусор у бака (мешок ${j.count + 1})`);
      } else { this.setJobTarget(w.garbageDrop.x, w.garbageDrop.z); this.jobText('Отнесите мешок в контейнер на базе'); }
    } else if (j.type === 'gardener') {
      let vill = w.houses.filter((h) => /Вексор/.test(h.cls || ''));
      if (w.gta) { const g = w.pois.find((x) => x.type === 'gardener'), dst = (h) => Math.hypot(h.x - g.x, h.z - g.z); vill = [...w.houses].sort((a, b) => dst(a) - dst(b)).slice(0, 8).filter((h) => h !== j.lawn); }
      const h = pick(vill.length ? vill : w.houses);
      if (w.gta) { j.lawn = h; this.setJobTarget(h.x, h.z); }
      else this.setJobTarget(h.x + rand(-3, 3), h.z + 4);
      this.jobText(`Подстригите газон у виллы (участок ${j.count + 1})`);
    }
  }

  randomSidewalk(minD, maxD) {
    if (G.world.gta) return G.world.randomSidewalk(minD, maxD, true);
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
    if (j.extra) { updateExtra(this, dt); return; }
    const t = j.target;
    const d = t ? Math.hypot(t.x - pl.x, t.z - pl.z) : 1e9;
    switch (j.type) {
      case 'porter': j.client?.sync(dt); // пассажир машет рукой
      case 'loader':
      case 'garbage':
      case 'gardener':
      case 'miner': {
        if (d < 1.8 && !pl.vehicle) {
          const label = j.type === 'gardener' ? 'Стричь газон' : j.type === 'garbage' ? (j.step === 0 ? 'Собрать мусор' : 'Выбросить') : j.step === 0 ? (j.type === 'miner' ? 'Добывать' : j.type === 'porter' ? 'Взять чемодан' : 'Взять ящик') : j.type === 'porter' ? 'Поставить' : 'Положить';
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
      case 'pizza': j.client?.sync(dt);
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
        if (j.type === 'pizza' && j.phase !== 'return' && (j.meterUiT = (j.meterUiT || 0) + dt) >= 0.5) { j.meterUiT = 0; const s = Math.ceil((j.due - performance.now()) / 1000); this.jobText(`Заказ ${6 - j.left}/5 · ${s > 0 ? `пицца горячая ещё ${s} с` : 'пицца остыла'}`); }
        const dd = Math.hypot(j.target.x - v.x, j.target.z - v.z);
        if (dd < 7 && Math.abs(v.speed) < 2) this.jobVehicleArrive();
        break;
      }
    }
  }

  jobAct() {
    const j = G.job, pl = G.player;
    if (j.extra) return extraAct(this);
    if (j.type === 'porter') {
      if (j.step === 0) { pl.busy = 0.6; pl.caseColor = pick(['#7a3b22', '#23395d', '#2f4f3a', '#8c1c2b', '#3a3a40']); pl.setCarry('case'); if (j.client) j.client.anim = 'walk'; j.step = 1; sfx.click(); }
      else { pl.setCarry(null); const pay = randi(70, 95); j.earned += pay; j.count++; this.addMoney(pay, 'за чемодан'); j.step = 0; }
      this.nextJobStep(); return;
    }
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
    if (j.type === 'pizza') {
      if (!(resume && j.dest)) {
        j.client?.dispose(); j.client = null;
        if (j.left <= 0) { j.phase = 'return'; j.dest = this.roadSpotNear(j.base.x, j.base.z) || j.base; }
        else {
          j.phase = 'go'; let s = null; for (let i = 0; i < 12; i++) { s = this.randomSidewalk(90, 420); if (Math.hypot(s.x - j.base.x, s.z - j.base.z) < 520) break; }
          const c = j.client = new Ped(pick(civilSkins()), { kind: 'npc' }); c.x = s.x; c.z = s.z; c.y = s.y ?? c.y; c.hintY = s.y; c.anim = 'wave'; c.sync(0);
          j.dest = this.roadSpotNear(s.x, s.z) || s; j.way = Math.hypot(j.dest.x - j.vehicle.x, j.dest.z - j.vehicle.z); c.ry = Math.atan2(j.dest.x - s.x, j.dest.z - s.z);
          j.due = performance.now() + (j.way / 6 + 25) * 1000;
        }
      }
      this.setJobTarget(j.dest.x, j.dest.z); this.jobText(j.phase === 'return' ? 'Вернитесь в пиццерию за бонусом' : `Заказ ${6 - j.left}/5: везите пиццу к клиенту`); return;
    }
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
        const close = G.world.gta ? pool.filter((q) => { const d = Math.hypot(q.x - j.vehicle.x, q.z - j.vehicle.z); return d > 120 && d < 1100; }) : pool;
        const p = pick(close.length ? close : pool);
        const sp = this.roadSpotNear(p.x, p.z) || p;
        j.dest = { x: sp.x, z: sp.z };
      }
      this.setJobTarget(j.dest.x, j.dest.z);
      this.jobText(j.phase === 'return' ? 'Вернитесь на базу за бонусом' : `Доставьте товар (${j.count % 5 + 1}/5)`);
    }
  }

  jobVehicleArrive() {
    const j = G.job;
    if (j.type === 'pizza') {
      if (j.phase === 'return') { j.earned += 200; this.addMoney(200, 'бонус за рейс'); j.left = 5; chat.sys('[Пиццерия] Пять заказов доставлено! Вот следующие пять.'); }
      else {
        const hot = j.due > performance.now(), tip = hot ? randi(25, 70) : 0, pay = Math.min(190, Math.round(90 + j.way * 0.22)); j.left--; j.count++; j.earned += pay + tip;
        this.addMoney(pay + tip, `за доставку пиццы${tip ? ` · чаевые ${fmtMoney(tip)}` : ''}`); if (j.client) chat.say('Клиент', '-', pick(hot ? ['Спасибо, ещё горячая!', 'Быстро! Держи чаевые', 'О, моя пепперони!'] : ['Пицца остыла, но спасибо', 'Долго же вы ехали']), G.player);
      }
      sfx.door(); this.jobNextVehicleTarget(); return;
    }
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
      engine: () => this.toggleEngine(), service: () => this.serviceMenu(), to: () => this.serviceMenu(),
      lock: () => this.toggleLock(),
      fill: () => {
        const gas = G.world.pois.filter((x) => x.type === 'gas').some((g) => Math.hypot(g.x - G.player.x, g.z - G.player.z) < 10);
        if (!gas) { notify('Вы не на АЗС', 'err'); return; }
        this.fill();
      },
      repair: () => this.useItem('repair'),
      quitjob: () => this.quitJob(),
      donate: () => G.don?.open(), don: () => G.don?.open(),
      market: () => G.market.open(), rynok: () => G.market.open(), fam: (a) => { if (a) G.net?.isServer ? G.net.chat('fam', a) : G.fam.open(); else G.fam.open(); }, family: () => G.fam.open(),
      vmute: (a) => G.voice.command(a),
      biz: () => G.biz.open('biz'), ach: () => G.biz.open('ach'), top: () => G.biz.open('top'),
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
    const list = ['ahelp', 'a', 'admins', 'ans', 'goto', 'gethere', 'kick', 'mute', 'unmute', 'freeze', 'unfreeze', 'slap', 'jail', 'unjail', 'sethp', 'tpc', 'ann', 'ban', 'unban', 'setskin', 'getstats', 'givemoney', 'setlevel', 'makeleader', 'setfaction', 'givevc', 'setvip', 'promo', 'promos', 'delpromo', 'makeadmin', 'freehouse', 'invite', 'uninvite', 'giverank', 'lmembers', 'terreset', 'toroad', 'spec', 'payday'];
    for (const c of list) out[c] = (a, r) => { this.save(); G.net.cmd(c, r.filter(Boolean)); };
    out.vip = (a) => { if (a) G.net.chat('vip', a); else G.don?.open('vip'); };
    out.report = (a) => { if (!a) chat.info('Используйте: /report [вопрос администрации]'); else G.net.send({ t: 'report', text: a }); };
    return out;
  }

  passportText(p = this.p) {
    const f = p.faction ? `${FACTIONS[p.faction].name} (${G.factions.rankName(p)})` : 'нет';
    return `Имя: ${p.name.replace('_', ' ')}\nВозраст: ${p.age} лет\nПол: ${p.gender === 'f' ? 'женский' : 'мужской'}\nУровень: ${p.level}\nПрописка: ${p.house != null ? 'дом №' + p.house : 'без определённого места жительства'}\nВодительские права: ${p.licenses.car ? 'есть' : 'нет'}\nОрганизация: ${f}\nРозыск: ${G.crime?.wanted ? '★'.repeat(G.crime.wanted) : 'нет'}`;
  }

  // показать документы игроку с таким именем (ответ на просьбу полицейского)
  passportTo(name) {
    const t = [...G.remotes.values(), ...G.ai.bots].find((x) => x.name === name);
    if (!t) { notify('Игрок отошёл', 'err'); return; }
    chat.me(this.p.name, `показал документы ${t.name}`);
    if (t.kind === 'remote') G.net?.act(t.id, 'pass', 0, packDoc(docData(this.p)));
  }

  passport(arg) {
    const pl = G.player;
    if (!arg) { openDocs('pass'); return; } // документы теперь картинкой, а не текстом
    const id = Number(arg);
    const t = [...G.remotes.values(), ...G.ai.bots].find((x) => x.id === id);
    if (!t || Math.hypot(t.x - pl.x, t.z - pl.z) > 5) { notify('Игрок не рядом', 'err'); return; }
    chat.me(this.p.name, `показал паспорт ${t.name}`);
    if (t.kind === 'remote') G.net?.act(id, 'pass', 0, packDoc(docData(this.p)));
    else setTimeout(() => chat.say(t.name, t.id, pick(['Понял, спасибо', 'Всё в порядке', 'Ага, вижу']), t), 1200);
  }
}
