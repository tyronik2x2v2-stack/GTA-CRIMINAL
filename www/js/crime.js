// Преступность: уровень розыска (0–5 звёзд), драки, угоны, ограбления, взлом машин.
import { G, rand, randi, pick, fmtMoney, clamp } from './state.js';
import { dragOut } from './carentry.js';
import { $, notify } from './ui.js';
import { drawStars } from './hud.js';
import { chat } from './chat.js';
import { sfx } from './audio.js';
import { input } from './input.js';
import { isLaw } from './factions.js';
import { MELEE, swing, react, reaches } from './fight.js';

const STAR_FULL = '★', STAR_EMPTY = '☆';
// Каждая звезда розыска гаснет сама через 15 минут игры — даже если полиция вас так и не потеряла. Считается только
// время в игре: на паузе, в меню, пока вы погибли или арестованы, счётчик стоит.
export const STAR_DROP = 15 * 60;

export class Crime {
  constructor() {
    this.wanted = G.profile.wanted || 0;
    this.lostT = 0;        // сколько секунд полиция не видит игрока
    this.seen = false;
    this.robbery = null;   // { poi, t, total }
    this.robCooldown = {}; // poi index -> время окончания
    this.lockpick = null;
    this.witnessT = 0;
    this.lastCrime = '';
    this.starT = Number(G.profile.starT) || 0; // сколько игрок уже ходит в розыске с текущей звездой
    this.renderStars();
  }

  get p() { return G.profile; }

  // ---------- Розыск ----------
  commit(reason, stars = 1, opts = {}) {
    if (isLaw(this.p.faction) && opts.policeOk) return;
    const before = this.wanted;
    this.wanted = clamp(opts.set ? Math.max(this.wanted, stars) : this.wanted + stars, 0, 5);
    this.lostT = 0;
    if (this.wanted > before) this.starT = 0; // новая звезда — отсчёт пятнадцати минут заново
    this.p.starT = this.starT;
    this.lastCrime = reason;
    this.p.wanted = this.wanted;
    if (this.wanted > before) {
      chat.addLine(`[Розыск] Вы объявлены в розыск: ${reason}. Уровень розыска: ${STAR_FULL.repeat(this.wanted)}`, '#ff6b6b');
      notify(`Розыск ${STAR_FULL.repeat(this.wanted)} — ${reason}`, 'err', 3000);
      sfx.wanted?.();
      if (isLaw(G.profile.faction) && before === 0) chat.addLine('[R] Диспетчер: сотрудник полиции совершил преступление! Вас могут уволить.', '#8da2fb');
      G.factions?.onPlayerCrime?.(reason);
    }
    this.renderStars();
  }

  // Преступление с шансом свидетелей (если рядом нет полиции, кто-то может позвонить в 102)
  witnessed(reason, stars = 1, chance = 0.6) {
    if (G.police?.copNear(45)) { this.commit(reason, stars); return; }
    if (Math.random() < chance) {
      const delay = rand(2, 5) * 1000;
      setTimeout(() => {
        if (G.gp?.dead || G.gp?.arrested) return;
        chat.addLine('[102] Свидетель сообщил в полицию о преступлении: ' + reason, '#8da2fb');
        this.commit(reason, stars);
      }, delay);
    }
  }

  clear(silent = false) {
    const had = this.wanted > 0;
    this.wanted = 0;
    this.p.wanted = 0;
    this.lostT = 0;
    this.starT = 0;
    this.p.starT = 0;
    this.renderStars();
    if (had && !silent) { chat.addLine('[Розыск] Полиция потеряла вас из виду. Розыск снят.', '#8ce99a'); notify('Розыск снят', 'ok'); }
  }

  renderStars() {
    drawStars(this.wanted);
  }

  update(dt) {
    if (this.robbery) this.updateRobbery(dt);
    if (this.lockpick) this.updateLockpick(dt);
    if (!this.wanted) return;
    // звёзды гаснут, когда полиция не видит игрока
    this.seen = !!G.police?.copNear(50);
    const el = $('hud-wanted');
    if (this.seen || G.gp?.arrested) this.lostT = 0;
    else this.lostT += dt;
    el?.classList.toggle('blink', !this.seen);
    // звёзды гаснут, когда полиция потеряла игрока из виду (быстрее) — и сами по себе, по одной за 15 минут игры
    const playing = !G.paused && !G.gp?.dead && !G.gp?.arrested;
    if (playing) {
      this.starT += dt;
      this.p.starT = this.starT;
      if (this.starT >= STAR_DROP) { this.starT = 0; this.p.starT = 0; this.dropStar('прошло 15 минут игры'); return; }
    }
    const need = 18 + this.wanted * 7;
    if (this.lostT > need) { this.lostT = 0; this.dropStar('полиция потеряла вас'); }
  }

  // снять одну звезду розыска
  dropStar(why) {
    if (!this.wanted) return;
    this.wanted--;
    this.p.wanted = this.wanted;
    this.renderStars();
    if (!this.wanted) { this.clear(true); chat.addLine(`[Розыск] Розыск снят: ${why}.`, '#8ce99a'); notify('Розыск снят', 'ok'); sfx.checkpoint?.(); }
    else { chat.addLine(`[Розыск] Одна звезда снята: ${why}. Осталось: ${STAR_FULL.repeat(this.wanted)}`, '#8ce99a'); notify(`Уровень розыска снижен: ${STAR_FULL.repeat(this.wanted)} · ${why}`, 'info'); sfx.blip?.(); }
  }

  // сколько осталось до снятия следующей звезды, секунд
  get starLeft() { return Math.max(0, STAR_DROP - this.starT); }

  // ---------- Драка ----------
  punch() {
    const pl = G.player, gp = G.gp;
    if (G.duel?.active) { G.duel.fire(); return; }
    if (pl.vehicle || gp.dead || gp.arrested || pl.anim === 'cuffed' || pl.busy > 0 || pl.carry || pl.swim || pl.jumpY > 0 || pl.jump) return;
    const s = pl.sw;
    if (s?.react) return;
    // нажали во время удара — следующий удар серии начнётся на кадре продолжения
    if (s && !s.idle) { s.queued = (n) => this.strike(n); return; }
    this.strike(0);
  }

  // Один удар серии: урон наносится, когда кулак доходит до цели, а не в момент нажатия
  strike(step) {
    const pl = G.player, mw = G.weapons?.def?.type === 'melee' ? G.weapons.def : null; // дубинка / бита в руках
    const set = mw ? 'bat' : 'fist', S = MELEE[set], reach = mw ? mw.range : S.range;
    let best = null, bs = 1e9;
    const fx = Math.sin(pl.ry), fz = Math.cos(pl.ry);
    for (const q of [...G.peds, ...G.remotes.values()]) {
      if (q === pl || q.vehicle || q.down > 0 || (G.sameSpace && !G.sameSpace(q))) continue;
      const dx = q.x - pl.x, dz = q.z - pl.z, d = Math.hypot(dx, dz);
      if (d > reach + 0.6) continue; // шаг вперёд входит в удар
      const fwd = (dx * fx + dz * fz) / (d || 1);
      if (fwd < 0.2 && d > 0.8) continue;
      if (d - fwd < bs) { bs = d - fwd; best = q; }
    }
    const m = S.moves[step % 3];
    swing(pl, { set, step, run: pl.speed > 1, target: best, rate: mw ? clamp(m.chain / mw.cd, 1, 1.4) : 1, onHit: (hit) => this.land(best, hit, mw, reach) });
  }

  land(best, hit, mw, reach) {
    const pl = G.player;
    if (!reaches(pl, best, reach + 0.15) || G.gp.dead) return;
    const dmg = Math.round((mw ? rand(mw.dmg[0], mw.dmg[1]) : rand(24, 28)) * hit.dmg / (mw ? 0.95 : 1));
    if (best.kind === 'remote') {
      const why = G.nb?.cant(best); if (why) { notify(why, 'info', 2500); return; }
      G.net?.act(best.id, 'hit', Math.min(35, dmg));
      sfx.punch?.();
      react(best, hit.react, pl);
      return;
    }
    const wasDown = best.down > 0;
    G.ai.hitPed(best, dmg, pl, hit.react);
    if (!wasDown && best.down > 0 && best.name) chat.addLine(`${best.name} без сознания`, '#c2a2da');
    // преступление
    const police = isLaw(this.p.faction);
    if (best.kind === 'cop') {
      this.commit('Нападение на сотрудника полиции', 2);
    } else if (police && (best.wanted || best.fight > 0)) {
      // задержание преступника силой — законно
    } else if (best.kind === 'gang' && best.fight > 0) {
      // разборки банд — полиция не вмешивается сразу
      this.witnessed('Драка', 1, 0.2);
    } else {
      if (police) this.commit('Превышение полномочий', 1);
      else this.witnessed(best.down > 0 ? 'Избиение гражданина' : 'Нападение на гражданина', 1, 0.5);
    }
  }

  // Наезд на пешехода
  onCarHit(ped, v) {
    G.traffic?.accident(ped.x, ped.z); // наезд на человека на перекрёстке переводит светофор в мигающий режим
    if (ped.kind === 'cop') { this.commit('Наезд на полицейского', 2); return; }
    if (isLaw(this.p.faction) && v.model === 'police' && ped.wanted) return;
    this.witnessed('Наезд на пешехода', 1, 0.7);
  }

  // ---------- Угон ----------
  // Машина трафика с водителем: водителя выкидывают
  // delayed: водителя вытащат анимацией, возвращается функция, которая это делает
  carjack(v, delayed = false) {
    const pl = G.player;
    v.ai = null;
    v.stolen = true;
    v.kind = 'stolen';
    v.engine = true;
    v.speed = 0;
    const eject = () => {
    const [x, z] = v.exitPoint();
    const civ = G.ai?.civilian?.(x, z);
    if (civ) {
      G.ai.knockDown(civ, delayed ? 6 : 2.5);
      if (delayed) dragOut(civ, v);
      civ.flee = 10; civ.fleeFrom = pl;
      chat.addLine(pick(['Водитель: «Эй! Это моя машина!»', 'Водитель: «Помогите, угоняют!»', 'Водитель: «Ты что творишь?!»']), '#ffffff');
    }
    chat.me(this.p.name, 'открыл дверь и выкинул водителя из машины');
    sfx.punch?.();
    };
    if (!delayed) eject();
    const isPolice = v.model === 'police';
    if (isPolice) this.commit('Угон полицейского автомобиля', 3);
    else this.witnessed('Угон транспорта', 2, 0.9);
    return eject;
  }

  // Взлом запертой машины (мини-игра)
  startLockpick(v) {
    const pl = G.player;
    if (this.lockpick) return;
    if (!v) {
      v = G.vehicles.find((x) => x.locked && x.kind === 'parked' && Math.hypot(x.x - pl.x, x.z - pl.z) < 4.5);
      if (!v) { notify('Рядом нет закрытой машины', 'err'); return; }
    }
    if (!(this.p.inv.lockpick > 0)) { notify('Нужна отмычка. Купите в магазине 24/7 (из-под прилавка)', 'err'); return; }
    this.lockpick = { v, pos: 0, dir: 1, zone: rand(0.15, 0.7), zw: 0.2, hits: 0, need: 3, fails: 0 };
    chat.me(this.p.name, 'достал отмычку и начал ковырять замок');
    $('lockpick').classList.remove('hidden');
    input.enabled = false;
    $('lp-btn').onclick = () => this.lockpickTry();
    $('lp-cancel').onclick = () => this.endLockpick(false);
    this.lpKey = (e) => { if (e.code === 'Space' || e.code === 'KeyE') { e.preventDefault(); this.lockpickTry(); } if (e.code === 'Escape') this.endLockpick(false); };
    window.addEventListener('keydown', this.lpKey);
    this.renderLockpick();
  }

  renderLockpick() {
    const l = this.lockpick;
    $('lp-zone').style.left = l.zone * 100 + '%';
    $('lp-zone').style.width = l.zw * 100 + '%';
    $('lp-needle').style.left = l.pos * 100 + '%';
    $('lp-info').textContent = `Штифты: ${l.hits}/${l.need} · Ошибок: ${l.fails}/3`;
  }

  updateLockpick(dt) {
    const l = this.lockpick;
    l.pos += l.dir * dt * (0.8 + l.hits * 0.35);
    if (l.pos > 1) { l.pos = 1; l.dir = -1; }
    if (l.pos < 0) { l.pos = 0; l.dir = 1; }
    this.renderLockpick();
  }

  lockpickTry() {
    const l = this.lockpick;
    if (!l) return;
    if (l.pos >= l.zone && l.pos <= l.zone + l.zw) {
      l.hits++;
      sfx.lock();
      if (l.hits >= l.need) { this.endLockpick(true); return; }
      l.zone = rand(0.05, 0.75); l.zw = Math.max(0.1, l.zw - 0.03);
    } else {
      l.fails++;
      sfx.error();
      if (l.fails >= 3) {
        this.p.inv.lockpick--;
        notify('Отмычка сломалась', 'err');
        if (Math.random() < 0.6) { chat.addLine('Сработала автосигнализация!', '#ff6b6b'); this.witnessed('Попытка угона', 1, 0.8); }
        this.endLockpick(false);
        return;
      }
    }
    this.renderLockpick();
  }

  endLockpick(ok) {
    const l = this.lockpick;
    this.lockpick = null;
    $('lockpick').classList.add('hidden');
    input.enabled = true;
    input.keys.clear();
    window.removeEventListener('keydown', this.lpKey);
    if (!l || !ok) return;
    const v = l.v;
    v.locked = false;
    v.stolen = true;
    v.kind = 'stolen';
    v.hotwire = true;
    if (Math.random() < 0.3) this.p.inv.lockpick--;
    chat.me(this.p.name, 'вскрыл замок машины');
    notify('Замок вскрыт! Садитесь (F / 🚗) и заводите напрямую (кнопка с мотором)', 'ok');
    if (Math.random() < 0.35) { chat.addLine('Сработала автосигнализация!', '#ff6b6b'); this.witnessed('Угон транспорта', 2, 0.9); }
  }

  // ---------- Ограбление магазина 24/7 ----------
  rob() {
    const pl = G.player;
    if (this.robbery) { notify('Ограбление уже идёт', 'err'); return; }
    if (pl.vehicle) { notify('Выйдите из транспорта', 'err'); return; }
    const shops = G.world.pois.filter((x) => x.type === 'shop');
    const i = shops.findIndex((s) => Math.hypot(s.x - pl.x, s.z - pl.z) < 8);
    if (i < 0) { notify('Грабить можно только магазин 24/7 (подойдите к кассе)', 'err'); return; }
    if (isLaw(this.p.faction)) { notify('Вы сотрудник полиции!', 'err'); return; }
    const now = Date.now();
    if (this.robCooldown[i] > now) { notify(`Касса пуста. Приходите через ${Math.ceil((this.robCooldown[i] - now) / 60000)} мин.`, 'err'); return; }
    this.robbery = { poi: shops[i], idx: i, t: 0, total: 15 };
    chat.me(this.p.name, 'натянул маску и потребовал у кассира деньги');
    chat.addLine('Кассир: «Не стреляйте! Забирайте всё!»', '#ffffff');
    this.commit('Вооружённое ограбление магазина', 3, { set: true });
    $('crime-bar').classList.remove('hidden');
  }

  updateRobbery(dt) {
    const r = this.robbery, pl = G.player;
    if (G.gp.dead || G.gp.arrested) { this.endRobbery(false); return; }
    if (Math.hypot(r.poi.x - pl.x, r.poi.z - pl.z) > 12) { notify('Вы покинули магазин — ограбление сорвано', 'err'); this.endRobbery(false); return; }
    r.t += dt;
    $('crime-text').textContent = `Ограбление: кассир собирает деньги... ${Math.ceil(r.total - r.t)} с`;
    $('crime-prog').style.width = (r.t / r.total) * 100 + '%';
    if (r.t >= r.total) this.endRobbery(true);
  }

  endRobbery(ok) {
    const r = this.robbery;
    this.robbery = null;
    $('crime-bar').classList.add('hidden');
    if (!r) return;
    this.robCooldown[r.idx] = Date.now() + 5 * 60000;
    if (!ok) return;
    const sum = randi(400, 1500);
    G.gp.addMoney(sum, 'из кассы');
    chat.addLine(`Вы забрали из кассы ${fmtMoney(sum)}. Уходите от полиции!`, '#51cf66');
    this.commit('Ограбление магазина', 1);
  }

  commands() {
    return {
      rob: () => this.rob(),
      lockpick: () => this.startLockpick(),
      wanted: () => {
        if (isLaw(this.p.faction)) { G.factions?.wantedList(); return; }
        chat.info(this.wanted ? `Ваш уровень розыска: ${STAR_FULL.repeat(this.wanted)} (${this.lastCrime || 'преступление'})` : 'Вы не в розыске');
      },
      punch: () => this.punch(),
    };
  }
}
