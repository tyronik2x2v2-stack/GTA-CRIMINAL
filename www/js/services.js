// Услуги между игроками — то, ради чего и существует RolePlay: один игрок оказывает услугу другому,
// называет цену, второй соглашается, деньги переходят с рук на руки. Всё, что касается денег и наград,
// решает сервер (case 'svc' в server/server.js), клиент только показывает окно и применяет результат.
//
// Команды: /repair [id] [цена] — механик чинит машину, /treat [id] [цена] — медик лечит,
// /defend [id] [цена] — адвокат добивается снижения штрафа. Лицензии: механик — в тюнинге, адвокат — в мэрии.
import { G, fmtMoney, clamp } from './state.js';
import { notify, dialog, msgBox, confirmBox } from './ui.js';
import { chat } from './chat.js';
import { sfx } from './audio.js';
import { isLaw } from './factions.js';

const C_SVC = '#8ce99a';
export const SERVICES = {
  repair: { name: 'Починка машины', who: 'Автомеханик', lic: 'mech', menu: 'Починить машину игрока' },
  treat: { name: 'Лечение', who: 'Медик', faction: 'medic', menu: 'Вылечить игрока' },
  defend: { name: 'Защита в суде', who: 'Адвокат', lic: 'law', menu: 'Снизить штраф игроку' },
};
const MIN = 50, MAX = 20000;

export class Services {
  constructor(gp) {
    this.gp = gp;
    G.svc = this;
    this.wait = null; // предложение, которое мы отправили и ждём ответа
  }
  get p() { return G.profile; }
  get pl() { return G.player; }

  // есть ли у игрока право оказывать услугу
  can(k) {
    const s = SERVICES[k];
    if (!s) return false;
    if (s.faction) return this.p.faction === s.faction;
    return !!this.p.licenses?.[s.lic];
  }
  needLic(k) {
    const s = SERVICES[k];
    if (this.can(k)) return true;
    notify(s.faction ? `Услугу «${s.name}» оказывают только медики (больница)` : `Нужна лицензия: ${s.who.toLowerCase()} — её можно купить`, 'err', 4000);
    return false;
  }

  // ---------- предложить услугу ----------
  offer(k, arg) {
    const s = SERVICES[k];
    if (!s || !this.needLic(k)) return;
    const parts = String(arg || '').split(' ').filter(Boolean);
    const id = Number(parts[0]);
    const sum = clamp(Math.floor(Number(parts[1]) || 0), 0, MAX);
    if (!(id > 0)) { chat.info(`Используйте: /${k === 'repair' ? 'repair' : k === 'treat' ? 'treat' : 'defend'} [id] [цена $${MIN}-${MAX}]`); return; }
    if (sum < MIN) { notify(`Назовите цену: от $${MIN} до $${MAX}`, 'err'); return; }
    if (G.net?.offline()) return;
    if (this.p.cash + this.p.bank < sum && false) return;
    const t = [...G.remotes.values()].find((x) => x.id === id);
    if (!t) { notify('Игрок не найден — посмотрите его ID в /online', 'err'); return; }
    if (Math.hypot(t.x - this.pl.x, t.z - this.pl.z) > 12) { notify('Подойдите к игроку ближе (12 м)', 'err'); return; }
    if (k === 'defend' && !(t.w > 0) && !(t.fines > 0)) { notify('У этого игрока нет штрафов', 'info'); return; }
    this.wait = { k, id, sum, at: Date.now() };
    G.net.send({ t: 'svc', to: id, k, sum });
    chat.info(`Вы предложили ${t.name}: «${s.name}» за ${fmtMoney(sum)}. Ждём ответа…`);
    setTimeout(() => { if (this.wait && Date.now() - this.wait.at > 29000) { this.wait = null; notify('Игрок не ответил на ваше предложение', 'info'); } }, 30000);
  }

  // ---------- нам предложили услугу ----------
  async asked(m) {
    const s = SERVICES[m.k];
    if (!s) return;
    const sum = clamp(Math.floor(m.sum) || 0, 0, MAX);
    const ok = await confirmBox(`${s.who}: ${m.name}`,
      `${m.name.replace('_', ' ')} предлагает услугу «${s.name}» за ${fmtMoney(sum)}.\\n\\n` +
      (m.k === 'repair' ? 'Ваша машина будет починена до конца.' : m.k === 'treat' ? 'Здоровье будет восстановлено полностью.' : 'Ваши неоплаченные штрафы станут вдвое меньше.') +
      `\\n\\nСогласиться?`, 'Согласен', 'Отказаться');
    if (!G.net?.connected) { notify('Нет связи с сервером', 'err'); return; }
    if (ok && this.p.cash < sum) { notify(`У вас нет ${fmtMoney(sum)} наличными`, 'err'); G.net.send({ t: 'svca', to: m.from, ok: false, k: m.k }); return; }
    G.net.send({ t: 'svca', to: m.from, ok, k: m.k });
  }

  // ---------- сервер подтвердил сделку ----------
  done(m) {
    const s = SERVICES[m.k];
    if (!s) return;
    const sum = Math.floor(m.sum) || 0;
    this.wait = null;
    if (m.role === 'seller') {
      this.p.cash += sum;
      sfx.money();
      chat.addLine(`[Услуга] ${s.name} для ${m.name}: +${fmtMoney(sum)}`, C_SVC);
      notify(`${m.name} согласился. Вы получили ${fmtMoney(sum)}`, 'ok');
      this.gp.addJobXp?.(1);
    } else {
      this.p.cash -= sum;
      sfx.money();
      chat.addLine(`[Услуга] ${m.name} оказал вам услугу «${s.name}» за ${fmtMoney(sum)}`, C_SVC);
      if (m.k === 'repair') {
        const v = this.pl.vehicle || G.vehicles.find((x) => x.owner === this.p.name && Math.hypot(x.x - this.pl.x, x.z - this.pl.z) < 8);
        if (v) { v.hp = 1000; notify('Машина починена', 'ok'); } else notify('Машины рядом нет — починка не пригодилась', 'info');
      } else if (m.k === 'treat') {
        this.p.health = 100; if (this.gp.dead) this.gp.dead = 0;
        notify('Вас подлечили: здоровье полное', 'ok');
      } else if (m.k === 'defend') {
        this.halveFines();
        notify('Адвокат добился снижения штрафов вдвое', 'ok');
      }
    }
    chat.me(this.p.name, m.k === 'repair' ? 'договорился о починке машины' : m.k === 'treat' ? 'принял медицинскую помощь' : 'воспользовался услугами адвоката');
    this.gp.save();
  }
  refused(m) {
    this.wait = null;
    notify(m.name ? `${m.name} отказался от вашей услуги` : 'Игрок отказался', 'info');
  }
  halveFines() {
    const list = this.p.fines || [];
    for (const f of list) if (f.sum > 0) { f.was = f.was || f.sum; f.sum = Math.max(50, Math.round(f.sum / 2)); }
  }

  // ---------- меню: «Кому оказать услугу» рядом стоящему игроку ----------
  menu() {
    const near = [...G.remotes.values()]
      .map((r) => ({ r, d: Math.hypot(r.x - this.pl.x, r.z - this.pl.z) }))
      .filter((x) => x.d < 12).sort((a, b) => a.d - b.d);
    if (!near.length) { notify('Рядом нет других игроков', 'info'); return; }
    const kinds = Object.keys(SERVICES).filter((k) => this.can(k));
    if (!kinds.length) { notify('У вас нет лицензии на услуги. Автомеханик — в тюнинге, адвокат — в мэрии', 'err', 4500); return; }
    dialog({ title: 'Оказать услугу', items: kinds.map((k) => ({ label: SERVICES[k].menu })) }).then((r1) => {
      if (!r1.ok) return;
      const k = kinds[r1.index];
      dialog({ title: 'Кому', items: near.map((x) => ({ label: `${x.r.name.replace('_', ' ')} [${x.r.id}]`, right: `${Math.round(x.d)} м` })) }).then((r2) => {
        if (!r2.ok) return;
        const t = near[r2.index].r;
        dialog({ title: 'Цена', text: `Сколько стоит услуга «${SERVICES[k].name}»?`, input: { value: '500', type: 'number' }, ok: 'Предложить' }).then((r3) => {
          if (!r3.ok) return;
          this.offer(k, `${t.id} ${Math.floor(Number(r3.value) || 0)}`);
        });
      });
    });
  }
  commands() {
    return {
      repair: (a) => this.offer('repair', a),
      починить: (a) => this.offer('repair', a),
      treat: (a) => this.offer('treat', a),
      defend: (a) => this.offer('defend', a),
      услуга: () => this.menu(),
      services: () => this.menu(),
    };
  }
}
export const services = (gp) => new Services(gp);
