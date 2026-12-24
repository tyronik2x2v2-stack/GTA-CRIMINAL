// Донат: окно магазина и то, что приходит с сервера (server/donate.js). Монеты, VIP, покупки и машины считает только сервер,
// здесь — показ, примерка и выдача уже подтверждённого.
import { G, fmtMoney } from './state.js';
import { $, notify, dialog, confirmBox } from './ui.js';
import { chat } from './chat.js';
import { sfx } from './audio.js';
import { input } from './input.js';
import { moneyWhy } from './hud.js';
import { CAR_MODELS } from './models.js';
import { Stage, picture, picturesLive } from './showroom.js';
import { SLOT } from './accessories.js';

const COIN = '<svg class="vc" viewBox="0 0 24 24"><path d="M12 1.5 21 6.7v10.6l-9 5.2-9-5.2V6.7z" fill="#ffc42e"/><path d="M12 3.9 18.9 7.9v8.2L12 20.1l-6.9-4V7.9z" fill="#ff9d12"/><path d="m7.4 8.2 3.3 8h2.6l3.3-8h-2.5L12 13.6 9.9 8.2z" fill="#fff6d8"/></svg>';
const I = { car: 'M3 16v-3.5l2-1 2-4.5h9l3 4.5 2 1V16zM7 16a1.7 1.7 0 1 0 .01 0M17 16a1.7 1.7 0 1 0 .01 0', skin: 'M8 3 3 6l2 5 2-1v11h10V10l2 1 2-5-5-3c-1 2-7 2-8 0z', acc: 'M4 17 3 8l5 4 4-7 4 7 5-4-1 9zM4 20h16', vip: 'M12 2.5l2.9 6 6.6.8-4.9 4.5 1.3 6.5L12 17.1l-5.9 3.2 1.3-6.5-4.9-4.5 6.6-.8z', pass: 'M3 7h18v3a2 2 0 0 0 0 4v3H3v-3a2 2 0 0 0 0-4zM14 7v10', srv: 'M14.5 6.5a4 4 0 0 0-5 5L4 17l3 3 5.5-5.5a4 4 0 0 0 5-5L15 12l-3-3z', pay: 'M3 6h18v12H3zM3 10h18M7 14.5h4' };
const TABS = [['car', 'Машины'], ['skin', 'Одежда'], ['acc', 'Вещи'], ['vip', 'VIP'], ['pass', 'VX PASS'], ['srv', 'Услуги'], ['pay', 'Монеты']];
const PAGE = { vip: 'vipPage', pass: 'passPage', srv: 'srvPage', pay: 'payPage' };
const ITEM = { burger: ['Бургер', 'M4 11c0-4 3.5-6 8-6s8 2 8 6zM3 14h18M5 17h14v1a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z', '#ffb35c'], water: ['Вода', 'M10 2h4v4l2 3v11a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2V9l2-3zM8 13h8', '#6cc4ff'], medkit: ['Аптечка', 'M3 8h18v12H3zM8 8V5h8v3M12 11v6M9 14h6', '#ff7d85'], repair: ['Ремкомплект', 'M14.5 6.5a4 4 0 0 0-5 5L4 17l3 3 5.5-5.5a4 4 0 0 0 5-5L15 12l-3-3z', '#c6cbd8'], canister: ['Канистра', 'M6 8h12v13H6zM9 8V4h6M9 12l6 6M15 12l-6 6', '#ff8a4c'], lockpick: ['Отмычка', 'M4 20 14 10M14 10a4 4 0 1 0 2-5M7 17l2 2', '#d7c08a'] };
const VIP_CLS = ['', 'silver', 'gold', 'plat'], num = (n) => Number(n || 0).toLocaleString('ru-RU'), date = (t) => new Date(t).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
const el = (cls, html = '', tag = 'div') => { const e = document.createElement(tag); e.className = cls; e.innerHTML = html; return e; }, esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const svg = (d) => `<svg viewBox="0 0 24 24"><path d="${d}"/></svg>`;

class Donate {
  constructor() { this.s = null; this.shop = null; this.tab = 'car'; this.root = null; this.sel = {}; }
  get has() { return !!this.s && !!G.net?.connected; }
  get vip() { return this.s && (!this.s.until || this.s.until > Date.now()) ? this.s.vip || 0 : 0; }
  get pay() { return this.vip ? this.s.pay : 1; }
  get slots() { return this.s?.slots || 10; }
  off(price) { return this.vip ? Math.max(1, Math.round(price * (1 - this.s.off))) : price; }
  send(m) { if (!this.has) { notify('Нет связи с сервером', 'err'); return; } G.net.send({ t: 'don', ...m }); }
  task() { if (this.has) this.send({ a: 'task' }); }
  set(s) { this.s = s || null; G.player?.setThings(s?.on || []); }

  // ---------- ответы сервера ----------
  onNet(m) {
    if (m.a === 'shop') { this.shop = m; this.draw(); return; }
    if (m.err) { sfx.deny?.(); notify(m.err, 'err', 4200); if (m.poor && this.root) this.go('pay'); return; }
    if (m.s) this.set(m.s); const g = m.give, p = G.profile;
    if (g) {
      if (g.money) G.gp.addMoney(g.money, 'донат'); if (g.lic) for (const k of g.lic) p.licenses[k] = true; if (g.inv) for (const [k, n] of Object.entries(g.inv)) p.inv[k] = (p.inv[k] || 0) + n;
      if (g.cars) { this.cars(g.cars); chat.sys('Машина в гараже. Вызвать: телефон → Транспорт или /car'); } G.gp.save();
    }
    if (m.nick) { p.name = m.nick; chat.sys(`Ваш новый ник: ${m.nick}`); G.onNick?.(m.nick); }
    if (m.ok) { sfx.levelup(); notify(m.ok, 'ok', 4200); if (m.id) this.fresh = m.id; }
    this.draw();
  }
  cars(list) { const p = G.profile, v = G.gp?.ownedVeh; p.cars = list; if (v) { const r = list.find((c) => c.id === v.rec?.id); if (r) v.rec = r; else { if (G.player.vehicle === v) G.gp.exitVehicle(true); v.dispose(); G.gp.ownedVeh = null; } } }
  onCars(m) {
    if (m.err) { notify(m.err, 'err', 4500); return; } const p = G.profile; if (m.sold) moneyWhy('продажа машины'); else moneyWhy('автосалон'); p.cash += m.cash || 0; p.bank += m.bank || 0; this.cars(m.list); sfx.money();
    if (m.sold) notify(`${CAR_MODELS[m.sold]?.name || 'Машина'} продана: +${fmtMoney(m.cash)}`, 'ok');
    if (m.add) { const i = m.list.findIndex((c) => c.id === m.add); sfx.levelup(); chat.sys(`Поздравляем с покупкой ${CAR_MODELS[m.list[i]?.model]?.name}! Вызвать транспорт: телефон → Транспорт или /car`); G.gp.spawnOwnedCar(i); }
    G.gp.save();
  }
  buyCar(model, color) { G.gp.save(); G.net.send({ t: 'cars', a: 'buy', m: model, c: color }); }
  sellCar(id) { G.gp.save(); G.net.send({ t: 'cars', a: 'sell', id }); }

  // ---------- окно ----------
  open(tab) {
    if (this.root) { if (tab) this.go(tab); return; } const gp = G.gp; if (!gp || gp.dead || G.duel?.active) return; if (tab) this.tab = tab;
    const r = this.root = el('vs'); r.id = 'shop'; r.innerHTML = `<div class="vs-stage" data-stage></div><header><b class="vs-logo">VX<i>ДОНАТ</i></b><span class="vs-vip"></span><button class="vs-bal" title="Пополнить">${COIN}<b></b><i>+</i></button><button class="vs-x" aria-label="Закрыть">${svg("M6 6l12 12M18 6 6 18")}</button></header><nav></nav><div class="vs-info"></div><aside></aside><section class="hidden"></section>`;
    const nav = r.querySelector('nav'); for (const [k, name] of TABS) { const b = el('', `${svg(I[k])}<span>${name}</span>`, 'button'); b.dataset.k = k; b.onclick = () => { sfx.click(); this.go(k); }; nav.append(b); }
    r.querySelector('.vs-x').onclick = () => { sfx.click(); this.close(); }; r.querySelector('.vs-bal').onclick = () => { sfx.click(); this.go('pay'); };
    this.was = input.enabled; input.enabled = false; input.keys.clear(); input.release?.(); $('game').append(r); $('game').classList.add('staged'); this.stage = new Stage(r); this.stage.setArea(r.querySelector('.vs-stage')); picturesLive(true); sfx.open();
    this.esc = (e) => { if (e.code === 'Escape' && $('dialog-layer').classList.contains('hidden')) { e.stopImmediatePropagation(); this.close(); } }; addEventListener('keydown', this.esc, true); if (this.has) this.send({ a: 'shop' }); this.go(this.tab);
  }
  close() { if (!this.root) return; picturesLive(false); this.stage.dispose(); this.stage = null; this.root.remove(); this.root = null; $('game').classList.remove('staged'); input.enabled = true; input.keys.clear(); removeEventListener('keydown', this.esc, true); }
  go(tab) { this.tab = tab; this.drawn = null; this.draw(); }
  draw() {
    const r = this.root; if (!r) return; const q = (s) => r.querySelector(s), s = this.s, wide = !['car', 'skin', 'acc'].includes(this.tab);
    r.querySelectorAll('nav button').forEach((b) => b.classList.toggle('on', b.dataset.k === this.tab)); q('nav [data-k=pass]').classList.toggle('dot', this.claimable().length > 0);
    q('.vs-bal b').textContent = num(s?.vc); q('.vs-vip').className = 'vs-vip ' + VIP_CLS[this.vip]; q('.vs-vip').textContent = this.vip ? `VIP ${this.shop?.vips[this.vip - 1].name || ''} до ${date(s.until)}` : '';
    q('aside').classList.toggle('hidden', wide || !this.shop); q('.vs-info').classList.toggle('hidden', wide || !this.shop); q('section').classList.toggle('hidden', !wide && !!this.shop); r.classList.toggle('wide', wide || !this.shop);
    const sec = q('section'); if (!this.shop) { sec.innerHTML = `<div class="vs-none">${svg(I.pay)}<b>${this.has ? 'Загружаем магазин…' : 'Донат работает на сервере'}</b><span>${this.has ? '' : G.net?.connected ? 'Этот сервер ещё не обновлён до новой версии игры. Магазин откроется, как только администратор его обновит.' : 'Войдите на онлайн-сервер: монеты, VIP и покупки хранятся в аккаунте на сервере.'}</span></div>`; this.stage?.show(null); return; }
    if (wide) { this.stage?.show(null); const top = sec.scrollTop, left = sec.querySelector('.vp-track')?.scrollLeft; sec.className = 'vs-' + this.tab; sec.innerHTML = ''; this[PAGE[this.tab]](sec); if (this.drawn === this.tab) { sec.scrollTop = top; const t = sec.querySelector('.vp-track'); if (t && left != null) t.scrollLeft = left; } this.drawn = this.tab; return; }
    this.list(q('aside')); this.info(q('.vs-info'));
  }

  // ---------- машины, одежда, вещи ----------
  owned(g) { const s = this.s; return g.k === 'car' ? G.profile.cars.some((c) => c.model === g.m) : g.k === 'skin' ? s.skins.includes(g.s) : g.k === 'acc' ? s.acc.includes(g.id) : false; }
  worn(g) { return g.k === 'skin' ? G.profile.skin === g.s : g.k === 'acc' && this.s.on.includes(g.id); }
  pic(g) { return picture(g.k === 'car' ? { car: g.m } : g.k === 'skin' ? { skin: g.s } : { acc: g.id }); }
  price(g) { return g.vc ? `${g.was ? `<s>${num(g.was)}</s>` : ''}${COIN}<b>${num(g.vc)}</b>` : '<em>VX PASS</em>'; }
  list(box) {
    const goods = this.shop.goods.filter((g) => g.k === this.tab), cur = goods.find((g) => g.id === this.sel[this.tab]) || goods[0]; this.sel[this.tab] = cur.id; const keep = this.drawn === this.tab ? box.scrollTop : 0; box.className = 'k-' + this.tab; box.innerHTML = '';
    for (const g of goods) {
      const b = el('vs-card' + (g === cur ? ' on' : ''), `<i class="im"></i><span>${esc(g.name)}</span><p>${this.owned(g) ? `<em class="ok">${this.worn(g) ? 'Надето' : 'Куплено'}</em>` : this.price(g)}</p>${g.was && !this.owned(g) ? '<u>−30%</u>' : ''}`, 'button'); b.onclick = () => { sfx.click(); this.sel[this.tab] = g.id; box.querySelectorAll('.on').forEach((x) => x.classList.remove('on')); b.classList.add('on'); this.info(this.root.querySelector('.vs-info')); }; box.append(b);
      this.pic(g).then((u) => { if (u) b.querySelector('.im').style.backgroundImage = `url(${u})`; });
    }
    if (this.drawn === this.tab) box.scrollTop = keep; else { const c = box.querySelector('.on'); if (c.offsetTop + c.offsetHeight > box.clientHeight) box.scrollTop = c.offsetTop - 60; } this.drawn = this.tab;
  }
  info(box) {
    const g = this.shop.goods.find((x) => x.id === this.sel[this.tab]), own = this.owned(g), p = G.profile; let sub = g.d || '', stats = '', act = '';
    if (g.k === 'car') { const c = CAR_MODELS[g.m], bar = (n, v, t) => `<div><small>${n}</small><i><u style="width:${Math.round(Math.min(1, v) * 100)}%"></u></i><b>${t}</b></div>`; stats = c ? `<div class="vs-stats">${bar('Скорость', c.maxSpeed / 90, Math.round(c.maxSpeed * 3.6) + ' км/ч')}${bar('Разгон', c.accel / 17, c.accel.toFixed(1))}${bar('Мест', (c.seats || 2) / 6, c.seats || 2)}</div>` : ''; this.stage.show({ car: g.m }).catch(() => notify('Модель не загрузилась', 'err')); }
    else if (g.k === 'skin') { sub ||= 'Эксклюзивный облик. Виден всем игрокам'; this.stage.show({ skin: g.s, things: this.s.on, turn: this.last !== g.id }); }
    else { sub ||= { head: 'На голову', face: 'На лицо', back: 'На спину' }[g.slot] + ' · виден всем игрокам'; const things = [...this.s.on.filter((x) => SLOT[x] !== g.slot), g.id]; this.stage.show({ skin: p.skin, things, focus: g.slot, turn: this.last !== g.id }); }
    this.last = g.id; const full = g.k === 'car' && p.cars.length >= this.slots;
    if (own && g.k === 'car') act = '<button class="vs-buy ok" data-a="call">Вызвать</button>'; else if (own) act = `<button class="vs-buy ${this.worn(g) ? 'off' : 'ok'}" data-a="wear">${this.worn(g) ? 'Снять' : 'Надеть'}</button>`;
    else if (!g.vc) act = '<button class="vs-buy" data-a="pass">Открыть VX PASS</button>'; else act = `<button class="vs-buy" data-a="buy">Купить · ${COIN}${num(g.vc)}</button>`;
    box.innerHTML = `<h3>${esc(g.name)}</h3><p>${esc(sub)}${full && !own ? ' · <em>гараж заполнен</em>' : ''}</p>${stats}${act}`;
    box.querySelector('[data-a]').onclick = (e) => { sfx.click(); this.act(e.currentTarget.dataset.a, g); };
  }
  async act(a, g) {
    const p = G.profile;
    if (a === 'pass') this.go('pass'); else if (a === 'buy') this.buy(g);
    else if (a === 'call') { this.close(); G.gp.spawnOwnedCar(p.cars.findIndex((c) => c.model === g.m)); }
    else if (g.k === 'acc') this.send({ a: 'wear', on: this.worn(g) ? this.s.on.filter((x) => x !== g.id) : [...this.s.on.filter((x) => SLOT[x] !== g.slot), g.id] });
    else { const to = this.worn(g) ? (p.oldSkin ?? 1) : g.s; if (p.faction && p.duty) { p.civSkin = to; notify('Снимите форму, чтобы переодеться', 'info'); return; } if (!this.worn(g)) p.oldSkin = this.shop.goods.some((x) => x.s === p.skin) ? p.oldSkin ?? 1 : p.skin; p.skin = p.civSkin = to; G.player.setSkin(to); G.net?.sendNow?.(); G.gp.save(); this.draw(); }
  }
  async buy(g, name = g.name) {
    if (this.s.vc < g.vc) { notify(`Не хватает монет: нужно ${num(g.vc)} VC`, 'err'); this.go('pay'); return; }
    if (g.id === 'nick') { this.nick(g); return; }
    if (await confirmBox('Покупка', `${name}\nЦена: ${num(g.vc)} VC. На счёте: ${num(this.s.vc)} VC`, 'Купить', 'Отмена')) { G.gp.save(); this.send({ a: 'buy', id: g.id }); }
    input.enabled = false;
  }
  async nick(g) {
    const r = await dialog({ title: 'Смена ника', text: `Новый ник в формате Имя_Фамилия латиницей. Цена: ${num(g.vc)} VC.\nДом, машины и покупки останутся. Прежний ник никто не займёт.`, input: { placeholder: 'Ivan_Petrov' }, ok: 'Сменить', cancel: 'Отмена' }); input.enabled = !this.root;
    if (!r.ok) return; if (!/^[A-Z][a-z]{1,15}_[A-Z][a-z]{1,15}$/.test(r.value)) { notify('Неверный формат (пример: Ivan_Petrov)', 'err'); return; } this.send({ a: 'nick', name: r.value });
  }

  // ---------- VIP ----------
  vipPage(box) {
    this.shop.vips.forEach((v, i) => {
      const l = i + 1, on = this.vip === l, less = this.vip > l, c = el(`vv ${VIP_CLS[l]}${on ? ' on' : ''}`, `<h3>${v.name}<small>VIP</small></h3><ul><li><b>×${v.pay}</b> выплаты PayDay</li><li><b>${v.hour} VC</b> за час в игре <small>(без VIP — ${this.shop.hour})</small></li><li><b>−${Math.round(v.off * 100)}%</b> в магазинах, на заправке и в больнице</li><li><b>+${v.slots}</b> места в гараже</li><li><b>+${Math.round((v.xp - 1) * 100)}%</b> опыта VX PASS</li><li>Значок у ника и чат <b>/vip</b></li></ul><p class="vv-till">${on ? 'Активен до ' + date(this.s.until) : ''}</p>`);
      const b = el('vs-buy' + (on ? ' ok' : ''), less ? 'Ниже вашего' : `${on ? 'Продлить' : 'Купить'} · ${COIN}${num(v.vc)}`, 'button'); b.disabled = less; b.onclick = () => { sfx.click(); this.buy({ id: 'vip' + l, vc: v.vc }, `VIP ${v.name} на ${this.shop.days} дней`); }; c.append(b); box.append(c);
    });
  }

  // ---------- пропуск ----------
  claimable() { const b = this.s?.bp, out = []; if (!b || !this.shop) return out; for (let i = 1; i <= b.lvl; i++) { if (!b.got.includes(i)) out.push([i, 0]); if (b.prem && !b.gotp.includes(i)) out.push([i, 1]); } return out; }
  reward(r) {
    if (r.money) return [`<i class="tx">$</i>`, fmtMoney(r.money)]; if (r.vc) return [COIN, r.vc + ' VC']; if (r.inv) { const [k, n] = Object.entries(r.inv)[0]; const t = ITEM[k] || [k, 'M4 7h16v13H4z', '#fff']; return [`<svg class="it" style="color:${t[2]}" viewBox="0 0 24 24"><path d="${t[1]}"/></svg>`, `${t[0]} ×${n}`]; }
    const g = this.shop.goods.find((x) => r.acc ? x.id === r.acc : r.skin ? x.s === r.skin : x.m === r.car); return ['<i class="im"></i>', g?.name || '', g];
  }
  passPage(box) {
    const P = this.shop.pass, b = this.s.bp, days = Math.max(0, Math.ceil((b.end - Date.now()) / 864e5)), max = P.rewards.length, into = b.lvl >= max ? P.need : b.xp - b.lvl * P.need, can = this.claimable();
    const h = el('vp-head', `<div><h3>${P.name} сезон</h3><p>Осталось ${days} дн. · ${P.min} опыта за минуту игры, ${P.task} за задание дня</p></div><div class="vp-lvl"><b>${b.lvl}</b><span><small>уровень</small><i><u style="width:${(into / P.need) * 100}%"></u></i><small>${b.lvl >= max ? 'всё открыто' : `${num(into)} / ${num(P.need)}`}</small></span></div>`);
    if (can.length) { const c = el('vs-buy ok', `Забрать всё · ${can.length}`, 'button'); c.onclick = () => { sfx.click(); can.forEach(([n, p], i) => setTimeout(() => this.send({ a: 'claim', n, p }), i * 120)); }; h.append(c); }
    if (!b.prem) { const c = el('vs-buy', `Premium · ${COIN}${num(P.vc)}`, 'button'); c.onclick = () => { sfx.click(); this.buy({ id: 'pass', vc: P.vc }, 'VX PASS Premium до конца сезона: все награды верхнего ряда, в том числе за уже открытые уровни'); }; h.append(c); }
    const t = el('vp-track'); P.rewards.forEach((r, i) => {
      const n = i + 1, open = n <= b.lvl, col = el('vp-col' + (open ? ' open' : '') + (n === b.lvl + 1 ? ' next' : '')); const cell = (k) => { const [ic, name, g] = this.reward(r[k]), got = (k ? b.gotp : b.got).includes(n), can1 = open && !got && (!k || b.prem), c = el(`vp-cell ${k ? 'prem' : 'free'}${got ? ' got' : ''}${can1 ? ' can' : ''}${k && !b.prem ? ' lock' : ''}`, `${ic}<span>${esc(name)}</span>`, 'button'); if (g) this.pic(g).then((u) => { if (u) c.querySelector('.im').style.backgroundImage = `url(${u})`; }); c.onclick = () => { sfx.click(); if (can1) this.send({ a: 'claim', n, p: k }); else if (g && !got) { this.sel[g.k] = g.id; this.go(g.k); } else notify(got ? 'Награда уже получена' : k && !b.prem && open ? 'Нужен VX PASS Premium' : `Откроется на ${n} уровне`, 'info'); }; return c; };
      col.append(cell(1), el('vp-n', String(n)), cell(0)); t.append(col);
    });
    const w = el('vp-wrap', '<div class="vp-side"><span class="p">Premium</span><span>Всем</span></div>'); w.append(t); box.append(h, w); if (this.drawn !== 'pass') setTimeout(() => { t.scrollLeft = Math.max(0, (b.lvl - 1) * (t.firstChild?.offsetWidth || 90) - 40); }, 0);
  }

  // ---------- услуги, монеты ----------
  srvPage(box) {
    for (const g of this.shop.goods.filter((x) => x.k === 'srv')) { const done = g.once && this.s.once.includes(g.id) || g.id === 'lic' && G.profile.licenses.car && G.profile.licenses.gun, c = el('vx-srv', `<h4>${esc(g.name)}</h4><p>${esc(g.d)}</p>`), b = el('vs-buy', done ? 'Получено' : `${COIN}${num(g.vc)}`, 'button'); b.disabled = done; b.onclick = () => { sfx.click(); this.buy(g); }; c.append(b); box.append(c); }
  }
  payPage(box) {
    const s = this.shop, a = el('vy', `<h3>Промокод</h3><form><input maxlength="24" placeholder="Введите промокод" autocomplete="off" autocapitalize="characters"><button class="vs-buy">Активировать</button></form><h3>Как получить монеты</h3><ul><li><b>${s.hour} VC</b> за каждый час в игре, с VIP — до ${s.vips[2].hour}</li><li>Награды <b>VX PASS</b>: бесплатный ряд тоже даёт монеты</li><li>Промокоды от администрации</li><li>${s.url ? 'Покупка на сайте — кнопка ниже' : 'Покупка: напишите администрации через <b>/report</b>'}</li></ul>`);
    a.querySelector('form').onsubmit = (e) => { e.preventDefault(); const i = a.querySelector('input'); if (i.value.trim()) this.send({ a: 'promo', code: i.value }); i.value = ''; i.blur(); };
    if (s.url) { const l = el('vs-buy ok', 'Пополнить счёт', 'a'); l.href = s.url; l.target = '_blank'; l.rel = 'noopener'; a.append(l); }
    const h = el('vy', `<h3>История</h3>${this.s.log.length ? this.s.log.map((x) => `<div class="vy-row"><span>${esc(x.what)}<small>${new Date(x.at).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</small></span><b class="${x.vc < 0 ? 'm' : 'p'}">${x.vc ? (x.vc > 0 ? '+' : '−') + num(Math.abs(x.vc)) : ''}</b></div>`).join('') : '<p class="vy-no">Пока пусто</p>'}`); box.append(a, h);
  }
}
export const donate = (G.don = new Donate());
