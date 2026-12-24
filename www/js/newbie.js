// Новичок: карточка «Первый день» на экране, метка следующего шага и окно со всеми шагами.
// Шаги и награды — firststeps.js, порядок хранит сервер (server/start.js); без сети — сохранение игрока.
import { G } from './state.js';
import { el, esc } from './podium.js';
import { Wide, tile, btn, ic } from './store.js';
import { STEPS, prizeText } from './firststeps.js';
import { expNeed, banner, moneyWhy } from './hud.js';
import { notify, $ } from './ui.js';
import { chat } from './chat.js';
import { sfx } from './audio.js';
import { tutorialActive } from './tutorial.js';

const ICON = {
  ride: ['M6 17a2.2 2.2 0 1 0 .01 0M18 17a2.2 2.2 0 1 0 .01 0M8 17h7l2.5-9H15M8 17l-2-5h6', '#ffd43b'], job: ['M4 8h16v11H4zM9 8V5h6v3M4 13h16', '#ff9f43'], food: ['M4 11a8 5 0 0 1 16 0zM3.5 14h17M5 17h14v1.5a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z', '#ffb52e'],
  hall: ['M12 3 3 8v2h18V8zM5 12v6M10 12v6M14 12v6M19 12v6M3 20.5h18', '#7ab8ff'], licence: ['M3 6h18v12H3zM8 10.2a1.7 1.7 0 1 0 .01 0M5.5 15.5c.4-1.8 4.6-1.8 5 0M14 10h4M14 13.5h4', '#6df08a'], car: ['M3 16v-3.5l2-1 2-4.5h9l3 4.5 2 1V16zM7 16a1.7 1.7 0 1 0 .01 0M17 16a1.7 1.7 0 1 0 .01 0', '#ff5f6d'],
};
const DAY = 'M12 3l2.6 5.6 6 .7-4.4 4.1 1.2 6-5.4-3-5.4 3 1.2-6L3.4 9.3l6-.7z';
const far = (d) => (d < 1000 ? `${Math.round(d)} м` : `${(d / 1000).toFixed(1).replace('.', ',')} км`);

class Newbie extends Wide {
  tab = 'day'; q = null; wait = 0; busy = 0;
  // m — состояние с сервера; без сети шаг лежит в сохранении игрока
  set(m) { this.srv = !!m; const p = G.profile; this.q = m ? m.q : G.net?.isServer ? null : (p.nb ??= (p.level || 1) > 3 ? STEPS.length : 0); this.key = ''; this.draw(); }
  has() { return this.q != null; }
  get step() { return this.q == null ? null : STEPS[this.q] || null; }
  poi(s) { const pl = G.player, l = G.world.pois.filter((x) => x.type === s.poi && !x.int), D = (x) => Math.hypot(x.x - pl.x, x.z - pl.z); return l.sort((a, b) => D(a) - D(b))[0] || null; }
  mark(say) { const s = this.step, t = s && this.poi(s); if (!t) return; G.waypoint = { x: t.x, z: t.z }; if (say) notify(`GPS: ${t.name || s.name}`, 'ok'); }
  // уже выполнено: права и машина могли появиться раньше, чем до них дошла очередь
  ready(s) { const p = G.profile, v = G.player.vehicle; return s.k === 'ride' ? !!v && !G.player.vehicleSeat : s.k === 'licence' ? !!p.licenses?.car : s.k === 'car' ? (p.cars || []).length > 0 : s.k === 'hall' ? !!p.benefitTaken : false; }
  // дела, которые заметны только в момент события: заказ на работе и еда
  did(what) { const s = this.step; if (s && s.k === what && !tutorialActive()) this.want = what; }
  done(s) {
    const now = performance.now(); if (now < this.busy) return; this.busy = now + 4000;
    if (this.srv) { if (!G.net?.connected) return; G.gp.save(); G.net.send({ t: 'nb', a: 'step', k: s.k }); return; }
    const p = G.profile; p.nb = this.q + 1; this.onNet({ a: 'step', q: p.nb, money: s.prize.money, inv: s.prize.inv, exp: s.prize.exp, text: prizeText({ ...s.prize, vc: 0 }) });
  }
  gain(m) { const p = G.profile; if (m.money) { moneyWhy('награда'); p.cash += m.money; sfx.money(); } if (m.inv) for (const [k, n] of Object.entries(m.inv)) p.inv[k] = Math.max(0, (p.inv[k] || 0) + n); if (m.exp) G.gp.gainExp(m.exp); if (m.money || m.inv || m.exp) G.gp.save(); }
  onNet(m) {
    if (m.a === 'state') { this.q = m.q; this.key = ''; return; }
    if (m.a === 'step') {
      const was = STEPS[m.q - 1], last = m.q >= STEPS.length; this.q = m.q; this.busy = performance.now() + 2000; this.want = ''; this.key = ''; this.wait = 0; this.gain(m); sfx.levelup();
      banner(last ? 'Первый день пройден!' : `${was.name}: готово`, m.text, 'lvl'); chat.sys(`[Первый день] «${was.name}» — готово. Награда: ${m.text}`);
      if (last) chat.sys('[Первый день] Все шаги пройдены. Дальше — задания дня, работа, дом и семья. Удачи в городе!'); else { chat.info(`[Первый день] Дальше: ${this.step.name}. ${this.step.hint}`); this.fresh = true; }
    }
    this.draw();
  }
  update(dt) {
    if ((this.wait -= dt) > 0) return; this.wait = 0.5; const s = this.step, hide = !s || tutorialActive() || G.gp?.dead || !!G.duel?.active; let c = $('nb-card');
    if (hide) { c?.classList.add('hidden'); return; }
    if (this.want === s.k || this.ready(s)) this.done(s);
    if (!c) { c = el('hidden', '<small></small><b></b><span></span>', 'button'); c.id = 'nb-card'; c.onclick = (e) => { e.stopPropagation(); sfx.click(); this.open(); }; $('minimap-wrap').append(c); }
    if (this.fresh !== false && !G.job?.target) { this.fresh = false; this.mark(); }
    const t = this.poi(s), d = t ? Math.hypot(t.x - G.player.x, t.z - G.player.z) : 0, text = s.k === 'job' && G.job ? 'идёт работа' : t && !G.interior ? far(d) : '', key = [this.q, text].join(); c.classList.remove('hidden'); if (key === this.key) return; this.key = key;
    c.querySelector('small').textContent = `Первый день ${this.q + 1}/${STEPS.length}`; c.querySelector('b').textContent = s.name; c.querySelector('span').textContent = text;
  }
  tabs() { return [['day', 'Первый день', DAY]]; }
  open(tab) { const gp = G.gp; if (!gp || gp.dead || G.duel?.active) return; if (this.root) { this.close(); return; } this.begin('newbie', 'НОВЫЙ<i>ИГРОК</i>', this.tabs(), tab || this.tab); }
  draw(top) { if (!this.root) return; const s = this.sec('goods nb', top); this['tab_' + this.tab](s, (t) => s.append(el('bz-note', t, 'p'))); s.scrollTop = this.keep; }
  tab_day(s, note) {
    if (this.q == null) { note('Сервер ещё не прислал шаги. Откройте окно чуть позже.'); return; }
    note(this.step ? `Шаг ${this.q + 1} из ${STEPS.length}. Шаги идут по порядку, награда приходит сразу.` : 'Все шаги пройдены. Загляните в задания дня: меню ☰ → «Задания дня».');
    for (const [i, x] of STEPS.entries()) {
      const ok = i < this.q, on = i === this.q, t = tile(ic(ICON[x.k][0], ok ? '#6df08a' : ICON[x.k][1]), x.name, `${esc(x.hint)}<br><em>${esc(prizeText(this.srv ? x.prize : { ...x.prize, vc: 0 }))}</em>`, btn(ok ? 'Готово' : on ? 'На карте' : 'Позже', () => { this.close(); this.mark(true); }, ok ? 'ok' : '', !on), on ? 'Сейчас' : '');
      if (!ok && !on) t.classList.add('later'); s.append(t);
    }
  }
}
export const newbie = G.nb = new Newbie();
