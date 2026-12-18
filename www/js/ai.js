// ИИ: трафик, пешеходы и «игроки»-боты, которые общаются в чате.
import { G, rand, randi, pick, angleLerp, clamp } from './state.js';
import { Ped, Vehicle } from './entities.js';
import { N, LOT, roadLine, blockCenter } from './world.js';
import { CAR_COLORS, SKINS } from './models.js';

const FIRST = ['Artem', 'Ivan', 'Dmitry', 'Alexey', 'Nikita', 'Maxim', 'Egor', 'Kirill', 'Denis', 'Roman', 'Anna', 'Maria', 'Sofia', 'Alina', 'Daria', 'Polina', 'Viktor', 'Timur', 'Ruslan', 'Oleg', 'Kristina', 'Vlad', 'Mark', 'Arseny'];
const LAST = ['Volkov', 'Petrov', 'Sokolov', 'Morozov', 'Lebedev', 'Kozlov', 'Novikov', 'Orlov', 'Belov', 'Frost', 'Miller', 'Carter', 'Romanov', 'Karpov', 'Zaitsev', 'Gromov', 'Black', 'White', 'Stone', 'Smirnov'];
export const randomRpName = () => pick(FIRST) + '_' + pick(LAST);

const LOCAL_LINES = [
  'Привет! Не подскажешь, где мэрия?', 'Здравствуйте', 'Кто на шахту, пошли вместе', 'Продам хэтчбек, недорого',
  'Как дела?', 'Отличная погода сегодня', 'Где тут банкомат?', 'Только приехал в город, с чего начать?',
  'Иди на склад грузчиком, там нормально платят', 'Кто-нибудь знает, когда PayDay?', 'Спасибо!', 'Удачи тебе',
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
      v.x = x + (-dz) * 3.4 + dx * 8;
      v.z = z + dx * 3.4 + dz * 8;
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
    if (v.driver === G.player || !v.ai) return;
    const a = v.ai;
    const di = Math.sign(a.ti - a.fi), dj = Math.sign(a.tj - a.fj);
    // полоса: правая сторона дороги
    const tx = roadLine(a.ti) + (-dj) * 3.4;
    const tz = roadLine(a.tj) + di * 3.4;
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
    if (!blocked) for (const o of G.vehicles) {
      if (o !== v && check(o.x, o.z, 9 + o.spec.len / 2)) { blocked = true; break; }
    }
    if (!blocked) for (const r of G.remotes.values()) if (check(r.x, r.z, 8)) { blocked = true; break; }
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

  honk(v) {
    if (G.player && Math.hypot(v.x - G.player.x, v.z - G.player.z) < 25) G.sfx?.horn();
  }

  // ---------- Пешеходы и боты ----------
  spawnPed(isBot) {
    const bx = randi(0, N - 1), bz = randi(0, N - 1);
    const k = randi(0, 3);
    const skin = randi(0, SKINS.length - 1);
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
    p.level = opts.level || 1;
    this.nextTarget(p);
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

  updatePed(p, dt, near) {
    const a = p.ai;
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
        p.x += (dx / d) * sp * dt;
        p.z += (dz / d) * sp * dt;
        p.ry = angleLerp(p.ry, Math.atan2(dx, dz), Math.min(1, dt * 8));
        p.speed = sp;
      }
    }
    // уклонение от игрока
    const pl = G.player;
    const ddx = p.x - pl.x, ddz = p.z - pl.z, dd = Math.hypot(ddx, ddz);
    if (dd < 0.9 && dd > 0.01) { p.x += (ddx / dd) * (0.9 - dd); p.z += (ddz / dd) * (0.9 - dd); }
    // сбивание машиной: отталкивание
    for (const v of G.vehicles) {
      if (Math.abs(v.speed) < 2) continue;
      const vx = p.x - v.x, vz = p.z - v.z, vd = Math.hypot(vx, vz);
      if (vd < v.spec.len / 2) { p.x += (vx / vd) * 2; p.z += (vz / vd) * 2; a.idle = 2; p.speed = 0; }
    }
    if (near) p.sync(dt);
  }

  update(dt) {
    const pl = G.player;
    const far = G.settings.drawDistance;
    for (const v of this.traffic) {
      const d = Math.hypot(v.x - pl.x, v.z - pl.z);
      if (d > 260 && v.driver !== pl) { this.placeCar(v, false); continue; }
      this.updateCar(v, dt);
      v.group.visible = d < far;
    }
    for (const p of [...this.peds, ...this.bots]) {
      const d = Math.hypot(p.x - pl.x, p.z - pl.z);
      if (d > 170 && p.kind === 'npc') {
        // перенести ближе к игроку
        const bx = clamp(Math.floor((pl.x + (N * (LOT + 14)) / 2) / (LOT + 14)) + randi(-2, 2), 0, N - 1);
        const bz = clamp(Math.floor((pl.z + (N * (LOT + 14)) / 2) / (LOT + 14)) + randi(-2, 2), 0, N - 1);
        p.ai.bx = bx; p.ai.bz = bz; p.ai.k = randi(0, 3);
        [p.x, p.z] = this.corner(bx, bz, p.ai.k);
        this.nextTarget(p);
        continue;
      }
      const near = d < Math.min(far, 120);
      p.group.visible = near;
      this.updatePed(p, dt, near);
    }
    this.updateChat(dt);
  }

  updateChat(dt) {
    if (!G.chat) return;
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
      } else if (r < 0.75 && !G.online) {
        const b = pick(this.bots);
        G.chat.ooc(b.name, b.id, pick(OOC_LINES));
      }
    }
    if (this.adTimer <= 0) {
      this.adTimer = rand(50, 110);
      const b = pick(this.bots);
      if (b && !G.online) G.chat.ad(b.name, b.id, pick(ADS) + randi(100000, 999999));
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
    else if (/работ|заработ|деньг/.test(low)) reply = pick(['Иди на склад грузчиком — там проще всего на старте', 'Шахта неплохо платит', 'Получи права и иди в такси']);
    else if (/где|как пройти|как дойти/.test(low)) reply = 'Открой телефон → GPS, там все места отмечены';
    else if (/пока|бывай/.test(low)) reply = 'Пока!';
    else if (/как дела|как ты/.test(low)) reply = pick(['Нормально, работаю', 'Отлично!', 'Да потихоньку']);
    else if (Math.random() < 0.3) reply = pick(['Ага', 'Понял', 'Ну да', 'Хм']);
    if (reply) setTimeout(() => { b.ry = Math.atan2(pl.x - b.x, pl.z - b.z); G.chat.say(b.name, b.id, reply, b); }, rand(900, 2200));
  }
}
