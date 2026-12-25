// Клады: 60 холмиков из Arizona на нашей карте — число, расстановка, викторина и награды.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { QUIZ, quizOf, rewardOf, normAns, TREASURE_CD } = await import('../../www/js/treasures.js');
const src = readFileSync(new URL('../../www/js/gtasa-places.js', import.meta.url), 'utf8');

const treasures = [...src.match(/"treasures":\[([^\]]*)\]/)[1].matchAll(/\{"x":(-?[\d.]+),"z":(-?[\d.]+)\}/g)].map((m) => ({ x: Number(m[1]), z: Number(m[2]) }));
const pois = [...src.matchAll(/\{"type":"([^"]+)","name":"([^"]*)","x":(-?[\d.]+),"y":([\d.]+),"z":(-?[\d.]+)/g)].map((m) => ({ x: Number(m[3]), z: Number(m[5]) }));

test('кладов ровно 60, они далеко друг от друга и не у края карты', () => {
  assert.equal(treasures.length, 60);
  for (const t of treasures) assert.ok(Math.abs(t.x) < 3100 && Math.abs(t.z) < 3100, JSON.stringify(t));
  let mind = Infinity;
  for (let i = 0; i < treasures.length; i++) for (let j = i + 1; j < treasures.length; j++)
    mind = Math.min(mind, Math.hypot(treasures[i].x - treasures[j].x, treasures[i].z - treasures[j].z));
  assert.ok(mind >= 120, `ближайшие клады в ${mind.toFixed(0)} м`);
});

test('каждый клад в досягаемости: рядом есть точка карты (не океан)', () => {
  for (const t of treasures) {
    const d = Math.min(...pois.map((p) => Math.hypot(p.x - t.x, p.z - t.z)));
    assert.ok(d < 500, `клад ${JSON.stringify(t)}: ближайшая точка в ${d.toFixed(0)} м`);
  }
});

test('викторина: два тайника из пяти с вопросом, вопросы разные', () => {
  assert.ok(QUIZ.length >= 12);
  assert.ok(quizOf(0) && quizOf(1) && quizOf(5) && quizOf(6));
  assert.equal(quizOf(2), null);
  assert.equal(quizOf(3), null);
  assert.equal(quizOf(4), null);
  const qs = new Set(Array.from({ length: 60 }, (_, i) => quizOf(i)?.[0]).filter(Boolean));
  assert.ok(qs.size >= 10, `разных вопросов: ${qs.size}`);
});

test('ответы: регистр, пунктуация и ё не мешают', () => {
  assert.equal(normAns('Париж!'), 'париж');
  assert.equal(normAns('ЁЛКА '), 'елка');
  assert.equal(normAns('Los-Santos'), 'los santos');
  const hero = QUIZ.find((q) => q[1].includes('сиджей'));
  assert.ok(hero[1].includes(normAns('CJ')));
});

test('награды: детерминированы, в пределах $400–$1999, с кулдауном 12 часов', () => {
  assert.equal(rewardOf(7), rewardOf(7));
  for (let i = 0; i < 60; i++) assert.ok(rewardOf(i) >= 400 && rewardOf(i) <= 1999, `i=${i}`);
  assert.equal(new Set(Array.from({ length: 60 }, (_, i) => rewardOf(i))).size, 60);
  assert.equal(TREASURE_CD, 12 * 3600e3);
});
