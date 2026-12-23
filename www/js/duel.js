// Арена: дуэли 1 на 1 на пистолетах.
// Онлайн — вызов игрока (/duel [id] или у арены), здоровье и урон считает сервер.
// Оффлайн — тренировка с ботом.
import * as THREE from '../lib/three.module.min.js';
import { G, clamp, rand, randi, angleLerp } from './state.js';
import { Ped } from './entities.js';
import { dialog, msgBox, confirmBox, notify, $ } from './ui.js';
import { chat } from './chat.js';
import { sfx } from './audio.js';

const MAG = 7;            // патронов в обойме
const FIRE_CD = 0.42;     // скорострельность
const RELOAD = 1.6;
const COUNTDOWN = 3.5;

// пересечение отрезка (x1,z1)-(x2,z2) с прямоугольником (метод плит)
function segHitsBox(x1, z1, x2, z2, b) {
  let t0 = 0, t1 = 1;
  const dx = x2 - x1, dz = z2 - z1;
  for (const [p, d, lo, hi] of [[x1, dx, b.minX, b.maxX], [z1, dz, b.minZ, b.maxZ]]) {
    if (Math.abs(d) < 1e-9) { if (p < lo || p > hi) return false; continue; }
    let a = (lo - p) / d, c = (hi - p) / d;
    if (a > c) [a, c] = [c, a];
    t0 = Math.max(t0, a); t1 = Math.min(t1, c);
    if (t0 > t1) return false;
  }
  return true;
}

export class Duel {
  constructor(gp, net) {
    this.gp = gp;
    this.net = net;
    this.active = false;
    this.flashes = [];
    this.wins = 0;
  }

  get arena() { return G.world.arena; }

  // ---------- вход: точка «Арена» и команда /duel ----------
  menu() {
    if (this.active) { this.surrender(); return; }
    if (this.net) {
      const list = [...G.remotes.values()].filter((r) => r.id != null).sort((a, b) => Math.hypot(a.x - G.player.x, a.z - G.player.z) - Math.hypot(b.x - G.player.x, b.z - G.player.z));
      if (!list.length) { msgBox('Арена', 'Сейчас на сервере нет других игроков.\nПозовите друга и вызовите его на дуэль: /duel [id]'); return; }
      dialog({ title: 'Арена · вызвать на дуэль', text: 'Дуэль 1 на 1 на пистолетах. Выберите соперника:', items: list.slice(0, 30).map((r) => ({ label: `${r.name} [${r.id}]`, right: Math.round(Math.hypot(r.x - G.player.x, r.z - G.player.z)) + ' м' })), ok: 'Вызвать' })
        .then((r) => { if (r.ok) this.invite(list[r.index].id); });
    } else {
      confirmBox('Арена', 'Оффлайн-режим: тренировка против бота.\nДуэль на пистолетах до победы, у каждого 100 HP.\nУкрытия помогают — бот тоже умеет стрелять!', 'В бой', 'Отмена')
        .then((ok) => ok && this.start({ opp: null, name: 'Тренер_Макс', side: 0, hp: 100, offline: true }));
    }
  }

  invite(id) {
    if (!this.net) { this.menu(); return; }
    if (!Number.isFinite(id)) { notify('Укажите ID игрока: /duel [id]', 'err'); return; }
    if (this.blocked()) return;
    this.net.send({ t: 'duel', a: 'invite', to: id });
  }

  blocked() {
    const gp = this.gp;
    if (gp.dead || gp.arrested || G.police?.jailT > 0 || G.player.anim === 'cuffed') { notify('Сейчас нельзя', 'err'); return true; }
    if ((G.crime?.wanted || 0) > 0) { notify('Вы в розыске — на арену нельзя', 'err'); return true; }
    return false;
  }

  // ---------- сообщения сервера ----------
  onNet(m) {
    switch (m.a) {
      case 'invite':
        sfx.msg?.();
        chat.addLine(`[Арена] ${m.name}[${m.from}] вызывает вас на дуэль 1 на 1 на пистолетах!`, '#ff8787');
        confirmBox('Вызов на дуэль', `${m.name} [${m.from}] вызывает вас на дуэль 1 на 1 на пистолетах.\nПринять вызов?`, 'Принять', 'Отказаться')
          .then((ok) => {
            if (ok && this.blocked()) ok = false;
            this.net?.send({ t: 'duel', a: ok ? 'accept' : 'decline' });
          });
        break;
      case 'start': this.start(m); break;
      case 'fire': if (this.opp) this.shotFx(this.opp, null); break;
      case 'hurt': this.hurt(m.hp, m.dmg); break;
      case 'hitok': this.oppHp = m.hp; this.hitMark(m.head); this.updateHud(); break;
      case 'end': this.end(m.win, m.win ? m.loser : m.winner, m.why); break;
    }
  }

  // ---------- начало ----------
  start(m) {
    const gp = this.gp, pl = G.player, a = this.arena;
    if (!a) return;
    if (pl.vehicle) gp.exitVehicle(true);
    pl.setCarry?.(null);
    if (G.street?.begging) G.street.stopBeg(true);
    this.active = true;
    this.offline = !!m.offline;
    this.ret = { x: pl.x, z: pl.z, y: pl.y };
    this.hp = m.hp || 100;
    this.oppHp = 100;
    this.oppName = m.name;
    this.oppId = m.opp;
    this.ammo = MAG;
    this.cd = 0;
    this.reloadT = 0;
    this.t = -COUNTDOWN;
    const sp = a.spawns[m.side || 0], osp = a.spawns[1 - (m.side || 0)];
    pl.x = sp.x; pl.z = sp.z; pl.ry = sp.ry;
    pl.camYaw = sp.ry + Math.PI;
    pl.anim = 'aim';
    if (this.offline) {
      const bot = new Ped(12, { kind: 'npc', name: m.name, x: osp.x, z: osp.z, ry: osp.ry, tagColor: '#ff8787' });
      bot.anim = 'aim';
      bot.hp = 100;
      bot.fireT = 2;
      bot.strafe = 1;
      bot.sync(0);
      this.bot = bot;
    }
    this.showUi(true);
    chat.addLine(`[Арена] Дуэль с ${m.name}! Стреляйте кнопкой с прицелом, прячьтесь за укрытиями. Сдаться — /duel`, '#ff8787');
    this.updateHud();
  }

  get opp() { return this.offline ? this.bot : G.remotes.get(this.oppId); }

  showUi(on) {
    $('duel-hud').classList.toggle('hidden', !on);
    $('btn-fire').classList.toggle('hidden', !on);
    $('xhair').classList.toggle('hidden', !on);
    document.body.classList.toggle('in-duel', on);
    if (on) { $('duel-me').textContent = G.profile.name; $('duel-opp').textContent = this.oppName; }
  }

  hudInfo() { return { k: 'pistol', mag: this.ammo, max: MAG, left: '∞', reload: this.reloadT > 0 ? clamp(1 - this.reloadT / RELOAD, 0, 1) : -1 }; }

  updateHud() {
    $('duel-hp-me').style.width = clamp(this.hp, 0, 100) + '%';
    $('duel-hp-opp').style.width = clamp(this.oppHp, 0, 100) + '%';
    $('duel-ammo').textContent = this.reloadT > 0 ? 'Перезарядка...' : `${this.ammo} / ${MAG}`;
  }

  // ---------- стрельба ----------
  fire() {
    if (!this.active || this.t < 0 || this.hp <= 0) return;
    if (this.reloadT > 0 || this.cd > 0) return;
    if (this.ammo <= 0) { this.reload(); return; }
    const pl = G.player;
    this.ammo--;
    this.cd = FIRE_CD;
    pl.h.recoil = 1;
    const o = this.opp;
    let hit = false, head = false, end = null;
    if (o) {
      const dx = o.x - pl.x, dz = o.z - pl.z, d = Math.hypot(dx, dz);
      const fx = -Math.sin(pl.camYaw), fz = -Math.cos(pl.camYaw);
      const ang = Math.acos(clamp((dx * fx + dz * fz) / (d || 1), -1, 1));
      const tol = Math.atan(0.55 / Math.max(d, 1)) + 0.07;
      if (ang < tol && this.los(pl.x, pl.z, o.x, o.z)) {
        const moving = (o.speed || 0) > 2.5 ? 0.15 : 0;
        hit = Math.random() < clamp(0.97 - d * 0.011 - moving, 0.35, 0.97);
        head = hit && Math.random() < 0.14;
      }
      end = hit ? new THREE.Vector3(o.x, (o.y || 0) + 1.3 + (head ? 0.35 : 0), o.z)
        : new THREE.Vector3(pl.x + fx * 40 + rand(-1, 1), (pl.y || 0) + 1.4 + rand(-0.4, 0.4), pl.z + fz * 40 + rand(-1, 1));
    }
    this.shotFx(pl, end);
    if (this.offline) {
      if (hit && this.bot) {
        const dmg = head ? 45 : randi(18, 27);
        this.bot.hp = Math.max(0, this.bot.hp - dmg);
        this.oppHp = this.bot.hp;
        this.hitMark(head);
        if (this.bot.hp <= 0) this.end(true, this.oppName, 'победа');
      }
    } else this.net?.send({ t: 'duel', a: 'shot', hit, head });
    if (this.ammo <= 0) this.reload();
    this.updateHud();
  }

  reload() {
    if (this.reloadT > 0 || this.ammo >= MAG) return;
    this.reloadT = RELOAD;
    sfx.reload?.();
    this.updateHud();
  }

  los(x1, z1, x2, z2) {
    for (const c of this.arena.covers) if (segHitsBox(x1, z1, x2, z2, c)) return false;
    return true;
  }

  // вспышка у ствола и трассер
  shotFx(ped, end) {
    const near = Math.hypot(ped.x - G.player.x, ped.z - G.player.z) < 60;
    sfx.shot?.(!near);
    if (ped !== G.player) ped.h.recoil = 1;
    const fx = Math.sin(ped.ry), fz = Math.cos(ped.ry);
    const from = new THREE.Vector3(ped.x + fx * 0.75 - fz * 0.15, ped.y + 1.42, ped.z + fz * 0.75 + fx * 0.15);
    const flash = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), new THREE.MeshBasicMaterial({ color: '#ffd27a', transparent: true }));
    flash.position.copy(from);
    G.scene.add(flash);
    this.flashes.push({ o: flash, t: 0.06 });
    const to = end || from.clone().add(new THREE.Vector3(fx * 40, 0, fz * 40));
    const g = new THREE.BufferGeometry().setFromPoints([from, to]);
    const line = new THREE.Line(g, new THREE.LineBasicMaterial({ color: '#ffe8a0', transparent: true, opacity: 0.85 }));
    G.scene.add(line);
    this.flashes.push({ o: line, t: 0.07 });
  }

  hitMark(head) {
    sfx.punch?.();
    const x = $('xhair');
    x.classList.remove('hit', 'head'); void x.offsetWidth;
    x.classList.add(head ? 'head' : 'hit');
    if (head) notify('В голову!', 'ok', 1200);
  }

  hurt(hp, dmg) {
    this.hp = hp;
    sfx.punch?.();
    const f = $('duel-flash');
    f.classList.remove('on'); void f.offsetWidth; f.classList.add('on');
    this.updateHud();
  }

  surrender() {
    if (!this.active) return;
    confirmBox('Арена', 'Сдаться и покинуть дуэль?', 'Сдаться', 'Продолжить').then((ok) => {
      if (!ok || !this.active) return;
      if (this.offline) this.end(false, this.oppName, 'вы сдались');
      else this.net?.send({ t: 'duel', a: 'leave' });
    });
  }

  // ---------- конец ----------
  end(win, other, why) {
    if (!this.active) return;
    this.active = false;
    $('duel-count').textContent = '';
    const pl = G.player;
    if (win) {
      this.wins++;
      G.profile.duelWins = (G.profile.duelWins || 0) + 1;
      sfx.levelup?.();
    } else sfx.error?.();
    if (this.offline && this.bot && !win) this.bot.anim = 'walk';
    if (this.offline && this.bot && win) this.bot.anim = 'lie';
    pl.anim = win ? 'walk' : 'lie';
    this.showUi(false);
    msgBox(win ? 'Победа!' : 'Поражение', win
      ? `Вы победили ${other} в дуэли (${why}).\nПобед на арене: ${G.profile.duelWins}.`
      : `Вы проиграли ${other} (${why}).\nВозвращайтесь и попробуйте ещё раз!`);
    setTimeout(() => {
      if (this.bot) { this.bot.dispose(); this.bot = null; }
      if (this.active) return;
      const r = this.ret || { x: this.arena.cx, z: this.arena.maxZ + 6 };
      const a = this.arena;
      // возвращаем к входу арены (или туда, где игрок был, если далеко)
      pl.x = Math.hypot(r.x - a.cx, r.z - a.cz) < 80 ? a.cx : r.x;
      pl.z = Math.hypot(r.x - a.cx, r.z - a.cz) < 80 ? a.maxZ + 6 : r.z;
      if (G.world.gta) { pl.hintY = pl.x === r.x && pl.z === r.z ? r.y : a.y; pl._sx = null; }
      pl.anim = 'walk';
    }, 2500);
  }

  // ---------- кадр ----------
  update(dt) {
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i];
      f.t -= dt;
      if (f.t <= 0) { G.scene.remove(f.o); f.o.geometry.dispose(); f.o.material.dispose(); this.flashes.splice(i, 1); }
    }
    if (!this.active) return;
    const pl = G.player, a = this.arena;
    this.t += dt;
    if (this.t < 0) $('duel-count').textContent = Math.ceil(-this.t);
    else if (this.t < 0.8) $('duel-count').textContent = 'БОЙ!';
    else $('duel-count').textContent = '';
    if (this.t - dt < 0 && this.t >= 0) sfx.checkpoint?.();
    this.cd = Math.max(0, this.cd - dt);
    if (this.reloadT > 0) { this.reloadT -= dt; if (this.reloadT <= 0) { this.reloadT = 0; this.ammo = MAG; } this.updateHud(); }
    // не выходим за пределы арены
    pl.x = clamp(pl.x, a.minX + 0.5, a.maxX - 0.5);
    pl.z = clamp(pl.z, a.minZ + 0.5, a.maxZ - 0.5);
    if (pl.anim !== 'aim' && this.hp > 0) pl.anim = 'aim';
    // корпус развёрнут туда, куда смотрит камера (прицел)
    const o = this.opp;
    if (o) {
      // мягкий автодоводящий прицел для телефонов
      const want = Math.atan2(-(o.x - pl.x), -(o.z - pl.z));
      let dy = want - pl.camYaw;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      if (Math.abs(dy) < 0.35 && pl.lastCamInput > 0.25) pl.camYaw += dy * Math.min(1, dt * 2.5);
    }
    pl.ry = pl.camYaw + Math.PI;
    pl.group.rotation.y = pl.ry;
    if (this.offline && this.bot) this.updateBot(dt);
  }

  updateBot(dt) {
    const b = this.bot, pl = G.player, a = this.arena;
    if (b.hp <= 0) { b.sync(dt); return; }
    b.anim = 'aim';
    b.ry = angleLerp(b.ry, Math.atan2(pl.x - b.x, pl.z - b.z), Math.min(1, dt * 6));
    if (this.t >= 0) {
      // перебежки вбок, иногда — вперёд/назад
      b.moveT = (b.moveT || 0) - dt;
      if (b.moveT <= 0) { b.moveT = rand(0.8, 2.2); b.strafe = Math.random() < 0.5 ? -1 : 1; b.fwd = rand(-0.4, 0.4); }
      const sx = Math.cos(b.ry) * b.strafe, sz = -Math.sin(b.ry) * b.strafe;
      const fx = Math.sin(b.ry) * b.fwd, fz = Math.cos(b.ry) * b.fwd;
      const sp = 2.6;
      let nx = b.x + (sx + fx) * sp * dt, nz = b.z + (sz + fz) * sp * dt;
      const r = G.world.collide(nx, nz, 0.4);
      nx = clamp(r.x, a.minX + 0.5, a.maxX - 0.5); nz = clamp(r.z, a.minZ + 0.5, a.maxZ - 0.5);
      if (r.hit) b.strafe = -b.strafe;
      b.speed = Math.hypot(nx - b.x, nz - b.z) / Math.max(dt, 1e-3);
      b.x = nx; b.z = nz;
      b.h.moveS = b.strafe * sp; b.h.moveF = b.fwd * sp;
      b.fireT -= dt;
      if (b.fireT <= 0 && this.hp > 0) {
        b.fireT = rand(0.7, 1.3);
        const d = Math.hypot(pl.x - b.x, pl.z - b.z);
        const see = this.los(b.x, b.z, pl.x, pl.z);
        const hit = see && Math.random() < clamp(0.62 - d * 0.008 - (pl.speed > 3 ? 0.18 : 0), 0.15, 0.6);
        this.shotFx(b, hit ? new THREE.Vector3(pl.x, (pl.y || 0) + 1.3, pl.z) : null);
        if (hit) {
          this.hurt(Math.max(0, this.hp - randi(12, 20)));
          if (this.hp <= 0) this.end(false, this.oppName, 'вас подстрелили');
        }
      }
    } else { b.speed = 0; b.h.moveF = b.h.moveS = 0; }
    b.sync(dt);
  }
}
