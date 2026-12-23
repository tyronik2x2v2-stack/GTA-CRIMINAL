// node smoke.mjs <webkit|chromium> <served 0|1> <папка для снимков>
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
const { chromium, webkit } = await import(process.env.PW || 'playwright');
const [kind, served, out] = process.argv.slice(2), www = path.resolve(process.env.WWW || 'www');
fs.mkdirSync(out, { recursive: true });
const T = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' };
const lost = new Set();
http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]).slice(1) || 'index.html', f = path.join(www, u);
  if (!+served && /^assets\/gta(sa)?\//.test(u) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { if (!/^assets\/gta/.test(u) || +served) lost.add(u); r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'Content-Type': T[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
}).listen(8131);
const log = [], say = (...a) => { const s = a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '); log.push(s); console.log(s); };
const b = await (kind === 'webkit' ? webkit : chromium).launch(kind === 'webkit' ? {} : { executablePath: process.env.CHROME || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 844, height: 390 } }), page = await ctx.newPage();
await ctx.route(/onrender\.com|githubusercontent|broker|emqx|mqtt|hivemq/, (r) => r.abort());
page.on('pageerror', (e) => say('PAGEERROR', String(e.stack || e).slice(0, 600)));
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) say('[' + m.type() + ']', m.text().slice(0, 300)); });
let n = 0;
const shot = async (name) => { try { await page.screenshot({ path: path.join(out, `${++n}-${name}.jpg`), type: 'jpeg', quality: 60, timeout: 90000 }); } catch (e) { say('снимок', name, String(e).slice(0, 200)); } };
const js = (f, a) => page.evaluate(f, a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  await page.addInitScript(() => { if (!localStorage.crp_last_server) localStorage.crp_last_server = 'offline'; if (!localStorage.crp_settings) localStorage.crp_settings = JSON.stringify({ graphics: 'low' }); setInterval(() => { for (const b of document.querySelectorAll('button')) if (b.innerText === 'Не сейчас') b.click(); }, 500); });
  await page.goto('http://127.0.0.1:8131/');
  await page.waitForSelector('#auth.active', { timeout: 90000 });
  await sleep(4000);
  say('серверы', await js(() => [...document.querySelectorAll('#auth button, #auth .srv')].map((x) => x.innerText.trim().slice(0, 40)).filter(Boolean)));
  await js(() => { document.querySelector('.tab[data-tab=reg]').click(); });
  await sleep(3000); await shot('reg');
  await js(() => { for (const [k, v] of [['reg-name', 'Ivan_Petrov'], ['reg-pass', 'secret123'], ['reg-pass2', 'secret123'], ['reg-email', 'a@b.cd']]) { const e = document.getElementById(k); if (e) e.value = v; } document.getElementById('btn-reg').click(); });
  await sleep(4000);
  say('ошибка входа:', await js(() => document.getElementById('auth-err').textContent), 'экран', await js(() => document.querySelector('.screen.active')?.id));
  await page.waitForSelector('#menu.active', { timeout: 20000 });
  await sleep(4000); await shot('launcher');
  const st = () => js(() => document.getElementById('btn-play').innerText.replace(/\s+/g, ' ') + ' | ' + document.getElementById('play-upd').innerText);
  say('лаунчер:', await st());
  const t0 = Date.now();
  if (/скачать|обновить/i.test(await st())) {
    await js(() => document.getElementById('btn-play').click());
    for (let i = 0; i < 240; i++) { await sleep(1000); const s = await st(); if (i % 10 === 0) say(i + ' с', s); if (i === 8) await shot('download'); if (/играть/i.test(s) || /Не получилось/.test(s)) { say('итог', s, (Date.now() - t0) / 1000 + ' с'); break; } }
  }
  await shot('ready');
  await js(() => document.getElementById('btn-play').click());
  await page.waitForSelector('#game.active', { timeout: 400000 });
  say('в игре через', (Date.now() - t0) / 1000);
  await sleep(+process.env.SETTLE || 25000);
  const stat = () => js(() => {
    const G = window.G, by = {}, cars = {}, human = {};
    G.scene.traverse((o) => { if (o.userData.char) by[o.userData.char] = (by[o.userData.char] || 0) + 1; });
    for (const v of G.vehicles) cars[v.model + (v.m.blank ? ' (читается)' : v.m.gta ? '' : ' НЕ GTA')] = (cars[v.model + (v.m.blank ? ' (читается)' : v.m.gta ? '' : ' НЕ GTA')] || 0) + 1;
    return { map: !!G.world.gta, by, cars, blank: G.vehicles.filter((v) => v.m.blank).length, peds: G.peds.length, player: [G.player.x | 0, G.player.z | 0] };
  });
  say('состояние', await stat()); await shot('stand');
  await page.keyboard.down('w'); await sleep(6000); await shot('walk');
  await page.keyboard.down('Shift'); await sleep(6000); await shot('run'); await page.keyboard.up('Shift'); await page.keyboard.up('w');
  say('после ходьбы', await stat());
  if (process.env.EXTRA) await (await import(process.env.EXTRA)).default({ js, say, shot, sleep, page });
} catch (e) { say('СБОЙ', String(e.stack || e).slice(0, 900)); await shot('fail'); say('экран', await js(() => document.querySelector('.screen.active')?.innerText.slice(0, 400)).catch(() => '')); process.exitCode = 1; }
say('404:', [...lost]);
fs.writeFileSync(path.join(out, 'log.txt'), log.join('\n'));
await b.close(); process.exit();
