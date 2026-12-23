#!/usr/bin/env node
// Локальный сервер игры с приватным пакетом карты: node tools/gtasa/serve.mjs --package <папка пакета> [--port 8099]
// Пакет подставляется по адресу /assets/gtasa/ и в репозиторий не копируется.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const www = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../www'), pkg = path.resolve(arg('package', path.join(www, 'assets/gtasa'))), port = +arg('port', 8099);
const T = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json', webmanifest: 'application/manifest+json', png: 'image/png', jpg: 'image/jpeg', svg: 'image/svg+xml', glb: 'model/gltf-binary', wav: 'audio/wav', mp3: 'audio/mpeg' };
http.createServer((q, r) => {
  let p; try { p = decodeURIComponent(new URL(q.url, 'http://x').pathname); } catch { r.writeHead(400).end(); return; }
  if (p.endsWith('/')) p += 'index.html';
  const isPkg = p.startsWith('/assets/gtasa/'), root = isPkg ? pkg : www, f = path.join(root, isPkg ? p.slice(14) : p);
  if (!f.startsWith(root + path.sep)) { r.writeHead(403).end(); return; }
  fs.readFile(f, (e, b) => {
    if (e) { r.writeHead(404, { 'Content-Type': 'text/plain' }).end('not found'); return; }
    const x = path.extname(f).slice(1), h = { 'Content-Type': T[x] || 'application/octet-stream', 'Cache-Control': isPkg && x === 'bin' ? 'private, max-age=86400' : 'no-cache' };
    if (/^(bin|js|css|json|html)$/.test(x) && /gzip/.test(q.headers['accept-encoding'] || '')) { zlib.gzip(b, { level: 2 }, (er, z) => { h['Content-Encoding'] = 'gzip'; h['Content-Length'] = z.length; r.writeHead(200, h).end(z); }); return; }
    h['Content-Length'] = b.length; r.writeHead(200, h).end(b);
  });
}).listen(port, '0.0.0.0', () => console.log('VEXORIUM: порт ' + port + ', карта: ' + (fs.existsSync(path.join(pkg, 'manifest.json')) ? pkg : 'пакета нет')));
