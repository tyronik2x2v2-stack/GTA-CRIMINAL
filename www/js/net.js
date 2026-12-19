// Сетевой мультиплеер через WebSocket (сервер в папке /server).
import { G, angleLerp } from './state.js';
import { Ped, Vehicle } from './entities.js';
import { chat } from './chat.js';
import { notify, msgBox } from './ui.js';
import { FACTIONS } from './factions.js';

const tagSub = (r) => [r.f ? FACTIONS[r.f]?.tag : '', r.w ? '★'.repeat(r.w) : ''].filter(Boolean).join(' ');
import { sfx } from './audio.js';
import { isLaw } from './factions.js';
import { RelaySocket } from './relay.js';

export class Net {
  constructor(url) {
    this.url = url;
    this.ws = null;
    this.sendT = 0;
    this.connected = false;
  }

  connect(profile) {
    return new Promise((resolve) => {
      let done = false;
      const finish = (ok) => { if (!done) { done = true; resolve(ok); } };
      try {
        this.ws = this.url.startsWith('relay:') ? new RelaySocket(this.url.slice(6)) : new WebSocket(this.url);
      } catch {
        finish(false);
        return;
      }
      const to = setTimeout(() => { finish(false); try { this.ws.close(); } catch {} }, this.url.startsWith('relay:') ? 20000 : 5000);
      this.ws.onopen = () => {
        this.ws.send(JSON.stringify({ t: 'join', name: profile.name, skin: profile.skin, level: profile.level, f: profile.faction || '', w: profile.wanted || 0 }));
      };
      this.ws.onmessage = (e) => {
        let m;
        try { m = JSON.parse(e.data); } catch { return; }
        if (m.t === 'welcome') {
          clearTimeout(to);
          this.connected = true;
          G.playerId = m.id;
          for (const p of m.players) this.addRemote(p);
          finish(true);
        } else this.handle(m);
      };
      this.ws.onclose = () => {
        clearTimeout(to);
        if (this.connected) {
          this.connected = false;
          chat.err('Соединение с сервером потеряно. Игра продолжается в оффлайн-режиме.');
          for (const id of [...G.remotes.keys()]) this.removeRemote(id);
          G.online = false;
        }
        finish(false);
      };
      this.ws.onerror = () => finish(false);
    });
  }

  send(o) { if (this.connected && this.ws.readyState === 1) this.ws.send(JSON.stringify(o)); }

  addRemote(p) {
    if (p.id === G.playerId || G.remotes.has(p.id)) return;
    const ped = new Ped(p.skin || 0, { kind: 'remote', name: p.name, id: p.id, look: { random: false } });
    ped.x = ped.tx = p.x || 0; ped.z = ped.tz = p.z || 0; ped.tr = 0;
    ped.f = p.f || ''; ped.wanted = ped.w = p.w || 0;
    this.retag(ped);
    G.remotes.set(p.id, ped);
  }

  retag(r) {
    r.setTag(r.name, r.f ? FACTIONS[r.f]?.color || '#fff' : '#ffffff', tagSub(r));
  }

  removeRemote(id) {
    const r = G.remotes.get(id);
    if (!r) return;
    if (r.car) r.car.dispose();
    r.dispose();
    G.remotes.delete(id);
  }

  handle(m) {
    switch (m.t) {
      case 'join':
        this.addRemote(m.p);
        chat.info(`${m.p.name}[${m.p.id}] подключился к серверу`);
        break;
      case 'leave': {
        const r = G.remotes.get(m.id);
        if (r) chat.info(`${r.name}[${m.id}] отключился`);
        this.removeRemote(m.id);
        break;
      }
      case 'st':
        for (const s of m.list) {
          if (s.id === G.playerId) continue;
          const r = G.remotes.get(s.id);
          if (!r) continue;
          r.tx = s.x; r.tz = s.z; r.tr = s.ry; r.speed = s.s; r.anim = s.a || 'walk';
          // скин, фракция и розыск (необязательные поля — совместимость со старыми клиентами)
          if (s.k != null && s.k !== r.skin) r.setSkin(s.k);
          if ((s.f ?? r.f) !== r.f || (s.w ?? r.w) !== r.w) { r.f = s.f ?? r.f; r.w = r.wanted = s.w ?? r.w; this.retag(r); }
          if (s.v) {
            if (!r.car || r.car.model !== s.v.m) {
              if (r.car) r.car.dispose();
              r.car = new Vehicle(s.v.m, s.v.c, s.x, s.z, s.v.ry, { kind: 'remote' });
            }
            r.car.tx = s.x; r.car.tz = s.z; r.car.tr = s.v.ry; r.car.speed = s.v.sp || 0;
            r.vehicle = r.car;
          } else if (r.car) {
            r.car.dispose(); r.car = null; r.vehicle = null;
          }
        }
        break;
      case 'chat': {
        const r = G.remotes.get(m.id);
        const ped = r || { x: m.x, z: m.z };
        if (m.k === 'say') chat.say(m.name, m.id, m.text, ped);
        else if (m.k === 'shout') chat.shout(m.name, m.id, m.text, ped);
        else if (m.k === 'me') chat.me(m.name, m.text);
        else if (m.k === 'do') chat.doo(m.name, m.text);
        else if (m.k === 'try') chat.tryy(m.name, m.text, m.ok);
        else if (m.k === 'ooc') chat.ooc(m.name, m.id, m.text);
        else if (m.k === 'ad') chat.ad(m.name, m.id, m.text);
        else if (m.k === 'fac') {
          const F = FACTIONS[G.profile.faction];
          if (F) chat.addLine(`${F.gang ? '[F]' : '[R]'} ${m.name}[${m.id}]: ${m.text}`, F.gang ? F.color : '#8da2fb');
        }
        break;
      }
      case 'paid':
        G.profile.cash += m.sum;
        sfx.money();
        chat.money(`${m.name}[${m.from}] передал вам $${m.sum}`);
        notify(`+$${m.sum} от ${m.name}`, 'ok');
        break;
      case 'sys':
        chat.admin(m.text);
        break;
      case 'act': this.handleAct(m); break;
      case 'ev':
        if (m.e === 'horn') { const r = G.remotes.get(m.id); if (r && Math.hypot(r.x - G.player.x, r.z - G.player.z) < 40) sfx.horn(); }
        break;
    }
  }

  update(dt) {
    // интерполяция удалённых игроков
    const k = Math.min(1, dt * 10);
    for (const r of G.remotes.values()) {
      r.x += (r.tx - r.x) * k; r.z += (r.tz - r.z) * k;
      r.ry = angleLerp(r.ry, r.tr, k);
      if (r.car) {
        const c = r.car;
        c.x += (c.tx - c.x) * k; c.z += (c.tz - c.z) * k;
        c.ry = angleLerp(c.ry, c.tr, k);
        c.wheelRot += c.speed * dt / 0.36;
        c.sync();
      }
      r.sync(dt);
    }
    if (!this.connected) return;
    this.sendT += dt;
    if (this.sendT < 0.1) return;
    this.sendT = 0;
    const pl = G.player;
    const v = pl.vehicle;
    this.send({
      t: 'st', x: +pl.x.toFixed(2), z: +pl.z.toFixed(2), ry: +pl.ry.toFixed(2), s: +pl.speed.toFixed(1), a: pl.anim,
      k: G.profile.skin, f: G.profile.faction || '', w: G.crime?.wanted || 0,
      v: v ? { m: v.model, c: v.color, ry: +v.ry.toFixed(2), sp: +v.speed.toFixed(1) } : null,
    });
  }

  handleAct(m) {
    const pl = G.player;
    const from = G.remotes.get(m.from);
    const near = from ? Math.hypot(from.x - pl.x, from.z - pl.z) : 999;
    switch (m.a) {
      case 'hit':
        if (near < 4) { pl.hurt(Math.min(35, Number(m.n) || 10), `Вас ударил ${m.name}`); sfx.punch?.(); }
        break;
      case 'su':
        if (isLaw(m.f)) G.crime?.commit(`${m.text || 'Розыск'} (офицер ${m.name})`, Math.min(5, Number(m.n) || 1));
        break;
      case 'cuff':
        if (isLaw(m.f) && near < 5 && (G.crime?.wanted || 0) > 0) G.police?.arrest({ name: m.name });
        else if (isLaw(m.f)) chat.info(`${m.name} попытался надеть на вас наручники, но вы не в розыске`);
        break;
      case 'heal':
        if (m.f === 'medic' && near < 6) { G.profile.health = 100; chat.info(`Медик ${m.name} вылечил вас`); }
        break;
      case 'pass':
        if (near < 8) msgBox(`Паспорт: ${m.name}`, String(m.text || '').slice(0, 400));
        break;
    }
  }

  act(to, a, n = 0, text = '') { this.send({ t: 'act', to, a, n, text }); }
  sendNow() { this.sendT = 1; }

  chat(k, text, ok) { this.send({ t: 'chat', k, text, ok }); }
  pay(id, sum) { this.send({ t: 'pay', id, sum }); }
  event(e) { this.send({ t: 'ev', e }); }
  close() { this.connected = false; try { this.ws?.close(); } catch {} }
}
