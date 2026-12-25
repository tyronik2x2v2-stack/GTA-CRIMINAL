// Размеры встроенного города (world.js) — отдельно от мира, чтобы их знали и те, кто мир не строит: карта, полиция, ИИ,
// светофоры и проверки в node. Чистый модуль. Кварталы идут от −HALF до +HALF; улица i (счёт от нуля) проходит через
// точку roadLine(i) по обеим осям, перекрёсток (i, j) — точка (roadLine(i), roadLine(j)).

export const N = 16;          // кварталов по стороне
export const LOT = 64;        // размер квартала
export const ROAD = 14;       // ширина дороги
export const CELL = LOT + ROAD;
export const HALF = (N * CELL) / 2;
export const SIDEWALK_H = 0.2;
export const roadLine = (i) => -HALF + i * CELL;
export const blockCenter = (i) => -HALF + i * CELL + CELL / 2;
