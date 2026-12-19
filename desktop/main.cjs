// Criminal RP — ПК-версия (Electron).
// Внутри — тот же клиент из папки www, плюс:
//  • встроенный игровой сервер (он же «Criminal RP · Онлайн» с реальным числом игроков);
//  • отдельное окно лаунчера-сервера, настройки сохраняются в папке профиля ОС;
//  • меню приложения на русском, горячие клавиши F11 (полный экран), F12 (консоль), Ctrl+R.
const { app, BrowserWindow, Menu, shell, dialog, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

const WWW = path.join(__dirname, '..', 'www');
const IS_MAC = process.platform === 'darwin';

// Встроенный сервер из папки server/ (тот же, что запускают через `npm start`).
// Если модуль/зависимости недоступны — игра всё равно запустится в оффлайн-режиме.
async function startEmbeddedServer(port = 3000) {
  try {
    const { createServer } = await import('../server/server.js');
    return await createServer({ port });
  } catch (e) {
    console.warn('[desktop] встроенный сервер недоступен:', e.message);
    return null;
  }
}

// ---------- Хранилище окна (размер и позиция) ----------
const stateFile = () => path.join(app.getPath('userData'), 'window-state.json');
function loadWindowState() {
  try { return JSON.parse(fs.readFileSync(stateFile(), 'utf8')); } catch { return {}; }
}
function saveWindowState(win) {
  try {
    if (!win || win.isDestroyed() || win.isMinimized() || win.isFullScreen()) return;
    const b = win.getNormalBounds();
    fs.writeFileSync(stateFile(), JSON.stringify({ x: b.x, y: b.y, width: b.width, height: b.height, maximized: win.isMaximized() }));
  } catch {}
}

// ---------- Окно игры ----------
let gameWin = null;
let serverInfo = null;

function createGameWindow() {
  const st = loadWindowState();
  gameWin = new BrowserWindow({
    width: st.width || 1280,
    height: st.height || 800,
    x: st.x,
    y: st.y,
    minWidth: 960,
    minHeight: 600,
    backgroundColor: '#0b0f17',
    title: 'Criminal RP',
    icon: path.join(__dirname, 'build', 'icon.png'),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
      spellcheck: false,
      webSecurity: false, // локальный клиент (file://) должен иметь доступ к своему же серверу в сети
    },
  });

  if (st.maximized) gameWin.maximize();
  gameWin.once('ready-to-show', () => gameWin.show());
  gameWin.on('close', () => saveWindowState(gameWin));

  // Внешние ссылки — в системный браузер
  gameWin.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  gameWin.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('file://')) { e.preventDefault(); if (/^https?:/i.test(url)) shell.openExternal(url); }
  });

  // Клик по ссылке «Проверить обновления» и т.п. не должен ничего ломать
  gameWin.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    const ctrl = input.control || input.meta;
    if (input.key === 'F11') { e.preventDefault(); gameWin.setFullScreen(!gameWin.isFullScreen()); }
    else if (input.key === 'F12') { e.preventDefault(); gameWin.webContents.toggleDevTools(); }
    else if (ctrl && input.key.toLowerCase() === 'r') { e.preventDefault(); gameWin.webContents.reload(); }
    else if (input.key === 'F5') { e.preventDefault(); gameWin.webContents.reload(); }
  });

  gameWin.webContents.on('render-process-gone', (_e, d) => {
    console.error('[desktop] рендер упал:', d.reason);
    if (d.reason !== 'clean-exit') askRestart('Игра неожиданно завершилась');
  });
  gameWin.webContents.on('did-fail-load', (_e, code, desc) => {
    if (code === -3) return; // прервано навигацией
    dialog.showErrorBox('Ошибка загрузки', `Не удалось загрузить игру: ${desc} (${code})`);
  });

  gameWin.loadFile(path.join(WWW, 'index.html'));
  gameWin.on('closed', () => { gameWin = null; });
  return gameWin;
}

function askRestart(message) {
  if (!gameWin || gameWin.isDestroyed()) return;
  dialog.showMessageBox(gameWin, {
    type: 'question', buttons: ['Перезапустить', 'Выход'], defaultId: 0, cancelId: 1,
    title: 'Criminal RP', message, detail: 'Перезапустить игру?',
  }).then((r) => {
    if (r.response === 0) gameWin?.webContents.reload();
    else app.quit();
  });
}

// ---------- Окно лаунчера-сервера для друзей ----------
function createServerWindow() {
  const info = serverInfo;
  const w = new BrowserWindow({
    width: 560, height: 460, resizable: false, minimizable: true, maximizable: false,
    title: 'Criminal RP · Сервер для друзей',
    backgroundColor: '#0b0f17',
    icon: path.join(__dirname, 'build', 'icon.png'),
    autoHideMenuBar: true,
    parent: gameWin || undefined,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: false },
  });
  info.win = w;
  w.on('closed', () => { if (info.win === w) info.win = null; });
  w.loadFile(path.join(__dirname, 'server.html'), { query: { port: String(info.port), ips: JSON.stringify(info.ips) } });
  w.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/i.test(url)) shell.openExternal(url); return { action: 'deny' }; });
}

function buildMenu() {
  const template = [
    {
      label: 'Игра',
      submenu: [
        { label: 'Полный экран', accelerator: 'F11', click: () => gameWin?.setFullScreen(!gameWin.isFullScreen()) },
        { label: 'Перезагрузить', accelerator: 'F5', click: () => gameWin?.webContents.reload() },
        { type: 'separator' },
        {
          label: 'Сервер для друзей…', enabled: !!serverInfo,
          click: () => {
            if (!serverInfo) return;
            if (serverInfo.win && !serverInfo.win.isDestroyed()) { serverInfo.win.focus(); return; }
            createServerWindow();
          },
        },
        { type: 'separator' },
        { label: 'Выход', accelerator: IS_MAC ? 'Cmd+Q' : 'Alt+F4', role: 'quit' },
      ],
    },
    {
      label: 'Справка',
      submenu: [
        {
          label: 'Управление',
          click: () => gameWin?.webContents.send('crp:open-hints'),
        },
        {
          label: 'О Criminal RP',
          click: () => {
            dialog.showMessageBox(gameWin, {
              type: 'info', title: 'Criminal RP',
              message: `Criminal RP — ПК-версия ${app.getVersion()}`,
              detail: 'Ролевая игра в открытом городе.\nElectron ' + process.versions.electron + ' · Chromium ' + process.versions.chrome,
              buttons: ['OK'],
            });
          },
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---------- IPC ----------
ipcMain.handle('crp:server-info', () => (serverInfo ? { port: serverInfo.port, ips: serverInfo.ips } : null));
ipcMain.handle('crp:open-server-window', () => { if (serverInfo) createServerWindow(); });
ipcMain.handle('crp:window', (_e, action) => {
  if (!gameWin || gameWin.isDestroyed()) return;
  if (action === 'fullscreen') gameWin.setFullScreen(!gameWin.isFullScreen());
  else if (action === 'devtools') gameWin.webContents.toggleDevTools();
  else if (action === 'reload') gameWin.webContents.reload();
});

// ---------- Запуск ----------
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (gameWin) { if (gameWin.isMinimized()) gameWin.restore(); gameWin.focus(); }
  });

  app.whenReady().then(async () => {
    // свой сервер не должен конфликтовать с уже запущенным на 3000 порту
    const port = Number(process.env.CRP_PORT) || 3000;
    serverInfo = await startEmbeddedServer(port);
    gameWin = createGameWindow();
    // Окно «Сервер для друзей» — чтобы друзья в той же сети/Wi-Fi могли подключиться
    // с телефонов и ПК. Открывается само при запуске; закрыть можно крестиком.
    if (serverInfo) createServerWindow();
    buildMenu();

    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createGameWindow(); });
  });

  app.on('window-all-closed', () => { if (!IS_MAC) app.quit(); });
  app.on('before-quit', () => {
    try { serverInfo?.close?.(); } catch {}
  });
}
