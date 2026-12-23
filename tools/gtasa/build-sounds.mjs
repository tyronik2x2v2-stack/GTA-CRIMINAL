// Звуки и погода GTA SA для игры.
//   node tools/gtasa/build-sounds.mjs <папка game> <выходная папка>
// Пишет snd/*.wav + snd/index.json (моторы, оружие, удары, взрывы, вода, шаги, крики) и sky.json (цвета неба по часам и погоде).
// Файлы содержат оригинальные ресурсы: в открытый репозиторий не класть.
import fs from 'node:fs';
import { FLEET } from '../../www/js/fleet.js';
const [game, out] = process.argv.slice(2);
if (!out) { console.error('node tools/gtasa/build-sounds.mjs <game> <out>'); process.exit(1); }
fs.mkdirSync(out + '/snd', { recursive: true });
const cfg = (f) => fs.readFileSync(`${game}/audio/config/${f}`), pk = cfg('pakfiles.dat'), lk = cfg('banklkup.dat');
const paks = Array.from({ length: pk.length / 52 | 0 }, (_, i) => pk.toString('latin1', i * 52, i * 52 + 52).replace(/\0.*$/s, '').toLowerCase()), files = {};
function bank(i) {
  const p = paks[lk[i * 12]], f = (files[p] ??= fs.readFileSync(`${game}/audio/sfx/${p}`)), o = lk.readUInt32LE(i * 12 + 4), len = lk.readUInt32LE(i * 12 + 8), n = f.readUInt16LE(o);
  const h = Array.from({ length: n }, (_, k) => ({ at: f.readUInt32LE(o + 4 + k * 12), loop: f.readInt32LE(o + 8 + k * 12), rate: f.readUInt16LE(o + 12 + k * 12) }));
  return h.map((s, k) => ({ ...s, pcm: f.subarray(o + 4804 + s.at, o + 4804 + (k + 1 < n ? h[k + 1].at : len)) }));
}
const index = {};
let total = 0;
function save(name, s) {
  let pcm = s.pcm.subarray(0, s.pcm.length & ~1);
  if (s.loop < 0) { let e = pcm.length; while (e > 200 && Math.abs(pcm.readInt16LE(e - 2)) < 24) e -= 2; pcm = pcm.subarray(0, e); } // тишина в конце
  const h = Buffer.alloc(44); h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(s.rate, 24); h.writeUInt32LE(s.rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  fs.writeFileSync(`${out}/snd/${name}.wav`, Buffer.concat([h, pcm])); total += pcm.length;
  index[name] = s.loop >= 0 ? [1, +(s.loop / s.rate).toFixed(4)] : 1; // [петля, начало петли в секундах]
}
const eng = new Set(); for (const v of Object.values(FLEET)) for (const b of [v[16], v[17]]) if (b > 0) eng.add(b);
for (const b of eng) bank(b).slice(0, 3).forEach((s, k) => save(`e${b}_${k}`, s));
const take = (b, map) => { const B = bank(b); for (const [n, list] of Object.entries(map)) [].concat(list).forEach((k, i) => save(Array.isArray(list) ? `${n}_${i}` : n, B[k])); };
take(143, { gun_smg: [0, 1], tail_smg: 2, gun_rifle: [3, 4], tail_rifle: 5, gun_pistol: [6, 7], tail_pistol: 8, gun_shotgun: [21, 22], tail_shotgun: 23, gun_silenced: [24, 25], gun_sniper: [26, 27], reload_a: [32, 33], reload_b: [54, 55], punch: [36, 37, 38, 39], bat: [40, 41, 42, 43], whoosh: [63], boom_launch: 68 });
take(74, { ...Object.fromEntries(Array.from({ length: 10 }, (_, i) => ['horn' + i, i])), siren: 10, siren2: 11, horn_truck: 12 });
take(39, { crash: [20, 21, 22, 23, 24, 25, 26, 27, 28], glass: [5, 6, 7, 8, 9], skid: 0, skid_dirt: 1, skid_grass: 2, scrape: 3, thud: [12, 13, 33, 35] });
take(52, { fire: 0, explode_far: 1, explode: [3, 4] });
take(27, { ricochet: [19, 20, 21, 22], hit_body: [1, 2, 3], hit_hard: [4, 5, 6, 7] });
take(128, { splash: [0, 1, 2, 3, 4] });
take(105, { rain: 0, rain_car: 1 });
take(82, { city: [0, 2], night: [5] });
for (const [n, b] of [['step_hard', 5], ['step_soft', 3], ['step_grass', 6]]) bank(b).forEach((s, i) => save(`${n}_${i}`, s));
// крики боли: игрок, женщины, мужчины
for (const [n, b, from] of [['pain_p', 144, 14], ['pain_f', 145, 0], ['pain_m', 146, 0]]) bank(b).slice(from, from + 16).forEach((s, i) => save(`${n}_${i}`, s));
fs.writeFileSync(out + '/snd/index.json', JSON.stringify(index));

// погода: 23 набора по 8 часов суток. На час: зенит, горизонт, свет, облака, вода, дальность, туман
const W = [], lines = fs.readFileSync(game + '/data/timecyc.dat', 'latin1').split('\n');
for (const l of lines) { const t = l.trim(); if (/^\/{6,}/.test(t)) { W.push({ n: t.replace(/^\/+\s*/, ''), h: [] }); continue; } if (!t || t.startsWith('//') || !W.length) continue; const v = t.split(/\s+/).map(Number); if (v.length < 40) continue;
  W.at(-1).h.push({ amb: v.slice(0, 3), top: v.slice(9, 12), bot: v.slice(12, 15), sun: v.slice(15, 18), size: v[21], shadow: v[24], far: v[27], fog: v[28], cloud: v.slice(30, 33), low: v.slice(33, 36), water: v.slice(36, 40) }); }
fs.writeFileSync(out + '/sky.json', JSON.stringify(W.filter((w) => w.h.length === 8)));
console.log('звуков', Object.keys(index).length, (total / 1048576).toFixed(1), 'МБ; погод', W.map((w) => w.n + ':' + w.h.length).join(' '));
