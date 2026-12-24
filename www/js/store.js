// Инвентарь, магазин 24/7, оружейный, склад организации и банк: одни и те же окна с картинками вместо списков
import { G, fmtMoney } from './state.js';
import { Podium, el, esc, svg, cashLine } from './podium.js';
import { ITEMS, EXTRA_ITEMS, itemInfo } from './items.js';
import { isNewYear } from './winter.js';
import { SKINS } from './models.js';
import { SLOT } from './accessories.js';
import { picture } from './showroom.js';
import { gunPic } from './gunpics.js';
import { notify, confirmBox } from './ui.js';
import { chat } from './chat.js';
import { sfx } from './audio.js';

const I = { bag: 'M5 8h14l1 12H4zM8.5 8a3.5 3.5 0 0 1 7 0', gun: 'M3 8h17v4h-7l-1 3H9l-1 5H4l1.5-8H3zM13 12v2', wear: 'M8 3 3 6l2 5 2-1v11h10V10l2 1 2-5-5-3c-1 2-7 2-8 0z', food: ITEMS.burger.d, tool: ITEMS.repair.d, more: 'M4.5 12h1.5M11.3 12h1.5M18 12h1.5', shot: 'M2 9h20v3H12l-1 2H8l-3 5H2l2-7H2z', auto: 'M2 9h15l1-2h2v2h2v2h-9l-1 6h-3l1-6H8l-4 5H2z', knife: 'M20 4 9 15M20 4c1 6-4 11-9 12M9 15l-2-2M7 15l3 3M8 16l-4 4', acc: 'M3 10h18M5 10v9h14v-9M4 10l8-6 8 6M9 13v3M15 13v3', pay: 'M4 12h14M13 6l6 6-6 6' };
const card = (cls, im, name, price) => el('vs-card ' + cls, `${im}<span>${esc(name)}</span><p>${price}</p>`, 'button');
export const ic = (d, c) => `<i class="im it" style="color:${c}">${svg(d)}</i>`;
const gunIm = (k) => { const u = gunPic(k); return u ? `<i class="im" style="background-image:url(${u})"></i>` : ic(I.gun, '#c9ccd6'); };
const refresh = (w) => { const m = w.root?.querySelectorAll('.vs-money'); if (m?.length === 2) { m[0].firstChild.data = fmtMoney(G.profile.cash); m[1].firstChild.data = fmtMoney(G.profile.bank); } };
export const btn = (text, fn, cls = '', off = false) => { const b = el('vs-buy ' + cls, text, 'button'); b.disabled = off; b.onclick = () => { sfx.click(); fn(); }; return b; };
// карточка на широкой странице: картинка, пояснение, кнопка
export const tile = (im, name, sub, button, tag = '') => { const t = el('vg', `${im}<h3>${esc(name)}</h3><div class="vg-p">${sub}</div>${tag ? `<u>${tag}</u>` : ''}`); t.append(button); return t; };
// поле для числа: пробелы между тысячами ставятся сами
export function sumField(ph, v, on) { const e = el('', '', 'input'); e.inputMode = 'numeric'; e.placeholder = ph; e.maxLength = 13; const show = (n) => { e.value = n ? n.toLocaleString('ru-RU') : ''; }; e.oninput = () => { const n = Math.floor(Number(e.value.replace(/\D/g, '')) || 0); show(n); on(n); }; e.set = (n) => { show(n); on(n); }; show(v); return e; }
export class Wide extends Podium {
  begin(id, logo, tabs, tab) { const q = (s) => this.root.querySelector(s); this.frame(id, logo, tabs, cashLine()).classList.add('wide'); this.stage.show(null); q('aside').classList.add('hidden'); q('.vs-info').classList.add('hidden'); q('section').classList.remove('hidden'); this.go(tabs.some((t) => t[0] === tab) ? tab : tabs[0][0]); }
  go(tab) { this.tab = tab; this.tabOn(tab); this.draw(true); }
  lazy(t, make) { this.seen ||= new IntersectionObserver((l) => { for (const e of l) if (e.isIntersecting) { this.seen?.unobserve(e.target); e.target._pic?.(); } }, { root: this.root.querySelector('section'), rootMargin: '120px' }); t._pic = () => make().then((u) => { if (u && t.isConnected) t.querySelector('.im').style.backgroundImage = `url(${u})`; }); this.seen.observe(t); }
  sec(cls, top) { const s = this.root.querySelector('section'); this.seen?.disconnect(); this.seen = null; this.keep = top ? 0 : s.scrollTop; s.className = 'vs-' + cls; s.innerHTML = ''; refresh(this); return s; }
}

// ---------- инвентарь: персонаж посередине, вещи справа ----------
class Bag extends Podium {
  sel = {}; tab = 'bag';
  open(tab) { const gp = G.gp; if (!gp || gp.dead || G.duel?.active) return; if (this.root) { this.close(); return; } this.last = ''; this.frame('bag', 'ИНВЕНТАРЬ<i></i>', [['bag', 'Предметы', I.bag], ['gun', 'Оружие', I.gun], ['wear', 'Одежда', I.wear], ['acc', 'Вещи', 'M4 17 3 8l5 4 4-7 4 7 5-4-1 9zM4 20h16']], cashLine()); this.go(tab || this.tab); }
  go(tab) { this.tab = tab; this.tabOn(tab); this.draw(true); }
  // что лежит в разделе: [ключ, картинка, название, подпись, подробности, кнопка, действие]
  rows() {
    const p = G.profile, W = G.weapons;
    if (this.tab === 'bag') return Object.keys({ ...ITEMS, ...EXTRA_ITEMS }).filter((k) => p.inv[k] > 0).map((k) => { const t = itemInfo(k); return { k, im: ic(t.d, t.c), name: t.name, right: `×${p.inv[k]}`, d: t.desc, act: t.use, go: () => this.use(k) }; });
    if (this.tab === 'gun') return W.order().filter((k) => W.owns(k)).map((k) => { const t = W.spec(k), on = p.wsel === k; return { k, im: gunIm(k), name: t.name, right: t.type === 'gun' ? `${p.weapons[k]} патр.` : 'холодное', d: `${W.legal(k) ? '' : 'Без лицензии — полиция изымет при обыске. '}${t.type === 'gun' ? `Урон ${t.dmg[0]}–${t.dmg[1]}, дальность ${t.range} м, магазин ${t.mag}` : `Урон ${t.dmg[0]}–${t.dmg[1]}`}`, on, act: on ? 'Убрать' : 'Взять в руки', go: () => { W.equip(on ? null : k); this.draw(); } }; });
    if (this.tab === 'wear') return SKINS.filter((s) => s.id === p.skin || (p.wardrobe || []).includes(s.id) || G.don?.s?.skins.includes(s.id)).map((s) => ({ k: 's' + s.id, pic: { skin: s.id }, name: s.name, right: s.id === p.skin ? '<em class="ok">Надето</em>' : 'В гардеробе', d: 'Одежда видна всем игрокам', on: s.id === p.skin, show: { skin: s.id }, act: s.id === p.skin ? '' : 'Надеть', go: () => { G.gp.wear(s.id); this.draw(); } }));
    const d = G.don?.s; return (d?.acc || []).map((id) => { const g = G.don.shop?.goods?.find((x) => x.id === id), on = d.on.includes(id), slot = SLOT[id]; return { k: 'a' + id, pic: { acc: id }, name: g?.name || NAMES[id] || id, right: on ? '<em class="ok">Надето</em>' : 'В сумке', d: ({ head: 'На голову', face: 'На лицо', back: 'На спину' }[slot] || '') + ' · виден всем игрокам', on, show: { skin: p.skin, things: [...d.on.filter((x) => SLOT[x] !== slot), id], focus: slot }, act: on ? 'Снять' : 'Надеть', go: () => G.don.send({ a: 'wear', on: on ? d.on.filter((x) => x !== id) : [...d.on.filter((x) => SLOT[x] !== slot), id] }) }; });
  }
  draw(fresh) {
    if (!this.root) return; const box = this.root.querySelector('aside'), info = this.root.querySelector('.vs-info'), l = this.rows(), top = fresh ? 0 : box.scrollTop, cur = l.find((r) => r.k === this.sel[this.tab]) || l[0]; box.innerHTML = ''; box.className = 'k-bag' + (this.tab === 'acc' ? ' k-acc' : this.tab === 'wear' ? ' k-skin' : ''); refresh(this);
    for (const r of l) { const c = card(r === cur ? 'on' : '', r.im || '<i class="im"></i>', r.name, r.right); if (r.on) c.classList.add('worn'); c.onclick = () => { sfx.click(); this.sel[this.tab] = r.k; this.draw(); }; box.append(c); if (r.pic) this.lazy(c, () => picture(r.pic)); } box.scrollTop = top;
    const p = G.profile, s = cur?.show || { skin: p.skin, things: G.don?.s?.on || [] }, key = JSON.stringify(s); if (key !== this.last) { this.last = key; this.stage.show({ things: G.don?.s?.on || [], ...s, turn: !!s.focus }); }
    if (!l.length) box.append(el('bz-note', { bag: 'Пусто. Еду, аптечки и инструменты продают в магазине 24/7.', gun: 'Оружия нет. Его продают в Ammu-Nation, лицензию выдают в полиции или мэрии.', wear: 'Другой одежды нет. Она есть в магазине 24/7.', acc: 'Крылья, короны и очки есть в донат-магазине и VX PASS.' }[this.tab], 'p'));
    info.innerHTML = cur ? `<h3>${esc(cur.name)}</h3><p>${esc(cur.d)}</p>` : `<h3>${esc(p.name)}</h3><p>${p.level} уровень</p>`; if (cur?.act) { const a = el('vs-acts'); a.append(btn(cur.act, cur.go, cur.on ? 'off' : '')); info.append(a); }
  }
  use(k) { if (['lockpick', 'salut', 'sparkler'].includes(k)) this.close(); G.gp.useItem(k); this.draw(); }
}
const NAMES = { crown: 'Корона', halo: 'Нимб', horns: 'Рога', tophat: 'Цилиндр', santa: 'Шапка Деда Мороза', phones: 'Наушники', cap: 'Кепка', shades: 'Очки', pixel: 'Пиксельные очки', wings: 'Крылья', dwings: 'Тёмные крылья', pack: 'Рюкзак', deer: 'Оленьи рога', sack: 'Мешок с подарками' };

// ---------- магазин 24/7 ----------
class Shop extends Wide {
  open(tab = this.tab) { if (this.root) return; this.begin('store', '24<i>/7</i>', [['food', 'Еда', I.food], ['tool', 'Инструменты', I.tool], ...(isNewYear() ? [['fun', 'Праздник', ITEMS.salut.d]] : []), ['wear', 'Одежда', I.wear], ['more', 'Другое', I.more]], tab); }
  draw(top) {
    if (!this.root) return; const p = G.profile, gp = G.gp, s = this.sec('goods' + (this.tab === 'wear' ? ' wear' : ''), top);
    if (['food', 'tool', 'fun'].includes(this.tab)) for (const [k, t] of Object.entries(ITEMS).filter(([, x]) => x.kind === this.tab)) { const cost = gp.off(t.price); s.append(tile(ic(t.d, t.c), t.name, esc(t.desc), btn(`Купить · ${fmtMoney(cost)}`, () => { if (gp.buyItem(k)) this.draw(); }), p.inv[k] > 0 ? `У вас: ${p.inv[k]}` : '')); }
    else if (this.tab === 'wear') { for (const x of SKINS.filter((q) => !q.hidden && !q.start)) { const own = (p.wardrobe || []).includes(x.id), on = x.id === p.skin, t = tile('<i class="im"></i>', x.name, x.gender === 'f' ? 'Женская' : 'Мужская', btn(on ? 'Надето' : own ? 'Надеть' : `Купить · ${fmtMoney(gp.off(x.price ?? 500))}`, () => { gp.wear(x.id); this.draw(); }, own ? 'ok' : '', on)); s.append(t); this.lazy(t, () => picture({ skin: x.id })); } }
    else { const n = p.inv.bottle || 0; s.append(tile(ic(EXTRA_ITEMS.bottle.d, EXTRA_ITEMS.bottle.c), 'Сдать бутылки', 'Магазин платит $3 за каждую', btn(n ? `Сдать · ${fmtMoney(n * 3)}` : 'Бутылок нет', () => { G.street.sellBottles(); this.draw(); }, '', !n), n ? `У вас: ${n}` : ''), tile(ic(I.gun, '#ff6b6b'), 'Ограбить кассу', 'Приедет полиция, дадут звёзды розыска', btn('Ограбить', () => { this.close(); G.crime.rob(); }, 'off'))); }
    s.scrollTop = this.keep;
  }
}

// ---------- оружие: магазин и склад организации ----------
const GUN_TABS = [['hand', 'Пистолеты', I.gun, ['pistol', 'silenced', 'deagle', 'taser']], ['shot', 'Дробовики', I.shot, ['shotgun', 'sawnoff', 'spas']], ['auto', 'Автоматы', I.auto, ['smg', 'uzi', 'tec9', 'rifle', 'm4', 'sniper']], ['melee', 'Холодное', I.knife, ['bat', 'knife', 'katana', 'baton']], ['boom', 'Взрывчатка', 'M12 8a6 6 0 1 0 .01 0M12 8V5h3l2-2', ['rpg', 'grenade', 'molotov']]];
const barOf = (n, v, t) => `<div><small>${n}</small><i><b style="width:${Math.round(Math.max(0.04, Math.min(1, v)) * 100)}%"></b></i><em>${t}</em></div>`;
class Guns extends Wide {
  // list: [{ k, price, lock, buy, pack }], act(row) возвращает true, если что-то поменялось
  open(o) { if (this.root) this.close(); this.o = o; const l = o.list(); this.begin('guns', o.logo, GUN_TABS.filter((t) => l.some((r) => t[3].includes(r.k))).map((t) => t.slice(0, 3)), this.tab); }
  draw(top) {
    if (!this.root) return; const W = G.weapons, s = this.sec('goods guns', top), keys = GUN_TABS.find((t) => t[0] === this.tab)[3]; if (this.o.note) s.append(el('bz-note', this.o.note(), 'p'));
    for (const r of this.o.list().filter((x) => keys.includes(x.k)).sort((a, b) => keys.indexOf(a.k) - keys.indexOf(b.k))) { const t = W.spec(r.k), avg = (t.dmg[0] + t.dmg[1]) / 2; s.append(tile(gunIm(r.k), t.name, `<span class="vg-st">${barOf('Урон', avg / 90, Math.round(avg))}${t.type === 'gun' ? barOf('Дальность', t.range / 130, t.range + ' м') + barOf('Скорость', 0.09 / t.cd, Math.round(60 / t.cd) + '/мин') : ''}</span>`, btn(r.label, () => { if (this.o.act(r)) this.draw(); }, r.have ? 'ok' : '', r.lock), r.have ? (t.type === 'gun' ? `У вас: ${G.profile.weapons[r.k]} патр.` : 'У вас есть') : '')); }
    if (this.o.end) s.append(this.o.end(() => this.draw())); s.scrollTop = this.keep;
  }
}

// ---------- банк ----------
class Bank extends Wide {
  open(atm, tab) { if (this.root) return; this.sum = ''; this.to = null; this.begin('bank', atm ? 'БАНКО<i>МАТ</i>' : 'VX<i>БАНК</i>', [['acc', 'Счёт', I.acc], ...(atm ? [] : [['pay', 'Перевод', I.pay]])], tab || 'acc'); }
  draw(top) {
    if (!this.root) return; const p = G.profile, s = this.sec('bank', top), v = () => Math.floor(Number(this.sum.replace(/\D/g, '')) || 0), box = el('vk'), inp = el('', '', 'input'); inp.inputMode = 'numeric'; inp.placeholder = 'Сумма, $'; inp.maxLength = 13; inp.value = this.sum; const show = () => { const n = v(); inp.value = this.sum = n ? n.toLocaleString('ru-RU') : ''; }; inp.oninput = () => { this.sum = inp.value; show(); };
    const chips = el('vk-chips'), max = this.tab === 'acc' ? Math.max(p.cash, p.bank) : Math.min(100000, p.bank); for (const n of [1000, 10000, 50000, 100000]) { const b = el('', fmtMoney(n), 'button'); b.onclick = () => { sfx.click(); this.sum = String(v() + n); show(); }; chips.append(b); } const all = el('', 'Всё', 'button'); all.onclick = () => { sfx.click(); this.sum = String(max); show(); }; chips.append(all);
    if (this.tab === 'acc') {
      s.append(el('vk-card', `<small>На счёте</small><b>${fmtMoney(p.bank)}</b><p>За каждый PayDay: +${fmtMoney(Math.min(500, Math.floor(p.bank * 0.005)))} по вкладу</p>`), el('vk-card cash', `<small>Наличные</small><b>${fmtMoney(p.cash)}</b><p>За лечение в больнице спишут до $100</p>`)); const move = (from, to, no) => { const n = Math.min(v(), Number.MAX_SAFE_INTEGER); if (!(n > 0)) { notify('Введите сумму', 'err'); return; } if (p[from] < n) { notify(no, 'err'); return; } p[from] -= n; p[to] += n; this.sum = ''; sfx.money(); G.gp.save(); this.draw(); notify(`Готово. На счёте: ${fmtMoney(p.bank)}`, 'ok'); };
      const a = el('vs-acts'); a.append(btn('Снять', () => move('bank', 'cash', 'На счёте столько нет')), btn('Положить на счёт', () => move('cash', 'bank', 'Недостаточно наличных'), 'ok')); box.append(inp, chips, a);
    } else {
      const l = el('vk-who'), q = [...G.remotes.values()]; for (const r of q) { const b = el(this.to === r.id ? 'on' : '', `<b>${esc(r.name)}</b><small>ID ${r.id}</small>`, 'button'); b.onclick = () => { sfx.click(); this.to = r.id; l.querySelectorAll('.on').forEach((x) => x.classList.remove('on')); b.classList.add('on'); }; l.append(b); } if (!q.length) l.append(el('bz-note', 'Сейчас в городе нет других игроков.', 'p'));
      const a = el('vs-acts'); a.append(btn('Перевести', () => { const r = G.remotes.get(this.to), n = v(); if (!r) { notify('Выберите игрока', 'err'); return; } if (!(n > 0)) { notify('Введите сумму', 'err'); return; } if (n > 100000) { notify('За один раз можно перевести до $100.000', 'err'); return; } confirmBox('Перевод', `${r.name} [${r.id}]\nСумма: ${fmtMoney(n)}`, 'Перевести', 'Отмена').then((ok) => { if (!ok) return; G.gp.pay(r.id, n, true); this.sum = ''; this.draw(); }); }, '', !q.length)); box.append(el('bz-note', `На счёте ${fmtMoney(p.bank)}. За один раз можно перевести до $100.000.`, 'p'), inp, chips, a); s.append(l);
    }
    s.append(box);
  }
}
export const bag = new Bag(), shop = new Shop(), guns = new Guns(), bank = new Bank();
G.bag = bag;
