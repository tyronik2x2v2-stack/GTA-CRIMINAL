// Территории банд (гангзоны): владельцы, войны за территорию («капт»), доход, подпись зоны у миникарты.
// Онлайн (сервер с аккаунтами) — всё решает сервер (server/territory.js), клиент только показывает.
// Оффлайн — состояние в localStorage, защитники — NPC банд, ИИ-банды иногда воюют между собой.
import { G, rand, randi, pick, fmtMoney } from './state.js';
import { ZONES, ZONE_BY_ID, zoneAt, inZone, neighbors, GANGS, ZONE_COLORS, GANG_SHORT, CAPTURE, initialOwners, countZones } from './zones.js';
import { FACTIONS } from './factions.js';
import { notify, msgBox, dialog, $ } from './ui.js';
import { chat } from './chat.js';
import { sfx } from './audio.js';

export { ZONES, ZONE_COLORS, GANG_SHORT, GANGS, zoneAt, countZones };
const LS = () => (G.world?.gta ? 'vx_territory_sa_v1' : 'vx_territory_v1');

// общее состояние (читает карта). rev растёт при любой смене владельцев/войн.
export const terr = { owners: {}, wars: new Map(), cd: {}, rev: 0 };
export const zoneColor = (g) => ZONE_COLORS[g] || FACTIONS[g]?.color || '#adb5bd';
export const gangName = (g) => GANG_SHORT[g] || FACTIONS[g]?.tag || 'Ничья';
const isGangF = (f) => GANGS.includes(f);
const myGang = () => (isGangF(G.profile?.faction) ? G.profile.faction : null);
const bump = () => { terr.rev++; };

export function districtName(zn) {
  if (G.world?.gta) return G.world.zoneName(zn.cx, zn.cz) || 'Лос-Сантос';
  const L = G.world?.districtLabels || [];
  let best = '', bd = 1e9;
  for (const [n, x, z] of L) { const d = Math.hypot(x - zn.cx, z - zn.cz); if (d < bd) { bd = d; best = n; } }
  return best ? best[0] + best.slice(1).toLowerCase() : '';
}

function loadLocal() {
  let s = null;
  try { s = JSON.parse(localStorage.getItem(LS()) || 'null'); } catch { s = null; }
  terr.owners = s?.owners && typeof s.owners === 'object' ? s.owners : initialOwners();
  terr.cd = s?.cd || {};
  bump();
}
function saveLocal() { try { localStorage.setItem(LS(), JSON.stringify({ owners: terr.owners, cd: terr.cd })); } catch { /* нет места */ } }

// ---------- Сообщения сервера ----------
export function onTerrNet(m) {
  const my = myGang();
  switch (m.a) {
    case 'state':
      terr.owners = m.owners || {};
      for (const w of terr.wars.values()) cleanupWar(w);
      terr.wars.clear();
      for (const w of m.wars || []) terr.wars.set(w.zone, { ...w, end: Date.now() + w.left });
      bump();
      break;
    case 'war': {
      const old = terr.wars.get(m.war.zone);
      terr.wars.set(m.war.zone, { ...(old || {}), ...m.war, end: Date.now() + m.war.left });
      bump();
      if (!old) {
        const zn = ZONE_BY_ID.get(m.war.zone);
        if (my && m.war.def === my) { notify(`На вашу территорию ${zn.code} напали ${gangName(m.war.att)}! Защитите её`, 'err', 6000); sfx.wanted?.(); }
        else if (my && m.war.att === my) { notify(`Ваша банда начала захват ${zn.code}. Все на территорию!`, 'info', 5000); sfx.wanted?.(); }
      }
      break;
    }
    case 'end': {
      terr.wars.delete(m.zone);
      if (m.owner) terr.owners[m.zone] = m.owner; else delete terr.owners[m.zone];
      bump();
      if (my && (m.att === my || m.def === my)) {
        const good = (m.att === my) === !!m.win;
        notify(good ? 'Победа! Территория за вашей бандой' : 'Территория потеряна…', good ? 'ok' : 'err', 5000);
        if (good) sfx.levelup?.();
      }
      break;
    }
    case 'fail': notify(m.text, 'err'); break;
    case 'pay':
      G.gp?.addMoney(m.sum, 'доход с территорий');
      chat.addLine(`[Общак] Доход с территорий банды (${m.zones}): +${fmtMoney(m.sum)}`, '#51cf66');
      break;
    case 'reward':
      G.gp?.addMoney(m.sum, 'за войну за территорию');
      G.factions?.addFexp?.(3);
      break;
  }
}

function cleanupWar(w) {
  for (const m of [...(w.foes || []), ...(w.allies || [])]) { m.fight = 0; m.target = null; }
}

// ---------- Игровая логика ----------
export class Territory {
  constructor(gp) {
    this.gp = gp;
    this.server = !!G.net?.isServer;
    this.cur = undefined;
    this.incomeT = 0;
    this.aiT = rand(240, 420);
    this.uiT = 0;
    if (this.server) { terr.owners = {}; bump(); } else loadLocal();
    this.buildUi();
    G.territory = this;
  }

  get p() { return G.profile; }

  buildUi() {
    const wrap = $('minimap-wrap');
    if (wrap && !$('zone-label')) {
      const d = document.createElement('div');
      d.id = 'zone-label'; d.className = 'hidden';
      d.innerHTML = '<i></i><div><b></b><span></span></div>';
      wrap.appendChild(d);
    }
    if (!$('war-bar')) {
      const d = document.createElement('div');
      d.id = 'war-bar'; d.className = 'hidden';
      d.innerHTML = '<div class="wb-title"></div><div class="wb-row"><span class="wb-a"></span><div class="wb-mid"><div class="wb-bar"><div class="wb-fill"></div></div><div class="wb-time"></div></div><span class="wb-d"></span></div>';
      ($('game') || document.body).appendChild(d);
    }
  }

  owner(zn) { return zn ? terr.owners[zn.id] || null : null; }

  update(dt) {
    const pl = G.player;
    if (!pl) return;
    const zn = zoneAt(pl.x, pl.z);
    const id = zn ? zn.id : null;
    const own = this.owner(zn);
    const key = id + ':' + own + ':' + terr.wars.has(id) + ':' + (G.interior ? 1 : 0) + (G.world?.gta ? ':' + G.world.zoneName(pl.x, pl.z) : '');
    if (key !== this.cur) {
      const enterNew = !this.cur || this.cur.split(':')[0] !== String(id);
      this.cur = key;
      this.showLabel(zn, own, enterNew);
    }
    if (!this.server) {
      for (const w of [...terr.wars.values()]) this.updateLocalWar(w, dt);
      this.aiT -= dt;
      if (this.aiT <= 0) { this.aiT = rand(300, 540); this.aiWar(); }
      // доход с территорий (оффлайн): раз в N минут игры
      this.incomeT += dt;
      if (this.incomeT >= CAPTURE.incomeEveryMin * 60) {
        this.incomeT = 0;
        const g = myGang(), n = g ? countZones(terr.owners)[g] : 0;
        if (n) { this.gp.addMoney(n * CAPTURE.incomePerZone, 'доход с территорий'); chat.addLine(`[Общак] Доход с территорий банды (${n}): +${fmtMoney(n * CAPTURE.incomePerZone)}`, '#51cf66'); }
      }
    }
    this.uiT -= dt;
    if (this.uiT <= 0) { this.uiT = 0.2; this.updateWarBar(); }
  }

  showLabel(zn, own, pulse) {
    const el = $('zone-label');
    if (!el) return;
    if (!zn && G.world?.gta && !G.interior) { // вне территорий банд — только название района
      const n = G.world.zoneName(G.player.x, G.player.z);
      el.classList.toggle('hidden', !n); el.classList.remove('war');
      el.style.setProperty('--zc', '#adb5bd'); el.querySelector('i').style.background = '#adb5bd';
      el.querySelector('b').textContent = n || ''; el.querySelector('b').style.color = '#dee2e6'; el.querySelector('span').textContent = '';
      return;
    }
    if (!zn || G.interior) { el.classList.add('hidden'); return; }
    el.classList.remove('hidden');
    const war = terr.wars.get(zn.id);
    const col = own ? zoneColor(own) : '#adb5bd';
    el.style.setProperty('--zc', col);
    el.querySelector('i').style.background = col;
    el.querySelector('b').textContent = war ? '⚔ Война за район' : own ? gangName(own) : 'Ничья территория';
    el.querySelector('b').style.color = war ? '' : own ? col : '#dee2e6';
    el.querySelector('span').textContent = `${zn.code} · ${G.world?.gta ? G.world.zoneName(G.player.x, G.player.z) || '' : districtName(zn)}`;
    el.classList.toggle('war', !!war);
    if (pulse) { el.classList.remove('pulse'); void el.offsetWidth; el.classList.add('pulse'); }
  }

  updateWarBar() {
    const bar = $('war-bar');
    if (!bar) return;
    const pl = G.player, my = myGang();
    let w = null;
    for (const x of terr.wars.values()) {
      const zn = ZONE_BY_ID.get(x.zone);
      if (inZone(zn, pl.x, pl.z) || (my && (x.att === my || x.def === my))) { w = x; break; }
    }
    bar.classList.toggle('hidden', !w);
    if (!w) return;
    const zn = ZONE_BY_ID.get(w.zone);
    const left = Math.max(0, (w.end - Date.now()) / 1000);
    bar.querySelector('.wb-title').textContent = `Война за территорию ${zn.code}`;
    const a = bar.querySelector('.wb-a'), d = bar.querySelector('.wb-d');
    a.textContent = `${gangName(w.att)} ${w.na ?? 0}`; a.style.color = zoneColor(w.att);
    d.textContent = `${w.nd ?? 0} ${w.def ? gangName(w.def) : 'Ничья'}`; d.style.color = w.def ? zoneColor(w.def) : '#ced4da';
    bar.querySelector('.wb-fill').style.width = (100 * (1 - left / (w.dur / 1000))).toFixed(1) + '%';
    bar.querySelector('.wb-fill').style.background = zoneColor(w.att);
    bar.querySelector('.wb-time').textContent = `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}${inZone(zn, pl.x, pl.z) ? '' : ' · вы вне территории'}`;
  }

  // ---------- Захват ----------
  capture() {
    const p = this.p, pl = G.player, g = myGang();
    if (!g) { notify('Захватывать территории могут только банды и мафия', 'err'); return; }
    if ((p.frank || 1) < CAPTURE.minRank) { notify(`Начать захват можно с ${CAPTURE.minRank} ранга (${FACTIONS[g].ranks[CAPTURE.minRank - 1]})`, 'err'); return; }
    const zn = zoneAt(pl.x, pl.z);
    if (!zn) { notify('Здесь нет территории банд. Откройте карту (M) — квадраты банд', 'err'); return; }
    if (this.owner(zn) === g) { notify('Это уже территория вашей банды', 'err'); return; }
    if (terr.wars.has(zn.id)) { notify('За эту территорию уже идёт война', 'err'); return; }
    if (this.server) { this.gp.save(); G.net.send({ t: 'terr', a: 'capture' }); return; }
    if ([...terr.wars.values()].some((w) => w.player)) { notify('Вы уже участвуете в войне', 'err'); return; }
    if (G.gp?.dead || G.gp?.arrested) return;
    const now = Date.now();
    if ((terr.cd[zn.id] || 0) > now) { notify(`Территорию можно атаковать через ${Math.ceil((terr.cd[zn.id] - now) / 60000)} мин.`, 'err'); return; }
    if ((p.captureCd || 0) > now) { notify(`Следующий захват через ${Math.ceil((p.captureCd - now) / 1000)} сек.`, 'err'); return; }
    p.captureCd = now + CAPTURE.playerCdMin * 60000;
    this.startLocalWar(zn, g, this.owner(zn), 'att');
  }

  startLocalWar(zn, att, def, side) {
    const dur = CAPTURE.offlineSec;
    const w = { zone: zn.id, att, def, end: Date.now() + dur * 1000, dur: dur * 1000, na: 0, nd: 0, foes: [], allies: [], player: side, away: 0, spawned: false, local: true };
    terr.wars.set(zn.id, w);
    bump();
    const F = G.factions;
    if (side === 'att') {
      const pl = G.player;
      if (def && F) for (let i = 0; i < 4; i++) this.spawnIn(w, zn, def, pl.x, pl.z, 18, 28, true);
      if (F) for (let i = 0; i < 2; i++) {
        const m = F.spawnMember(att, pl.x + rand(-3, 3), pl.z + rand(-3, 3), false);
        m.tmp = true; m.ally = true; w.allies.push(m);
      }
      w.spawned = true;
      chat.addLine(`[Война] ${gangName(att)} начали захват территории ${zn.code}${def ? ' у банды ' + gangName(def) : ''}! Удержите её ${dur} сек.`, '#ff6b6b');
      notify(def ? 'Захват начат! Защитники идут к вам — их должно остаться меньше, чем вас' : 'Захват начат! Оставайтесь на территории', 'info', 5000);
      sfx.wanted?.();
      G.crime?.witnessed?.('Бандитские разборки', 1, 0.5);
    } else {
      chat.addLine(`[Война] ${gangName(att)} напали на территорию ${zn.code}${def ? ' банды ' + gangName(def) : ''}!`, '#ff8787');
      if (side === 'def') {
        notify(`На вашу территорию ${zn.code} напали ${gangName(att)}! Метка GPS поставлена`, 'err', 6000);
        if (!G.job?.target) G.waypoint = { x: zn.cx, z: zn.cz };
        sfx.wanted?.();
      }
    }
  }

  spawnIn(w, zn, g, x, z, r0, r1, foe) {
    const a = rand(0, Math.PI * 2), r = rand(r0, r1);
    const px = Math.min(zn.x1 - 4, Math.max(zn.x0 + 4, x + Math.cos(a) * r));
    const pz = Math.min(zn.z1 - 4, Math.max(zn.z0 + 4, z + Math.sin(a) * r));
    const m = G.factions.spawnMember(g, px, pz, false);
    m.tmp = true;
    if (foe) { m.fight = 999; m.target = G.player; w.foes.push(m); }
    return m;
  }

  // ИИ-банды оффлайн иногда нападают на соседние территории (в том числе на вашу)
  aiWar() {
    if (terr.wars.size >= 2) return;
    const now = Date.now();
    const cands = [];
    for (const zn of ZONES) {
      const o = terr.owners[zn.id];
      if (terr.wars.has(zn.id) || (terr.cd[zn.id] || 0) > now) continue;
      for (const nb of neighbors(zn)) {
        const g = terr.owners[nb.id];
        if (g && g !== o && !terr.wars.has(nb.id)) cands.push([zn, g, o || null]);
      }
    }
    if (!cands.length) return;
    // чаще всего — на территорию банды игрока, чтобы было что защищать
    const my = myGang();
    const mine = cands.filter((c) => c[2] === my && c[1] !== my);
    const [zn, att, def] = my && mine.length && Math.random() < 0.5 ? pick(mine) : pick(cands);
    if (att === my) return; // за банду игрока нападает сам игрок
    this.startLocalWar(zn, att, def, def && def === my ? 'def' : null);
  }

  updateLocalWar(w, dt) {
    const zn = ZONE_BY_ID.get(w.zone), pl = G.player, gp = this.gp;
    const alive = (m) => !(m.down > 0) && inZone(zn, m.x, m.z);
    const meIn = !gp.dead && !gp.arrested && inZone(zn, pl.x, pl.z);
    // защита своей территории: нападающие появляются, когда игрок пришёл на неё
    if (w.player === 'def' && !w.spawned && meIn && G.factions) {
      w.spawned = true;
      for (let i = 0; i < 3; i++) this.spawnIn(w, zn, w.att, pl.x, pl.z, 20, 30, true);
      w.allies.push(...[0, 1].map(() => { const m = G.factions.spawnMember(w.def, pl.x + rand(-3, 3), pl.z + rand(-3, 3), false); m.tmp = true; m.ally = true; return m; }));
    }
    const foes = w.foes.filter(alive), allies = w.allies.filter(alive);
    for (const a of w.allies) {
      if (a.down > 0 || (a.fight > 0 && a.target && !(a.target.down > 0))) continue;
      const t = foes[0];
      if (t) { a.fight = 999; a.target = t; } else a.fight = 0;
    }
    for (const f of foes) if (!(f.fight > 0) && meIn) { f.fight = 999; f.target = pl; }
    const mine = (meIn ? 1 : 0) + allies.length;
    if (w.player === 'att') { w.na = mine; w.nd = foes.length; }
    else if (w.player === 'def' && w.spawned) { w.na = foes.length; w.nd = mine; }
    if (w.player === 'att') {
      w.away = meIn ? 0 : w.away + dt;
      if (gp.dead || gp.arrested || w.away > 10) { this.endLocalWar(w, false, gp.dead ? 'вы выбыли из боя' : 'вы покинули территорию'); return; }
      if (w.def && !foes.length && w.end - Date.now() > 10000) { w.end = Date.now() + 10000; notify('Защитники повержены! Удержите территорию 10 секунд', 'ok'); }
    }
    if (Date.now() < w.end) return;
    let win;
    if (w.player === 'att') win = meIn && w.na > w.nd;
    else if (w.player === 'def' && w.spawned) win = !(meIn && w.nd >= w.na) && w.na > 0;
    else win = Math.random() < (w.player === 'def' ? 0.4 : 0.45);
    this.endLocalWar(w, win);
  }

  endLocalWar(w, win, why = '') {
    terr.wars.delete(w.zone);
    cleanupWar(w);
    const zn = ZONE_BY_ID.get(w.zone);
    terr.cd[w.zone] = Date.now() + CAPTURE.zoneCdMin * 60000;
    if (win) terr.owners[w.zone] = w.att;
    saveLocal();
    bump();
    const col = win ? '#51cf66' : '#ff8787';
    chat.addLine(win ? `[Война] ${gangName(w.att)} захватили территорию ${zn.code}` : `[Война] Захват ${zn.code} провален${why ? ': ' + why : ''} — ${w.def ? gangName(w.def) + ' удержали территорию' : 'территория осталась ничьей'}`, col);
    if (w.player) {
      const good = (w.player === 'att') === win;
      if (good) {
        sfx.levelup?.();
        this.gp.addMoney(1500, 'за войну за территорию');
        G.factions?.addFexp?.(3);
        if (w.player === 'att') this.p.turfs = (this.p.turfs || 0) + 1;
        notify(w.player === 'att' ? `Территория ${zn.code} захвачена! +$1.500` : `Территория ${zn.code} удержана! +$1.500`, 'ok', 5000);
      } else notify(w.player === 'att' ? 'Захват провален' : `Территория ${zn.code} потеряна`, 'err', 4000);
      this.gp.save?.();
    }
    this.cur = undefined;
  }

  // ---------- Меню / команды ----------
  menu() {
    const g = myGang(), n = countZones(terr.owners);
    const lines = GANGS.map((x) => `${gangName(x)}: ${n[x]} терр.${x === g ? '  ← вы' : ''}`).join('\n');
    const pl = G.player, zn = zoneAt(pl.x, pl.z);
    const items = [{ label: 'Открыть карту территорий', a: 'map' }];
    if (g) items.unshift({ label: zn ? `Начать захват ${zn.code} (/capture)` : 'Начать захват (встаньте на территорию)', a: 'cap', color: '#ff8787' });
    const wars = [...terr.wars.values()].map((w) => `⚔ ${ZONE_BY_ID.get(w.zone).code}: ${gangName(w.att)} → ${w.def ? gangName(w.def) : 'ничья'}`).join('\n');
    dialog({
      title: 'Территории банд',
      text: `${lines}\nНичьих: ${ZONES.length - GANGS.reduce((s, x) => s + n[x], 0)}${wars ? '\n\n' + wars : ''}\n\nЗахват: участник банды с ${CAPTURE.minRank} ранга встаёт на чужую или ничью территорию и вводит /capture. Побеждает сторона, у которой к концу таймера больше живых бойцов на территории. Каждые ${CAPTURE.incomeEveryMin} мин. банда получает $${CAPTURE.incomePerZone} за каждую территорию.`,
      items,
    }).then((r) => {
      if (!r.ok) return;
      if (r.item.a === 'cap') this.capture();
      if (r.item.a === 'map') import('./map.js').then((m) => m.openBigMap({ territories: true }));
    });
  }

  commands() {
    return {
      capture: () => this.capture(),
      capt: () => this.capture(),
      zones: () => this.menu(),
      territory: () => this.menu(),
      terreset: () => {
        if (this.server) { G.net.cmd('terreset', []); return; }
        for (const w of [...terr.wars.values()]) { cleanupWar(w); terr.wars.delete(w.zone); }
        terr.owners = initialOwners(); terr.cd = {}; saveLocal(); bump();
        msgBox('Территории', 'Территории сброшены к стартовым');
      },
    };
  }
}
