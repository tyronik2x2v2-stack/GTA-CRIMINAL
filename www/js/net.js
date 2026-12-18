// Сетевой мультиплеер через WebSocket (сервер в папке /server).
import { G, angleLerp } from './state.js';
import { Ped, Vehicle } from './entities.js';
import { chat } from './chat.js';
import { notify } from './ui.js';
import { sfx } from './audio.js';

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
        this.ws = new WebSocket(this.url);
      } catch {
        finish(false);
        return;
      }
      const to = setTimeout(() => { finish(false); try { this.ws.close(); } catch {} }, 5000);
      this.ws.onopen = () => {
        this.ws.send(JSON.stringify({ t: 'join', name: profile.name, skin: profile.skin, level: profile.level }));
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
    const ped = new Ped(p.skin || 0, { kind: 'remote', name: p.name, id: p.id });
    ped.x = ped.tx = p.x || 0; ped.z = ped.tz = p.z || 0; ped.tr = 0;
    G.remotes.set(p.id, ped);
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
      v: v ? { m: v.model, c: v.color, ry: +v.ry.toFixed(2), sp: +v.speed.toFixed(1) } : null,
    });
  }

  chat(k, text, ok) { this.send({ t: 'chat', k, text, ok }); }
  pay(id, sum) { this.send({ t: 'pay', id, sum }); }
  event(e) { this.send({ t: 'ev', e }); }
  close() { this.connected = false; try { this.ws?.close(); } catch {} }
}
