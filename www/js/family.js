// Семья: состав, общий счёт, склад и гараж. Всё хранит сервер (server/family.js), здесь — окно и общая машина игрока.
import { G, fmtMoney } from './state.js';
import { el, esc } from './podium.js';
import { Wide, tile, btn, ic, sumField } from './store.js';
import { itemInfo } from './items.js';
import { TRADE, carName, carNote, carPic } from './market.js';
import { notify, confirmBox, dialog } from './ui.js';
import { chat } from './chat.js';
import { sfx } from './audio.js';
import { moneyWhy } from './hud.js';

const TABS = [['main', 'Семья', 'M4 11l8-7 8 7v9H4zM10 20v-5h4v5'], ['team', 'Состав', 'M8.5 5a3 3 0 1 0 .01 0M3 19c0-4 2-6 5.5-6s5.5 2 5.5 6M16.5 7a2.5 2.5 0 1 0 .01 0M16 13.5c3 0 5 1.500 5 5'], ['cars', 'Гараж', 'M3 16v-3.5l2-1 2-4.5h9l3 4.5 2 1V16zM7 16a1.7 1.7 0 1 0 .01 0M17 16a1.7 1.7 0 1 0 .01 0'], ['store', 'Склад', 'M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8']];
const low = (s) => String(s || '').toLowerCase(), FAR = 1e6, ago = (t) => { const m = Math.max(0, (Date.now() - t) / 6e4); return m < 1 ? 'сейчас' : m < 60 ? `${Math.floor(m)} мин назад` : m < 1440 ? `${Math.floor(m / 60)} ч назад` : `${Math.floor(m / 1440)} дн. назад`; };

class Family extends Wide {
  on = false; f = null; tab = 'main'; draft = { name: '', tag: '' }; sum = 0; n = 1;
  get has() { return this.on && !!G.net?.connected; }
  send(m) { if (!this.has) { notify('Семьи работают только на сервере', 'err'); return; } G.gp.save(); G.net.send({ t: 'fam', ...m }); }
  // welcome; после обрыва связи общая машина снова закрепляется за игроком
  set(on) { this.on = !!on; this.f = null; if (!this.on) return; const v = G.gp.ownedVeh; G.net.send({ t: 'fam', a: 'info' }); if (v?.rec?.fam) G.net.send({ t: 'fam', a: 'drive', id: v.rec.id - FAR, keep: 1 }); }
  mine(c) { return low(c.out) === low(G.profile.name); }
  onNet(m) {
    const p = G.profile, gp = G.gp;
    if (m.a === 'say') { chat.addLine(m.sys ? `[${m.tag}] ${m.text}` : `[${m.tag}] ${m.rank} ${m.name}[${m.id}]: ${m.text}`, m.color); return; }
    if (m.a === 'ask') { sfx.open(); confirmBox('Приглашение в семью', `${m.by} зовёт вас в семью «${m.name}».`, 'Вступить', 'Отказаться').then((ok) => ok && this.send({ a: 'join' })); return; }
    if (m.a === 'info') { this.f = m.fam; this.price = m.price; this.ranks = m.ranks; this.colors = m.colors; const v = gp.ownedVeh; if (v?.rec?.fam && !m.drive && !this.f?.cars.some((c) => c.id === v.rec.id - FAR && this.mine(c)) && Date.now() - (this.took || 0) > 3000) { if (G.player.vehicle === v) gp.exitVehicle(true); v.dispose(); gp.ownedVeh = null; notify('Общая машина вернулась в гараж семьи', 'info'); } }
    if (m.cash || m.bank) { moneyWhy('семья'); p.cash += m.cash || 0; p.bank += m.bank || 0; sfx.money(); } if (m.inv) for (const [k, n] of Object.entries(m.inv)) p.inv[k] = Math.max(0, (p.inv[k] || 0) + n); if (m.mycars) G.don.cars(m.mycars);
    if (m.err) { sfx.deny?.(); notify(m.err, 'err', 4200); } if (m.ok) { this.sum = 0; notify(m.ok, 'ok', 3600); } if (m.cash || m.bank || m.inv || m.mycars) gp.save();
    if (m.drive) { this.took = Date.now(); this.close(); gp.spawnOwnedCar(m.drive); return; } this.draw();
  }
  // свою машину вызвали вместо общей — общая свободна
  park(v) { if (v?.rec?.fam && this.has) G.net.send({ t: 'fam', a: 'park', id: v.rec.id - FAR, fuel: v.fuel }); }
  open(tab) { const gp = G.gp; if (!gp || gp.dead || G.duel?.active) return; if (this.root) { this.go(tab || this.tab); return; } this.begin('family', 'VX<i>СЕМЬЯ</i>', TABS, tab || this.tab); if (this.has) this.send({ a: 'info' }); }
  draw(top) {
    if (!this.root) return; const s = this.sec('goods vm vf-' + this.tab, top), note = (t) => s.append(el('bz-note', t, 'p')); this.root.querySelector('nav').classList.toggle('hidden', !this.f);
    if (!this.has) { note(G.net?.connected ? 'Этот сервер ещё не обновлён: семей на нём пока нет.' : 'Семьи работают только на сервере.'); return; } if (!this.price) { note('Загружаем…'); return; }
    if (!this.f) this.create(s); else this[this.tab](s, this.f, note); s.scrollTop = this.keep;
  }
  create(s) {
    const d = this.draft, box = el('vk'), inp = (ph, k, max) => { const e = el('', '', 'input'); e.placeholder = ph; e.maxLength = max; e.value = d[k]; e.oninput = () => { d[k] = e.value; }; return e; }, cs = el('vs-colors'); d.color ||= this.colors[0];
    for (const c of this.colors) { const b = el(c === d.color ? 'on' : '', '', 'button'); b.style.setProperty('--c', c); b.setAttribute('aria-label', 'Цвет'); b.onclick = () => { sfx.click(); d.color = c; cs.querySelector('.on')?.classList.remove('on'); b.classList.add('on'); }; cs.append(b); }
    const a = el('vs-acts'); a.append(btn(`Создать семью · ${fmtMoney(this.price)}`, async () => { if (d.name.trim().length < 3 || d.tag.trim().length < 2) { notify('Название от 3 букв, тег от 2 до 5 букв', 'err'); return; } if (await confirmBox('Новая семья', `Создать «${d.name.trim()}» [${d.tag.trim().toUpperCase()}] за ${fmtMoney(this.price)}?`, 'Создать', 'Отмена')) this.send({ a: 'new', name: d.name, tag: d.tag, color: d.color }); }));
    box.append(el('vm-l', 'Название'), inp('Например, Корлеоне', 'name', 24), el('vm-l', 'Тег над головой'), inp('2–5 букв', 'tag', 5), el('vm-l', 'Цвет'), cs, a); s.append(el('bz-note', 'Семья — это общий счёт, склад вещей, гараж на 12 машин и свой чат. Чтобы вступить в чужую, попросите главу или заместителя вас пригласить.', 'p'), box);
  }
  main(s, f) {
    const box = el('vk'), i = sumField('Сумма, $', this.sum, (n) => { this.sum = n; }), a = el('vs-acts'), go = (k) => () => { if (!(this.sum > 0)) { notify('Введите сумму', 'err'); return; } this.send({ a: k, sum: this.sum }); };
    const head = el('vk-card vf-head', `<small>[${esc(f.tag)}] · вы ${this.ranks[f.r].toLowerCase()}</small><b>${esc(f.name)}</b><p>Людей: ${f.members.length} из ${f.max}, в игре: ${f.members.filter((x) => x.on).length}. Чат семьи: /fam текст</p>`); head.style.setProperty('--fc', f.color);
    a.append(btn('Положить', go('put'), 'ok')); if (f.r >= 4) a.append(btn('Снять', go('get'))); box.append(i, el('vk-chips'), a); s.append(head, el('vk-card cash', `<small>Счёт семьи</small><b>${fmtMoney(f.bank)}</b><p>${f.r >= 4 ? 'Снимать могут глава и заместители' : 'Снимают только глава и заместители'}</p>`), box);
    for (const n of [1000, 10000, 50000]) { const b = el('', '+' + fmtMoney(n), 'button'); b.onclick = () => { sfx.click(); i.set((this.sum || 0) + n); }; box.querySelector('.vk-chips').append(b); }
    const log = el('vf-log', '<h3>Что происходило</h3>'); for (const x of f.log) log.append(el('', `<span>${esc(x.text)}</span><small>${ago(x.at)}</small>`, 'p')); s.append(log);
    const end = el('vs-acts vg-end'); end.append(f.r === 5 ? btn('Распустить семью', async () => { if (await confirmBox('Роспуск', `Распустить «${f.name}»? Деньги, вещи и машины семьи перейдут вам.`, 'Распустить', 'Отмена')) this.send({ a: 'end' }); }, 'off') : btn('Выйти из семьи', async () => { if (await confirmBox('Выход', `Выйти из семьи «${f.name}»?`, 'Выйти', 'Отмена')) this.send({ a: 'leave' }); }, 'off')); s.append(end);
  }
  team(s, f) {
    if (f.r >= 4) { const b = el('vs-acts vg-end'); b.append(btn('Пригласить игрока', () => this.invite(f))); s.append(b); }
    const l = el('bt-list'); for (const x of f.members) { const me = low(x.n) === low(G.profile.name), can = f.r >= 4 && x.r < f.r && !me, e = el('bt' + (me ? ' me' : '') + (can ? ' can' : ''), `<b class="${x.on ? 'on' : ''}">${x.r}</b><span>${esc(x.n)}</span><em>${this.ranks[x.r]}</em>`, can ? 'button' : 'div'); if (can) e.onclick = () => { sfx.click(); this.member(f, x); }; l.append(e); } s.append(l);
  }
  async invite() {
    const q = [...G.remotes.values()].filter((r) => !r.fm).map((r) => [r, Math.hypot(r.x - G.player.x, r.z - G.player.z)]).sort((a, b) => a[1] - b[1]).slice(0, 60); if (!q.length) { notify('Сейчас в игре нет игроков без семьи', 'info'); return; }
    const r = await dialog({ title: 'Кого пригласить', items: q.map(([p, d]) => ({ label: `${p.name} [${p.id}]`, right: d < 1000 ? `${Math.round(d)} м` : `${(d / 1000).toFixed(1)} км` })), ok: 'Пригласить' }); if (r.ok) this.send({ a: 'invite', id: q[r.index][0].id });
  }
  async member(f, x) {
    const acts = [1, 2, 3, 4].filter((n) => n < f.r && n !== x.r).map((n) => [`Ранг: ${this.ranks[n]}`, () => this.send({ a: 'rank', n: x.n, r: n })]); if (f.r === 5) acts.push(['Передать семью', async () => { if (await confirmBox('Новый глава', `Сделать главой ${x.n}? Вы станете заместителем.`, 'Передать', 'Отмена')) this.send({ a: 'give', n: x.n }); }]); acts.push(['Выгнать из семьи', async () => { if (await confirmBox('Выгнать', `Выгнать ${x.n}?`, 'Выгнать', 'Отмена')) this.send({ a: 'kick', n: x.n }); }]);
    const r = await dialog({ title: x.n, items: acts.map(([label]) => ({ label })) }); if (r.ok) acts[r.index][1]();
  }
  cars(s, f, note) {
    const p = G.profile, my = p.cars.filter((c) => c.id && !c.vc); note(`Машин: ${f.cars.length} из ${f.slots}. Ездить может любой из семьи, забрать себе — тот, кто поставил, глава или заместитель.`);
    for (const c of f.cars) { const busy = c.out && !this.mine(c), t = tile('<i class="im"></i>', carName(c), `${carNote(c)}<br>Поставил ${esc(c.by)}`, btn(busy ? 'Занята' : this.mine(c) ? 'Вызвать ещё раз' : 'Взять', () => this.send({ a: 'drive', id: c.id }), '', busy), c.out ? `Ездит ${esc(this.mine(c) ? 'вы' : c.out)}`.replace('Ездит вы', 'Вы на ней') : ''); if (f.r >= 4 || low(c.by) === low(p.name)) t.append(btn('Забрать себе', () => this.send({ a: 'carout', id: c.id }), 'off', busy)); s.append(t); this.lazy(t, carPic(c)); }
    s.append(el('bz-note', my.length ? 'Ваши машины. Номер и тюнинг сохранятся.' : 'Своих машин, которые можно поставить сюда, у вас нет.', 'p')); for (const c of my) { const t = tile('<i class="im"></i>', carName(c), carNote(c), btn('Поставить в общий', () => this.send({ a: 'carin', id: c.id }), 'ok', f.cars.length >= f.slots)); s.append(t); this.lazy(t, carPic(c)); }
  }
  store(s, f, note) {
    const p = G.profile, bar = el('bt-tabs vg-end'); note(f.r < 2 ? 'Класть может каждый, брать — с ранга «Свой».' : 'Выберите, сколько штук переносить, и нажмите на нужную вещь.'); for (const n of [1, 5, 10, 50]) { const b = el(n === this.n ? 'on' : '', `${n} шт.`, 'button'); b.onclick = () => { sfx.click(); this.n = n; this.draw(); }; bar.append(b); } s.append(bar);
    for (const k of TRADE) { const t = itemInfo(k), st = f.inv[k] || 0, my = p.inv[k] || 0, a = el('vs-acts'); if (!st && !my) continue; a.append(btn('Положить', () => this.send({ a: 'inp', it: k, n: Math.min(this.n, my) }), 'ok', !my), btn('Взять', () => this.send({ a: 'ing', it: k, n: Math.min(this.n, st) }), '', !st || f.r < 2)); s.append(tile(ic(t.d, t.c), t.name, `На складе <b>${st}</b> · у вас <b>${my}</b>`, a)); }
    if (!TRADE.some((k) => f.inv[k] || p.inv[k])) note('Склад пуст, и в инвентаре нет вещей, которые можно сюда положить.');
  }
}
export const family = (G.fam = new Family());
