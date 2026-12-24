// ИИ: трафик, пешеходы и «игроки»-боты, которые общаются в чате.
import { G, rand, randi, pick, angleLerp, clamp } from './state.js';
import { gtaReady } from './gtaanim.js';
import { Ped, Vehicle, nearbyVehicles } from './entities.js';
import { N, LOT, roadLine, blockCenter } from './world.js';
import { CAR_COLORS, SKINS } from './models.js';
import { isLaw } from './factions.js';
import { aiAngle } from './gtasa-world.js';
import { swing, react, reaches, locked, stopFight, hurtBy } from './fight.js';

// скины для горожан: обычная одежда (без фракционной формы и стартовых бомжей)
export const civilSkins = () => SKINS.filter((s) => !s.hidden && !s.start).map((s) => s.id);
const bumSkins = () => SKINS.filter((s) => s.start).map((s) => s.id);
const CRIMES = ['Ограбление', 'Угон транспорта', 'Нападение', 'Хулиганство', 'Кража', 'Мошенничество', 'Неуплата штрафа'];

const FIRST = ['Artem', 'Ivan', 'Dmitry', 'Alexey', 'Nikita', 'Maxim', 'Egor', 'Kirill', 'Denis', 'Roman', 'Anna', 'Maria', 'Sofia', 'Alina', 'Daria', 'Polina', 'Viktor', 'Timur', 'Ruslan', 'Oleg', 'Kristina', 'Vlad', 'Mark', 'Arseny'];
const LAST = ['Volkov', 'Petrov', 'Sokolov', 'Morozov', 'Lebedev', 'Kozlov', 'Novikov', 'Orlov', 'Belov', 'Frost', 'Miller', 'Carter', 'Romanov', 'Karpov', 'Zaitsev', 'Gromov', 'Black', 'White', 'Stone', 'Smirnov'];
export const randomRpName = () => pick(FIRST) + '_' + pick(LAST);

const LOCAL_LINES = [
  'Привет! Не подскажешь, где мэрия?', 'Здравствуйте', 'Кто на шахту, пошли вместе', 'Продам хэтчбек, недорого',
  'Как дела?', 'Отличная погода сегодня', 'Где тут банкомат?', 'Только приехал в город, с чего начать?',
  'Развози пиццу на скутере, права не нужны', 'Кто-нибудь знает, когда PayDay?', 'Спасибо!', 'Удачи тебе',
  'Ого, какая тачка', 'Подвезёшь до вокзала?', 'Я в такси работаю, садись', 'Нужно в больницу, у меня мало HP',
];
const ME_LINES = ['достал телефон и начал что-то листать', 'посмотрел на часы', 'поправил куртку', 'зевнул', 'осмотрелся по сторонам', 'достал сигарету и закурил', 'кивнул в знак приветствия', 'улыбнулся'];
const DO_LINES = ['На улице слышен шум машин.', 'В руках пакет из магазина 24/7.', 'На лице усталость после смены.'];
const OOC_LINES = ['как поставить русский язык в чате?)', 'ребят, как заработать на старте?', 'лол', 'кто в дискорд?', 'админ, тп пожалуйста', 'норм сервер'];
const ADS = [
  'Продам дом в жилом районе. Цена: $45.000. Связь: тел. ', 'Куплю спорткар «Молния». Бюджет: свободный. Тел. ',
  'Требуются таксисты! Обращаться в таксопарк. Тел. ', 'Продам внедорожник «Тайга» в отличном состоянии. Тел. ',
  'Ищу напарника для работы на шахте. Тел. ', 'Набор в семью «Volkov»! Тел. ',
];

export class AI {
  constructor(counts) {
    this.counts = counts;
    this.traffic = [];
    this.peds = [];
    this.bots = [];
    this.chatTimer = 5;
    this.adTimer = 40;
    for (let i = 0; i < counts.traffic; i++) this.spawnCar(true);
    for (let i = 0; i < counts.peds; i++) this.spawnPed(false);
    for (let i = 0; i < counts.bots; i++) this.spawnPed(true);
  }

  // ---------- Трафик ----------
  spawnCar(anywhere) {
    const models = ['hatch', 'hatch', 'sedan', 'sedan', 'suv', 'muscle', 'sport', 'taxi', 'van', 'police'];
    const model = pick(models);
    const color = model === 'taxi' ? '#f5c518' : model === 'police' ? '#1b1b1b' : model === 'van' ? '#ffffff' : pick(CAR_COLORS);
    const v = new Vehicle(model, color, 0, 0, 0, { kind: 'traffic' });
    v.engine = true;
    this.placeCar(v, anywhere);
    this.traffic.push(v);
    return v;
  }

  placeCar(v, anywhere) {
    const p = G.player;
    v.kind = 'traffic'; v.engine = true; v.locked = false; v.stolen = false; v.pursuit = null;
    if (v.hp < 1000 || v.dmg.count) v.repair();
    if (G.world.gta) { G.world.placeCar(v, anywhere ? 30 : 80, anywhere ? 200 : 220); return; }
    for (let tries = 0; tries < 30; tries++) {
      const i = randi(0, N), j = randi(0, N);
      const [x, z] = [roadLine(i), roadLine(j)];
      const d = p ? Math.hypot(x - p.x, z - p.z) : 200;
      if (!anywhere && (d < 90 || d > 230)) continue;
      if (anywhere && d < 30) continue;
      // выбрать соседний узел
      const dirs = this.dirsFrom(i, j);
      const [di, dj] = pick(dirs);
      v.ai = { fi: i, fj: j, ti: i + di, tj: j + dj, wait: 0 };
      const dx = di, dz = dj;
      v.ry = Math.atan2(dx, dz);
      v.x = x + (-dz) * 4.2 + dx * 8;
      v.z = z + dx * 4.2 + dz * 8;
      v.speed = 6;
      v.sync();
      return;
    }
  }

  dirsFrom(i, j, exclude) {
    const out = [];
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ni = i + di, nj = j + dj;
      if (ni < 0 || nj < 0 || ni > N || nj > N) continue;
      if (exclude && di === exclude[0] && dj === exclude[1]) continue;
      out.push([di, dj]);
    }
    return out;
  }

  updateCar(v, dt) {
    if (v.driver === G.player || !v.ai || v.pursuit) return;
    const a = v.ai;
    if (G.world.gta) { this.updateGtaCar(v, dt); return; }
    const di = Math.sign(a.ti - a.fi), dj = Math.sign(a.tj - a.fj);
    // полоса: правая сторона дороги
    const tx = roadLine(a.ti) + (-dj) * 4.2;
    const tz = roadLine(a.tj) + di * 4.2;
    const dx = tx - v.x, dz = tz - v.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 5.5) {
      a.fi = a.ti; a.fj = a.tj;
      const dirs = this.dirsFrom(a.fi, a.fj, [-di, -dj]);
      const [ni, nj] = pick(dirs);
      a.ti = a.fi + ni; a.tj = a.fj + nj;
    }
    const want = Math.atan2(dx, dz);
    let diff = ((want - v.ry + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    const steer = clamp(-diff * 2.2, -1, 1);
    // препятствия впереди
    const fx = Math.sin(v.ry), fz = Math.cos(v.ry);
    let blocked = false;
    const check = (ox, oz, range) => {
      const rx = ox - v.x, rz = oz - v.z;
      const fwd = rx * fx + rz * fz;
      const side = Math.abs(rx * fz - rz * fx);
      return fwd > 0 && fwd < range && side < 2.2;
    };
    const p = G.player;
    if (check(p.x, p.z, 9)) blocked = true;
    if (!blocked) for (const o of nearbyVehicles(v.x, v.z, 22)) {
      if (o !== v && check(o.x, o.z, 9 + o.spec.len / 2)) { blocked = true; break; }
    }
    if (!blocked) for (const r of G.remotes.values()) if (check(r.x, r.z, 8)) { blocked = true; break; }
    // лежащие на дороге и другие пешеходы прямо перед машиной
    if (!blocked) for (const q of G.peds) if (q.down > 0 && check(q.x, q.z, 7)) { blocked = true; break; }
    const target = Math.abs(diff) > 0.5 ? 6 : v.spec.maxSpeed * 0.42;
    let throttle = v.speed < target ? 1 : 0;
    const brake = blocked || v.speed > target + 3;
    if (blocked) {
      a.wait += dt;
      if (a.wait > 4 && a.wait < 4.6 && Math.random() < 0.02) this.honk(v);
      if (a.wait > 12) { a.wait = 0; this.placeCar(v, false); return; }
    } else a.wait = 0;
    v.drive(dt, throttle, steer, brake);
  }

  // Движение по полосам дорожного графа GTA SA
  updateGtaCar(v, dt) {
    const a = v.ai, w = G.world;
    if (v.tipped || v.dmg.state === 'wreck') { a.wait += dt; v.drive(dt, 0, 0, true); if (v.tipped && a.wait > 14 && Math.hypot(v.x - G.player.x, v.z - G.player.z) > 60) { a.wait = 0; w.placeCar(v, 80, 220); } return; } // лежит на крыше или сгорела
    const t = w.steer(v);
    if (!t) { w.placeCar(v, 80, 220); return; }
    const diff = aiAngle(v, t), fx = Math.sin(v.ry), fz = Math.cos(v.ry), sp = Math.abs(v.speed), range = 7 + sp * 0.75;
    const ahead = (o, half, extra = 0) => { const rx = o.x - v.x, rz = o.z - v.z, f = rx * fx + rz * fz; return f > 0 && f < range + extra && Math.abs(rx * fz - rz * fx) < half && Math.abs((o.y || 0) - v.y) < 3; };
    let blocked = ahead(G.player, 1.9);
    if (!blocked) for (const o of nearbyVehicles(v.x, v.z, 30)) if (o !== v && ahead(o, 1.9, o.spec.len / 2)) { blocked = true; break; }
    if (!blocked) for (const r of G.peds) if (ahead(r, 1.5) && (r.down > 0 || sp < 14)) { blocked = true; break; }
    const next = Math.abs(diff) > 0.35 || a.turn > 0.5 ? (v.spec.len > 7 ? 5 : 6.5) : v.spec.maxSpeed * 0.4, target = Math.abs(diff) > 0.9 ? 4 : next;
    if (a.turn && Math.abs(diff) < 0.15) a.turn = 0;
    a.wait = blocked || sp < 0.7 ? a.wait + dt : 0;
    if (a.wait > 4 && a.wait < 4.6 && Math.random() < 0.02) this.honk(v);
    if (a.wait > 10 || v.sunk) { const near = Math.hypot(v.x - G.player.x, v.z - G.player.z) < 45; if (!near || a.wait > 25) { a.wait = 0; w.placeCar(v, 80, 220); return; } }
    // упёрлась в стену или не вписалась в поворот — сдаёт назад и пробует снова
    if (a.back > 0) { a.back -= dt; v.drive(dt, -0.8, clamp(diff * 2.2, -1, 1), false); return; }
    a.jam = !blocked && sp < 0.7 ? (a.jam || 0) + dt : 0; if (a.jam > 1.3) { a.jam = 0; a.back = rand(1, 1.8); }
    v.drive(dt, !blocked && v.speed < target ? 1 : 0, clamp(-diff * 2.2, -1, 1), blocked || v.speed > target + 3);
  }

  honk(v) {
    if (G.player && Math.hypot(v.x - G.player.x, v.z - G.player.z) < 25) G.sfx?.horn();
  }

  // ---------- Пешеходы и боты ----------
  spawnPed(isBot) {
    const bx = randi(0, N - 1), bz = randi(0, N - 1);
    const k = randi(0, 3);
    const beggar = !isBot && Math.random() < 0.08 && bumSkins().length;
    const skin = beggar ? pick(bumSkins()) : pick(civilSkins());
    const opts = { kind: isBot ? 'bot' : 'npc' };
    if (isBot) {
      opts.name = randomRpName();
      opts.id = randi(2, 999);
      const lvl = randi(1, 25);
      opts.sub = '';
      opts.level = lvl;
    }
    const p = new Ped(skin, opts);
    const [x, z] = this.corner(bx, bz, k);
    p.x = x; p.z = z;
    p.ai = { bx, bz, k, dir: Math.random() < 0.5 ? 1 : -1, idle: 0, walkSpeed: rand(1.2, 1.7), tx: x, tz: z };
    if (G.world.gta) G.world.placePed(p, 8, isBot ? 260 : 110);
    p.level = opts.level || 1;
    if (beggar) { p.beggar = true; p.anim = 'beg'; }
    // часть «игроков» в розыске — работа для полиции
    if (isBot && Math.random() < 0.15) { p.wanted = randi(1, 3); p.crime = pick(CRIMES); }
    if (!G.world.gta) this.nextTarget(p);
    (isBot ? this.bots : this.peds).push(p);
    G.peds.push(p);
    return p;
  }

  corner(bx, bz, k) {
    const o = LOT / 2 - 2.4;
    const c = [[-o, -o], [o, -o], [o, o], [-o, o]][k];
    return [blockCenter(bx) + c[0], blockCenter(bz) + c[1]];
  }

  nextTarget(p) {
    const a = p.ai;
    if (G.world.gta) { G.world.nextPed(p); return; }
    if (Math.random() < 0.3) {
      // перейти через дорогу к соседнему кварталу
      const o = [[-1, -1], [1, -1], [1, 1], [-1, 1]][a.k];
      const horiz = Math.random() < 0.5;
      const nbx = a.bx + (horiz ? o[0] : 0), nbz = a.bz + (horiz ? 0 : o[1]);
      if (nbx >= 0 && nbz >= 0 && nbx < N && nbz < N) {
        a.bx = nbx; a.bz = nbz;
        // зеркальный угол
        const m = horiz ? [1, 0, 3, 2] : [3, 2, 1, 0];
        a.k = m[a.k];
      }
    } else {
      a.k = (a.k + a.dir + 4) % 4;
    }
    [a.tx, a.tz] = this.corner(a.bx, a.bz, a.k);
    a.tx += rand(-0.6, 0.6); a.tz += rand(-0.6, 0.6);
  }

  // Взять свободного горожанина и поставить в точку (водитель угнанной машины и т.п.)
  civilian(x, z) {
    const pl = G.player;
    let best = null, bd = -1;
    for (const p of this.peds) {
      if (p.beggar || p.cuffed || p.down > 0) continue;
      const d = Math.hypot(p.x - pl.x, p.z - pl.z);
      if (d > bd) { bd = d; best = p; }
    }
    if (!best) return null;
    best.x = x; best.z = z; best.fight = 0; best.flee = 0; best.health = 100;
    best.group.visible = true;
    return best;
  }

  // Сбить с ног (удар, наезд машиной)
  knockDown(p, time = 12) {
    p.down = time;
    p.fight = 0; p.flee = 0;
    p.anim = 'lie'; p.onceT = 0;
    p.speed = 0;
  }

  // Удар по NPC: урон, реакция (убежать / дать сдачи), паника вокруг
  // clip — отшатывание от удара (fight.js); без него — толчок
  hitPed(p, dmg, from, clip = '') {
    if (p.down > 0) return false;
    p.health -= dmg;
    const fx = from.x, fz = from.z;
    const dx = p.x - fx, dz = p.z - fz, d = Math.hypot(dx, dz) || 1;
    if (!clip) p.move((dx / d) * 0.5, (dz / d) * 0.5);
    G.sfx?.punch?.();
    if (p.health <= 0) {
      p.health = 0;
      this.knockDown(p, rand(12, 20));
    } else if (p.kind === 'cop' || p.kind === 'gang' || p.angry || Math.random() < (p.kind === 'bot' ? 0.5 : 0.3)) {
      p.fight = 20; p.flee = 0; p.target = from;
    } else {
      p.flee = rand(8, 14); p.fleeFrom = from;
    }
    if (clip && p.down <= 0) react(p, clip, from);
    if (p.kind === 'bot' && Math.random() < 0.7) G.chat?.shout(p.name, p.id, pick(['Ты чё творишь', 'Помогите', 'Ай! Полиция', 'Сейчас получишь']), p);
    // окружающие разбегаются
    for (const q of G.peds) {
      if (q === p || q.kind === 'cop' || q.kind === 'gang' || q.down > 0 || q.cuffed) continue;
      if (Math.hypot(q.x - p.x, q.z - p.z) < 16 && !(q.fight > 0)) { q.flee = rand(6, 10); q.fleeFrom = from; if (q.beggar) q.anim = 'walk'; }
    }
    return true;
  }

  // Общие состояния персонажа: без сознания, в наручниках, бегство, драка.
  // Возвращает true, если состояние обработано (обычная ходьба не нужна).
  updateState(p, dt) {
    if (p.down > 0) {
      p.down -= dt;
      p.speed = 0;
      p.anim = 'lie';
      // последние полторы секунды персонаж поднимается с земли
      if (p.down < 1.4 && !p.act && gtaReady()) { p.anim = 'getup'; p.h.upP = 1 - p.down / 1.4; }
      if (p.down <= 0) {
        p.down = 0; p.health = 100; p.anim = 'walk';
        if (!p.cuffed && p.kind !== 'cop' && p.kind !== 'gang') { p.flee = rand(8, 12); p.fleeFrom = G.player; }
      }
      return true;
    }
    if (p.sw?.react) { p.speed = 0; return true; } // отшатнулся от удара
    if (p.cuffed) {
      const e = p.escort;
      p.anim = 'cuffed';
      if (e && !e.vehicle) {
        const dx = e.x - p.x, dz = e.z - p.z, d = Math.hypot(dx, dz);
        if (d > 1.6) {
          const sp = Math.min(d > 4 ? 6 : 2.6, (d - 1.4) * 4);
          p.move((dx / d) * sp * dt, (dz / d) * sp * dt);
          p.ry = angleLerp(p.ry, Math.atan2(dx, dz), Math.min(1, dt * 8));
          p.speed = sp;
          if (d > 25) { p.x = e.x - Math.sin(e.ry) * 1.5; p.z = e.z - Math.cos(e.ry) * 1.5; }
        } else p.speed = 0;
      } else if (e && e.vehicle) {
        p.vehicle = e.vehicle; p.x = e.x; p.z = e.z;
      } else p.speed = 0;
      if (e && !e.vehicle && p.vehicle) p.vehicle = null;
      return true;
    }
    if (p.fight > 0) {
      const t = p.target || G.player;
      p.fight -= dt;
      const dx = t.x - p.x, dz = t.z - p.z, d = Math.hypot(dx, dz);
      const tDown = t === G.player ? G.gp?.dead || G.gp?.arrested : t.down > 0;
      if (d > 30 || tDown || t.vehicle) { p.fight = 0; p.anim = 'walk'; return false; }
      p.ry = angleLerp(p.ry, Math.atan2(dx, dz), Math.min(1, dt * 10));
      p.hitCd = (p.hitCd || 0) - dt;
      if (locked(p)) { p.speed = 0; return true; }
      if (d > 1.25) {
        if (p.sw) stopFight(p);
        const sp = d > 4 ? 5.2 : 2.5;
        p.move((dx / d) * sp * dt, (dz / d) * sp * dt);
        p.speed = sp;
      } else {
        p.speed = 0;
        if (p.hitCd <= 0) {
          p.hitCd = rand(0.9, 1.4);
          p.hitN = d < 1 && Math.random() < 0.3 ? 2 : (p.hitN ? 0 : 1);
          swing(p, { step: p.hitN, target: t, onHit: (hit) => {
            if (p.down > 0 || !reaches(p, t, 1.6)) return;
            const dmg = p.kind === 'gang' ? randi(5, 10) : randi(3, 8);
            if (t === G.player) { G.player.hurt(dmg, 'Вас ударили'); G.sfx?.punch?.(); hurtBy(t, p); }
            else this.hitPed(t, dmg * 3, p, hit.react);
          } });
        }
      }
      return true;
    }
    if (p.flee > 0) {
      p.flee -= dt;
      const f = p.fleeFrom || G.player;
      let dx = p.x - f.x, dz = p.z - f.z;
      const d = Math.hypot(dx, dz) || 1;
      const sp = 4.8;
      const hit = p.move((dx / d) * sp * dt, (dz / d) * sp * dt);
      if (hit) { p.move((-dz / d) * sp * dt, (dx / d) * sp * dt); }
      p.ry = angleLerp(p.ry, Math.atan2(dx, dz), Math.min(1, dt * 8));
      p.speed = sp;
      p.anim = 'walk';
      if (p.flee <= 0 && p.ai) { p.flee = 0; this.reroute(p); }
      return true;
    }
    return false;
  }

  // Найти ближайший угол квартала и продолжить прогулку
  reroute(p) {
    const C = LOT + 14;
    const a = p.ai;
    if (G.world.gta) { a.node = -1; G.world.nextPed(p); return; }
    a.bx = clamp(Math.floor((p.x + (N * C) / 2) / C), 0, N - 1);
    a.bz = clamp(Math.floor((p.z + (N * C) / 2) / C), 0, N - 1);
    let best = 0, bd = 1e9;
    for (let k = 0; k < 4; k++) { const [x, z] = this.corner(a.bx, a.bz, k); const d = Math.hypot(x - p.x, z - p.z); if (d < bd) { bd = d; best = k; } }
    a.k = best;
    [a.tx, a.tz] = this.corner(a.bx, a.bz, a.k);
  }

  updatePed(p, dt, near) {
    const a = p.ai;
    if (this.updateState(p, dt)) {
      this.carHit(p);
      if (near) p.sync(dt);
      return;
    }
    if (p.beggar) {
      p.speed = 0; p.anim = 'beg';
      if (near) p.sync(dt);
      return;
    }
    if (a.idle > 0) {
      a.idle -= dt;
      p.speed = 0;
      if (a.idle <= 0) p.anim = 'walk';
    } else {
      const dx = a.tx - p.x, dz = a.tz - p.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.6) {
        this.nextTarget(p);
        if (Math.random() < 0.15) { a.idle = rand(2, 8); if (p.kind === 'bot' && Math.random() < 0.3) p.anim = 'wave'; }
      } else {
        const sp = a.walkSpeed;
        if (G.world.gta) {
          const st = Math.min(d, sp * dt), ox = p.x, oz = p.z; p.move((dx / d) * st, (dz / d) * st);
          a.stuck = Math.hypot(p.x - ox, p.z - oz) < st * 0.3 ? (a.stuck || 0) + dt : 0;
          if (a.stuck > 1.5) { a.stuck = 0; const n = a.node; a.node = a.prev >= 0 ? a.prev : n; a.prev = n; a.tx = G.world.paths.x(a.node); a.tz = G.world.paths.z(a.node); }
        } else {
          p.x += (dx / d) * sp * dt;
          p.z += (dz / d) * sp * dt;
        }
        p.ry = angleLerp(p.ry, Math.atan2(dx, dz), Math.min(1, dt * 8));
        p.speed = sp;
      }
    }
    // уклонение от игрока
    const pl = G.player;
    const ddx = p.x - pl.x, ddz = p.z - pl.z, dd = Math.hypot(ddx, ddz);
    if (dd < 0.9 && dd > 0.01) { p.x += (ddx / dd) * (0.9 - dd); p.z += (ddz / dd) * (0.9 - dd); }
    // полицейский-игрок рядом — разыскиваемые убегают
    if (p.wanted && isLaw(G.profile?.faction) && !p.fight && dd < 14 && Math.random() < dt * 0.5) {
      p.flee = rand(10, 16); p.fleeFrom = pl;
      G.chat?.shout(p.name, p.id, pick(['Атас, мусора', 'Валим', 'Я ничего не делал']), p);
    }
    this.carHit(p);
    if (near) p.sync(dt);
  }

  // сбивание машиной: отталкивание, на скорости — падение (и преступление, если за рулём игрок)
  carHit(p) {
    if (p.vehicle) return;
    for (const v of nearbyVehicles(p.x, p.z, 12)) {
      if (Math.abs(v.speed) < 2 || Math.abs(v.y - p.y) > 2.5) continue;
      const vx = p.x - v.x, vz = p.z - v.z, vd = Math.hypot(vx, vz);
      if (vd < v.spec.len / 2 && vd > 0.01) {
        p.x += (vx / vd) * 2; p.z += (vz / vd) * 2; p.speed = 0;
        if (p.ai) p.ai.idle = 2;
        if (Math.abs(v.speed) > 6 && !(p.down > 0)) {
          this.knockDown(p, rand(10, 18));
          G.sfx?.hit?.();
          if (v.driver === G.player) G.crime?.onCarHit(p, v);
        }
      }
    }
  }

  update(dt) {
    const pl = G.player;
    const far = G.settings.drawDistance;
    for (const v of this.traffic) {
      const d = Math.hypot(v.x - pl.x, v.z - pl.z);
      if (d > 260 && v.driver !== pl && !v.pursuit) { if (G.world.gta) { if (G.interior || (v.moveT || 0) > performance.now()) { v.group.visible = false; continue; } v.moveT = performance.now() + 1200; } this.placeCar(v, false); continue; }
      this.updateCar(v, dt);
      v.group.visible = d < far;
    }
    const updatePedList = (list) => {
      for (const p of list) {
        const dx = p.x - pl.x, dz = p.z - pl.z, d2 = dx * dx + dz * dz;
        if (d2 > 170 * 170 && (p.kind === 'npc' || (G.world.gta && p.kind === 'bot' && !p.special && d2 > 330 * 330)) && !p.cuffed) {
          p.down = 0; p.flee = 0; p.fight = 0; p.health = 100; if (!p.beggar) p.anim = 'walk';
          // перенести ближе к игроку
          if (G.world.gta) { if (G.interior || (p.moveT || 0) > performance.now()) continue; p.moveT = performance.now() + 1500; G.world.placePed(p, 35, 120); continue; }
          const bx = clamp(Math.floor((pl.x + (N * (LOT + 14)) / 2) / (LOT + 14)) + randi(-2, 2), 0, N - 1);
          const bz = clamp(Math.floor((pl.z + (N * (LOT + 14)) / 2) / (LOT + 14)) + randi(-2, 2), 0, N - 1);
          p.ai.bx = bx; p.ai.bz = bz; p.ai.k = randi(0, 3);
          [p.x, p.z] = this.corner(bx, bz, p.ai.k);
          this.nextTarget(p);
          continue;
        }
        const limit = Math.min(far, 120);
        const near = d2 < limit * limit;
        p.group.visible = near;
        // Дальние NPC не требуют полной логики каждый кадр.
        // Накапливаем dt, чтобы скорость перемещения оставалась корректной.
        const interval = d2 > 100 * 100 ? 0.2 : d2 > 45 * 45 ? 0.08 : 0;
        let stepDt = dt;
        if (interval > 0) {
          p.aiUpdateAcc = (p.aiUpdateAcc || 0) + dt;
          if (p.aiUpdateAcc < interval) continue;
          stepDt = p.aiUpdateAcc;
          p.aiUpdateAcc = 0;
        }
        this.updatePed(p, stepDt, near);
      }
    };
    updatePedList(this.peds);
    updatePedList(this.bots);
    this.updateChat(dt);
  }

  updateChat(dt) {
    if (!G.chat || !this.bots.length) return;
    this.chatTimer -= dt;
    this.adTimer -= dt;
    const pl = G.player;
    if (this.chatTimer <= 0) {
      this.chatTimer = rand(6, 16);
      const nearBots = this.bots.filter((b) => Math.hypot(b.x - pl.x, b.z - pl.z) < 30);
      const r = Math.random();
      if (nearBots.length && r < 0.6) {
        const b = pick(nearBots);
        const t = Math.random();
        if (t < 0.55) G.chat.say(b.name, b.id, pick(LOCAL_LINES), b);
        else if (t < 0.8) G.chat.me(b.name, pick(ME_LINES));
        else G.chat.doo(b.name, pick(DO_LINES));
      } else if (r < 0.75 && !G.online && !G.mp) {
        const b = pick(this.bots);
        G.chat.ooc(b.name, b.id, pick(OOC_LINES));
      }
    }
    if (this.adTimer <= 0) {
      this.adTimer = rand(50, 110);
      const b = pick(this.bots);
      if (b && !G.online && !G.mp) G.chat.ad(b.name, b.id, pick(ADS) + randi(100000, 999999));
    }
  }

  // Ответ ботов на сообщения игрока поблизости
  reactTo(text) {
    const pl = G.player;
    const near = this.bots.filter((b) => Math.hypot(b.x - pl.x, b.z - pl.z) < 15);
    if (!near.length) return;
    const b = pick(near);
    const low = text.toLowerCase();
    let reply = null;
    if (/привет|здравств|хай|ку\b|салам/.test(low)) reply = pick(['Привет!', 'Здарова', 'Хай)', 'Здравствуйте']);
    else if (/работ|заработ|деньг/.test(low)) reply = pick(['Носильщиком на вокзале или пиццу развози — права не нужны', 'Шахта неплохо платит', 'Получи права и иди в такси']);
    else if (/где|как пройти|как дойти/.test(low)) reply = 'Открой телефон → GPS, там все места отмечены';
    else if (/пока|бывай/.test(low)) reply = 'Пока!';
    else if (/как дела|как ты/.test(low)) reply = pick(['Нормально, работаю', 'Отлично!', 'Да потихоньку']);
    else if (Math.random() < 0.3) reply = pick(['Ага', 'Понял', 'Ну да', 'Хм']);
    if (reply) setTimeout(() => { b.ry = Math.atan2(pl.x - b.x, pl.z - b.z); G.chat.say(b.name, b.id, reply, b); }, rand(900, 2200));
  }
}
