// Светофоров в игре больше нет. Они стояли и ничего не делали — владелец игры решил их убрать (24.12.2026).
// Файл оставлен тихой заглушкой: остальные части игры спрашивают у него перекрёстки и сигналы и получают спокойный
// ответ «ничего нет», поэтому машины едут как обычно, а столбы нигде не рисуются.
// Вместе со светофорами убран и штраф за проезд на красный: штрафовать за то, чего нет, нельзя. Штрафы полиции и суда,
// их список и оплата в банкомате остались (fines.js, store.js).
import { G } from './state.js';

export const RED_FINE = { min: 0, max: 0 };
export const TIMING = { green: 0, yellow: 0, red: 0, allRed: 0, cycle: 0 };
export const phaseOf = () => null;
export const clock = () => 0;

export class Traffic {
  constructor() {
    G.traffic = this;
    this.t = 0; this.hot = []; this.grid = new Map(); this.zone = null; this.zap = null;
    this.built = new Set(); this.gtaCount = 0; this.city = false; this.own = null;
  }
  init() {}
  add() {}
  around() { return []; }
  lit() { return null; }
  nearest() { return null; }
  signal() { return null; }
  junction() { return null; }
  update() {}
  drivePlayer() {}
  show() {}
  scan() {}
  ran() {}
  botRan() {}
  redHint() {}
  flash() {}
  accident() {}
  clear() {}
  release() {}
  build() {}
  drop() {}
  initCity() {}
  initGta() {}
  straight() { return false; }
}
