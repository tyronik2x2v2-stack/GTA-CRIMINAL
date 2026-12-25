// Меню взаимодействия с игроком: зажать палец на человеке (или G / правая кнопка мыши на ПК).
// Вкладки «Общее», «Фракция», «Другое»; каждое действие вызывает уже существующую команду.
import { openDocs } from './docs.js';
import * as THREE from '../lib/three.module.min.js';
import { G, fmtMoney } from './state.js';
import { dialog, notify } from './ui.js';
import { input } from './input.js';
import { runCommand, chat } from './chat.js';
import { sfx } from './audio.js';
import { FACTIONS, isLaw } from './factions.js';

const _v = new THREE.Vector3();

const CSS = `
#ia{position:absolute;inset:0;z-index:45;display:flex;align-items:center;justify-content:center;padding:max(8px,env(safe-area-inset-top)) max(8px,env(safe-area-inset-right)) max(8px,env(safe-area-inset-bottom)) max(8px,env(safe-area-inset-left));background:radial-gradient(ellipse at 50% 42%,rgba(18,20,30,.34),rgba(0,0,0,.78));backdrop-filter:blur(7px);-webkit-backdrop-filter:blur(7px);animation:iaIn .16s ease-out;overflow:auto;overscroll-behavior:contain}
@keyframes iaIn{from{opacity:0}to{opacity:1}}
#ia .ia-box{width:min(94vw,480px);max-height:96vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;color:#fff;font-family:system-ui,sans-serif;overflow:visible}
#ia .ia-hd{width:min(100%,390px);display:flex;align-items:center;gap:10px;padding:8px 8px 10px}
#ia .ia-av{width:42px;height:42px;border-radius:14px;display:flex;align-items:center;justify-content:center;font-size:22px;background:linear-gradient(135deg,#e03131,#862e9c);flex:none;box-shadow:0 5px 18px rgba(224,49,49,.24)}
#ia .ia-nm{font-weight:850;font-size:14px;line-height:1.15;max-width:290px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#ia .ia-sub{font-size:11px;color:#adb5bd;margin-top:4px}
#ia .ia-x{margin-left:auto;width:36px;height:36px;border-radius:12px;border:1px solid rgba(255,255,255,.13);background:rgba(255,255,255,.09);color:#fff;font-size:17px;display:grid;place-items:center}
#ia .ia-x:active{background:rgba(224,49,49,.38);transform:scale(.94)}
#ia .ia-tabs{width:min(100%,390px);display:flex;gap:7px;padding:0 8px 8px}
#ia .ia-tab{flex:1;min-height:34px;border:1px solid rgba(255,255,255,.09);border-radius:11px;padding:7px 5px;font:750 11.5px system-ui;color:#cbd0da;background:rgba(255,255,255,.055);transition:background .16s,border-color .16s,transform .16s}
#ia .ia-tab.on{color:#fff;border-color:rgba(255,91,105,.65);background:linear-gradient(135deg,rgba(224,49,49,.92),rgba(160,25,74,.92));box-shadow:0 5px 16px rgba(190,30,55,.24)}
#ia .ia-tab:active{transform:scale(.97)}
#ia .ia-list{position:relative;display:block;flex:none;width:min(88vw,390px,68vh);height:min(88vw,390px,68vh);min-height:220px;max-height:390px;margin:0 auto 6px;overflow:visible;isolation:isolate;touch-action:manipulation}
#ia .ia-list::before{content:'';position:absolute;left:50%;top:50%;width:76%;height:76%;transform:translate(-50%,-50%);border:1px solid rgba(255,255,255,.1);border-radius:50%;background:radial-gradient(circle,rgba(255,255,255,.025) 0 55%,rgba(255,48,69,.045) 72%,transparent 73%);box-shadow:0 0 38px rgba(0,0,0,.22),inset 0 0 28px rgba(255,255,255,.025);pointer-events:none;z-index:-1}
#ia .ia-center{position:absolute;left:50%;top:50%;width:44%;height:44%;transform:translate(-50%,-50%);border:1px solid rgba(255,255,255,.16);border-radius:50%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;background:radial-gradient(circle at 35% 28%,rgba(47,49,65,.96),rgba(11,12,20,.98) 72%);box-shadow:0 8px 30px rgba(0,0,0,.5),inset 0 0 24px rgba(255,255,255,.055);pointer-events:none}
#ia .ia-center-mark{font-size:clamp(20px,5vw,28px);line-height:1;color:#ff6875;text-shadow:0 0 16px rgba(255,65,85,.65)}
#ia .ia-center b{font-size:clamp(9px,2.5vw,11px);letter-spacing:1.2px;color:#fff}
#ia .ia-center small{font-size:8px;letter-spacing:.8px;color:#9299aa}
#ia .ia-it{position:absolute;left:50%;top:50%;width:clamp(62px,18vw,84px);height:clamp(62px,18vw,84px);min-height:0;padding:7px 5px;border:1px solid rgba(255,255,255,.15);border-radius:20px;background:linear-gradient(150deg,rgba(40,42,55,.96),rgba(13,14,22,.98));color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;text-align:center;box-shadow:0 7px 20px rgba(0,0,0,.42),inset 0 1px rgba(255,255,255,.07);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);transform:translate(-50%,-50%) rotate(var(--angle)) translateY(calc(-1 * var(--orbit))) rotate(calc(-1 * var(--angle)));animation:iaPop .24s cubic-bezier(.2,.8,.2,1) both;animation-delay:calc(var(--index)*22ms);-webkit-tap-highlight-color:transparent;touch-action:manipulation}
@keyframes iaPop{from{opacity:0;filter:blur(4px)}to{opacity:1;filter:blur(0)}}
#ia .ia-it i{font-style:normal;font-size:clamp(20px,5.3vw,25px);line-height:1.05}
#ia .ia-it span{font:750 clamp(9px,2.4vw,11px)/1.13 system-ui,sans-serif;max-height:2.3em;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
#ia .ia-it:active{border-color:rgba(255,105,120,.85);background:linear-gradient(145deg,rgba(190,35,55,.96),rgba(78,14,30,.98));box-shadow:0 0 20px rgba(255,48,69,.35);transform:translate(-50%,-50%) rotate(var(--angle)) translateY(calc(-1 * var(--orbit))) rotate(calc(-1 * var(--angle))) scale(.94)}
#ia .ia-empty{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:54%;font-size:11px;line-height:1.4;color:#adb5bd;text-align:center}
#ia-siren-toggle{position:absolute;right:max(18px,env(safe-area-inset-right));bottom:calc(150px + env(safe-area-inset-bottom));z-index:12;width:48px;height:48px;border-radius:50%;border:2px solid rgba(255,255,255,.4);background:rgba(20,20,28,.82);color:#fff;font-size:23px;box-shadow:0 4px 14px rgba(0,0,0,.5)}
#ia-siren-toggle.on{background:rgba(190,20,35,.9);border-color:#ff6b6b;box-shadow:0 0 16px rgba(255,40,55,.65)}
#ia-ring{position:absolute;z-index:44;width:64px;height:64px;margin:-32px 0 0 -32px;border-radius:50%;pointer-events:none;border:3px solid rgba(255,255,255,.25)}
#ia-ring::after{content:'';position:absolute;inset:-3px;border-radius:50%;border:3px solid #ff4d4f;clip-path:inset(0 0 0 0);animation:iaRing var(--d) linear forwards}
@keyframes iaRing{from{transform:scale(.4);opacity:.3}to{transform:scale(1);opacity:1}}
#ia-hint{position:absolute;left:50%;bottom:calc(150px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:6;pointer-events:none;background:rgba(10,12,20,.75);border:1px solid rgba(255,255,255,.15);color:#fff;border-radius:10px;padding:5px 12px;font:700 12px system-ui;white-space:nowrap;transition:opacity .3s}
#ia-hint.hidden{opacity:0}
@media (orientation:landscape) and (max-height:520px){#ia .ia-list{width:min(68vh,330px);height:min(68vh,330px);min-height:210px}#ia .ia-hd{padding-top:3px;padding-bottom:5px}#ia .ia-tabs{padding-bottom:5px}}
@media (prefers-reduced-motion:reduce){#ia,#ia .ia-it{animation:none!important;transition:none!important}}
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
    this.sirenBtn.setAttribute('aria-label', 'Включить мигалки');
    this.sirenBtn.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      const v = this.pl?.vehicle;
      if (!v?.hasSiren || !isLaw(this.p?.faction)) return;
      v.emergency = !v.emergency;
      this.sirenBtn.classList.toggle('on', v.emergency);
      this.sirenBtn.setAttribute('aria-label', v.emergency ? 'Выключить мигалки' : 'Включить мигалки');
      notify(v.emergency ? 'Мигалки включены' : 'Мигалки выключены', 'info', 1400);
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

  renderRadial(list, actions, emptyText = 'Нет доступных действий') {
    list.replaceChildren();
    const center = document.createElement('div');
    center.className = 'ia-center';
    center.innerHTML = '<span class="ia-center-mark">✦</span><b>VEXORIUM</b><small>МЕНЮ ДЕЙСТВИЙ</small>';
    list.appendChild(center);

    if (!actions.length) {
      const empty = document.createElement('div');
      empty.className = 'ia-empty';
      empty.textContent = emptyText;
      list.appendChild(empty);
      return;
    }

    const rect = list.getBoundingClientRect();
    const orbit = Math.min(rect.width, rect.height) * 0.39;
    actions.forEach(([icon, label, action], index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'ia-it';
      button.style.setProperty('--angle', String(-90 + (360 * index) / actions.length) + 'deg');
      button.style.setProperty('--orbit', String(orbit) + 'px');
      button.style.setProperty('--index', String(index));
      button.setAttribute('aria-label', label);
      button.innerHTML = '<i aria-hidden="true"></i><span></span>';
      button.children[0].textContent = icon;
      button.children[1].textContent = label;
      button.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        sfx.click?.();
        action();
      });
      list.appendChild(button);
    });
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
      if (G.bag.has && G.bag.car() === v) actions.push(['🧳', 'Багажник', () => { this.close(); G.bag.open('all', 'car'); }]);
    }
    actions.push(['🔎', 'Осмотреть транспорт', () => { this.close(); notify(`${v.spec?.name || v.model || 'Транспорт'} · ${v.hp > 0 ? 'исправен' : 'повреждён'} · бензин ${Math.round(v.fuel || 0)} л`, 'info', 2200); }]);
    el.querySelector('.ia-x').type = 'button';
    el.querySelector('.ia-x').setAttribute('aria-label', 'Закрыть меню');
    el.querySelector('.ia-x').onclick = () => this.close();
    el.onclick = (e) => { if (e.target === el) this.close(); };
    el.querySelector('.ia-box').addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });
    (document.getElementById('game') || document.body).appendChild(el);
    this.renderRadial(list, actions);
    input.enabled = false; input.mx = input.my = 0; sfx.open?.();
  }

  openNearest() {
    if (this.blocked()) return;
    const t = this.nearest(5);
    if (!t) { notify('Рядом никого нет', 'info', 1500); return; }
    this.open(t);
  }

  idOf(t) { return t.kind === 'npc' ? '' : String(t.id); }
  run(cmd) { this.close(); runCommand(cmd); }

  // полиция просит показать документы: игрок подтверждает, и его документ открывается у офицера
  askDocs(t) {
    this.close();
    if (t.kind !== 'remote') {
      chat.info(`${t.name} показал документы`);
      openDocs('pass', { n: t.name, a: 20, g: '—', l: 1, id: t.id, h: 'нет', f: 'нет', c: true, w: false, d: Date.now(), s: 'Vexorium' }, `Документы: ${t.name}`);
      return;
    }
    chat.me(this.p.name, `потребовал документы у ${t.name}`);
    G.net?.act(t.id, 'askpass', 0, '');
    notify(`Запрос документов отправлен: ${t.name}`, 'info');
  }

  actions(t) {
    const id = this.idOf(t), p = this.p, F = FACTIONS[p.faction];
    const isNpc = t.kind === 'npc';
    const common = isNpc ? [] : [
      ['💵', 'Передать деньги', () => this.payDlg(t)],
      ...(t.kind === 'remote' && G.bag.has ? [['🎒', 'Передать вещь', () => { this.close(); G.bag.open('all', 'me', t.id); }]] : []),
      ...(G.mentor?.can(t) ? [['🎓', 'Взять в ученики', () => { this.close(); G.mentor.take(t.id); }]] : []),
      ['🪪', 'Показать паспорт', () => this.run(`/pass ${id}`)],
      ['📜', 'Показать лицензии', () => this.run(`/lic ${id}`)],
      ['🤝', 'Пожать руку', () => this.rp(`пожал руку ${t.name}`, 'wave')],
      ['👋', 'Поприветствовать', () => this.rp(`поприветствовал ${t.name}`, 'wave')],
    ];
    let fac = [];
    if (F && isLaw(p.faction)) {
      fac = [
        ['⛓', t.cuffed || t.anim === 'cuffed' ? 'Снять наручники' : 'Надеть наручники', () => this.run(t.cuffed || t.anim === 'cuffed' ? `/uncuff ${id}` : `/cuff ${id}`)],
        ['🪪', 'Проверить документы', () => this.askDocs(t)],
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
      ...(t.kind === 'remote' && G.bag.has ? [] : [['🔫', 'Передать оружие', () => this.run(`/givegun ${id}`)]]),
      ['🤝', 'Оказать услугу', () => this.close() || G.svc?.menu()],
      ['⚔️', 'Вызвать на дуэль', () => this.run(`/duel ${id}`)],
      ['🎲', 'Бросить кубик', () => this.run('/dice')],
      ['🫂', 'Обнять', () => this.rp(`обнял ${t.name}`)],
      ['🙏', 'Попросить помощь', () => this.rp(`попросил ${t.name} о помощи`)],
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
    el.innerHTML = '<div class="ia-box"><div class="ia-hd"><div class="ia-av">👤</div><div><div class="ia-nm"></div><div class="ia-sub"></div></div><button class="ia-x" type="button" aria-label="Закрыть меню">✕</button></div>' +
      '<div class="ia-tabs"><button class="ia-tab on" type="button" data-k="common">Общее</button><button class="ia-tab" type="button" data-k="fac">Фракция</button><button class="ia-tab" type="button" data-k="other">Другое</button></div><div class="ia-list"></div></div>';
    el.querySelector('.ia-nm').textContent = t.kind === 'npc' ? (t.name || 'Гражданин') : (t.name + ' [' + t.id + ']');
    el.querySelector('.ia-sub').textContent = Math.round(Math.hypot(t.x - pl.x, t.z - pl.z)) + ' м' + (F ? ' · ' + F.name : '') + (t.kind === 'remote' ? ' · игрок' : '');
    const A = this.actions(t);
    const list = el.querySelector('.ia-list');
    const show = (key) => {
      el.querySelectorAll('.ia-tab').forEach((button) => button.classList.toggle('on', button.dataset.k === key));
      const emptyText = key === 'fac'
        ? (this.p.faction ? 'Для вашей фракции нет действий с этим человеком' : 'Вы не состоите во фракции')
        : 'Нет доступных действий';
      this.renderRadial(list, A[key], emptyText);
    };
    el.querySelectorAll('.ia-tab').forEach((button) => {
      button.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        sfx.click?.();
        show(button.dataset.k);
      });
    });
    el.querySelector('.ia-x').onclick = () => this.close();
    el.onclick = (event) => { if (event.target === el) this.close(); };
    el.querySelector('.ia-box').addEventListener('touchstart', (event) => event.stopPropagation(), { passive: true });
    (document.getElementById('game') || document.body).appendChild(el);
    show(A.common.length ? 'common' : 'fac');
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
    const s = await dialog({ title: `Штраф для ${t.name}`, text: 'Сумма от $50 до $10.000. Нарушитель заплатит сразу или в банкомате', input: { type: 'number', placeholder: 'Сумма, $', value: '500' }, ok: 'Далее', cancel: 'Отмена' });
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
    const canToggleSiren = !!(v?.hasSiren && isLaw(this.p?.faction));
    this.sirenBtn?.classList.toggle('hidden', !canToggleSiren);
    this.sirenBtn?.classList.toggle('on', !!v?.emergency);
    if (canToggleSiren) this.sirenBtn?.setAttribute('aria-label', v.emergency ? 'Выключить мигалки' : 'Включить мигалки');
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
