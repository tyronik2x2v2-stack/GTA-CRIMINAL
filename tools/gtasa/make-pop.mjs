// Кто и на чём ездит в каждом районе: pedgrp.dat и cargrp.dat → www/js/population.js (только имена).
//   node tools/gtasa/make-pop.mjs <папка game> <папка с жителями>
import { readFileSync, writeFileSync } from 'node:fs';
const [game, peds] = process.argv.slice(2), have = new Set(JSON.parse(readFileSync(peds + '/index.json')));
const rows = (f, sep) => readFileSync(`${game}/data/${f}`, 'latin1').split('\n').map((l) => l.split('#')).filter((a) => a[0].trim() && a[1] !== undefined || /^[a-z]/i.test(a[0].trim())).map(([a, b]) => [a.trim().split(/[\s,]+/).filter(Boolean).map((s) => s.toLowerCase()), (b || '').trim()]);
const key = (c) => c.replace(/POPCYCLE_GROUP_/, '').replace(/\(.*/, '').trim().toLowerCase();
const P = {}; for (const [l, c] of rows('pedgrp.dat')) { const g = /Gang (\d+)/.exec(c); const k = g ? 'gang' + g[1] : key(c).split(' ')[0]; if (!l.length || (g && +g[1] > 8)) continue; (P[k] ??= []).push([...new Set(l.filter((n) => have.has(n)))]); }
const C = {}; for (const [l, c] of rows('cargrp.dat')) { const g = /Gang (\d+)/.exec(c); const k = g ? 'gang' + g[1] : key(c).split(' ')[0]; if (!l.length || (g && +g[1] > 8) || /cheat|boats/i.test(k)) continue; C[k] = l; }
const { FLEET } = await import('../../www/js/fleet.js'); for (const k in C) C[k] = C[k].filter((m) => FLEET[m] && FLEET[m][2] !== 'trailer');
const info = JSON.parse(readFileSync(peds + '/info.json')), F = {}; for (const [n, i] of Object.entries(info)) F[n] = [i.id, /woman|girl|pro$/.test(i.anim) || /FEMALE|PROSTITUTE/.test(i.type) ? 'f' : 'm', i.anim];
writeFileSync(new URL('../../www/js/population.js', import.meta.url), `// Население районов GTA San Andreas (имена). Собирается: tools/gtasa/make-pop.mjs
// группа → списки для Лос-Сантоса, Сан-Фиерро и Лас-Вентураса (если список один, он общий)
export const PEOPLE = {\n${Object.entries(P).map(([k, v]) => `  ${/^\w+$/.test(k) ? k : JSON.stringify(k)}: ${JSON.stringify(v)},`).join('\n')}\n};
// группа → машины
export const DRIVES = {\n${Object.entries(C).map(([k, v]) => `  ${k}: ${JSON.stringify(v)},`).join('\n')}\n};
// житель → [номер, пол, походка]
export const RESIDENTS = ${JSON.stringify(F)};\n`);
console.log(Object.entries(P).map(([k, v]) => k + ':' + v.map((l) => l.length)).join(' '), '|', Object.entries(C).map(([k, v]) => k + ':' + v.length).join(' '));
