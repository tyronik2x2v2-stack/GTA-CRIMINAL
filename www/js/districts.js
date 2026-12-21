// Старые координаты и номера домов сохраняются. За границей ядра — мирные районы.
import { CITY_N, CITY_CELL } from './zones.js';

export const BORDER = 4;
export const N = CITY_N + 2 * BORDER;
export const CELL = CITY_CELL;
export const HALF = N * CELL / 2;
export const roadLine = i => -HALF + i * CELL;
export const blockCenter = i => roadLine(i) + CELL / 2;
export const core = (i, j) => i >= BORDER && j >= BORDER && i < N - BORDER && j < N - BORDER;
export const blockIndex = x => Math.max(0, Math.min(N - 1, Math.floor((x + HALF) / CELL)));
export const address = (x, z) => String.fromCharCode(65 + blockIndex(x)) + (blockIndex(z) + 1);

// Точка назначения на тротуаре, а не в центре здания.
export function addressPoint(code) {
  const m = /^([a-z])([1-9][0-9]?)$/i.exec(code);
  if (!m) return null;
  const i = m[1].toUpperCase().charCodeAt(0) - 65, j = Number(m[2]) - 1;
  if (i >= N || j >= N) return null;
  return { x: blockCenter(i), z: blockCenter(j) + 29.5, name: 'Квартал ' + code.toUpperCase() };
}

export const AREAS = [
  { id: 'harbor', name: 'Западный порт', landmark: 'Грузовой терминал', icon: '⚓', color: '#62c8ff', i: 1, j: 12 },
  { id: 'wind', name: 'Северный кряж', landmark: 'Ветропарк', icon: '✲', color: '#84e5b4', i: 12, j: 1 },
  { id: 'solar', name: 'Солнечная долина', landmark: 'Обсерватория', icon: '★', color: '#ffc563', i: 22, j: 12 },
  { id: 'lagoon', name: 'Лазурный берег', landmark: 'Полосатый маяк', icon: '⚑', color: '#53e2ec', i: 12, j: 22 },
];

export function areaAt(i, j) {
  if (core(i, j)) return null;
  const east = i - (N - 1) / 2, south = j - (N - 1) / 2;
  if (Math.abs(east) > Math.abs(south)) return AREAS[east < 0 ? 0 : 2];
  return AREAS[south < 0 ? 1 : 3];
}
