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

export const ZONES = [];
for (let j = 0; j < ZN; j++) {
  for (let i = 0; i < ZN; i++) {
    if (EXCLUDED.has(i + ',' + j)) continue;
    const x0 = -CITY_HALF + i * ZSIZE, z0 = -CITY_HALF + j * ZSIZE;
    ZONES.push({ id: i + j * ZN, i, j, x0, z0, x1: x0 + ZSIZE, z1: z0 + ZSIZE, cx: x0 + ZSIZE / 2, cz: z0 + ZSIZE / 2, code: ROWS[j] + '-' + (i + 1) });
  }
}
export const ZONE_BY_ID = new Map(ZONES.map((z) => [z.id, z]));

export function zoneAt(x, z) {
  const i = Math.floor((x + CITY_HALF) / ZSIZE), j = Math.floor((z + CITY_HALF) / ZSIZE);
  if (i < 0 || j < 0 || i >= ZN || j >= ZN) return null;
  return ZONE_BY_ID.get(i + j * ZN) || null;
}

export const inZone = (zn, x, z) => !!zn && x >= zn.x0 && x < zn.x1 && z >= zn.z0 && z < zn.z1;

// соседние территории (по сторонам)
export function neighbors(zn) {
  return [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => {
    const i = zn.i + a, j = zn.j + b;
    return i >= 0 && j >= 0 && i < ZN && j < ZN ? ZONE_BY_ID.get(i + j * ZN) : null;
  }).filter(Boolean);
}

export const hqZone = (g) => { const b = HQ_BLOCKS[g]; return b ? ZONE_BY_ID.get(Math.floor(b[0] / ZB) + Math.floor(b[1] / ZB) * ZN) : null; };

// стартовое распределение: каждая банда держит свой штаб и территории вокруг него
export function initialOwners() {
  const hq = GANGS.map((g) => [g, Math.floor(HQ_BLOCKS[g][0] / ZB), Math.floor(HQ_BLOCKS[g][1] / ZB)]);
  const out = {};
  for (const zn of ZONES) {
    let best = null, bd = 9, be = 99;
    for (const [g, i, j] of hq) {
      const d = Math.max(Math.abs(zn.i - i), Math.abs(zn.j - j));
      const e = Math.hypot(zn.i - i, zn.j - j);
      if (d < bd || (d === bd && e < be)) { best = g; bd = d; be = e; }
    }
    if (bd <= 1) out[zn.id] = best;
  }
  return out;
}

export function countZones(owners) {
  const n = {};
  for (const g of GANGS) n[g] = 0;
  for (const zn of ZONES) { const o = owners[zn.id]; if (o && n[o] != null) n[o]++; }
  return n;
}
