// Хранилище аккаунтов и мира.
// DATABASE_URL задан → Postgres (Neon / Supabase / Render Postgres, данные не теряются при перезапуске).
// Иначе → JSON-файлы в DATA_DIR (по умолчанию server/data) — для своего ПК или VPS.
// Два мира в одном процессе: основной стор (без префикса) и «Русская зима» (ns 'ru2').
// Ключи второго мира хранятся с префиксом ru2: — аккаунты и KV полностью изолированы.
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AsyncLocalStorage } from 'node:async_hooks';

const DATA_DIR = process.env.DATA_DIR || join(fileURLToPath(new URL('.', import.meta.url)), 'data');
const ENV_NS = (process.env.VX_NS || '').trim();

// Контекст текущего мира (AsyncLocalStorage): фоновые таймеры модулей наследуют мир,
// в котором был вызван init модуля. В обработчиках сообщений мир выставляется вручную (let W).
export const als = new AsyncLocalStorage();

// Прокси-состояние модуля: читает/пишет таблицу мира из ctx.st(<имя>) — так singleton-модули
// (city/family/market/bank/territory/donate/fun) работают в обоих мирах без переписывания.
export function stProxy(get) {
  return new Proxy({}, {
    get: (t, k) => { const s = get(); return s ? Reflect.get(s, k, s) : undefined; },
    set: (t, k, v) => { const s = get(); return s ? Reflect.set(s, k, v, s) : false; },
    has: (t, k) => { const s = get(); return !!s && k in s; },
    deleteProperty: (t, k) => { const s = get(); return s ? Reflect.deleteProperty(s, k) : false; },
    ownKeys: () => Object.keys(get() || {}),
    getOwnPropertyDescriptor: (t, k) => { const s = get(); return s && k in s ? { configurable: true, enumerable: true, writable: true, value: s[k] } : undefined; },
  });
}

// Прокси стора: db.getAccount(...) и т.п. всегда идут в стор ТЕКУЩЕГО мира.
export function dbProxy(get) {
  return new Proxy({}, {
    get: (t, k) => { const s = get(); if (!s) return undefined; const v = s[k]; return typeof v === 'function' ? (...a) => v.apply(s, a) : v; },
  });
}

const allStores = [];
let byeSet = false;
function regStore(s) {
  allStores.push(s);
  if (byeSet) return; byeSet = true;
  const bye = async () => { for (const x of allStores) { try { await x.flush(); } catch {} } process.exit(0); };
  process.once('SIGINT', bye); process.once('SIGTERM', bye);
}

class FileStore {
  constructor(ns) { this.ns = ns; }
  px(k) { return this.ns ? this.ns + ':' + k : k; }
  ownKey(k) { return this.ns ? k.startsWith(this.ns + ':') : !k.includes(':'); }
  async init() {
    await mkdir(DATA_DIR, { recursive: true });
    this.file = join(DATA_DIR, this.ns ? `db-${this.ns}.json` : 'db.json');
    try { this.data = JSON.parse(await readFile(this.file, 'utf8')); } catch { this.data = {}; }
    this.data.accounts ||= {};
    this.data.kv ||= {};
    this.dirty = false;
    setInterval(() => this.flush(), 3000).unref();
    regStore(this);
    console.log('Хранилище: файл', this.file);
  }
  async flush() {
    if (!this.dirty) return;
    this.dirty = false;
    const tmp = this.file + '.tmp';
    await writeFile(tmp, JSON.stringify(this.data));
    await rename(tmp, this.file);
  }
  async getAccount(key) { return this.data.accounts[this.px(key)] || null; }
  async putAccount(key, acc) { this.data.accounts[this.px(key)] = acc; this.dirty = true; }
  async allAccounts() { return Object.entries(this.data.accounts).filter(([k]) => this.ownKey(k)).map(([, v]) => v); }
  async getKV(k) { return this.data.kv[this.px(k)] ?? null; }
  async putKV(k, v) { this.data.kv[this.px(k)] = v; this.dirty = true; }
}

class PgStore {
  constructor(ns) { this.ns = ns; }
  px(k) { return this.ns ? this.ns + ':' + k : k; }
  ownKey(k) { return this.ns ? k.startsWith(this.ns + ':') : !k.includes(':'); }
  async init() {
    const { default: pg } = await import('pg');
    this.pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: /localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL) ? false : { rejectUnauthorized: false }, max: 4 });
    await this.pool.query('CREATE TABLE IF NOT EXISTS crp_accounts (name TEXT PRIMARY KEY, data JSONB NOT NULL)');
    await this.pool.query('CREATE TABLE IF NOT EXISTS crp_kv (k TEXT PRIMARY KEY, v JSONB NOT NULL)');
    this.cache = new Map();
    this.pending = new Map();
    setInterval(() => this.flush(), 3000).unref();
    regStore(this);
    console.log('Хранилище: Postgres');
  }
  async flush() {
    const list = [...this.pending.entries()];
    this.pending.clear();
    for (const [k, v] of list) {
      try {
        if (k.startsWith('a:')) await this.pool.query('INSERT INTO crp_accounts(name,data) VALUES($1,$2) ON CONFLICT(name) DO UPDATE SET data=$2', [k.slice(2), v]);
        else await this.pool.query('INSERT INTO crp_kv(k,v) VALUES($1,$2) ON CONFLICT(k) DO UPDATE SET v=$2', [k.slice(2), JSON.stringify(v)]);
      } catch (e) { console.error('DB write', e.message); this.pending.set(k, v); }
    }
  }
  async getAccount(key) {
    const k = this.px(key);
    if (this.cache.has('a:' + k)) return this.cache.get('a:' + k);
    const r = await this.pool.query('SELECT data FROM crp_accounts WHERE name=$1', [k]);
    const v = r.rows[0]?.data || null;
    if (v) this.cache.set('a:' + k, v);
    return v;
  }
  async putAccount(key, acc) { this.cache.set('a:' + this.px(key), acc); this.pending.set('a:' + this.px(key), acc); }
  async allAccounts() { return (await this.pool.query('SELECT name, data FROM crp_accounts')).rows.filter((r) => this.ownKey(r.name)).map((r) => r.data); }
  async getKV(k) {
    const kk = this.px(k);
    if (this.cache.has('k:' + kk)) return this.cache.get('k:' + kk);
    const r = await this.pool.query('SELECT v FROM crp_kv WHERE k=$1', [kk]);
    const v = r.rows[0]?.v ?? null;
    this.cache.set('k:' + kk, v);
    return v;
  }
  async putKV(k, v) { this.cache.set('k:' + this.px(k), v); this.pending.set('k:' + this.px(k), v); }
}

export async function openStore(opts = {}) {
  const ns = opts.ns !== undefined ? opts.ns : ENV_NS;
  const s = process.env.DATABASE_URL ? new PgStore(ns) : new FileStore(ns);
  await s.init();
  return s;
}
