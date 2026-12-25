// Сохранение настроек и аккаунтов в localStorage.
const SETTINGS_KEY = 'crp_settings';
const ACCOUNTS_KEY = 'crp_accounts';
const LAST_KEY = 'crp_last_account';

export const DEFAULT_SETTINGS = {
  graphics: 'medium',     // low | medium | high
  drawDistance: 200,
  streamDistance: 768,
  shadows: false,
  winter: true,           // снег на карте и новогодние украшения (только в сезон)
  showFps: false,
  volume: 0.7,
  voice: true, voiceVolume: 1, voiceRange: '1',
  sensitivity: 1.0,
  joystickSize: 1.0,
  steering: 'arrows', // руль на экране: arrows — две кнопки, joystick — джойстик
  buttonsOpacity: 0.8,
  chatLines: 7,
  chatSize: 1.0,
  chatFade: 15,           // через сколько секунд гаснут старые строки чата (0 — никогда)
  chatTime: false,        // время у сообщений в ленте чата
  layout: null,           // своё расположение кнопок: { id: { x, y, s, o } } (см. layout.js)
  nametags: true,
  serverUrl: '',
  vibration: true,
  camView: 'close',       // fp (от первого лица) | close | normal | far
};

export function loadSettings() {
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}
export function saveSettings(s) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
}

function loadAccounts() {
  try { return JSON.parse(localStorage.getItem(ACCOUNTS_KEY) || '{}'); } catch { return {}; }
}

async function hash(text) {
  if (crypto?.subtle) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  let h = 0;
  for (const c of text) h = (h * 31 + c.charCodeAt(0)) | 0;
  return 'x' + h;
}

export function newProfile(name, gender, skin, age) {
  return {
    name, gender, skin, age,
    cash: 50, bank: 0,
    level: 1, exp: 0, playedMin: 0,
    health: 100, armor: 0, hunger: 100,
    licenses: { car: false },
    cars: [],            // {model, color, fuel}
    house: null,         // id дома
    inv: { burger: 1, water: 1, medkit: 0, repair: 0, canister: 0, lockpick: 0, bottle: 0 },
    faction: null, frank: 1, fexp: 0, civSkin: skin, wardrobe: [],
    wanted: 0, jailT: 0,
    fines: [], paidFines: [], fineTotal: 0, fineN: 0,   // штрафы: неоплаченные, оплаченные (чеки), сколько выписано всего
    treasury: 0, treasuryN: 0, bankLog: [],              // казна штата и выписка по счёту
    pos: null,
    jobStats: {},
    jobXp: {}, payAt: 0, payNext: 0, payN: 0, paySlot: 0,  // опыт работы по каждой работе и отметки PayDay (по общему времени игры)
    created: Date.now(), bumStart: true,
    weapons: {}, wsel: '',  // оружие: { pistol: патронов } и что в руках
  };
}

export async function registerAccount(server, name, password, profile) {
  const acc = loadAccounts();
  const key = server + ':' + name.toLowerCase();
  if (acc[key]) return { ok: false, error: 'Этот ник уже занят на сервере' };
  acc[key] = { pass: await hash(name + ':' + password), profile };
  localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(acc));
  localStorage.setItem(LAST_KEY, JSON.stringify({ server, name }));
  return { ok: true, profile };
}

export async function loginAccount(server, name, password) {
  const acc = loadAccounts();
  const rec = acc[server + ':' + name.toLowerCase()];
  if (!rec) return { ok: false, error: 'Аккаунт не найден. Зарегистрируйтесь.' };
  if (rec.pass !== (await hash(name + ':' + password))) return { ok: false, error: 'Неверный пароль' };
  localStorage.setItem(LAST_KEY, JSON.stringify({ server, name }));
  return { ok: true, profile: migrateProfile(rec.profile) };
}

// вход по «Запомнить меня» для оффлайн-аккаунтов (пароль уже проверялся на этом устройстве)
export function loginLocal(server, name) {
  const rec = loadAccounts()[server + ':' + name.toLowerCase()];
  if (!rec) return { ok: false, error: 'Аккаунт не найден. Зарегистрируйтесь.' };
  localStorage.setItem(LAST_KEY, JSON.stringify({ server, name }));
  return { ok: true, profile: migrateProfile(rec.profile) };
}

// «Запомнить меня»: { [сервер]: { name, token? } } — для сетевых серверов хранится токен устройства, не пароль
const REM_KEY = 'crp_remember';
const loadRem = () => { try { return JSON.parse(localStorage.getItem(REM_KEY)) || {}; } catch { return {}; } };
export const getRemember = (server) => loadRem()[server] || null;
export const hasRemember = () => Object.keys(loadRem()).length > 0;
export function setRemember(server, v) { const r = loadRem(); r[server] = v; localStorage.setItem(REM_KEY, JSON.stringify(r)); }
export function forgetRemember(server) {
  if (server === undefined) { localStorage.removeItem(REM_KEY); return; }
  const r = loadRem(); delete r[server]; localStorage.setItem(REM_KEY, JSON.stringify(r));
}

// Старые аккаунты (до 2.1): все начинают бездомными, как в RP-проектах
export function migrateProfile(p) {
  if (p && !p.bumStart) {
    p.bumStart = true;
    if (!p.faction) { p.skin = p.gender === 'f' ? 16 : 0; p.civSkin = p.skin; }
    p.wardrobe = p.wardrobe || [];
  }
  if (p) {
    // поля, которых не было в старых сохранениях
    if (!Array.isArray(p.fines)) p.fines = [];
    if (!Array.isArray(p.paidFines)) p.paidFines = [];
    if (!Array.isArray(p.bankLog)) p.bankLog = [];
    for (const k of ['fineTotal', 'fineN', 'treasury', 'treasuryN']) if (!(p[k] >= 0)) p[k] = 0;
  }
  return p;
}

export function accountExists(server, name) {
  return !!loadAccounts()[server + ':' + name.toLowerCase()];
}

export function saveProfile(server, profile) {
  const acc = loadAccounts();
  const key = server + ':' + profile.name.toLowerCase();
  if (!acc[key]) return;
  acc[key].profile = profile;
  localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(acc));
}

export function lastAccount() {
  try { return JSON.parse(localStorage.getItem(LAST_KEY) || 'null'); } catch { return null; }
}

export function resetAll() {
  localStorage.removeItem(ACCOUNTS_KEY);
  localStorage.removeItem(LAST_KEY);
  localStorage.removeItem(SETTINGS_KEY);
}
