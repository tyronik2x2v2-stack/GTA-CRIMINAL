// Светофоры: сигналы и проезд на красный со штрафом. Что делает со светофором машина трафика — в ai.js (redAhead).
//
// Где работают:
//  • встроенный город (world.js) — на каждом перекрёстке стоят по четыре столба (были и раньше): теперь у них
//    нормальный цикл с паузой, и камеры штрафуют за проезд на красный;
//  • карта GTA San Andreas (gtasa-world.js) — в самой карте светофоры просто нарисованы и никогда не меняются. Здесь
//    игра сама находит перекрёстки по дорожному графу (gtasa-paths.js) и ставит на них работающие светофоры.
//
// Сигнал зависит только от оси дороги, как и столб: одна группа столбов светит вдоль оси X (dir 0), другая — вдоль оси Z
// (dir 1). Цикл: одной оси зелёный, потом жёлтый, красный, затем то же другой оси; между ними секунда, когда красный у обеих;
// у перекрёстка своя задержка фаз, чтобы волна шла по улице.
//
// Проезд на красный: машина (или пешеход) подъезжает к перекрёстку со стороны, где горит красный, и пересекает его
// середину. Штраф растёт от скорости, новичкам (до 2 уровня) не выписывается, за рулём без прав он больше. Штраф
// ложится в p.fines — оплатить его можно в банкомате (store.js) или в банке.
import * as THREE from '../lib/three.module.min.js';
import { G, fmtMoney, rand } from './state.js';
import { lampMaterials, lightModel, fogLit } from './props.js';
import { N, HALF, ROAD, roadLine } from './citygrid.js';
import { chat } from './chat.js';
import { notify } from './ui.js';
import { sfx } from './audio.js';
import { addFine } from './fines.js';
import { isLaw } from './factions.js';

// Цикл светофора — 32 секунды: оси чередуются. Ось X: зелёный 12 с, жёлтый 3 с, красный 17 с; ось Z то же самое со сдвигом
// в полцикла. После жёлтого одной оси секунду красный у обеих («все красные»): кто выехал последним, успевает освободить
// перекрёсток. Смена сигналов ровная и поровну для обеих осей.
// Время здесь — целые десятые секунды (тики): границы фаз никогда не попадают «на волос» (11.9999999 вместо 12), и 12 секунд зелёного — это ровно 12.
const GREEN = 120, YELLOW = 30, AXIS = GREEN + YELLOW, ALL_RED = 10, HALF_CYCLE = AXIS + ALL_RED, CYCLE = HALF_CYCLE * 2; // в тиках: зелёный 12 с, жёлтый 3 с, «все красные» 1 с — ось X и столько же ось Z, вместе 32 с
export const RED_FINE = { min: 300, max: 2500 };
const SPARSE = 3;  // в GTA SA светофор не на каждом перекрёстке, а через один-два, как в жизни
const BIN = 48;    // сторона ячейки сетки, по которой ищутся ближние перекрёстки
const CORPSE = 12; // секунд светофоры мигают жёлтым после наезда на человека
const WORDS = ['Ну и зачем ты на красный поехал?!', 'Ты что, слепой? Там красный был!', 'Эй, красный же горел!', 'Оштрафуют теперь из-за тебя…', 'Тормозить не пробовал на красный?'];

// Длины фаз, секунды: ось X — зелёный, жёлтый, красный (из них последняя секунда — красный у обеих осей); потом то же ось Z.
export const TIMING = { green: GREEN / 10, yellow: YELLOW / 10, red: (CYCLE - AXIS) / 10, allRed: ALL_RED / 10, cycle: CYCLE / 10 }; // секунды

// сигнал оси dir (0 — вдоль X, 1 — вдоль Z) на перекрёстке q в момент t: 'red' | 'yellow' | 'green'.
// Время t игровое (секунды), по всем перекрёсткам одно и то же: у каждого свой сдвиг фаз q.o (в тиках — десятых секунды)
export function phaseOf(q, dir, t) {
  // t — секунды с начала игры; у каждого перекрёстка свой сдвиг фаз q.o (в тиках)
  const u = (Math.round(t * 10) + Math.round(q.o || 0) - dir * HALF_CYCLE) % CYCLE; // ось Z повторяет ось X через полцикла (16 с)
  const k = u < 0 ? u + CYCLE : u;
  return k < GREEN ? 'green' : k < GREEN + YELLOW ? 'yellow' : 'red'; // после жёлтого красный: сначала у поперечной оси, потом (после её жёлтого) секунду у обеих
}

const binKey = (x, z) => Math.floor(x / BIN) + '_' + Math.floor(z / BIN);
// как меняется время светофоров: на паузе (меню, диалог), пока игрок погиб или арестован, сигналы стоят вместе с машинами
export const clock = (dt) => (G.paused || G.gp?.dead || G.gp?.arrested ? 0 : dt || 0);

export class Traffic {
  constructor() {
    G.traffic = this;
    this.t = 0; this.grid = new Map(); this.hot = []; this.hotT = 0; this.vT = 0; this.lT = 0;
    this.zone = null; this.fineCd = 0; this.sayCd = 0; this.zap = null; this.warn = 0;
    this.own = null; this.built = new Set(); this.cleared = false;
  }

  // Ставится, когда мир построен и попал в G.world: встроенный город (world.js) или карта GTA SA (gtasa-world.js).
  // Размеры города берутся из citygrid.js, а не у мира, поэтому от того, что мир зовёт это из своего конструктора, вреда нет.
  init() {
    if (G.world.gta) this.initGta(); else this.initCity();
  }

  // ---------- перекрёстки ----------
  add(q) {
    q.o ??= Math.round((((Math.floor(q.x / 40) * 7 + Math.floor(q.z / 40) * 13) % 23) + 23) % 23 * 6.9); // своя задержка у каждого (в тиках: от 0 до 15.2 с, меньше полуцикла)
    const k = binKey(q.x, q.z), l = this.grid.get(k);
    if (l) l.push(q); else this.grid.set(k, [q]);
  }

  // перекрёстки в соседних ячейках сетки (ближе BIN…2·BIN)
  around(x, z) {
    const out = [], bx = Math.floor(x / BIN), bz = Math.floor(z / BIN);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const l = this.grid.get((bx + i) + '_' + (bz + j)); if (l) for (const q of l) out.push(q); }
    return out;
  }


  // что сейчас светит на оси dir перекрёстка q: 'red' | 'yellow' | 'green'; после наезда на человека светофор мигает жёлтым ('off' — не светит)
  lit(q, dir, t = this.t) {
    const z = this.zap;
    if (z && t < z.until && Math.hypot(q.x - z.x, q.z - z.z) < q.r + 6) return Math.floor(t * 1.25) % 2 ? 'yellow' : 'off';
    return phaseOf(q, dir, t);
  }

  // ближайший перекрёсток к точке (не дальше R): { q, dx, dz, d } или null. dx, dz — от точки к центру перекрёстка
  nearest(x, z, R = 30) {
    let best = null, bd = R;
    for (const q of this.around(x, z)) { const dx = q.x - x, dz = q.z - z, d = Math.hypot(dx, dz); if (d < bd) { bd = d; best = { q, dx, dz, d }; } }
    return best;
  }

  // ---------- встроенный город ----------
  // Перекрёсток (i, j) стоит там, где сходятся ось X = roadLine(i) и ось Z = roadLine(j). Столбы, которые светят вдоль оси X,
  // и столбы оси Z стоят в разных углах перекрёстка (buildLamps в world.js), поэтому цвет у каждой оси свой.
  initCity(W = G.world) {
    if (!W) return;
    // у каждого перекрёстка свой сдвиг фаз, как у настоящих светофоров; столбы обеих осей одного перекрёстка светят по его общему циклу
    // мир узнаёт сигналы отсюда: столбы — по перекрёстку (i, j) и оси, водители — по точке и направлению
    W.tlSignal = (axis, i, j) => { const q = this.junction(i, j); return q ? this.lit(q, axis) : 'red'; };
    W.signalFor = (ux, uz, x, z) => this.signal(this.nearest(x, z, 30)?.q, ux, uz);
    this.junc = new Map();
    this.city = true;
    for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
      const x = roadLine(i), z = roadLine(j);
      if (Math.abs(x) > HALF || Math.abs(z) > HALF) continue;
      const o = Math.round((((i * 5 + j * 3) % 12) + 12) % 12 * (HALF_CYCLE / 12)); // сдвиг фаз этого перекрёстка (в тиках: 0, 13, 25, … 138 — до полуцикла, чтобы волна шла по улице)
      const q = { x, z, r: ROAD / 2 + 1.6, city: true, i, j, o };
      this.junc.set(i + ',' + j, q);
      this.add(q);
    }
  }

  // перекрёсток встроенного города по номерам улиц (i, j)
  junction(i, j) { return this.junc?.get(i + ',' + j) || null; }

  // сигнал на перекрёстке q для того, кто едет в направлении (ux, uz): 'red' | 'yellow' | 'green' | null (светофора нет).
  // dir 0 — вдоль X, 1 — вдоль Z. Вызывается на каждую машину каждый кадр, поэтому без лишнего
  signal(q, ux, uz) {
    if (!q || Math.abs(ux) + Math.abs(uz) < 1e-3) return null;
    return this.lit(q, Math.abs(ux) >= Math.abs(uz) ? 0 : 1);
  }

  // ---------- карта GTA San Andreas ----------
  // Перекрёсток — узел дорожного графа, из которого выходят улицы в четыре стороны (≈270 таких по всему штату).
  initGta() {
    const P = G.world?.paths;
    if (!P?.n) return;
    this.own = new THREE.Group(); this.own.name = 'Светофоры'; G.scene.add(this.own);
    const found = [];
    for (let i = 0; i < P.n; i++) {
      if (!P.car(i) || (P.f[i] & 2)) continue;
      const L = P.links(i).filter((k) => P.car(P.to[k]));
      const side = [null, null, null, null];
      for (const k of L) {
        let d = Math.round(Math.atan2(P.x(P.to[k]) - P.x(i), P.z(P.to[k]) - P.z(i)) / (Math.PI / 2)) % 4; if (d < 0) d += 4;
        const len = Math.hypot(P.x(P.to[k]) - P.x(i), P.z(P.to[k]) - P.z(i));
        if (!side[d] || len > side[d].len) side[d] = { k, len };
      }
      if (side.some((s) => !s) || !this.straight(P, i, side)) continue;
      const x = P.x(i), z = P.z(i);
      if (found.some((q) => Math.hypot(q.x - x, q.z - z) < 26)) continue; // рядом уже есть такой же
      found.push({ i, x, y: P.y(i), z });
    }
    found.sort((a, b) => a.x - b.x || a.z - b.z);
    let n = 0;
    for (const f of found) {
      // где у настоящего светофора стоп-линия: половина ширины проезжей части + место для перехода
      const hw = [0, 1, 2, 3].map((d) => { const r = P.road(f.x + (d === 1 ? 6 : d === 3 ? -6 : 0), f.z + (d === 0 ? 6 : d === 2 ? -6 : 0), f.y, 16); return r ? r.half : 4; });
      const r = Math.max(6.5, Math.min(9.5, (hw[0] + hw[1] + hw[2] + hw[3]) / 4 + 2.4));
      this.add({ x: f.x, y: f.y, z: f.z, r, gta: true, hw, on: n++ % SPARSE === 0 });
    }
    this.gtaCount = found.length;
  }

  // улицы выходят из узла под прямым углом друг к другу (не развилка под углом)
  straight(P, i, side) {
    const ang = (d) => Math.atan2(P.x(P.to[side[d].k]) - P.x(i), P.z(P.to[side[d].k]) - P.z(i));
    const opp = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
    return opp(ang(0), ang(2)) > Math.PI - 0.2 && opp(ang(1), ang(3)) > Math.PI - 0.2 && Math.abs(opp(ang(0), ang(1)) - Math.PI / 2) < 0.2;
  }

  // модели четырёх столбов перекрёстка: у каждой оси свои материалы фонарей
  build(q) {
    const c = G.world.col, t = q.r;
    q.obj = new THREE.Group();
    const arm = (k) => Math.max(1.6, Math.min(3.4, q.hw[k] * 0.8));
    q.lamp = [lampMaterials(), lampMaterials()];
    const put = (lx, lz, ry, dir, kArm) => {
      // точка в мире из локальных координат столба: x' = lx cos + lz sin, z' = −lx sin + lz cos
      const x = q.x + lx * Math.cos(ry) + lz * Math.sin(ry), z = q.z - lx * Math.sin(ry) + lz * Math.cos(ry);
      const y = c.floor(x, z, q.y + 2.2) ?? c.floor(x, z, q.y + 0.8) ?? q.y;
      const m = lightModel(q.lamp[dir], { arm: arm(kArm), height: 5.5 });
      m.position.set(x, y - 0.05, z); m.rotation.y = ry;
      q.obj.add(m);
    };
    const k = Math.PI / 2, m = 0.25;
    put(-t - m, t + m, 0, 0, 0); put(t + m, -t - m, Math.PI, 0, 2);   // ось X: консоли идут поперёк дороги, фонари смотрят вдоль X
    put(t + m, t + m, -k, 1, 1); put(-t - m, -t - m, k, 1, 3);         // ось Z
    this.own.add(q.obj); q.built = true; q.state = ['', '']; this.built.add(q);
  }

  drop(q) {
    if (!q.built) return;
    this.own.remove(q.obj);
    q.obj.traverse((o) => o.geometry?.dispose());
    for (const d of q.lamp) for (const s of ['red', 'yellow', 'green']) d[s].dispose();
    q.obj = null; q.lamp = null; q.cam = null; q.built = false; this.built.delete(q);
  }

  // ---------- каждый кадр ----------
  update(dt) {
    const pl = G.player;
    if (!pl || G.gp?.dead || G.gp?.arrested) { if (this.zone) this.zone = null; } // погибшего или арестованного камеры не замечают
    dt = clock(dt);
    this.t += dt; // (номер, а не строка: сложение должно складывать)
    this.hotT -= dt;
    if (this.hotT <= 0) { this.hotT = 0.25; this.scan(); }
    if (dt > 0) {
      if (this.zone !== null || !(G.gp?.dead || G.gp?.arrested)) this.drivePlayer(dt);
      if (!this.cleared) { this.vT -= dt; if (this.vT <= 0) { this.vT = 0.06; this.clear(); } }
    }
    if (this.own) this.show(dt);
  }

  // перекрёстки, которые сейчас близко: с ними работает всё остальное
  scan() {
    const pl = G.player;
    this.hot.length = 0;
    if (!pl) return;
    const R = (G.settings?.drawDistance || 200) + 30, py = pl.y ?? 0;
    for (const q of this.around(pl.x, pl.z)) {
      if (Math.abs((q.y ?? 0) - py) < 9 && Math.hypot(q.x - pl.x, q.z - pl.z) < R) this.hot.push(q);
    }
    if (this.own) for (const q of [...this.built]) if (Math.hypot(q.x - pl.x, q.z - pl.z) > R + 40) this.drop(q);
  }

  // столбы стоят только у ближних перекрёстков (GTA SA); фонари загораются по сигналу
  show(dt) {
    const pl = G.player, qy = G.settings?.graphics, far = Math.min(150, (G.settings?.drawDistance || 200) * 0.8), max = qy === 'low' ? 6 : qy === 'medium' ? 10 : 14, out = !G.interior;
    this.lT -= dt;
    const relight = this.lT <= 0;
    if (relight) this.lT = 0.3;
    for (const q of this.hot) {
      if (!q.gta) continue;
      const d = Math.hypot(q.x - pl.x, q.z - pl.z);
      if (!q.built) {
        if (!q.on || d >= far || !out || this.built.size >= max) continue;
        this.build(q);
      }
      q.obj.visible = out && d < far + 25;
      if (!q.obj.visible) continue;
      for (let k = 0; k < 2; k++) { const s = this.lit(q, k); if (q.state[k] !== s) { q.state[k] = s; q.lamp[k].set(s); } }
      if (relight) for (const l of q.lamp) for (const s of ['red', 'yellow', 'green']) fogLit(l[s]);
      if (q.camT > 0) { q.camT -= dt; if (q.camT <= 0 && q.cam) q.cam.material.emissiveIntensity = 0.1; }
    }
  }

  // ---------- игрок: проезд на красный ----------
  drivePlayer(dt) {
    const pl = G.player, v = pl.vehicle;
    if (G.gp?.dead || G.gp?.arrested || G.interior || pl.y > 1500) { this.zone = null; return; }
    const x = v ? v.x : pl.x, z = v ? v.z : pl.z;
    let near = null, nd = 1e9;
    for (const q of this.hot) { const d = Math.hypot(q.x - x, q.z - z); if (d < nd) { nd = d; near = q; } }
    const q = near && nd < near.r + 26 ? near : null, cur = this.zone;
    if (!q) { this.zone = null; return; }
    if (!cur || cur.q !== q || cur.gone) {
      // перекрёсток впереди: запоминаем, с какой стороны к нему подъезжают
      this.zone = { q, dir: -1, side: 0, max: 0, red: false, t: 0, gone: false, px: x, pz: z, over: false };
      return;
    }
    cur.t += dt;
    const r = q.r, d = Math.hypot(x - q.x, z - q.z), edge = r * 1.5;
    if (cur.dir < 0) {
      if (d <= edge && d > r * 0.5 && (cur.px !== x || cur.pz !== z)) {
        // сторона, с которой подъехали: ось, вдоль которой до перекрёстка дальше
        const ex = x - q.x, ez = z - q.z;
        cur.dir = Math.abs(ex) >= Math.abs(ez) ? 0 : 1; cur.side = Math.sign(cur.dir === 0 ? ex : ez);
      }
      cur.px = x; cur.pz = z;
      return;
    }
    const vel = v ? Math.abs(v.speed || 0) : Math.hypot(x - cur.px, z - cur.pz) / Math.max(dt, 1e-3);
    cur.px = x; cur.pz = z;
    if (d > edge + 4) { this.zone = null; return; } // уехал вбок, не через середину
    if (vel < 0.6) return; // стоит — ничего не нарушает (отметка о проезде на красный остаётся до конца перекрёстка)
    const off = cur.dir === 0 ? x - q.x : z - q.z, sig = this.lit(q, cur.dir);
    if (cur.over) return; // уже проехал середину — ждёт, пока выедет из перекрёстка
    if (sig === 'red') {
      cur.red = true; cur.max = Math.max(cur.max, vel);
      if (this.t >= this.warn && v) { this.warn = this.t + 3; if ((pl.vehicleSeat || 0) === 0) this.redHint(); }
    } else if (!cur.red) cur.max = Math.max(cur.max, vel);
    if (cur.side && off * cur.side < -0.5) {
      cur.over = true; // пересёк середину: был на подъезде и вышел с другой стороны
      if (cur.red) this.ran(q, v, cur.max);
    }
  }

  redHint() {
    if (this.t < this.sayCd) return;
    this.sayCd = this.t + 1.5;
    notify('Красный сигнал светофора — остановитесь', 'err', 2200);
    sfx.deny?.();
  }

  // проехал на красный: скорость max (м/с)
  ran(q, v, max) {
    const p = G.profile, pl = G.player, seat = v ? pl.vehicleSeat || 0 : 0;
    if (!v && pl.swim) return;
    if (this.zap && this.t < this.zap.until && Math.hypot(q.x - this.zap.x, q.z - this.zap.z) < q.r + 6) return; // мигает жёлтый — правила другие
    const driver = v ? v.driver : pl;
    if (v && seat > 0 && driver !== pl) { if (Math.random() < 0.6) setTimeout(() => chat.say(p.name, G.playerId, WORDS[Math.floor(Math.random() * WORDS.length)]), 700); return; }
    // пассажиры в моей машине возмущаются
    if (v?.passengers?.size && Math.random() < 0.5) setTimeout(() => chat.say('Пассажир', '-', WORDS[Math.floor(Math.random() * WORDS.length)]), 900);
    const how = v ? `на скорости ${Math.round(max * 3.6)} км/ч` : 'пешком';
    this.flash(q);
    if ((p.level || 1) < 2) {
      chat.info(`[ГИБДД] Вы проехали перекрёсток на красный (${how}). Новичку до 2 уровня — предупреждение.`);
      notify('Проезд на красный — предупреждение (новичкам до 2 уровня)', 'info', 3500);
      return;
    }
    if (Date.now() < this.fineCd) return;
    this.fineCd = Date.now() + 20000;
    let sum = Math.round((RED_FINE.min + Math.max(0, max * 3.6 - 15) * 8) / 50) * 50;
    let reason = `Проезд на красный сигнал светофора (${how})`;
    if (v && !p.licenses?.car) { sum = Math.round((sum * 1.5) / 50) * 50; reason += ', без водительского удостоверения'; }
    if (isLaw(p.faction)) reason += ' на служебной машине';
    sum = Math.max(RED_FINE.min, Math.min(RED_FINE.max, sum));
    const cam = q.gta || G.online || G.mp || !G.police?.copNear?.(60), by = cam ? 'Камера' : 'Патруль';
    const f = addFine({ sum, reason, by, kind: 'light' });
    chat.addLine(`[ГИБДД] ${cam ? 'Камера зафиксировала' : 'Патруль зафиксировал'} проезд на красный (${how}). Штраф ${fmtMoney(sum)}. Оплатить можно в банкомате или в банке.`, '#ffa94d');
    notify(`Штраф ${fmtMoney(sum)} — проезд на красный. Оплата в банкомате`, 'err', 4500);
    sfx.deny?.();
    G.gp?.save();
    return f;
  }

  // вспышка камеры над столбом (на полсекунды)
  flash(q) {
    if (!q.gta || !q.built) return;
    if (!q.cam) {
      q.cam = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.22, 0.5), new THREE.MeshStandardMaterial({ color: '#e8e8e8', emissive: '#ffffff', emissiveIntensity: 0.1, roughness: 0.4 }));
      q.cam.position.set(-q.r - 0.6, 5.5, q.r + 0.4); q.cam.rotation.y = Math.PI / 2; q.obj.add(q.cam);
    }
    q.cam.material.emissiveIntensity = 6; q.camT = 0.5;
  }

  // ---------- чужие машины ----------
  // Машина на красный поехала (не дождалась) — её водителя-бота штрафует камера, об этом видно в чате
  botRan(q, v) {
    if (G.online || Math.random() > 0.5 || Date.now() < (v.fined || 0)) return;
    v.fined = Date.now() + 120000;
    if (Math.hypot(v.x - G.player.x, v.z - G.player.z) > 70) return;
    const sum = Math.round(rand(300, 900) / 50) * 50, bot = (G.ai?.bots || []).find((b) => Math.hypot(b.x - v.x, b.z - v.z) < 60);
    chat.addLine(`[ГИБДД] Камера оштрафовала водителя${bot ? ' ' + bot.name : ''} на ${fmtMoney(sum)} за проезд на красный`, '#adb5bd');
  }

  // Водителей у красного ведёт ai.js (redAhead, redStop): каждая машина тормозит у стоп-линии сама, и первая, и те, кто за
  // ней. Раньше у перекрёстка дежурила одна машина из четырёх сторон и ждала команды отсюда — теперь это не нужно,
  // а то, что осталось в памяти с тех пор, отпускаем
  clear() {
    const veh = G.vehicles;
    if (!veh?.length || this.cleared) return;
    this.cleared = true;
    for (const v of veh) if (v.tlWait) v.tlWait = false;
    for (const q of [...this.hot, ...this.built]) if (q.cars) this.release(q);
  }

  release(q) { if (!q.cars) return; for (const k in q.cars) { const s = q.cars[k]; if (s?.v) s.v.tlWait = false; } q.cars = null; }

  // кто-то сбит машиной на перекрёстке: здешние светофоры мигают жёлтым
  accident(x, z) {
    const pl = G.player;
    if (!pl || Math.hypot(x - pl.x, z - pl.z) > 150) return;
    const q = this.around(x, z).find((q2) => Math.hypot(q2.x - x, q2.z - z) < q2.r + 3);
    if (q) this.zap = { x: q.x, z: q.z, until: this.t + CORPSE };
  }
}
