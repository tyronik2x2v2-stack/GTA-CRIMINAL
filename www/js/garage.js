// Автосалон с подиумом и тест-драйвом, мастерская тюнинга. Покупку и переделку на сервере проверяет server/donate.js.
import { G, fmtMoney } from './state.js';
import { notify, confirmBox } from './ui.js';
import { chat } from './chat.js';
import { sfx } from './audio.js';
import { banner, moneyWhy } from './hud.js';
import { CAR_MODELS, CAR_COLORS } from './models.js';
import { Vehicle } from './entities.js';
import { fleetHas, hexOf } from './assets.js';
import { picture } from './showroom.js';
import { Podium, el, esc, svg, cashLine } from './podium.js';
import { PARTS, NEON, NEON_PRICE, RIMS, RIM_PRICE, PAINT, PLATE_RE, PLATE_NEW, partPrice, platePrice, tuneBill, cleanTune, tuneK, randomPlate } from './tunes.js';

const CAR = 'M3 16v-3.5l2-1 2-4.5h9l3 4.5 2 1V16zM7 16a1.7 1.7 0 1 0 .01 0M17 16a1.7 1.7 0 1 0 .01 0';
const SEC = { // раздел парка → короткое имя и значок
  'Русские машины': ['Русские', CAR], 'Немецкие машины': ['Немецкие', 'M2.5 16v-3l3-1.5L9 8h6l3 3.5 3.5 1V16zM7 16a1.7 1.7 0 1 0 .01 0M17 16a1.7 1.7 0 1 0 .01 0'], '': ['Популярные', 'M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.4l-5.3 3 1.2-6L3.4 9.3l6-.7z'], 'Обычные': ['Обычные', CAR], 'Простые и старые': ['Простые', CAR], 'Седаны и бизнес': ['Седаны', CAR],
  'Спортивные и дорогие': ['Спорт', 'M2 15.5 5 12l5-3h5l5 3.5 2 1V16H2zM7 16a1.7 1.7 0 1 0 .01 0M17 16a1.7 1.7 0 1 0 .01 0'], 'Рабочие и грузовики': ['Грузовые', 'M2 7h11v9H2zM13 10h4l4 3.5V16h-8zM6 16a1.7 1.7 0 1 0 .01 0M17 16a1.7 1.7 0 1 0 .01 0'], 'Мотоциклы': ['Мотоциклы', 'M5.5 13a3 3 0 1 0 .01 0M18.5 13a3 3 0 1 0 .01 0M5.5 16l5-6h5l3 6M14 7h3'], 'Велосипеды': ['Велосипеды', 'M5.5 12a3.5 3.5 0 1 0 .01 0M18.5 12a3.5 3.5 0 1 0 .01 0M5.5 15.5 9 9h6l3.5 6.5M12 15.5 9 9M8 9h2M15 9l-1-3h3'],
  'Лодки': ['Лодки', 'M3 14h18l-3 5H6zM11 4v10M11 5l6 7h-6'], 'Вертолёты и самолёты': ['Авиация', 'M10.5 3h3v6l8 4.5V16l-8-2.5V18l2.5 2v1.5L12 20.5l-4 1V20l2.5-2v-4.5l-8 2.5v-2.5l8-4.5z'],
};
const craft = (s) => ['boat', 'heli', 'plane'].includes(s.kind), kmh = (v) => Math.round(v * 3.6) + ' км/ч';
const bar = (n, v, t, was) => `<div><small>${n}</small><i><u style="width:${Math.round(Math.min(1, v) * 100)}%"></u></i><b>${t}${was ? `<em>${was}</em>` : ''}</b></div>`;
const stats = (s, k = null) => `<div class="vs-stats">${bar('Скорость', (s.maxSpeed * (k?.top || 1)) / 95, kmh(s.maxSpeed * (k?.top || 1)))}${bar('Разгон', (s.accel * (k?.acc || 1)) / 19, (s.accel * (k?.acc || 1)).toFixed(1))}${k ? bar('Тормоза', k.brk / 1.6, '×' + k.brk) + bar('Хват', k.grip / 1.25, '×' + k.grip) : bar('Мест', (s.seats || 2) / 6, s.seats || 2)}</div>`;
const paints = (s) => (s.colors?.length ? [...new Set([...s.colors, ...CAR_COLORS])] : CAR_COLORS).slice(0, 16);

// ---------- автосалон ----------
class Dealer extends Podium {
  constructor() { super(); this.sel = {}; this.color = {}; this.tab = null; }
  open() {
    const all = Object.entries(CAR_MODELS).filter(([, s]) => s.price > 0 && !s.blocked && (G.world.gta || !craft(s))).filter(([m, s]) => !s.fleet || fleetHas(m)); this.secs = new Map();
    for (const e of all) { const k = e[1].fleet ? e[1].section || '' : ''; (this.secs.get(k) || this.secs.set(k, []).get(k)).push(e); } const order = Object.keys(SEC), at = (k) => { const i = order.indexOf(k); return i < 0 ? 50 : i; };
    const keys = [...this.secs.keys()].sort((a, b) => at(a) - at(b)); for (const l of this.secs.values()) l.sort((a, b) => a[1].price - b[1].price); if (!keys.length) { notify('В салоне сейчас нет машин', 'err'); return; }
    this.frame('dealer', 'АВТО<i>САЛОН</i>', keys.map((k) => [k, SEC[k]?.[0] || k, SEC[k]?.[1] || CAR]), cashLine()); this.go(this.secs.has(this.tab) ? this.tab : keys[0]);
  }
  go(tab) {
    this.tab = tab; this.tabOn(tab); const box = this.root.querySelector('aside'), l = this.secs.get(tab); box.innerHTML = ''; box.className = 'k-car'; const cur = l.find(([m]) => m === this.sel[tab]) || l[0];
    for (const [m, s] of l) { const c = el('vs-card' + (m === cur[0] ? ' on' : ''), `<i class="im"></i><span>${esc(s.name)}</span><p class="${this.can(s) ? '' : 'no'}">${fmtMoney(s.price)}</p>`, 'button'); c.onclick = () => { sfx.click(); box.querySelector('.on')?.classList.remove('on'); c.classList.add('on'); this.pick(m); }; box.append(c); this.lazy(c, () => picture({ car: m })); }
    box.scrollTop = 0; const on = box.querySelector('.on'); if (on.offsetTop + on.offsetHeight > box.clientHeight) box.scrollTop = on.offsetTop - 60; this.pick(cur[0]);
  }
  can(s) { return G.profile.cash + G.profile.bank >= s.price; }
  pick(m) {
    this.sel[this.tab] = this.model = m; const s = CAR_MODELS[m], list = paints(s), plain = ['heli', 'plane', 'boat'].includes(s.kind) && !s.colors?.length, c = (this.color[m] ||= list[0]), box = this.root.querySelector('.vs-info');
    this.stage.show({ car: m, color: c }).catch(() => notify('Модель не загрузилась', 'err'));
    box.innerHTML = `<h3>${esc(s.name)}</h3>${stats(s)}<div class="vs-colors">${plain ? '' : list.map((x) => `<button data-c="${x}" class="${x === c ? 'on' : ''}" style="--c:${hexOf(x)}" aria-label="Цвет"></button>`).join('')}</div><div class="vs-acts">${craft(s) ? '' : '<button class="vs-buy off" data-a="trial">Тест-драйв</button>'}<button class="vs-buy" data-a="buy">Купить · ${fmtMoney(s.price)}</button></div>`;
    box.querySelectorAll('[data-c]').forEach((b) => { b.onclick = () => { sfx.click(); box.querySelector('.vs-colors .on')?.classList.remove('on'); b.classList.add('on'); this.color[m] = b.dataset.c; this.stage.recolor(b.dataset.c); }; });
    box.querySelector('[data-a=buy]').onclick = () => { sfx.click(); this.buy(); }; const t = box.querySelector('[data-a=trial]'); if (t) t.onclick = () => { sfx.click(); this.close(); trial(m, this.color[m]); };
  }
  async buy() {
    const m = this.model, s = CAR_MODELS[m], p = G.profile, c = this.color[m], max = G.don?.slots || 10;
    if (!p.licenses.car && s.type !== 'bmx' && !craft(s)) { notify('Для покупки нужны водительские права (автошкола)', 'err'); return; }
    if (p.cars.length >= max) { notify(`Гараж заполнен: ${p.cars.length} из ${max}. Продайте машину (телефон → Транспорт) или расширьте гараж в донате`, 'err', 5000); return; }
    if (!this.can(s)) { notify(`Недостаточно денег. Нужно ${fmtMoney(s.price)}`, 'err'); return; }
    if (!(await confirmBox('Покупка', `Купить ${s.name} за ${fmtMoney(s.price)}?`, 'Купить', 'Отмена'))) return; this.close();
    if (G.net?.offline()) return;
    if (G.don?.has) { G.don.buyCar(m, c); return; }
    const cash = Math.min(p.cash, s.price); moneyWhy('автосалон'); p.cash -= cash; p.bank -= s.price - cash; p.cars.push({ model: m, color: c, fuel: s.tank, pl: randomPlate() });
    sfx.levelup(); chat.sys(`Поздравляем с покупкой ${s.name}! Вызвать транспорт: телефон → Транспорт или /car`); G.gp.spawnOwnedCar(p.cars.length - 1);
  }
}
export const dealer = new Dealer();

// ---------- тест-драйв ----------
const TRIAL = 90; let run = null;
export function trial(model, color) {
  const gp = G.gp, P = G.player, s = CAR_MODELS[model]; if (run || gp.dead || gp.arrested || G.duel?.active || P.vehicle || P.vehicleAction) { notify('Сейчас нельзя', 'err'); return; }
  if (!G.profile.licenses.car && s.type !== 'bmx' && s.kind !== 'bike') { notify('Для тест-драйва нужны права (автошкола)', 'err'); return; }
  if (G.interior) G.interiors?.leave(true); const back = { x: P.x, z: P.z, y: P.y, ry: P.ry }, at = gp.roadSpotNear(P.x, P.z); if (!at) { notify('Рядом нет свободного места на дороге', 'err'); return; }
  const v = new Vehicle(model, color, at.x, at.z, at.ry, { kind: 'rent', owner: G.profile.name, y: at.y, fuel: s.tank }); v.trial = true;
  P.x = v.x; P.z = v.z; P._sx = null; P.hintY = at.y; P.vehicle = v; P.vehicleSeat = 0; P.anim = 'walk'; v.driver = P; v.networkDriverId = G.playerId || null; v.engine = true; P.camInit = false; P.camYaw = v.ry; P.applyCamView?.();
  const box = el('trial keep', `<b></b><span>Тест-драйв · ${esc(s.name)}</span><button>Закончить</button>`); box.querySelector('button').onclick = () => stopTrial(); document.getElementById('game').append(box); run = { v, back, left: TRIAL, box, model }; banner('ТЕСТ-ДРАЙВ', `${s.name}: ${TRIAL} секунд, потом вернётесь в салон`);
}
export function stopTrial() {
  if (!run) return; const { v, back, box, model } = run, P = G.player; run = null; box.remove(); if (P.vehicle === v) G.gp.exitVehicle(true); P.vehicleAction = null; P.anim = 'walk'; P.busy = 0; v.dispose();
  if (G.gp.dead || G.gp.arrested) return; P.x = back.x; P.z = back.z; P.y = back.y; P.hintY = back.y; P._sx = null; P.ry = back.ry; P.camInit = false; notify(`Понравилась ${CAR_MODELS[model].name}? Она ждёт в автосалоне`, 'info', 3500);
}
export function tickTrial(dt) { if (!run) return; run.left -= dt; const n = Math.max(0, Math.ceil(run.left)); if (run.n !== n) { run.n = n; run.box.firstChild.textContent = n; run.box.classList.toggle('low', n <= 10); } if (n <= 0 || G.player.vehicle !== run.v || run.v.hp <= 0 || G.gp.dead) stopTrial(); }

// ---------- тюнинг ----------
const T = { paint: ['Цвет', 'M4 14l8-9 7 7-8 8H5zM3 21h18M17 5l3 3'], e: ['Двигатель', 'M4 10h3l2-3h6l2 3h3v7h-3l-2 2H9l-2-2H4zM10 4h4M12 4v3'], b: ['Тормоза', 'M12 4a8 8 0 1 0 .01 0M12 9a3 3 0 1 0 .01 0M18 6l3-2v6'], g: ['Шины', 'M12 3a9 9 0 1 0 .01 0M12 8a4 4 0 1 0 .01 0M5 6l3 3M19 6l-3 3M5 18l3-3M19 18l-3-3'], h: ['Посадка', 'M4 5h16M12 8v9M8.5 13.5 12 17l3.5-3.5M4 20h16'], t: ['Стёкла', 'M4 16 8 7h8l4 9zM12 7v9'], n: ['Неон', 'M3 15h18M6 19h12M8 11h8M12 4v3'], w: ['Диски', 'M12 3a9 9 0 1 0 .01 0M12 3v18M3 12h18M6 6l12 12M18 6 6 18'], pl: ['Номер', 'M2.5 7h19v10h-19zM6 12h5M14 10v4M17.5 10v4'] };
const KINDS = { '': 'Глянец', m: 'Матовый', p: 'Перламутр' };
class Tuning extends Podium {
  // машина стоит в мастерской: своя, вызванная из гаража
  open() {
    const gp = G.gp, v = gp.ownedVeh, P = G.player; if (!v || Math.hypot(v.x - P.x, v.z - P.z) > 22) { notify(gp.p.cars.length ? 'Приезжайте на своей машине: телефон → Транспорт' : 'Сначала купите машину в автосалоне', 'err', 4000); return; }
    if (v.rec?.fam) { notify('Общую машину семьи не переделать: сначала заберите её себе', 'err', 4000); return; } if (P.vehicle && P.vehicle !== v) { notify('Мы переделываем только личный транспорт', 'err'); return; } if (craft(v.spec) || v.spec.kind === 'bike') { notify('Мастерская работает только с машинами', 'err'); return; }
    if (Math.abs(v.speed) > 1) { notify('Остановитесь', 'err'); return; } this.v = v; this.rec = v.rec; this.spec = v.spec; this.was = { tn: cleanTune(this.rec.tn), color: this.rec.color || v.color, pl: this.rec.pl || v.pl }; this.want = { tn: { ...this.was.tn }, color: this.was.color, pl: this.was.pl }; this.fin = this.was.color?.[7] || '';
    this.price = this.rec.vc ? 0 : this.spec.price || 0; this.frame('tuning', 'ТЮНИНГ<i>LAB</i>', Object.entries(T).map(([k, [n, d]]) => [k, n, d]), cashLine()); this.go(this.tab || 'paint');
  }
  go(tab) { this.tab = tab; this.tabOn(tab); this.list(); this.show(); }
  show() { this.stage.show({ car: this.v.model, color: this.want.color, tn: this.want.tn, pl: this.want.pl === 'new' ? 'A000AA77' : this.want.pl }); this.bill(); }
  opt(name, price, on, was, go, look = '') { const c = el('vs-card opt' + (on ? ' on' : ''), `${look}<span>${esc(name)}</span><p>${was ? '<em class="ok">Стоит</em>' : price ? fmtMoney(price) : '<em class="ok">Бесплатно</em>'}</p>`, 'button'); c.onclick = () => { sfx.click(); go(); this.list(); this.show(); }; this.box.append(c); }
  list() {
    const k = this.tab, w = this.want, q = this.was, box = this.box = this.root.querySelector('aside'), top = box.dataset.k === k ? box.scrollTop : 0; box.innerHTML = ''; box.dataset.k = k; box.className = 'k-tune';
    if (PARTS[k]) PARTS[k].lv.forEach((n, i) => this.opt(n, partPrice(k, i, this.price), (w.tn[k] || 0) === i, (q.tn[k] || 0) === i, () => { w.tn[k] = i; }, `<i class="lv">${'<u></u>'.repeat(i)}${'<s></s>'.repeat(3 - i)}</i>`));
    else if (k === 'n' || k === 'w') (k === 'n' ? NEON : RIMS).forEach((c, i) => this.opt(i ? '' : k === 'n' ? 'Без неона' : 'Заводские', i ? (k === 'n' ? NEON_PRICE : RIM_PRICE) : 0, (w.tn[k] || 0) === i, (q.tn[k] || 0) === i, () => { w.tn[k] = i; }, i ? `<i class="sw" style="--c:${c}"></i>` : ''));
    else if (k === 'paint') {
      const head = el('vs-kinds'); for (const [f, n] of Object.entries(KINDS)) { const b = el(this.fin === f ? 'on' : '', `${n}<small>${fmtMoney(PAINT[f])}</small>`, 'button'); b.onclick = () => { sfx.click(); this.fin = f; w.color = hexOf(w.color) + f; this.list(); this.show(); }; head.append(b); } box.append(head);
      const g = el('vs-colors big'); for (const c of new Set([hexOf(q.color), ...paints(this.spec).map(hexOf), '#e0e3e8', '#0c0d0f', '#5b2a86', '#0f7a5a', '#c2185b', '#f2c200', '#0b3d91', '#7a4a25'])) { const b = el(hexOf(w.color) === c ? 'on' : '', '', 'button'); b.style.setProperty('--c', c); b.onclick = () => { sfx.click(); w.color = c + this.fin; this.list(); this.show(); }; g.append(b); } box.append(g);
      const own = el('vs-own', '<span>Свой цвет</span><input type="color">', 'label'); own.lastChild.value = hexOf(w.color); own.lastChild.oninput = (e) => { w.color = e.target.value + this.fin; clearTimeout(this.pt); this.pt = setTimeout(() => this.show(), 150); }; box.append(own);
    } else {
      const f = el('vs-plate', `<p>Формат: буква, три цифры, две буквы, регион. Буквы: A B E K M H O P C T Y X</p><input maxlength="9" autocomplete="off" autocapitalize="characters" placeholder="A777AA77" value="${w.pl === 'new' ? '' : esc(w.pl)}"><b></b><button class="vs-buy off">Случайный · ${fmtMoney(PLATE_NEW)}</button><ul><li>777 — ${fmtMoney(90000)}</li><li>111, 222 … — ${fmtMoney(60000)}</li><li>001 … 009 — ${fmtMoney(45000)}</li><li>100, 200 … — ${fmtMoney(30000)}</li><li>обычный — ${fmtMoney(10000)}</li><li>три одинаковые буквы: +${fmtMoney(40000)}</li></ul>`), i = f.querySelector('input'), o = f.querySelector('b');
      const say = () => { o.textContent = w.pl === 'new' ? 'Выдадим случайный номер' : !w.pl || w.pl === q.pl ? 'Ваш номер сейчас: ' + (q.pl || '—') : `${w.pl}: ${fmtMoney(platePrice(w.pl))}`; }; say();
      i.oninput = () => { const t = (i.value = i.value.toUpperCase().replace(/[АВЕКМНОРСТУХ]/g, (c) => 'ABEKMHOPCTYX'['АВЕКМНОРСТУХ'.indexOf(c)]).replace(/[^A-Z0-9]/g, '')); if (PLATE_RE.test(t)) { w.pl = t; say(); this.show(); } else { w.pl = q.pl; o.textContent = t ? 'Номер введён не полностью' : 'Ваш номер сейчас: ' + (q.pl || '—'); this.bill(); } };
      f.querySelector('button').onclick = () => { sfx.click(); w.pl = 'new'; i.value = ''; say(); this.show(); }; box.append(f);
    }
    box.scrollTop = top;
  }
  bill() {
    const { rows, sum } = tuneBill(this.price, this.was, this.want), box = this.root.querySelector('.vs-info'), have = G.profile.cash + G.profile.bank;
    box.innerHTML = `<h3>${esc(this.spec.name)}</h3>${stats(this.spec, tuneK(this.want.tn))}<p>${rows.length ? rows.map((r) => esc(r[0])).join(' · ') : 'Выберите, что изменить'}</p><div class="vs-acts">${rows.length ? '<button class="vs-buy off" data-a="no">Сбросить</button>' : ''}<button class="vs-buy ok" data-a="pay" ${rows.length ? '' : 'disabled'}>${rows.length ? 'Установить' + (sum ? ' · ' + fmtMoney(sum) : '') : 'Без изменений'}</button></div>`;
    const no = box.querySelector('[data-a=no]'); if (no) no.onclick = () => { sfx.click(); this.want = { tn: { ...this.was.tn }, color: this.was.color, pl: this.was.pl }; this.fin = this.was.color?.[7] || ''; this.list(); this.show(); };
    box.querySelector('[data-a=pay]').onclick = () => { sfx.click(); if (have < sum) { notify(`Недостаточно денег. Нужно ${fmtMoney(sum)}`, 'err'); return; } this.pay(sum); };
  }
  pay(sum) {
    const w = this.want, q = this.was, p = G.profile, tn = cleanTune(w.tn);
    if (G.net?.offline()) return;
    if (G.don?.has) { G.gp.save(); G.net.send({ t: 'cars', a: 'tune', id: this.rec.id, tn, c: w.color !== q.color ? w.color : undefined, pl: w.pl !== q.pl ? w.pl : undefined }); return; }
    const cash = Math.min(p.cash, sum); moneyWhy('тюнинг'); p.cash -= cash; p.bank -= sum - cash; Object.assign(this.rec, { tn, color: w.color, pl: w.pl === 'new' ? randomPlate() : w.pl }); this.done(this.rec);
  }
  // работа принята: машина в городе меняется сразу
  done(rec) { const v = G.gp.ownedVeh; if (v?.rec) { v.rec = rec; v.setTune(rec.tn, rec.pl, rec.color); } sfx.levelup(); notify('Готово! Машина переделана', 'ok'); if (!this.root) return; this.rec = rec; this.was = { tn: cleanTune(rec.tn), color: rec.color, pl: rec.pl }; this.want = { tn: { ...this.was.tn }, color: rec.color, pl: rec.pl }; this.root.querySelectorAll('.vs-money').forEach((x) => x.remove()); this.root.querySelector('.vs-logo').insertAdjacentHTML('afterend', cashLine()); this.list(); this.show(); G.gp.save(); }
}
export const tuning = new Tuning();
