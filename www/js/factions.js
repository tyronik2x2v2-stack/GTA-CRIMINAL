// Фракции: полиция, две банды (Северные / Южные), медики. Ранги, зарплата, рация, захват территорий.
import { G, rand, randi, pick, fmtMoney, clamp } from './state.js';
import { Ped, Vehicle } from './entities.js';
import { SKINS, skinBy } from './models.js';
import { randomRpName } from './ai.js';
import { dialog, msgBox, confirmBox, notify, $ } from './ui.js';
import { chat } from './chat.js';
import { sfx } from './audio.js';

export const FACTIONS = {
  police: {
    name: 'Полиция', tag: 'Полиция', color: '#5c7cfa', minLevel: 2, license: true,
    ranks: ['Кадет', 'Офицер', 'Сержант', 'Лейтенант', 'Капитан', 'Шериф'],
    salary: [400, 600, 800, 1100, 1500, 2000],
  },
  gang_north: {
    name: 'Банда «Северные»', tag: 'Северные', color: '#40c057', minLevel: 1, gang: true, rival: 'gang_south',
    ranks: ['Шнырь', 'Бродяга', 'Боец', 'Смотрящий', 'Правая рука', 'Лидер'],
    salary: [150, 250, 350, 500, 700, 1000],
  },
  gang_south: {
    name: 'Банда «Южные»', tag: 'Южные', color: '#be4bdb', minLevel: 1, gang: true, rival: 'gang_north',
    ranks: ['Шнырь', 'Бродяга', 'Боец', 'Смотрящий', 'Правая рука', 'Лидер'],
    salary: [150, 250, 350, 500, 700, 1000],
  },
  medic: {
    name: 'Больница', tag: 'Медик', color: '#ff8787', minLevel: 1,
    ranks: ['Интерн', 'Фельдшер', 'Врач', 'Хирург', 'Заведующий', 'Главврач'],
    salary: [300, 450, 650, 900, 1200, 1600],
  },
};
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
    for (const g of ['gang_north', 'gang_south']) {
      const hq = this.hq(g);
      if (!hq) continue;
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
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
      if (FACTIONS[my]?.rival === m.gang && d < 13 && !G.gp.dead && !pl.vehicle && Math.random() < dt * 1.5) {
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
    if (f === 'police' && (G.crime?.wanted || 0) > 0) { notify('Вы в розыске! Сначала решите вопрос с законом', 'err'); return; }
    p.faction = f; p.frank = 1; p.fexp = 0; p.duty = true;
    sfx.levelup();
    chat.sys(`Вы вступили: ${F.name}. Ранг: ${F.ranks[0]}. Зарплата каждый PayDay.`);
    if (f === 'police') chat.info('Команды: /r рация, /su [id] [звёзды] розыск, /cuff [id], /uncuff [id], /arrest у участка, /m мегафон, /wanted. Телефон → Розыск');
    else if (F.gang) chat.info('Команды: /f чат банды, /capture — захват территории врага (у их штаба), /quitfaction');
    else chat.info('Команды: /heal [id] вылечить, /revive — помочь лежащему, /r рация');
    this.applyUniform();
    G.net?.sendNow?.();
  }

  leave() {
    const p = this.p;
    if (!p.faction) { notify('Вы не состоите в организации', 'err'); return; }
    const name = FACTIONS[p.faction].name;
    if (this.fcar) { if (G.player.vehicle === this.fcar) this.gp.exitVehicle(true); this.fcar.dispose(); this.fcar = null; }
    this.applyUniform(false, true);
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
    if (this.p.faction === 'police' && (G.crime?.wanted || 0) >= 3) {
      chat.addLine('[R] Шериф: вы уволены из полиции за преступление!', '#8da2fb');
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
      items.push({ label: 'Сдать задержанных (/arrest)', a: 'arrest' });
      items.push({ label: 'База розыска', a: 'wanted' });
      items.push({ label: 'Уволиться', a: 'leave', color: '#ff8787' });
    } else items.push({ label: 'Устроиться в полицию', right: '2 lvl + права', a: 'join' });
    items.push({ label: 'Правила штата', a: 'rules' });
    dialog({ title: 'Полицейский участок' + (member ? ` · ${this.rankName()}` : ''), items }).then(async (r) => {
      if (!r.ok) return;
      const a = r.item.a;
      if (a === 'report') chat.info('Дежурный: «Заявление принято, экипаж выедет на место.»');
      if (a === 'surrender') G.police?.arrest({ name: 'Дежурный' }, true);
      if (a === 'join' && (await confirmBox('Полиция', 'Служить и защищать!\n\n• Форма, патрульная машина, рация /r\n• Зарплата $400–2000 каждый PayDay\n• Премия за каждого задержанного\n• Ранги: Кадет → Шериф\n\nТребования: 2 уровень и права.', 'Вступить', 'Отмена'))) this.join('police');
      if (a === 'duty') this.toggleDuty();
      if (a === 'car') this.factionCar('police');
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
      items.push({ label: 'Захват территории — как это работает', a: 'info' });
      items.push({ label: 'Покинуть банду', a: 'leave', color: '#ff8787' });
    } else if (p.faction === F.rival) {
      items.push({ label: 'Это штаб врагов! Начать захват (/capture)', a: 'capture', color: '#ff8787' });
    } else items.push({ label: 'Вступить в банду', a: 'join' });
    dialog({ title: `${F.name}${member ? ' · ' + this.rankName() : ''}`, text: member ? `Ранг: ${this.rankName()} · Очки: ${p.fexp}/${p.frank * 4}` : 'Улицы принадлежат тем, кто их держит.', items }).then(async (r) => {
      if (!r.ok) return;
      const a = r.item.a;
      if (a === 'join' && (await confirmBox(F.name, `Вступить в ${F.name}?\n\n• Цвета банды, машина, чат /f\n• Доля с общака каждый PayDay\n• Захват территорий у врагов (/capture)\n• Враги нападают на вас на своей территории!`, 'Вступить', 'Отмена'))) this.join(g);
      if (a === 'duty') this.toggleDuty();
      if (a === 'car') this.factionCar(g);
      if (a === 'leave' && (await confirmBox('Банда', 'Покинуть банду?'))) this.leave();
      if (a === 'capture') this.capture();
      if (a === 'info') msgBox('Захват территории', 'Приходите к штабу вражеской банды и введите /capture.\nУ вас 90 секунд: вырубите всех их бойцов и останьтесь на территории.\nНаграда: $1.500 и повышение в банде.\nОсторожно: полиция может приехать на шум!');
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
    const poi = G.world.pois.find((x) => x.type === (f === 'medic' ? 'hospital' : f)) || G.player;
    if (this.fcar) { if (G.player.vehicle === this.fcar) { notify('Вы уже в служебной машине', 'err'); return; } this.fcar.dispose(); }
    const s = this.gp.roadSpotNear(poi.x, poi.z);
    const model = f === 'police' ? 'police' : f === 'medic' ? 'van' : f === 'gang_north' ? 'muscle' : 'suv';
    const color = f === 'police' ? '#1b1b1b' : f === 'medic' ? '#ffffff' : f === 'gang_north' ? '#2f6b32' : '#5a2a7a';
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
    if (this.p.faction !== 'police') { notify('Доступно только сотрудникам полиции', 'err'); return false; }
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
    const st = G.world.pois.filter((x) => x.type === 'police' || x.type === 'jail');
    if (!st.some((s) => Math.hypot(s.x - pl.x, s.z - pl.z) < 30)) { notify('Арестовать можно только у полицейского участка', 'err'); return; }
    const list = G.peds.filter((b) => b.cuffed && b.escort === pl);
    if (!list.length) { notify('Нет задержанных рядом', 'err'); return; }
    for (const b of list) {
      const pay = 150 + (b.wanted || 1) * 150;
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
    } else chat.addLine(`[R] ${randomRpName()}: ${pick(RADIO)}`, '#8da2fb');
  }

  // ---------- Рация / чат фракции ----------
  radio(text) {
    const p = this.p;
    if (!p.faction) { notify('Вы не состоите в организации', 'err'); return; }
    const F = this.f;
    const color = F.gang ? F.color : '#8da2fb';
    const pre = F.gang ? '[F]' : '[R]';
    chat.addLine(`${pre} ${this.rankName()} ${p.name}[${G.playerId}]: ${text}`, color);
    G.net?.chat('fac', text);
    if (!G.online && Math.random() < 0.4) setTimeout(() => chat.addLine(`${pre} ${pick(F.ranks.slice(0, 4))} ${randomRpName()}: ${F.gang ? pick(['Понял', 'Я на районе', 'Скоро буду', 'Держимся', '+']) : pick(RADIO)}`, color), rand(1500, 4000));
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
    const p = this.p, pl = G.player;
    const F = this.f;
    if (!F?.gang) { notify('Захватывать территории могут только банды', 'err'); return; }
    if (this.war) { notify('Захват уже идёт', 'err'); return; }
    const enemyHq = this.hq(F.rival);
    if (!enemyHq || Math.hypot(enemyHq.x - pl.x, enemyHq.z - pl.z) > 60) { notify(`Идите к штабу врагов (${FACTIONS[F.rival].name})`, 'err'); G.waypoint = enemyHq ? { x: enemyHq.x, z: enemyHq.z } : null; return; }
    if (Date.now() < (p.captureCd || 0)) { notify(`Территорию можно атаковать через ${Math.ceil((p.captureCd - Date.now()) / 60000)} мин.`, 'err'); return; }
    p.captureCd = Date.now() + 6 * 60000;
    const enemies = [];
    for (let i = 0; i < 4; i++) {
      const a = rand(0, Math.PI * 2);
      const m = this.spawnMember(F.rival, enemyHq.x + Math.cos(a) * 12, enemyHq.z + Math.sin(a) * 12, false);
      m.tmp = true; m.fight = 999; m.target = pl;
      enemies.push(m);
    }
    for (const m of this.members) if (m.gang === F.rival && m.home && Math.hypot(m.x - pl.x, m.z - pl.z) < 40) { m.fight = 999; m.target = pl; enemies.push(m); }
    const allies = [];
    for (let i = 0; i < 2; i++) {
      const m = this.spawnMember(p.faction, pl.x + rand(-3, 3), pl.z + rand(-3, 3), false);
      m.tmp = true; m.ally = true;
      allies.push(m);
    }
    this.war = { t: 90, enemies, allies, hq: enemyHq };
    chat.addLine(`[Война] ${F.name} начали захват территории ${FACTIONS[F.rival].name}! Вырубите всех врагов за 90 секунд.`, '#ff6b6b');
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
