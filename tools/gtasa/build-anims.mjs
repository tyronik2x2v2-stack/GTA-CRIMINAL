// Перенос анимаций GTA San Andreas в вид, понятный игре.
//   node tools/gtasa/build-anims.mjs <папка game> <выход .json>
// Для каждой кости хранится мировой поворот относительно T-позы, поэтому клип накладывается
// на любой скелет игры без подгонки. Файл содержит оригинальные ресурсы: в открытый репозиторий не класть.
import { readFileSync, writeFileSync } from 'node:fs';
import * as THREE from '../../www/lib/three.module.min.js';
import { ImgSet } from './rw.mjs';
import { parseIfp } from './ifp.mjs';

const [game, outFile] = process.argv.slice(2);
if (!outFile) { console.error('node tools/gtasa/build-anims.mjs <game> <out.json>'); process.exit(1); }
const FPS = 30;
const PED = `idle_stance idle_armed walk_player walk_civi walk_armed walk_old walk_fat walk_gang1 walk_gang2 walk_drunk run_player run_civi run_armed sprint_civi sprint_panic run_stop
woman_idlestance woman_walknorm woman_walksexy woman_run woman_runpanic jump_launch jump_glide jump_land fall_fall fall_glide fall_land
gun_stand gunmove_fwd gunmove_bwd gunmove_l gunmove_r weapon_crouch guncrouchfwd guncrouchbwd fighta_1 fighta_2 fighta_3 fightidle hita_1 hit_front ko_shot_front ko_shot_face ko_skid_back getup getup_front handsup cower idle_tired idle_chat
phone_in phone_talk phone_out car_align_lhs car_align_rhs car_open_lhs car_open_rhs car_getin_lhs car_getin_rhs car_closedoor_lhs car_closedoor_rhs car_getout_lhs car_getout_rhs car_close_lhs car_close_rhs
car_pullout_lhs car_pullout_rhs car_jackedlhs car_jackedrhs car_sit car_sitp car_lb drive_l drive_r car_fallout_lhs car_fallout_rhs driveby_l driveby_r drivebyl_l`.split(/\s+/);
const IMG = {
  colt45: 'colt45_fire colt45_fire_2hands colt45_reload', rifle: 'rifle_fire rifle_load', shotgun: 'shotgun_fire', uzi: 'uzi_fire uzi_reload', buddy: 'buddy_fire buddy_reload',
  baseball: 'bat_1 bat_2 bat_3 bat_idle', bikes: 'bikes_ride bikes_still bikes_left bikes_right bikes_jumponl bikes_getofflhs bikes_back', bikev: 'bikev_ride bikev_still bikev_jumponl bikev_getofflhs', bmx: 'bmx_ride bmx_still bmx_pedal bmx_sprint bmx_jumponl bmx_getofflhs', quad: 'quad_ride quad_geton_lhs quad_getoff_lhs', wayfarer: 'wf_ride wf_jumponl wf_getofflhs', bikeh: 'bikeh_ride bikeh_jumponl bikeh_getofflhs', biked: 'biked_ride biked_jumponl biked_getofflhs',
  parachute: 'fall_skydive fall_skydive_accel para_open para_float para_steerl para_steerr para_land', spraycan: 'spraycan_fire', gymnasium: 'gym_tread_jog gym_tread_sprint gym_bike_pedal gym_bike_fast', benchpress: 'gym_bp_geton gym_bp_up_smooth gym_bp_down gym_bp_getoff', freeweights: 'gym_free_a gym_free_up_smooth gym_free_down gym_free_loop',
  casino: 'slot_plyr slot_wait slot_win_out slot_lose_out', grenade: 'weapon_start_throw weapon_throw', rocket: 'idle_rocket rocketfire run_rocket walk_rocket', sniper: 'weapon_sniper', swim: 'swim_tread swim_crawl swim_breast', carry: 'crry_prtial liftup putdwn',
};
const MAP = { 1: 'Hips', 2: 'Spine', 3: 'Spine1', 4: 'Neck', 5: 'Head', 31: 'LeftShoulder', 32: 'LeftArm', 33: 'LeftForeArm', 34: 'LeftHand', 21: 'RightShoulder', 22: 'RightArm', 23: 'RightForeArm', 24: 'RightHand', 41: 'LeftUpLeg', 42: 'LeftLeg', 43: 'LeftFoot', 44: 'LeftToeBase', 51: 'RightUpLeg', 52: 'RightLeg', 53: 'RightFoot', 54: 'RightToeBase', 35: 'LeftFinger', 25: 'RightFinger', 36: 'LeftFinger2', 26: 'RightFinger2' };
const NEXT = { 2: 3, 3: 4, 32: 33, 33: 34, 34: 35, 22: 23, 23: 24, 24: 25, 41: 42, 42: 43, 51: 52, 52: 53 };
const Q = (a) => new THREE.Quaternion(...a).normalize(), V = (a) => new THREE.Vector3(...a);

// --- скелет пешехода ---
function skeleton(b) {
  function* ch(o, e) { while (o + 12 <= e) { const t = b.readUInt32LE(o), s = b.readUInt32LE(o + 4); yield { t, o: o + 12, e: o + 12 + s }; o += 12 + s; } }
  const kid = (c, t) => { for (const x of ch(c.o, c.e)) if (x.t === t) return x; return null; };
  const fl = kid(kid({ o: 0, e: b.length }, 0x10), 0x0e), st = kid(fl, 1), fr = [];
  for (let i = 0; i < b.readUInt32LE(st.o); i++) {
    const o = st.o + 4 + i * 56, m = [];
    for (let k = 0; k < 12; k++) m.push(b.readFloatLE(o + k * 4));
    const M = new THREE.Matrix4().set(m[0], m[3], m[6], 0, m[1], m[4], m[7], 0, m[2], m[5], m[8], 0, 0, 0, 0, 1);
    fr.push({ q: new THREE.Quaternion().setFromRotationMatrix(M), p: V(m.slice(9)), parent: b.readInt32LE(o + 48), id: -1 });
  }
  let i = 0;
  for (const x of ch(fl.o, fl.e)) if (x.t === 3) { const h = kid(x, 0x11e); if (h) fr[i].id = b.readInt32LE(h.o + 4); i++; }
  return fr;
}
const g3 = new ImgSet([game + '/models/gta3.img']);
const sk = skeleton(g3.get('male01.dff'));
const byId = new Map(sk.map((f, i) => [f.id, i]));
const fk = (local) => {
  const W = [];
  sk.forEach((f, i) => {
    const l = local(f, i), P = W[f.parent] || { q: new THREE.Quaternion(), p: new THREE.Vector3() };
    W[i] = { q: P.q.clone().multiply(l.q), p: P.p.clone().add(l.p.clone().applyQuaternion(P.q)) };
  });
  return W;
};
const ref = fk((f) => f); // поза привязки: Y вверх, лицом в +Z

// --- эталонная T-поза игры ---
const ag = readFileSync(new URL('../../www/assets/chars/anims.glb', import.meta.url));
const jl = ag.readUInt32LE(12), J = JSON.parse(ag.subarray(20, 20 + jl)), BIN = ag.subarray(20 + jl + 8);
const T = J.animations.find((a) => a.name === 'TPose'), loc = J.nodes.map((n) => ({ q: Q(n.rotation || [0, 0, 0, 1]), p: V(n.translation || [0, 0, 0]), s: n.scale?.[0] ?? 1 }));
const acc = (i, n) => { const a = J.accessors[i], v = J.bufferViews[a.bufferView], o = (v.byteOffset || 0) + (a.byteOffset || 0); if (a.componentType === 5122) return [...Array(n)].map((_, k) => BIN.readInt16LE(o + k * 2) / 32767); return [...Array(n)].map((_, k) => BIN.readFloatLE(o + k * 4)); };
for (const c of T.channels) { const s = T.samplers[c.sampler], n = c.target.node; if (c.target.path === 'rotation') loc[n].q = Q(acc(s.output, 4)); else if (c.target.path === 'translation') loc[n].p = V(acc(s.output, 3)); }
const tp = {};
(function walk(i, q, p, s) {
  const l = loc[i], W = { q: q.clone().multiply(l.q), p: p.clone().add(l.p.clone().multiplyScalar(s).applyQuaternion(q)) };
  tp[J.nodes[i].name.replace(/^mixamorig:?/, '')] = W;
  for (const c of J.nodes[i].children || []) walk(c, W.q, W.p, s * l.s);
})(J.scenes[0].nodes[0], new THREE.Quaternion(), new THREE.Vector3(), 1);
// исходная T-поза смотрит в −Z, а клипы — в +Z
for (const w of Object.values(tp)) { w.p.x *= -1; w.p.z *= -1; }
tp.LeftFinger = tp.LeftHandMiddle1; tp.RightFinger = tp.RightHandMiddle1;

// направления костей GTA приводим к T-позе игры — это и есть общий эталон
const aligned = new Map();
for (const [id, name] of Object.entries(MAP)) {
  const a = ref[byId.get(+id)], q = a.q.clone(), nx = NEXT[id];
  if (nx) {
    const cur = ref[byId.get(nx)].p.clone().sub(a.p).normalize(), want = tp[MAP[nx]].p.clone().sub(tp[name].p).normalize();
    q.premultiply(new THREE.Quaternion().setFromUnitVectors(cur, want));
  }
  aligned.set(+id, q);
}
for (const [a, b] of [[35, 34], [36, 34], [25, 24], [26, 24]]) { const d = aligned.get(b).clone().multiply(ref[byId.get(b)].q.clone().invert()); aligned.set(a, d.multiply(ref[byId.get(a)].q)); }

// --- клипы ---
const C = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().set(-1, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 1)); // Z вверх, лицом +Y → Y вверх, лицом +Z
const sample = (fr, t, key) => {
  let i = 0; while (i < fr.length - 1 && fr[i + 1].t <= t + 1e-4) i++;
  const a = fr[i], b = fr[Math.min(i + 1, fr.length - 1)], k = b.t > a.t ? Math.min(1, (t - a.t) / (b.t - a.t)) : 0;
  return key === 'q' ? Q(a.q).slerp(Q(b.q), k) : V(a.p).lerp(V(b.p), k);
};
const names = Object.values(MAP), ids = Object.keys(MAP).map(Number), out = { v: 1, fps: FPS, bones: names, hip: 0, clips: {} };
const leg = ref[byId.get(1)].p.y - Math.min(ref[byId.get(44)].p.y, ref[byId.get(54)].p.y);
out.hip = +leg.toFixed(4);
const ped = parseIfp(readFileSync(game + '/anim/ped.ifp'));
// Частичные клипы (выстрел, перезарядка, телефон) описывают только корпус и руки: остальное берётся из стойки
const stance = (n) => (/fire|reload|load|sniper|throw/.test(n) ? 'gun_stand' : /^driveby/.test(n) ? 'car_sit' : 'idle_stance');
function add(c) {
  const tr = new Map([...ped.find((x) => x.name === stance(c.name)).bones, ...c.bones].filter((x) => x.frames.length).map((x) => [x.id, x]));
  let dur = 0; for (const x of c.bones) dur = Math.max(dur, x.frames.at(-1)?.t || 0);
  const n = Math.max(1, Math.round(dur * FPS)) + 1, q = new Int16Array(n * ids.length * 4), p = new Int16Array(n * 3);
  for (let f = 0; f < n; f++) {
    const t = Math.min(dur, f * dur / (n - 1)), W = fk((s) => {
      const x = tr.get(s.id); if (!x?.frames.length) return s;
      return { q: sample(x.frames, t, 'q'), p: x.frames[0].p && s.id === 0 ? sample(x.frames, t, 'p') : s.p };
    });
    ids.forEach((id, k) => {
      const D = C.clone().multiply(W[byId.get(id)].q).multiply(aligned.get(id).clone().invert());
      [D.x, D.y, D.z, D.w].forEach((v, m) => { q[(f * ids.length + k) * 4 + m] = Math.round(v * 32767); });
    });
    const h = W[byId.get(1)].p.clone().applyQuaternion(C);
    [h.x, h.y, h.z].forEach((v, m) => { p[f * 3 + m] = Math.round(v * 4096); });
  }
  const b64 = (a) => Buffer.from(a.buffer).toString('base64');
  out.clips[c.name] = { n, d: +dur.toFixed(4), q: b64(q), p: b64(p) };
}
for (const n of PED) { const c = ped.find((x) => x.name === n); if (c) add(c); else console.warn('нет клипа', n); }
const ai = new ImgSet([game + '/anim/anim.img']);
for (const [f, list] of Object.entries(IMG)) { const cl = parseIfp(ai.get(f + '.ifp')); for (const n of list.split(' ')) { const c = cl.find((x) => x.name === n); if (c) add(c); else console.warn('нет клипа', n); } }
writeFileSync(outFile, JSON.stringify(out));
console.log('клипов', Object.keys(out.clips).length, 'байт', JSON.stringify(out).length, 'таз', out.hip);
// самопроверка: в стойке голова над тазом, стопы под ним, лицом в +Z
const c = ped.find((x) => x.name === 'idle_stance'), W = fk((s) => { const x = c.bones.find((y) => y.id === s.id); return x?.frames.length ? { q: Q(x.frames[0].q), p: s.id ? s.p : V(x.frames[0].p) } : s; });
for (const id of [1, 5, 34, 24, 44, 54]) console.log(MAP[id], W[byId.get(id)].p.clone().applyQuaternion(C).toArray().map((v) => v.toFixed(2)).join(' '), '| привязка', ref[byId.get(id)].p.toArray().map((v) => v.toFixed(2)).join(' '));
