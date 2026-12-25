// Наставники: вкладка в окне «Друзья». Кто кому помогает, сколько минут вместе и что выдать, решает сервер (server/mentors.js).
import { G } from './state.js';
import { el, esc } from './podium.js';
import { tile, btn, ic } from './store.js';
import { banner } from './hud.js';
import { notify, confirmBox, dialog } from './ui.js';
import { chat } from './chat.js';
import { sfx } from './audio.js';

export const CAP = 'M2.5 9.5L12 5l9.5 4.5L12 14zM6.5 11.6V16c1.6 1.5 3.4 2.2 5.5 2.2s3.9-.7 5.5-2.2v-4.4M21.5 9.5v5', MAN = 'M12 4.5a3.5 3.5 0 1 0 .01 0M5 20c.4-4.3 3-6.5 7-6.5s6.6 2.2 7 6.5', STAR = 'M12 3l2.6 5.6 6 .7-4.4 4.1 1.2 6-5.4-3-5.4 3 1.2-6L3.4 9.3l6-.7z';
const say = (t) => chat.sys('[Наставник] ' + t), GOALS = [[3, 'VIP Silver на 7 дней'], [10, '1 000 VC']], NEED = 20;
const bar = (v) => `<span class="ny-bar"><i style="width:${Math.min(1, v) * 100}%"></i></span>`;

class Mentors {
  s = null;
  set(s) { // при входе
    this.s = s || null; if (!s) return; for (const t of s.news || []) say(t); clearTimeout(this.tipT);
    this.tipT = setTimeout(() => { const q = this.s; if (q?.role === 'pupil' && !q.by && !q.want) chat.info('[Наставник] Нужна помощь? Опытный игрок всё покажет, и вы оба получите награду. Телефон → Друзья → Наставник'); }, 90000);
    const n = s.list?.filter((x) => x.want).length; if (n) say(`Новички просят помощи: ${n}. Телефон → Друзья → Наставник`);
  }
  send(m) { if (!G.net?.connected) { notify('Нет связи с сервером', 'err'); return; } G.gp.save(); G.net.send({ t: 'mt', ...m }); }
  onNet(m) {
    if (m.err) { sfx.deny?.(); notify(m.err, 'err', 4200); return; } if (m.st) this.s = { ...m.st, news: undefined };
    if (m.a === 'got') { G.nb.gain(m); sfx.levelup(); banner('Наставник', m.text, 'lvl'); say(m.text); }
    if (m.a === 'offer') { sfx.open(); confirmBox('Наставник', `${m.n} предлагает помочь вам освоиться. За время рядом награду получают оба.`, 'Согласиться', 'Не сейчас').then((ok) => this.send({ a: ok ? 'yes' : 'no' })); return; }
    if (m.a === 'msg') { chat.addLine(m.me ? `[Вы → ${m.n}] ${m.x}` : `[${m.n} → вам] ${m.x}`, '#ffd43b'); if (!m.me) { sfx.checkpoint(); notify(`${m.n}: ${m.x}`, 'info', 5000); } return; }
    if (m.a === 'sent') { notify(`${m.n}: ждём ответа`, 'info', 3500); return; }
    if (m.a === 'where') { G.waypoint = { x: m.x, z: m.z }; G.pals.close(); notify(m.in ? `${m.n} сейчас в помещении` : `GPS: ${m.n}`, 'ok', 3500); return; }
    if (m.ask) { sfx.checkpoint(); notify(`${m.ask} просит помощи`, 'ok', 5000); say(`Новичок ${m.ask}[${m.id}] просит помощи. Телефон → Друзья → Наставник → «Помочь»`); }
    if (m.asked != null) { notify(m.asked ? 'Просьба отправлена наставникам' : 'Наставников сейчас нет в игре', m.asked ? 'ok' : 'info', 4000); if (!m.asked) say('Наставников сейчас нет в игре. Просьба действует 15 минут: её увидит тот, кто войдёт'); }
    if (m.new) { sfx.levelup(); banner('Новый ученик', m.new, 'lvl'); say(`${m.new} — ваш ученик. Будьте рядом: за каждые 10 минут $1 500 вам и $1 000 ему`); }
    if (m.mentor) { sfx.levelup(); banner('У вас есть наставник', m.mentor, 'lvl'); say(`${m.mentor} вам поможет. Будьте рядом: за каждые 10 минут $1 000 вам и $1 500 ему`); }
    if (m.left) { notify(`${m.left}: обучение прекращено`, 'info', 4000); say(`${m.left} больше не занимается с вами`); }
    G.pals.draw();
  }
  // меню взаимодействия: новичок рядом
  can(r) { return this.s?.role === 'mentor' && r?.nb && !this.s.l.some((x) => x.on === r.id); }
  take(id) { this.send({ a: 'take', id }); }
  async write(id) { const r = await dialog({ title: 'Сообщение', input: { placeholder: 'Что написать?', maxLength: 140 }, ok: 'Отправить', cancel: 'Отмена' }); if (r.ok && r.value?.trim()) this.send({ a: 'msg', id, x: r.value }); }
  tab(s, note) {
    const q = this.s; if (!q) { note('Наставники работают только на сервере.'); return; }
    const end = (t, f) => { const x = el('vs-acts vg-end'); x.append(btn(t, f, 'dim')); s.append(x); };
    if (q.role === 'pupil' && q.by) {
      note(`Ваш наставник — ${esc(q.by)}. ${q.on ? 'Он в игре.' : 'Сейчас его нет в игре.'} За каждые 10 минут рядом вам $1 000, ему $1 500 (до часа в день).`);
      const t = tile(ic(CAP, '#ffc53d'), 'Обучение', `3 уровень и ${NEED} минут вместе: вам $3 000 и 2 аптечки, ему $8 000 и 60 VC${bar(q.min / NEED)}`, btn('На карте', () => this.send({ a: 'where', id: q.on }), '', !q.on)); s.append(t, tile(ic(MAN, '#66d9e8'), q.by, `Вместе: ${q.min} мин, сегодня ${q.today}`, btn('Написать', () => this.write(q.on), '', !q.on)));
      end('Отказаться от наставника', () => confirmBox('Наставник', `Больше не заниматься с ${q.by}? Время вместе начнётся заново.`).then((ok) => ok && this.send({ a: 'quit' })));
    } else if (q.role === 'pupil') {
      note('Наставник — опытный игрок. Он покажет город и работу, подвезёт и ответит на вопросы. Награду получаете оба.');
      s.append(tile(ic(CAP, '#ffc53d'), 'Позвать наставника', q.want ? 'Просьба отправлена. Как только наставник ответит, вы увидите сообщение' : `Свободных наставников в игре: ${q.free}`, btn(q.want ? 'Ждём ответа' : 'Позвать', () => this.send({ a: 'ask' }), q.want ? '' : 'gold', !!q.want)));
      s.append(tile(ic(STAR, '#6df08a'), 'Что вы получите', 'За каждые 10 минут рядом $1 000, а на 3 уровне — $3 000 и 2 аптечки', btn('До 3 уровня', () => {}, '', true)));
    } else if (q.role === 'mentor') {
      note(`Помогайте новичкам: за каждые 10 минут рядом $1 500, а когда ученик дойдёт до 3 уровня — $8 000 и 60 VC. Учеников сразу — до 3. Выпущено: ${q.n}.`);
      for (const x of q.l) { const t = tile(ic(CAP, '#6df08a'), x.n, `${x.on ? `${x.lvl} уровень, в игре` : 'не в игре'}. Вместе: ${x.min} мин${bar(x.min / NEED)}`, btn('На карте', () => this.send({ a: 'where', id: x.on }), '', !x.on)); t.append(btn('Написать', () => this.write(x.on), 'dim', !x.on)); s.append(t); }
      for (const x of q.list) s.append(tile(ic(MAN, x.want ? '#ffc53d' : '#66d9e8'), x.n, `${x.lvl} уровень${x.want ? '. Просит помощи' : ', без наставника'}`, btn('Помочь', () => this.take(x.id), x.want ? 'gold' : '')));
      if (!q.list.length) note('Новичков без наставника сейчас нет в игре. Когда кто-то попросит помощи, вы увидите сообщение.');
      for (const [n, t] of GOALS) { const ok = q.n >= n; s.append(tile(ic(STAR, ok ? '#6df08a' : '#ffc53d'), `${n} учеников`.replace('3 учеников', '3 ученика'), esc(t) + bar(q.n / n), btn(ok ? 'Получено' : `${q.n} из ${n}`, () => {}, ok ? 'ok' : '', true))); }
      for (const x of q.l) end(`Отпустить ${x.n}`, () => confirmBox('Наставник', `Больше не заниматься с ${x.n}?`).then((ok) => ok && this.send({ a: 'drop', id: x.id })));
    } else note('Наставником можно стать с 4 уровня: помогайте новичкам, и за каждые 10 минут рядом вы получите $1 500.');
  }
}
export const mentors = G.mentor = new Mentors();
