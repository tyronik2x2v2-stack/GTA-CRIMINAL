// Проверка обновления на настоящей оболочке: node tools/tests/update-e2e.mjs android|pc <папка из update-build.mjs>
// Страницей управляем через отладочный порт браузера, кнопки нажимаем те же, что игрок.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';

const [kind, dir] = process.argv.slice(2), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PKG = 'com.criminalrp.game';
let ver = '8.0.0', speed = 0, hits = [], fell = 0;
http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]).slice(1), range = +(/bytes=(\d+)-/.exec(q.headers.range || '')?.[1] || 0);
  const f = u.startsWith('www/') ? path.join(dir, 'serve', ver, u.slice(4)) : u === 'Vexorium.apk' ? path.join(dir, 'new.apk') : u === 'Vexorium-PC.zip' ? path.join(dir, 'new.zip') : path.join(dir, u);
  r.setHeader('Access-Control-Allow-Origin', '*');
  if (!fs.existsSync(f)) { hits.push('404 ' + u); r.statusCode = 404; return r.end(); }
  hits.push(u + (range ? '@' + range : ''));
  const b = fs.readFileSync(f).subarray(range), all = b.length + range;
  r.writeHead(range ? 206 : 200, { 'Content-Length': b.length, 'Content-Type': 'application/octet-stream', ...(range && { 'Content-Range': `bytes ${range}-${all - 1}/${all}` }) });
  if (!speed) return r.end(b);
  let o = 0;
  const t = setInterval(() => { if (r.destroyed) return clearInterval(t); r.write(b.subarray(o, o += speed / 10)); if (o >= b.length) { clearInterval(t); r.end(); } }, 100);
}).listen(8123);

const adb = (...a) => execFileSync('adb', a, { encoding: 'utf8', timeout: 120000 });
const home = path.join(dir, 'home'), exe = path.join(dir, 'game', 'Vexorium.exe');
const shell = kind === 'android' ? {
  prepare() {
    adb('reverse', 'tcp:8123', 'tcp:8123');
    adb('install', '-r', path.join(dir, 'old.apk'));
    if (!process.env.ASK) adb('shell', 'appops', 'set', PKG, 'REQUEST_INSTALL_PACKAGES', 'allow');
  },
  start() { adb('shell', 'am', 'start', '-n', PKG + '/.MainActivity'); },
  stop() { adb('shell', 'am', 'force-stop', PKG); },
  port() {
    const pid = adb('shell', 'pidof', PKG).trim();
    adb('forward', 'tcp:9222', 'localabstract:webview_devtools_remote_' + pid);
    return 9222;
  },
  spoil(f, text) { adb('shell', `run-as ${PKG} sh -c 'echo ${text} > no_backup/vx/${f}'`); },
  ls(f) { return adb('shell', `run-as ${PKG} sh -c 'ls no_backup/vx/${f}'`); },
  page: 'https://localhost/',
} : {
  prepare() { for (const h of ['HKCU', 'HKLM']) try { execFileSync('reg', ['add', h + '\\Software\\Policies\\Microsoft\\Edge\\WebView2\\AdditionalBrowserArguments', '/v', 'Vexorium.exe', '/t', 'REG_SZ', '/d', '--remote-debugging-port=9222', '/f']); } catch { /* нет прав */ } fs.mkdirSync(home, { recursive: true }); fs.mkdirSync(path.dirname(exe), { recursive: true }); execFileSync('pwsh', ['-NoProfile', '-Command', `Expand-Archive -Force '${path.join(dir, 'old.zip')}' '${path.join(dir, 'un')}'`]); fs.copyFileSync(path.join(dir, 'un', 'Vexorium', 'Vexorium.exe'), exe); },
  start() { spawn(exe, { detached: true, stdio: 'ignore', env: { ...process.env, LOCALAPPDATA: home, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9222' } }).unref(); },
  stop() { try { execFileSync('taskkill', ['/F', '/T', '/IM', 'Vexorium.exe']); } catch { /* не запущена */ } },
  port: () => 9222,
  where: (f) => path.join(home, 'Vexorium', f.replace(/^files|^load/, 'private/$&')),
  spoil(f, text) { fs.writeFileSync(this.where(f), text); },
  ls(f) { return fs.readdirSync(this.where(f)).join('\n'); },
  page: 'http://127.0.0.1:',
};

const peek = (s) => new Promise((ok) => { s.onmessage = (m) => ok(JSON.parse(m.data).result?.result?.value); setTimeout(ok, 5000); s.send(JSON.stringify({ id: 2, method: 'Runtime.evaluate', params: { expression: "document.querySelector('.screen.active')?.innerText.slice(0, 300)", returnByValue: true } })); });

// Службы Google на свежем эмуляторе падают и закрывают программы, которые к ним обращались. Любая другая причина — ошибка игры.
const googleDied = () => { try { return /DEPENDENCY DIED/.test(adb('shell', `dumpsys activity exit-info ${PKG} | grep 'process=${PKG} ' | head -1`)); } catch { return false; } };
// выполнить код в странице игры
async function js(code, wait = 90000) {
  const end = Date.now() + wait;
  for (let why = ''; ;) {
    try {
      const l = await (await fetch(`http://127.0.0.1:${shell.port()}/json`)).json(), t = l.find((x) => x.type === 'page' && x.url.startsWith(shell.page));
      if (!t) throw new Error('страница не открыта: ' + l.map((x) => x.url));
      const s = new WebSocket(t.webSocketDebuggerUrl);
      try {
        await new Promise((ok, no) => { s.onopen = ok; s.onerror = () => no(new Error('ws')); });
        const r = await new Promise((ok, no) => {
          s.onmessage = (m) => ok(JSON.parse(m.data)); s.onclose = () => no(new Error('закрыто')); setTimeout(() => no(new Error('нет ответа')), 20000);
          s.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: `(async () => { if (document.readyState !== 'complete') return false; /* import до карты модулей ломает запуск страницы */ ${code} })()`, awaitPromise: true, returnByValue: true, userGesture: true } }));
        });
        if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'ошибка страницы');
        if (r.result?.result?.value !== undefined && r.result.result.value !== false) return r.result.result.value;
        js.seen = JSON.stringify(await peek(s));
        why = 'условие не выполнено';
      } finally { s.onclose = null; s.close(); }
    } catch (e) { why = e.message; if (kind === 'android' && /pidof/.test(why) && googleDied() && fell++ < 4) { steps.push('эмулятор: упали службы Google и закрыли игру, открыта снова'); shell.start(); } }
    if (Date.now() > end) throw new Error(`${why}\n  код: ${code}\n  запросы: ${hits.slice(-12).join(', ')}\n  лаунчер: ${js.seen}`);
    await sleep(500);
  }
}
const state = "const q = (s) => document.querySelector(s); const b = q('#btn-play'); const S = { ver: (await import('/js/state.js')).VERSION, scr: q('.screen.active')?.id, btn: b.querySelector('.pl-t > span').textContent, sub: q('#play-upd').textContent, err: q('#auth-err').textContent, ck: ['acc','upd','files'].map((i) => q('#ck-' + i).className.slice(3)).join() };";
const see = () => js(state + 'return JSON.stringify(S)').then(JSON.parse);
const until = (cond, ms) => js(`${state} return (${cond}) && JSON.stringify(S)`, ms).then(JSON.parse);
const enter = async () => { // вход в аккаунт, как у игрока: первый раз регистрация, дальше пароль
  await until("S.scr === 'auth' || S.scr === 'menu'", 180000);
  await js(`${state} q('#vx-notify-later')?.click(); if (S.scr === 'menu') return 1; const off = [...document.querySelectorAll('#auth-srv button')].find((e) => /оффлайн/i.test(e.textContent)); if (!off) return false; off.click(); /* настоящий сервер не трогаем */ if (window.tried > Date.now() - 4000) return false; window.tried = Date.now(); const reg = !localStorage.getItem('e2e'); const p = reg ? '#reg' : '#login';
    q(p + '-name').value = 'Test_Player'; q(p + '-pass').value = 'pass1234'; q(reg ? '#btn-reg' : '#btn-login').click(); return false;`); // пока ищутся серверы, вход просит подождать — нажимаем ещё раз
  await js("localStorage.setItem('e2e', '1'); return 1");
  await until("S.scr === 'menu' && !b.classList.contains('busy')", 60000);
};
async function crash() { // уронить процесс страницы, как при настоящем сбое
  const l = await (await fetch(`http://127.0.0.1:${shell.port()}/json`)).json(), s = new WebSocket(l.find((x) => x.type === 'page' && x.url.startsWith(shell.page)).webSocketDebuggerUrl);
  await new Promise((done, no) => { s.onopen = done; s.onerror = () => no(new Error('ws')); });
  s.send(JSON.stringify({ id: 1, method: 'Page.crash' })); await sleep(1500); s.close();
}
const press = () => js("document.querySelector('#btn-play').click(); return 1");
const ok = (what, cond, info = '') => { console.log(cond ? '  ✓' : '  ✗', what, info); if (!cond) throw new Error(what + ' ' + JSON.stringify(info)); };
const got = () => hits.filter((h) => !h.endsWith('version.json') && !h.startsWith('404 нет/'));

const steps = [];
async function step(name, f) { console.log(name); hits = []; const t = Date.now(); await f(); steps.push(`${name}: да, ${((Date.now() - t) / 1000).toFixed(0)} с`); }

try {
  shell.prepare();
  await step('первый запуск: код доступа вводится один раз, недостающие файлы качаются кнопкой', async () => {
    shell.start(); await enter();
    let s = await see();
    ok('без кода: сразу играть', s.btn === 'ИГРАТЬ', s);
    ok('игроку код не показан', await js("return document.querySelector('#map-key').classList.contains('hidden')"), s);
    await js("for (let i = 0; i < 7; i++) document.querySelector('#menu-ver').click(); return 1"); await sleep(500); // так код открывает владелец
    const code = async (k) => { await js("document.querySelector('#map-key').click(); return 1"); await js(`document.querySelector('#dlg-input').value = '${k}'; document.querySelector('#dlg-ok').click(); return 1`); };
    await code('ab'.repeat(32)); await sleep(1500);
    ok('чужой код не подходит', (await see()).btn === 'ИГРАТЬ' && (await js("return document.querySelector('#map-key').className")) === '');
    await code(fs.readFileSync(path.join(dir, 'key'), 'utf8'));
    s = await until("S.btn === 'ОБНОВИТЬ'");
    ok('версия и кнопка', s.ver === '8.0.0' && s.btn === 'ОБНОВИТЬ' && s.sub.startsWith('Скачать файлы игры'), s);
    await press();
    s = await until("S.btn === 'ИГРАТЬ'");
    ok('скачан один файл', got().join() === 'packs/gta1.bin', got());
    ok('личный файл открывается', (await js("return (await fetch('assets/gta/cars/index.json')).status")) === 200);
    ok('файлов карты ещё нет', (await js("return (await fetch('assets/gtasa/radar.png')).status")) === 404);
  });
  await step('обновление: одно нажатие, скачано только изменившееся, перезапуск сам', async () => {
    ver = '8.0.1'; speed = 6e6;
    await js("document.querySelector('#btn-check-upd').click(); return 1");
    const s = await until("S.btn === 'ОБНОВИТЬ'");
    ok('предложена новая версия', s.sub.startsWith('Новая версия'), s);
    await press();
    await until("S.ver === '8.0.1' && S.scr === 'menu' && /^\\d+%/.test(S.btn)", 120000); // уже новая версия, личные файлы качаются без второго нажатия
    ok('только отличия', got().filter((h) => /www/.test(h)).sort().join() === 'www/assets/private.enc,www/js/state.js,www/js/новый файл.js', got());
  });
  await step('игру закрыли посреди загрузки: продолжает с того же места', async () => {
    await until('parseInt(S.btn) >= 30', 60000);
    shell.stop(); await sleep(1500);
    ok('недокачанное сохранилось', shell.ls('load').includes('.part'));
    hits = []; speed = 0;
    shell.start(); await enter();
    ok('версия новая', (await see()).ver === '8.0.1');
    await press();
    await until("S.btn === 'ИГРАТЬ'", 120000);
    const at = got().map((h) => +h.split('@')[1] || 0);
    ok('докачан остаток', got().length === 1 && at[0] > 8e6, got());
    ok('карта открывается', (await js("return (await fetch('assets/gtasa/hd/39.bin')).arrayBuffer().then((b) => b.byteLength)")) === 1 << 20);
  });
  await step('повторный запуск: ничего не качает', async () => {
    shell.stop(); await sleep(1500); shell.start(); await enter();
    ok('ИГРАТЬ', (await see()).btn === 'ИГРАТЬ' && got().length === 0, got());
  });
  await step('испорчен файл карты: находит и восстанавливает', async () => {
    shell.spoil('files/gtasa/radar.png', 'x');
    await js("document.querySelector('#btn-check-files').click(); return 1");
    const s = await until("S.btn === 'ОБНОВИТЬ'");
    ok('найден', s.sub.includes('Восстановить') && s.sub.endsWith('1'), s);
    await press(); await until("S.btn === 'ИГРАТЬ'", 120000);
    ok('восстановлен', (await js("return (await fetch('assets/gtasa/radar.png')).arrayBuffer().then((b) => b.byteLength)")) === 5000);
  });
  await step('испорчен файл обновления: возврат к встроенной версии', async () => {
    shell.spoil('update/8.0.1/js/state.js', 'x');
    await js("document.querySelector('#btn-check-files').click(); return 1");
    const s = await until("S.ver === '8.0.0' && S.btn === 'ОБНОВИТЬ'");
    await press(); await until("S.ver === '8.0.1' && S.btn === 'ИГРАТЬ'", 120000);
    ok('обновлена снова', true, s);
  });
  await step('сломанная версия не запускается: через три попытки игра возвращается к рабочей', async () => {
    ver = '8.1.0';
    await js("document.querySelector('#btn-check-upd').click(); return 1");
    await until("S.btn === 'ОБНОВИТЬ'"); await press();
    await js("const v = (await import('/js/state.js')).VERSION; return v === '8.1.0' && document.querySelector('.screen.active').id === 'boot'", 60000);
    ver = '8.0.0';
    for (let i = 0; i < 3; i++) { shell.stop(); await sleep(1500); shell.start(); await sleep(kind === 'pc' ? 6000 : 9000); }
    await enter();
    ok('рабочая версия', (await see()).ver === '8.0.0', await see());
  });
  await step('новая оболочка: программа заменила саму себя, файлы и сохранения целы', async () => {
    ver = '8.2.0';
    await js("document.querySelector('#btn-check-upd').click(); return 1");
    const s = await until("S.btn === 'ОБНОВИТЬ'");
    const stamp = () => adb('shell', `dumpsys package ${PKG} | grep lastUpdateTime`).trim(), was = kind === 'android' && stamp();
    await press();
    if (kind === 'android') {
      const tapped = [];
      let x = '', wrong = '';
      for (let i = 0; ; i++) { // система сама закрывает игру на время установки
        if (stamp() !== was) break;
        if (i > 60) {
          const top = adb('shell', 'dumpsys', 'activity', 'activities').split('\n').filter((l) => /ResumedActivity/.test(l)).join();
          throw new Error(`установка не прошла, нажато: ${tapped}; окно: ${top}; на экране: ${[...x.matchAll(/text="([^"]+)"/g)].map((m) => m[1]).join(' | ')}; ${wrong}`);
        }
        if (process.env.ASK) { // нажимаем то же, что игрок в окнах системы
          try { adb('shell', 'rm -f /sdcard/ui.xml; uiautomator dump /sdcard/ui.xml'); x = adb('shell', 'cat', '/sdcard/ui.xml'); } catch (e) { wrong = e.message; }
          const on = /checkable="true" checked="true"/.test(x), b = [...x.matchAll(/text="([^"]+)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/g)].find((m) => /^(settings|update|install|allow from this source)$/i.test(m[1]));
          if (b && !(on && /allow/i.test(b[1]))) { tapped.push(b[1]); adb('shell', 'input', 'tap', String((+b[2] + +b[4]) >> 1), String((+b[3] + +b[5]) >> 1)); }
          else if (on) { tapped.push('назад'); adb('shell', 'input', 'keyevent', '4'); }
        }
        await sleep(1000);
      }
      console.log('  нажато в системных окнах:', tapped.join(', ') || 'ничего');
      steps.push('окна системы при замене программы: ' + (tapped.join(', ') || 'не появлялись'));
      // система открывает игру не мгновенно: ждём, а не смотрим один раз (без открытых окон grep ничего не находит и сам завершается ошибкой)
      let back = false; for (let i = 0; i < 20 && !back; i++) { await sleep(1000); back = adb('shell', 'dumpsys', 'activity', 'activities').split('\n').some((l) => /ResumedActivity/.test(l) && l.includes(PKG)); }
      steps.push('после замены программы игра открылась сама: ' + (back ? 'да' : 'нет'));
      shell.start();
    } else await until("S.ver === '8.2.0'", 120000); // прежнее окно закроется, когда новая программа скачана и распакована
    await enter();
    const n = await see();
    ok('версия и кнопка', n.ver === '8.2.0' && n.btn === 'ИГРАТЬ', { s, n });
    ok('номер оболочки', (await js('return window.vxPatch')) === (kind === 'pc' ? 3 : 4));
    if (kind === 'android') { // голосовой чат: после замены программы ей можно выдать микрофон, и страница его получает
      ok('разрешение на микрофон', adb('shell', `dumpsys package ${PKG}`).includes('android.permission.RECORD_AUDIO')); adb('shell', 'pm', 'grant', PKG, 'android.permission.RECORD_AUDIO');
      const mic = await js("return Promise.race([navigator.mediaDevices.getUserMedia({ audio: true }).then((s) => { const t = s.getAudioTracks()[0]; const r = 'открылся: ' + t.readyState; t.stop(); return r; }, (e) => e.name + ' ' + e.message), new Promise((r) => setTimeout(() => r('нет ответа'), 9000))])");
      steps.push('микрофон в игре: ' + mic); ok('микрофон не запрещён', !/NotAllowed|Security/.test(mic), mic);
    }
    ok('ничего лишнего не скачано', got().length === 1 && /Vexorium/.test(got()[0]), got());
    ok('карта на месте', (await js("return (await fetch('assets/gtasa/radar.png')).status")) === 200);
    ok('сохранения на месте', (await js("return localStorage.getItem('e2e')")) === '1');
    if (kind === 'pc') { await sleep(1000); ok('старый exe убран', !fs.readdirSync(path.dirname(exe)).some((f) => /old|new/.test(f)), fs.readdirSync(path.dirname(exe))); }
  });
  // страница игры упала: приложение остаётся открытым, причина названа честно, графика и карта на месте
  if (kind === 'android') await step('сбой страницы игры: приложение не закрывается и открывает её заново', async () => {
    const pid = () => adb('shell', 'pidof', PKG).trim(), was = pid();
    const set = await js("const s = await import('/js/storage.js'); return JSON.stringify([s.loadSettings().graphics])");
    await crash();
    await until("window.vxCrash && (S.scr === 'auth' || S.scr === 'menu')", 120000);
    ok('причина — сбой, а не память', (await js('return String(window.vxCrash.memory)')) === 'false');
    ok('приложение не закрывалось', pid() === was, [was, pid()]);
    ok('графика не изменена', (await js("const s = await import('/js/storage.js'); return JSON.stringify([s.loadSettings().graphics])")) === set, set);
    await enter();
    ok('карту скачивать не нужно', (await see()).btn === 'ИГРАТЬ' && got().length === 0, got());
    await js("location.reload(); return 1"); await sleep(4000);
    await until("S.scr === 'auth' || S.scr === 'menu'", 120000);
    ok('о сбое сообщено один раз', (await js('return String(window.vxCrash)')) === 'undefined');
  });
  else { // что видит игрок на Windows: окно WebView2 обрабатывает сбой само, здесь только наблюдаем
    await crash(); await sleep(6000);
    const l = await (await fetch(`http://127.0.0.1:${shell.port()}/json`)).json().catch(() => []);
    steps.push('наблюдение: после сбоя страницы WebView2 показывает ' + (l.map((x) => x.type + ' ' + x.url).join(', ') || 'ничего'));
  }
  console.log(`::notice title=${kind}: всё работает::${steps.join('%0A')}`);
} catch (e) {
  let more = '';
  try {
    more = kind === 'android' ? adb('shell', `dumpsys activity exit-info ${PKG} | grep -E 'reason=|description' | head -8`) + adb('logcat', '-b', 'crash', '-d', '-t', '40')
      : execFileSync('pwsh', ['-NoProfile', '-Command', "Get-CimInstance Win32_Process | ? { $_.Name -match 'vexorium|webview2' } | % { $_.CommandLine.Substring(0, [Math]::Min(700, $_.CommandLine.Length)) }"], { encoding: 'utf8' });
  } catch { /* без журнала */ }
  const text = `${steps.join('\n')}\nОШИБКА: ${e.message}\n${more}`;
  console.log(text);
  console.log(`::error title=${kind}::${text.replace(/%/g, '%25').replace(/\r/g, '').replace(/\n/g, '%0A').slice(0, 6000)}`);
  process.exitCode = 1;
}
shell.stop();
process.exit();
