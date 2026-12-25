// Город: свои бизнесы, достижения и рейтинг игроков. Владельцев, кассу и счёт ведёт сервер (server/city.js), здесь — окно и табличка у входа.
import * as THREE from '../lib/three.module.min.js';
import { G, fmtMoney } from './state.js';
import { Podium, el, esc, svg } from './podium.js';
import { notify, confirmBox } from './ui.js';
import { chat } from './chat.js';
import { sfx } from './audio.js';
import { banner, moneyWhy } from './hud.js';
import { nameTexture } from './textures.js';

const I = {
  biz: 'M4 10V20h16V10M3 10l2-6h14l2 6a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0M10 20v-5h4v5', ach: 'M7 4h10v5a5 5 0 0 1-10 0zM7 5H4c0 4 1.5 5 3.5 5.5M17 5h3c0 4-1.5 5-3.5 5.5M12 14v4M8 20h8', top: 'M5 20v-7h4v7M10 20V5h4v15M15 20v-10h4v10M3 20h18',
  shop: 'M5 8h14l1 12H4zM8.5 8a3.5 3.5 0 0 1 7 0', gas: 'M5 20V4h8v16M4 20h10M7 7h4v4H7zM13 11h2v6a1.5 1.5 0 0 0 3 0V8l-3-3', gunshop: 'M3 8h17v4h-7l-1 3H9l-1 5H4l1.5-8H3zM13 12v2', tuning: 'M14.5 6.5a4 4 0 0 0-5 5L4 17l3 3 5.5-5.5a4 4 0 0 0 5-5L15 12l-3-3z', dealer: 'M3 16v-3.5l2-1 2-4.5h9l3 4.5 2 1V16zM7 16a1.7 1.7 0 1 0 .01 0M17 16a1.7 1.7 0 1 0 .01 0', warehouse: 'M4 20V10l4-5h8l4 5v10M4 20h16M9 20v-5h6v5M9 12h6v3H9z', food: 'M4 13h16M5.5 13a6.5 6.5 0 0 1 13 0M8 20h8', bar: 'M6 3h12L16.8 11a4.8 4.8 0 0 1-9.6 0L6 3zM12 16v4M8.5 20h7', clothes: 'M9 3.5L4 7l1.5 4L8 9.5V20h8V9.5L18.5 11 20 7l-5-3.5a3 3 0 0 1-6 0z', service: 'M14 6.5a4 4 0 0 0-5 5L3.5 17l3.5 3.5L12.5 15a4 4 0 0 0 5-5l-2.5 2.5-2-2L14 6.5z', rental: 'M3 16v-6l6-3h6l6 4v5M3 16h18M7 16a1.7 1.7 0 1 0 .01 0M17 16a1.7 1.7 0 1 0 .01 0M9 10l2 3', casino: 'M3 5h18v14H3zM12 8a4 4 0 1 0 .01 0M7.5 15.5h.01M16.5 8.5h.01', market: 'M4 10V20h16V10M3 10l2-6h14l2 6a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0M12 10v6',
};
const TABS = [['biz', 'Бизнесы', I.biz], ['ach', 'Достижения', I.ach], ['top', 'Рейтинг', I.top]];
const TOP = { money: fmtMoney, hours: (n) => `${n} ч`, level: (n) => `${n} ур.`, duel: (n) => `${n}`, ach: (n) => `${n}`, pass: (n) => `${n} ур.` };
const NEAR = 14, LABEL = 45, hours = (h) => (h <= 0 ? 'нет' : h < 1 ? `${Math.max(1, Math.round(h * 60))} мин` : `${Math.round(h * 10) / 10} ч`.replace('.', ','));
const low = (s) => String(s || '').toLowerCase();

class City extends Podium {
  own = null; list = null; ach = null; tops = null; tab = 'biz'; top = 'money'; t = 0;
  get has() { return !!this.own && !!G.net?.connected; }
  send(m) { if (this.has) G.net.send({ t: 'city', ...m }); else notify('Нет связи с сервером', 'err'); }
  // welcome: кто чем владеет; своим хозяевам — короткая сводка в чат
  set(s) { this.own = s?.biz || null; this.list = null; this.hello = !!this.own && Object.values(this.own).some((o) => low(o) === low(G.profile.name)); if (this.hello) this.send({ b: 'biz', a: 'biz' }); this.mark(null); }
  onNet(m) {
    const p = G.profile; if (m.err) { sfx.deny?.(); notify(m.err, 'err', 4200); return; }
    if (m.a === 'own') { if (this.own) { if (m.o) this.own[m.id] = m.o; else delete this.own[m.id]; } const b = this.list?.find((x) => x.id === m.id); if (b && !b.mine) b.o = m.o; this.mark(null); this.draw(); return; }
    if (m.a === 'biz') {
      this.list = m.list; this.max = m.max; if (m.cash || m.bank) { moneyWhy('бизнес'); p.cash += m.cash || 0; p.bank += m.bank || 0; sfx.money(); G.gp.save(); }
      if (m.ok) { sfx.levelup(); notify(m.ok, 'ok', 4200); } if (this.hello) { this.hello = false; for (const b of m.list.filter((x) => x.mine)) chat.sys(`[Бизнес] ${b.name}: в кассе ${fmtMoney(b.cash)}, ${b.stock > 0 ? `товара на ${hours(b.stock)}` : 'склад пуст, дохода нет — завезите товар'}. Телефон → Бизнес`); }
    }
    if (m.a === 'tax' && m.text) { notify(m.text, 'err', 5000); chat.sys('[Налоги] ' + m.text); }
    if (m.a === 'ach') { if (m.list) this.ach = m.list; if (m.got) { p.bank += m.bank || 0; const g = `+${m.got.vc} VC${m.got.money ? ` и ${fmtMoney(m.got.money)} на счёт` : ''}`; sfx.levelup(); banner('Достижение', `${m.got.name} · ${g}`, 'lvl'); chat.sys(`[Достижения] «${m.got.name}» — ${m.got.d.toLowerCase()}. Награда: ${g}`); if (this.root && this.tab === 'ach') this.send({ a: 'ach' }); } }
    if (m.a === 'top') this.tops = m.tops;
    this.draw();
  }
  renamed(old, name) { for (const [k, o] of Object.entries(this.own || {})) if (low(o) === low(old)) this.own[k] = name; }

  // ---------- у входа ----------
  // места на карте совпадают с server/places.json: номер — порядок точки своего вида
  get places() { if (this._w === G.world) return this._p; const n = {}; this._w = G.world; this._p = !G.world?.gta ? [] : G.world.pois.filter((p) => I[p.type] && ['shop', 'gas', 'gunshop', 'tuning', 'dealer', 'food', 'bar', 'clothes', 'service', 'rental', 'casino', 'market', 'warehouse'].includes(p.type)).map((p) => ({ id: p.type + (n[p.type] = (n[p.type] || 0) + 1), t: p.type, name: p.name, x: p.x, z: p.z, y: p.y })); return this._p; }
  near(max = NEAR) { let b = null, d = max; const q = G.player; for (const p of this.places) { const r = Math.hypot(p.x - q.x, p.z - q.z); if (r < d) { d = r; b = p; } } return b; }
  where(b) { const z = G.world.zoneName?.(b.x, b.z); return b.name.includes('·') || !z ? b.name : `${b.name} · ${z}`; }
  sale(sum) { const b = this.has && sum > 0 && this.near(40); if (b && this.own[b.id] && low(this.own[b.id]) !== low(G.profile.name)) this.send({ b: 'biz', a: 'sale', id: b.id, sum }); }
  // дважды в секунду: табличка над ближайшей точкой и кнопка на экране
  update(dt) {
    this.t += dt; if (this.t < 0.5) return; this.t = 0; const b = this.has && !this.root ? this.near(LABEL) : null; this.mark(b);
    const n = b && !G.player.vehicle && !G.gp.dead && !G.duel?.active ? this.near() : null; if (n?.id === this.btnId && !!n === !!this.btn) return; this.btn?.remove(); this.btn = null; this.btnId = n?.id;
    if (n) { const o = this.own[n.id], c = (this.btn = el('biz-near', `${svg(I.biz)}<span>${o ? (low(o) === low(G.profile.name) ? 'Мой бизнес' : 'Бизнес') : 'Бизнес продаётся'}</span><kbd>U</kbd>`, 'button')); c.classList.toggle('free', !o); c.onclick = (e) => { e.stopPropagation(); sfx.click(); this.openNear(); }; document.getElementById('game').append(c); }
  }
  mark(b) {
    const o = b && this.own?.[b.id], k = b && !G.interior ? b.id + (o || '') : ''; if (k === this.markKey) return; this.markKey = k; if (this.spr) { this.spr.removeFromParent(); this.spr.material.map.dispose(); this.spr.material.dispose(); this.spr = null; } if (!k) { if (!b) { this.btn?.remove(); this.btn = null; this.btnId = null; } return; }
    const s = (this.spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: nameTexture(b.name.split(' · ')[0], '#ffffff', o ? `Владелец: ${o}` : 'Продаётся'), transparent: true }))); s.scale.set(4.4, 1.1, 1); s.position.set(b.x, (G.world.groundY(b.x, b.z) || 0) + 3.9, b.z); s.renderOrder = 10; G.scene.add(s);
  }
  openNear() { const b = this.near(); this.sel = b?.id || null; this.open('biz'); }

  // ---------- окно ----------
  open(tab) {
    const gp = G.gp; if (!gp || gp.dead || G.duel?.active) return; if (tab) this.tab = tab; if (this.root) { this.go(this.tab); return; }
    this.mark(null); this.frame('city', 'VX<i>ГОРОД</i>', TABS, '<span class="vs-money"></span>').classList.add('wide'); this.stage.show(null); const q = (s) => this.root.querySelector(s); q('aside').classList.add('hidden'); q('.vs-info').classList.add('hidden'); q('section').classList.remove('hidden');
    this.timer = setInterval(() => this.has && this.tab === 'biz' && G.net.send({ t: 'city', b: 'biz', a: 'biz' }), 20000); this.go(this.tab);
  }
  onClose() { clearInterval(this.timer); this.sel = null; }
  go(tab) { this.tab = tab; this.tabOn(tab); this.fresh = true; if (this.has) { if (tab === 'biz') G.gp.save(); this.send(tab === 'biz' ? { b: 'biz', a: 'biz' } : { a: tab }); } this.draw(); }
  draw() {
    if (!this.root) return; const sec = this.root.querySelector('section'), top = this.fresh ? 0 : sec.scrollTop; sec.className = 'vs-c' + this.tab; sec.innerHTML = ''; this.root.querySelector('.vs-money').innerHTML = `${fmtMoney(G.profile.cash + G.profile.bank)}<small>всего денег</small>`;
    const data = this.tab === 'biz' ? this.list : this.tab === 'ach' ? this.ach : this.tops; if (!data || !this.has) { sec.className = ''; sec.innerHTML = `<div class="vs-none">${svg(I[this.tab])}<b>${this.has ? 'Загружаем…' : 'Работает только на сервере'}</b><span>${this.has ? '' : G.net?.connected ? 'Этот сервер ещё не обновлён до новой версии игры' : 'Зайдите в онлайн-игру, чтобы вести бизнес и попасть в рейтинг'}</span></div>`; return; }
    this[this.tab + 'Page'](sec); sec.scrollTop = top; this.fresh = false; if (this.sel && this.tab === 'biz') { sec.querySelector(`[data-id="${this.sel}"]`)?.scrollIntoView({ block: 'nearest' }); this.sel = null; }
  }
  act(a, b) { G.gp.save(); this.send({ b: 'biz', a, id: b.id }); }
  bizPage(sec) {
    const q = G.player, far = (b) => Math.hypot(b.x - q.x, b.z - q.z), my = this.list.filter((b) => b.mine), rest = this.list.filter((b) => !b.mine).sort((a, b) => far(a) - far(b)), btn = (name, cls, fn, off) => { const e = el('bz-btn ' + cls, name, 'button'); e.disabled = !!off; e.onclick = () => { sfx.click(); fn(); }; return e; };
    const gps = (b) => btn('На карте', 'dim', () => { G.waypoint = { x: b.x, z: b.z }; notify(`GPS: ${this.where(b)}`, 'ok'); this.close(); });
    for (const b of my) {
      const c = el('bz own', `<header>${svg(I[b.t])}<h3>${esc(this.where(b))}<small>Уровень ${b.lv} из 3 · ${fmtMoney(b.hour)} в час · налог ${fmtMoney(b.taxHour)}/ч</small></h3></header><div class="bz-cash"><b>${fmtMoney(b.cash)}</b><span>в кассе</span></div><div class="bz-bar${b.stock < 2 ? ' low' : ''}"><i style="width:${Math.min(100, (b.stock / b.max) * 100)}%"></i><span>Товар: ${hours(b.stock)}${b.stock <= 0 ? ' — дохода нет' : ` из ${b.max} ч`}</span></div>`); c.dataset.id = b.id;
      if (b.tax > 0) c.append(el('bz-note', `Налог: долг ${fmtMoney(b.tax)} из ${fmtMoney(b.taxMax)} · выше потолка бизнес конфискует государство`));
      const f = el('bz-acts'); f.append(btn('Забрать доход', '', () => this.act('take', b), b.cash < 1), ...(b.tax > 0 ? [btn('Оплатить налог', 'dim', () => this.act('taxpay', b))] : []), btn(b.fill > 0 ? `Завезти товар · ${fmtMoney(b.fill)}` : 'Склад полон', '', () => this.act('stock', b), b.fill < 1), btn(b.up ? `Улучшить · ${fmtMoney(b.up)}` : 'Улучшен до предела', 'gold', () => confirmBox('Улучшение', `${this.where(b)}: уровень ${b.lv + 1} за ${fmtMoney(b.up)}.\nДоход вырастет с ${fmtMoney(b.hour)} до ${fmtMoney(b.next)} в час, склад станет больше.`, 'Улучшить', 'Отмена').then((ok) => ok && this.act('up', b)), !b.up), gps(b),
        btn('Продать', 'dim', () => confirmBox('Продажа бизнеса', `${this.where(b)}\nГосударство заплатит ${fmtMoney(b.back)} и отдаст то, что лежит в кассе.`, 'Продать', 'Отмена').then((ok) => ok && this.act('sell', b)))); c.append(f); sec.append(c);
    }
    sec.append(el('bz-note', my.length ? `У вас ${my.length} из ${this.max} бизнесов. Доход идёт и когда вы не в игре, пока на складе есть товар. Ещё вы получаете десятую часть того, что тратят у вас другие игроки. Если не заходить месяц, бизнес уйдёт с торгов.` : 'Купите точку: она приносит деньги каждый час, даже когда вы не в игре, пока на складе есть товар. Ещё владелец получает десятую часть того, что тратят у него другие игроки. Оформить покупку можно у входа.', 'p'));
    for (const b of rest) {
      const d = far(b), here = d < 60, c = el('bz' + (b.o ? ' busy' : ''), `<header>${svg(I[b.t])}<h3>${esc(this.where(b))}<small>${b.o ? `Владелец: ${esc(b.o)}` : `Свободен · ${d < 1000 ? Math.round(d) + ' м' : (d / 1000).toFixed(1).replace('.', ',') + ' км'}`}</small></h3></header><div class="bz-sum"><span><b>${fmtMoney(b.price)}</b>цена</span><span><b>${fmtMoney(b.hour)}</b>доход в час</span></div>`); c.dataset.id = b.id;
      const f = el('bz-acts'); if (!b.o && here) f.append(btn('Купить', '', () => confirmBox('Покупка бизнеса', `${this.where(b)}\nЦена: ${fmtMoney(b.price)}, доход: ${fmtMoney(b.hour)} в час.\nТовар на первые 4 часа уже на складе.`, 'Купить', 'Отмена').then((ok) => ok && this.act('buy', b)))); f.append(gps(b)); c.append(f); sec.append(c);
    }
  }
  achPage(sec) {
    const n = this.ach.filter((a) => a.at).length; sec.append(el('bz-note', `Открыто ${n} из ${this.ach.length}. Награда приходит сама: монеты VC и деньги на счёт.`, 'p')); const f = (v) => Number(v).toLocaleString('ru-RU');
    for (const a of [...this.ach].sort((x, y) => !!x.at - !!y.at || y.n / y.need - x.n / x.need)) sec.append(el('ba' + (a.at ? ' got' : ''), `${svg(a.at ? 'M5 12.5l4.5 4.5L19 7.5' : I.ach)}<div><h3>${esc(a.name)}</h3><p>${esc(a.d)}</p><div class="bz-bar"><i style="width:${Math.min(100, (a.n / a.need) * 100)}%"></i><span>${a.at ? 'Получено ' + new Date(a.at).toLocaleDateString('ru-RU') : `${f(a.n)} / ${f(a.need)}`}</span></div></div><em>+${a.vc} VC${a.money ? `<small>${fmtMoney(a.money)}</small>` : ''}</em>`));
  }
  topPage(sec) {
    const bar = el('bt-tabs'); for (const [k, v] of Object.entries(this.tops)) { const b = el(k === this.top ? 'on' : '', esc(v.name), 'button'); b.onclick = () => { sfx.click(); this.top = k; this.draw(); }; bar.append(b); } sec.append(bar); const l = this.tops[this.top]?.list || [], me = low(G.profile.name), box = el('bt-list');
    l.forEach((r, i) => box.append(el('bt' + (i < 3 ? ' p' + (i + 1) : '') + (low(r.n) === me ? ' me' : ''), `<b>${i + 1}</b><span>${esc(r.n)}${r.l ? `<i class="v${r.l}">VIP</i>` : ''}</span><em>${(TOP[this.top] || String)(r.v)}</em>`))); if (!l.length) box.append(el('bz-note', 'Пока никого. Станьте первым!', 'p')); else if (!l.some((r) => low(r.n) === me)) box.append(el('bz-note', 'В двадцатке вас пока нет.', 'p')); sec.append(box);
  }
}
export const city = (G.biz = new City());
