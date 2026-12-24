// Полиция: пешие патрули, охрана участка, погоня на машинах с сиренами, арест и КПЗ.
import { G, rand, randi, pick, clamp, angleLerp, fmtMoney } from './state.js';
import { Ped, Vehicle } from './entities.js';
import { SKINS, skinBy } from './models.js';
import { N, LOT, roadLine, blockCenter } from './world.js';
import { randomRpName } from './ai.js';
import { $, notify, confirmBox } from './ui.js';
import { addFine, treasury } from './fines.js';
import { chat } from './chat.js';
import { sfx } from './audio.js';
import { isLaw } from './factions.js';
import { swing, reaches, locked, stopFight, hurtBy } from './fight.js';

const MAX_UNITS = 6;          // одновременно преследующих (пешие + машины)
const COP_COLOR = '#5c7cfa';
const skinId = (f) => (skinBy?.(f) || SKINS.find((s) => s.faction === f) || SKINS[0]).id;
const RANKS = ['Офицер', 'Сержант', 'Лейтенант', 'Капрал'];

export class Police {
  constructor() {
    this.cops = [];
    this.cars = [];
    this.sirenT = 0;
    this.spawnT = 0;
    this.backupT = 0;
    this.bustT = 0;
    this.stun = 0;
    this.jailT = 0;
    this.radioT = rand(20, 40);
    this.station = G.world.pois.find((p) => p.type === 'police');
    const st = this.station;
    // на сервере NPC-полиции нет: ловят только игроки-полицейские
    if (st && !G.mp) {
      this.spawnCop(st.x - 3.5, st.z + 2, 'guard');
      this.spawnCop(st.x + 3.5, st.z + 2, 'guard');
    }
    for (let i = 0; i < (G.mp ? 0 : 3); i++) {
      const s = G.gp.randomSidewalk(40, 160);
      this.spawnCop(s.x, s.z, 'patrol');
    }
    if (G.profile.jailT > 0) setTimeout(() => this.toJail(G.profile.jailT, true), 500);
  }

  spawnCop(x, z, role, swat = false) {
    const c = new Ped(skinId(swat ? 'swat' : 'police'), { kind: 'cop', name: randomRpName(), id: randi(300, 999), tagColor: COP_COLOR, sub: swat ? 'SWAT' : 'Полиция' });
    c.x = x; c.z = z;
    c.role = role;
    c.swat = swat;
    c.home = { x, z };
    c.ry = Math.PI;
    c.life = 0;
    c.hitCd = 0;
    if (role === 'patrol' && G.ai) {
      c.ai = { bx: 0, bz: 0, k: 0, dir: Math.random() < 0.5 ? 1 : -1, idle: 0, walkSpeed: rand(1.2, 1.5), tx: x, tz: z };
      G.ai.reroute(c);
    }
    G.peds.push(c);
    this.cops.push(c);
    c.sync(0);
    return c;
  }

  removeCop(c) {
    c.dispose();
    const i = this.cops.indexOf(c);
    if (i >= 0) this.cops.splice(i, 1);
  }

  // Видит ли полиция игрока (для розыска)
  copNear(r) {
    const pl = G.player;
    for (const c of this.cops) if (!(c.down > 0) && Math.hypot(c.x - pl.x, c.z - pl.z) < r) return c;
    for (const v of this.cars) if (Math.hypot(v.x - pl.x, v.z - pl.z) < r * 1.3) return v;
    return null;
  }

  get chasing() { return this.cops.filter((c) => c.role === 'chase').length + this.cars.length; }

  update(dt) {
    const pl = G.player;
    // онлайн: ловят живые игроки-полицейские, NPC-полиция не выезжает
    const W = G.online || G.mp || G.gp.arrested || G.gp.dead || this.jailT > 0 ? 0 : (G.crime?.wanted || 0);
    this.updateJail(dt);
    // пешие
    for (const c of [...this.cops]) this.updateCop(c, dt, W);
    // машины
    const wantCars = W === 0 ? 0 : W === 1 ? 1 : W <= 3 ? 2 : 3;
    if (this.cars.filter((v) => !v.pursuit.leaving).length < wantCars && this.chasing < MAX_UNITS) {
      this.spawnT -= dt;
      if (this.spawnT <= 0) { this.spawnT = W >= 3 ? 3 : 6; this.acquireCar(W); }
    }
    for (const v of [...this.cars]) this.updateCar(v, dt, W);
    // подкрепление пешком при 3+ звёздах
    if (W >= 3 && this.cops.filter((c) => c.role === 'chase').length < Math.min(4, W) && this.chasing < MAX_UNITS) {
      this.backupT = (this.backupT || 0) - dt;
      if (this.backupT <= 0) {
        this.backupT = 8;
        const s = G.gp.randomSidewalk(35, 60);
        const c = this.spawnCop(s.x, s.z, 'chase', W >= 4);
        c.backup = true;
      }
    }
    // задержание в машине: остановился рядом с полицией
    if (W > 0 && pl.vehicle) {
      const v = pl.vehicle;
      const near = this.cops.some((c) => c.role === 'chase' && Math.hypot(c.x - pl.x, c.z - pl.z) < 4) || this.cars.some((q) => Math.hypot(q.x - pl.x, q.z - pl.z) < 8);
      if (near && Math.abs(v.speed) < 1.5) {
        this.bustT += dt;
        if (this.bustT > 0.6 && this.bustT - dt <= 0.6) chat.shout('Офицер', '-', 'Полиция! Заглушите двигатель и выйдите из машины', G.player);
        if (this.bustT > 3) { this.bustT = 0; this.arrest(this.copNear(15) || { name: 'Офицер' }); }
      } else this.bustT = Math.max(0, this.bustT - dt);
    }
    // сирена
    this.sirenT -= dt;
    if (this.sirenT <= 0 && this.cars.length) {
      this.sirenT = 0.5;
      let md = 1e9, mv = null;
      for (const v of this.cars) if (!v.pursuit.leaving) { const d = Math.hypot(v.x - pl.x, v.z - pl.z); if (d < md) { md = d; mv = v; } }
      if (md < 120) { this.sirenAlt = !this.sirenAlt; sfx.siren?.(this.sirenAlt, clamp(1 - md / 120, 0.1, 1), mv); }
    }
    // рация для полицейских-игроков
    if (isLaw(G.profile.faction)) {
      this.radioT -= dt;
      if (this.radioT <= 0) { this.radioT = rand(45, 90); G.factions?.dispatch(); }
    }
  }

  updateCop(c, dt, W) {
    const pl = G.player;
    const d = Math.hypot(c.x - pl.x, c.z - pl.z);
    const near = d < Math.min(G.settings.drawDistance, 120);
    c.group.visible = near;
    c.fight = 0; c.flee = 0;
    if (c.down > 0) { G.ai.updateState(c, dt); if (near) c.sync(dt); return; }
    if (c.role !== 'patrol') G.ai.carHit(c);
    // начать погоню
    const chaseRange = c.role === 'guard' ? 35 : 60;
    if (W > 0 && c.role !== 'chase' && d < chaseRange) {
      c.prevRole = c.role; c.role = 'chase';
      if (Math.random() < 0.5) chat.shout(c.name, c.id, pick(['Стоять! Полиция', 'Руки вверх', 'Ни с места']), c);
    }
    if (c.role === 'chase') {
      if (W === 0) {
        c.role = c.prevRole || 'leave';
        if (c.backup) c.role = 'leave';
        c.anim = 'walk';
        if (c.role === 'patrol') G.ai.reroute(c);
      } else {
        this.chase(c, dt, d, W);
        if (near) c.sync(dt);
        return;
      }
    }
    c.life += dt;
    if (c.role === 'leave') {
      // уходит и исчезает вдали
      const dx = c.x - pl.x, dz = c.z - pl.z, dd = d || 1;
      c.move((dx / dd) * 1.5 * dt, (dz / dd) * 1.5 * dt);
      c.speed = 1.5; c.ry = Math.atan2(dx, dz);
      if (d > 45 || c.life > 60) { this.removeCop(c); return; }
    } else if (c.role === 'guard') {
      const dx = c.home.x - c.x, dz = c.home.z - c.z, dh = Math.hypot(dx, dz);
      if (dh > 0.5) { c.move((dx / dh) * 1.5 * dt, (dz / dh) * 1.5 * dt); c.speed = 1.5; c.ry = Math.atan2(dx, dz); }
      else { c.speed = 0; c.ry = angleLerp(c.ry, 0, dt * 2); }
    } else if (c.role === 'patrol') {
      if (d > 170) {
        const s = G.gp.randomSidewalk(60, 140);
        c.x = s.x; c.z = s.z; G.ai.reroute(c);
      }
      G.ai.updatePed(c, dt, false);
    }
    if (near) c.sync(dt);
  }

  chase(c, dt, d, W) {
    const pl = G.player;
    const tx = pl.x, tz = pl.z;
    const dx = tx - c.x, dz = tz - c.z;
    c.ry = angleLerp(c.ry, Math.atan2(dx, dz), Math.min(1, dt * 10));
    c.hitCd -= dt;
    if (locked(c)) { c.speed = 0; return; } // замах дубинкой
    if (d > 70) {
      // отстал — догоняет «за кадром»
      c.x += (dx / d) * (d - 60); c.z += (dz / d) * (d - 60);
    }
    if (G.weapons?.copShoot(c, dt, d, W)) return;
    if (d > 1.35) {
      const sp = (c.swat ? 6.0 : 5.6) + W * 0.08;
      const ox = c.x, oz = c.z;
      if (c.move((dx / d) * sp * dt, (dz / d) * sp * dt)) {
        // упёрся в стену — обходим боком
        c.side = c.side || (Math.random() < 0.5 ? 1 : -1);
        c.move((-dz / d) * c.side * sp * dt, (dx / d) * c.side * sp * dt);
      }
      // нет прогресса долго и игрок не видит — переставить ближе
      c.stuckT = Math.hypot(c.x - ox, c.z - oz) < sp * dt * 0.3 ? (c.stuckT || 0) + dt : 0;
      if (c.stuckT > 3 && d > 25) { const s2 = G.gp.randomSidewalk(18, 30); c.x = s2.x; c.z = s2.z; c.stuckT = 0; c.side = 0; }
      c.speed = sp;
      if (c.sw) stopFight(c); c.anim = 'walk';
      return;
    }
    c.speed = 0;
    if (pl.vehicle) return; // в машине задержание через bustT
    if (c.hitCd > 0) return;
    c.hitCd = 1.0;
    if (pl.anim === 'handsup' || pl.speed < 0.3 && this.stun >= 1) { this.arrest(c, pl.anim === 'handsup'); return; }
    swing(c, { set: 'bat', step: this.stun % 2, anim: 'baton', target: pl, rate: 1.2, onHit: () => {
      if (c.disposed || c.down > 0 || G.gp.dead || G.gp.arrested || !reaches(c, pl, 2)) return;
      sfx.punch?.(); pl.hurt(c.swat ? 9 : 6, 'Удар дубинкой'); hurtBy(pl, c);
      this.stun++;
      if (this.stun >= 3 || G.profile.health < 25) this.arrest(c);
    } });
  }

  // ---------- Машины преследования ----------
  acquireCar(W) {
    const pl = G.player;
    // сначала патрульные из трафика рядом
    const free = G.ai.traffic.find((v) => v.model === 'police' && !v.pursuit && v.driver !== pl && v.kind === 'traffic' && Math.hypot(v.x - pl.x, v.z - pl.z) < 180);
    if (free) { free.pursuit = { borrowed: true, t: 0 }; this.cars.push(free); return; }
    if (G.world.gta) {
      const v = new Vehicle('police', '#1b1b1b', pl.x, pl.z + 120, 0, { kind: 'traffic' });
      if (!G.world.placeCar(v, 80, 170)) { v.dispose(); return; }
      v.engine = true; v.pursuit = { own: true, t: 0, swat: W >= 4 }; this.cars.push(v); return;
    }
    // иначе — новый экипаж на перекрёстке в 80–140 м
    for (let k = 0; k < 40; k++) {
      const i = randi(0, N), j = randi(0, N);
      const x = roadLine(i), z = roadLine(j);
      const dd = Math.hypot(x - pl.x, z - pl.z);
      if (dd < 80 || dd > 150) continue;
      if (G.vehicles.some((v) => Math.hypot(v.x - x, v.z - z) < 8)) continue;
      const v = new Vehicle('police', '#1b1b1b', x, z, Math.atan2(pl.x - x, pl.z - z), { kind: 'traffic' }); // kind traffic: главный цикл не тормозит машины без водителя
      v.engine = true;
      v.pursuit = { own: true, t: 0, swat: W >= 4 };
      this.cars.push(v);
      return;
    }
  }

  releaseCar(v) {
    const i = this.cars.indexOf(v);
    if (i >= 0) this.cars.splice(i, 1);
    if (v.pursuit?.own) v.dispose();
    else { v.pursuit = null; G.ai.placeCar(v, false); }
  }

  updateCar(v, dt, W) {
    const pl = G.player, P = v.pursuit;
    if (!P || v.driver === pl) { const i = this.cars.indexOf(v); if (i >= 0) this.cars.splice(i, 1); return; }
    P.t += dt;
    const d = Math.hypot(v.x - pl.x, v.z - pl.z);
    v.group.visible = d < G.settings.drawDistance;
    if (W === 0 && !P.leaving) { P.leaving = true; P.t = 0; }
    if (P.leaving) {
      if (d > 70 || P.t > 25) { this.releaseCar(v); return; }
      v.drive(dt, Math.abs(v.speed) < 8 ? 1 : 0, 0, false);
      return;
    }
    if (d > 260) { this.releaseCar(v); return; }
    if (v.tipped || v.dmg.state === 'wreck') { P.out = (P.out || 0) + dt; v.drive(dt, 0, 0, true); if (P.out > 12 && d > 50) this.releaseCar(v); return; } // перевернулась — погоня для экипажа окончена
    // цель: игрок; издалека — по сетке дорог
    let gx = pl.x, gz = pl.z;
    if (d > 40) {
      if (G.world.gta) [gx, gz] = G.world.chasePoint(v, P);
      else if (!P.node || Math.hypot(roadLine(P.node[0]) - v.x, roadLine(P.node[1]) - v.z) < 9) P.node = this.nextNode(v, P.node);
      if (!G.world.gta) { gx = roadLine(P.node[0]); gz = roadLine(P.node[1]); }
    } else P.node = null;
    const want = Math.atan2(gx - v.x, gz - v.z);
    const diff = ((want - v.ry + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    let steer = clamp(-diff * 2.5, -1, 1);
    if (P.rev > 0) {
      P.rev -= dt;
      v.drive(dt, -1, -steer, false);
      return;
    }
    const onFoot = !pl.vehicle;
    let target = Math.abs(diff) > 0.8 ? 8 : v.spec.maxSpeed * 0.8;
    if (d < 25) target = Math.min(target, onFoot ? Math.max(0, (d - 7) * 1.2) : Math.max(6, d * 1.5));
    // высадка экипажа рядом с пешим игроком
    if (onFoot && d < 14 && Math.abs(v.speed) < 3 && !P.deployed && this.chasing < MAX_UNITS + 1) {
      P.deployed = true;
      const [ex, ez] = v.exitPoint();
      const c = this.spawnCop(ex, ez, 'chase', !!P.swat);
      c.backup = true;
      if (W >= 2) { const c2 = this.spawnCop(ex + Math.cos(v.ry) * -2.5, ez - Math.sin(v.ry) * -2.5, 'chase', !!P.swat); c2.backup = true; }
      sfx.door();
    }
    if (P.deployed && d > 35) P.deployed = false; // экипаж снова может высадиться
    const throttle = v.speed < target ? 1 : 0;
    const brake = v.speed > target + 2;
    v.drive(dt, throttle, steer, brake);
    // застрял — сдать назад
    if (throttle && Math.abs(v.speed) < 1) { P.stuck = (P.stuck || 0) + dt; if (P.stuck > 1.5) { P.stuck = 0; P.rev = 1.2; } }
    else P.stuck = 0;
  }

  nextNode(v, cur) {
    const pl = G.player;
    if (!cur) {
      // ближайший перекрёсток впереди
      let best = null, bd = 1e9;
      for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
        const x = roadLine(i), z = roadLine(j);
        const d = Math.hypot(x - v.x, z - v.z) + Math.hypot(x - pl.x, z - pl.z) * 0.5;
        if (d < bd) { bd = d; best = [i, j]; }
      }
      return best;
    }
    let best = cur, bd = 1e9;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ni = cur[0] + di, nj = cur[1] + dj;
      if (ni < 0 || nj < 0 || ni > N || nj > N) continue;
      const d = Math.hypot(roadLine(ni) - pl.x, roadLine(nj) - pl.z);
      if (d < bd) { bd = d; best = [ni, nj]; }
    }
    return best;
  }

  // ---------- Арест ----------
  arrest(by, surrender = false) {
    const gp = G.gp, pl = G.player;
    if (gp.arrested || gp.dead || this.jailT > 0) return;
    const W = Math.max(1, G.crime?.wanted || 1);
    this.lastReason = (G.crime?.lastCrime || '').toString().slice(0, 60);
    gp.arrested = true;
    if (pl.vehicle) gp.exitVehicle(true);
    pl.setCarry(null);
    G.crime?.robbery && G.crime.endRobbery(false);
    if (G.job) gp.quitJob();
    pl.onceT = 0;
    pl.anim = 'cuffed';
    pl.speed = 0;
    this.stun = 0;
    $('busted').classList.remove('hidden');
    chat.me(by?.name || 'Офицер', 'надел наручники на ' + G.profile.name);
    sfx.lock();
    const fine = W * 250;
    const time = Math.round(W * 40 * (surrender ? 0.5 : 1));
    setTimeout(() => {
      $('busted').classList.add('hidden');
      const p = G.profile;
      G.crime?.clear(true);
      if (p.cash + p.bank >= fine) {
        const fromCash = Math.min(p.cash, fine);
        p.cash -= fromCash;
        p.bank -= fine - fromCash;
        p.paidFines ||= []; p.paidFines.push({ sum: fine, reason: 'Штраф суда', by: 'Суд', at: Date.now() });
        if (p.paidFines.length > 20) p.paidFines.splice(0, p.paidFines.length - 20);
        p.fineTotal = (p.fineTotal || 0) + fine; p.fineN = (p.fineN || 0) + 1;
        treasury(fine);
        chat.addLine(`[Суд] ${p.name} приговорён к ${time} сек. в КПЗ и штрафу ${fmtMoney(fine)} — списан сразу${surrender ? ' (явка с повинной — срок сокращён)' : ''}`, '#ffa94d');
      } else {
        addFine({ sum: fine, reason: 'Штраф суда' + (this.lastReason ? ': ' + this.lastReason : ''), by: 'Суд', kind: 'court' });
        chat.addLine(`[Суд] ${p.name} приговорён к ${time} сек. в КПЗ и штрафу ${fmtMoney(fine)} — оплатить в банкомате или в банке${surrender ? ' (явка с повинной — срок сокращён)' : ''}`, '#ffa94d');
      }
      gp.arrested = false;
      this.toJail(time);
    }, 3500);
  }

  toJail(time, fromSave = false) {
    const pl = G.player;
    const j = this.jailPos();
    this.jailT = time;
    G.profile.jailT = time;
    if (pl.vehicle) G.gp.exitVehicle(true);
    pl.x = j.x; pl.z = j.z;
    pl.anim = 'walk';
    $('jail-timer').classList.remove('hidden');
    this.setupBail();
    if (fromSave) chat.addLine(`Вы не досидели срок. Осталось ${Math.ceil(time)} сек. в КПЗ`, '#ffa94d');
    // освободить преследователей
    for (const c of this.cops) if (c.role === 'chase') c.role = c.backup ? 'leave' : (c.prevRole || 'leave');
  }

  // залог: чем больше осталось сидеть, тем дороже ($40 за секунду, минимум $500)
  bailPrice() { return Math.max(500, Math.ceil(this.jailT) * 40); }

  setupBail() {
    const bb = $('jail-bail');
    if (!bb || bb.dataset.ok) return;
    bb.dataset.ok = '1';
    bb.addEventListener('click', (e) => {
      e.stopPropagation();
      if (this.jailT <= 1 || this.adminJail) return;
      const price = this.bailPrice(), p = G.profile;
      confirmBox('Залог', `Внести залог ${fmtMoney(price)} и выйти из КПЗ досрочно?\nОсталось сидеть: ${Math.ceil(this.jailT)} сек.\nСписывается с наличных, затем с банковского счёта.`, 'Оплатить', 'Отмена').then((ok) => {
        if (!ok || this.jailT <= 1) return;
        const pr = this.bailPrice();
        if (p.cash + p.bank < pr) { notify(`Недостаточно денег. Нужно ${fmtMoney(pr)}`, 'err'); return; }
        const c = Math.min(p.cash, pr); p.cash -= c; p.bank -= pr - c;
        sfx.money?.();
        chat.addLine(`[Суд] ${p.name} внёс залог ${fmtMoney(pr)} и освобождён досрочно`, '#8ce99a');
        this.jailT = 0.01;
        G.gp.save();
      });
    });
  }

  jailPos() {
    const j = G.world.jail;
    if (j) return j;
    const st = this.station || G.world.spawn;
    return { x: st.x + 14, z: st.z + 12, exit: { x: st.x + 8, z: st.z + 16 }, virtual: true };
  }

  updateJail(dt) {
    if (this.jailT <= 0) return;
    const pl = G.player;
    this.jailT -= dt;
    G.profile.jailT = Math.max(0, this.jailT);
    const j = this.jailPos();
    // не выпускаем из камеры (если стены не сработали)
    const lim = j.virtual ? 3 : 4.5;
    if (Math.hypot(pl.x - j.x, pl.z - j.z) > lim || (j.y != null && Math.abs(pl.y - j.y) > 4 && !pl._hold)) { pl.x = j.x; pl.z = j.z; if (pl.vehicle) G.gp.exitVehicle(true); }
    const s = Math.max(0, Math.ceil(this.jailT));
    $('jail-timer').textContent = `⛓ КПЗ: ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    const bb = $('jail-bail');
    if (bb) {
      bb.classList.toggle('hidden', !!this.adminJail || this.jailT <= 1);
      const txt = `💰 Внести залог ${fmtMoney(this.bailPrice())}`;
      if (bb.textContent !== txt) bb.textContent = txt;
    }
    if (this.jailT <= 0) {
      this.jailT = 0;
      G.profile.jailT = 0;
      $('jail-timer').classList.add('hidden');
      $('jail-bail')?.classList.add('hidden');
      this.adminJail = false;
      const e = j.exit || { x: j.x + 6, z: j.z + 6 };
      pl.x = e.x; pl.z = e.z;
      chat.addLine('Вы отбыли срок и вышли на свободу. Не нарушайте закон!', '#8ce99a');
      notify('Вы на свободе', 'ok');
    }
  }

  // сдаться полиции (/surrender или руки вверх рядом с офицером)
  surrender() {
    if (!G.crime?.wanted) { notify('Вы не в розыске', 'info'); return; }
    const c = this.copNear(6);
    G.player.anim = 'handsup';
    chat.me(G.profile.name, 'поднял руки вверх и сдался полиции');
    if (c && c.kind === 'cop') this.arrest(c, true);
    else notify('Рядом нет полиции — офицеры сейчас подойдут', 'info');
  }
}
