// Новичок: карточка «Первый день» на экране, метка следующего шага, окно со всеми шагами и подарки за время в игре.
// Шаги и награды — firststeps.js, порядок хранит сервер (server/start.js); без сети — сохранение игрока.
import { Gameplay } from './gameplay.js';
import { G } from './state.js';
import { el, esc } from './podium.js';
import { Wide, tile, btn, ic } from './store.js';
import { STEPS, prizeText } from './firststeps.js';
import { FIRST, DAILY } from './playgifts.js';
import { SKINS } from './models.js';
import { expNeed, banner, moneyWhy } from './hud.js';
import { notify, $ } from './ui.js';
import { chat } from './chat.js';
import { sfx } from './audio.js';
import { tutorialActive } from './tutorial.js';
import { CAP } from './mentors.js';

const ICON = {
  ride: ['M6 17a2.2 2.2 0 1 0 .01 0M18 17a2.2 2.2 0 1 0 .01 0M8 17h7l2.5-9H15M8 17l-2-5h6', '#ffd43b'], job: ['M4 8h16v11H4zM9 8V5h6v3M4 13h16', '#ff9f43'], food: ['M4 11a8 5 0 0 1 16 0zM3.5 14h17M5 17h14v1.5a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z', '#ffb52e'],
  hall: ['M12 3 3 8v2h18V8zM5 12v6M10 12v6M14 12v6M19 12v6M3 20.5h18', '#7ab8ff'], licence: ['M3 6h18v12H3zM8 10.2a1.7 1.7 0 1 0 .01 0M5.5 15.5c.4-1.8 4.6-1.8 5 0M14 10h4M14 13.5h4', '#6df08a'], car: ['M3 16v-3.5l2-1 2-4.5h9l3 4.5 2 1V16zM7 16a1.7 1.7 0 1 0 .01 0M17 16a1.7 1.7 0 1 0 .01 0', '#ff5f6d'],
};
const SHIELD = 2, PEOPLE = /^(Вас ударил|Вас сбила|Удар дубинкой|В вас стреляет|Взрыв$|Огонь)/;
const DAY = 'M12 3l2.6 5.6 6 .7-4.4 4.1 1.2 6-5.4-3-5.4 3 1.2-6L3.4 9.3l6-.7z';
const GIFT = 'M4 9h16v4H4zM5.5 13h13v8h-13zM12 9v12M12 9C8 9 6.5 7.5 7 5.5S10.5 4 12 9M12 9c4 0 5.5-1.5 5-3.5S13.5 4 12 9';
const far = (d) => (d < 1000 ? `${Math.round(d)} м` : `${(d / 1000).toFixed(1).replace('.', ',')} км`);

class Newbie extends Wide {
  tab = 'day'; q = null; wait = 0; busy = 0;
  // m — состояние с сервера; без сети шаг лежит в сохранении игрока
  set(m) { this.srv = !!m; const p = G.profile; this.q = m ? m.q : G.net?.isServer ? null : (p.nb ??= (p.level || 1) > 3 ? STEPS.length : 0); this.setGifts(m?.g); this.key = ''; this.draw(); }
  // ---------- подарки за время: считает сервер, между его ответами время идёт здесь ----------
  setGifts(g) { this.g = g || null; this.gAt = performance.now(); }
  get gifts() { return this.g ? (this.g.first ? FIRST : DAILY) : null; }
  get played() { return this.g ? this.g.sec + (performance.now() - this.gAt) / 1000 : 0; }
  gift() { const x = this.g && this.gifts[this.g.got]; return x && this.g.sec >= x[0] * 60 ? x : null; } // готов — только со слов сервера
  take() { if (!G.net?.connected) { notify('Нет связи с сервером', 'err'); return; } G.gp.save(); G.net.send({ t: 'nb', a: 'gift' }); }
  // ---------- защита до 2 уровня: люди и боты не ранят, а от аварии или падения новичок не умирает (на сервере — server/shield.js) ----------
  get safe() { return (G.profile?.level || 1) < SHIELD && !G.duel?.active; }
  guard(v, why = '') {
    if (!this.safe) return v; if (!PEOPLE.test(why)) return Math.min(v, Math.max(0, G.profile.health - 5));
    const now = performance.now(); if (now - (this.saidAt || -1e5) > 15000) { this.saidAt = now; notify(`Защита новичка: до ${SHIELD} уровня вас нельзя ранить`, 'ok', 3000); } return 0;
  }
  cant(r) { return r?.nb ? `${r.name} — новичок: до ${SHIELD} уровня его нельзя ранить` : this.safe ? `До ${SHIELD} уровня вы под защитой и сами не можете ранить игроков` : ''; }
  has() { return this.q != null; }
  get step() { return this.q == null ? null : STEPS[this.q] || null; }
  poi(s) { const pl = G.player, l = G.world.pois.filter((x) => x.type === s.poi && !x.int), D = (x) => Math.hypot(x.x - pl.x, x.z - pl.z); return l.sort((a, b) => D(a) - D(b))[0] || null; }
  mark(say) { const s = this.step, t = s && this.poi(s); if (!t) return; const d = Gameplay.poiSpot(t); G.waypoint = { x: d.x, z: d.z }; if (say) notify(`GPS: ${t.name || s.name}${Number.isFinite(t.doorX) ? ' · вход отмечен большим маркером' : ''}`, 'ok'); }
  // уже выполнено: права и машина могли появиться раньше, чем до них дошла очередь
  ready(s) { const p = G.profile, v = G.player.vehicle; return s.k === 'ride' ? !!v && !G.player.vehicleSeat : s.k === 'licence' ? !!p.licenses?.car : s.k === 'car' ? (p.cars || []).some((c) => !c.until) : s.k === 'hall' ? !!p.benefitTaken : false; }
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
    if (m.g) this.setGifts(m.g);
    if (m.a === 'gifts') { this.draw(); return; }
    if (m.a === 'back') { G.don?.cars(m.cars); G.gp.save(); notify('Время машины вышло: её забрали из гаража', 'info', 5000); return; }
    if (m.a === 'ready') { const x = this.gift(); if (x) { sfx.checkpoint(); notify(`Подарок за ${x[0]} минут в игре готов`, 'ok', 4500); chat.sys(`[Подарки] ${x[0]} минут в игре — вас ждёт: ${x[2]}. Телефон → Новичку → Подарки`); } this.key = ''; }
    if (m.a === 'gift') {
      this.gain(m); this.key = ''; sfx.levelup(); banner('Подарок за игру', m.text, 'lvl'); chat.sys(`[Подарки] Получено: ${m.text}`);
      if (m.wear != null) { const p = G.profile, w = (p.wardrobe ||= []); if (!w.includes(m.wear)) w.push(m.wear); G.gp.save(); chat.info(`Одежда «${SKINS[m.wear]?.name}» лежит в гардеробе: магазин 24/7 → Одежда`); }
      if (m.cars) { G.don?.cars(m.cars); G.gp.save(); chat.info('Спорткар на 24 часа — в гараже. Вызвать: телефон → Транспорт или /car. Для машины нужны права'); }
    }
    if (m.a === 'step') {
      const was = STEPS[m.q - 1], last = m.q >= STEPS.length; this.q = m.q; this.busy = performance.now() + 2000; this.want = ''; this.key = ''; this.wait = 0; this.gain(m); sfx.levelup();
      banner(last ? 'Первый день пройден!' : `${was.name}: готово`, m.text, 'lvl'); chat.sys(`[Первый день] «${was.name}» — готово. Награда: ${m.text}`);
      if (last) chat.sys('[Первый день] Все шаги пройдены. Дальше — задания дня, работа, дом и семья. Удачи в городе!'); else { chat.info(`[Первый день] Дальше: ${this.step.name}. ${this.step.hint}`); this.fresh = true; }
    }
    this.draw();
  }
  update(dt) {
    if ((this.wait -= dt) > 0) return; this.wait = 0.5; const safe = this.safe; if (this.wasSafe && !safe && !G.duel?.active) { chat.sys(`[Защита] У вас ${SHIELD} уровень: защита новичка закончилась. Теперь вас могут ранить, а вы — ответить`); notify('Защита новичка закончилась', 'info', 5000); } if (safe && this.wasSafe == null) chat.info(`[Защита] До ${SHIELD} уровня вас нельзя убить, обыскать и оштрафовать. Щит рядом со здоровьем — защита включена`); if (!G.duel?.active) { this.wasSafe = safe; document.querySelector('.hud-vit')?.classList.toggle('safe', safe); } const s = this.step, gift = this.gift(), hide = (!s && !gift) || tutorialActive() || G.gp?.dead || !!G.duel?.active; let c = $('nb-card');
    if (hide) { c?.classList.add('hidden'); return; }
    if (s) if (this.want === s.k || this.ready(s)) this.done(s);
    if (!c) { c = el('hidden', '<small></small><b></b><span></span>', 'button'); c.id = 'nb-card'; c.onclick = (e) => { e.stopPropagation(); sfx.click(); this.open(this.gift() ? 'gift' : 'day'); }; $('minimap-wrap').append(c); }
    if (s && this.fresh !== false && !G.job?.target) { this.fresh = false; this.mark(); }
    c.classList.toggle('gift', !!gift); if (gift) { c.classList.remove('hidden'); if (this.key === 'gift') return; this.key = 'gift'; c.querySelector('small').textContent = 'Подарок'; c.querySelector('b').textContent = `За ${gift[0]} минут в игре`; c.querySelector('span').textContent = 'нажмите: забрать'; return; }
    const t = this.poi(s), d = t ? Math.hypot(t.x - G.player.x, t.z - G.player.z) : 0, text = s.k === 'job' && G.job ? 'идёт работа' : t && !G.interior ? far(d) : '', key = [this.q, text].join(); c.classList.remove('hidden'); if (key === this.key) return; this.key = key;
    c.querySelector('small').textContent = `Первый день ${this.q + 1}/${STEPS.length}`; c.querySelector('b').textContent = s.name; c.querySelector('span').textContent = text;
  }
  tabs() { return [['day', 'Первый день', DAY], ['gift', 'Подарки', GIFT]]; }
  open(tab) { const gp = G.gp; if (!gp || gp.dead || G.duel?.active) return; if (this.root) { this.close(); return; } this.begin('newbie', 'НОВЫЙ<i>ИГРОК</i>', this.tabs(), tab || this.tab); if (this.srv) G.net.send({ t: 'nb', a: 'gifts' }); }
  draw(top) { if (!this.root) return; const s = this.sec('goods nb', top); this['tab_' + this.tab](s, (t) => s.append(el('bz-note', t, 'p'))); s.scrollTop = this.keep; }
  tab_gift(s, note) {
    if (!this.g) { note('Подарки за время в игре работают только на сервере.'); return; }
    const sec = this.played, l = this.gifts, now = this.gift(); note(this.g.got >= l.length ? 'Все подарки получены. Завтра будут новые.' : this.g.first ? `Вы в игре уже ${Math.floor(sec / 60)} мин. Это подарки новичка, их можно собирать и за несколько дней.` : `Сегодня в игре: ${Math.floor(sec / 60)} мин. Каждый день — новые подарки. Время идёт, пока вы играете, а не стоите на месте.`);
    for (const [i, [min, , text]] of l.entries()) {
      const ok = i < this.g.got, on = i === this.g.got && !!now, left = Math.max(1, Math.ceil(min - sec / 60)), k = Math.min(1, sec / 60 / min);
      s.append(tile(ic(GIFT, ok ? '#6df08a' : on ? '#ffc53d' : '#ff5f6d'), `${min} минут`, `${esc(text)}<span class="ny-bar"><i style="width:${(ok ? 1 : k) * 100}%"></i></span>`, btn(ok ? 'Получен' : on ? 'Забрать' : i === this.g.got ? `Через ${left} мин` : 'Позже', () => this.take(), ok ? 'ok' : on ? 'gold' : '', !on), ok ? '' : on ? 'Готов' : ''));
    }
  }
  tab_day(s, note) {
    if (this.q == null) { note('Сервер ещё не прислал шаги. Откройте окно чуть позже.'); return; }
    note(this.step ? `Шаг ${this.q + 1} из ${STEPS.length}. Шаги идут по порядку, награда приходит сразу.${this.safe ? ` До ${SHIELD} уровня вас нельзя убить, обыскать и оштрафовать.` : ''}` : 'Все шаги пройдены. Загляните в задания дня: меню ☰ → «Задания дня».');
    if (G.mentor?.s?.role === 'pupil') { const q = G.mentor.s; s.append(tile(ic(CAP, '#ffc53d'), q.by ? `Наставник: ${q.by}` : 'Нужна помощь?', q.by ? `Вместе уже ${q.min} мин` : 'Опытный игрок всё покажет. Награду получите оба', btn(q.by ? 'Открыть' : 'Наставник', () => { this.close(); G.pals.open('mentor'); }, 'gold'))); }
    for (const [i, x] of STEPS.entries()) {
      const ok = i < this.q, on = i === this.q, t = tile(ic(ICON[x.k][0], ok ? '#6df08a' : ICON[x.k][1]), x.name, `${esc(x.hint)}<br><em>${esc(prizeText(this.srv ? x.prize : { ...x.prize, vc: 0 }))}</em>`, btn(ok ? 'Готово' : on ? 'На карте' : 'Позже', () => { this.close(); this.mark(true); }, ok ? 'ok' : '', !on), on ? 'Сейчас' : '');
      if (!ok && !on) t.classList.add('later'); s.append(t);
    }
  }
}
export const newbie = G.nb = new Newbie();
