// Свои машины: модели лежат в игре (assets/cars), а не в файлах GTA. Собираются в tools/cars/build.mjs, номера те же, что в сохранениях.
// Езда — как в handling.cfg: ride = [сопротивление воздуха, центр масс x, y, z, потеря сцепления в заносе, баланс сцепления, привод,
// баланс тормозов, сила подвески, гашение, верхний предел, нижний предел, баланс подвески, против клевка]
const RU = 'Русские машины', LUX = 'Немецкие машины';
export const OWN = {
  m5f90: { name: 'BMW M5 F90', section: LUX, price: 320000, maxSpeed: 85, accel: 15.5, len: 4.99, wid: 2.0, h: 1.48, seats: 5, tank: 68, mass: 1950, turnMass: 4400, grip0: 0.85, lock: 32, brake: 32, dmg: 0.4, like: 'sultan',
    ride: [1.9, 0, 0.1, -0.14, 0.86, 0.5, '4', 0.52, 1.3, 0.14, 0.24, -0.12, 0.5, 0.35], colors: ['#0f1216', '#e9ebee', '#1d3f8f', '#7d8288', '#5a0f16', '#1f4d45'] },
  // модели CC BY 4.0, авторы — в CREDITS.md
  vaz2107: { name: 'ВАЗ-2107 «Семёрка»', section: RU, price: 9000, maxSpeed: 41.7, accel: 8.6, len: 4.18, wid: 1.68, h: 1.43, seats: 4, tank: 39, mass: 1050, turnMass: 2200, grip0: 0.68, lock: 36, brake: 25, dmg: 0.5, like: 'greenwoo',
    ride: [2.2, 0, 0, -0.05, 0.82, 0.5, 'R', 0.55, 1.1, 0.1, 0.28, -0.16, 0.5, 0.3], colors: ['#7a1218', '#e9e6dc', '#1f3f6d', '#2f5d3a', '#b9b08f', '#0f1114', '#5b2a56', '#6b7177'] },
  vaz2109: { name: 'ВАЗ-2109 «Девятка»', section: RU, price: 12000, maxSpeed: 43.5, accel: 9.4, len: 4.0, wid: 1.66, h: 1.45, seats: 4, tank: 43, mass: 945, turnMass: 1900, grip0: 0.74, lock: 36, brake: 26, dmg: 0.55, like: 'blistac',
    ride: [2.1, 0, 0.15, -0.08, 0.84, 0.5, 'F', 0.58, 1.2, 0.12, 0.27, -0.15, 0.5, 0.3], colors: ['#5a1024', '#e9ebee', '#16181c', '#24513f', '#274b86', '#7d8288', '#c9b98a', '#3c2352'] },
  gaz3110: { name: 'ГАЗ-3110 «Волга»', section: RU, price: 18000, maxSpeed: 48, accel: 9.0, len: 4.87, wid: 1.8, h: 1.47, seats: 5, tank: 55, mass: 1400, turnMass: 3400, grip0: 0.7, lock: 36, brake: 25, dmg: 0.42, like: 'glendale',
    ride: [2.1, 0, 0, -0.05, 0.84, 0.51, 'R', 0.55, 1.0, 0.09, 0.3, -0.17, 0.5, 0.35], colors: ['#e9ebee', '#101216', '#26364f', '#4b5157', '#5a1217', '#2c4a3a', '#8b8f93'] },
  vesta: { name: 'Lada Vesta', section: RU, price: 34000, maxSpeed: 51, accel: 10.4, len: 4.41, wid: 1.78, h: 1.5, seats: 5, tank: 55, mass: 1270, turnMass: 2800, grip0: 0.78, lock: 35, brake: 28, dmg: 0.45, like: 'premier',
    ride: [2.0, 0, 0.12, -0.1, 0.85, 0.5, 'F', 0.58, 1.3, 0.13, 0.26, -0.14, 0.5, 0.3], colors: ['#3f9b2f', '#e9ebee', '#15181c', '#8a1218', '#c9471a', '#5b636b', '#23407a', '#8f8778'] },
  gazm1: { name: 'ГАЗ-М1 «Эмка»', section: RU, price: 60000, maxSpeed: 30, accel: 6.4, len: 4.6, wid: 1.77, h: 1.89, seats: 5, tank: 60, mass: 1370, turnMass: 3300, grip0: 0.62, lock: 33, brake: 20, dmg: 0.35, like: 'hustler',
    ride: [2.6, 0, 0, -0.1, 0.84, 0.5, 'R', 0.55, 1.0, 0.09, 0.32, -0.18, 0.5, 0.3], colors: ['#0c0d0f', '#5a0f16', '#1e3a2c', '#8c7a55', '#22304a', '#d9d2bd'] },
  paz3205: { name: 'ПАЗ-32053', section: RU, price: 38000, maxSpeed: 27, accel: 5.6, len: 7.0, wid: 2.5, h: 2.91, seats: 6, tank: 105, mass: 5000, turnMass: 24000, grip0: 0.66, lock: 34, brake: 20, dmg: 0.4, like: 'coach', parts: false,
    ride: [3.2, 0, 0, -0.35, 0.82, 0.47, 'R', 0.55, 1.2, 0.08, 0.34, -0.2, 0.48, 0], colors: ['#ffffff', '#ffd98a', '#bcd7ff', '#ffb3a0', '#c6e8bf'] },
  gaz66: { name: 'ГАЗ-66 «Шишига»', section: RU, price: 45000, maxSpeed: 26.5, accel: 6.6, len: 5.65, wid: 2.3, h: 2.62, seats: 2, tank: 210, mass: 4500, turnMass: 17000, grip0: 0.72, lock: 32, brake: 20, dmg: 0.25, like: 'barracks', parts: false,
    ride: [3.4, 0, 0, -0.4, 0.8, 0.48, '4', 0.52, 1.2, 0.07, 0.42, -0.26, 0.5, 0], colors: ['#ffffff', '#cfe0bd', '#d8c9a4', '#c3cdd6'] },
  taxi2109: { name: 'ВАЗ-2109 «Такси»', section: RU, price: 0, maxSpeed: 43.5, accel: 9.4, len: 4.0, wid: 1.66, h: 1.45, seats: 4, tank: 43, mass: 965, turnMass: 1950, grip0: 0.74, lock: 36, brake: 26, dmg: 0.55, like: 'blistac', taxi: true,
    ride: [2.1, 0, 0.15, -0.08, 0.84, 0.5, 'F', 0.58, 1.2, 0.12, 0.27, -0.15, 0.5, 0.3], colors: ['#ffffff'] },
  dps2109: { name: 'ВАЗ-2109 «ДПС»', section: RU, price: 0, maxSpeed: 47, accel: 10.6, len: 4.0, wid: 1.66, h: 1.45, seats: 4, tank: 43, mass: 985, turnMass: 2000, grip0: 0.78, lock: 36, brake: 28, dmg: 0.45, like: 'blistac', police: true,
    ride: [2.0, 0, 0.15, -0.1, 0.85, 0.5, 'F', 0.58, 1.3, 0.13, 0.26, -0.14, 0.5, 0.3], colors: ['#ffffff'] },
};
// эксклюзивы доната (server/goods.js): та же модель, другой кузов; буква после цвета — покрытие, см. paintOf в assets.js
Object.assign(OWN, {
  m5gold: { ...OWN.m5f90, name: 'BMW M5 F90 «Gold»', price: 0, vc: true, maxSpeed: 88, colors: ['#d99a1ec'] },
  chrome07: { ...OWN.vaz2107, name: 'ВАЗ-2107 «Хром»', price: 0, vc: true, maxSpeed: 55.5, accel: 12.5, brake: 30, grip0: 0.8, colors: ['#c9d2dcc'] },
  gold07: { ...OWN.vaz2107, name: 'ВАЗ-2107 «Золото»', price: 0, vc: true, maxSpeed: 58, accel: 13.5, brake: 30, grip0: 0.82, colors: ['#d99a1ec'] },
});
export const SAME_AS = { m5gold: 'm5f90', chrome07: 'vaz2107', gold07: 'vaz2107' };
// русские машины в потоке: чем чаще в списке, тем чаще на дороге; за городом — свои
export const RU_CARS = ['vaz2107', 'vaz2107', 'vaz2107', 'vaz2109', 'vaz2109', 'vaz2109', 'gaz3110', 'gaz3110', 'vesta', 'vesta', 'taxi2109', 'paz3205'], RU_LAND = ['vaz2107', 'vaz2107', 'vaz2109', 'gaz3110', 'gaz66', 'gaz66', 'paz3205', 'gazm1'];
export const isOwn = (model) => !!OWN[model];
