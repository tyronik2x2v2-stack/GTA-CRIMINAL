// Жители и машины районов GTA San Andreas: в Гантоне ходят с Гроув-стрит, в центре — бизнесмены, на пляже — отдыхающие.
import { G, pick } from './state.js';
import { A, loadFleet, fleetHas, trimFleet, loadChar, residentHas } from './assets.js';
import { carKey } from './gtafiles.js';
import { PEOPLE, DRIVES, RESIDENTS } from './population.js';
import { CAR_MODELS } from './models.js';
import { RU_CARS, RU_LAND } from './owncars.js';

// район → [группа, доля, …]
const Z = {
  GAN: 'gang2 6 casual_poor 4', IWD: 'gang1 4 casual_poor 5', JEF: 'gang1 4 casual_poor 5', GLN: 'gang1 3 parkfolk 4 casual_poor 3', LIND: 'gang1 4 workers 4 casual_poor 2',
  LMEX: 'gang8 3 casual_average 6', ELCO: 'gang8 5 casual_poor 5', ELS: 'gang3 5 casual_poor 5', LFL: 'gang3 5 casual_poor 5', CHC: 'gang3 5 casual_poor 5', EBE: 'gang3 2 beachfolk 5 casual_poor 3',
  PLS: 'beachfolk 9 gang3 1', SMB: 'beachfolk 9 casual_average 1', VERO: 'beachfolk 6 casual_average 4', MAR: 'beachfolk 4 casual_average 6', ROD: 'casual_rich 7 business 3', RIH: 'casual_rich 7 servants 3', MUL: 'casual_rich 6 servants 3 workers 1',
  VIN: 'casual_rich 4 clubbers 4 casual_average 2', MKT: 'casual_average 7 clubbers 2 business 1', LDT: 'business 6 casual_average 4', COM: 'business 6 casual_average 4', PER1: 'business 6 casual_average 4', CONF: 'business 6 casual_average 4',
  SUN: 'casual_average 7 criminals 1 prostitutes 1 dealers 1', LDOC: 'workers 9 criminals 1', LAIR: 'aircrew 3 casual_average 5 business 2', BLUF: 'casual_average 7 workers 3',
  CHINA: 'gang7 4 casual_average 6', GARC: 'gang4 6 casual_poor 4', DOH: 'workers 5 casual_poor 4 gang4 1', FINA: 'business 9 casual_average 1', SFDWT: 'business 5 casual_average 4 clubbers 1', CALT: 'casual_rich 7 casual_average 3', BATTP: 'casual_rich 6 casual_average 4',
  HASH: 'parkfolk 5 casual_average 5', OCEAF: 'beachfolk 4 casual_average 6', PARA: 'casual_rich 7 casual_average 3', BAYV: 'casual_rich 6 parkfolk 4', SFAIR: 'aircrew 4 casual_average 6', EASB: 'gang5 4 workers 6', ESPE: 'casual_average 6 workers 4', WESTP: 'clubbers 7 prostitutes 2 casual_average 1',
  SILLY: 'casual_poor 7 gang5 1 workers 2', CUNTC: 'golfers 7 casual_rich 3', YELLOW: 'golfers 7 casual_rich 3', YBELL: 'golfers 7 casual_rich 3',
  STRIP: 'clubbers 4 casual_rich 3 entertainers 1 casual_average 2', CALI: 'casual_rich 4 gang6 4 clubbers 2', ROY: 'casual_rich 5 clubbers 5', PILL: 'casual_poor 5 clubbers 5', STAR: 'clubbers 6 casual_rich 4', DRAG: 'gang7 4 clubbers 3 casual_rich 3', CAM: 'clubbers 6 casual_rich 4', HIGH: 'casual_rich 7 clubbers 3',
  PINK: 'clubbers 5 casual_rich 5', PIRA: 'clubbers 5 casual_rich 5', VISA: 'clubbers 5 casual_rich 5', OVS: 'clubbers 4 casual_poor 4 prostitutes 2', LST: 'workers 9 criminals 1', LDS: 'workers 9 criminals 1', SPIN: 'workers 7 gang6 3', VAIR: 'aircrew 4 casual_average 6', RSE: 'casual_rich 7 servants 3', RSW: 'casual_rich 7 servants 3', PRP: 'casual_average 8 workers 2',
};
const CITY = { la: 'casual_average 6 casual_poor 3 workers 1', sf: 'casual_average 7 business 1 clubbers 1 casual_poor 1', lv: 'casual_average 7 workers 2 casual_poor 1', desert: 'desert_folk 9 workers 1', country: 'farmers 8 workers 1 out_of_town_factory_workers 1' };
const parse = (s) => { const a = s.split(' '), o = []; for (let i = 0; i < a.length; i += 2) for (let k = +a[i + 1]; k > 0; k--) o.push(a[i]); return o; };
const mixes = new Map(); const mix = (s) => { if (!mixes.has(s)) mixes.set(s, parse(s)); return mixes.get(s); };
export function cityAt(x, z) {
  if (x < -1200 && x > -3000 && z < 850 && z > -1600) return 'sf';
  if (x > 850 && z < -600) return 'lv';
  if (z > 800 && x > 40) return 'la';
  return z < -500 ? 'desert' : 'country';
}
export function groupAt(x, z) {
  const k = G.world.map?.zoneKey?.(x, z);
  return pick(mix(Z[k] || CITY[cityAt(x, z)]));
}
const COPS = { la: ['lapd1', 'copcarla'], sf: ['sfpd1', 'copcarsf'], lv: ['lvpd1', 'copcarvg'], desert: ['dsher', 'copcarru'], country: ['csher', 'copcarru'] };

// ---------- машины ----------
const badCar = (m) => !fleetHas(m) || CAR_MODELS[m].kind !== 'car' || CAR_MODELS[m].len > 14 || /^(rc|combine|dumper|rhino|kart|mower|caddy|baggage|tug|forklift)/.test(m);
export function carFor(x, z) {
  const c = cityAt(x, z), cop = Math.random() < 0.4 ? 'dps2109' : COPS[c][1]; if (Math.random() < 0.06 && fleetHas(cop)) return cop;
  const ru = Math.random() < 0.22 && pick(/^(desert|country)$/.test(c) ? RU_LAND : RU_CARS); if (ru && fleetHas(ru)) return ru;
  for (let i = 0; i < 8; i++) { const g = groupAt(x, z), l = DRIVES[g === 'out_of_town_factory_workers' ? 'out_of_town_factory' : g]; const m = l && pick(l); if (m && !badCar(m)) return m; }
  return null;
}
export const fleetColor = (m) => { const s = CAR_MODELS[m]; return s?.colors?.length ? pick(s.colors) : '#f5f5f5'; };
export function castCar(v) {
  if (!A.fleet?.size || v.cast === 'wait' || v.driver || v.kind !== 'traffic') return;
  const m = carFor(v.x, v.z); if (!m || m === v.model) return;
  v.cast = 'wait';
  loadFleet(m).then(() => { v.cast = null; if (!v.disposed && v.kind === 'traffic' && !v.driver && !v.pursuit) v.recast(m, fleetColor(m)); }).catch(() => { v.cast = null; });
}

// ---------- люди ----------
export function residentFor(x, z) {
  const c = cityAt(x, z); if (Math.random() < 0.05 && residentHas(COPS[c][0])) return COPS[c][0];
  for (let i = 0; i < 6; i++) { const l = PEOPLE[groupAt(x, z)]; if (!l) continue; const q = l[l.length === 3 ? { sf: 1, lv: 2 }[c] || 0 : 0], n = q?.length && pick(q); if (n && residentHas(n)) return n; }
  return null;
}
export function castPed(p) {
  if (!A.residents?.size || p.kind !== 'npc' || p.beggar || p.act || p.vehicle || p.cast === 'wait') return;
  const n = residentFor(p.x, p.z); if (!n) return;
  p.cast = 'wait';
  loadChar('p_' + n).then(() => { p.cast = null; if (p.disposed || p.act || p.vehicle || p.down > 0) return; p.setSkin(1000 + RESIDENTS[n][0]); p.resident = n; }).catch(() => { p.cast = null; });
}

let t = 0;
export function trimModels(dt) {
  t += dt; if (t < 15) return; t = 0;
  trimFleet(new Set([...G.vehicles.map((v) => carKey(v.model)), ...(G.stage?.cars || [])]));
}
