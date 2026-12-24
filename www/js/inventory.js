// Инвентарь: ячейки с весом, персонаж с надетыми вещами, багажник своей машины, шкаф дома и вещи на земле.
// Вещи тянутся пальцем или мышью. Куда они легли, решает сервер (server/things.js); игра применяет разницу.
import * as THREE from '../lib/three.module.min.js';
import { G } from './state.js';
import { Podium, el, esc, svg, cashLine } from './podium.js';
import { I, card, ic, btn, gunIm, refresh, ACC_NAMES } from './store.js';
import { ITEMS, EXTRA_ITEMS, itemInfo } from './items.js';
import { LIMIT, LAW_GUN, gunOf, whole, kgOf, weigh, carried, maxKg } from './kg.js';
import { SKINS } from './models.js';
import { SLOT } from './accessories.js';
import { picture } from './showroom.js';
import { gunPicSoon } from './gunpics.js';
import { notify, dialog, $ } from './ui.js';
import { chat } from './chat.js';
import { sfx } from './audio.js';

const D = { all: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z', head: 'M4 17 3 8l5 4 4-7 4 7 5-4-1 9zM4 20h16', face: 'M3 9h18M4 9c0 4 1 6 4 6s4-2 4-5c0 3 1 5 4 5s4-2 4-6', back: 'M7 9a5 5 0 0 1 10 0v11H7zM9 13h6v4H9zM10 4.5a2 2 0 0 1 4 0', car: 'M3 16v-3.5l2-1 2-4.5h9l3 4.5 2 1V16zM7 16a1.7 1.7 0 1 0 .01 0M17 16a1.7 1.7 0 1 0 .01 0', home: 'M3 11 12 4l9 7M5 10v10h14V10M10 20v-6h4v6', ground: 'M3 20h18M12 4v10M8 10l4 4 4-4', give: 'M4 12h13M12 7l5 5-5 5M20 5v14', drop: 'M12 3v11M7 9l5 5 5-5M4 20h16', put: 'M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8', me: 'M12 4a3.5 3.5 0 1 0 .01 0M5 21c0-5 3-8 7-8s7 3 7 8' };
const TABS = [['all', 'Всё', D.all], ['bag', 'Предметы', I.bag], ['gun', 'Оружие', I.gun], ['wear', 'Одежда', I.wear], ['acc', 'Аксессуары', D.head]], COLS = 5, CELLS = 25;
const kg = (n) => (Math.round(n * 10) / 10).toLocaleString('ru-RU'), gunName = (k) => G.weapons.spec(gunOf(k)).name;
export const thingName = (k) => (gunOf(k) ? gunName(k) : itemInfo(k)?.name || k);
const count = (k, n) => (gunOf(k) ? (G.weapons.spec(gunOf(k)).type === 'gun' ? `${n}` : '') : n > 1 ? `×${n}` : ''), label = (k, n) => thingName(k) + (gunOf(k) ? (G.weapons.spec(gunOf(k)).type === 'gun' ? ` (${n} патр.)` : '') : n > 1 ? ` ×${n}` : '');
const worn = () => G.don?.s?.on || [], SIDE = { me: 'Персонаж', car: 'Багажник', home: 'Шкаф', ground: 'На земле' };

class Bag extends Podium {
  tab = 'all'; side = 'me'; sel = {}; cur = null; n = 1; s = null; on = false; to = null; drops = new Map(); slow = 0; t = 0;
  get has() { return this.on && !!G.net?.connected; }
  send(m) { if (!this.has) { notify('Это работает только на сервере', 'err'); return; } G.gp.save(); G.net.sendNow?.(); G.net.send({ t: 'inv', ...m }); }
  // welcome.things: что сейчас лежит на земле и что вернулось из проданной машины или дома
  set(t) { for (const o of this.drops.values()) this.hide(o); this.drops.clear(); this.on = !!t; this.s = null; for (const d of t?.drops || []) this.drops.set(d.i, d); for (const x of t?.back || []) chat.sys(`[Инвентарь] ${x}`); if (this.root) this.draw(); }

  // ---------- ответы сервера ----------
  gain(m) {
    const p = G.profile, W = G.weapons; for (const [k, n] of Object.entries(m.inv || {})) p.inv[k] = Math.max(0, (p.inv[k] || 0) + n);
    for (const [g, n] of Object.entries(m.guns || {})) { const v = Math.min(999, (p.weapons[g] || 0) + n), had = p.weapons[g] > 0; if (v > 0) { p.weapons[g] = v; if (!had || W.loaded[g] == null) W.loaded[g] = Math.min(W.spec(g).mag || 1, v); else W.loaded[g] = Math.min(W.loaded[g], v); } else W.take(g); }
    if (m.inv || m.guns) G.gp.save();
  }
  me(text) { chat.me(G.profile.name, text); G.net?.chat('me', text); }
  onNet(m) {
    if (m.a === 'put') { const old = this.drops.get(m.d.i); if (old) this.hide(old); this.drops.set(m.d.i, m.d); this.slow = 0; this.draw(); return; }
    if (m.a === 'gone') { const d = this.drops.get(m.i); if (d) { this.hide(d); this.drops.delete(m.i); } this.slow = 0; if (m.err) notify(m.err, 'err'); this.draw(); return; }
    this.gain(m); if (m.a === 'state') this.s = { home: m.home, cars: m.cars || {} }; if (m.ok) notify(m.ok, 'info', 4000); if (m.err) { sfx.deny?.(); notify(m.err, 'err', 3000); return; }
    const nm = m.k && label(m.k, m.n); if (m.moved) sfx.step?.() ?? sfx.click(); if (m.a === 'took') { sfx.click(); notify(`Подобрано: ${nm}`, 'ok', 2200); this.me(`подобрал: ${thingName(m.k).toLowerCase()}`); }
    if (m.a === 'dropped') { sfx.click(); this.me(`бросил на землю: ${thingName(m.k).toLowerCase()}`); } if (m.a === 'gave') { sfx.click(); notify(`Передано ${m.name}: ${nm}`, 'ok', 2600); this.me(`передал ${m.name}: ${thingName(m.k).toLowerCase()}`); }
    if (m.a === 'got') { sfx.checkpoint?.(); notify(`${m.name} передал вам: ${nm}`, 'ok', 4000); chat.addLine?.(`${m.name}[${m.from}] передал вам: ${nm}`, '#51cf66'); } this.draw();
  }

  // не поместится ли то, что покупают
  full(k, n = 1) { if (weigh(carried(G.profile)) + kgOf(k, n) <= maxKg(worn()) + 1e-6) return false; sfx.deny?.(); notify('Не унести: инвентарь полон. Лишнее можно оставить в багажнике или дома', 'err', 3500); return true; }

  // ---------- что рядом ----------
  car() { const p = G.profile, pl = G.player; return pl.vehicle || G.interior ? null : G.vehicles.find((v) => v.rec && !v.rec.fam && v.owner === p.name && !['bike', 'bmx'].includes(v.spec.kind) && Math.hypot(v.x - pl.x, v.z - pl.z) < Math.max(4.5, v.spec.len * 0.5 + 2.6)) || null; }
  get atHome() { return G.interior?.key === 'house' && G.profile.house != null && G.interior.house?.id === G.profile.house; }
  near(R = 4.5) { const pl = G.player; if (G.interior || pl.vehicle || !this.has) return []; const l = []; for (const d of this.drops.values()) if (this.here(d) && Math.abs(d.y - pl.y) < 3.5) { const r = Math.hypot(d.x - pl.x, d.z - pl.z); if (r < R) l.push([r, d]); } return l.sort((a, b) => a[0] - b[0]).map((x) => x[1]); }
  here(d) { return (d.mp || '') === (G.world?.gta ? 'sa' : ''); }
  sides() { const l = ['me']; if (this.has) { if (this.car()) l.push('car'); if (this.atHome) l.push('home'); if (this.near().length) l.push('ground'); } return l; }
  // содержимое второй панели: ключ → количество (на земле — номер вещи)
  store() { if (this.side === 'home') return this.s?.home || {}; if (this.side === 'car') return this.s?.cars[this.car()?.rec.id] || {}; return {}; }

  open(tab, side, to) {
    const gp = G.gp; if (!gp || gp.dead || G.duel?.active) return; if (this.root) { this.close(); return; } this.last = ''; this.cur = null; this.n = 1; this.to = to || null; this.dirty = 0;
    const r = this.frame('bag', 'ИНВЕНТАРЬ<i></i>', TABS, cashLine()), add = (cls, tag) => { const e = el(cls, '', tag); r.append(e); return e; }; this.eq = add('bg-eq'); this.chips = add('bg-sides'); this.box = add('bg-box hidden'); this.box.dataset.drop = 'side'; this.zones = add('bg-zones'); this.bar = add('bg-w'); r.querySelector('aside').dataset.drop = 'me';
    this.zones.innerHTML = `<div data-drop="use">${svg(D.me)}<span>Использовать</span></div><div data-drop="drop">${svg(D.drop)}<span>Выбросить</span></div>`; this.bind(r); this.side = side && this.sides().includes(side) ? side : 'me'; if (this.has) this.send({ a: 'open' }); this.go(tab || this.tab);
  }
  onClose() { this.ghost?.remove(); this.ghost = null; this.drag = null; }
  go(tab) { this.tab = tab; this.tabOn(tab); this.cur = null; this.n = 1; this.draw(true); }

  // ---------- ячейки ----------
  // порядок ячеек игрок задаёт сам, он хранится на устройстве
  cells() {
    const p = G.profile, all = carried(p), keys = Object.keys(all).filter((k) => all[k] > 0 && (gunOf(k) ? G.weapons.spec(gunOf(k)) : itemInfo(k))), name = 'vx_bag_' + p.name;
    if (this.tab !== 'all') { const l = keys.filter((k) => !!gunOf(k) === (this.tab === 'gun')); return l.concat(Array(Math.max(0, CELLS - l.length)).fill(null)); }
    let l = []; try { l = JSON.parse(localStorage.getItem(name)) || []; } catch { /* порядок не сохранён */ } if (!Array.isArray(l)) l = []; l = l.slice(0, 200).map((k, i) => (keys.includes(k) && l.indexOf(k) === i ? k : null));
    const base = [...Object.keys({ ...ITEMS, ...EXTRA_ITEMS }), ...G.weapons.order().map((g) => 'gun:' + g)]; for (const k of keys.sort((a, b) => base.indexOf(a) - base.indexOf(b))) if (!l.includes(k)) { const i = l.indexOf(null); if (i < 0) l.push(k); else l[i] = k; }
    while (l.length && l[l.length - 1] == null) l.pop(); while (l.length < CELLS || l.length % COLS) l.push(null); return l;
  }
  order(l) { try { localStorage.setItem('vx_bag_' + G.profile.name, JSON.stringify(l)); } catch { /* нет места */ } }
  cell(k, n, src, id) {
    const b = el('bg-s', '', 'button'); b.type = 'button'; if (!k) { b.classList.add('no'); return b; } const g = gunOf(k), t = g ? null : itemInfo(k); b.style.setProperty('--c', g ? '#aeb4c4' : t.c); b.innerHTML = `${g ? gunIm(g) : ic(t.d, t.c)}<b>${count(k, n)}</b>`; b.title = thingName(k); b.dataset.k = k; b.dataset.src = src; if (id) b.dataset.id = id;
    if (g && src === 'me' && G.profile.wsel === g) b.classList.add('worn'); if (this.cur && this.cur.src === src && this.cur.k === k && this.cur.id === id) b.classList.add('on'); return b;
  }
  pick(src, k, id) { sfx.click(); this.cur = { src, k, id }; this.n = 1; this.draw(); }

  // ---------- одежда и аксессуары: карточки с картинками ----------
  cards() {
    const p = G.profile, d = G.don?.s; if (this.tab === 'wear') return SKINS.filter((s) => s.id === p.skin || (p.wardrobe || []).includes(s.id) || d?.skins.includes(s.id)).map((s) => ({ k: 's' + s.id, pic: { skin: s.id }, name: s.name, right: s.id === p.skin ? '<em class="ok">Надето</em>' : 'В гардеробе', d: 'Одежда видна всем игрокам', on: s.id === p.skin, show: { skin: s.id }, act: s.id === p.skin ? '' : 'Надеть', go: () => { G.gp.wear(s.id); this.draw(); } }));
    return (d?.acc || []).map((id) => { const g = G.don.shop?.goods?.find((x) => x.id === id), on = d.on.includes(id), slot = SLOT[id], rest = d.on.filter((x) => SLOT[x] !== slot); return { k: 'a' + id, pic: { acc: id }, name: g?.name || ACC_NAMES[id] || id, right: on ? '<em class="ok">Надето</em>' : 'В сумке', d: ({ head: 'На голову', face: 'На лицо', back: 'На спину' }[slot] || '') + ' · виден всем' + (['pack', 'sack'].includes(id) ? ` · +${LIMIT.pack} кг к инвентарю` : ''), on, show: { skin: p.skin, things: [...rest, id], focus: slot }, act: on ? 'Снять' : 'Надеть', go: () => G.don.send({ a: 'wear', on: on ? d.on.filter((x) => x !== id) : [...rest, id] }) }; });
  }

  draw(fresh) {
    if (!this.root) return; if (this.drag?.on) { this.dirty = 1; return; } const p = G.profile, box = this.root.querySelector('aside'), info = this.root.querySelector('.vs-info'), top = fresh ? 0 : box.scrollTop, slots = ['all', 'bag', 'gun'].includes(this.tab), all = carried(p), have = weigh(all), max = maxKg(worn()); refresh(this); box.innerHTML = '';
    const sides = this.sides(); if (!sides.includes(this.side)) { this.side = 'me'; if (this.cur?.src === 'side') this.cur = null; } const st = this.side === 'me' ? null : this.store();
    this.chips.innerHTML = ''; this.chips.classList.toggle('hidden', sides.length < 2); for (const s of sides) { const b = el(s === this.side ? 'on' : '', `${svg(D[s])}${SIDE[s]}`, 'button'); b.onclick = () => { sfx.click(); this.side = s; this.cur = null; this.n = 1; if (!['all', 'bag', 'gun'].includes(this.tab)) { this.tab = 'all'; this.tabOn('all'); } this.draw(); }; this.chips.append(b); }
    this.bar.innerHTML = `<span>Вес</span><i><u style="width:${Math.min(100, (have / max) * 100)}%"${have > max ? ' class="bad"' : ''}></u></i><b>${kg(have)} / ${max} кг</b>`; this.root.classList.toggle('two', !!st); this.box.classList.toggle('hidden', !st); for (const k of ['spin', 'floor', 'shadow']) this.stage[k].visible = !st;
    let rows = null, cur = null; if (slots) {
      box.className = 'k-slots'; const l = this.cells(); if (this.cur?.src === 'me' && !(all[this.cur.k] > 0)) this.cur = null; if (!this.cur && !st) { const k = l.find(Boolean); if (k) this.cur = { src: 'me', k }; } l.forEach((k, i) => { const c = this.cell(k, all[k], 'me'); c.dataset.i = i; box.append(c); });
      if (!l.some(Boolean)) box.append(el('bz-note', { all: 'Пусто. Еду и инструменты продают в магазине 24/7, оружие — в Ammu-Nation.', bag: 'Предметов нет. Их продают в магазине 24/7.', gun: 'Оружия нет. Его продают в Ammu-Nation, лицензию выдают в полиции или мэрии.' }[this.tab], 'p'));
    } else {
      box.className = 'k-bag' + (this.tab === 'acc' ? ' k-acc' : ' k-skin'); rows = this.cards(); cur = rows.find((r) => r.k === this.sel[this.tab]) || rows[0];
      for (const r of rows) { const c = card(r === cur ? 'on' : '', '<i class="im"></i>', r.name, r.right); if (r.on) c.classList.add('worn'); c.onclick = () => { sfx.click(); this.sel[this.tab] = r.k; this.draw(); }; box.append(c); this.lazy(c, () => picture(r.pic)); } if (!rows.length) box.append(el('bz-note', 'Короны, крылья и очки есть в донат-магазине и VX PASS, шапку Деда Мороза дают за новогодние подарки.', 'p'));
    }
    box.scrollTop = top; if (st) this.drawSide(st); this.drawEq(); const s = cur?.show || { skin: p.skin, things: worn() }, key = JSON.stringify(s); if (key !== this.last) { this.last = key; this.stage.show({ things: worn(), ...s, turn: !!s.focus }); }
    if (slots) return this.drawInfo(info, all); info.innerHTML = cur ? `<h3>${esc(cur.name)}</h3><p>${esc(cur.d)}</p>` : `<h3>${esc(p.name)}</h3><p>${p.level} уровень</p>`; if (cur?.act) { const a = el('vs-acts'); a.append(btn(cur.act, cur.go, cur.on ? 'off' : '')); info.append(a); }
  }
  drawSide(st) {
    const b = this.box, top = b.scrollTop; b.innerHTML = ''; const list = this.side === 'ground' ? this.near().map((d) => [d.k, d.n, String(d.i)]) : Object.entries(st).filter(([, n]) => n > 0).map(([k, n]) => [k, n]), max = this.side === 'home' ? LIMIT.home : LIMIT.car; if (this.cur?.src === 'side' && !list.some(([k, , id]) => k === this.cur.k && id === this.cur.id)) this.cur = null;
    b.append(el('bg-h', this.side === 'ground' ? 'Лежит рядом. Через 10 минут пропадёт' : `<span>${this.side === 'car' ? esc(this.car()?.spec.name || '') : 'Шкаф дома'}</span><b>${kg(weigh(st))} / ${max} кг</b>`)); for (const [k, n, id] of list) b.append(this.cell(k, n, 'side', id)); for (let i = list.length; i < 18; i++) b.append(this.cell(null)); b.scrollTop = top;
  }
  // надетое вокруг персонажа
  drawEq() {
    const p = G.profile, e = this.eq, on = worn(); e.innerHTML = ''; e.classList.toggle('hidden', this.side !== 'me'); if (this.side !== 'me') return; const has = (slot) => on.find((x) => SLOT[x] === slot);
    for (const [name, d, tab, im] of [['Голова', D.head, 'acc', has('head')], ['Лицо', D.face, 'acc', has('face')], ['Спина', D.back, 'acc', has('back')], ['Одежда', I.wear, 'wear', { skin: p.skin }], ['В руках', I.gun, 'gun', p.wsel && 'gun:' + p.wsel]]) {
      const b = el('bg-q' + (im ? ' has' : ''), `<i class="im">${im ? '' : svg(d)}</i><small>${name}</small>`, 'button'); b.type = 'button'; b.onclick = () => { sfx.click(); if (typeof im === 'string' && !gunOf(im)) this.sel.acc = 'a' + im; this.go(tab); }; e.append(b); if (!im) continue; const q = b.querySelector('.im'), put = (u) => { if (u) q.style.backgroundImage = `url(${u})`; };
      if (typeof im === 'string' && gunOf(im)) gunPicSoon(gunOf(im)).then((u) => { if (u) put(u); else q.innerHTML = svg(d); }); else picture(im.skin != null ? { skin: im.skin } : { acc: im }).then(put);
    }
  }
  // что можно сделать с выбранной вещью
  drawInfo(info, all) {
    const c = this.cur, p = G.profile; info.innerHTML = ''; if (!c) { info.append(el('', this.side === 'me' ? `<h3>${esc(p.name)}</h3><p>${p.level} уровень</p>` : `<h3>${SIDE[this.side]}</h3><p>Перетащите вещь или нажмите на неё</p>`)); return; }
    const g = gunOf(c.k), W = G.weapons, t = g ? W.spec(g) : itemInfo(c.k), d = c.id ? this.drops.get(+c.id) : null, total = c.src === 'me' ? all[c.k] : d ? d.n : this.store()[c.k] || 0, many = !whole(c.k) && total > 1, law = LAW_GUN.includes(g); this.n = many ? Math.min(Math.max(1, this.n), total) : 1;
    const text = g ? `${t.type === 'gun' ? `Урон ${t.dmg[0]}–${t.dmg[1]}, дальность ${t.range} м, патронов ${total}` : `Урон ${t.dmg[0]}–${t.dmg[1]}`}${W.legal(g) ? '' : ' · <em>без лицензии</em>'}` : esc(t.desc); info.innerHTML = `<h3>${esc(t.name)}</h3><p>${text} · ${kg(kgOf(c.k, whole(c.k) ? 1 : total))} кг</p>`;
    const a = el('vs-acts'), add = (name, fn, cls = '', d2 = '') => { const b = btn((d2 ? svg(d2) : '') + name, fn, cls); a.append(b); return b; }, n = () => (whole(c.k) ? total : this.n);
    if (many && this.has) { const s = el('bg-n', `<button type="button">−</button><b>${this.n}</b><button type="button">+</button><button type="button" class="all">Все ${total}</button>`), b = s.querySelectorAll('button'), set = (v) => { sfx.click(); this.n = Math.max(1, Math.min(total, v)); s.querySelector('b').textContent = this.n; }; b[0].onclick = () => set(this.n - 1); b[1].onclick = () => set(this.n + 1); b[2].onclick = () => set(total); info.append(s); }
    if (c.src === 'side') { if (d) add('Подобрать', () => this.send({ a: 'take', i: d.i }), 'ok', D.put); else add('Забрать', () => this.get(c.k, n()), 'ok', D.put); }
    else {
      if (this.side === 'car' || this.side === 'home') { if (!law) add(this.side === 'car' ? 'В багажник' : 'В шкаф', () => this.put(c.k, n()), 'ok', D.put); } else if (g) add(p.wsel === g ? 'Убрать' : 'В руки', () => this.use(c.k), p.wsel === g ? 'off' : ''); else if (t.use) add(t.use, () => this.use(c.k));
      if (this.has && !law) { add(this.to ? `Передать ${esc(G.remotes.get(this.to)?.name.split('_')[0] || '')}` : 'Передать', () => this.give(c.k, n()), 'off', D.give); if (!G.interior) add('Выбросить', () => this.send({ a: 'drop', k: c.k, n: n() }), 'off', D.drop); }
    }
    info.append(a);
  }

  // ---------- действия ----------
  use(k) { const g = gunOf(k), W = G.weapons; if (g) { W.equip(G.profile.wsel === g ? null : g); this.draw(); return; } if (['lockpick', 'salut', 'sparkler'].includes(k)) this.close(); G.gp.useItem(k); this.draw(); }
  put(k, n) { const to = this.side === 'home' ? 'home' : this.car()?.rec.id; if (to != null) this.send({ a: 'put', to, k, n }); }
  get(k, n) { const from = this.side === 'home' ? 'home' : this.car()?.rec.id; if (from != null) this.send({ a: 'get', from, k, n }); }
  async give(k, n) {
    const pl = G.player, near = () => [...G.remotes.values()].filter((r) => Math.hypot(r.x - pl.x, r.z - pl.z) < 4.8 && Math.abs((r.y || 0) - (pl.y || 0)) < 3); let l = near(), t = l.find((r) => r.id === this.to) || (l.length === 1 ? l[0] : null); if (!l.length) { notify('Рядом нет игроков: подойдите ближе', 'err'); return; }
    if (!t) { const r = await dialog({ title: `Кому передать: ${label(k, n)}`, items: l.map((q) => ({ label: q.name, right: `ID ${q.id}` })), ok: 'Передать', cancel: 'Отмена' }); if (!r.ok) return; t = l[r.index]; if (!t || !near().includes(t)) { notify('Игрок уже ушёл', 'err'); return; } } this.send({ a: 'give', to: t.id, k, n });
  }

  // ---------- перетаскивание ----------
  // палец: вбок сразу или после удержания, вниз и вверх — прокрутка; мышь: сразу
  bind(r) {
    const end = (e, cancel) => { const d = this.drag; if (!d || (e && e.pointerId !== d.id)) return; clearTimeout(d.hold); const hit = d.on && !cancel ? document.elementFromPoint(e.clientX, e.clientY) : null; this.drag = null; r.classList.remove('drag'); this.ghost?.remove(); this.ghost = null; r.querySelectorAll('.over').forEach((x) => x.classList.remove('over')); if (d.on && !cancel) this.dropAt(d, hit); else if (!d.on && !cancel) this.pick(d.src, d.k, d.tid); if (this.dirty) { this.dirty = 0; this.draw(); } };
    const begin = (d) => { d.on = true; const u = d.el.getBoundingClientRect(), g = (this.ghost = d.el.cloneNode(true)); g.className = 'bg-s ghost'; g.style.width = g.style.height = u.width + 'px'; r.append(g); r.classList.add('drag'); sfx.click(); move(d.x, d.y); };
    const move = (x, y) => { const g = this.ghost; if (!g) return; g.style.left = x + 'px'; g.style.top = y + 'px'; const over = document.elementFromPoint(x, y)?.closest?.('[data-drop]'); r.querySelectorAll('.over').forEach((q) => q !== over && q.classList.remove('over')); over?.classList.add('over'); };
    r.addEventListener('pointerdown', (e) => { const b = e.target.closest?.('.bg-s'); if (!b?.dataset.k || this.drag || e.button) return; const d = (this.drag = { id: e.pointerId, el: b, x: e.clientX, y: e.clientY, k: b.dataset.k, src: b.dataset.src, tid: b.dataset.id, i: +b.dataset.i, mouse: e.pointerType === 'mouse' }); if (!d.mouse) d.hold = setTimeout(() => { if (this.drag === d && !d.on) begin(d); }, 240); });
    r.addEventListener('pointermove', (e) => { const d = this.drag; if (!d || e.pointerId !== d.id) return; const dx = e.clientX - d.x, dy = e.clientY - d.y; if (!d.on && (d.mouse ? Math.hypot(dx, dy) > 6 : Math.abs(dx) > 9 && Math.abs(dx) > Math.abs(dy))) begin(d); if (d.on) move(e.clientX, e.clientY); });
    r.addEventListener('pointerup', (e) => end(e)); r.addEventListener('pointercancel', (e) => end(e, true)); r.addEventListener('touchmove', (e) => { if (this.drag?.on) e.preventDefault(); }, { passive: false }); r.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  dropAt(d, hit) {
    const zone = hit?.closest?.('[data-drop]')?.dataset.drop, all = carried(G.profile)[d.k] || 0; if (!zone) return; this.cur = { src: d.src, k: d.k, id: d.tid };
    if (d.src === 'side') { if (zone !== 'me') return; if (d.tid) this.send({ a: 'take', i: +d.tid }); else this.get(d.k, this.store()[d.k] || 0); return; }
    if (zone === 'use') this.use(d.k); else if (zone === 'drop') { if (!this.has) notify('Выбросить вещь можно только на сервере', 'err'); else this.send({ a: 'drop', k: d.k, n: all }); } else if (zone === 'side') { if (this.side === 'ground') this.send({ a: 'drop', k: d.k, n: all }); else this.put(d.k, all); }
    else if (zone === 'me' && this.tab === 'all') { const to = hit.closest('.bg-s'), j = to ? +to.dataset.i : NaN; if (!Number.isInteger(j) || j === d.i) return; const l = this.cells(); [l[d.i], l[j]] = [l[j], l[d.i]]; this.order(l); sfx.click(); this.draw(); }
  }

  // ---------- вещи на земле ----------
  icon(k) {
    this.icons ||= new Map(); if (this.icons.has(k)) return this.icons.get(k); const t = gunOf(k) ? { d: I.gun, c: '#e3e6ef' } : itemInfo(k) || { d: I.bag, c: '#fff' }, c = document.createElement('canvas'); c.width = c.height = 96; const g = c.getContext('2d'); g.fillStyle = 'rgba(14,12,20,.82)'; g.strokeStyle = t.c; g.lineWidth = 4; g.beginPath(); g.roundRect ? g.roundRect(6, 6, 84, 84, 20) : g.rect(6, 6, 84, 84); g.fill(); g.stroke(); g.translate(16.5, 16.5); g.scale(2.62, 2.62); g.lineWidth = 1.9; g.lineCap = g.lineJoin = 'round'; g.stroke(new Path2D(t.d));
    const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; const m = new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false }); this.icons.set(k, m); return m;
  }
  show(d) {
    if (!this.geo) { this.geo = new THREE.CylinderGeometry(0.2, 0.25, 0.36, 9).translate(0, 0.18, 0); const top = new THREE.CylinderGeometry(0.13, 0.05, 0.12, 9).translate(0, 0.45, 0), neck = new THREE.CylinderGeometry(0.05, 0.2, 0.06, 9).translate(0, 0.39, 0); this.geos = [this.geo, neck, top]; this.sack = new THREE.MeshStandardMaterial({ color: '#8a6a44', roughness: 0.95 }); }
    const o = new THREE.Group(); for (const g of this.geos) { const m = new THREE.Mesh(g, this.sack); m.castShadow = true; o.add(m); } const s = new THREE.Sprite(this.icon(d.k)); s.scale.setScalar(0.42); s.position.y = 0.95; o.add(s); o.position.set(d.x, d.y, d.z); o.rotation.y = d.i * 1.7; o.userData.s = s; G.scene.add(o); d.o = o;
  }
  hide(d) { if (d.o) { G.scene.remove(d.o); d.o = null; } }
  update(dt) {
    this.t += dt; for (const d of this.drops.values()) if (d.o) d.o.userData.s.position.y = 0.95 + Math.sin(this.t * 2.2 + d.i) * 0.06; if ((this.slow -= dt) > 0) return; this.slow = 0.25; const pl = G.player; if (!pl) return;
    for (const d of this.drops.values()) { const on = this.here(d) && !G.interior && Math.hypot(d.x - pl.x, d.z - pl.z) < 70; if (on && !d.o) this.show(d); else if (!on && d.o) this.hide(d); }
    if (this.root) { const k = this.sides().join() + this.near().map((d) => d.i).join(); if (k !== this.key) { this.key = k; this.draw(); } } const d = !this.root && !G.gp.dead && !$('game').classList.contains('staged') ? this.near(1.9)[0] : null; if (d?.i === this.pill?.i && d?.n === this.pill?.n) return; this.pill?.el.remove(); this.pill = null; if (!d) return;
    const e = el('biz-near bg-near', `${svg(gunOf(d.k) ? I.gun : itemInfo(d.k)?.d || I.bag)}<span>Подобрать: ${esc(label(d.k, d.n))}</span><kbd>J</kbd>`, 'button'); e.onclick = (q) => { q.stopPropagation(); this.grab(); }; $('game').append(e); this.pill = { i: d.i, n: d.n, el: e };
  }
  grab() { const now = performance.now(); if (!this.pill || now - (this.grabT || 0) < 500) return; this.grabT = now; this.send({ a: 'take', i: this.pill.i }); }
}
export const bag = (G.bag = new Bag());
addEventListener('keydown', (e) => { if (e.code === 'KeyJ' && bag.pill && !e.repeat && !['INPUT', 'TEXTAREA'].includes(e.target.tagName)) bag.grab(); });
