// Дорога и погода: сцепление колёс с асфальтом.
// В дождь тормозной путь длиннее и машину заносит, по снегу и гололёду — ещё сильнее.
// Модуль ничего не рисует и почти ничего не стоит: раз в кадр из game.js ему сообщают, сколько
// сейчас дождя и снега, а он держит одно число — сцепление дороги, которым пользуется физика машин.
// Состояние считается из общей погоды, поэтому у всех игроков дорога одинаковая.
import { G, clamp } from './state.js';
import { isWinter } from './winter.js';

// grip — сцепление, 1 = сухой асфальт, 0,3 = гололёд; wet/snow/ice — насколько дорога мокрая,
// заснеженная и обледеневшая (0..1); kind и name — что показать игроку
export const road = { grip: 1, wet: 0, snow: 0, ice: 0, kind: 'dry', name: '', aquaplane: 0 };

let rain = 0, snow = 0, storm = 0, was = 'dry', dry = 0;

// Раз в кадр из game.js: сколько дождя (r), снега (s) и грозы (st) сейчас на карте.
export function roadWeather(r, s, st = 0) { rain = clamp(r || 0, 0, 1); snow = clamp(s || 0, 0, 1); storm = clamp(st || 0, 0, 1); }

// 1 — сухой асфальт, меньше — скользко. Этим числом пользуется физика машины.
export const roadGrip = () => road.grip;

// Мокрая ли дорога: нужно для аквапланирования на скорости.
export const roadWet = () => road.wet;

// Что написать игроку и насколько это серьёзно: 0 — сухо, 1 — мокро, 2 — снег, 3 — гололёд
export const roadKind = () => road.kind;

// Насколько долго тормозит машина: во столько раз тормозной путь длиннее, чем на сухом асфальте.
// Число нужно подсказке в интерфейсе и проверкам.
export function brakeStretch(grip = road.grip) { return 1 / clamp(0.35 + 0.65 * grip, 0.3, 1); }

// Раз в кадр. Намокает дорога за секунды, а сохнет минутами — так и в жизни: дождь кончился,
// а асфальт ещё скользкий.
export function updateRoad(dt) {
  const inside = !!G.interior;
  const to = inside ? 0 : rain;
  road.wet += (to - road.wet) * Math.min(1, dt / (to > road.wet ? 5 : 150));
  const sn = inside ? 0 : snow;
  road.snow += (sn - road.snow) * Math.min(1, dt / (sn > road.snow ? 20 : 240));
  // Гололёд: зимой ночью и под утро, особенно если днём шёл дождь или лежал снег.
  const h = G.time || 0, night = h < 420 || h > 1300 ? 1 : 0, cold = isWinter() ? 1 : 0;
  const iceTo = inside ? 0 : cold * night * (0.5 + 0.5 * Math.max(road.wet, road.snow));
  road.ice += (iceTo - road.ice) * Math.min(1, dt / (iceTo > road.ice ? 25 : 90));
  // Сцепление: мокрый асфальт, ливень, снег и лёд отнимают каждый своё.
  let g = 1;
  g -= road.wet * 0.36;             // обычный дождь
  g -= road.wet * storm * 0.18;     // ливень и гроза — лужи
  g -= road.snow * 0.42;            // снег на дороге
  g -= road.ice * 0.50;             // гололёд
  road.grip = clamp(g, 0.3, 1);
  road.kind = road.ice > 0.3 ? 'ice' : road.snow > 0.3 ? 'snow' : road.wet > 0.22 ? 'wet' : 'dry';
  road.name = road.kind === 'ice' ? 'Гололёд' : road.kind === 'snow' ? 'Снег на дороге' : road.kind === 'wet' ? 'Мокрая дорога' : '';
  // Дорога высохла окончательно — запоминаем, сколько времени уже сухо (нужно подсказке)
  dry = road.kind === 'dry' ? dry + dt : 0;
  road.aquaplane = road.wet;
  return road.kind !== was ? (was = road.kind) : null; // вернёт новый вид дороги, если он только что сменился
}

// Сообщение игроку, когда дорога стала скользкой или снова высохла.
export function roadNews(kind) {
  if (kind === 'wet') return ['Дорога мокрая: тормозной путь длиннее, в поворотах заносит', 'info'];
  if (kind === 'snow') return ['На дороге снег: машина скользит, тормозите заранее', 'info'];
  if (kind === 'ice') return ['Гололёд: машину заносит даже на прямой, тормозите очень заранее', 'err'];
  if (kind === 'dry') return ['Дорога высохла', 'ok'];
  return null;
}
