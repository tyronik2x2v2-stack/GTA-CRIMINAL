// Общий онлайн-сервер без своего хостинга: все клиенты встречаются в одной «комнате»
// публичного MQTT-брокера (MQTT 3.1.1 поверх WebSocket). RelaySocket повторяет API WebSocket
// и протокол server/server.js (join/welcome/st/chat/act/pay/ev/leave), поэтому net.js не меняется.

export const RELAY_BROKERS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
  'wss://test.mosquitto.org:8081/mqtt',
];
const ROOT = 'criminalrp/v2/';
const enc = new TextEncoder(), dec = new TextDecoder();
const num = (v, d = 0) => (Number.isFinite(v) ? v : d);
// высота, наклон вперёд и вбок у машины
const tilt = (a) => (Array.isArray(a) && a.length === 3 && a.every(Number.isFinite) ? [Math.max(-300, Math.min(2000, a[0])), Math.max(-3.2, Math.min(3.2, a[1])), Math.max(-3.2, Math.min(3.2, a[2]))] : undefined);
const clip = (t, n) => String(t ?? '').replace(/[\u0000-\u001f]/g, '').slice(0, n);
const FACS = ['', 'police', 'fbi', 'army', 'gov', 'news', 'fire', 'medic', 'mafia', 'gang_north', 'gang_south', 'gang_east'];
const fac = (v) => (FACS.includes(v) ? v : '');
const skinNum = (v) => Math.max(0, Math.min(63, Math.floor(num(v))));
const NAME_RE = /^[A-Z][a-z]{1,15}_[A-Z][a-z]{1,15}$/;

// ---------- минимальный MQTT 3.1.1 (QoS 0) ----------
const str = (s) => { const b = enc.encode(s); return [b.length >> 8, b.length & 255, ...b]; };
function packet(type, body) {
  const out = [type];
  let n = body.length;
  do { let d = n % 128; n = Math.floor(n / 128); if (n > 0) d |= 128; out.push(d); } while (n > 0);
  const a = new Uint8Array(out.length + body.length);
  a.set(out); a.set(body, out.length);
  return a;
}

class Mqtt {
  constructor(url, clientId, will) {
    this.buf = new Uint8Array(0);
    this.onmsg = null; this.onclose = null;
    this.ready = new Promise((res, rej) => {
      let ws;
      try { ws = new WebSocket(url, 'mqtt'); } catch (e) { rej(e); return; }
      this.ws = ws;
      ws.binaryType = 'arraybuffer';
      const to = setTimeout(() => { rej(new Error('timeout')); try { ws.close(); } catch {} }, 6000);
      ws.onopen = () => {
        const flags = 0x02 | (will ? 0x04 : 0);
        const body = [...str('MQTT'), 4, flags, 0, 60, ...str(clientId)];
        if (will) body.push(...str(will.topic), ...str(will.msg));
        ws.send(packet(0x10, body));
      };
      ws.onerror = () => { clearTimeout(to); rej(new Error('ws error')); };
      ws.onclose = () => { clearTimeout(to); clearInterval(this.ping); rej(new Error('closed')); this.onclose?.(); };
      ws.onmessage = (e) => {
        const d = new Uint8Array(e.data);
        const b = new Uint8Array(this.buf.length + d.length);
        b.set(this.buf); b.set(d, this.buf.length);
        this.buf = b;
        this.parse((type, body) => {
          if (type === 0x20) { clearTimeout(to); if (body[1] === 0) { this.ping = setInterval(() => this.raw(packet(0xc0, [])), 30000); res(); } else rej(new Error('refused')); }
          else if ((type & 0xf0) === 0x30) {
            const tl = (body[0] << 8) | body[1];
            const topic = dec.decode(body.subarray(2, 2 + tl));
            let off = 2 + tl;
            if (type & 0x06) off += 2; // QoS>0: id пакета
            this.onmsg?.(topic, dec.decode(body.subarray(off)));
          }
        });
      };
    });
  }

  parse(fn) {
    for (;;) {
      const b = this.buf;
      if (b.length < 2) return;
      let len = 0, mul = 1, i = 1, byte;
      do { if (i >= b.length) return; byte = b[i++]; len += (byte & 127) * mul; mul *= 128; } while (byte & 128);
      if (b.length < i + len) return;
      fn(b[0], b.subarray(i, i + len));
      this.buf = b.slice(i + len);
    }
  }

  raw(a) { if (this.ws?.readyState === 1) this.ws.send(a); }
  sub(topic) { this.raw(packet(0x82, [0, 1, ...str(topic), 0])); }
  pub(topic, obj) { this.raw(packet(0x30, [...str(topic), ...enc.encode(JSON.stringify(obj))])); }
  close() { this.raw(packet(0xe0, [])); clearInterval(this.ping); try { this.ws.close(); } catch {} }
}

async function connectAny(clientId, will) {
  const urls = [...new Set(globalThis.CRP_BROKERS || RELAY_BROKERS)];
  if (!urls.length) return null;
  let winner = null;
  const attempts = urls.map((url, index) => {
    const m = new Mqtt(url, clientId + '_' + index, will);
    return m.ready.then(() => {
      if (winner) { m.close(); return null; }
      winner = m;
      m.url = url;
      return m;
    }).catch(() => { try { m.ws?.close(); } catch {} return null; });
  });
  const result = await Promise.any(attempts.map((p) => p.then((m) => {
    if (!m) throw new Error('broker unavailable');
    return m;
  }))).catch(() => null);
  return result || winner;
}

// ---------- «сервер» на стороне клиента ----------
export class RelaySocket {
  constructor(room = 'main') {
    this.T = ROOT + room + '/';
    this.readyState = 0;
    this.peers = new Map(); // id -> {seen, p}
    this.id = 1000 + Math.floor(Math.random() * 8999);
    this.me = null;
    this.lastChat = 0;
    this.start();
  }

  async start() {
    const will = { topic: this.T + 'l', msg: JSON.stringify({ id: this.id }) };
    this.mq = await connectAny('crp' + this.id + '_' + Math.random().toString(36).slice(2, 8), will);
    if (!this.mq) { this.readyState = 3; this.onerror?.(); this.onclose?.(); return; }
    this.mq.onmsg = (t, s) => this.recv(t, s);
    this.mq.onclose = () => { if (this.readyState !== 3) { this.readyState = 3; clearInterval(this.tick); this.onclose?.(); } };
    this.mq.sub(this.T + '#');
    this.readyState = 1;
    this.onopen?.();
  }

  emit(o) { this.onmessage?.({ data: JSON.stringify(o) }); }

  send(raw) {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    const T = this.T;
    if (!this.me) {
      if (m.t !== 'join') return;
      const name = clip(m.name, 32);
      if (!NAME_RE.test(name)) { this.emit({ t: 'sys', text: 'Неверный ник' }); this.close(); return; }
      this.me = { name, skin: skinNum(m.skin), f: fac(m.f), w: num(m.w), x: 0, z: 0 };
      this.mq.pub(T + 'q', { id: this.id }); // «кто тут?» — все ответят своим состоянием
      // ждём ответов, затем «welcome» со списком игроков
      setTimeout(() => {
        if (this.readyState !== 1) return;
        if ([...this.peers.values()].some((q) => q.p.name.toLowerCase() === name.toLowerCase())) { this.emit({ t: 'sys', text: 'Игрок с таким ником уже в игре' }); this.close(); return; }
        this.welcomed = true;
        this.emit({ t: 'welcome', id: this.id, players: [...this.peers.values()].map((q) => q.p) });
        this.mq.pub(T + 'j', this.pubState());
        this.tick = setInterval(() => this.reap(), 2000);
      }, 1800);
      return;
    }
    switch (m.t) {
      case 'st': {
        const me = this.me;
        me.mp = m.mp === 'sa' ? 'sa' : undefined; me.y = num(m.y); me.x = num(m.x); me.z = num(m.z); me.ry = num(m.ry); me.s = num(m.s); me.a = clip(m.a, 10);
        if (m.k != null) me.skin = skinNum(m.k);
        if (m.f != null) me.f = fac(m.f);
        if (m.w != null) me.w = Math.max(0, Math.min(5, Math.floor(num(m.w))));
        me.i = clip(m.i, 24);
        me.v = m.v && typeof m.v === 'object' ? { m: clip(m.v.m, 10), c: clip(m.v.c, 9), ry: num(m.v.ry), sp: num(m.v.sp), em: !!m.v.em, lk: !!m.v.lk, d: Math.max(1, Math.floor(num(m.v.d, this.id))), seat: Math.max(0, Math.min(4, Math.floor(num(m.v.seat)))), occ: Math.max(0, Math.min(31, Math.floor(num(m.v.occ)))), dg: typeof m.v.dg === 'string' ? clip(m.v.dg, 900) : undefined, tl: tilt(m.v.tl) } : null;
        // 5 раз в секунду достаточно (интерполяция сглаживает)
        const now = performance.now();
        if (now - (this.lastSt || 0) < 190) return;
        this.lastSt = now;
        this.mq.pub(T + 's', this.pubState());
        break;
      }
      case 'chat': {
        const now = Date.now();
        if (now - this.lastChat < 600) return;
        this.lastChat = now;
        const text = clip(m.text, 120);
        if (text) this.mq.pub(T + 'c', { id: this.id, name: this.me.name, k: m.k, text, ok: !!m.ok, x: this.me.x, z: this.me.z, f: this.me.f });
        break;
      }
      case 'act': this.mq.pub(T + 'a', { to: num(m.to), from: this.id, name: this.me.name, f: this.me.f, a: m.a, n: num(m.n), text: clip(m.text, 400) }); break;
      case 'pay': this.mq.pub(T + 'p', { to: num(m.id), from: this.id, name: this.me.name, sum: Math.floor(num(m.sum)) }); break;
      case 'ev': this.mq.pub(T + 'e', { id: this.id, e: clip(m.e, 10) }); break;
      case 'duel': this.duelSend(m); break;
    }
  }

  // ---------- дуэли без сервера: каждый игрок сам ведёт свои HP ----------
  dsys(text) { this.emit({ t: 'sys', text, color: '#ff6b6b' }); }
  dpub(to, a, extra = {}) { this.mq.pub(this.T + 'd', { to, from: this.id, name: this.me.name, a, ...extra }); }
  duelSend(m) {
    const now = Date.now();
    if (m.a === 'invite') {
      const to = num(m.to), peer = this.peers.get(to);
      if (!peer || to === this.id) { this.dsys('Игрок не найден'); return; }
      if (this.duel) { this.dsys('Вы уже на дуэли'); return; }
      if (now - (this.lastDuelInv || 0) < 5000) { this.dsys('Подождите несколько секунд'); return; }
      this.lastDuelInv = now;
      this.duelOut = { to, until: now + 30000 };
      this.dpub(to, 'invite');
      this.emit({ t: 'sys', text: `Вы вызвали ${peer.p.name} на дуэль. Ждём ответа (30 сек)...`, color: '#ffa8a8' });
    } else if (m.a === 'accept' || m.a === 'decline') {
      const inv = this.duelInv;
      this.duelInv = null;
      const peer = inv && inv.until > now ? this.peers.get(inv.from) : null;
      if (!peer) { this.dsys('Приглашение устарело'); return; }
      this.dpub(inv.from, m.a);
      if (m.a === 'decline' || this.duel) return;
      this.duel = { opp: inv.from, name: peer.p.name, hp: 100, start: now + 3500, last: 0 };
      this.emit({ t: 'duel', a: 'start', opp: inv.from, name: peer.p.name, side: 1, hp: 100 });
    } else if (m.a === 'shot') {
      const d = this.duel;
      if (!d || now < d.start || now - d.last < 380) return;
      d.last = now;
      this.dpub(d.opp, 'shot', { hit: !!m.hit, head: !!m.head });
    } else if (m.a === 'leave') {
      const d = this.duel;
      if (!d) return;
      this.dpub(d.opp, 'leave');
      this.duelFinish(false, 'вы сдались');
    }
  }
  duelFinish(win, why) {
    const d = this.duel;
    if (!d) return;
    this.duel = null;
    const me = this.me.name;
    this.emit({ t: 'duel', a: 'end', win, winner: win ? me : d.name, loser: win ? d.name : me, why });
  }
  duelRecv(m) {
    const from = num(m.from), peer = this.peers.get(from);
    if (num(m.to) !== this.id || !peer) return;
    const now = Date.now(), d = this.duel;
    switch (m.a) {
      case 'invite':
        if (this.duel) return;
        this.duelInv = { from, until: now + 30000 };
        this.emit({ t: 'duel', a: 'invite', from, name: peer.p.name });
        break;
      case 'accept':
        if (!this.duelOut || this.duelOut.to !== from || this.duelOut.until < now || this.duel) return;
        this.duelOut = null;
        this.duel = { opp: from, name: peer.p.name, hp: 100, start: now + 3500, last: 0 };
        this.emit({ t: 'duel', a: 'start', opp: from, name: peer.p.name, side: 0, hp: 100 });
        break;
      case 'decline':
        if (this.duelOut?.to === from) { this.duelOut = null; this.emit({ t: 'sys', text: `${peer.p.name} отказался от дуэли`, color: '#ffa8a8' }); }
        break;
      case 'shot': {
        if (!d || d.opp !== from || now < d.start - 500) return;
        this.emit({ t: 'duel', a: 'fire', from });
        if (!m.hit) return;
        const dmg = m.head ? 45 : 18 + Math.floor(Math.random() * 10);
        d.hp = Math.max(0, d.hp - dmg);
        this.emit({ t: 'duel', a: 'hurt', hp: d.hp, dmg, from });
        this.dpub(from, 'hitok', { hp: d.hp, dmg, head: !!m.head });
        if (d.hp <= 0) { this.dpub(from, 'won'); this.duelFinish(false, 'победа соперника'); }
        break;
      }
      case 'hitok':
        if (d && d.opp === from) this.emit({ t: 'duel', a: 'hitok', hp: Math.max(0, Math.min(100, num(m.hp))), dmg: num(m.dmg), head: !!m.head });
        break;
      case 'won':
        if (d && d.opp === from) this.duelFinish(true, 'победа');
        break;
      case 'leave':
        if (d && d.opp === from) this.duelFinish(true, 'соперник сдался');
        break;
    }
  }

  pubState() {
    const m = this.me;
    return { id: this.id, name: m.name, skin: m.skin, mp: m.mp, x: m.x, y: m.y, z: m.z, ry: m.ry || 0, s: m.s || 0, a: m.a || 'walk', v: m.v || null, f: m.f, w: m.w || 0, i: m.i || '' };
  }

  // сообщения других клиентов: проверяем так же строго, как это делал бы сервер
  recv(topic, s) {
    const k = topic.slice(this.T.length);
    let m;
    try { m = JSON.parse(s); } catch { return; }
    if (!m || typeof m !== 'object') return;
    const from = num(m.id ?? m.from);
    if (from === this.id && k !== 'a' && k !== 'p') return;
    switch (k) {
      case 'q': if (this.me && this.welcomed) this.mq.pub(this.T + 's', this.pubState()); break;
      case 'j':
      case 's': {
        const name = clip(m.name, 32);
        if (!NAME_RE.test(name) || from <= 0) return;
        const p = { id: from, name, skin: skinNum(m.skin), x: num(m.x), z: num(m.z), f: fac(m.f), w: Math.max(0, Math.min(5, Math.floor(num(m.w)))) };
        const st = { ...p, ry: num(m.ry), s: num(m.s), a: clip(m.a, 10), y: num(m.y), mp: m.mp === 'sa' ? 'sa' : undefined, k: p.skin, i: clip(m.i, 24), v: m.v && typeof m.v === 'object' ? { m: clip(m.v.m, 10), c: clip(m.v.c, 9), ry: num(m.v.ry), sp: num(m.v.sp), em: !!m.v.em, lk: !!m.v.lk, d: Math.max(1, Math.floor(num(m.v.d, from))), seat: Math.max(0, Math.min(4, Math.floor(num(m.v.seat)))), occ: Math.max(0, Math.min(31, Math.floor(num(m.v.occ)))), dg: typeof m.v.dg === 'string' ? clip(m.v.dg, 900) : undefined, tl: tilt(m.v.tl) } : null };
        const known = this.peers.get(from);
        this.peers.set(from, { seen: Date.now(), p });
        if (!this.welcomed) return;
        if (!known) this.emit({ t: 'join', p });
        this.emit({ t: 'st', list: [st] });
        break;
      }
      case 'l':
        if (this.duel?.opp === from) this.duelFinish(true, 'соперник вышел из игры');
        if (this.peers.delete(from) && this.welcomed) this.emit({ t: 'leave', id: from });
        break;
      case 'd': if (this.welcomed) this.duelRecv(m); break;
      case 'c': {
        if (!this.welcomed || !this.peers.has(from)) return;
        const kk = ['say', 'shout', 'me', 'do', 'try', 'ooc', 'ad', 'fac'].includes(m.k) ? m.k : 'say';
        if (kk === 'fac' && (!m.f || m.f !== this.me.f)) return;
        this.emit({ t: 'chat', id: from, name: this.peers.get(from).p.name, k: kk, text: clip(m.text, 120), ok: !!m.ok, x: num(m.x), z: num(m.z) });
        break;
      }
      case 'a': {
        if (num(m.to) !== this.id || !this.peers.has(num(m.from))) return;
        const a = ['hit', 'su', 'cuff', 'heal', 'pass'].includes(m.a) ? m.a : null;
        if (a) this.emit({ t: 'act', from: num(m.from), name: this.peers.get(num(m.from)).p.name, f: fac(m.f), a, n: Math.max(0, Math.min(100, num(m.n))), text: clip(m.text, 400) });
        break;
      }
      case 'p': {
        const sum = Math.floor(num(m.sum));
        if (num(m.to) === this.id && this.peers.has(num(m.from)) && sum > 0 && sum <= 100000) this.emit({ t: 'paid', from: num(m.from), name: this.peers.get(num(m.from)).p.name, sum });
        break;
      }
      case 'e': if (m.e === 'horn' && this.welcomed) this.emit({ t: 'ev', id: from, e: 'horn' }); break;
    }
  }

  // игроки, от которых давно нет вестей, считаются вышедшими
  reap() {
    const now = Date.now();
    for (const [id, q] of this.peers) if (now - q.seen > 8000) { if (this.duel?.opp === id) this.duelFinish(true, 'соперник вышел из игры'); this.peers.delete(id); this.emit({ t: 'leave', id }); }
    // хартбит, даже если игрок стоит на месте
    if (now - (this.lastBeat || 0) > 2500 && this.me) { this.lastBeat = now; this.mq.pub(this.T + 's', this.pubState()); }
  }

  close() {
    if (this.readyState === 3) return;
    this.readyState = 3;
    clearInterval(this.tick);
    try { this.mq?.pub(this.T + 'l', { id: this.id }); this.mq?.close(); } catch {}
    this.onclose?.();
  }
}

// Сколько игроков сейчас в комнате (для списка серверов)
export async function relayProbe(room = 'main') {
  const t0 = performance.now();
  const mq = await connectAny('crpprobe_' + Math.random().toString(36).slice(2, 10));
  if (!mq) return { ok: false };
  const ping = Math.round(performance.now() - t0);
  const ids = new Set();
  const T = ROOT + room + '/';
  mq.onmsg = (t, s) => { if (t === T + 's' || t === T + 'j') { try { const m = JSON.parse(s); if (m.id) ids.add(m.id); } catch {} } };
  mq.sub(T + 's'); mq.sub(T + 'j');
  mq.pub(T + 'q', { id: 0 });
  await new Promise((r) => setTimeout(r, 2200));
  mq.close();
  return { ok: true, online: ids.size, max: 100, ping };
}
