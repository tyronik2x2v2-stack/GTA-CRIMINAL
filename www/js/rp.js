// «Полное RP»: шёпот, /todo, /n, рация департаментов, штрафы, лицензии, обыск и изъятие оружия,
// передача оружия, /time с анимацией. Онлайн всё идёт через сервер (act / chat с проверками).
import { openDocs, docData, packDoc } from './docs.js';
import { G, clamp, pick, randi, fmtMoney } from './state.js';
import { dialog, msgBox, confirmBox, notify } from './ui.js';
import { addFine, payFines, markAtm } from './fines.js';
import { chat } from './chat.js';
import { sfx } from './audio.js';
import { FACTIONS, isLaw } from './factions.js';
import { WEAPONS, WEAPON_ORDER } from './weapons.js';

const DEP = ['police', 'fbi', 'army', 'gov', 'medic', 'fire'];
const C_ME = '#c2a2da', C_DEP = '#ff8c42', C_W = '#d8d8d8';

export class RP {
  constructor(gp, net) {
    this.gp = gp;
    this.net = net;
    this.pending = null; // ожидаемый ответ на обыск
    G.rp = this;
  }

  get p() { return G.profile; }
  get pl() { return G.player; }
  get name() { return this.p.name; }
  dist(t) { return Math.hypot(t.x - this.pl.x, t.z - this.pl.z); }

  // игрок/бот по id или ближайший в радиусе
  target(arg, range = 4) {
    const id = Number(String(arg || '').split(' ')[0]);
    const all = [...G.remotes.values(), ...(G.ai?.bots || []), ...G.peds.filter((q) => q.kind !== 'npc' || !id)];
    if (id > 0) return all.find((b) => b.id === id && b.kind !== 'npc') || null;
    let best = null, bd = range;
    for (const b of all) { const d = this.dist(b); if (d < bd && b !== this.pl) { bd = d; best = b; } }
    return best;
  }
  needLaw() {
    if (!isLaw(this.p.faction)) { notify('Доступно только сотрудникам полиции и ФБР', 'err'); return false; }
    if (this.p.duty === false) { notify('Наденьте форму — вы не на службе', 'err'); return false; }
    return true;
  }
  me(text) { chat.me(this.name, text); G.net?.chat('me', text); }

  // ---------- чат ----------
  whisper(text) {
    if (!text) { chat.info('Используйте: /w [текст] — шёпот (слышно в 3 м)'); return; }
    chat.addLine(`${this.name}[${G.playerId}] шепчет: ${text}`, C_W);
    G.net?.chat('w', text);
    for (const b of G.ai?.bots || []) if (this.dist(b) < 3 && Math.random() < 0.5) setTimeout(() => chat.addLine(`${b.name}[${b.id}] шепчет: ${pick(['Понял', 'Тише ты', 'Ага', 'Не здесь'])}`, C_W), 1500);
  }
  todo(text) {
    const i = (text || '').indexOf('*');
    if (i < 1 || i === text.length - 1) { chat.info('Используйте: /todo [фраза]*[действие]  пример: /todo Всё под контролем*кивнув напарнику'); return; }
    const say = text.slice(0, i).trim(), act = text.slice(i + 1).trim();
    this.showTodo(this.name, say, act);
    G.net?.chat('todo', text);
  }
  showTodo(name, say, act) { chat.addLine(`«${say}», — сказал ${name.replace('_', ' ')}, ${act}`, C_ME); }
  dep(text) {
    const p = this.p;
    if (!DEP.includes(p.faction)) { notify('Рация департаментов — только для гос. организаций', 'err'); return; }
    if (!text) { chat.info('Используйте: /d [текст] — общая волна полиции, ФБР, армии, медиков, пожарных и правительства'); return; }
    chat.addLine(`[D] [${FACTIONS[p.faction].tag}] ${G.factions?.rankName() || ''} ${p.name}[${G.playerId}]: ${text}`, C_DEP);
    G.net?.chat('dep', `[${FACTIONS[p.faction].tag}] ${G.factions?.rankName() || ''}|${text}`);
  }
  onChat(m) {
    const r = G.remotes.get(m.id);
    if (m.k === 'w') {
      if (!r || this.dist(r) > 4) return;
      chat.addLine(`${m.name}[${m.id}] шепчет: ${m.text}`, C_W);
    } else if (m.k === 'todo') {
      if (r && this.dist(r) > 25) return;
      const i = m.text.indexOf('*');
      if (i > 0) this.showTodo(m.name, m.text.slice(0, i).trim(), m.text.slice(i + 1).trim());
    } else if (m.k === 'dep') {
      if (!DEP.includes(this.p.faction)) return;
      const [pre, ...rest] = m.text.split('|');
      chat.addLine(`[D] ${pre} ${m.name}[${m.id}]: ${rest.join('|')}`, C_DEP);
    }
  }

  // ---------- /time с анимацией ----------
  time() {
    const pl = this.pl;
    this.me('посмотрел на часы');
    if (!pl.vehicle && !this.gp.dead && pl.anim !== 'cuffed') pl.playOnce('watch', 2);
    const d = new Date();
    chat.sys(`Реальное время: ${d.toLocaleTimeString('ru-RU')} | Игровое: ${String(Math.floor(G.time / 60)).padStart(2, '0')}:${String(Math.floor(G.time % 60)).padStart(2, '0')}`);
  }

  // ---------- лицензии ----------
  licText() {
    const L = this.p.licenses || {};
    const svc = isLaw(this.p.faction) || this.p.faction === 'army' ? `\nСлужебное оружие: разрешено (${FACTIONS[this.p.faction].name})` : '';
    return `Владелец: ${this.name.replace('_', ' ')}\nВодительские права (кат. B): ${L.car ? 'есть' : 'нет'}\nЛицензия на оружие: ${L.gun ? 'есть' : 'нет'}${svc}`;
  }
  lic(arg) {
    if (!arg) { openDocs('lic'); return; } // права и лицензия теперь картинкой
    const t = this.target(arg, 6);
    if (!t || this.dist(t) > 6) { notify('Игрок не рядом', 'err'); return; }
    this.me(`показал лицензии ${t.name}`);
    if (t.kind === 'remote') G.net?.act(t.id, 'lic', 0, packDoc(docData()));
    else setTimeout(() => chat.say(t.name, t.id, pick(['Всё в порядке', 'Понял, спасибо']), t), 1000);
  }

  // ---------- штраф ----------
  fine(r) {
    if (!this.needLaw()) return;
    const id = Number(r[0]), sum = Math.floor(Number(r[1]));
    const reason = r.slice(2).join(' ').trim() || 'Нарушение ПДД';
    if (!(id > 0) || !(sum > 0)) { chat.info('Используйте: /fine [id] [сумма $50-10000] [причина]'); return; }
    if (sum < 50 || sum > 10000) { notify('Штраф от $50 до $10.000', 'err'); return; }
    const t = this.target(id);
    if (!t || this.dist(t) > 8) { notify('Нарушитель должен быть рядом (8 м)', 'err'); return; }
    if (Date.now() < (this.fineCd || 0)) { notify('Подождите перед следующим штрафом', 'err'); return; }
    this.fineCd = Date.now() + 8000;
    this.me(`выписал штраф ${t.name} на ${fmtMoney(sum)}. Причина: ${reason}`);
    G.gp.save();
    if (t.kind === 'remote') { G.net?.act(t.id, 'fine', sum, reason); notify(`${t.name} может оплатить сейчас или в банкомате`, 'info', 3000); return; }
    // бот платит или оставляет штраф себе в список (оплатит позже — премия придёт тогда)
    setTimeout(() => {
      if (Math.random() < 0.8) {
        chat.say(t.name, t.id, pick(['Ладно, оплачу', 'Эх... держите', 'Понял, больше не буду']), t);
        this.finePaid(t.name, sum);
      } else {
        chat.say(t.name, t.id, pick(['Заплачу в банкомате позже', 'Придётся к банкомату сходить...']), t);
        notify(`${t.name} оплатит штраф в банкомате`, 'info', 2500);
      }
    }, 1500);
  }
  finePaid(name, sum) {
    const bonus = Math.max(10, Math.floor(sum * 0.1));
    chat.addLine(`[Штраф] ${name} оплатил штраф ${fmtMoney(sum)} в казну штата`, '#8ce99a');
    this.gp.addMoney(bonus, 'премия за штраф');
    G.factions?.addFexp?.(1);
  }

  // ---------- обыск ----------
  frisk(arg) {
    if (!this.needLaw()) return;
    const t = this.target(arg, 3);
    if (!t || this.dist(t) > 3) { notify('Подойдите ближе (3 м) или укажите ID: /frisk [id]', 'err'); return; }
    if (t.kind === 'cop') { notify('Это ваш коллега', 'err'); return; }
    this.me(`обыскал ${t.name || 'гражданина'}`);
    if (t.kind === 'remote') {
      this.pending = { id: t.id, until: Date.now() + 15000 };
      G.net?.act(t.id, 'frisk', 0);
      notify('Ожидаем результат обыска...', 'info', 1500);
      return;
    }
    // NPC/бот: иногда носит нелегальное оружие
    if (t.gunHidden === undefined) t.gunHidden = Math.random() < (t.kind === 'gang' ? 0.8 : 0.3) ? pick(['pistol', 'bat', 'smg', 'pistol']) : null;
    const found = t.gunHidden ? [t.gunHidden] : [];
    this.showFrisk(t, found.map((k) => ({ k, n: WEAPONS[k].type === 'gun' ? randi(6, 30) : 1, legal: false })), { gun: false });
  }
  // ответ игрока: что у него при себе (заполняет клиент обыскиваемого)
  friskPayload() {
    const w = G.weapons, p = this.p;
    const list = WEAPON_ORDER.filter((k) => w?.owns(k)).map((k) => `${k}:${p.weapons[k]}:${w.legal(k) ? 1 : 0}`);
    return JSON.stringify({ l: list, gun: !!p.licenses?.gun, cash: p.cash, lp: p.inv?.lockpick || 0 });
  }
  showFrisk(t, items, lic) {
    const illegal = items.filter((x) => !x.legal);
    const lines = items.length ? items.map((x) => `• ${WEAPONS[x.k]?.name || x.k}${WEAPONS[x.k]?.type === 'gun' ? ` (${x.n} пт.)` : ''} — ${x.legal ? 'законно' : 'БЕЗ ЛИЦЕНЗИИ'}`).join('\n') : 'Оружия не найдено.';
    const extra = lic.lp ? `\nОтмычки: ${lic.lp}` : '';
    const text = `Обыск: ${t.name}\nЛицензия на оружие: ${lic.gun ? 'есть' : 'нет'}\n\n${lines}${extra}`;
    if (!illegal.length) { msgBox('Результат обыска', text); return; }
    dialog({ title: 'Результат обыска', text: text + '\n\nНайдено нелегальное оружие!', items: [{ label: 'Изъять нелегальное оружие', color: '#ff8787' }, { label: 'Изъять и объявить в розыск (1★)', color: '#ffa94d' }], ok: 'Выполнить' }).then((r) => {
      if (!r.ok) return;
      this.takeGun(t, r.index === 1);
    });
  }
  takeGun(t, su = false) {
    if (!this.needLaw()) return;
    if (!t || this.dist(t) > 6) { notify('Нарушитель далеко', 'err'); return; }
    this.me(`изъял нелегальное оружие у ${t.name}`);
    if (t.kind === 'remote') {
      G.net?.act(t.id, 'takegun', 0);
      if (su) G.net?.act(t.id, 'su', 1, 'Незаконное ношение оружия');
    } else {
      t.gunHidden = null;
      if (su) { t.wanted = Math.max(t.wanted || 0, 1); t.crime = 'Незаконное ношение оружия'; }
    }
    this.gp.addMoney(randi(100, 250), 'за изъятие оружия');
    G.factions?.addFexp?.(1);
  }

  // ---------- оружие ----------
  seeWeapons(arg) {
    if (arg && isLaw(this.p.faction)) { this.frisk(arg); return; }
    const w = G.weapons, p = this.p;
    const own = WEAPON_ORDER.filter((k) => w?.owns(k));
    if (!own.length) { msgBox('Оружие', 'У вас нет оружия.\n\n• Организации: склад оружия в штабе (по рангу)\n• Гражданским: оружейный магазин (нужна лицензия — полиция или мэрия)'); return; }
    msgBox('Ваше оружие', own.map((k) => `${WEAPONS[k].icon} ${WEAPONS[k].name}${WEAPONS[k].type === 'gun' ? ` — ${p.weapons[k]} патронов` : ''}${w.legal(k) ? '' : ' (без лицензии!)'}${p.wsel === k ? ' · в руках' : ''}`).join('\n') + `\n\nЛицензия на оружие: ${p.licenses?.gun ? 'есть' : 'нет'}\nВыбор оружия — кнопка с пистолетом или /gun`);
  }
  giveGun(arg) {
    const w = G.weapons, p = this.p;
    const t = this.target(arg, 3);
    if (!arg) { chat.info('Используйте: /givegun [id] — передать оружие игроку рядом'); return; }
    if (!t || this.dist(t) > 3 || t.kind === 'npc') { notify('Игрок должен быть рядом (3 м)', 'err'); return; }
    const own = WEAPON_ORDER.filter((k) => w?.owns(k) && k !== 'taser');
    if (!own.length) { notify('Вам нечего передать', 'err'); return; }
    if (this.gp.dead || this.gp.arrested || this.pl.anim === 'cuffed') return;
    dialog({ title: `Передать оружие: ${t.name}`, items: own.map((k) => ({ label: `${WEAPONS[k].icon} ${WEAPONS[k].name}`, right: WEAPONS[k].type === 'gun' ? `${p.weapons[k]} пт.` : '' })), ok: 'Передать' }).then((r) => {
      if (!r.ok || !this.target(t.id) || this.dist(t) > 4) return;
      const k = own[r.index];
      const n = p.weapons[k] || 1;
      if (t.kind === 'remote') G.net?.act(t.id, 'givegun', n, k);
      w.take(k);
      this.me(`передал ${WEAPONS[k].name.toLowerCase()} ${t.name}`);
      this.gp.save(); if (t.kind === 'remote') G.net?.resume.undo({ weapons: { [k]: n } });
      if (t.kind !== 'remote') setTimeout(() => chat.say(t.name, t.id, pick(['Благодарю', 'Пригодится', 'Спрятал']), t), 1200);
    });
  }

  // ---------- входящие действия от других игроков (net.js) ----------
  onAct(m, near) {
    const p = this.p;
    switch (m.a) {
      case 'lic':
        if (near < 10) msgBox(`Лицензии: ${m.name}`, String(m.text || '').slice(0, 400));
        return true;
      case 'fine': {
        if (!isLaw(m.f)) return true;
        const sum = clamp(Number(m.n) || 0, 0, 10000);
        const reason = String(m.text || 'Нарушение ПДД').slice(0, 80);
        if (sum < 50) return true;
        const f = addFine({ sum, reason, by: m.name, kind: 'police', officer: m.from });
        chat.addLine(`[Штраф] Офицер ${m.name} выписал вам штраф ${fmtMoney(sum)}. Причина: ${reason}`, '#ffa94d');
        this.gp.save();
        const line = { label: 'Оплатить сейчас', right: `💳 ${fmtMoney(p.bank)} · 💵 ${fmtMoney(p.cash)}` }, atm = { label: 'Оплатить в банкомате', right: 'метка на карте' };
        dialog({
          title: 'Штраф', text: `Офицер ${m.name} выписал вам штраф ${fmtMoney(sum)}.\nПричина: ${reason}`, items: [line, atm], ok: 'Выбрать', cancel: 'Позже',
        }).then((r) => {
          if (!r.ok) { notify(`Штраф ${fmtMoney(sum)} ждёт оплаты — в банкомате или в банке`, 'info', 3500); return; }
          if (r.index === 1) { markAtm('Оплата штрафа — '); return; }
          const from = p.cash >= sum ? 'cash' : p.bank >= sum ? 'bank' : p.cash + p.bank >= sum ? 'both' : null;
          if (!from) { notify('Недостаточно денег. Оплатить можно позже в банкомате', 'err', 3500); return; }
          let res;
          if (from === 'both') { const c = p.cash; p.cash = sum; res = payFines([f], 'cash'); p.cash = res.ok ? c - res.sum : c; } else res = payFines([f], from);
          if (!res.ok) { notify(res.err, 'err'); return; }
          chat.me(p.name, `оплатил штраф ${fmtMoney(sum)}`);
          notify(`Штраф оплачен: ${fmtMoney(sum)}`, 'ok');
          this.gp.save();
        });
        return true;
      }
      case 'finepaid':
        this.finePaid(m.name, clamp(Number(m.n) || 0, 0, 10000));
        return true;
      case 'frisk':
        if (!isLaw(m.f) || near > 8) return true;
        chat.addLine(`Офицер ${m.name} обыскивает вас`, '#ffa94d');
        G.net?.act(m.from, 'friskres', 0, this.friskPayload());
        return true;
      case 'friskres': {
        if (!this.pending || this.pending.id !== m.from || Date.now() > this.pending.until) return true;
        this.pending = null;
        let d = {};
        try { d = JSON.parse(m.text || '{}'); } catch { /* мусор */ }
        const items = (Array.isArray(d.l) ? d.l : []).slice(0, 10).map((s) => { const [k, n, lg] = String(s).split(':'); return { k, n: Number(n) || 0, legal: lg === '1' }; }).filter((x) => WEAPONS[x.k]);
        const t = G.remotes.get(m.from) || { name: m.name, id: m.from, kind: 'remote', x: this.pl.x, z: this.pl.z };
        this.showFrisk(t, items, { gun: !!d.gun, lp: Number(d.lp) || 0 });
        return true;
      }
      case 'takegun':
        if (isLaw(m.f) && near < 8) G.weapons?.confiscate(`Офицер ${m.name}`);
        return true;
      case 'givegun': {
        const k = String(m.text || '');
        const W = WEAPONS[k];
        if (!W || near > 6) return true;
        G.weapons?.give(k, W.type === 'gun' ? clamp(Number(m.n) || 0, 0, 999) : 1, true);
        chat.addLine(`${m.name}[${m.from}] передал вам: ${W.name}${W.type === 'gun' ? ` (${m.n} пт.)` : ''}`, '#51cf66');
        return true;
      }
    }
    return false;
  }

  commands() {
    const street = G.street?.commands?.() || {};
    return {
      time: () => this.time(),
      w: (a) => this.whisper(a),
      todo: (a) => this.todo(a),
      n: (a) => { if (!a) { chat.info('Используйте: /n [текст] — НонРП чат'); return; } chat.ooc(this.name, G.playerId, a); G.net?.chat('ooc', a); },
      d: (a) => this.dep(a),
      fine: (a, r) => this.fine(r),
      ticket: (a, r) => this.fine(r),
      lic: (a) => this.lic(a),
      licenses: (a) => this.lic(a),
      frisk: (a) => this.frisk(a),
      // /search [id] — обыск для полиции, без аргумента — мусорка
      search: (a) => (a && isLaw(this.p.faction) ? this.frisk(a) : street.search?.()),
      takegun: (a) => { const t = this.target(a, 3); if (!t) notify('Подойдите к нарушителю или укажите ID', 'err'); else this.takeGun(t); },
      seeweapons: (a) => this.seeWeapons(a),
      givegun: (a) => this.giveGun(a),
      rphelp: () => {
        chat.sys('————— RP-команды —————');
        chat.info('Чат: /me /do /try /todo фраза*действие /s крик /w шёпот /b или /n НонРП /time');
        chat.info('Документы: /pass [id] /lic [id] · Оружие: /gun /reload /seeweapons /givegun [id]');
        chat.info('Полиция: /su /cuff /uncuff /arrest /fine [id] [сумма] [причина] /frisk [id] /takegun [id] /m /d');
      },
    };
  }
}

