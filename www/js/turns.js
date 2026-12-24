// Много мелких дел по очереди. У ячейки карты больше сотни текстур: если начать читать их разом, картинка замирает.
// Поэтому подряд работаем не дольше ms миллисекунд, потом даём игре нарисовать кадр. На экране загрузки (fast) и
// в свёрнутой игре паузы не нужны: там важнее скорость.
export class Turns {
  constructor({ ms = 4, gap = 8, now = () => performance.now(), later = (f, t) => setTimeout(f, t), hidden = () => typeof document !== 'undefined' && document.hidden } = {}) {
    Object.assign(this, { ms, gap, now, later, hidden }); this.q = []; this.on = false; this.fast = 0;
  }
  // → обещание с результатом f; порядок дел сохраняется
  run(f) { return new Promise((ok, bad) => { this.q.push([f, ok, bad]); if (!this.on) { this.on = true; this.later(() => this.go(), 0); } }); }
  go() {
    const t = this.now(), free = this.hidden(), ms = this.fast ? 120 : this.ms;
    while (this.q.length) {
      const [f, ok, bad] = this.q.shift(); try { ok(f()); } catch (e) { bad(e); }
      if (!free && this.q.length && this.now() - t >= ms) { this.later(() => this.go(), this.fast ? 0 : this.gap); return; }
    }
    this.on = false;
  }
}
