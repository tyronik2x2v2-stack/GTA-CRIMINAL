// Общий мир сервера: одно игровое время и одна погода для всех игроков онлайн.
// Время идёт 1 игровая минута за реальную секунду (как раньше у каждого клиента само по себе),
// но считается от эпохи, а не от момента входа в игру: все игроки сходятся точно, без накопления ошибок.
// Погода одна на всех и меняется раз в 11 минут — тот же слот, что на клиенте (gtasky.js, SLOT),
// а выбор детерминированный по номеру слота, поэтому сервер всегда знает текущую погоду.

export const SLOT_SEC = 11 * 60; // погода меняется раз в 11 минут

// Имена из таблиц клиента (REGION и WINTER в gtasky.js): [погода, вес]
// Солнечная погода чаще, дождь — иногда, песчаная буря — редко.
const WEATHERS = [
  ['EXTRASUNNY_LA', 3], ['SUNNY_LA', 3], ['SUNNY_SF', 2], ['CLOUDY_LA', 2], ['CLOUDY_SF', 2],
  ['EXTRASUNNY_COUNTRYSIDE', 1], ['FOGGY_SF', 1], ['SUNNY_VEGAS', 1], ['CLOUDY_VEGAS', 1],
  ['RAINY_SF', 1.2], ['RAINY_COUNTRYSIDE', 0.8], ['SANDSTORM_DESERT', 0.4],
];
const SUM = WEATHERS.reduce((a, w) => a + w[1], 0);

// тот же хэш, что на клиенте (gtasky.js pick) — детерминированный выбор по слоту времени
const hash = (n) => { let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b); x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35); return ((x ^ (x >>> 16)) >>> 0) / 4294967296; };

// Игровые минуты сейчас: эпоха + сдвиг 07:00. 1 реальная секунда = 1 игровая минута.
export const worldMinutes = (now = Date.now()) => (Math.floor(now / 1000) + 420) % 1440;

// Погода текущего слота. Зимой (декабрь–февраль) песчаной бури не бывает:
// в зимних таблицах клиента её нет, вместо неё идёт снег (RAINY_SF в WINTER).
export function weatherAt(now = Date.now()) {
  const slot = Math.floor(now / 1000 / SLOT_SEC);
  let r = hash(slot * 7 + 131) * SUM, name = WEATHERS[0][0];
  for (const w of WEATHERS) if ((r -= w[1]) <= 0) { name = w[0]; break; }
  const m = new Date(now).getMonth();
  if (name === 'SANDSTORM_DESERT' && (m === 11 || m < 2)) return 'RAINY_SF';
  return name;
}

// Выходные по Москве: PayDay ×2 с пятницы 00:00 МСК до понедельника 00:00 МСК (пт, сб, вс)
export const weekendX2 = (now = Date.now()) => { const d = new Date(now + 3 * 3600e3).getUTCDay(); return d === 5 || d === 6 || d === 0; };

// Одним пакетом для рассылки игрокам: { mins — время в минутах 0..1440, w — погода, x2 — двойной PayDay }
export const worldAt = (now = Date.now()) => ({ mins: worldMinutes(now), w: weatherAt(now), x2: weekendX2(now) ? 1 : 0 });
