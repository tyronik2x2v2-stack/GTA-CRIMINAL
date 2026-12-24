// Приведи друга: новичок называет ник того, кто его позвал. Когда он дойдёт до 3 уровня, награду получают оба.
// Кто кого позвал и что выдать, решает сервер (server/friends.js).
import { G } from './state.js';
import { el, esc } from './podium.js';
import { Wide, tile, btn, ic } from './store.js';
import { banner } from './hud.js';
import { notify } from './ui.js';
import { chat } from './chat.js';
import { sfx } from './audio.js';
import { CAP } from './mentors.js';

const PALS = 'M8.5 7.5a3 3 0 1 0 .01 0M16.5 9a2.4 2.4 0 1 0 .01 0M3 19.5c.3-4 2.6-6 5.5-6s5.2 2 5.5 6M14.5 14c3.2-.6 5.9 1.2 6.5 5', STAR = 'M12 3l2.6 5.6 6 .7-4.4 4.1 1.2 6-5.4-3-5.4 3 1.2-6L3.4 9.3l6-.7z';
const GOALS = [[3, 'VIP Silver на 7 дней'], [5, 'Рюкзак: +15 кг в инвентаре'], [10, 'Крылья ангела'], [20, '1 000 VC']], LINK = 'https://github.com/tyronik2x2v2-stack/Vexorium/releases/latest';
const word = (n) => (n % 10 === 1 && n % 100 !== 11 ? 'друг' : n % 10 > 1 && n % 10 < 5 && (n % 100 < 10 || n % 100 > 20) ? 'друга' : 'друзей');

class Pals extends Wide {
  tab = 'pals'; s = null; nick = '';
  set(s) { this.s = s || null; if (s?.news) for (const t of s.news) chat.sys('[Друзья] ' + t); if (s?.can && !s.by) setTimeout(() => { if (this.s?.can) chat.info('[Друзья] Вас позвал друг? Телефон → Друзья: впишите его ник и получите подарок'); }, 45000); this.draw(); }
  send(m) { if (!G.net?.connected) { notify('Нет связи с сервером', 'err'); return; } G.gp.save(); G.net.send({ t: 'fr', ...m }); }
  onNet(m) {
    if (m.err) { notify(m.err, 'err', 4500); return; } if (m.st) this.s = { ...m.st, news: undefined };
    if (m.a === 'got') { G.nb.gain(m); sfx.levelup(); banner('Друзья', m.text, 'lvl'); chat.sys('[Друзья] ' + m.text); }
    if (m.a === 'joined') { sfx.checkpoint(); notify(`${m.name} назвал вас своим другом`, 'ok', 4500); chat.sys(`[Друзья] ${m.name} пришёл по вашему приглашению. Помогите ему дойти до 3 уровня — награду получите оба`); }
    this.draw();
  }
  // приглашение: «Поделиться» телефона, буфер обмена или окно с текстом
  async share() {
    const text = `Играй со мной в Vexorium — RolePlay в мире GTA San Andreas.\nСкачать: ${LINK}\nВ игре: телефон → Друзья → впиши мой ник ${G.profile.name}, и мы оба получим подарки.`;
    try { if (navigator.share && matchMedia('(pointer: coarse)').matches) { await navigator.share({ text }); return; } } catch (e) { if (e?.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(text); notify('Приглашение скопировано: вставьте его в чат другу', 'ok', 4000); return; } catch { /* нет доступа к буферу */ }
    const t = document.createElement('textarea'); t.value = text; t.style.cssText = 'position:fixed;opacity:0'; document.body.append(t); t.select(); let ok = false; try { ok = document.execCommand('copy'); } catch { /* */ } t.remove(); notify(ok ? 'Приглашение скопировано: вставьте его в чат другу' : `Передайте другу свой ник: ${G.profile.name}`, ok ? 'ok' : 'info', 5000);
  }
  tabs() { return [['pals', 'Пригласить', PALS], ['mentor', 'Наставник', CAP]]; }
  open(tab) { const gp = G.gp; if (!gp || gp.dead || G.duel?.active) return; if (this.root) { this.close(); return; } this.begin('pals', 'ВМЕСТЕ<i>ВЕСЕЛЕЕ</i>', this.tabs(), tab || this.tab); if (this.s) { G.net.send({ t: 'fr', a: 'state' }); if (G.mentor.s) G.net.send({ t: 'mt', a: 'state' }); } }
  tab_mentor(s, note) { G.mentor.tab(s, note); }
  draw(top) { if (!this.root) return; const s = this.sec('goods nb', top), note = (t) => s.append(el('bz-note', t, 'p')); if (!this.s) note('Друзья работают только на сервере.'); else this['tab_' + this.tab](s, note); s.scrollTop = this.keep; }
  tab_pals(s, note) {
    const f = this.s; note(`Позовите друга. Когда он дойдёт до 3 уровня, вы получите $10 000 и 100 VC, а он — $5 000 и 50 VC. Ваш ник: ${G.profile.name}`);
    if (f.can) {
      const box = el('vk'), i = el('', '', 'input'), a = el('vs-acts'); i.placeholder = 'Ник друга, например Ivan_Petrov'; i.maxLength = 24; i.value = this.nick; i.oninput = () => { this.nick = i.value; }; a.append(btn('Подтвердить', () => { if (this.nick.trim().length < 3) { notify('Впишите ник друга', 'err'); return; } this.send({ a: 'name', n: this.nick }); }));
      box.append(el('vm-l', 'Вас кто-то позвал? Впишите его ник: сразу $1 000 и аптечка'), i, a); s.append(box);
    } else if (f.by) s.append(el('bz-note', f.done ? `Вас позвал ${esc(f.by)}. Награда за 3 уровень получена.` : `Вас позвал ${esc(f.by)}. Дойдите до 3 уровня: вам $5 000 и 50 VC, ему — $10 000 и 100 VC.`, 'p'));
    s.append(tile(ic(PALS, '#66d9e8'), 'Приглашение', 'Текст со ссылкой на игру и вашим ником', btn('Отправить другу', () => this.share(), 'gold')));
    for (const [n, t] of GOALS) { const ok = f.n >= n; s.append(tile(ic(STAR, ok ? '#6df08a' : '#ffc53d'), `${n} ${word(n)}`, `${esc(t)}<span class="ny-bar"><i style="width:${Math.min(1, f.n / n) * 100}%"></i></span>`, btn(ok ? 'Получено' : `${f.n} из ${n}`, () => {}, ok ? 'ok' : '', true))); }
    if (f.l.length) s.append(el('bz-note', 'Ваши друзья: ' + f.l.map(([n, ok]) => `${esc(n)} — ${ok ? '3 уровень есть' : 'ещё играет до 3 уровня'}`).join('; '), 'p'));
  }
}
export const pals = G.pals = new Pals();
