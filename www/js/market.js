// Рынок игроков: купить и продать машину или вещи. Объявления, деньги и передачу ведёт сервер (server/market.js), здесь — окно.
import { G, fmtMoney } from './state.js';
import { el, esc } from './podium.js';
import { Wide, tile, btn, ic, sumField } from './store.js';
import { itemInfo } from './items.js';
import { CAR_MODELS } from './models.js';
import { PARTS } from './tunes.js';
import { picture } from './showroom.js';
import { notify, confirmBox } from './ui.js';
import { chat } from './chat.js';
import { sfx } from './audio.js';
import { moneyWhy } from './hud.js';

const CAR = 'M3 16v-3.5l2-1 2-4.5h9l3 4.5 2 1V16zM7 16a1.7 1.7 0 1 0 .01 0M17 16a1.7 1.7 0 1 0 .01 0', BOX = 'M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8', TAG = 'M4 4h8l8 8-8 8-8-8zM8 8h.01', UP = 'M12 16V5M7 10l5-5 5 5M5 19h14';
const TABS = [['car', 'Машины', CAR], ['item', 'Вещи', BOX], ['my', 'Мои лоты', TAG], ['sell', 'Продать', UP]];
// цена вещи в магазине: втрое дороже выставить нельзя (server/market.js)
const SHOP = { burger: 40, water: 15, medkit: 250, repair: 400, canister: 120, lockpick: 150, bottle: 3, mandarin: 20, sparkler: 60, salut: 500 };
export const TRADE = Object.keys(SHOP), carName = (c) => CAR_MODELS[c.model]?.name || c.model, owned = (n) => `У вас: ${n}`;
export const carNote = (c) => { const t = c.tn || {}, up = Object.keys(PARTS).filter((k) => t[k] > 0).length + (t.n ? 1 : 0) + (t.w ? 1 : 0); return `<span class="vm-pl">${esc(c.pl || 'без номера')}</span>${up ? ` Тюнинг: ${up}` : ' Без тюнинга'}`; };
export const carPic = (c) => () => picture({ car: c.model, color: c.color }), left = (till) => { const h = Math.max(0, (till - Date.now()) / 36e5); return h > 24 ? `ещё ${Math.round(h / 24)} дн.` : `ещё ${Math.ceil(h)} ч`; };

class Market extends Wide {
  on = false; lots = null; tab = 'car'; max = 6; fee = 0.05;
  get has() { return this.on && !!G.net?.connected; }
  send(m) { if (!this.has) { notify('Рынок работает только на сервере', 'err'); return; } G.gp.save(); G.net.send({ t: 'market', ...m }); }
  // welcome: news — что купили, пока игрока не было
  set(news) { this.on = Array.isArray(news); this.lots = null; for (const t of news || []) chat.sys(`[Рынок] ${t}`); if (news?.length) { sfx.money(); notify(news.length > 1 ? `Пока вас не было, купили ваших лотов: ${news.length}` : news[0], 'ok', 5000); } }
  onNet(m) {
    const p = G.profile; if (m.cash || m.bank) { moneyWhy('рынок'); p.cash += m.cash || 0; p.bank += m.bank || 0; sfx.money(); } if (m.inv) for (const [k, n] of Object.entries(m.inv)) p.inv[k] = Math.max(0, (p.inv[k] || 0) + n); if (m.cars) G.don.cars(m.cars);
    if (m.lots) { this.lots = m.lots; this.max = m.max; this.fee = m.fee; } if (m.err) { sfx.deny?.(); notify(m.err, 'err', 4200); }
    if (m.ok) { this.form = null; notify(m.ok, 'ok', 4200); if (m.sold) { chat.sys(`[Рынок] ${m.ok}`); this.lots = null; if (this.root) this.send({ a: 'list' }); } else sfx.levelup(); if (m.bought) chat.sys('Машина в гараже. Вызвать: телефон → Транспорт или /car'); }
    if (m.cash || m.bank || m.inv || m.cars) G.gp.save(); this.draw();
  }
  open(tab) { const gp = G.gp; if (!gp || gp.dead || G.duel?.active) return; if (this.root) { this.go(tab || this.tab); return; } this.form = null; this.begin('market', 'VX<i>РЫНОК</i>', TABS, tab || this.tab); if (this.has) this.send({ a: 'list' }); }
  go(tab) { this.form = null; super.go(tab); if (this.root && this.has && this.lots) this.send({ a: 'list' }); }
  draw(top) {
    if (!this.root) return; const s = this.sec('goods vm', top), p = G.profile, note = (t) => s.append(el('bz-note', t, 'p')); if (!this.has) { note(G.net?.connected ? 'Этот сервер ещё не обновлён: рынка на нём пока нет.' : 'Рынок работает только на сервере: здесь торгуют живые игроки.'); return; } if (!this.lots) { note('Загружаем…'); return; }
    if (this.form) { this.sellForm(s); return; }
    if (this.tab === 'sell') this.sellList(s, p, note);
    else {
      const my = this.tab === 'my', l = this.lots.filter((x) => (my ? x.mine : x.k === this.tab)); note(my ? (l.length ? `Лотов: ${l.length} из ${this.max}. Лот стоит неделю. Когда его купят, деньги придут на счёт, даже если вас нет в игре.` : 'Вы ничего не продаёте. Выставить машину или вещи можно в разделе «Продать».') : l.length ? 'Деньги спишутся с наличных, если не хватит — со счёта.' : this.tab === 'car' ? 'Сейчас машин на рынке нет. Свою можно выставить в разделе «Продать».' : 'Сейчас вещей на рынке нет.');
      for (const x of l) {
        const c = x.car, t = c ? null : itemInfo(x.it), over = Date.now() > x.till, name = c ? carName(c) : `${t.name} ×${x.n}`, poor = p.cash + p.bank < x.price, who = x.mine ? (over ? 'Срок вышел: заберите' : left(x.till)) : `Продаёт ${esc(x.seller)}`;
        const b = tile(c ? '<i class="im"></i>' : ic(t.d, t.c), name, `${c ? carNote(c) : `${fmtMoney(Math.round(x.price / x.n))} за штуку`}<br>${who}`, x.mine ? btn('Снять с продажи', () => this.send({ a: 'back', id: x.id }), 'off') : btn(`Купить · ${fmtMoney(x.price)}`, () => this.buy(x, name), poor ? 'off' : ''), x.mine ? fmtMoney(x.price) : !c && p.inv[x.it] > 0 ? owned(p.inv[x.it]) : ''); s.append(b); if (c) this.lazy(b, carPic(c));
      }
    }
    s.scrollTop = this.keep;
  }
  async buy(x, name) { if (G.profile.cash + G.profile.bank < x.price) { notify(`Недостаточно денег. Нужно ${fmtMoney(x.price)}`, 'err'); return; } if (await confirmBox('Покупка', `${name}\nПродавец: ${x.seller}\nЦена: ${fmtMoney(x.price)}`, 'Купить', 'Отмена')) this.send({ a: 'buy', id: x.id, price: x.price }); }
  sellList(s, p, note) {
    const cars = p.cars.filter((c) => c.id && !c.vc), its = TRADE.filter((k) => p.inv[k] > 0); note(cars.length || its.length ? `Рынок берёт ${this.fee * 100} % с продажи. Выставленное сразу уходит из гаража и инвентаря, вернуть его можно в разделе «Мои лоты».` : 'Продавать пока нечего. Эксклюзивные машины из доната на рынок не выставить.');
    for (const c of cars) { const b = tile('<i class="im"></i>', carName(c), carNote(c), btn('Выставить', () => { this.form = { car: c, price: Math.round((CAR_MODELS[c.model]?.price || 0) * 0.7) }; this.draw(true); })); s.append(b); this.lazy(b, carPic(c)); }
    for (const k of its) { const t = itemInfo(k); s.append(tile(ic(t.d, t.c), t.name, `В магазине ${fmtMoney(SHOP[k])}`, btn('Выставить', () => { this.form = { it: k, n: 1, price: SHOP[k] }; this.draw(true); }), owned(p.inv[k]))); }
  }
  sellForm(s) {
    const f = this.form, c = f.car, t = c ? null : itemInfo(f.it), have = c ? 1 : Math.min(50, G.profile.inv[f.it] || 0), box = el('vk vm-form'), sum = el('vm-sum'), show = () => { const lim = c ? 5e7 : SHOP[f.it] * 3 * f.n; sum.innerHTML = f.price > lim ? `<em>Не больше ${fmtMoney(lim)}</em>` : `Вы получите <b>${fmtMoney(Math.max(0, f.price - Math.ceil(f.price * this.fee)))}</b>`; };
    const b = tile(c ? '<i class="im"></i>' : ic(t.d, t.c), c ? carName(c) : t.name, c ? carNote(c) : `В магазине ${fmtMoney(SHOP[f.it])}`, btn('Назад', () => { this.form = null; this.draw(true); }, 'off')); s.append(b); if (c) this.lazy(b, carPic(c));
    if (!c && have > 1) { const q = sumField('Сколько штук', f.n, (n) => { f.n = Math.max(1, Math.min(have, n)); show(); }), ch = el('vk-chips'); for (const n of [1, 5, 10, have].filter((n, i, a) => n <= have && a.indexOf(n) === i)) { const e = el('', n === have ? `Все (${n})` : String(n), 'button'); e.onclick = () => { sfx.click(); q.set(n); }; ch.append(e); } box.append(el('vm-l', 'Количество'), q, ch); }
    const pr = sumField('Цена, $', f.price, (n) => { f.price = n; show(); }); box.append(el('vm-l', c ? `Цена${CAR_MODELS[c.model]?.price ? ` · в автосалоне ${fmtMoney(CAR_MODELS[c.model].price)}` : ''}` : 'Цена за всё'), pr, sum); const a = el('vs-acts'); a.append(btn('Выставить на рынок', () => { if (!(f.price > 0)) { notify('Введите цену', 'err'); return; } this.send(c ? { a: 'sell', k: 'car', id: c.id, price: f.price } : { a: 'sell', k: 'item', it: f.it, n: f.n, price: f.price }); })); box.append(a); s.append(box); show();
  }
}
export const market = (G.market = new Market());
