// Фракции: полиция, две банды (Северные / Южные), медики. Ранги, зарплата, рация, захват территорий.
import { G, rand, randi, pick, fmtMoney, clamp } from './state.js';
import { Ped, Vehicle, makeMarker } from './entities.js';
import { N, LOT, blockCenter } from './world.js';
import * as THREE from '../lib/three.module.min.js';
import { SKINS, skinBy } from './models.js';
import { randomRpName } from './ai.js';
import { dialog, msgBox, confirmBox, notify, $ } from './ui.js';
import { chat } from './chat.js';
import { sfx } from './audio.js';

const GANG_RANKS = ['Шнырь', 'Бродяга', 'Боец', 'Смотрящий', 'Правая рука', 'Лидер'];
const GANG_PAY = [150, 250, 350, 500, 700, 1000];
export const FACTIONS = {
  police: {
    name: 'Полиция', tag: 'Полиция', color: '#5c7cfa', minLevel: 2, license: true, law: true, poi: 'police',
    ranks: ['Кадет', 'Офицер', 'Сержант', 'Лейтенант', 'Капитан', 'Шериф'],
    salary: [400, 600, 800, 1100, 1500, 2000], car: ['police', '#1b1b1b'],
    mission: 'Патрулирование района',
  },
  fbi: {
    name: 'ФБР', tag: 'ФБР', color: '#1c7ed6', minLevel: 4, license: true, law: true, poi: 'fbi',
    ranks: ['Стажёр', 'Агент', 'Специальный агент', 'Старший агент', 'Зам. директора', 'Директор ФБР'],
    salary: [700, 1000, 1400, 1900, 2500, 3200], car: ['humvee', '#111111'],
    mission: 'Спецоперация: особо опасный преступник',
    desc: 'Федеральное бюро расследований.\n\n• Все полномочия полиции: /su, /cuff, /arrest, /wanted\n• Спецоперации: поимка особо опасных (★★★★)\n• Служебный FBI Humvee с синим маячком, рация /r\n• Зарплата $700–3200\n\nТребования: 4 уровень и права.',
  },
  army: {
    name: 'Армия', tag: 'Армия', color: '#82c91e', minLevel: 2, poi: 'army',
    ranks: ['Рядовой', 'Ефрейтор', 'Сержант', 'Лейтенант', 'Майор', 'Генерал'],
    salary: [450, 650, 900, 1200, 1600, 2200], car: ['van', '#4b5a32'],
    mission: 'Поставка боеприпасов в полицию и ФБР',
    desc: 'Воинская часть за городом.\n\n• Поставки боеприпасов на грузовике\n• Форма, служебный транспорт, рация /r\n• Зарплата $450–2200\n\nТребования: 2 уровень.',
  },
  gov: {
    name: 'Правительство', tag: 'Правительство', color: '#fab005', minLevel: 3, poi: 'gov',
    ranks: ['Секретарь', 'Охранник', 'Адвокат', 'Советник', 'Вице-губернатор', 'Губернатор'],
    salary: [500, 700, 1000, 1400, 2000, 3000], car: ['sedan', '#151515'],
    mission: 'Проверка городских учреждений',
    desc: 'Администрация штата.\n\n• Проверки учреждений по городу\n• /gov — государственные объявления на весь город\n• Зарплата $500–3000\n\nТребования: 3 уровень.',
  },
  news: {
    name: 'СМИ', tag: 'СМИ', color: '#cc5de8', minLevel: 1, poi: 'news',
    ranks: ['Стажёр', 'Репортёр', 'Ведущий', 'Редактор', 'Зам. главреда', 'Главный редактор'],
    salary: [300, 450, 650, 900, 1200, 1700], car: ['van', '#eeeeee'],
    mission: 'Снять репортаж',
    desc: 'Телерадиокомпания «Город FM».\n\n• /news [текст] — эфир на весь город (+$)\n• Репортажи с мест событий\n• Зарплата $300–1700',
  },
  fire: {
    name: 'Пожарные', tag: 'Пожарный', color: '#fa5252', minLevel: 1, poi: 'fire',
    ranks: ['Курсант', 'Пожарный', 'Ст. пожарный', 'Командир отделения', 'Нач. караула', 'Нач. части'],
    salary: [300, 450, 650, 900, 1200, 1600], car: ['van', '#c92a2a'],
    mission: 'Вызов: пожар',
    desc: 'Пожарная часть №1.\n\n• Выезды на пожары по городу\n• Премия за каждое тушение\n• Зарплата $300–1600',
  },
  medic: {
    name: 'Больница', tag: 'Медик', color: '#ff8787', minLevel: 1, poi: 'hospital',
    ranks: ['Интерн', 'Фельдшер', 'Врач', 'Хирург', 'Заведующий', 'Главврач'],
    salary: [300, 450, 650, 900, 1200, 1600], car: ['van', '#ffffff'],
    mission: 'Вызов скорой помощи',
  },
  gang_north: {
    name: 'Банда «Северные»', tag: 'Северные', color: '#40c057', minLevel: 1, gang: true, poi: 'gang_north',
    ranks: GANG_RANKS, salary: GANG_PAY, car: ['muscle', '#2f6b32'],
  },
  gang_south: {
    name: 'Банда «Южные»', tag: 'Южные', color: '#be4bdb', minLevel: 1, gang: true, poi: 'gang_south',
    ranks: GANG_RANKS, salary: GANG_PAY, car: ['suv', '#5a2a7a'],
  },
  gang_east: {
    name: 'Банда «Восточные»', tag: 'Восточные', color: '#339af0', minLevel: 1, gang: true, poi: 'gang_east',
    ranks: GANG_RANKS, salary: GANG_PAY, car: ['hatch', '#d9480f'],
  },
  mafia: {
    name: 'Мафия «Чёрная роза»', tag: 'Мафия', color: '#868e96', minLevel: 3, gang: true, mafia: true, poi: 'mafia',
    ranks: ['Помощник', 'Солдат', 'Капо', 'Консильери', 'Младший босс', 'Дон'],
    salary: [400, 600, 900, 1300, 1800, 2500], car: ['sedan', '#0d0d0d'],
    mission: 'Собрать дань с бизнесов',
  },
};
export const isLaw = (f) => !!FACTIONS[f]?.law;
export const isGang = (f) => !!FACTIONS[f]?.gang;
export const enemies = (a, b) => isGang(a) && isGang(b) && a !== b;
export const factionColor = (f) => FACTIONS[f]?.color || '#ffffff';
const skinOf = (f) => (skinBy?.(f) || SKINS.find((s) => s.faction === f))?.id;
const GANG_LINES = ['Слышь, это наш район', 'Чё смотришь?', 'Вали отсюда', 'Наши всё держат', 'Есть чё?', 'Спокойно, братан'];
const RADIO = ['10-4, принял', 'Экипаж 12 на патрулировании', 'Код 4, всё спокойно', 'Выезжаю на вызов', 'Нужна поддержка на перекрёстке', 'Принял, конец связи'];

export class Factions {
  constructor(gp) {
    this.gp = gp;
    this.members = [];   // NPC бандиты у штабов
    this.war = null;
    this.fcar = null;
    const p = this.p;
    p.faction = p.faction || null;
    p.frank = p.frank || 1;
    p.fexp = p.fexp || 0;
    // NPC банд у штабов
    this.mission = null;
    // NPC у штабов банд и сотрудники организаций у своих зданий
    for (const g of Object.keys(FACTIONS)) {
      if (g === 'police' || G.online || G.mp) continue;
      const hq = G.world.pois.find((x) => x.type === FACTIONS[g].poi);
      if (!hq) continue;
      const n = isGang(g) ? 4 : 2;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + (isGang(g) ? 0 : 0.8);
        this.spawnMember(g, hq.x + Math.cos(a) * 3.5, hq.z + Math.sin(a) * 3.5 + 2, true);
      }
    }
    if (p.faction && p.duty !== false) setTimeout(() => this.applyUniform(true), 0);
  }

  get p() { return G.profile; }
  get f() { return FACTIONS[this.p.faction]; }
  rankName(p = this.p) { return FACTIONS[p.faction]?.ranks[(p.frank || 1) - 1] || ''; }
  hq(g) { return G.world.pois.find((x) => x.type === g); }

  spawnMember(g, x, z, home) {
    const F = FACTIONS[g];
    const m = new Ped(skinOf(g) ?? 1, { kind: 'gang', name: randomRpName(), id: randi(300, 999), tagColor: F.color, sub: F.tag, look: { random: false } });
    m.x = x; m.z = z; m.gang = g; m.home = home ? { x, z } : null;
    m.ry = Math.random() * 6;
    m.idleAnim = home && Math.random() < 0.35 ? 'sit' : 'walk';
    m.anim = m.idleAnim;
    G.peds.push(m);
    this.members.push(m);
    m.sync(0);
    return m;
  }

  // ---------- Обновление ----------
  update(dt) {
    const pl = G.player, my = this.p.faction;
    for (const m of [...this.members]) {
      const d = Math.hypot(m.x - pl.x, m.z - pl.z);
      const near = d < Math.min(G.settings.drawDistance, 120);
      m.group.visible = near;
      if (m.tmp && !this.war && d > 60) { this.removeMember(m); continue; }
      if (G.ai.updateState(m, dt)) { if (near) m.sync(dt); continue; }
      // враждебность к игроку из чужой банды на своей территории
      if (enemies(my, m.gang) && d < 13 && !G.gp.dead && !pl.vehicle && Math.random() < dt * 1.5) {
        m.fight = 25; m.target = pl;
        if (Math.random() < 0.5) G.chat?.shout(m.name, m.id, pick(['Э, ты чё тут забыл', 'Это наш район', 'Мочи его']), m);
      }
      if (m.home) {
        const dx = m.home.x - m.x, dz = m.home.z - m.z, dh = Math.hypot(dx, dz);
        if (dh > 0.6) { m.anim = 'walk'; m.move((dx / dh) * 1.6 * dt, (dz / dh) * 1.6 * dt); m.speed = 1.6; m.ry = Math.atan2(dx, dz); }
        else { m.speed = 0; m.anim = m.idleAnim; }
        if (my === m.gang && d < 6 && Math.random() < dt * 0.03) G.chat?.say(m.name, m.id, pick(GANG_LINES), m);
      } else m.speed = 0;
      if (near) m.sync(dt);
    }
    if (this.war) this.updateWar(dt);
    if (this.mission) this.updateMission(dt);
  }

  removeMember(m) {
    m.dispose();
    const i = this.members.indexOf(m);
    if (i >= 0) this.members.splice(i, 1);
  }

  // ---------- Вступление / форма ----------
  join(f) {
    const F = FACTIONS[f], p = this.p;
    if (p.faction) { notify(`Вы уже состоите: ${FACTIONS[p.faction].name}. Сначала уйдите (/quitfaction)`, 'err'); return; }
    if (p.level < F.minLevel) { notify(`Нужен ${F.minLevel} уровень`, 'err'); return; }
    if (F.license && !p.licenses.car) { notify('Нужны водительские права (автошкола)', 'err'); return; }
    if ((isLaw(f) || f === 'army' || f === 'gov') && (G.crime?.wanted || 0) > 0) { notify('Вы в розыске! Сначала решите вопрос с законом', 'err'); return; }
    p.faction = f; p.frank = 1; p.fexp = 0; p.duty = true;
    sfx.levelup();
    chat.sys(`Вы вступили: ${F.name}. Ранг: ${F.ranks[0]}. Зарплата каждый PayDay.`);
    if (f === 'police') chat.info('Команды: /r рация, /su [id] [звёзды] розыск, /cuff [id], /uncuff [id], /arrest у участка, /m мегафон, /wanted. Телефон → Розыск');
    else if (F.gang) chat.info('Команды: /f чат банды, /capture — захват территории врага (у их штаба), /quitfaction');
    else if (f === 'fbi') chat.info('Команды: /r рация, /su, /cuff, /arrest (у участка или ФБР), /wanted, /mission — спецоперация');
    else if (f === 'medic') chat.info('Команды: /heal [id] вылечить, /revive — помочь лежащему, /r рация, /mission — вызовы');
    else if (f === 'news') chat.info('Команды: /news [текст] — эфир, /mission — репортаж, /r рация');
    else if (f === 'gov') chat.info('Команды: /gov [текст] — гос. объявление, /mission — проверки, /r рация');
    else chat.info('Команды: /r рация, /mission — задание организации, /duty — форма');
    this.applyUniform();
    G.net?.sendNow?.();
  }

  leave() {
    const p = this.p;
    if (!p.faction) { notify('Вы не состоите в организации', 'err'); return; }
    const name = FACTIONS[p.faction].name;
    if (this.fcar) { if (G.player.vehicle === this.fcar) this.gp.exitVehicle(true); this.fcar.dispose(); this.fcar = null; }
    this.applyUniform(false, true);
    if (this.mission) this.endMission(false, 'Вы покинули организацию');
    p.faction = null; p.frank = 1; p.fexp = 0;
    chat.sys(`Вы покинули организацию: ${name}`);
  }

  // надеть форму / вернуть гражданскую одежду
  applyUniform(silent = false, off = false) {
    const p = this.p, pl = G.player;
    if (!p.faction || off) {
      if (p.civSkin != null && SKINS[p.civSkin]?.faction) p.civSkin = 0;
      if (p.civSkin != null && p.skin !== p.civSkin) { p.skin = p.civSkin; pl.setSkin(p.skin); if (!silent) chat.me(p.name, 'переоделся в гражданскую одежду'); }
      p.duty = false;
      return;
    }
    const id = skinOf(p.faction);
    if (id == null || p.skin === id) { p.duty = true; return; }
    if (!SKINS[p.skin]?.faction) p.civSkin = p.skin;
    p.skin = id; p.duty = true;
    pl.setSkin(id);
    if (!silent) chat.me(p.name, 'переоделся в форму');
  }

  toggleDuty() {
    if (!this.p.faction) return;
    if (this.p.duty) this.applyUniform(false, true);
    else this.applyUniform();
  }

  addFexp(n) {
    const p = this.p;
    if (!p.faction) return;
    p.fexp += n;
    const need = p.frank * 4;
    if (p.fexp >= need && p.frank < 6) {
      p.fexp -= need; p.frank++;
      sfx.levelup();
      chat.sys(`Повышение! Ваш новый ранг: ${this.rankName()}`);
      notify('Повышение: ' + this.rankName(), 'ok', 5000);
    }
  }

  // Зарплата на PayDay
  salary() {
    const p = this.p;
    if (!p.faction) return 0;
    const s = this.f.salary[(p.frank || 1) - 1] || 0;
    this.addFexp(1);
    return s;
  }

  onPlayerCrime() {
    if (isLaw(this.p.faction) && (G.crime?.wanted || 0) >= 3) {
      chat.addLine(`[R] Руководство: вы уволены (${this.f.name}) за преступление!`, '#8da2fb');
      this.leave();
    }
  }

  // ---------- Места ----------
  policeMenu() {
    const p = this.p, member = p.faction === 'police';
    const items = [{ label: 'Сообщить о преступлении', a: 'report' }];
    if ((G.crime?.wanted || 0) > 0) items.push({ label: 'Сдаться полиции (срок меньше)', a: 'surrender', color: '#ffa94d' });
    if (member) {
      items.push({ label: p.duty ? 'Раздевалка: снять форму' : 'Раздевалка: надеть форму', a: 'duty' });
      items.push({ label: 'Взять патрульную машину', a: 'car' });
      items.push({ label: 'Склад оружия', a: 'armory', color: '#ffd43b' });
      items.push({ label: 'Сдать задержанных (/arrest)', a: 'arrest' });
      items.push({ label: 'База розыска', a: 'wanted' });
      items.push({ label: 'Уволиться', a: 'leave', color: '#ff8787' });
    } else items.push({ label: 'Устроиться в полицию', right: '2 lvl + права', a: 'join' });
    items.push({ label: 'Лицензия на оружие', right: p.licenses?.gun ? 'есть' : '$3.000', a: 'gunlic' });
    items.push({ label: 'Правила штата', a: 'rules' });
    dialog({ title: 'Полицейский участок' + (member ? ` · ${this.rankName()}` : ''), items }).then(async (r) => {
      if (!r.ok) return;
      const a = r.item.a;
      if (a === 'report') chat.info('Дежурный: «Заявление принято, экипаж выедет на место.»');
      if (a === 'surrender') G.police?.arrest({ name: 'Дежурный' }, true);
      if (a === 'join' && (await confirmBox('Полиция', 'Служить и защищать!\n\n• Форма, патрульная машина, рация /r\n• Зарплата $400–2000 каждый PayDay\n• Премия за каждого задержанного\n• Ранги: Кадет → Шериф\n\nТребования: 2 уровень и права.', 'Вступить', 'Отмена'))) this.join('police');
      if (a === 'duty') this.toggleDuty();
      if (a === 'car') this.factionCar('police');
      if (a === 'armory') G.weapons?.armory('police');
      if (a === 'gunlic') G.weapons?.licenseMenu();
      if (a === 'arrest') this.arrestBots();
      if (a === 'wanted') this.wantedList();
      if (a === 'leave' && (await confirmBox('Увольнение', 'Уволиться из полиции?'))) this.leave();
      if (a === 'rules') msgBox('Правила', '1. Отыгрывайте роль (RP).\n2. Запрещён DM (убийства без причины).\n3. Запрещён DB (наезды машиной).\n4. Не используйте ООС в IC-чат — для этого /b.\n5. Уважайте других игроков.\n\nЗа преступления вас объявят в розыск (★). Чем больше звёзд — тем больше полиции и выше срок.');
    });
  }

  gangMenu(g) {
    const F = FACTIONS[g], p = this.p, member = p.faction === g;
    const items = [];
    if (member) {
      items.push({ label: p.duty ? 'Снять цвета банды' : 'Надеть цвета банды', a: 'duty' });
      items.push({ label: 'Взять машину банды', a: 'car' });
      items.push({ label: 'Склад оружия', a: 'armory', color: '#ffd43b' });
      items.push({ label: 'Территории банды (захват, карта)', a: 'terr', color: '#ffd43b' }); // территории банд
      items.push({ label: 'Захват территории — как это работает', a: 'info' });
      items.push({ label: 'Покинуть банду', a: 'leave', color: '#ff8787' });
    } else if (enemies(p.faction, g)) {
      items.push({ label: 'Это штаб врагов! Начать захват (/capture)', a: 'capture', color: '#ff8787' });
    } else items.push({ label: 'Вступить в банду', a: 'join' });
    dialog({ title: `${F.name}${member ? ' · ' + this.rankName() : ''}`, text: member ? `Ранг: ${this.rankName()} · Очки: ${p.fexp}/${p.frank * 4}` : 'Улицы принадлежат тем, кто их держит.', items }).then(async (r) => {
      if (!r.ok) return;
      const a = r.item.a;
      if (a === 'join' && (await confirmBox(F.name, `Вступить в ${F.name}?\n\n• Цвета банды, машина, чат /f\n• Доля с общака каждый PayDay\n• Захват территорий у врагов (/capture)\n• Враги нападают на вас на своей территории!`, 'Вступить', 'Отмена'))) this.join(g);
      if (a === 'duty') this.toggleDuty();
      if (a === 'car') this.factionCar(g);
      if (a === 'armory') G.weapons?.armory(g);
      if (a === 'leave' && (await confirmBox('Банда', 'Покинуть банду?'))) this.leave();
      if (a === 'capture') this.capture();
      if (a === 'terr') G.territory?.menu();
      if (a === 'info') msgBox('Захват территории', 'Город поделён на квадраты — территории банд (карта, клавиша M).\nС 2 ранга встаньте на чужую или ничью территорию и введите /capture.\nПобеждает сторона, у которой к концу таймера больше живых бойцов на территории.\nНаграда: $1.500, повышение и доход с каждой территории.\nОсторожно: полиция может приехать на шум!');
    });
  }

  hospitalMenu(heal) {
    const p = this.p, member = p.faction === 'medic';
    const items = [{ label: 'Лечение', right: p.health >= 100 ? 'здоровы' : fmtMoney(Math.ceil((100 - p.health) * 3)), a: 'heal' }];
    if (member) {
      items.push({ label: p.duty ? 'Снять халат' : 'Надеть халат', a: 'duty' });
      items.push({ label: 'Взять карету скорой помощи', a: 'car' });
      items.push({ label: 'Уволиться', a: 'leave', color: '#ff8787' });
    } else items.push({ label: 'Устроиться медиком', a: 'join' });
    dialog({ title: 'Больница' + (member ? ' · ' + this.rankName() : ''), items }).then(async (r) => {
      if (!r.ok) return;
      const a = r.item.a;
      if (a === 'heal') heal();
      if (a === 'join' && (await confirmBox('Больница', 'Работа медиком:\n• /heal [id] — лечить людей ($)\n• /revive — помогать лежащим без сознания\n• Зарплата каждый PayDay', 'Вступить', 'Отмена'))) this.join('medic');
      if (a === 'duty') this.toggleDuty();
      if (a === 'car') this.factionCar('medic');
      if (a === 'leave' && (await confirmBox('Увольнение', 'Уволиться из больницы?'))) this.leave();
    });
  }

  factionCar(f) {
    if (this.p.faction !== f) return;
    const F = FACTIONS[f];
    const poi = G.world.pois.find((x) => x.type === F.poi) || G.player;
    if (this.fcar) { if (G.player.vehicle === this.fcar) { notify('Вы уже в служебной машине', 'err'); return; } this.fcar.dispose(); }
    const s = this.gp.roadSpotNear(poi.x, poi.z);
    const [model, color] = F.car || ['sedan', '#333333'];
    this.fcar = new Vehicle(model, color, s.x, s.z, s.ry, { kind: 'job', owner: this.p.name });
    this.fcar.faction = f;
    G.waypoint = { x: s.x, z: s.z };
    notify('Служебный транспорт ждёт на дороге (метка GPS)', 'ok');
  }

  // ---------- Полиция: работа с подозреваемыми ----------
  findTarget(arg, range = 3) {
    const pl = G.player;
    const id = Number(arg);
    const all = [...G.ai.bots, ...G.ai.peds, ...G.remotes.values()];
    if (id > 0) return all.find((b) => b.id === id && b.kind !== 'npc') || null;
    let best = null, bd = range;
    for (const b of all) {
      const d = Math.hypot(b.x - pl.x, b.z - pl.z);
      if (d < bd) { bd = d; best = b; }
    }
    return best;
  }

  needPolice() {
    if (!isLaw(this.p.faction)) { notify('Доступно только сотрудникам полиции и ФБР', 'err'); return false; }
    return true;
  }

  su(args) {
    if (!this.needPolice()) return;
    const id = Number(args[0]), stars = clamp(Number(args[1]) || 1, 1, 5);
    const reason = args.slice(2).join(' ') || 'Нарушение закона';
    if (!(id > 0)) { chat.info('Используйте: /su [id] [1-5] [причина]'); return; }
    const t = this.findTarget(id);
    if (!t) { notify('Игрок не найден', 'err'); return; }
    if (t.kind === 'remote') G.net?.act(t.id, 'su', stars, reason);
    else { t.wanted = Math.max(t.wanted || 0, stars); t.crime = reason; }
    this.radio(`Объявляю в розыск ${t.name}[${t.id}] (${'★'.repeat(stars)}). Причина: ${reason}`);
  }

  cuff(arg) {
    if (!this.needPolice()) return;
    const pl = G.player;
    const t = this.findTarget(arg, 3);
    if (!t || Math.hypot(t.x - pl.x, t.z - pl.z) > 3) { notify('Подойдите ближе к подозреваемому', 'err'); return; }
    if (t.kind === 'remote') { G.net?.act(t.id, 'cuff', 1); chat.me(this.p.name, `надел наручники на ${t.name}`); return; }
    if (t.kind === 'cop') { notify('Это ваш коллега', 'err'); return; }
    if (!t.wanted && !(t.down > 0)) { notify('Гражданин не в розыске. Сначала /su', 'err'); return; }
    if (t.flee > 0 && !(t.down > 0) && Math.random() < 0.6) { chat.tryy(this.p.name, `попытался надеть наручники на ${t.name}`, false); return; }
    t.cuffed = true; t.escort = pl; t.flee = 0; t.fight = 0; t.down = 0; t.health = 100;
    if (t.ai) t.ai.idle = 0;
    chat.me(this.p.name, `надел наручники на ${t.name || 'гражданина'}`);
    sfx.lock();
    notify('Отведите задержанного в участок и введите /arrest', 'info', 4000);
  }

  uncuff(arg) {
    if (!this.needPolice()) return;
    const t = this.findTarget(arg, 3);
    if (!t || !t.cuffed) { notify('Рядом нет задержанных', 'err'); return; }
    t.cuffed = false; t.escort = null; t.vehicle = null; t.anim = 'walk';
    chat.me(this.p.name, `снял наручники с ${t.name || 'гражданина'}`);
  }

  arrestBots() {
    if (!this.needPolice()) return;
    const pl = G.player;
    const st = G.world.pois.filter((x) => x.type === 'police' || x.type === 'jail' || x.type === 'fbi');
    if (!st.some((s) => Math.hypot(s.x - pl.x, s.z - pl.z) < 30)) { notify('Арестовать можно только у полицейского участка', 'err'); return; }
    const list = G.peds.filter((b) => b.cuffed && b.escort === pl);
    if (!list.length) { notify('Нет задержанных рядом', 'err'); return; }
    for (const b of list) {
      const pay = (150 + (b.wanted || 1) * 150) * (b.special ? 3 : 1);
      if (b.special && this.mission?.target === b) this.endMission(true);
      this.gp.addMoney(pay, 'премия за задержание');
      chat.sys(`${b.name || 'Задержанный'} помещён в КПЗ. Премия: ${fmtMoney(pay)}`);
      this.addFexp(2);
      b.cuffed = false; b.escort = null; b.wanted = 0; b.vehicle = null;
      if (b.kind === 'bot') {
        const i = G.ai.bots.indexOf(b);
        if (i >= 0) G.ai.bots.splice(i, 1);
        b.dispose();
        setTimeout(() => G.ai.spawnPed(true), 20000);
      } else { b.anim = 'walk'; G.ai.reroute?.(b); }
    }
  }

  wantedList() {
    const pl = G.player;
    const list = [...G.ai.bots.filter((b) => b.wanted > 0), ...[...G.remotes.values()].filter((r) => r.wanted > 0)];
    if (!list.length) { msgBox('База розыска', 'Сейчас никто не в розыске.'); return; }
    list.sort((a, b) => Math.hypot(a.x - pl.x, a.z - pl.z) - Math.hypot(b.x - pl.x, b.z - pl.z));
    dialog({
      title: 'База розыска',
      text: 'Выберите подозреваемого — метка GPS на его последнем местоположении.',
      items: list.slice(0, 12).map((b) => ({ label: `${b.name}[${b.id}] ${'★'.repeat(b.wanted)} ${b.crime ? '· ' + b.crime : ''}`, right: Math.round(Math.hypot(b.x - pl.x, b.z - pl.z)) + ' м', color: '#ff8787' })),
      ok: 'Метка',
    }).then((r) => {
      if (!r.ok) return;
      const b = list[r.index];
      G.waypoint = { x: b.x, z: b.z };
      notify(`Метка: ${b.name}`, 'info');
    });
  }

  dispatch() {
    const w = G.ai.bots.filter((b) => b.wanted > 0 && !b.cuffed);
    const pl = G.player;
    if (w.length && Math.random() < 0.7) {
      const b = pick(w);
      chat.addLine(`[R] Диспетчер: Всем постам! Замечен ${b.name}[${b.id}] (${'★'.repeat(b.wanted)}, ${b.crime || 'розыск'}). ~${Math.round(Math.hypot(b.x - pl.x, b.z - pl.z))} м от вас.`, '#8da2fb');
    } else if (!G.online && !G.mp) chat.addLine(`[R] ${randomRpName()}: ${pick(RADIO)}`, '#8da2fb'); // на сервере — только реальные игроки
  }

  // ---------- Рация / чат фракции ----------
  radio(text) {
    const p = this.p;
    if (!p.faction) { notify('Вы не состоите в организации', 'err'); return; }
    const F = this.f;
    const color = F.gang ? F.color : F.law ? '#8da2fb' : F.color;
    const pre = F.gang ? '[F]' : '[R]';
    chat.addLine(`${pre} ${this.rankName()} ${p.name}[${G.playerId}]: ${text}`, color);
    G.net?.chat('fac', text);
    if (!G.online && !G.mp && Math.random() < 0.4) setTimeout(() => chat.addLine(`${pre} ${pick(F.ranks.slice(0, 4))} ${randomRpName()}: ${F.gang ? pick(['Понял', 'Я на районе', 'Скоро буду', 'Держимся', '+']) : pick(RADIO)}`, color), rand(1500, 4000));
  }

  megaphone(text) {
    if (!this.needPolice()) return;
    chat.shout(`[Мегафон] ${this.p.name}`, G.playerId, text, G.player);
    G.net?.chat('shout', '[Мегафон] ' + text);
    const pl = G.player;
    for (const b of G.ai.bots) {
      if (!b.wanted || b.cuffed || Math.hypot(b.x - pl.x, b.z - pl.z) > 30) continue;
      if (Math.random() < 0.45) { b.flee = 0; b.fight = 0; b.ai.idle = 25; b.anim = 'handsup'; G.chat?.say(b.name, b.id, 'Ладно-ладно, сдаюсь', b); }
    }
  }

  // ---------- Медик ----------
  healCmd(arg) {
    if (this.p.faction !== 'medic') { notify('Доступно только медикам', 'err'); return; }
    const t = this.findTarget(arg, 4);
    if (!t || Math.hypot(t.x - G.player.x, t.z - G.player.z) > 4) { notify('Пациент далеко', 'err'); return; }
    if (t.kind === 'remote') G.net?.act(t.id, 'heal', 100);
    else if (t.health >= 100 && !(t.down > 0)) { notify('Пациент здоров', 'info'); return; }
    t.health = 100; if (t.down > 0) t.down = 0.01;
    chat.me(this.p.name, `осмотрел ${t.name || 'пациента'} и оказал медицинскую помощь`);
    this.gp.addMoney(randi(80, 200), 'за лечение');
    this.addFexp(1);
  }

  revive() {
    const pl = G.player;
    const t = G.peds.find((q) => q.down > 0 && Math.hypot(q.x - pl.x, q.z - pl.z) < 3);
    if (!t) { notify('Рядом нет пострадавших', 'err'); return; }
    chat.me(this.p.name, 'присел рядом и оказал первую помощь пострадавшему');
    t.down = 0.01;
    if (this.p.faction === 'medic') { this.gp.addMoney(randi(60, 120), 'за помощь'); this.addFexp(1); }
  }

  // ---------- Захват территорий ----------
  capture() {
    if (G.territory) { G.territory.capture(); return; } // захват по территориям (territory.js)
    const p = this.p, pl = G.player;
    const F = this.f;
    if (!F?.gang) { notify('Захватывать территории могут только банды', 'err'); return; }
    if (this.war) { notify('Захват уже идёт', 'err'); return; }
    const hqs = Object.keys(FACTIONS).filter((g) => enemies(p.faction, g)).map((g) => this.hq(g)).filter(Boolean)
      .sort((a, b) => Math.hypot(a.x - pl.x, a.z - pl.z) - Math.hypot(b.x - pl.x, b.z - pl.z));
    const enemyHq = hqs[0];
    if (!enemyHq || Math.hypot(enemyHq.x - pl.x, enemyHq.z - pl.z) > 60) { notify('Идите к штабу вражеской банды (метка GPS)', 'err'); G.waypoint = enemyHq ? { x: enemyHq.x, z: enemyHq.z } : null; return; }
    const rival = enemyHq.type;
    if (Date.now() < (p.captureCd || 0)) { notify(`Территорию можно атаковать через ${Math.ceil((p.captureCd - Date.now()) / 60000)} мин.`, 'err'); return; }
    p.captureCd = Date.now() + 6 * 60000;
    const foes = [];
    for (let i = 0; i < 4; i++) {
      const a = rand(0, Math.PI * 2);
      const m = this.spawnMember(rival, enemyHq.x + Math.cos(a) * 12, enemyHq.z + Math.sin(a) * 12, false);
      m.tmp = true; m.fight = 999; m.target = pl;
      foes.push(m);
    }
    for (const m of this.members) if (m.gang === rival && m.home && Math.hypot(m.x - pl.x, m.z - pl.z) < 40) { m.fight = 999; m.target = pl; foes.push(m); }
    const allies = [];
    for (let i = 0; i < 2; i++) {
      const m = this.spawnMember(p.faction, pl.x + rand(-3, 3), pl.z + rand(-3, 3), false);
      m.tmp = true; m.ally = true;
      allies.push(m);
    }
    this.war = { t: 90, enemies: foes, allies, hq: enemyHq };
    chat.addLine(`[Война] ${F.name} начали захват территории ${FACTIONS[rival].name}! Вырубите всех врагов за 90 секунд.`, '#ff6b6b');
    sfx.wanted?.();
    $('crime-bar').classList.remove('hidden');
    G.crime?.witnessed('Бандитские разборки', 1, 0.5);
  }

  updateWar(dt) {
    const w = this.war, pl = G.player;
    w.t -= dt;
    const left = w.enemies.filter((m) => !(m.down > 0));
    // союзники дерутся с врагами
    for (const a of w.allies) {
      if (a.down > 0 || (a.fight > 0 && a.target && !(a.target.down > 0))) continue;
      const t = left[0];
      if (t) { a.fight = 999; a.target = t; } else { a.fight = 0; }
    }
    $('crime-text').textContent = `Захват территории: врагов осталось ${left.length} · ${Math.ceil(w.t)} с`;
    $('crime-prog').style.width = clamp(1 - w.t / 90, 0, 1) * 100 + '%';
    const away = Math.hypot(w.hq.x - pl.x, w.hq.z - pl.z) > 80;
    if (!left.length) this.endWar(true);
    else if (w.t <= 0 || G.gp.dead || G.gp.arrested || away) this.endWar(false);
  }

  endWar(ok) {
    const w = this.war;
    this.war = null;
    $('crime-bar').classList.add('hidden');
    for (const m of [...w.enemies, ...w.allies]) { m.fight = 0; m.target = null; }
    if (ok) {
      const p = this.p;
      p.turfs = (p.turfs || 0) + 1;
      sfx.levelup();
      chat.addLine(`[Война] Территория захвачена! ${this.f.name} держат район. Награда: $1.500`, '#51cf66');
      this.gp.addMoney(1500, 'за захват');
      this.addFexp(3);
    } else chat.addLine('[Война] Захват провален.', '#ff6b6b');
  }

  // ---------- Универсальное меню организации ----------
  orgMenu(f) {
    const F = FACTIONS[f], p = this.p, member = p.faction === f;
    const items = [];
    if (member) {
      if (F.mission) items.push({ label: this.mission ? 'Отменить задание' : 'Задание: ' + F.mission, a: 'mission', color: '#ffd43b' });
      items.push({ label: p.duty ? 'Раздевалка: снять форму' : 'Раздевалка: надеть форму', a: 'duty' });
      items.push({ label: 'Взять служебный транспорт', a: 'car' });
      if (isLaw(f) || f === 'army' || f === 'mafia') items.push({ label: 'Склад оружия', a: 'armory', color: '#ffd43b' });
      if (isLaw(f)) items.push({ label: 'База розыска', a: 'wanted' }, { label: 'Сдать задержанных (/arrest)', a: 'arrest' });
      items.push({ label: 'Состав и ранги', a: 'ranks' });
      items.push({ label: 'Уволиться', a: 'leave', color: '#ff8787' });
    } else {
      items.push({ label: 'Вступить: ' + F.name, right: `${F.minLevel} lvl${F.license ? ' + права' : ''}`, a: 'join' });
      items.push({ label: 'Состав и ранги', a: 'ranks' });
    }
    if (f === 'gov') items.push({ label: 'Получить пособие / документы', a: 'hall' });
    dialog({ title: F.name + (member ? ' · ' + this.rankName() : ''), text: member ? `Ранг: ${this.rankName()} · Очки: ${p.fexp}/${p.frank * 4}` : (F.desc || '').split('\n')[0], items }).then(async (r) => {
      if (!r.ok) return;
      const a = r.item.a;
      if (a === 'join' && (await confirmBox(F.name, F.desc || `Вступить: ${F.name}?`, 'Вступить', 'Отмена'))) this.join(f);
      if (a === 'mission') this.mission ? this.endMission(false, 'Задание отменено') : this.startMission();
      if (a === 'duty') this.toggleDuty();
      if (a === 'car') this.factionCar(f);
      if (a === 'armory') G.weapons?.armory(f);
      if (a === 'wanted') this.wantedList();
      if (a === 'arrest') this.arrestBots();
      if (a === 'leave' && (await confirmBox('Увольнение', `Покинуть: ${F.name}?`))) this.leave();
      if (a === 'hall') this.gp.cityHall?.();
      if (a === 'ranks') msgBox(F.name, F.ranks.map((x, i) => `${i + 1}. ${x} — ${fmtMoney(F.salary[i])}/PayDay`).join('\n') + (G.online || G.mp ? '' : `\n\nЛидер: ${randomRpName()} · Онлайн: ${randi(4, 25)} чел.`));
    });
  }

  // ---------- Задания организаций ----------
  randomSpot(min = 120, max = 420) {
    const pl = G.player;
    if (G.world.gta) return G.world.randomSidewalk(min, max);
    for (let k = 0; k < 60; k++) {
      const bx = randi(0, N - 1), bz = randi(0, N - 1);
      const x = blockCenter(bx) + rand(-14, 14), z = blockCenter(bz) + LOT / 2 - 2;
      const d = Math.hypot(x - pl.x, z - pl.z);
      if (d > min && d < max) return { x, z };
    }
    return { x: pl.x + 60, z: pl.z };
  }

  startMission() {
    const f = this.p.faction, F = this.f;
    if (!F?.mission) { notify('У вашей организации нет заданий. Банды: /capture', 'err'); return; }
    if (this.mission) { notify('Задание уже идёт: ' + this.mission.title, 'err'); return; }
    if (Date.now() < (this.missionCd || 0)) { notify(`Новое задание через ${Math.ceil((this.missionCd - Date.now()) / 1000)} с`, 'err'); return; }
    const W = G.world, pl = G.player;
    // на большой карте задания ищем в своём городе
    const local = (q) => !W.gta || Math.hypot(q.x - pl.x, q.z - pl.z) < 1800;
    const near = (types) => { const l = W.pois.filter((q) => types.includes(q.type)), n = l.filter(local); return (n.length > 2 ? n : l).sort((a, b) => W.gta ? Math.hypot(a.x - pl.x, a.z - pl.z) - Math.hypot(b.x - pl.x, b.z - pl.z) : Math.random() - 0.5); };
    const closest = (t) => W.pois.filter((q) => t.includes(q.type)).sort((a, b) => Math.hypot(a.x - pl.x, a.z - pl.z) - Math.hypot(b.x - pl.x, b.z - pl.z))[0];
    const m = { f, title: F.mission, steps: [], i: 0, reward: 600, t: 0, limit: 420 };
    const sp = (label, x, z, dur, extra = {}) => ({ label, x, z, dur, ...extra });
    switch (f) {
      case 'police': for (let k = 0; k < 3; k++) { const s = this.randomSpot(80, 350); m.steps.push(sp('Осмотреть район', s.x, s.z, 3, { msg: 'Район осмотрен, нарушений нет', car: true })); } m.reward = 700; break;
      case 'gov': near(['bank', 'hospital', 'shop', 'gas', 'school', 'dealer', 'casino']).slice(0, 3).forEach((q) => m.steps.push(sp('Провести проверку', q.x, q.z, 4, { msg: `Проверка «${q.name}» завершена` }))); m.reward = 1000; break;
      case 'news': {
        const q = pick(W.pois.filter((x) => !['news', 'atm', 'rent'].includes(x.type) && local(x))) || closest(['shop']);
        const home = W.pois.find((x) => x.type === 'news');
        m.steps.push(sp('Снять репортаж', q.x, q.z, 6, { msg: `Репортаж у «${q.name}» снят. Отвезите материал в редакцию` }));
        m.steps.push(sp('Сдать материал', home.x, home.z, 1, { car: true }));
        m.reward = 800; break;
      }
      case 'fire': { const s = this.randomSpot(); m.steps.push(sp('Тушить пожар', s.x, s.z, 8, { fire: true, car: false })); m.reward = 1000; m.limit = 300; break; }
      case 'medic': {
        const s = this.randomSpot(); const h = closest(['hospital']);
        m.steps.push(sp('Оказать помощь', s.x, s.z, 5, { patient: true, msg: 'Пациент стабилен. Доставьте его в больницу' }));
        m.steps.push(sp('Сдать пациента', h.x, h.z, 1, { car: true }));
        m.reward = 900; break;
      }
      case 'army': {
        const base = W.pois.find((x) => x.type === 'army'); const dst = pick(W.pois.filter((x) => x.type === 'police' || x.type === 'fbi'));
        m.steps.push(sp('Загрузить боеприпасы', base.x, base.z, 4, { car: true, msg: `Груз на борту. Доставьте в «${dst.name}»` }));
        m.steps.push(sp('Разгрузить', dst.x, dst.z, 4, { car: true }));
        m.reward = 1400; break;
      }
      case 'mafia': near(['shop', 'gas', 'casino', 'dealer']).slice(0, 3).forEach((q) => m.steps.push(sp('Получить дань', q.x, q.z, 3, { cash: randi(250, 500), crime: true, msg: `«${q.name}» заплатил за защиту` }))); m.reward = 600; break;
      case 'fbi': {
        if (G.online) {
          const ws = [...G.remotes.values()].filter((r) => r.wanted > 0);
          if (!ws.length) { notify('Сейчас нет игроков в розыске. Следите за /wanted', 'info'); return; }
          const r = ws.sort((a, b) => b.wanted - a.wanted)[0];
          G.waypoint = { x: r.x, z: r.z };
          chat.addLine(`[R] Директор ФБР: Задержите ${r.name}[${r.id}] (${'★'.repeat(r.wanted)}). Метка на последнем местоположении.`, '#74c0fc');
          return;
        }
        const cands = G.ai.bots.filter((b) => !b.cuffed && !b.vehicle && Math.hypot(b.x - pl.x, b.z - pl.z) > 80);
        const b = pick(cands.length ? cands : G.ai.bots);
        if (!b) { notify('Нет целей', 'err'); return; }
        b.wanted = 4; b.special = true; b.crime = pick(['Терроризм', 'Торговля оружием', 'Похищение человека', 'Ограбление банка']);
        m.target = b; m.reward = 0; m.limit = 480;
        chat.addLine(`[R] Директор ФБР: Цель — ${b.name}[${b.id}] (${b.crime}). Задержать и доставить в участок или ФБР. Награда x3.`, '#74c0fc');
        break;
      }
      default: return;
    }
    this.mission = m;
    if (!m.marker) m.marker = makeMarker('#ffd43b', 1.4);
    chat.addLine(`[Задание] ${F.name}: ${m.title}`, '#ffd43b');
    this.nextStep();
  }

  nextStep() {
    const m = this.mission;
    if (this.pt) { const k = this.gp.points.indexOf(this.pt); if (k >= 0) this.gp.points.splice(k, 1); this.pt = null; }
    if (m.target) { m.marker.visible = false; return; }
    const st = m.steps[m.i];
    if (!st) { this.endMission(true); return; }
    m.marker.visible = true;
    m.marker.position.set(st.x, G.world.groundY(st.x, st.z) + 0.6, st.z);
    G.waypoint = { x: st.x, z: st.z };
    this.pt = { x: st.x, z: st.z, r: st.fire ? 7 : st.car ? 6 : 3, label: st.label, car: true, fn: () => this.doStep() };
    this.gp.points.push(this.pt);
    if (st.fire) this.spawnFire(st.x, st.z);
    if (st.patient) {
      const civ = SKINS.filter((s) => !s.hidden && !s.start);
      const v = new Ped(pick(civ).id, { kind: 'npc', name: randomRpName(), id: randi(300, 999) });
      v.x = st.x + 1.5; v.z = st.z; v.anim = 'lie'; v.down = 9999; v.mission = true;
      G.peds.push(v); v.sync(0); m.patient = v;
    }
    notify(`${st.label} — метка на карте (${m.steps.length > 1 ? m.i + 1 + '/' + m.steps.length : '1/1'})`, 'info', 3500);
  }

  doStep() {
    const m = this.mission, st = m?.steps[m.i];
    if (!st || m.busy > 0) return;
    if (st.car && st.label !== 'Осмотреть район' && !G.player.vehicle && (m.f === 'army')) { notify('Нужен служебный грузовик (меню организации)', 'err'); return; }
    m.busy = st.dur; m.busyTotal = st.dur;
    if (st.fire) chat.me(this.p.name, 'размотал пожарный рукав и начал тушить огонь');
    if (st.patient) chat.me(this.p.name, 'достал аптечку и начал оказывать первую помощь');
    $('crime-bar').classList.remove('hidden');
  }

  spawnFire(x, z) {
    const g = new THREE.Group();
    const fm = new THREE.MeshBasicMaterial({ color: '#ff7a1a', transparent: true, opacity: 0.85, depthWrite: false });
    const fm2 = new THREE.MeshBasicMaterial({ color: '#ffd43b', transparent: true, opacity: 0.9, depthWrite: false });
    for (let i = 0; i < 9; i++) {
      const c = new THREE.Mesh(new THREE.ConeGeometry(rand(0.5, 1.1), rand(1.8, 3.6), 6), i % 3 ? fm : fm2);
      c.position.set(rand(-3, 3), 1.2, rand(-2.5, 1));
      g.add(c);
    }
    const smoke = new THREE.Mesh(new THREE.SphereGeometry(3, 8, 6), new THREE.MeshBasicMaterial({ color: '#333', transparent: true, opacity: 0.35, depthWrite: false }));
    smoke.position.y = 7; smoke.scale.set(1, 1.8, 1); g.add(smoke);
    const l = new THREE.PointLight('#ff6a1a', 30, 25, 1.6); l.position.y = 2.5; g.add(l);
    g.position.set(x, G.world.groundY(x, z), z - 2);
    G.scene.add(g);
    this.fireFx = g;
  }

  clearFx() {
    const m = this.mission;
    if (this.fireFx) { G.scene.remove(this.fireFx); this.fireFx = null; }
    if (m?.patient) { m.patient.dispose(); m.patient = null; }
  }

  updateMission(dt) {
    const m = this.mission, pl = G.player;
    m.t += dt;
    if (this.fireFx) for (const c of this.fireFx.children) if (c.geometry?.type === 'ConeGeometry') c.scale.y = 0.75 + Math.random() * 0.5;
    if (m.target) {
      const b = m.target;
      m.tt = (m.tt || 0) - dt;
      if (m.tt < 0) { m.tt = 3; G.waypoint = { x: b.x, z: b.z }; }
      if (!G.ai.bots.includes(b) && !b.cuffed) { this.endMission(false, 'Цель ушла'); return; }
    }
    if (m.t > m.limit) { this.endMission(false, 'Время вышло'); return; }
    if (m.busy > 0) {
      const st = m.steps[m.i];
      if (Math.hypot(st.x - (pl.vehicle?.x ?? pl.x), st.z - (pl.vehicle?.z ?? pl.z)) > (st.fire ? 9 : 7)) { m.busy = 0; $('crime-bar').classList.add('hidden'); notify('Вы отошли слишком далеко', 'err'); return; }
      m.busy -= dt;
      $('crime-text').textContent = `${st.label}... ${Math.ceil(m.busy)} с`;
      $('crime-prog').style.width = clamp(1 - m.busy / m.busyTotal, 0, 1) * 100 + '%';
      if (this.fireFx) this.fireFx.scale.setScalar(Math.max(0.15, m.busy / m.busyTotal));
      if (m.busy <= 0) {
        $('crime-bar').classList.add('hidden');
        if (st.cash) this.gp.addMoney(st.cash, 'дань');
        if (st.crime) G.crime?.witnessed('Вымогательство', 1, 0.3);
        if (st.msg) chat.info(st.msg);
        if (st.fire) { this.clearFx(); chat.me(this.p.name, 'потушил пожар'); }
        if (st.patient && m.patient) { m.patient.dispose(); m.patient = null; }
        sfx.checkpoint?.();
        m.i++;
        this.nextStep();
      }
    }
  }

  endMission(ok, why) {
    const m = this.mission;
    if (!m) return;
    this.clearFx();
    if (this.pt) { const k = this.gp.points.indexOf(this.pt); if (k >= 0) this.gp.points.splice(k, 1); this.pt = null; }
    if (m.marker) { G.scene.remove(m.marker); }
    if (m.target && !ok) { m.target.special = false; }
    $('crime-bar').classList.add('hidden');
    this.mission = null;
    this.missionCd = Date.now() + 20000;
    G.waypoint = null;
    if (ok) {
      const bonus = Math.round(m.reward * (1 + (this.p.frank - 1) * 0.15));
      if (bonus) this.gp.addMoney(bonus, 'за задание');
      this.addFexp(2);
      chat.addLine(`[Задание] Выполнено: ${m.title}${bonus ? ' · +' + fmtMoney(bonus) : ''}`, '#51cf66');
      sfx.levelup();
    } else chat.addLine(`[Задание] ${why || 'Провалено'}: ${m.title}`, '#ff6b6b');
  }

  // эфир СМИ и гос. объявления
  broadcast(kind, text) {
    const p = this.p;
    if (kind === 'news' && p.faction !== 'news') { notify('Только для сотрудников СМИ', 'err'); return; }
    if (kind === 'gov' && p.faction !== 'gov') { notify('Только для сотрудников правительства', 'err'); return; }
    if (!text) { chat.info(`Используйте: /${kind} [текст]`); return; }
    if (Date.now() < (this.bcCd || 0)) { notify('Подождите перед следующим эфиром', 'err'); return; }
    this.bcCd = Date.now() + 20000;
    const line = kind === 'news' ? `[Эфир «Город FM»] ${this.rankName()} ${p.name}: ${text}` : `[Правительство] ${p.name}: ${text}`;
    chat.addLine(line, kind === 'news' ? '#e599f7' : '#ffd43b');
    G.net?.chat('ad', line);
    if (kind === 'news') { this.gp.addMoney(randi(60, 140), 'за эфир'); this.addFexp(1); }
  }

  commands() {
    return {
      r: (a) => { if (!a) chat.info('Используйте: /r [текст]'); else this.radio(a); },
      f: (a) => { if (!a) chat.info('Используйте: /f [текст]'); else this.radio(a); },
      su: (a, r) => this.su(r),
      cuff: (a) => this.cuff(a),
      uncuff: (a) => this.uncuff(a),
      arrest: () => this.arrestBots(),
      m: (a) => { if (!a) chat.info('Используйте: /m [текст]'); else this.megaphone(a); },
      capture: () => this.capture(),
      mission: () => (this.mission ? this.endMission(false, 'Задание отменено') : this.startMission()),
      news: (a) => this.broadcast('news', a),
      gov: (a) => this.broadcast('gov', a),
      quitfaction: () => confirmBox('Организация', 'Покинуть организацию?').then((ok) => ok && this.leave()),
      duty: () => this.toggleDuty(),
      heal: (a) => { if (this.p.faction === 'medic' && a) this.healCmd(a); else this.gp.useItem('medkit'); },
      revive: () => this.revive(),
      members: () => {
        if (!this.p.faction) { notify('Вы не состоите в организации', 'err'); return; }
        chat.sys(`${this.f.name}: ${this.rankName()} ${this.p.name} (вы). Очки ранга: ${this.p.fexp}/${this.p.frank * 4}`);
      },
    };
  }
}
