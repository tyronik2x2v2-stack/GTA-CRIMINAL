import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { blocks, shielded } from '../../server/shield.js';

const p = (level, o = {}) => ({ acc: { name: 'P' + level, profile: { level } }, w: 0, ...o }), src = fs.readFileSync(new URL('../../server/server.js', import.meta.url), 'utf8');
test('новичка до 2 уровня нельзя ранить, обыскать, оштрафовать и задержать', () => {
  const nb = p(1), old = p(5), cop = p(4, { f: 'police' }); assert.ok(shielded(nb.acc)); assert.ok(!shielded(p(2).acc)); assert.ok(shielded({ profile: {} }));
  for (const a of ['hit', 'gun', 'boom', 'stun', 'fine', 'frisk', 'takegun', 'su', 'cuff']) { assert.match(blocks(old, nb, a) || '', /новичок/, a); assert.equal(blocks(old, p(2), a), null, a); }
  for (const a of ['hit', 'gun', 'boom']) assert.match(blocks(nb, old, a), /под защитой/, 'сам новичок тоже никого не ранит'); for (const a of ['heal', 'pass', 'givegun', 'lic', 'finepaid']) assert.equal(blocks(old, nb, a), null, a);
  nb.w = 2; assert.equal(blocks(cop, nb, 'cuff'), null, 'в розыске — можно задержать'); assert.match(blocks(cop, nb, 'gun'), /новичок/, 'но не убить');
});
test('сервер спрашивает защиту в каждом месте, где один игрок действует на другого', () => { for (const s of ["blocks(p, to, a)", "blocks(p, to, w.stun ? 'stun' : 'gun')", "blocks(p, q, 'boom')"]) assert.ok(src.includes(s), s); });
