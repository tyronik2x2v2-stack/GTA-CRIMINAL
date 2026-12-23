// Территории банд (гангзоны): общие данные для клиента и сервера (server/territory.js импортирует этот файл).
// Здесь только чистая логика без DOM и three.js.
// Город — сетка N×N кварталов (см. world.js). Территория = квадрат 2×2 квартала, границы проходят по осям дорог.

export const CITY_N = 16, CITY_CELL = 64 + 14;          // должно совпадать с N, LOT + ROAD из world.js
export const CITY_HALF = (CITY_N * CITY_CELL) / 2;
export const ZB = 2;                                     // кварталов в стороне территории
export const ZN = CITY_N / ZB;                           // территорий в стороне сетки (8)
export const ZSIZE = ZB * CITY_CELL;                     // размер территории в метрах (156)

export const GANGS = ['gang_north', 'gang_south', 'gang_east', 'mafia'];
// цвета территорий на карте (у мафии свой тёмно-красный — серый сливается с нейтральными)
export const ZONE_COLORS = { gang_north: '#40c057', gang_south: '#be4bdb', gang_east: '#339af0', mafia: '#e03131' };
export const GANG_SHORT = { gang_north: 'Северные', gang_south: 'Южные', gang_east: 'Восточные', mafia: 'Мафия' };
// кварталы штабов (POI_BLOCKS в world.js)
const HQ_BLOCKS = { gang_north: [4, 6], gang_south: [11, 11], gang_east: [2, 13], mafia: [13, 13] };

export const CAPTURE = {
  minRank: 2,                 // захват начинает участник банды с ранга 2+
  onlineSec: 180,             // длительность войны на сервере
  offlineSec: 60,             // в оффлайне
  zoneCdMin: 10,              // после войны территорию нельзя атаковать N минут
  playerCdMin: 5,             // кулдаун на запуск захвата для игрока
  incomeEveryMin: 10,         // доход с территорий раз в N минут
  incomePerZone: 100,         // $ за территорию
  maxWars: 3,                 // одновременных войн на сервере
};

// центр управления городом (мэрия, полиция, больница, банк...) и армия — не делятся
const EXCLUDED = new Set(['3,3', '4,3', '3,4', '4,4', '7,0']);
const ROWS = 'АБВГДЕЖЗ';

// Лос-Сантос на карте GTA SA: квадраты 200×200 м, где есть улицы и тротуары («#»).
const SA = { x0: 0, z0: 700, s: 200, w: 15, rows: ['......#........', '...#####.######', '.##############', '###############', '#######.#######', '#######.#######', '.#...##########', '.....#########.', '.......#######.', '..........####.'], hq: { gang_north: [12, 4], gang_south: [10, 2], gang_east: [8, 7], mafia: [6, 0] } };
const SA_ROWS = 'АБВГДЕЖЗИК';

const SETS = { v: [], sa: [] };
for (let j = 0; j < ZN; j++) {
  for (let i = 0; i < ZN; i++) {
    if (EXCLUDED.has(i + ',' + j)) continue;
    const x0 = -CITY_HALF + i * ZSIZE, z0 = -CITY_HALF + j * ZSIZE;
    SETS.v.push({ id: i + j * ZN, i, j, map: 'v', x0, z0, x1: x0 + ZSIZE, z1: z0 + ZSIZE, cx: x0 + ZSIZE / 2, cz: z0 + ZSIZE / 2, code: ROWS[j] + '-' + (i + 1) });
  }
}
SA.rows.forEach((r, j) => [...r].forEach((c, i) => {
  if (c !== '#') return;
  const x0 = SA.x0 + i * SA.s, z0 = SA.z0 + j * SA.s;
  SETS.sa.push({ id: 1000 + i + j * SA.w, i, j, map: 'sa', x0, z0, x1: x0 + SA.s, z1: z0 + SA.s, cx: x0 + SA.s / 2, cz: z0 + SA.s / 2, code: SA_ROWS[j] + '-' + (i + 1) });
}));
export const ZONE_BY_ID = new Map([...SETS.v, ...SETS.sa].map((z) => [z.id, z]));
// территории текущей карты: 'v' — встроенный город, 'sa' — карта GTA SA
export const ZONES = [...SETS.v];
let current = 'v';
export function useZones(map) { current = map === 'sa' ? 'sa' : 'v'; ZONES.length = 0; ZONES.push(...SETS[current]); }
const idAt = (map, i, j) => (map === 'sa' ? (i >= 0 && i < SA.w && j >= 0 && j < SA.rows.length ? 1000 + i + j * SA.w : -1) : i >= 0 && j >= 0 && i < ZN && j < ZN ? i + j * ZN : -1);

export function zoneAt(x, z, map = current) {
  const [x0, z0, s] = map === 'sa' ? [SA.x0, SA.z0, SA.s] : [-CITY_HALF, -CITY_HALF, ZSIZE];
  return ZONE_BY_ID.get(idAt(map, Math.floor((x - x0) / s), Math.floor((z - z0) / s))) || null;
}

export const inZone = (zn, x, z) => !!zn && x >= zn.x0 && x < zn.x1 && z >= zn.z0 && z < zn.z1;

// соседние территории (по сторонам)
export const neighbors = (zn) => [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => ZONE_BY_ID.get(idAt(zn.map, zn.i + a, zn.j + b))).filter(Boolean);

// стартовое распределение: каждая банда держит свой штаб и территории вокруг него
export function initialOwners() {
  const out = {};
  for (const map of ['v', 'sa']) {
    const hq = GANGS.map((g) => { const b = map === 'sa' ? SA.hq[g] : HQ_BLOCKS[g].map((q) => Math.floor(q / ZB)); return [g, b[0], b[1]]; });
    for (const zn of SETS[map]) {
      let best = null, bd = 9, be = 99;
      for (const [g, i, j] of hq) {
        const d = Math.max(Math.abs(zn.i - i), Math.abs(zn.j - j));
        const e = Math.hypot(zn.i - i, zn.j - j);
        if (d < bd || (d === bd && e < be)) { best = g; bd = d; be = e; }
      }
      if (bd <= 1) out[zn.id] = best;
    }
  }
  return out;
}

export function countZones(owners, map = current) {
  const n = {};
  for (const g of GANGS) n[g] = 0;
  for (const zn of SETS[map] || SETS.v) { const o = owners[zn.id]; if (o && n[o] != null) n[o]++; }
  return n;
}
