// Сетевой мультиплеер через WebSocket (сервер в папке /server).
import { G, angleLerp, VERSION, fmtMoney } from './state.js';
import { Ped, Vehicle } from './entities.js';
import { chat } from './chat.js';
import { notify, msgBox, confirmBox } from './ui.js';
import { showPacked, askShowDocs } from './docs.js';
import { FACTIONS } from './factions.js';

const VIP_TAG = ['', '★VIP', '★GOLD VIP', '★PLATINUM'];
const tagSub = (r) => [r.nb ? 'новичок' : '', r.mt ? 'наставник' : '', r.fm ? `[${r.fm[0]}]` : '', VIP_TAG[r.vip] || '', r.f ? FACTIONS[r.f]?.tag : '', r.w ? '★'.repeat(r.w) : ''].filter(Boolean).join(' ');
import { sfx } from './audio.js';
import { isLaw } from './factions.js';
import { RelaySocket } from './relay.js';
import { onTerrNet } from './territory.js';
import { parseTune, tuneStr } from './tunes.js';
import { netPose, setNetPose, hurtBy } from './fight.js';
import { stepNetJump } from './jump.js';
import './holiday.js';
import './newbie.js';
import './fun.js';
import './friends.js';
import { Resume } from './resume.js';
import { LOST_TEXT, rememberLost } from './connlost.js';

const QUIET = 6; // проверок по 2 секунды: сервер шлёт положения игроков 10 раз в секунду, 12 секунд тишины — связи нет
// ответы, после которых изменение уже записано в профиле на сервере
const TIED = (m) => ['don', 'city', 'cars', 'market', 'fam', 'ny', 'inv', 'nb', 'fun', 'fr', 'mt', 'bank'].includes(m.t) || (m.t === 'house' && m.ok) || (m.t === 'adm' && m.a !== 'money');
const NEED = { cars: 1, buyhouse: 1, sellhouse: 1, terr: 1, cmd: 1, pay: 1, report: 1 }; // без связи не выполнить: об этом надо сказать

export class Net {
  constructor(url) {
    this.url = url;
    this.ws = null;
    this.sendT = 0;
    this.connected = false;
    this.reauth = null;
    this.reconnecting = false;
    this.accountRequests = new Map();
    this.accountRequestSeq = 0;
    this.socketSeq = 0;
    this.reconnectTimer = null;
    this.reconnectAttempts = 0;
    this.reconnectDisabled = false;
    this.onForcedExit = null;
    this.kicked = false;
    this.checking = false;
    this.badChecks = 0;
    this.resume = new Resume(url);
  }
  // сервер есть, но связь с ним сейчас потеряна
  get down() { return !!this.isServer && !this.connected; }
  // сделки, которые проводит сервер: без связи не начинаем
  offline() { if (!this.down) return false; notify('Нет связи с сервером. Повторите, когда она вернётся', 'err', 3500); return true; }

  // Вход/регистрация на сервере с аккаунтами (до загрузки мира). Сообщения копятся до start().
  auth(mode, name, pass, profile, extra = {}) {
    this.isServer = true;
    if (!extra.reconnect) {
      this.reauth = { name, pass, profile, token: extra.token || null };
      this.reconnectDisabled = false;
      this.reconnectAttempts = 0;
    }
    this.queue = [];
    const socketSeq = ++this.socketSeq;
    return new Promise((resolve) => {
      let done = false;
      let accepted = false;
      let rejected = false;
      let timer = null, watch = null, quiet = 0;
      const finish = (result) => {
        if (done) return;
        done = true;
        if (timer) clearTimeout(timer);
        resolve(result);
      };
      let socket;
      try {
        socket = new WebSocket(this.url);
        this.ws = socket; socket.binaryType = 'arraybuffer';
      } catch {
        finish({ ok: false, error: 'Не удалось подключиться к серверу' });
        return;
      }
      const isCurrent = () => this.ws === socket && this.socketSeq === socketSeq;
      timer = setTimeout(() => {
        finish({ ok: false, error: 'Сервер не отвечает. Бесплатный сервер может просыпаться до минуты — попробуйте ещё раз.' });
        try { socket.close(); } catch {}
      }, extra.reconnect ? 12000 : 60000);

      socket.onopen = () => {
        if (!isCurrent()) return;
        try {
          socket.send(JSON.stringify({ t: 'auth', mode, name, pass, profile, v: VERSION, ...extra }));
        } catch {
          finish({ ok: false, error: 'Не удалось отправить запрос авторизации.' });
        }
      };
      socket.onmessage = (event) => {
        if (!isCurrent()) return; quiet = 0;
        if (typeof event.data !== 'string') { if (accepted) G.voice?.onFrame(event.data); return; } // голос
        let message;
        try { message = JSON.parse(event.data); } catch { return; }
        if (message.t === 'authfail') {
          rejected = true;
          finish({
            ok: false,
            error: message.error,
            update: message.update,
            relogin: message.relogin,
            authRejected: message.error !== 'Сервер заполнен',
          });
          try { socket.close(); } catch {}
          return;
        }
        if (message.t === 'welcome') {
          accepted = true;
          this.connected = true;
          this.welcome = message;
          if (this.reauth && message.token) this.reauth.token = message.token;
          this.reconnectAttempts = 0;
          this.keepAwake();
          watch = setInterval(() => { if (!isCurrent() || !this.connected) clearInterval(watch); else if (++quiet >= QUIET) { this.socketSeq++; try { socket.close(); } catch {} gone({ code: 1006 }); } }, 2000);
          this.rejoin(message, extra.reconnect && G.profile);
          G.playerId = message.id;
          G.admin = message.admin || 0;
          G.ruWorld = !!message.ru; // сервер «Русская зима»: своя карта и вечная зима
          G.leader = message.leader || null;
          finish({ ok: true, profile: message.profile, token: message.token });
          return;
        }
        if (this.queue) this.queue.push(message);
        else this.handle(message);
      };
      // Поздний onclose старого WebSocket не должен сбрасывать новую сессию.
      socket.onclose = (event) => { finish({ ok: false, error: 'Сервер закрыл соединение', closeCode: event.code }); if (isCurrent()) gone(event); };
      const gone = (event) => {
        clearInterval(watch);
        this.connected = false;
        clearInterval(this.awakeH);

        if ([4000, 4001, 4002].includes(event.code)) {
          this.reauth = null;
          this.reconnecting = false;
          this.reconnectDisabled = true;
          if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
          this.reconnectTimer = null;
          for (const id of [...G.remotes.keys()]) this.removeRemote(id);
          G.online = false;
          const reason = event.code === 4000
            ? 'Вас исключил администратор. Возвращаемся в лобби.'
            : event.code === 4001
              ? 'Пароль аккаунта изменён. Войдите заново.'
              : 'Аккаунт открыт на другом устройстве. Сеанс завершён.';
          this.onForcedExit?.({ code: event.code, message: reason });
          return;
        }

        if (!rejected && (accepted || extra.reconnect) && this.reauth && !this.reconnectDisabled) {
          this.kickToLobby('связь с сервером пропала');
        }
      };
      socket.onerror = () => {
        if (isCurrent()) finish({ ok: false, error: 'Сервер недоступен' });
      };
    });
  }

  // Связь пропала или игра так залагала, что сервер перестал отвечать: игрока возвращает в лобби,
  // а там его встречает окно «У вас пропало соединение с сервером. Подключаемся к серверу…».
  kickToLobby(why) {
    if (this.kicked) return;
    this.kicked = true;
    try { G.gp?.save(); } catch {}
    try { if (this.reauth && G.profile) this.resume.store(G.profile); } catch {} // сделанное без связи не пропадёт
    for (const id of [...G.remotes.keys()]) this.removeRemote(id);
    G.online = false;
    this.connected = false;
    clearInterval(this.awakeH);
    if (G.gp) this.onForcedExit?.({ code: 1006, message: LOST_TEXT, lost: true, why });
  }

  // проверка «связь живая?» — когда браузер сказал, что интернет пропал, или когда игра залагала.
  // Одна неудачная проверка — ещё не беда: на слабой сети ответ может просто задержаться, поэтому
  // выкидываем только после двух проверок подряд, иначе игрока начнёт выбрасывать в лобби на ровном месте.
  async checkAlive(again = true) {
    if (this.checking || this.kicked) return;
    this.checking = true;
    let bad = '';
    try {
      if (!this.connected || !this.ws || this.ws.readyState !== 1) bad = 'нет соединения';
      else {
        let http;
        try { const u = new URL(this.url); http = (u.protocol === 'wss:' ? 'https://' : 'http://') + u.host + '/status'; } catch { return; }
        const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 8000);
        try { const r = await fetch(http, { signal: ctl.signal, cache: 'no-store' }); if (!r.ok) bad = 'сервер не отвечает'; }
        catch { bad = 'сервер не отвечает'; }
        finally { clearTimeout(t); }
      }
    } finally { this.checking = false; }
    if (!bad) { this.badChecks = 0; return; }
    if (++this.badChecks >= 2 || !again) { this.kickToLobby(bad); return; }
    setTimeout(() => this.checkAlive(false), 1500);
  }

  scheduleReconnect() {
    if (this.reconnecting || !this.reauth || this.reconnectDisabled) return;
    this.reconnecting = true;

    const attempt = async () => {
      this.reconnectTimer = null;
      if (!this.reconnecting || this.connected || !this.reauth || this.reconnectDisabled) return;

      const credentials = { ...this.reauth };
      const result = await this.auth(
        credentials.token ? 'token' : 'login',
        credentials.name,
        credentials.pass,
        credentials.profile,
        { token: credentials.token || undefined, reconnect: true },
      );

      if (result.ok) {
        for (const id of [...G.remotes.keys()]) this.removeRemote(id);
        if (G.profile && result.profile) Object.assign(G.profile, result.profile);
        this.start();
        G.online = true;
        G.net = this;
        this.reconnecting = false;
        this.reconnectAttempts = 0;
        chat.info('Соединение с сервером восстановлено' + (this.kept ? ', сделанное без связи сохранено' : ''));
        G.gp?.save();
        return;
      }

      if (result.authRejected || result.relogin || result.update) {
        this.reconnecting = false;
        this.reconnectDisabled = true;
        this.reauth = null;
        chat.err(result.error || 'Сетевой сеанс завершён.');
        this.onForcedExit?.({
          code: result.update ? 4001 : 4002,
          message: result.error || 'Сеанс завершён. Возвращаемся в лобби.',
        });
        return;
      }

      if (!this.reconnecting || this.reconnectDisabled || !this.reauth) return;
      this.reconnectAttempts++;
      const delay = Math.min(15000, 1200 * Math.pow(1.55, Math.min(this.reconnectAttempts, 7)));
      if (result.error) chat.info('Связь пока недоступна. Повторяем подключение…');
      this.reconnectTimer = setTimeout(attempt, delay);
    };

    this.reconnectTimer = setTimeout(attempt, 1200);
  }

  // мир загружен: показать игроков и обработать накопившиеся сообщения
  start() {
    this.watchConnection();
    G.playerId = this.welcome.id;
    G.don?.set(this.welcome.don); if (G.don?.s && G.gp) G.don.cars(G.profile.cars); if (G.gp) { G.biz?.set(this.welcome.city); G.market?.set(this.welcome.news); G.bankSrv = this.welcome.bk || null; G.fam?.set(this.welcome.news); G.voice?.set(this.welcome.vox); G.holiday?.set(this.welcome.ny); G.nb?.set(this.welcome.nb); G.fun?.set(this.welcome.fun); G.pals?.set(this.welcome.fr); G.mentor?.set(this.welcome.mt); G.bag?.set(this.welcome.things); }
    for (const p of this.welcome.players) this.addRemote(p);
    if (G.gp) G.gp.houseOwners = { ...(this.welcome.houses || {}) };
    const q = this.queue || [];
    this.queue = null;
    for (const m of q) this.handle(m);
    const r = this.kept;
    if (r?.gain && !this.reconnecting) chat.info(`Сделанное без связи сохранено: ${r.gain > 0 ? '+' : '−'}${fmtMoney(Math.abs(r.gain))}`);
    if (r && G.gp) G.gp.saveT = 10; // доложить серверу, не дожидаясь обычного автосохранения
    if (r?.lost) chat.err(`Без связи сервер засчитывает не больше ${fmtMoney(this.welcome.room ?? 21000)}: ${fmtMoney(r.lost)} не зачислено`);
    if (r?.back) chat.money(`Перевод не дошёл из-за обрыва связи: ${fmtMoney(r.back)} вернулись на счёт`);
    if (G.admin) chat.addLine(`Вы вошли как администратор ${G.admin} уровня. Команды: /ahelp`, '#ffa8a8');
  }

  // профиль с сервера плюс то, чего он ещё не получил: из игры или, если её закрыли без связи, из памяти устройства
  rejoin(m, live) {
    const s = m.profile, l = live || this.resume.load(s), r = l && this.resume.join(s, l, { owned: !!m.don, room: m.room });
    this.resume.base(s); this.kept = r || null; if (r) m.profile = r.profile;
  }

  save(profile) {
    const on = this.connected && this.ws.readyState === 1; if (on && this.isServer) this.resume.stamp(profile);
    this.send({ t: 'save', p: profile });
    if (this.isServer && this.reauth && (!on || document.hidden)) this.resume.store(profile); // игру могут закрыть, пока сервер этого не получил
  }
  cmd(c, args) { this.send({ t: 'cmd', c, a: args }); }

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
      const to = setTimeout(() => { finish(false); try { this.ws.close(); } catch {} }, this.url.startsWith('relay:') ? 20000 : 60000);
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

  // бесплатный Render засыпает без HTTP-запросов — во время игры раз в 4 минуты дёргаем /status
  // интернет выключили — сразу в лобби с окном; связь вернулась — окно в лобби повторит попытку само
  watchConnection() {
    if (this.watching) return;
    this.watching = true;
    addEventListener('offline', () => this.kickToLobby('интернет пропал'));
    addEventListener('online', () => { if (!this.connected && !this.kicked) this.checkAlive(); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden && this.connected) this.checkAlive(); });
  }

  keepAwake() {
    clearInterval(this.awakeH);
    let http;
    try { const u = new URL(this.url); http = (u.protocol === 'wss:' ? 'https://' : 'http://') + u.host + '/status'; } catch { return; }
    this.awakeH = setInterval(() => { if (this.connected) fetch(http, { cache: 'no-store' }).catch(() => {}); }, 240000);
  }

  send(o) {
    if (this.connected && this.ws.readyState === 1) this.ws.send(JSON.stringify(o));
    else if (NEED[o.t]) this.offline();
  }

  accountRequest(action, data = {}) {
    if (!this.connected || !this.ws || this.ws.readyState !== 1) return Promise.resolve({ ok: false, error: 'Нет соединения с сервером.' });
    const id = String(++this.accountRequestSeq) + '-' + Date.now();
    return new Promise((resolve) => {
      const timer = setTimeout(() => { this.accountRequests.delete(id); resolve({ ok: false, error: 'Сервер не ответил. Попробуйте ещё раз.' }); }, 30000);
      this.accountRequests.set(id, { resolve, timer });
      this.send({ t: 'account', a: action, id, ...data });
    });
  }

  addRemote(p) {
    if (p.id === G.playerId || G.remotes.has(p.id)) return;
    const ped = new Ped(p.skin || 0, { kind: 'remote', name: p.name, id: p.id });
    ped.x = ped.tx = p.x || 0; ped.z = ped.tz = p.z || 0; ped.tr = 0;
    ped.f = p.f || ''; ped.wanted = ped.w = p.w || 0;
    ped.nb = p.nb || 0; ped.mt = p.mt || 0; ped.vip = p.vip || 0; ped.fm = p.fm; ped.setThings(p.on);
    this.retag(ped);
    G.remotes.set(p.id, ped);
  }

  retag(r) {
    r.setTag(r.name, r.f ? FACTIONS[r.f]?.color || '#fff' : '#ffffff', tagSub(r));
  }

  removeRemote(id) {
    const r = G.remotes.get(id);
    if (!r) return;
    if (r.vehicle && r.vehicleSeat > 0) r.vehicle.passengers?.delete(r.vehicleSeat);
    if (r.car) {
      const car = r.car;
      if (G.player.vehicle === car && (G.player.vehicleSeat || 0) > 0) { G.gp?.exitVehicle(true); notify('Водитель отключился — вы вышли из автомобиля', 'err'); }
      for (const q of G.remotes.values()) if (q !== r && q.vehicle === car) { q.vehicle = null; q.vehicleSeat = null; q.x = car.x; q.z = car.z; q.tx = car.x; q.tz = car.z; }
      car.dispose();
    }
    r.vehicle = null; r.vehicleSeat = null;
    r.dispose(); G.remotes.delete(id);
  }

  handle(m) {
    if (m.t === 'account_result') {
      const pending = this.accountRequests.get(String(m.id || ''));
      if (pending) { clearTimeout(pending.timer); this.accountRequests.delete(String(m.id)); pending.resolve(m); }
      return;
    }
    if (!this.tying && this.isServer && G.profile && TIED(m)) {
      this.tying = true;
      try { this.resume.tied(G.profile, () => this.handle(m), m.a === 'money_set'); } finally { this.tying = false; }
      return;
    }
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
      case 'st': {
        const list = Array.isArray(m.list) ? m.list : [];
        // Сбрасываем сетевые места, но сохраняем NPC-пассажиров локальных заданий.
        for (const car of G.vehicles) if (car.networkDriverId) {
          for (const [seat, occupant] of car.passengers) if (occupant === G.player || occupant?.kind === 'remote') car.passengers.delete(seat);
        }
        if (G.player.vehicle && (G.player.vehicleSeat || 0) > 0) G.player.vehicle.passengers.set(G.player.vehicleSeat, G.player);
        for (const s of list) {
          if (s.id === G.playerId) continue;
          const r = G.remotes.get(s.id);
          if (!r) continue;
          r.map = s.mp || 'v'; r.ty = s.y; // на какой карте игрок и на какой высоте
          r.tx = s.x; r.tz = s.z; r.tr = s.ry; r.speed = s.s; setNetPose(r, s.a || 'walk');
          r.wp = s.wp || ''; r.int = s.i || '';
          if (s.k != null && s.k !== r.skin) r.setSkin(s.k);
          if ((s.f ?? r.f) !== r.f || (s.w ?? r.w) !== r.w) { r.f = s.f ?? r.f; r.w = r.wanted = s.w ?? r.w; this.retag(r); }
          if (!s.v) {
            if (r.car) r.car.dispose();
            r.car = null; r.vehicle = null; r.vehicleSeat = null;
            continue;
          }
          const seat = Number(s.v.seat) || 0;
          if (seat === 0) {
            if (!r.car || r.car.model !== s.v.m) {
              if (r.car) r.car.dispose();
              r.car = new Vehicle(s.v.m, s.v.c, s.x, s.z, s.v.ry, { kind: 'remote', y: s.y, tn: s.v.tn && parseTune(s.v.tn), pl: s.v.pl });
            } else if ((s.v.tn || '') !== tuneStr(r.car.tn) || (s.v.pl || '') !== r.car.pl || s.v.c !== r.car.color) r.car.setTune(s.v.tn && parseTune(s.v.tn), s.v.pl, s.v.c);
            r.car.networkDriverId = Number(s.v.d) || s.id;
            r.car.driver = r; r.car.locked = !!s.v.lk;
            r.car.tx = s.x; r.car.tz = s.z; r.car.tr = s.v.ry; r.car.speed = s.v.sp || 0; r.car.emergency = !!s.v.em; r.car.networkBlockedSeats = Number(s.v.occ) || 0;
            r.car.pose = Array.isArray(s.v.tl) && s.v.tl.length === 3 && s.v.tl.every(Number.isFinite) ? { y: s.v.tl[0], p: s.v.tl[1], r: s.v.tl[2] } : null; // высота и наклон кузова
            if (typeof s.v.dg === 'string') r.car.dmg?.importNet(s.v.dg);
            r.vehicle = r.car; r.vehicleSeat = 0;
          } else {
            if (r.car) r.car.dispose();
            r.car = null; r.vehicle = null; r.vehicleSeat = seat;
          }
        }
        for (const s of list) {
          if (!s.v || (Number(s.v.seat) || 0) === 0) continue;
          const r = G.remotes.get(s.id);
          if (!r) continue;
          const driverId = Number(s.v.d), seat = Number(s.v.seat);
          const car = driverId === G.playerId
            ? ((G.player.vehicleSeat || 0) === 0 ? G.player.vehicle : null)
            : G.remotes.get(driverId)?.car;
          if (car && car.model === s.v.m) { r.vehicle = car; r.vehicleSeat = seat; car.passengers.set(seat, r); }
        }
        break;
      }
      case 'chat': {
        const r = G.remotes.get(m.id);
        const ped = r || { x: m.x, z: m.z };
        if (m.k === 'say') chat.say(m.name, m.id, m.text, ped);
        else if (m.k === 'shout') chat.shout(m.name, m.id, m.text, ped);
        else if (m.k === 'me') chat.me(m.name, m.text, ped);
        else if (m.k === 'do') chat.doo(m.name, m.text, ped);
        else if (m.k === 'try') chat.tryy(m.name, m.text, m.ok, ped);
        else if (m.k === 'roll') { const [n, of] = String(m.text).split('/'); chat.roll(m.name, Number(n) || 0, Number(of) || 100, ped); }
        else if (m.k === 'ooc') chat.ooc(m.name, m.id, m.text);
        else if (m.k === 'ad') chat.ad(m.name, m.id, m.text);
        else if (m.k === 'vip') chat.addLine(`[${['', 'VIP', 'GOLD', 'PLATINUM'][m.l] || 'VIP'}] ${m.name}[${m.id}]: ${m.text}`, ['', '#c9d3dd', '#ffc42e', '#7fe3ff'][m.l] || '#ffc42e');
        else if (m.k === 'w' || m.k === 'todo' || m.k === 'dep') G.rp?.onChat(m);
        else if (m.k === 'fac') {
          const F = FACTIONS[G.profile.faction];
          if (F) chat.addLine(`${F.gang ? '[F]' : '[R]'} ${m.name}[${m.id}]: ${m.text}`, F.gang ? F.color : '#8da2fb');
        }
        break;
      }
      case 'svcask': G.svc?.asked(m); break;
      case 'svcdone': G.svc?.done(m); break;
      case 'svcno': G.svc?.refused(m); break;
      case 'paid':
        G.profile.cash += m.sum;
        sfx.money();
        chat.money(`${m.name}[${m.from}] передал вам $${m.sum}`);
        notify(`+$${m.sum} от ${m.name}`, 'ok');
        G.gp?.save();
        break;
      case 'sys':
        if (m.color) chat.addLine(m.text, m.color); else chat.admin(m.text);
        break;
      case 'adm': this.handleAdmin(m); break;
      case 'house':
        if (m.ok) G.gp?.houseBought(m);
        else if (m.fail) { notify(m.fail, 'err'); if (m.owner) G.gp.houseOwners[m.id] = m.owner; }
        else if (m.owner) G.gp.houseOwners[m.id] = m.owner;
        else { delete G.gp.houseOwners[m.id]; G.gp.houseSold(m.id); }
        break;
      case 'don': G.don?.onNet(m); break;
      case 'city': G.biz?.onNet(m); break;
      case 'bank': {
        const s = G.bankSrv ||= {};
        for (const k of ['dep', 'prin', 'left', 'debt', 'limit']) if (m[k] !== undefined) s[k] = m[k];
        if (m.depInt) chat.info(`[Банк] Проценты по депозиту: +${fmtMoney(m.depInt)}. Депозит: ${fmtMoney(s.dep || 0)}${s.left ? ` · осталось ${s.left} PayDay` : ''}`);
        if (m.crInt) chat.info(`[Банк] Проценты по кредиту: ${fmtMoney(m.crInt)} к долгу. Долг: ${fmtMoney(s.debt || 0)}`);
        if (m.wantUp) G.crime?.commit('долг в банке', m.wanted || 1, { set: true });
        if (m.err) notify(m.err, 'err');
        else if (m.ok) { notify(m.ok, 'ok'); chat.info(`[Банк] ${m.ok}`); }
        if (m.bank !== undefined && G.profile) { G.profile.bank = m.bank; if (m.cash !== undefined) G.profile.cash = m.cash; }
        if (G.bank?.root) G.bank.repaint();
        break;
      }
      case 'cars': G.don?.onCars(m); break;
      case 'market': G.market?.onNet(m); break;
      case 'inv': G.bag?.onNet(m); break;
      case 'fam': G.fam?.onNet(m); break;
      case 'ny': G.holiday?.onNet(m); break;
      case 'nb': G.nb?.onNet(m); break;
      case 'fun': G.fun?.onNet(m); break;
      case 'fr': G.pals?.onNet(m); break;
      case 'mt': G.mentor?.onNet(m); break;
      case 'look': { const r = G.remotes.get(m.id); if (r) { r.setThings(m.on); if ((r.nb || 0) !== (m.nb || 0) || (r.mt || 0) !== (m.mt || 0) || (r.vip || 0) !== (m.vip || 0) || r.fm?.join() !== m.fm?.join()) { r.nb = m.nb || 0; r.mt = m.mt || 0; r.vip = m.vip || 0; r.fm = m.fm; this.retag(r); } } break; }
      case 'nick': { G.biz?.renamed(m.old, m.name); const r = G.remotes.get(m.id); if (r) { r.name = m.name; this.retag(r); } if (m.id !== G.playerId) chat.info(`${m.old} сменил ник на ${m.name}`); break; }
      case 'act': this.handleAct(m); break;
      case 'duel': G.duel?.onNet(m); break;
      case 'gun': G.weapons?.onNet(m); break;
      case 'terr': onTerrNet(m); break; // территории банд
      case 'world': G.serverWorld = { mins: m.mins | 0, w: m.w, x2: m.x2 ? 1 : 0, at: Date.now() }; break; // общее время, погода и выходные ×2 от сервера
      case 'payday': G.gp?.paydayNow(); break; // общий PayDay от владельца: выплата сейчас, расписание не трогаем
      case 'taxi': G.taxi?.onNet(m); break; // заказы такси от других игроков
      case 'ev':
        if (m.e === 'horn') { const r = G.remotes.get(m.id); if (r && Math.hypot(r.x - G.player.x, r.z - G.player.z) < 80) { const v = r.car || r.vehicle; sfx.horn(v?.spec ? v : null, { x: r.x, y: r.y ?? G.player.y, z: r.z }); } }
        break;
      case 'seatfail':
        if (G.player.vehicle && (G.player.vehicleSeat || 0) > 0) { G.gp?.exitVehicle(true); notify(m.reason || 'Не удалось занять пассажирское место', 'err'); }
        break;
    }
  }

  update(dt) {
    // интерполяция удалённых игроков
    const k = Math.min(1, dt * 10);
    for (const r of G.remotes.values()) {
      r.x += (r.tx - r.x) * k; r.z += (r.tz - r.z) * k;
      r.ry = angleLerp(r.ry, r.tr, k);
      if (G.world.gta && Number.isFinite(r.ty)) for (const q of [r, r.car]) if (q && r.ty > -200 && Math.abs(q.y - r.ty) > 2.5) { q.hintY = r.ty; q._sx = null; }
      if (r.car) {
        const c = r.car;
        c.x += (c.tx - c.x) * k; c.z += (c.tz - c.z) * k;
        c.ry = angleLerp(c.ry, c.tr, k);
        c.wheelRot = (c.wheelRot + c.speed * Math.min(dt, 1 / 30) / 0.72) % (Math.PI * 2);
        c.sync(dt);
      }
      r.sync(dt); stepNetJump(r, dt);
      if (r.map && r.map !== (G.world.gta ? 'sa' : 'v')) { r.group.visible = false; if (r.car) r.car.group.visible = false; } else if (r.car) r.car.group.visible = true;
    }
    if (!this.connected) return;
    this.sendT += dt;
    if (this.sendT < 0.1) return;
    this.sendT = 0;
    const pl = G.player;
    const v = pl.vehicle;
    this.send({
      t: 'st', mp: G.world.gta ? 'sa' : undefined, x: +pl.x.toFixed(2), y: +pl.y.toFixed(2), z: +pl.z.toFixed(2), ry: +pl.ry.toFixed(2), s: +pl.speed.toFixed(1), a: netPose(pl),
      k: G.profile.skin, f: G.profile.faction || '', w: G.crime?.wanted || 0,
      wp: (!v && G.weapons?.cur) || '', h: Math.round(G.profile.health), i: G.interior?.id || undefined,
      v: v ? { m: v.model, c: v.color, ci: v.rec?.id, ry: +v.ry.toFixed(2), sp: +v.speed.toFixed(1), em: !!v.emergency, lk: !!v.locked, d: (pl.vehicleSeat || 0) === 0 ? G.playerId : (v.networkDriverId || v.driver?.id), seat: pl.vehicleSeat || 0, occ: [...v.passengers].reduce((mask, [seat, occupant]) => occupant?.kind === 'npc' ? (mask | (1 << seat)) : mask, 0), ...(((pl.vehicleSeat || 0) === 0 && v.driver === pl) ? { ...this.dmgField(v), tl: v.rig && Number.isFinite(v.y) ? [+v.y.toFixed(2), +(v.pitch || 0).toFixed(2), +(v.roll || 0).toFixed(2)] : undefined } : {}) } : null,
    });
  }

  dmgField(v) {
    const d = v.dmg?.exportNet();
    if (!d) return {};
    const now = performance.now();
    if (d === this.lastDmg && now - (this.lastDmgT || 0) < 3000) return {};
    this.lastDmg = d; this.lastDmgT = now;
    return { dg: d };
  }

  handleAct(m) {
    const pl = G.player;
    const from = G.remotes.get(m.from);
    const near = from ? Math.hypot(from.x - pl.x, from.z - pl.z) : 999;
    if (G.rp?.onAct(m, near)) return;
    switch (m.a) {
      case 'hit':
        if (near < 4) { pl.hurt(Math.min(35, Number(m.n) || 10), `Вас ударил ${m.name}`); sfx.punch?.(); hurtBy(pl, from); }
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
        if (near < 8 && !showPacked(String(m.text || ''), m.name, 'pass')) msgBox(`Паспорт: ${m.name}`, String(m.text || '').slice(0, 400));
        break;
      case 'lic':
        if (near < 8 && !showPacked(String(m.text || ''), m.name, 'lic')) msgBox(`Лицензии: ${m.name}`, String(m.text || '').slice(0, 400));
        break;
      case 'askpass': // полицейский просит показать документы
        if (near < 12) askShowDocs(m.name);
        break;
    }
  }

  // команды администратора и лидера (выполняет сервер)
  handleAdmin(m) {
    const p = G.profile, pl = G.player, gp = G.gp;
    switch (m.a) {
      case 'tp': if (pl.vehicle) gp.exitVehicle(true); pl.x = Number(m.x) || 0; pl.z = Number(m.z) || 0; if (Number.isFinite(m.y) && m.y > -200) pl.hintY = m.y; pl._sx = null; break;
      case 'toroad': { const s = gp.roadSpotNear(pl.x, pl.z); if (s) { if (pl.vehicle) gp.exitVehicle(true); pl.x = s.x; pl.z = s.z; if (Number.isFinite(s.y)) pl.hintY = s.y; pl._sx = null; notify(m.by && m.by !== p.name ? `Администратор ${m.by} поставил вас на дорогу` : 'Вы на дороге', 'info'); } else notify('Не нашлось дороги рядом', 'err'); break; }
      case 'hp': p.health = Number(m.hp); break;
      case 'money': gp.addMoney(Number(m.sum) || 0, 'от администрации'); gp.save(); break;
      case 'money_set': p.cash = Number(m.cash) || 0; p.bank = Number(m.bank) || 0; chat.err('Сервер отклонил изменение денег'); break;
      case 'level': p.level = Number(m.level) || 1; p.exp = 0; break;
      case 'skin': p.skin = Number(m.skin) || 0; pl.setSkin(p.skin); break;
      case 'admin': G.admin = Number(m.level) || 0; break;
      case 'freeze': pl.busy = m.on ? 1e9 : 0; notify(m.on ? 'Вас заморозил администратор' : 'Вы разморожены', 'info'); break;
      case 'slap': pl.vy = 9; p.health = Math.max(1, p.health - 5); break;
      case 'jail':
        if (m.sec > 0) { G.police?.toJail(m.sec); if (G.police) G.police.adminJail = true; }
        else if (G.police) { G.police.jailT = 0.01; }
        break;
      case 'faction': {
        const F = G.factions;
        if (!m.f) { if (p.faction) F.leave(); break; }
        if (p.faction && p.faction !== m.f) F.leave();
        if (p.faction !== m.f) { p.faction = m.f; p.frank = m.rank || 1; p.fexp = 0; p.duty = true; F.applyUniform(); }
        else p.frank = m.rank || p.frank;
        if (m.leader) G.leader = m.f;
        chat.sys(`Организация: ${FACTIONS[m.f]?.name} · ранг ${p.frank}${m.leader ? ' · лидер' : ''}`);
        gp.save();
        break;
      }
      case 'invite':
        confirmBox('Приглашение', `${m.from} приглашает вас в организацию «${FACTIONS[m.f]?.name}». Вступить?`, 'Вступить', 'Отказаться').then((ok) => ok && this.send({ t: 'accept', f: m.f }));
        break;
    }
  }

  act(to, a, n = 0, text = '') { this.send({ t: 'act', to, a, n, text }); }
  sendNow() { this.sendT = 1; }

  chat(k, text, ok) { this.send({ t: 'chat', k, text, ok }); }
  pay(id, sum) { this.send({ t: 'pay', id, sum }); }
  event(e) { this.send({ t: 'ev', e }); }
  taxi(c, o = {}) { this.send({ t: 'taxi', c, ...o }); }
  close() {
    this.reconnectDisabled = true;
    this.reconnecting = false;
    this.reauth = null;
    this.socketSeq++;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    clearInterval(this.awakeH);
    this.connected = false;
    try { this.ws?.close(); } catch {}
  }
}
