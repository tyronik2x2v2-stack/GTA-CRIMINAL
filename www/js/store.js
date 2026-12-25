// Инвентарь, магазин 24/7, оружейный, склад организации и банк: одни и те же окна с картинками вместо списков
import { G, fmtMoney } from './state.js';
import { Podium, el, esc, svg, cashLine } from './podium.js';
import { ITEMS, EXTRA_ITEMS, itemInfo } from './items.js';
import { isNewYear } from './winter.js';
import { SKINS } from './models.js';
import { SLOT } from './accessories.js';
import { picture } from './showroom.js';
import { gunPicSoon, gunPicReady, gunPic } from './gunpics.js';
import { notify, confirmBox, dialogOpen } from './ui.js';
import { input } from './input.js';
import { addFine, fineSum, fineCount, payFines, markAtm } from './fines.js';
import { chat } from './chat.js';
import { sfx } from './audio.js';

export const I = { bag: 'M5 8h14l1 12H4zM8.5 8a3.5 3.5 0 0 1 7 0', gun: 'M3 8h17v4h-7l-1 3H9l-1 5H4l1.5-8H3zM13 12v2', wear: 'M8 3 3 6l2 5 2-1v11h10V10l2 1 2-5-5-3c-1 2-7 2-8 0z', food: ITEMS.burger.d, tool: ITEMS.repair.d, more: 'M4.5 12h1.5M11.3 12h1.5M18 12h1.5', shot: 'M2 9h20v3H12l-1 2H8l-3 5H2l2-7H2z', auto: 'M2 9h15l1-2h2v2h2v2h-9l-1 6h-3l1-6H8l-4 5H2z', knife: 'M20 4 9 15M20 4c1 6-4 11-9 12M9 15l-2-2M7 15l3 3M8 16l-4 4', acc: 'M3 10h18M5 10v9h14v-9M4 10l8-6 8 6M9 13v3M15 13v3', pay: 'M4 12h14M13 6l6 6-6 6' };
export const card = (cls, im, name, price) => el('vs-card ' + cls, `${im}<span>${esc(name)}</span><p>${price}</p>`, 'button');
export const ic = (d, c) => `<i class="im it" style="color:${c}">${svg(d)}</i>`;
// пока картинка оружия снимается, на её месте значок; готовая встаёт сама везде, где это оружие показано
export function gunIm(k) {
  const none = ic(I.gun, '#c9ccd6'), im = (u) => `<i class="im" style="background-image:url(${u})"></i>`; if (gunPicReady(k)) return gunPic(k) ? im(gunPic(k)) : none;
  gunPicSoon(k).then((u) => { for (const q of document.querySelectorAll(`[data-gun="${k}"]`)) if (u) q.outerHTML = im(u); else q.removeAttribute('data-gun'); }); return none.replace('<i ', `<i data-gun="${k}" `);
}
export const refresh = (w) => { const m = w.root?.querySelectorAll('.vs-money'); if (m?.length === 2) { m[0].firstChild.data = fmtMoney(G.profile.cash); m[1].firstChild.data = fmtMoney(G.profile.bank); } };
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

export const ACC_NAMES = { crown: 'Корона', halo: 'Нимб', horns: 'Рога', tophat: 'Цилиндр', santa: 'Шапка Деда Мороза', phones: 'Наушники', cap: 'Кепка', shades: 'Очки', pixel: 'Пиксельные очки', wings: 'Крылья', dwings: 'Тёмные крылья', pack: 'Рюкзак', deer: 'Оленьи рога', sack: 'Мешок с подарками' };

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
// ---------- банк и банкомат ----------
// Одно окно, два вида: в банке (atm = false) — разделы «Счёт», «Перевод», «Штрафы» в обычном оформлении магазина;
// у банкомата (atm = true) — своё окно «аппарата»: экран, боковые кнопки, цифровая панель и бумажный чек.
// Всё, что происходит с деньгами, сразу сохраняется (G.gp.save) и пишется в чат.
const I2 = { fine: 'M6 3h9l3 3v15H6zM9 9h6M9 13h6M9 17h3', out: 'M12 4v11M7 10l5 5 5-5M5 20h14', in: 'M12 20V9M7 14l5-5 5 5M5 4h14', hist: 'M12 7v5l3 2M4 12a8 8 0 1 0 3-6.2M4 4v4h4', chk: 'M5 12l5 5 9-10' };
const OWNBANK = 5000, ATM_MIN = 10, ATM_MAX = 100000;
const dateOf = (t) => new Date(t || Date.now()).toLocaleDateString('ru-RU') + ' ' + new Date(t || Date.now()).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
const termNo = () => { let h = 7; const n = G.player?.x || 0, z = G.player?.z || 0; for (const c of `${Math.round(n)},${Math.round(z)}`) h = (h * 31 + c.charCodeAt(0)) % 9973; return 'VX-' + String(h).padStart(4, '0'); };

class Bank extends Wide {
  open(atm, tab) {
    if (this.root) return;
    Object.assign(this, { atm: !!atm, sum: '', to: null, toId: '', check: null, fd: false, slip: null, failed: '' });
    this.log = (G.profile.bankLog || []).slice(-6).reverse();
    const owed = fineSum();
    if (this.atm) { this.term(); return; }
    const tabs = [['acc', 'Счёт', I.acc], ['pay', 'Перевод', I.pay], ['fine', 'Штрафы' + (owed ? ' · ' + fineCount() : ''), I2.fine]];
    if (!this.atm) tabs.push(['dep', 'Депозит', I2.hist]); // депозит и кредит — только в банке, не в банкомате
    this.begin('bank', 'VX<i>БАНК</i>', tabs, tab || 'acc');
  }

  // ---------- общее ----------
  // записать операцию: в историю, в чат, сохранить; → запись для чека
  note(text, sum, dir, extra = '') {
    const p = G.profile, e = { at: Date.now(), text, sum, dir, extra };
    p.bankLog ||= []; p.bankLog.push(e); if (p.bankLog.length > 30) p.bankLog.shift();
    this.log = p.bankLog.slice(-6).reverse();
    chat.money(`[Банк] ${text} ${dir === 'in' ? '+' : '−'}${fmtMoney(sum)}${extra ? ' · ' + extra : ''}. На счёте ${fmtMoney(p.bank)}, наличные ${fmtMoney(p.cash)}`);
    G.gp.save();
    return e;
  }

  reason() { return this.atm ? 'в банкомате' : 'в банке'; }

  // с наличных на счёт (dir 'in') и со счёта в наличные (dir 'out'); → ok | текст ошибки
  move(n, dir) {
    const p = G.profile, cash = dir === 'in';
    if (!(n > 0)) return 'Введите сумму';
    if (this.atm && n < ATM_MIN) return 'Минимальная сумма в банкомате — ' + fmtMoney(ATM_MIN);
    if (this.atm && n > ATM_MAX) return 'Банкомат выдаёт до ' + fmtMoney(ATM_MAX) + ' за раз. Больше — в банке';
    if (cash ? p.cash < n : p.bank < n) return cash ? 'Недостаточно наличных' : 'На счёте столько нет';
    if (cash) { p.cash -= n; p.bank += n; } else { p.bank -= n; p.cash += n; }
    sfx.money();
    return this.note(cash ? 'Внесено на счёт ' + this.reason() : 'Снято ' + this.reason(), n, cash ? 'in' : 'out');
  }

  // перевод со счёта на счёт игрока по его ID; сначала проверка (check), потом подтверждение
  transfer(r, n, ask) {
    const p = G.profile;
    if (!r) return 'Игрок с таким ID не найден в городе';
    if (this.atm && n > ATM_MAX) return 'Банкомат переводит до ' + fmtMoney(ATM_MAX) + ' за раз. Больше — в банке';
    if (!(n > 0)) return 'Введите сумму';
    if (p.bank < n) return 'На счёте столько нет';
    if (!ask) return null;
    G.gp.pay(r.id, n, true); // со счёта снимает сам pay
    sfx.money();
    return this.note('Перевод игроку ' + r.name + ' [' + r.id + ']', n, 'out', r.name);
  }

  // оплата штрафов: list — какие, from — 'bank' | 'cash'
  pay(list, from) {
    const r = payFines(list, from), p = G.profile;
    if (!r.ok) return r.err;
    const one = r.paid.length === 1 ? r.paid[0] : null, what = one ? one.reason : `Штрафы (${r.paid.length})`;
    return this.note((one ? 'Штраф оплачен ' : 'Штрафы оплачены ') + this.reason(), r.sum, 'out', what);
  }

  // ---------- окно банка (Wide) ----------
  draw(top) {
    if (!this.root) return; const p = G.profile, s = this.sec('bank', top), n = this.n();
    if (this.tab === 'acc') {
      s.append(this.cardBox(p), this.histBox(), this.sumBox(n, Math.max(p.cash, p.bank), [
        btn('Снять со счёта', () => this.done(this.move(n, 'out')), '', !n || p.bank < n),
        btn('Положить на счёт', () => this.done(this.move(n, 'in')), 'ok', !n || p.cash < n),
      ]));
    } else if (this.tab === 'pay') {
      s.append(this.whoBox(), this.sumBox(n, Math.min(100000, p.bank), [
        btn('Проверить получателя', () => this.verify(), 'off', !(this.to || Number(this.toId) > 0)),
        btn('Перевести', () => this.send(n), 'ok', !n || !(this.to || Number(this.toId) > 0)),
      ], this.check ? `<p class="bz-note vk-ok">${this.check}</p>` : '')); // check уже экранирован
    } else if (this.tab === 'dep') this.depPage(s, n);
    else this.finePage(s);
    s.scrollTop = this.keep;
  }

  n() { return Math.floor(Number(this.sum.replace(/\D/g, '')) || 0); }

  cardBox(p) {
    return el('vk-card', `<small>На счёте</small><b>${fmtMoney(p.bank)}</b><p>Вклад: за каждый PayDay +${fmtMoney(Math.min(500 + p.level * 150, Math.floor(p.bank * 0.005)))}. Деньги на счёте не пропадают, даже если вас ограбили</p>`)
      .concat(el('vk-card cash', `<small>Наличные</small><b>${fmtMoney(p.cash)}</b><p>На руках носят не больше, чем готовы потерять. Оформление карты — ${fmtMoney(OWNBANK)}</p>`));
  }

  histBox() {
    const b = el('vk-hist', '<h4>Последние операции</h4>');
    if (!this.log.length) b.append(el('', 'Пока пусто', 'p'));
    for (const e of this.log) b.append(el(e.dir, `<span>${esc(e.text)}${e.extra ? ` <i>${esc(e.extra)}</i>` : ''}<small>${dateOf(e.at)}</small></span><b>${e.dir === 'in' ? '+' : '−'}${fmtMoney(e.sum)}</b>`));
    return b;
  }

  // поле суммы с готовыми суммами; buttons — кнопки под ним; extra — что показать между ними
  sumBox(n, max, buttons, extra = '') {
    const p = G.profile, box = el('vk'), inp = el('', '', 'input');
    inp.inputMode = 'numeric'; inp.placeholder = 'Сумма, $'; inp.maxLength = 13; inp.value = this.sum;
    const show = () => { const v = Math.floor(Number(inp.value.replace(/\D/g, '')) || 0); this.sum = v ? String(v) : ''; const at = inp.selectionStart, tail = inp.value.length - at; inp.value = v ? v.toLocaleString('ru-RU') : ''; inp.setSelectionRange(Math.max(0, inp.value.length - Math.min(tail, inp.value.length)), Math.max(0, inp.value.length - Math.min(tail, inp.value.length))); this.repaint(); };
    inp.oninput = show;
    const chips = el('vk-chips');
    for (const v of [100, 1000, 10000, 50000]) { const c = el('', fmtMoney(v), 'button'); c.onclick = () => { sfx.click(); this.sum = String(this.n() + v); inp.value = this.sum; show(); }; chips.append(c); }
    const all = el('', 'Всё', 'button'); all.onclick = () => { sfx.click(); this.sum = String(Math.max(0, Math.floor(max))); inp.value = this.sum; show(); }; chips.append(all);
    const clr = el('', 'Сброс', 'button'); clr.onclick = () => { sfx.click(); this.sum = ''; show(); }; chips.append(clr);
    const a = el('vs-acts'); a.append(...buttons);
    box.append(inp, chips); if (extra) box.append(el('', extra)); box.append(a); // extra — готовая строка
    return box;
  }

  // перерисовать окно, сохранив курсор в поле суммы
  repaint() { const f = document.activeElement?.tagName === 'INPUT'; this.draw(); if (f) { const i = this.root.querySelector('.vk input'); i?.focus(); i?.setSelectionRange(i.value.length, i.value.length); } }

  whoBox() {
    const box = el('vk-who'), q = [...G.remotes.values()], id = el('vk-id', '<span>Номер счёта игрока (ID)</span>'), inp = el('', '', 'input');
    inp.inputMode = 'numeric'; inp.placeholder = 'Например, 12'; inp.maxLength = 6; inp.value = this.toId;
    inp.oninput = () => { this.toId = inp.value.replace(/\D/g, ''); this.to = null; this.check = null; box.querySelectorAll('.on').forEach((x) => x.classList.remove('on')); this.root.querySelector('.vk .vs-acts button:last-child')?.toggleAttribute('disabled', !(this.n() && Number(this.toId) > 0)); };
    id.append(inp); box.append(id);
    for (const r of q) { const b = el(this.to === r.id ? 'on' : '', `<b>${esc(r.name)}</b><small>ID ${r.id}</small>`, 'button'); b.onclick = () => { sfx.click(); this.to = r.id; this.toId = String(r.id); this.check = null; this.draw(); }; box.append(b); }
    if (!q.length) box.append(el('bz-note', 'Сейчас в городе нет других игроков. Ввести номер счёта можно и так.', 'p'));
    return box;
  }

  recipient() { const id = this.to || Number(this.toId); return id > 0 ? G.remotes.get(id) || G.ai?.bots?.find((b) => b.id === id) || null : null; }

  verify() {
    const r = this.recipient();
    this.check = r ? `Получатель: ${esc(r.name)} [${r.id}] — найден в городе` : `Игрок с номером ${esc(this.toId)} сейчас не в городе`;
    sfx.click(); this.draw();
  }

  async send(n) {
    const r = this.recipient();
    if (!r) { notify('Игрок с таким ID не найден в городе', 'err'); return; }
    if (!(n > 0)) { notify('Введите сумму', 'err'); return; }
    if (n > 100000) { notify('За один раз можно перевести до $100.000', 'err'); return; }
    if (G.profile.bank < n) { notify('На счёте столько нет', 'err'); return; }
    if (!(await confirmBox('Перевод со счёта', `${r.name} [${r.id}]\nСумма: ${fmtMoney(n)}\n\nНа счёте после перевода: ${fmtMoney(G.profile.bank - n)}`, 'Перевести', 'Отмена'))) return;
    this.done(this.transfer(r, n, true));
  }

  // результат действия: ошибка — сообщение, удача — сброс суммы и новое окно
  done(r) {
    if (typeof r === 'string') { notify(r, 'err'); sfx.deny?.(); return; }
    this.sum = ''; this.to = null; this.toId = ''; this.check = null;
    if (this.atm) this.receipt = r;
    this.draw();
  }

  // ---------- депозит и кредит (только в здании банка, не в банкомате) ----------
  bankAct(m) {
    if (!G.online || !G.net) return notify('Депозит и кредит работают только в сетевой игре', 'err');
    G.net.send({ t: 'bank', ...m });
  }

  depPage(s, n) {
    const p = G.profile, b = G.bankSrv || {};
    const dep = el('vk-card', `<small>Депозит · 0,4% за PayDay</small><b>${b.dep ? fmtMoney(b.dep) : 'не открыт'}</b><p>${G.online ? (b.dep ? (b.left > 0 ? `Вложено ${fmtMoney(b.prin)} · осталось ${b.left} PayDay · досрочное снятие вернёт только вложенное` : 'Срок вышел: проценты ваши') : 'Деньги лежат в банке 10 или 30 PayDay (PayDay — 30 минут игры) и растут быстрее обычного вклада') : 'Депозит и кредит доступны в сетевой игре'}</p>`);
    const cred = el('vk-card cash', `<small>Кредит · 1% за PayDay</small><b>${b.debt ? 'Долг ' + fmtMoney(b.debt) : 'долга нет'}</b><p>Лимит ${fmtMoney(b.limit || 0)} растёт с уровнем · долг больше $150 000 — звезда розыска за каждый PayDay, а VIP-надбавка не работает</p>`);
    s.append(dep, cred, this.sumBox(n, Math.max(p.bank, b.limit || 0), [
      btn('Вложить на 10 PayDay', () => this.bankAct({ a: 'dep', sum: n, term: 10 }), 'ok', !!b.dep || n < 1000 || p.bank < n),
      btn('Вложить на 30 PayDay', () => this.bankAct({ a: 'dep', sum: n, term: 30 }), 'ok', !!b.dep || n < 1000 || p.bank < n),
      btn('Снять депозит', () => this.bankAct({ a: 'depOut' }), '', !b.dep),
      btn('Взять кредит', () => this.bankAct({ a: 'loan', sum: n }), '', !!b.debt || n < 1000 || n > (b.limit || 0)),
      btn('Погасить кредит', () => this.bankAct({ a: 'repay', sum: n }), 'off', !b.debt || !n || !p.bank),
    ]));
  }

  finePage(s) {
    const p = G.profile, owed = p.fines || [], sum = fineSum(), box = el('vk-fines');
    if (!owed.length) box.append(el('', `<b>${svg(I2.chk)}</b><h4>Неоплаченных штрафов нет</h4><p>Вы ничего не должны казне штата. Оплачено за всё время: ${fmtMoney(p.treasury || 0)}</p>`));
    else {
      box.append(el('', `<span>Неоплачено: <b>${fmtMoney(sum)}</b></span><small>Оплатить можно в банкомате, в кассе банка или здесь — картой. На PayDay банк спишет долг сам, если на карте хватит денег.</small>`, 'div'));
      for (const f of owed) box.append(el('vk-fine', `<div><b>${esc(f.reason)}</b><small>${esc(f.by)} · ${dateOf(f.at)}</small></div><em>${fmtMoney(f.sum)}</em>`));
      const a = el('vs-acts');
      a.append(btn(`Оплатить картой · ${fmtMoney(sum)}`, () => { const r = this.pay(owed, 'bank'); this.done(r); if (typeof r !== 'string') { notify('Штрафы оплачены: ' + fmtMoney(r.sum), 'ok'); this.tabOn('fine'); } }, 'ok', p.bank < sum));
      a.append(btn(`Оплатить наличными · ${fmtMoney(sum)}`, () => { const r = this.pay(owed, 'cash'); this.done(r); if (typeof r !== 'string') { notify('Штрафы оплачены: ' + fmtMoney(r.sum), 'ok'); this.tabOn('fine'); } }, '', p.cash < sum));
      box.append(a);
    }
    s.append(box);
    const paid = (p.paidFines || []).slice(-8).reverse();
    if (paid.length) {
      const h = el('vk-hist', '<h4>Оплаченные штрафы</h4>');
      for (const f of paid) h.append(el('out', `<span>${esc(f.reason)} <i>${esc(f.by)}</i><small>${dateOf(f.at)}</small></span><b>${fmtMoney(f.sum)}</b>`));
      s.append(h);
    }
  }

  // ---------- окно банкомата ----------
  term() {
    const r = this.root = el('atm', `<div class="atm-case">
      <div class="atm-top"><span class="atm-sign">БАНКОМАТ</span><span class="atm-term">Терминал ${termNo()} · VX-Банк</span><button class="atm-x" aria-label="Закрыть">✕</button></div>
      <div class="atm-main"><div class="atm-side l"></div><div class="atm-screen"></div><div class="atm-side r"></div></div>
      <div class="atm-foot"><i class="atm-slot"><b>Карта</b></i><div class="atm-keys"></div><i class="atm-mouth"><b>Выдача денег</b></i><div class="atm-paper"></div></div>
      <p class="atm-hint"></p></div>`);
    r.id = 'bank';
    r.querySelector('.atm-x').onclick = () => { sfx.click(); this.close(); };
    r.onclick = (e) => { if (e.target === r) this.close(); };
    r.querySelector('.atm-case').addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });
    document.getElementById('game').append(r);
    document.getElementById('game').classList.add('staged');
    input.enabled = false; input.keys.clear(); input.release?.();
    this.esc = (e) => { if (e.code === 'Escape' && !dialogOpen()) { e.stopImmediatePropagation(); this.close(); } };
    addEventListener('keydown', this.esc, true);
    this.keys = (e) => this.key(e); addEventListener('keydown', this.keys);
    this.termNo = r.querySelector('.atm-term').textContent;
    this.receipt = null;
    sfx.open();
    this.menu();
  }

  close() {
    if (!this.root) return;
    if (this.atm) {
      removeEventListener('keydown', this.keys); this.keys = null; this.root.remove(); this.root = null;
      document.getElementById('game').classList.remove('staged'); removeEventListener('keydown', this.esc, true); this.onClose?.();
    } else super.close();
    if (dialogOpen()) { const t = setInterval(() => { if (!dialogOpen()) { clearInterval(t); if (!this.root) { input.enabled = true; input.keys.clear(); } } }, 120); return; }
    input.enabled = true; input.keys.clear();
  }

  // что открыто на экране: menu | in | out | fine | fineOne | pay | hist | slip | bye
  go(view, data = null) { this.view = view; this.data = data; this.sum = ''; this.toId = ''; this.fd = false; this.failed = ''; sfx.click(); this.screen(); }

  menu() { this.go('menu'); }

  key(e) {
    if (!this.root || dialogOpen() || document.activeElement?.tagName === 'INPUT') return;
    const k = this.sumView ? e.key : '';
    if (!/^[0-9]$/.test(k) && !['Backspace', 'Enter', 'Delete'].includes(k)) return;
    e.preventDefault(); e.stopPropagation();
    if (k === 'Enter') { this.root.querySelector('.atm-side.r .atm-btn.ok:not(:disabled)')?.click(); return; }
    this.press(k === 'Backspace' ? '⌫' : k === 'Delete' ? 'C' : k);
  }

  // кнопка цифровой панели: цифра, ⌫ или C
  press(k) {
    if (k === 'C') this.sum = ''; else if (k === '⌫') this.sum = this.sum.slice(0, -1); else if (this.sum.length < 9) this.sum = String(Number((this.sum || '') + k) || '');
    sfx.click(); this.screen();
  }

  get sumView() { return this.view === 'in' || this.view === 'out' || this.view === 'pay'; }

  screen() {
    if (!this.root) return;
    const p = G.profile, scr = this.root.querySelector('.atm-screen'), L = this.root.querySelector('.atm-side.l'), R = this.root.querySelector('.atm-side.r'), hint = this.root.querySelector('.atm-hint');
    const owed = p.fines || [], sum = fineSum(), has = owed.length > 0, n = Math.floor(Number(this.sum) || 0);
    let title = '', body = '', left = [], right = [], tip = '';
    const bal = `<div class="atm-bal"><div><small>На карте</small><b>${fmtMoney(p.bank)}</b></div><div><small>Наличные</small><b>${fmtMoney(p.cash)}</b></div></div>`;
    const field = `<div class="atm-field ${this.fd ? 'bad' : ''}"><b>${n ? fmtMoney(n) : '0'}</b><small>${this.view === 'in' ? 'Внести на карту' : this.view === 'out' ? 'Снять наличными' : 'Сумма перевода'}</small></div>`;
    const fd = this.failed ? `<p class="atm-err">${esc(this.failed)}</p>` : '';
    const done = (r, ok) => { if (typeof r === 'string') { this.failed = r; this.fd = true; sfx.deny?.(); this.screen(); return; } this.receipt = r; this.showSlip(ok, r); };
    if (this.view === 'menu') {
      title = 'Здравствуйте, ' + p.name.replace('_', ' '); tip = 'Выберите операцию кнопкой слева. Штрафы можно оплатить картой или наличными.';
      body = bal + (has ? `<button class="atm-owed" data-k="fine"><span>Неоплаченные штрафы</span><b>${fmtMoney(sum)}</b><small>${fineCount()} шт. · нажмите, чтобы посмотреть и оплатить</small></button>` : `<p class="atm-calm">Неоплаченных штрафов нет.</p>`);
      left = [['Положить на карту', 'in', 'g'], ['Снять наличные', 'out', 'g'], ['Оплатить штрафы' + (has ? ' · ' + fineCount() : ''), 'fine', has ? 'r' : 'g'], ['Перевести на счёт', 'pay', 'g']];
      right = [['История операций', 'hist', 'g'], ['Мои штрафы', 'finehist', 'g'], ['Ближайший банкомат на карте', 'gps', 'g'], ['Закончить', 'bye', 'y']];
    } else if (this.view === 'in' || this.view === 'out') {
      const isIn = this.view === 'in';
      title = isIn ? 'Внести наличные на карту' : 'Снять наличные'; tip = `Введите сумму на панели или на клавиатуре. Банкомат принимает и выдаёт от ${fmtMoney(ATM_MIN)} до ${fmtMoney(ATM_MAX)} за раз.`;
      body = field + bal + fd;
      left = [[isIn ? 'Внести ' + (n ? fmtMoney(n) : '') : 'Снять ' + (n ? fmtMoney(n) : ''), 'do', 'g'], [isIn ? 'Всё, что есть' : 'Всё, что на карте', 'max', 'g']];
      const quick = isIn ? [100, 1000, 5000, 20000] : [100, 1000, 5000, 20000];
      right = [...quick.map((v) => [fmtMoney(v), 'add' + v, 'g']), ['Другая операция', 'menu', 'y']];
    } else if (this.view === 'fine' || this.view === 'finehist') {
      title = this.view === 'fine' ? 'Штрафы к оплате' : 'Оплаченные штрафы'; tip = this.view === 'fine' ? 'Выберите штраф, чтобы оплатить его один, или оплатите все сразу.' : 'Чеки хранятся здесь.';
      if (this.view === 'fine') {
        body = owed.length ? `<div class="atm-fines">${owed.map((f) => `<div class="${this.data === f.id ? 'on' : ''}" data-f="${f.id}"><span><b>${esc(f.reason)}</b><small>${esc(f.by)} · ${dateOf(f.at)}</small></span><em>${fmtMoney(f.sum)}</em></div>`).join('')}</div><p class="atm-total">Всего: <b>${fmtMoney(sum)}</b></p>` : `<p class="atm-calm">Неоплаченных штрафов нет.</p>`;
        const one = owed.find((f) => f.id === this.data), what = one ? [one] : owed;
        left = owed.length ? [['Оплатить картой', 'paybank', 'g', !what.length || p.bank < (one ? one.sum : sum)], ['Оплатить наличными', 'paycash', 'g', !what.length || p.cash < (one ? one.sum : sum)], [one ? 'Выбрать все штрафы' : 'Выбрать первый штраф', 'pick', 'g']] : [];
        right = [[`На карте ${fmtMoney(p.bank)}`, 'none', 'x'], [`Наличные ${fmtMoney(p.cash)}`, 'none', 'x'], ['Другая операция', 'menu', 'y']];
      } else {
        const paid = (p.paidFines || []).slice(-8).reverse();
        body = paid.length ? `<div class="atm-fines">${paid.map((f) => `<div><span><b>${esc(f.reason)}</b><small>${esc(f.by)} · ${dateOf(f.at)}</small></span><em>${fmtMoney(f.sum)}</em></div>`).join('')}</div><p class="atm-total">В казну штата внесено вами: <b>${fmtMoney(p.treasury || 0)}</b></p>` : `<p class="atm-calm">Оплаченных штрафов пока нет.</p>`;
        right = [['Другая операция', 'menu', 'y']];
      }
    } else if (this.view === 'pay') {
      title = 'Перевод на счёт'; tip = 'Введите номер счёта (ID игрока) и сумму. Перевод до ' + fmtMoney(ATM_MAX) + ' за раз.';
      const r = Number(this.toId) > 0 ? this.recipient() : null;
      body = `<label class="atm-id"><span>Номер счёта (ID игрока)</span><input inputmode="numeric" maxlength="6" placeholder="12"></label>` + (this.toId ? `<p class="${r ? 'atm-ok' : 'atm-err'}">${r ? 'Получатель: ' + esc(r.name) + ' [' + r.id + ']' : 'Игрок с номером ' + esc(this.toId) + ' сейчас не в городе'}</p>` : '') + field + bal + fd;
      left = [['Перевести ' + (n ? fmtMoney(n) : ''), 'do', 'g', !r || !n || p.bank < n], ['Сумма целиком с карты', 'max', 'g']];
      right = [...[100, 1000, 5000, 20000].map((v) => [fmtMoney(v), 'add' + v, 'g']), ['Другая операция', 'menu', 'y']];
    } else if (this.view === 'hist') {
      title = 'История операций'; tip = 'Последние шесть операций по карте.';
      body = this.log.length ? `<div class="atm-fines">${this.log.map((e) => `<div><span><b>${esc(e.text)}</b><small>${dateOf(e.at)}${e.extra ? ' · ' + esc(e.extra) : ''}</small></span><em class="${e.dir}">${e.dir === 'in' ? '+' : '−'}${fmtMoney(e.sum)}</em></div>`).join('')}</div>` : `<p class="atm-calm">Операций пока не было.</p>`;
      right = [['Другая операция', 'menu', 'y']];
    } else if (this.view === 'slip') {
      title = this.slip.title; tip = this.slip.tip || 'Заберите чек из прорези. Нажмите, чтобы продолжить.';
      body = `<div class="atm-okbox"><b>${svg(I2.chk)}</b><h3>${esc(this.slip.head)}</h3><p>${esc(this.slip.sub)}</p></div>` + bal;
      left = [['Другая операция', 'menu', 'g']]; right = [['Закончить', 'bye', 'y']];
    } else if (this.view === 'bye') {
      title = 'До свидания!'; tip = 'Не забудьте забрать карту.';
      body = `<div class="atm-okbox"><b>${svg(I2.chk)}</b><h3>Карта возвращена</h3><p>Спасибо, что пользуетесь VX-Банком.</p></div>`;
      left = [['Вставить карту ещё раз', 'menu', 'g']]; right = [['Закрыть', 'close', 'y']];
    }
    scr.innerHTML = `<h2>${esc(title)}</h2>${body}`;
    hint.textContent = tip;
    const paint = (box, list) => { box.innerHTML = ''; list.forEach(([text, k, col, off], i) => { const b = el('atm-btn ' + (col || 'g') + (k === 'none' ? ' tag' : ''), `<i>${i + 1}</i><span>${esc(text)}</span>`, 'button'); b.disabled = !!off || k === 'none'; b.onclick = () => { sfx.click(); this.act(k); }; box.append(b); }); };
    paint(L, left); paint(R, right);
    scr.querySelectorAll('[data-k]').forEach((b) => (b.onclick = () => { sfx.click(); this.act(b.dataset.k); }));
    scr.querySelectorAll('[data-f]').forEach((b) => (b.onclick = () => { this.data = this.data === Number(b.dataset.f) ? null : Number(b.dataset.f); sfx.click(); this.screen(); }));
    const id = scr.querySelector('.atm-id input');
    if (id) { id.value = this.toId; id.oninput = () => { this.toId = id.value.replace(/\D/g, ''); this.sum = ''; const p0 = scr.querySelector('.atm-ok,.atm-err'); const r = Number(this.toId) > 0 ? this.recipient() : null; const cls = this.toId ? (r ? 'atm-ok' : 'atm-err') : '', text = this.toId ? (r ? 'Получатель: ' + r.name + ' [' + r.id + ']' : 'Игрок с номером ' + this.toId + ' сейчас не в городе') : ''; if (p0) { p0.className = cls || 'atm-err hide'; p0.textContent = text; } else if (text) { const q = el(cls, esc(text), 'p'); scr.querySelector('.atm-id').after(q); } const go = L.querySelector('.atm-btn'); if (go) go.disabled = !(r && Math.floor(Number(this.sum) || 0) > 0 && G.profile.bank >= Math.floor(Number(this.sum) || 0)); }; }
    // цифровая панель аппарата
    const kb = this.root.querySelector('.atm-keys');
    if (!kb.childElementCount) for (const k of ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', '⌫']) { const b = el(k === 'C' ? 'red' : k === '⌫' ? 'yel' : '', k, 'button'); b.onclick = () => { if (this.sumView) this.press(k); else sfx.click(); }; kb.append(b); }
    this.root.classList.toggle('typing', this.sumView);
    this.paper();
  }

  // чек в прорези аппарата
  paper() {
    const box = this.root.querySelector('.atm-paper'), r = this.receipt;
    if (!r || this.slipAt !== r) { box.classList.remove('on'); if (!r) return; }
    if (this.slipAt === r) return;
    this.slipAt = r;
    const p = G.profile;
    box.innerHTML = `<div class="atm-slip"><b>VX-БАНК</b><span>Чек · ${this.termNo}</span><hr>${esc(p.name.replace('_', ' '))}<br>${esc(r.text)}${r.extra ? '<br>' + esc(r.extra) : ''}<hr><em>${r.dir === 'in' ? '+' : '−'}${fmtMoney(r.sum)}</em><hr><span>${dateOf(r.at)}</span></div>`;
    requestAnimationFrame(() => box.classList.add('on'));
    setTimeout(() => sfx.paper?.(), 150);
  }

  showSlip(ok, r) {
    const p = G.profile;
    this.slip = { title: ok, head: `${ok}: ${fmtMoney(r.sum)}`, sub: `${r.text}. ${r.extra ? r.extra + '. ' : ''}Чек напечатан — он в прорези под экраном.`, tip: 'Операция выполнена. Чек напечатан.' };
    this.view = 'slip'; this.sum = ''; this.data = null;
    this.log = (p.bankLog || []).slice(-6).reverse();
    this.screen();
  }

  act(k) {
    const p = G.profile, n = Math.floor(Number(this.sum) || 0);
    this.failed = ''; this.fd = false;
    if (k.startsWith('add')) { this.sum = String(Math.min(ATM_MAX, n + Number(k.slice(3)))); this.screen(); return; }
    switch (k) {
      case 'menu': this.menu(); break;
      case 'close': this.close(); break;
      case 'none': break;
      case 'in': case 'out': case 'fine': case 'pay': case 'hist': case 'finehist': this.go(k, null); break;
      case 'gps': this.close(); markAtm('Метка GPS: '); break;
      case 'bye': this.receipt = null; this.go('bye'); break;
      case 'pick': this.data = this.data || p.fines?.[0]?.id || null; this.screen(); break;
      case 'max': this.sum = String(Math.max(0, Math.floor(this.view === 'in' ? p.cash : this.view === 'out' ? Math.min(p.bank, ATM_MAX) : Math.min(p.bank, ATM_MAX)))); this.screen(); break;
      case 'do': {
        if (this.view === 'pay') {
          const r = this.recipient(), ask = this.transfer(r, n, false);
          if (ask) { this.failed = ask; this.fd = true; sfx.deny?.(); this.screen(); return; }
          confirmBox('Перевод со счёта', `${r.name} [${r.id}]\nСумма: ${fmtMoney(n)}\n\nНа карте после перевода: ${fmtMoney(p.bank - n)}`, 'Перевести', 'Отмена').then((ok) => { if (this.root) input.enabled = false; if (!ok || !this.root) return; const e = this.transfer(r, n, true); if (typeof e === 'string') { this.failed = e; this.screen(); } else this.showSlip('Перевод выполнен', e); });
        } else { const e = this.move(n, this.view === 'in' ? 'in' : 'out'); if (typeof e === 'string') { this.failed = e; this.fd = true; sfx.deny?.(); this.screen(); } else this.showSlip(this.view === 'in' ? 'Деньги зачислены' : 'Деньги выданы', e); }
        break;
      }
      case 'paybank': case 'paycash': {
        const owed = p.fines || [], one = owed.find((f) => f.id === this.data), e = this.pay(one ? [one] : owed, k === 'paybank' ? 'bank' : 'cash');
        if (typeof e === 'string') { this.failed = e; sfx.deny?.(); this.screen(); } else this.showSlip('Штраф оплачен', e);
        break;
      }
    }
  }
}
export const shop = new Shop(), guns = new Guns(), bank = new Bank();
G.bank = bank; // сеть перерисовывает окно банка после ответов сервера
