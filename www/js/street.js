// Жизнь на улице для новичка-бомжа: попрошайничество с табличкой, поиск бутылок в мусорках, лагерь бездомных.
import { G, rand, randi, pick, fmtMoney } from './state.js';
import { track } from './daily.js';
import { notify } from './ui.js';
import { chat } from './chat.js';
import { sfx } from './audio.js';
import { isLaw } from './factions.js';

const GIVE_LINES = ['Держи, бедолага', 'На, купи себе поесть', 'Удачи тебе', 'Иди работать!', 'Только не на выпивку', 'Держись, брат'];
const REFUSE_LINES = ['Нет мелочи', 'Работать иди', 'Отстань', 'Сам без денег'];

export class Street {
  constructor(gp) {
    this.gp = gp;
    this.begging = false;
    this.begT = 0;
    this.given = new Map(); // ped -> время, когда снова может подать
    this.searchCd = 0;
    this.searchT = 0;
    this.campCd = 0;
    G.player.onStopEmote = () => { if (this.begging) this.stopBeg(true); };
  }

  get p() { return G.profile; }

  beg() {
    const pl = G.player;
    if (this.begging) { this.stopBeg(); return; }
    if (pl.vehicle) { notify('Выйдите из транспорта', 'err'); return; }
    if (isLaw(this.p.faction)) { notify('Сотруднику полиции не подобает', 'err'); return; }
    this.begging = true;
    this.begT = 0;
    pl.anim = 'beg';
    pl.setProp?.('sign');
    chat.me(this.p.name, 'достал картонную табличку «ПОМОГИТЕ НА ЕДУ» и начал просить милостыню');
    notify('Вы просите милостыню. Прохожие иногда подают. Двиньтесь, чтобы прекратить', 'info', 4000);
  }

  stopBeg(silent) {
    this.begging = false;
    const pl = G.player;
    if (pl.anim === 'beg') pl.anim = 'walk';
    pl.setProp?.(null);
    if (!silent) chat.me(this.p.name, 'убрал табличку');
  }

  update(dt) {
    this.searchCd -= dt;
    this.campCd -= dt;
    if (this.searchT > 0) {
      this.searchT -= dt;
      if (this.searchT <= 0) this.finishSearch();
    }
    if (!this.begging) return;
    const pl = G.player;
    if (pl.anim !== 'beg' || pl.vehicle || this.gp.dead || this.gp.arrested) { this.stopBeg(true); return; }
    this.begT -= dt;
    if (this.begT > 0) return;
    this.begT = rand(2.5, 4.5);
    const now = performance.now() / 1000;
    const nearby = G.peds.filter((q) => (q.kind === 'npc' || q.kind === 'bot') && !q.beggar && !(q.down > 0) && !(q.flee > 0) && Math.hypot(q.x - pl.x, q.z - pl.z) < 9 && (this.given.get(q) || 0) < now);
    if (!nearby.length) {
      // онлайн NPC нет — изредка подают «прохожие» за кадром
      if (G.online && Math.random() < 0.3) {
        const sum = randi(1, 6);
        this.p.cash += sum; sfx.money();
        chat.money(`Прохожий бросил вам ${fmtMoney(sum)}`);
        this.p.begTotal = (this.p.begTotal || 0) + sum;
      }
      return;
    }
    const q = pick(nearby);
    this.given.set(q, now + 90);
    // ночью и в лохмотьях подают охотнее
    const bum = G.profile.skin === 0 || /Бомж|Бездом/.test(G.player.h?.skin?.name || '');
    const chance = (bum ? 0.45 : 0.2) + (G.time < 360 || G.time > 1260 ? 0.05 : 0);
    if (Math.random() < chance) {
      const sum = Math.random() < 0.1 ? randi(10, 15) : randi(1, 7);
      this.p.cash += sum;
      sfx.money();
      q.ry = Math.atan2(pl.x - q.x, pl.z - q.z);
      if (q.kind === 'bot') chat.say(q.name, q.id, pick(GIVE_LINES), q);
      chat.money(`${q.kind === 'bot' ? q.name : 'Прохожий'} бросил вам ${fmtMoney(sum)}`);
      this.p.begTotal = (this.p.begTotal || 0) + sum;
    } else if (q.kind === 'bot' && Math.random() < 0.4) chat.say(q.name, q.id, pick(REFUSE_LINES), q);
  }

  // Порыться в мусорке
  search() {
    const pl = G.player;
    if (pl.vehicle) { notify('Выйдите из транспорта', 'err'); return; }
    if (this.searchT > 0) return;
    if (this.searchCd > 0) { notify(`Здесь уже всё обшарено. Подождите ${Math.ceil(this.searchCd)} сек.`, 'err'); return; }
    const bins = G.world.trashBins;
    if (bins && bins.length) {
      const near = bins.some((b) => Math.hypot(b.x - pl.x, b.z - pl.z) < 3);
      if (!near) { notify('Рядом нет мусорного бака. Ищите их на тротуарах', 'err'); return; }
    } else if (G.world.isOnRoad?.(pl.x, pl.z)) { notify('Мусорки стоят на тротуарах', 'err'); return; }
    if (this.begging) this.stopBeg(true);
    this.searchT = 3;
    pl.busy = 3;
    pl.anim = 'mine';
    chat.me(this.p.name, 'роется в мусорном баке');
  }

  finishSearch() {
    const pl = G.player, p = this.p;
    pl.anim = 'walk';
    this.searchCd = 20;
    p.inv.bottle = p.inv.bottle || 0;
    const r = Math.random();
    if (r < 0.55) { const n = randi(1, 3); p.inv.bottle += n; notify(`Найдено бутылок: ${n} (сдать — магазин 24/7)`, 'ok'); }
    else if (r < 0.7) { const s = randi(1, 6); p.cash += s; sfx.money(); notify(`Вы нашли ${fmtMoney(s)}`, 'ok'); }
    else if (r < 0.8) { p.inv.burger = (p.inv.burger || 0) + 1; notify('Вы нашли недоеденный бургер', 'ok'); }
    else if (r < 0.83) { p.inv.lockpick = (p.inv.lockpick || 0) + 1; notify('Вы нашли отмычку!', 'ok'); }
    else notify('Ничего полезного', 'info');
  }

  sellBottles() {
    const n = this.p.inv.bottle || 0;
    if (!n) { notify('У вас нет бутылок', 'err'); return; }
    this.p.inv.bottle = 0;
    this.gp.addMoney(n * 3, `за ${n} бут.`);
  }

  // Лагерь бездомных: бесплатный суп и ночлег
  camp() {
    if (this.campCd > 0) { notify(`Суп ещё не сварили. Приходите через ${Math.ceil(this.campCd)} сек.`, 'err'); return; }
    this.campCd = 180;
    const p = this.p;
    p.hunger = Math.min(100, p.hunger + 40);
    p.health = Math.min(100, p.health + 20);
    sfx.eat();
    track('eat');
    chat.me(p.name, 'получил тарелку горячего супа у костра');
    chat.addLine('Волонтёр: «Ешь, не стесняйся. Работу найдёшь в мэрии — центр занятости»', '#ffffff');
  }

  commands() {
    return {
      beg: () => this.beg(),
      search: () => this.search(),
    };
  }
}
