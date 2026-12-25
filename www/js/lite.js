// Лёгкий вид интерфейса: кнопки, панели, снег и гирлянда на месте, но без размытия заднего плана под ними и без
// медленного движения фото в лаунчере. Размытие заставляет видеокарту заново собирать кадр под каждой кнопкой:
// на слабом устройстве оно стоит дороже самой игры. Включается само, когда кадров мало, и помнится две недели.
const KEY = 'vx_lite', KEEP = 14 * 864e5, SLOW = 45, WIN = 2000;
const cls = () => document.documentElement.classList;
let slow = false, plain = false; // slow — устройство не тянет; plain — графика ниже высокой
try { slow = Date.now() - Number(localStorage.getItem(KEY) || 0) < KEEP; } catch { /* */ }
const show = () => cls().toggle('lite', slow || plain);

export const isLite = () => slow || plain;
export const setPlain = (on) => { plain = !!on; show(); };
export function tooSlow() { if (slow) return; slow = true; try { localStorage.setItem(KEY, String(Date.now())); } catch { /* */ } show(); }

// Счётчик кадров: true — need отрезков подряд медленные. Первый после паузы не считается: страница ещё собирается
export class Pace {
  constructor(win = WIN, need = 2) { this.win = win; this.need = need; this.rest(); }
  rest() { this.t = this.n = this.bad = 0; this.warm = false; }
  tick(ms) {
    if (!(ms >= 0) || ms > 1000) { this.rest(); return false; }
    this.t += ms; this.n++; if (this.t < this.win) return false;
    const fps = this.n * 1000 / this.t; this.t = this.n = 0; if (!this.warm) { this.warm = true; return false; }
    this.bad = fps < SLOW ? this.bad + 1 : 0; return this.bad >= this.need;
  }
}
// Следить за скоростью лаунчера, пока on() истинно
let busy = false;
export function watchLite(on) {
  show(); if (slow || busy) return; busy = true;
  const pace = new Pace(); let last = performance.now();
  const loop = (now) => { if (slow || !on()) { busy = false; return; } if (document.hidden) pace.rest(); else if (pace.tick(now - last)) tooSlow(); last = now; requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
}
