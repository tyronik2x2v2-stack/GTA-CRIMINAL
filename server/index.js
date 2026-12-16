import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { WebSocketServer, WebSocket } from 'ws';
import { randomUUID } from 'node:crypto';

const root = path.resolve(fileURLToPath(new URL('../dist/', import.meta.url)));
const mime = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.css':'text/css; charset=utf-8', '.json':'application/json; charset=utf-8', '.webmanifest':'application/manifest+json', '.png':'image/png', '.glb':'model/gltf-binary', '.svg':'image/svg+xml', '.ico':'image/x-icon' };
const safeText = (value, max) => typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max) : '';
const cleanRoom = (value) => safeText(value, 20).toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'city';
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
const roles = new Set(['citizen','police','medic','taxi','courier']);

export function createGameServer() {
  const rooms = new Map();
  const server = http.createServer(async (req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
    let pathname;
    try { pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); } catch { res.writeHead(400); return res.end(); }
    if (pathname === '/health') { res.writeHead(200, {'content-type':'application/json', 'cache-control':'no-store'}); return res.end(JSON.stringify({ok:true, rooms:rooms.size})); }
    if (pathname === '/') pathname = '/index.html';
    const filename = path.resolve(root, '.' + pathname);
    if (!filename.startsWith(root + path.sep)) { res.writeHead(403); return res.end(); }
    try {
      const info = await stat(filename); if (!info.isFile()) throw new Error('not file');
      const data = await readFile(filename);
      res.writeHead(200, {'content-type': mime[path.extname(filename)] || 'application/octet-stream', 'x-content-type-options':'nosniff', 'cache-control':filename.endsWith('index.html') || filename.endsWith('sw.js') ? 'no-cache' : 'public, max-age=3600'});
      res.end(req.method === 'HEAD' ? undefined : data);
    } catch { res.writeHead(404, {'content-type':'text/plain; charset=utf-8'}); res.end('Not found. Run npm run build first.'); }
  });
  const wss = new WebSocketServer({ server, path:'/ws', maxPayload: 4096 });
  const send = (ws, msg) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg)); };
  const broadcast = (room, msg, except = null) => { for (const peer of room.values()) if (peer.ws !== except) send(peer.ws, msg); };
  const publicPlayer = (p) => ({ id:p.id, name:p.name, x:p.x, z:p.z, angle:p.angle, vehicle:p.vehicle, role:p.role });
  wss.on('connection', (ws) => {
    let player = null, room = null, roomName = null, lastMove = 0, lastChat = 0;
    let alive = true; ws.on('pong', () => { alive = true; });
    const heartbeat = setInterval(() => { if (!alive) return ws.terminate(); alive = false; ws.ping(); }, 30000);
    const joinTimeout = setTimeout(() => { if (!player) ws.close(1008, 'Join required'); }, 10000);
    ws.on('error', () => {});
    ws.on('message', (data, binary) => {
      if (binary) return;
      let msg; try { msg = JSON.parse(data.toString()); } catch { return; }
      if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return;
      if (!player) {
        if (msg.type !== 'join') return;
        roomName = cleanRoom(msg.room); room = rooms.get(roomName);
        if (!room) { room = new Map(); rooms.set(roomName, room); }
        if (room.size >= 8) { send(ws, {type:'error', code:'room_full', message:'Комната заполнена: максимум 8 игроков.'}); ws.close(1008, 'Room full'); return; }
        player = { id:randomUUID(), name:safeText(msg.name, 20) || 'Гость', role:roles.has(msg.role)?msg.role:'citizen', x:2, z:5, angle:0, vehicle:false, ws };
        room.set(player.id, player); clearTimeout(joinTimeout);
        send(ws, {type:'welcome', id:player.id, room:roomName, players:[...room.values()].map(publicPlayer)});
        broadcast(room, {type:'join', player:publicPlayer(player)}, ws);
        return;
      }
      if (msg.type === 'move') {
        const now=Date.now(); if(now-lastMove<75) return;
        if (![msg.x,msg.z,msg.angle].every(Number.isFinite)) return;
        lastMove=now; player.x=clamp(msg.x,-110,110); player.z=clamp(msg.z,-110,110); player.angle=((msg.angle % (Math.PI*2)) + Math.PI*2) % (Math.PI*2); player.vehicle=msg.vehicle===true;
        broadcast(room,{type:'move', player:publicPlayer(player)},ws);
      } else if (msg.type === 'chat') {
        const now=Date.now(); if(now-lastChat<700) return;
        const text=safeText(msg.text,160); if(!text) return; lastChat=now;
        const match=text.match(/^\/(me|do)\s+(.+)/i);
        broadcast(room,{type:'chat', id:player.id, name:player.name, role:player.role, style:match?match[1].toLowerCase():'say', text:match?match[2]:text});
      }
    });
    ws.on('close', () => { clearInterval(heartbeat);clearTimeout(joinTimeout); if (!player || !room) return;room.delete(player.id);broadcast(room,{type:'leave',id:player.id,name:player.name});if(!room.size) rooms.delete(roomName); });
  });
  return {server,wss,rooms};
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 3000;
  const {server} = createGameServer();
  server.listen(port, '0.0.0.0', () => console.log(`Neon District: http://0.0.0.0:${port}`));
}
