// Файлы GTA San Andreas (assets/gta): люди, машины, оружие, движения, звуки, небо.
// ПК и Android скачивают их сами, и страница читает их обычным адресом. На iPhone и в браузере их качает сама страница
// по тому же открытому списку (assets/private.json) и держит в памяти устройства (IndexedDB) — новая сборка приложения не нужна.
import { inflateSync } from '../lib/inflate.js';
import { GameError, httpError } from './errors.js';
import { SAME_AS } from './owncars.js';

const DIR = 'assets/gta/', DB = 'vx_gta';
// эти машины игры — те же модели, что и в общем парке
const SAME = { humvee: 'fbiranch', ...SAME_AS };
export const carKey = (model) => SAME[model] || model;
const selfShell = () => !!(window.VxNative || window.vxPost); // оболочка качает файлы сама
// Google Диск не отдаёт файлы страницам. Их передаёт приложение iPhone (tools/ios/main.m) или сервер игры (server/server.js) — адрес один и тот же;
// прежнее приложение iPhone этого не умеет, для него есть официальный сервер.
const SOURCES = ['', 'https://vexorium-eu.onrender.com/'];
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

// ---------- хранилище ----------
let db = null;
const ask = (r) => new Promise((ok, bad) => { r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error); });
function open() {
  return (db ??= new Promise((ok, bad) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('files'); r.result.createObjectStore('packs'); };
    r.onsuccess = () => { r.result.onclose = r.result.onversionchange = () => { r.result.close(); db = null; }; ok(r.result); };
    r.onerror = () => bad(r.error);
  }).catch((e) => { db = null; throw e; }));
}
const read = async (store, key) => ask((await open()).transaction(store).objectStore(store).get(key));
async function write(store, list) {
  const t = (await open()).transaction(store, 'readwrite'), s = t.objectStore(store);
  for (const [k, v] of list) s.put(v, k);
  await new Promise((ok, bad) => { t.oncomplete = ok; t.onabort = t.onerror = () => bad(t.error || new Error('Запись прервана')); });
}

// ---------- пакет ----------
// Список файлов пакета (формат — tools/ios/mappack.h): [имя, начало сжатых данных, их длина, размер файла]
export function packFiles(u) {
  const v = new DataView(u.buffer, u.byteOffset, u.byteLength), text = new TextDecoder(), bad = () => { throw new GameError('data', 'пакет файлов игры повреждён'); }, out = [];
  if (u.length < 24 || text.decode(u.subarray(0, 8)) !== 'VXMAP01\n') bad();
  let o = 24;
  for (let i = v.getUint32(20, true); i > 0; i--) {
    if (o + 14 > u.length) bad();
    const nl = v.getUint16(o, true), size = v.getUint32(o + 2, true), packed = v.getUint32(o + 6, true), at = o + 14 + nl;
    o = at + packed; if (o > u.length) bad();
    out.push([text.decode(u.subarray(at - nl, at)), at, packed, size]);
  }
  return out;
}
export const unpack = (data, size) => inflateSync(new Uint8Array(data), { out: new Uint8Array(size) });

// ---------- скачивание ----------
const packCache = {};
async function packList(dir = 'gta') {
  if (packCache[dir]) return packCache[dir];
  const r = await fetch('assets/private.json', { cache: 'no-store' }); if (!r.ok) throw httpError(r.status, 'список файлов');
  return (packCache[dir] = (await r.json()).packs.filter((p) => p.dir === dir));
}
// отдаёт ли файлы сама программа (ПК, Android, сервер разработчика)
let served = null;
const isServed = () => (served ??= fetch(DIR + 'peds/index.json', { cache: 'no-store' }).then((r) => r.ok ? r.json() : null).then((l) => Array.isArray(l) && l.length > 0).catch(() => false));
const missing = async (dir = 'gta') => { const out = []; for (const p of await packList(dir)) if (await read('packs', p.id) !== p.sha) out.push(p); return out; };

// Сколько ещё нужно скачать странице (0 — всё на месте или качает оболочка)
export async function gtaNeed(dir = 'gta') {
  served = null; // оболочка могла только что докачать файлы
  if (dir === 'gta' && (selfShell() || await isServed())) return 0; // папки-оболочки — только для основного набора
  return (await missing(dir)).reduce((s, p) => s + p.size, 0);
}
async function pull(url, p, onBytes) {
  const u = new Uint8Array(p.size), ctl = new AbortController(); let n = 0, timer = 0;
  const alive = () => { clearTimeout(timer); timer = setTimeout(() => ctl.abort(), n ? 45000 : 90000); };
  try {
    alive();
    const r = await fetch(url, { signal: ctl.signal, credentials: 'omit', cache: 'no-store' }); if (!r.ok) throw httpError(r.status, 'файлы игры');
    for (const s = r.body.getReader(); ;) {
      const { done, value } = await s.read(); if (done) break;
      alive(); if (n + value.length > u.length) throw new GameError('data', 'файлы игры: другой размер');
      u.set(value, n); n += value.length; onBytes(n);
    }
  } finally { clearTimeout(timer); }
  if (n !== u.length) throw new GameError(n < 1e6 ? 'http' : 'net', 'файлы игры получены не полностью');
  const sum = await globalThis.crypto?.subtle?.digest('SHA-256', u).catch(() => null); // без защищённого адреса недоступно: остаются размер и разбор пакета
  if (sum && [...new Uint8Array(sum)].map((b) => b.toString(16).padStart(2, '0')).join('') !== p.sha) throw new GameError('data', 'файлы игры повреждены при скачивании');
  return u;
}
async function pullAny(p, onBytes) {
  const urls = SOURCES.map((s) => s + 'gtapack/' + p.id), own = urls[0]; let err = null;
  for (let i = 0; i < 3 && urls.length; i++) {
    if (i) await wait(1500 * i);
    for (const u of [...urls]) {
      try { return await pull(u, p, onBytes); } catch (e) { if (e.kind === 'missing') urls.splice(urls.indexOf(u), 1); if (!err || e.kind !== 'missing') err = e; }
    }
  }
  // приложение этого адреса не знает, а сервер не помог: повтор не поможет, нужна новая сборка (без интернета — обычная ошибка сети)
  if (!urls.includes(own) && navigator.onLine !== false) throw err.kind === 'missing' ? err : new GameError('missing', 'файлы игры: ' + err.message);
  throw err;
}
let running = null;
export const gtaDownload = (onProgress, dir = 'gta', prefix = '') => (running ??= (async () => {
  const l = await missing(dir), all = l.reduce((s, p) => s + p.size, 0) || 1; let had = 0;
  navigator.storage?.persist?.().catch(() => {});
  for (const p of l) {
    const u = await pullAny(p, (n) => onProgress?.((had + n) / all * 0.94, had + n, all));
    const files = packFiles(u);
    for (let i = 0; i < files.length; i += 40) {
      await write('files', files.slice(i, i + 40).map(([name, at, packed, size]) => [prefix + name, { size, data: u.slice(at, at + packed).buffer }]));
    }
    await write('packs', [[p.id, p.sha]]); // отметка — последней: оборванная запись начнётся заново
    had += p.size;
  }
  onProgress?.(1, all, all);
})().finally(() => { running = null; }));

// ---------- чтение ----------
export async function gtaBytes(name) {
  if (await isServed()) {
    for (let i = 0; ; i++) {
      try { const r = await fetch(DIR + name); if (!r.ok) throw httpError(r.status, DIR + name); return await r.arrayBuffer(); } catch (e) { if (i >= 2 || e.kind === 'missing') throw e; await wait(500 * (i + 1)); }
    }
  }
  return packBytes(name);
}
// Байты напрямую из скачанного пакета, без проверки «отдаёт ли папка»: карта «Русской зимы» (gtaru/)
export async function packBytes(name) {
  const f = await read('files', name).catch(() => null);
  if (!f) throw new GameError('missing', 'нет файла ' + DIR + name + ', обновите игру');
  return unpack(f.data, f.size).buffer;
}
export const gtaJson = async (name) => JSON.parse(new TextDecoder().decode(await gtaBytes(name)));
// Модель GLB. Картинки жителей лежат рядом отдельными файлами (peds/tex) — их адреса берутся от папки модели
export async function gtaGlb(loader, name) {
  const buf = await gtaBytes(name), dir = name.slice(0, name.lastIndexOf('/') + 1);
  if (await isServed()) { const g = await loader.parseAsync(buf, DIR + dir); delete g.parser; return g; }
  const v = new DataView(buf), info = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, v.getUint32(12, true)))), urls = [];
  try {
    for (const im of info.images || []) if (im.uri && !/^(data|blob):/.test(im.uri)) urls.push(im.uri = await blobUrl(dir + im.uri));
    const g = await loader.parseAsync(urls.length ? withInfo(buf, info) : buf, ''); delete g.parser; return g;
  } finally { for (const u of urls) URL.revokeObjectURL(u); }
}
// тот же GLB с другим описанием (JSON), двоичная часть без изменений
export function withInfo(buf, info) {
  const j = new TextEncoder().encode(JSON.stringify(info)), len = Math.ceil(j.length / 4) * 4, rest = new Uint8Array(buf, 20 + new DataView(buf).getUint32(12, true));
  const out = new Uint8Array(20 + len + rest.length), v = new DataView(out.buffer);
  out.set(new Uint8Array(buf, 0, 20)); out.fill(32, 20, 20 + len); out.set(j, 20); out.set(rest, 20 + len);
  v.setUint32(8, out.length, true); v.setUint32(12, len, true);
  return out.buffer;
}
const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', png: 'image/png' };
const blobUrl = async (name) => URL.createObjectURL(new Blob([await gtaBytes(name)], { type: MIME[/\w+$/.exec(name)[0].toLowerCase()] || 'image/png' }));
export async function gtaTexture(loader, name) {
  const url = await blobUrl(name);
  try { return await loader.loadAsync(url); } finally { URL.revokeObjectURL(url); }
}
