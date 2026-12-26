// Точки карты «Русской зимы» (скачанная карта России, паки dir=gtaru).
// Координаты всех точек ставит gtasa-world у ближайшей к центру карты дороги —
// здесь только состав: какие POI есть, спавн, тюрьма, арена и клады по всей карте.
const POIS = [
  ['bank', 'Банк · Центр', '#3ddc84', '$'],
  ['market', 'Центральный рынок', '#ffcc00', ''],
  ['cityhall', 'Мэрия', '#ffd24d', 'М'],
  ['shop', 'Магазин 24/7', '#ff6b6b', '🛒'],
  ['hospital', 'Больница', '#ff8787', '✚'],
  ['police', 'Полиция', '#4c6ef5', '★'],
  ['gas', 'Заправка', '#ffa94d', '⛽'],
  ['dealer', 'Автосалон', '#4dabf7', '🚗'],
  ['school', 'Автошкола', '#74c0fc', 'A'],
  ['food', 'Закусочная', '#ffcc00', ''],
  ['bar', 'Бар', '#ffcc00', ''],
  ['clothes', 'Магазин одежды', '#ffcc00', ''],
  ['service', 'Автосервис', '#ff7a1a', '🛠'],
  ['gym', 'Спортзал', '#ffcc00', ''],
  ['warehouse', 'Склад', '#ffcc00', ''],
  ['taxi', 'Работа: Таксист', '#ffd43b', '🚕'],
  ['bus', 'Работа: Водитель маршрутки', '#ffd43b', '🚌'],
  ['garbage', 'Работа: Мусорщик', '#69db7c', '🗑'],
  ['loader', 'Работа: Грузчик', '#ffa94d', '📦'],
  ['miner', 'Работа: Шахтёр', '#adb5bd', '⛏'],
  ['gardener', 'Работа: Садовник', '#8ce99a', '🌿'],
  ['courier', 'Работа: Доставщик', '#ff922b', '🚚'],
  ['pizza', 'Развозчик пиццы', '#ff6b3d', '🍕'],
  ['gunshop', 'Оружейный магазин', '#e8590c', '🔫'],
  ['tuning', 'Тюнинг', '#ff7a1a', '🛠'],
  ['fbi', 'ФСБ', '#1c7ed6', 'F'],
  ['gov', 'Правительство', '#fab005', 'П'],
  ['news', 'СМИ', '#cc5de8', '📰'],
  ['park', 'Парк', '#69db7c', '🌳'],
  ['station', 'Вокзал', '#ffffff', 'S'],
  ['rent', 'Аренда транспорта', '#ffd43b', '🚗'],
];

export function ruPlaces(spawn) {
  const at = (extra = {}) => ({ x: spawn.x, y: spawn.y, z: spawn.z, ...extra });
  return {
    pois: POIS.map(([type, name, color, icon]) => ({ type, name, x: spawn.x, y: spawn.y, z: spawn.z, color, ...(icon ? { icon } : {}) })),
    houses: [],
    treasures: [
      { x: -2500, z: -2500 }, { x: 2500, z: -2500 }, { x: -2500, z: 2500 }, { x: 2500, z: 2500 },
      { x: 0, z: -2600 }, { x: 0, z: 2600 }, { x: -2600, z: 0 }, { x: 2600, z: 0 },
      { x: -1200, z: -1200 }, { x: 1200, z: 1200 }, { x: -1200, z: 1200 }, { x: 1200, z: -1200 },
    ],
    rocks: [],
    spawn,
    spawns: [['🏙 Центр России', spawn]],
    jail: { ...spawn, exit: { ...spawn } },
    arena: { cx: spawn.x, cz: spawn.z, y: spawn.y },
    loaderPick: at(), loaderDrop: at(), mineDrop: at(),
    taxiSpawn: at({ ry: 0 }), vanSpawn: at({ ry: 0 }), busSpawn: at({ ry: 0 }),
    garbageBase: at({ ry: 0 }), garbageDrop: at(),
  };
}
