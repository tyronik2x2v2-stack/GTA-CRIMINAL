// Меню взаимодействия с игроком: зажать палец на человеке (или G / правая кнопка мыши на ПК).
// Вкладки «Общее», «Фракция», «Другое»; каждое действие вызывает уже существующую команду.
import * as THREE from '../lib/three.module.min.js';
import { G, fmtMoney } from './state.js';
import { dialog, notify } from './ui.js';
import { input } from './input.js';
import { runCommand, chat } from './chat.js';
import { sfx } from './audio.js';
import { FACTIONS, isLaw } from './factions.js';

const _v = new THREE.Vector3();

const CSS = `
#ia{position:absolute;inset:0;z-index:45;background:radial-gradient(ellipse at 70% 50%,rgba(0,0,0,.15),rgba(0,0,0,.6));display:flex;align-items:center;justify-content:flex-end;padding-right:max(18px,env(safe-area-inset-right));animation:iaIn .16s ease-out}
@keyframes iaIn{from{opacity:0}to{opacity:1}}
#ia .ia-box{width:min(330px,88vw);max-height:92%;display:flex;flex-direction:column;background:linear-gradient(180deg,rgba(18,20,30,.96),rgba(10,11,18,.96));border:1px solid rgba(255,255,255,.12);border-radius:18px;box-shadow:0 12px 40px rgba(0,0,0,.6);overflow:hidden;color:#fff;font-family:system-ui,sans-serif;animation:iaSl .2s ease-out}
@keyframes iaSl{from{transform:translateX(40px)}to{transform:none}}
#ia .ia-hd{display:flex;align-items:center;gap:10px;padding:12px 14px 8px}
#ia .ia-av{width:40px;height:40px;border-radius:12px;display:flex;align-items:center;justify-content:center;font-size:22px;background:linear-gradient(135deg,#e03131,#862e9c);flex:none}
#ia .ia-nm{font-weight:800;font-size:15px;line-height:1.15}
#ia .ia-sub{font-size:11.5px;color:#adb5bd}
#ia .ia-x{margin-left:auto;width:32px;height:32px;border-radius:10px;border:0;background:rgba(255,255,255,.08);color:#fff;font-size:16px}
#ia .ia-tabs{display:flex;gap:6px;padding:4px 12px 8px}
#ia .ia-tab{flex:1;border:0;border-radius:10px;padding:8px 4px;font:700 12.5px system-ui;color:#ced4da;background:rgba(255,255,255,.06)}
#ia .ia-tab.on{color:#fff;background:linear-gradient(135deg,#e03131,#c2255c)}
#ia .ia-list{overflow-y:auto;touch-action:pan-y;padding:2px 12px 12px;display:grid;grid-template-columns:1fr 1fr;gap:8px}
#ia .ia-it{border:1px solid rgba(255,255,255,.08);border-radius:13px;padding:10px 8px;background:rgba(255,255,255,.05);color:#fff;font:700 12.5px system-ui;display:flex;flex-direction:column;align-items:center;gap:4px;text-align:center;min-height:64px;justify-content:center}
#ia .ia-it i{font-style:normal;font-size:22px}
#ia .ia-it:active{transform:scale(.96);background:rgba(224,49,49,.35)}
#ia .ia-empty{grid-column:1/-1;color:#adb5bd;font-size:12.5px;text-align:center;padding:16px 6px}
#ia-ring{position:absolute;z-index:44;width:64px;height:64px;margin:-32px 0 0 -32px;border-radius:50%;pointer-events:none;border:3px solid rgba(255,255,255,.25)}
#ia-siren-toggle{position:absolute;right:max(18px,env(safe-area-inset-right));bottom:calc(150px + env(safe-area-inset-bottom));z-index:12;width:48px;height:48px;border-radius:50%;border:2px solid rgba(255,255,255,.4);background:rgba(20,20,28,.82);color:#fff;font-size:23px;box-shadow:0 4px 14px rgba(0,0,0,.5)}
#ia-siren-toggle.on{background:rgba(190,20,35,.9);border-color:#ff6b6b;box-shadow:0 0 16px rgba(255,40,55,.65)}
#ia-ring::after{content:'';position:absolute;inset:-3px;border-radius:50%;border:3px solid #ff4d4f;clip-path:inset(0 0 0 0);animation:iaRing var(--d) linear forwards}
@keyframes iaRing{from{transform:scale(.4);opacity:.3}to{transform:scale(1);opacity:1}}
#ia-hint{position:absolute;left:50%;bottom:calc(150px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:6;pointer-events:none;background:rgba(10,12,20,.75);border:1px solid rgba(255,255,255,.15);color:#fff;border-radius:10px;padding:5px 12px;font:700 12px system-ui;white-space:nowrap;transition:opacity .3s}
#ia-hint.hidden{opacity:0}
`;

export class Interact {
  constructor(gp) {
    this.gp = gp;
    G.interact = this;
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    this.hint = document.createElement('div');
    this.hint.id = 'ia-hint'; this.hint.className = 'hidden';
    (document.getElementById('game') || document.body).appendChild(this.hint);
    this.hintT = 0;
    this.sirenBtn = document.createElement('button');
    this.sirenBtn.id = 'ia-siren-toggle'; this.sirenBtn.className = 'hidden';
    this.sirenBtn.type = 'button'; this.sirenBtn.textContent = '🚨';
    this.sirenBtn.setAttribute('aria-label', 'Выбрать режим мигалок');
    this.sirenSoundT = 0; this.sirenPhase = false; this.sirenPulseT = 0;
    this.sirenBtn.addEventListener('click', async (e) => {
      e.preventDefault(); e.stopPropagation();
      const v = this.pl?.vehicle;
      if (!v?.hasSiren || !isLaw(this.p?.faction) || (this.pl.vehicleSeat || 0) !== 0) return;
      const options = [
        { label: '1. Только мигалки' },
        { label: '2. Мигалки со звуком' },
        { label: '3. Коротко помигать' },
        { label: 'Выключить мигалки' },
      ];
      const selected = await dialog({ title: 'Режим спецсигналов', text: 'Выберите режим для служебного автомобиля.', items: options, ok: 'Включить', cancel: 'Отмена' });
      if (!selected.ok || this.pl?.vehicle !== v) return;
      if (selected.index === 0) { v.sirenMode = 1; v.emergency = true; this.sirenPulseT = 0; }
      else if (selected.index === 1) { v.sirenMode = 2; v.emergency = true; this.sirenPulseT = 0; }
      else if (selected.index === 2) { v.sirenMode = 1; v.emergency = true; this.sirenPulseT = 0.9; }
      else { v.sirenMode = 0; v.emergency = false; this.sirenPulseT = 0; }
      this.sirenBtn.classList.toggle('on', v.emergency);
      notify(v.sirenMode === 2 ? 'Мигалки и сирена включены' : v.sirenMode === 1 ? 'Мигалки включены' : 'Спецсигналы выключены', 'info', 1400);
    });
    (document.getElementById('game') || document.body).appendChild(this.sirenBtn);
    input.onLongPress = (x, y) => this.openAt(x, y);
    input.onPressStart = (x, y) => this.ring(x, y);
    input.onPressEnd = () => this.ring(null);
  }

  get p() { return G.profile; }
  get pl() { return G.player; }

  candidates() {
    const out = [];
    for (const r of G.remotes.values()) out.push(r);
    for (const b of G.ai?.bots || []) out.push(b);
    // разыскиваемые NPC — для полиции
    if (isLaw(this.p.faction)) for (const q of G.peds || []) if (q.kind === 'npc' && (q.wanted || q.cuffed)) out.push(q);
    return out.filter((t) => t && t !== this.pl && !t.dead && (!G.sameSpace || G.sameSpace(t)));
  }

  // кого игрок «зажал» на экране
  pickAt(x, y) {
    const cam = G.camera, W = window.innerWidth, H = window.innerHeight;
    let best = null, bs = 1e9;
    for (const t of this.candidates()) {
      const d = Math.hypot(t.x - this.pl.x, t.z - this.pl.z);
      if (d > 14) continue;
      _v.set(t.x, (t.y || 0) + 1.0, t.z).project(cam);
      if (_v.z > 1) continue;
      const sx = (_v.x + 1) / 2 * W, sy = (1 - _v.y) / 2 * H;
      // силуэт человека: вытянутый по вертикали
      const dx = sx - x, dy = (sy - y) * 0.55;
      const s = Math.hypot(dx, dy);
      const lim = 55 + 240 / Math.max(d, 2);
      if (s < lim && s + d * 2 < bs) { bs = s + d * 2; best = t; }
    }
    return best;
  }

  nearest(r = 4) {
    let best = null, bd = r;
    const fx = -Math.sin(this.pl.camYaw), fz = -Math.cos(this.pl.camYaw);
    for (const t of this.candidates()) {
      const dx = t.x - this.pl.x, dz = t.z - this.pl.z, d = Math.hypot(dx, dz);
      const front = (dx * fx + dz * fz) / (d || 1);
      const s = d - front * 0.8;
      if (d < r && s < bd) { bd = s; best = t; }
    }
    return best;
  }

  blocked() {
    const gp = this.gp, pl = this.pl;
    return !pl || gp.dead || gp.arrested || pl.vehicle || pl.anim === 'cuffed' || G.duel?.active || document.getElementById('ia');
  }

  ring(x, y) {
    let r = document.getElementById('ia-ring');
    if (x == null) { r?.remove(); return; }
    if (this.blocked()) return;
    if (!r) { r = document.createElement('div'); r.id = 'ia-ring'; (document.getElementById('game') || document.body).appendChild(r); }
    r.style.left = x + 'px'; r.style.top = y + 'px';
    r.style.setProperty('--d', (input.longPressMs || 450) + 'ms');
  }

  pickVehicleAt(x, y) {
    const W = window.innerWidth, H = window.innerHeight;
    let best = null, bs = 1e9;
    for (const v of G.vehicles || []) {
      if (!v || v === this.pl?.vehicle) continue;
      const d = Math.hypot(v.x - this.pl.x, v.z - this.pl.z);
      if (d > 22) continue;
      _v.set(v.x, (v.y || 0) + 1.15, v.z).project(G.camera);
      if (_v.z < -1 || _v.z > 1) continue;
      const sx = (_v.x + 1) / 2 * W, sy = (1 - _v.y) / 2 * H;
      const s = Math.hypot(sx - x, (sy - y) * 0.8), lim = 52 + 190 / Math.max(d, 2);
      if (s < lim && s + d * 1.5 < bs) { bs = s + d * 1.5; best = v; }
    }
    return best;
  }

  openAt(x, y) {
    this.ring(null);
    if (this.blocked()) return;
    const v = this.pickVehicleAt(x, y);
    if (v) { if (navigator.vibrate && G.settings?.vibration !== false) navigator.vibrate(25); this.openVehicle(v); return; }
    const t = this.pickAt(x, y);
    if (!t) return;
    if (navigator.vibrate && G.settings?.vibration !== false) navigator.vibrate(25);
    this.open(t);
  }

  openVehicle(v) {
    this.close();
    const d = Math.round(Math.hypot(v.x - this.pl.x, v.z - this.pl.z));
    const el = document.createElement('div'); el.id = 'ia';
    el.innerHTML = `<div class="ia-box"><div class="ia-hd"><div class="ia-av">🚘</div><div><div class="ia-nm"></div><div class="ia-sub"></div></div><button class="ia-x" type="button">✕</button></div><div class="ia-list"></div></div>`;
    el.querySelector('.ia-nm').textContent = String(v.spec?.name || v.model || 'Транспорт').toUpperCase();
    el.querySelector('.ia-sub').textContent = `${d} м · ${v.locked ? 'закрыт' : 'открыт'}${v.engine ? ' · двигатель включён' : ''}`;
    const list = el.querySelector('.ia-list'), actions = [];
    if (v.kind === 'remote' || (v.driver && v.driver !== this.pl)) {
      const occupied = v.passengers?.size || 0;
      const free = Math.max(0, (v.spec.seats || 1) - 1 - occupied);
      actions.push(['🧍', free ? 'Сесть пассажиром' : 'Пассажирские места заняты', () => { this.close(); if (free) this.gp.enterPassenger(v); else notify('Свободных мест нет', 'err'); }]);
    } else {
      actions.push(['🚪', d <= 7 ? 'Сесть за руль' : 'Подойти к машине', () => { this.close(); if (d <= 7) this.gp.tryEnter(v); else notify('Подойдите ближе к водительской двери', 'info'); }]);
      if (v.owner === this.p.name && d <= 12) actions.push(['🔒', v.locked ? 'Открыть транспорт' : 'Закрыть транспорт', () => { this.close(); this.gp.toggleLock(v); }]);
    }
    actions.push(['🔎', 'Осмотреть транспорт', () => { this.close(); notify(`${v.spec?.name || v.model || 'Транспорт'} · ${v.hp > 0 ? 'исправен' : 'повреждён'} · бензин ${Math.round(v.fuel || 0)} л`, 'info', 2200); }]);
    for (const [ic, name, fn] of actions) { const b = document.createElement('button'); b.className = 'ia-it'; b.innerHTML = '<i></i><span></span>'; b.children[0].textContent = ic; b.children[1].textContent = name; b.onclick = (e) => { e.stopPropagation(); sfx.click?.(); fn(); }; list.appendChild(b); }
    el.querySelector('.ia-x').onclick = () => this.close(); el.onclick = (e) => { if (e.target === el) this.close(); };
    el.querySelector('.ia-box').addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });
    (document.getElementById('game') || document.body).appendChild(el); input.enabled = false; input.mx = input.my = 0; sfx.open?.();
  }

  openNearest() {
    if (this.blocked()) return;
    const t = this.nearest(5);
    if (!t) { notify('Рядом никого нет', 'info', 1500); return; }
    this.open(t);
  }

  idOf(t) { return t.kind === 'npc' ? '' : String(t.id); }
  run(cmd) { this.close(); runCommand(cmd); }

  actions(t) {
    const id = this.idOf(t), p = this.p, F = FACTIONS[p.faction];
    const isNpc = t.kind === 'npc';
    const common = isNpc ? [] : [
      ['💵', 'Передать деньги', () => this.payDlg(t)],
      ['🪪', 'Показать паспорт', () => this.run(`/pass ${id}`)],
      ['📜', 'Показать лицензии', () => this.run(`/lic ${id}`)],
      ['🤝', 'Пожать руку', () => this.rp(`пожал руку ${t.name}`, 'wave')],
      ['👋', 'Поприветствовать', () => this.rp(`поприветствовал ${t.name}`, 'wave')],
      ['🙏', 'Попросить помощь', () => this.rp(`попросил ${t.name} о помощи`)],
    ];
    let fac = [];
    if (F && isLaw(p.faction)) {
      fac = [
        ['⛓', t.cuffed || t.anim === 'cuffed' ? 'Снять наручники' : 'Надеть наручники', () => this.run(t.cuffed || t.anim === 'cuffed' ? `/uncuff ${id}` : `/cuff ${id}`)],
        ['🔎', 'Обыскать', () => this.run(`/frisk ${id}`)],
        ['🔫', 'Изъять оружие', () => this.run(`/takegun ${id}`)],
        ['🧾', 'Выписать штраф', () => this.fineDlg(t)],
        ['⭐', 'Объявить в розыск', () => this.suDlg(t)],
        ['🚔', 'Отвести в КПЗ', () => this.run('/arrest')],
        ['👀', 'Проверить оружие', () => this.run(`/seeweapons ${id}`)],
      ];
      if (isNpc) fac = fac.filter((a) => !['Выписать штраф', 'Проверить оружие', 'Объявить в розыск'].includes(a[1]));
    } else if (p.faction === 'medic') {
      fac = [['💊', 'Вылечить', () => this.run(`/heal ${id}`)], ['🩺', 'Осмотреть', () => this.rp(`осмотрел ${t.name}`)]];
    } else if (F) {
      fac = [['💬', 'Предложить сделку', () => this.rp(`предложил ${t.name} обсудить дела ${F.name}`)]];
    }
    if (F && !isNpc && (p.frank || 1) >= 5) fac.push(['📨', 'Пригласить во фракцию', () => (G.online ? this.run(`/invite ${id}`) : (this.close(), notify('Приглашение работает на сервере', 'info')))]);
    const other = isNpc ? [] : [
      ['🔫', 'Передать оружие', () => this.run(`/givegun ${id}`)],
      ['⚔️', 'Вызвать на дуэль', () => this.run(`/duel ${id}`)],
      ['🎲', 'Бросить кубик', () => this.run('/dice')],
      ['🫂', 'Обнять', () => this.rp(`обнял ${t.name}`)],
    ];
    return { common, fac, other };
  }

  rp(text, anim) {
    this.close();
    chat.me(this.p.name, text);
    G.net?.chat('me', text);
    if (anim) this.gp.emote?.(anim);
  }

  open(t) {
    this.close();
    this.target = t;
    const pl = this.pl;
    pl.ry = Math.atan2(t.x - pl.x, t.z - pl.z); pl.group.rotation.y = pl.ry;
    const el = document.createElement('div');
    el.id = 'ia';
    const F = FACTIONS[t.faction || t.f];
    el.innerHTML = `<div class="ia-box"><div class="ia-hd"><div class="ia-av">👤</div><div><div class="ia-nm"></div><div class="ia-sub"></div></div><button class="ia-x">✕</button></div>
      <div class="ia-tabs"><button class="ia-tab on" data-k="common">Общее</button><button class="ia-tab" data-k="fac">Фракция</button><button class="ia-tab" data-k="other">Другое</button></div><div class="ia-list"></div></div>`;
    el.querySelector('.ia-nm').textContent = t.kind === 'npc' ? (t.name || 'Гражданин') : `${t.name} [${t.id}]`;
    el.querySelector('.ia-sub').textContent = `${Math.round(Math.hypot(t.x - pl.x, t.z - pl.z))} м${F ? ' · ' + F.name : ''}${t.kind === 'remote' ? ' · игрок' : ''}`;
    const A = this.actions(t);
    const list = el.querySelector('.ia-list');
    const show = (k) => {
      el.querySelectorAll('.ia-tab').forEach((b) => b.classList.toggle('on', b.dataset.k === k));
      list.innerHTML = '';
      const arr = A[k];
      if (!arr.length) {
        const e = document.createElement('div'); e.className = 'ia-empty';
        e.textContent = k === 'fac' ? (this.p.faction ? 'Для вашей фракции нет действий с этим человеком' : 'Вы не состоите во фракции') : 'Нет доступных действий';
        list.appendChild(e);
      }
      for (const [ic, name, fn] of arr) {
        const b = document.createElement('button'); b.className = 'ia-it';
        b.innerHTML = '<i></i><span></span>'; b.children[0].textContent = ic; b.children[1].textContent = name;
        b.onclick = (e) => { e.stopPropagation(); sfx.click?.(); fn(); };
        list.appendChild(b);
      }
    };
    el.querySelectorAll('.ia-tab').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); sfx.click?.(); show(b.dataset.k); }));
    if (!A.common.length) show('fac'); else show('common');
    el.querySelector('.ia-x').onclick = () => this.close();
    el.onclick = (e) => { if (e.target === el) this.close(); };
    el.querySelector('.ia-box').addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });
    (document.getElementById('game') || document.body).appendChild(el);
    input.enabled = false; input.mx = input.my = 0;
    sfx.open?.();
  }

  close() {
    const el = document.getElementById('ia');
    if (el) { el.remove(); input.enabled = true; input.keys.clear(); }
  }

  async payDlg(t) {
    this.close();
    const max = Math.min(100000, this.p.cash);
    const r = await dialog({ title: `Передать деньги ${t.name}`, text: `Наличные: ${fmtMoney(this.p.cash)}`, input: { type: 'number', placeholder: 'Сумма, $' }, ok: 'Передать', cancel: 'Отмена' });
    if (!r.ok) return;
    const sum = Math.floor(Number(r.value));
    if (!(sum > 0)) { notify('Введите сумму', 'err'); return; }
    if (sum > max) { notify('Недостаточно наличных', 'err'); return; }
    runCommand(`/pay ${t.id} ${sum}`);
  }

  async fineDlg(t) {
    this.close();
    const s = await dialog({ title: `Штраф для ${t.name}`, text: 'Сумма от $50 до $10.000', input: { type: 'number', placeholder: 'Сумма, $', value: '500' }, ok: 'Далее', cancel: 'Отмена' });
    if (!s.ok) return;
    const reasons = ['Нарушение ПДД', 'Нарушение общественного порядка', 'Неподчинение сотруднику', 'Езда без прав', 'Парковка в неположенном месте'];
    const r = await dialog({ title: 'Причина штрафа', items: reasons.map((x) => ({ label: x })), ok: 'Выписать', cancel: 'Отмена' });
    if (!r.ok) return;
    runCommand(`/fine ${t.id} ${Math.floor(Number(s.value) || 0)} ${reasons[r.index]}`);
  }

  async suDlg(t) {
    this.close();
    const s = await dialog({ title: `Розыск: ${t.name}`, items: [1, 2, 3, 4, 5].map((n) => ({ label: '★'.repeat(n), right: `${n} ур.` })), ok: 'Далее', cancel: 'Отмена' });
    if (!s.ok) return;
    const reasons = ['Нападение', 'Угон транспорта', 'Вооружённое ограбление', 'Неподчинение', 'Ношение оружия без лицензии', 'Убийство'];
    const r = await dialog({ title: 'Причина', items: reasons.map((x) => ({ label: x })), ok: 'Объявить', cancel: 'Отмена' });
    if (!r.ok) return;
    runCommand(`/su ${t.id} ${s.index + 1} ${reasons[r.index]}`);
  }

  // подсказка, когда рядом есть человек
  update(dt) {
    const v = this.pl?.vehicle;
    const canToggleSiren = !!(v?.hasSiren && isLaw(this.p?.faction) && (this.pl.vehicleSeat || 0) === 0);
    this.sirenBtn?.classList.toggle('hidden', !canToggleSiren);
    this.sirenBtn?.classList.toggle('on', !!v?.emergency);
    if (canToggleSiren && v.sirenMode === 2) {
      this.sirenSoundT -= dt;
      if (this.sirenSoundT <= 0) { this.sirenSoundT = 0.5; this.sirenPhase = !this.sirenPhase; sfx.siren(this.sirenPhase, 1); }
    } else this.sirenSoundT = 0;
    if (this.sirenPulseT > 0) {
      this.sirenPulseT -= dt;
      if (this.sirenPulseT <= 0 && this.pl?.vehicle === v) { v.emergency = false; v.sirenMode = 0; }
    }
    if (canToggleSiren) this.sirenBtn?.setAttribute('aria-label', v.emergency ? 'Выбрать режим мигалок' : 'Выбрать режим мигалок');
    this.hintT -= dt;
    if (this.hintT > 0) return;
    this.hintT = 0.5;
    const nearPerson = !!this.nearest(4);
    const nearVehicle = !this.blocked() && (G.vehicles || []).some((v) => v !== this.pl?.vehicle && Math.hypot(v.x - this.pl.x, v.z - this.pl.z) < 7);
    const show = !this.blocked() && (nearPerson || nearVehicle) && !document.getElementById('dialog-layer')?.offsetParent;
    if (show) this.hint.textContent = window.vxPC || !('ontouchstart' in window) ? (nearVehicle ? 'ПКМ по машине — действия' : 'G — взаимодействие с человеком') : 'Зажмите на машине или человеке — действия';
    this.hint.classList.toggle('hidden', !show);
  }
}
