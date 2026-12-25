// Хранилище аккаунтов и мира.
// DATABASE_URL задан → Postgres (Neon / Supabase / Render Postgres, данные не теряются при перезапуске).
// Иначе → JSON-файлы в DATA_DIR (по умолчанию server/data) — для своего ПК или VPS.
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DATA_DIR = process.env.DATA_DIR || join(fileURLToPath(new URL('.', import.meta.url)), 'data');
// Пространство миров: второй сервер (VX_NS=ru2) пишется в ту же базу, но с префиксом —
// аккаунты и KV изолированы, мир начинается с чистого листа. Основной сервер: VX_NS не задан.
const NS = (process.env.VX_NS || '').trim();
const px = (k) => (NS ? NS + ':' + k : k);
const ownKey = (storeKey) => (NS ? storeKey.startsWith(NS + ':') : !storeKey.includes(':'));

class FileStore {
  async init() {
    await mkdir(DATA_DIR, { recursive: true });
    this.file = join(DATA_DIR, 'db.json');
    try { this.data = JSON.parse(await readFile(this.file, 'utf8')); } catch { this.data = {}; }
    this.data.accounts ||= {};
    this.data.kv ||= {};
    this.dirty = false;
    setInterval(() => this.flush(), 3000).unref();
    const bye = async () => { await this.flush(); process.exit(0); };
    process.once('SIGINT', bye); process.once('SIGTERM', bye);
    console.log('Хранилище: файл', this.file);
  }
  async flush() {
    if (!this.dirty) return;
    this.dirty = false;
    const tmp = this.file + '.tmp';
    await writeFile(tmp, JSON.stringify(this.data));
    await rename(tmp, this.file);
  }
  async getAccount(key) { return this.data.accounts[px(key)] || null; }
  async putAccount(key, acc) { this.data.accounts[px(key)] = acc; this.dirty = true; }
  async allAccounts() { return Object.entries(this.data.accounts).filter(([k]) => ownKey(k)).map(([, v]) => v); }
  async getKV(k) { return this.data.kv[px(k)] ?? null; }
  async putKV(k, v) { this.data.kv[px(k)] = v; this.dirty = true; }
}

class PgStore {
  async init() {
    const { default: pg } = await import('pg');
    this.pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: /localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL) ? false : { rejectUnauthorized: false }, max: 4 });
    await this.pool.query('CREATE TABLE IF NOT EXISTS crp_accounts (name TEXT PRIMARY KEY, data JSONB NOT NULL)');
    await this.pool.query('CREATE TABLE IF NOT EXISTS crp_kv (k TEXT PRIMARY KEY, v JSONB NOT NULL)');
    this.cache = new Map();
    this.pending = new Map();
    setInterval(() => this.flush(), 3000).unref();
    const bye = async () => { await this.flush(); process.exit(0); };
    process.once('SIGINT', bye); process.once('SIGTERM', bye);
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
    const k = px(key);
    if (this.cache.has('a:' + k)) return this.cache.get('a:' + k);
    const r = await this.pool.query('SELECT data FROM crp_accounts WHERE name=$1', [k]);
    const v = r.rows[0]?.data || null;
    if (v) this.cache.set('a:' + k, v);
    return v;
  }
  async putAccount(key, acc) { this.cache.set('a:' + px(key), acc); this.pending.set('a:' + px(key), acc); }
  async allAccounts() { return (await this.pool.query('SELECT name, data FROM crp_accounts')).rows.filter((r) => ownKey(r.name)).map((r) => r.data); }
  async getKV(k) {
    const kk = px(k);
    if (this.cache.has('k:' + kk)) return this.cache.get('k:' + kk);
    const r = await this.pool.query('SELECT v FROM crp_kv WHERE k=$1', [kk]);
    const v = r.rows[0]?.v ?? null;
    this.cache.set('k:' + kk, v);
    return v;
  }
  async putKV(k, v) { this.cache.set('k:' + px(k), v); this.pending.set('k:' + px(k), v); }
}

export async function openStore() {
  const s = process.env.DATABASE_URL ? new PgStore() : new FileStore();
  await s.init();
  return s;
}
