// Общее состояние игры, которое используют все модули.
export const VERSION = '4.63.0';

export const G = {
  scene: null,
  camera: null,
  renderer: null,
  world: null,
  player: null,
  profile: null,      // сохраняемые данные персонажа
  settings: null,     // настройки
  peds: [],           // NPC и боты-игроки
  vehicles: [],       // все машины в мире
  remotes: new Map(), // игроки по сети
  interactables: [],  // точки взаимодействия
  time: 8 * 60,       // игровое время в минутах (0..1440)
  serverWorld: null,  // онлайн: {mins, w, at} — общее время и погода от сервера
  bankSrv: null,  // онлайн: {dep, prin, left, debt, limit} — депозит и кредит в банке
  paused: false,
  online: false,
  serverName: 'Оффлайн',
  playerId: 0,
  job: null,
  waypoint: null,
};

export const rand = (a, b) => a + Math.random() * (b - a);
export const randi = (a, b) => Math.floor(rand(a, b + 1));
export const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const dist2 = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);
export const fmtMoney = (n) => '$' + Math.floor(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
export function angleLerp(a, b, t) {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}
