// Сервер Criminal RP: статика клиента + WebSocket синхронизация игроков и чата.
// Запуск: cd server && npm install && npm start  → http://localhost:3000
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

const PORT = Number(process.env.PORT) || 3000;
const MAX = Number(process.env.MAX_PLAYERS) || 100;
const NAME = process.env.SERVER_NAME || 'Criminal RP · Онлайн';
const WWW = join(fileURLToPath(new URL('.', import.meta.url)), '..', 'www');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml' };

const players = new Map(); // id -> {ws, name, skin, x, z, ry, s, a, v, lastChat}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/status') {
    res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'cache-control': 'no-store' });
    res.end(JSON.stringify({ name: NAME, online: players.size, max: MAX }));
    return;
  }
  let path = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, '');
  if (path === '' || path.endsWith('/')) path += 'index.html';
  if (path.includes('..')) { res.writeHead(400); res.end(); return; }
  try {
    const data = await readFile(join(WWW, path));
    res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'application/octet-stream', 'cache-control': path === 'version.json' ? 'no-store' : 'no-cache' });
    res.end(data);
  } catch {
    res.writeHead(404); res.end('Not found');
  }
});

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 8192 });
let nextId = 1;
const freeIds = [];
const NAME_RE = /^[A-Z][a-z]{1,15}_[A-Z][a-z]{1,15}$/;
const num = (v, d = 0) => (Number.isFinite(v) ? v : d);
const clip = (t, n) => String(t ?? '').replace(/[\u0000-\u001f]/g, '').slice(0, n);

function broadcast(obj, except) {
  const s = JSON.stringify(obj);
  for (const [id, p] of players) if (id !== except && p.ws.readyState === 1) p.ws.send(s);
}
const pub = (id, p) => ({ id, name: p.name, skin: p.skin, x: p.x, z: p.z, f: p.f, w: p.w });
const FACS = ['', 'police', 'fbi', 'army', 'gov', 'news', 'fire', 'medic', 'mafia', 'gang_north', 'gang_south', 'gang_east'];
const fac = (v) => (FACS.includes(v) ? v : '');
const skinNum = (v) => Math.max(0, Math.min(63, Math.floor(num(v))));

wss.on('connection', (ws) => {
  let id = null;
  ws.on('message', (raw) => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!id) {
      if (m.t !== 'join') return;
      const name = clip(m.name, 32);
      if (!NAME_RE.test(name)) { ws.send(JSON.stringify({ t: 'sys', text: 'Неверный ник' })); ws.close(); return; }
      if ([...players.values()].some((p) => p.name.toLowerCase() === name.toLowerCase())) { ws.send(JSON.stringify({ t: 'sys', text: 'Игрок с таким ником уже в игре' })); ws.close(); return; }
      if (players.size >= MAX) { ws.send(JSON.stringify({ t: 'sys', text: 'Сервер заполнен' })); ws.close(); return; }
      id = freeIds.length ? freeIds.shift() : nextId++;
      const p = { ws, name, skin: skinNum(m.skin), f: fac(m.f), w: Math.max(0, Math.min(5, num(m.w))), x: 0, z: 0, ry: 0, s: 0, a: 'walk', v: null, lastChat: 0, lastAct: 0 };
      players.set(id, p);
      ws.send(JSON.stringify({ t: 'welcome', id, players: [...players].filter(([i]) => i !== id).map(([i, q]) => pub(i, q)) }));
      broadcast({ t: 'join', p: pub(id, p) }, id);
      console.log(`+ ${name} [${id}] (${players.size})`);
      return;
    }
    const p = players.get(id);
    if (!p) return;
    switch (m.t) {
      case 'st':
        p.x = num(m.x); p.z = num(m.z); p.ry = num(m.ry); p.s = num(m.s); p.a = clip(m.a, 10);
        if (m.k != null) p.skin = skinNum(m.k);
        if (m.f != null) p.f = fac(m.f);
        if (m.w != null) p.w = Math.max(0, Math.min(5, Math.floor(num(m.w))));
        p.v = m.v && typeof m.v === 'object' ? { m: clip(m.v.m, 10), c: clip(m.v.c, 9), ry: num(m.v.ry), sp: num(m.v.sp) } : null;
        break;
      case 'chat': {
        const now = Date.now();
        if (now - p.lastChat < 600) return;
        p.lastChat = now;
        const k = ['say', 'shout', 'me', 'do', 'try', 'ooc', 'ad', 'fac'].includes(m.k) ? m.k : 'say';
        const text = clip(m.text, 120);
        if (!text) return;
        const msg = JSON.stringify({ t: 'chat', id, name: p.name, k, text, ok: !!m.ok, x: p.x, z: p.z });
        // рация / чат фракции — только своим
        for (const [i, q] of players) if (i !== id && q.ws.readyState === 1 && (k !== 'fac' || (p.f && q.f === p.f))) q.ws.send(msg);
        break;
      }
      case 'act': {
        // взаимодействие игроков: удар, розыск, наручники, лечение, паспорт
        const now = Date.now();
        if (now - p.lastAct < 300) return;
        p.lastAct = now;
        const a = ['hit', 'su', 'cuff', 'heal', 'pass'].includes(m.a) ? m.a : null;
        const to = players.get(num(m.to));
        if (!a || !to || to.ws.readyState !== 1) return;
        to.ws.send(JSON.stringify({ t: 'act', from: id, name: p.name, f: p.f, a, n: Math.max(0, Math.min(100, num(m.n))), text: clip(m.text, 400) }));
        break;
      }
      case 'pay': {
        const to = players.get(num(m.id));
        const sum = Math.floor(num(m.sum));
        if (to && sum > 0 && sum <= 100000) to.ws.send(JSON.stringify({ t: 'paid', from: id, name: p.name, sum }));
        break;
      }
      case 'ev':
        if (m.e === 'horn') broadcast({ t: 'ev', id, e: 'horn' }, id);
        break;
    }
  });
  ws.on('close', () => {
    if (!id) return;
    const p = players.get(id);
    players.delete(id);
    freeIds.push(id);
    freeIds.sort((a, b) => a - b);
    broadcast({ t: 'leave', id });
    console.log(`- ${p?.name} [${id}] (${players.size})`);
  });
});

// рассылка состояний 10 раз в секунду
setInterval(() => {
  if (!players.size) return;
  const list = [...players].map(([id, p]) => ({ id, x: p.x, z: p.z, ry: p.ry, s: p.s, a: p.a, v: p.v, k: p.skin, f: p.f, w: p.w }));
  broadcast({ t: 'st', list });
}, 100);

// объявления сервера
const TIPS = ['Не забывайте про PayDay каждые 5 минут!', 'Права можно получить в автошколе.', 'Соблюдайте правила RP. Помощь — /help', 'Аренда скутеров — у вокзала.'];
let tip = 0;
setInterval(() => broadcast({ t: 'sys', text: TIPS[tip++ % TIPS.length] }), 10 * 60 * 1000);

server.listen(PORT, () => console.log(`Criminal RP сервер: http://localhost:${PORT}  (ws: /ws)`));
