// Изоляция миров в общей базе: VX_NS префиксирует аккаунты и KV (второй сервер — всё с нуля).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'vxdb-'));
process.env.DATA_DIR = dir;
process.env.VX_NS = 'ru2';
delete process.env.DATABASE_URL;
const { openStore } = await import('../../server/db.js');

test('VX_NS: запись идёт с префиксом, чтение прозрачно', async () => {
  const s = await openStore();
  await s.putAccount('ivan_petrov', { name: 'Ivan_Petrov', cash: 100 });
  await s.putKV('houses', { 5: 'Ivan_Petrov' });
  assert.deepEqual(await s.getAccount('ivan_petrov'), { name: 'Ivan_Petrov', cash: 100 });
  assert.deepEqual(await s.getKV('houses'), { 5: 'Ivan_Petrov' });
  assert.equal((await s.allAccounts()).length, 1);
  await s.flush();
  const raw = JSON.parse(readFileSync(join(dir, 'db-ru2.json'), 'utf8'));
  assert.deepEqual(Object.keys(raw.accounts), ['ru2:ivan_petrov'], 'аккаунт лежит в своём пространстве');
  assert.deepEqual(Object.keys(raw.kv), ['ru2:houses'], 'KV мира — тоже с префиксом');
});
