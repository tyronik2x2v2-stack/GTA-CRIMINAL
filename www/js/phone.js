// Игровой телефон: приложения статистики, GPS, банка, транспорта, работы, настроек.
import { G, fmtMoney } from './state.js';
import { $, notify, openBigMap, expNeed } from './ui.js';
import { input } from './input.js';
import { sfx } from './audio.js';
import { CAR_MODELS } from './models.js';
import { chat } from './chat.js';
import { isLaw, FACTIONS } from './factions.js';
import { isNewYear } from './winter.js';
import { fineCount, fineSum, markAtm } from './fines.js';
import { SIGN_PRICE, fare } from './taxi.js';
import { appIcon } from './appicons.js';
import { jobXpList } from './jobxp.js';
import { admp } from './adminpanel.js';

const APPS = [
  ['nb', '⭐', 'Новичку', '#f08c00', () => !!G.nb?.has()],
  ['fun', '🏁', 'Гонки и трюки', '#e03131', () => !!G.world?.gta],
  ['pals', '🤝', 'Друзья', '#1098ad', () => !!G.pals?.s],
  ['ny', '🎄', 'Новый год', '#c92a2a', () => isNewYear()],
  ['stats', '👤', 'Профиль', '#5c7cfa'],
  ['gps', '📍', 'GPS', '#20c997'],
  ['map', '🗺', 'Карта', '#40c057'],
  ['bank', '💳', 'Банк', '#2f9e44'],
  ['cars', '🚗', 'Транспорт', '#1c7ed6'],
  ['job', '💼', 'Работа', '#f08c00'],
  ['taxi', '🚕', 'Такси', '#fcc419'],
  ['house', '🏠', 'Дом', '#e8590c'],
  ['inv', '🎒', 'Инвентарь', '#9c36b5'],
  ['donate', '💎', 'Донат', '#e67700'],
  ['biz', '🏪', 'Бизнес', '#0ca678'],
  ['market', '🛒', 'Рынок', '#d9480f'],
  ['fam', '👪', 'Семья', '#7048e8'],
  ['ach', '🏆', 'Достижения', '#f59f00'],
  ['police102', '🚓', 'Полиция 102', '#364fc7'],
  ['org', '🏛', 'Фракция', '#5f3dc4'],
  ['admin', '🛡️', 'Админ', '#fa5252', () => (G.admin || 0) > 0],
  ['wanted', '⭐', 'Розыск', '#c92a2a', () => isLaw(G.profile.faction)],
  ['anim', '🎭', 'Анимации', '#d6336c'],
  ['help', '❓', 'Помощь', '#868e96'],
  ['settings', '⚙️', 'Настройки', '#495057'],
  ['exit', '🚪', 'В меню', '#c92a2a'],
];

// ближайший объект нужного типа (на большой карте их несколько)
const spot = (q) => ({ x: Number.isFinite(q?.doorX) ? q.doorX : q?.x, z: Number.isFinite(q?.doorZ) ? q.doorZ : q?.z });
const nearestPoi = (type) => G.world.pois.filter((q) => q.type === type).sort((a, b) => Math.hypot(a.x - G.player.x, a.z - G.player.z) - Math.hypot(b.x - G.player.x, b.z - G.player.z))[0];

export class Phone {
  constructor(gp, hooks) {
    this.gp = gp;
    this.hooks = hooks;
    this.isOpen = false;
    $('phone').addEventListener('click', (e) => { if (e.target.id === 'phone') this.close(); });
    $('phone-home').onclick = () => this.home();
  }

  toggle() { this.isOpen ? this.close() : this.open(); }

  open(app) {
    this.isOpen = true;
    input.enabled = false;
    $('phone').classList.remove('hidden');
    sfx.open();
    if (app) this.app(app); else this.home();
  }

  close() {
    this.isOpen = false;
    input.enabled = true;
    this.snow(false);
    $('phone').classList.add('hidden');
  }

  home() {
    const s = $('phone-screen');
    const p = G.profile, t = Math.floor(G.time || 0);
    const hh = String(Math.floor(t / 60)).padStart(2, '0'), mm = String(t % 60).padStart(2, '0');
    const ny = isNewYear();
    const apps = APPS.filter((a) => !a[4] || a[4]());
    s.innerHTML = `<div class="ph-widget"><div class="ph-clock">${hh}:${mm}</div><div class="ph-sub">${p.name} ${ny ? '🎄' : '·'} ${'★'.repeat(p.level)}</div>`
      + `<div class="ph-money"><span>💵 ${fmtMoney(p.cash)}</span><span>💳 ${fmtMoney(p.bank)}</span></div></div>`
      + `<div class="ph-search"><input id="ph-search" placeholder="Поиск приложения" autocomplete="off"></div>`
      + `<div class="apps" id="ph-apps">${apps.map(([id, ic, name, col]) => `<button class="app" data-app="${id}"><i style="background:${col}">${appIcon(id, ic)}</i>${name}</button>`).join('')}</div>`;
    this.snow(ny);
    const paint = (q) => {
      q = (q || '').trim().toLowerCase();
      const list = q ? apps.filter(([, , name]) => name.toLowerCase().includes(q)) : apps;
      const box = $('ph-apps');
      box.innerHTML = list.length ? list.map(([id, ic, name, col]) => `<button class="app" data-app="${id}"><i style="background:${col}">${appIcon(id, ic)}</i>${name}</button>`).join('') : '<div class="ph-none">Ничего не найдено</div>';
      box.querySelectorAll('.app').forEach((b) => (b.onclick = () => { sfx.click(); this.app(b.dataset.app); }));
    };
    const inp = $('ph-search');
    inp.oninput = () => paint(inp.value);
    paint('');
  }

  // новогодний снег на экране телефона (только в сезон)
  snow(on) {
    const body = document.querySelector('.phone-body');
    if (!body) return;
    const old = body.querySelector('.ph-snow');
    if (old) old.remove();
    if (!on) return;
    const d = document.createElement('div');
    d.className = 'ph-snow';
    for (let i = 0; i < 16; i++) {
      const f = document.createElement('i');
      f.style.left = (i * 6.2 + Math.random() * 4) + '%';
      f.style.animationDelay = (Math.random() * 6) + 's';
      f.style.animationDuration = (5 + Math.random() * 4) + 's';
      d.appendChild(f);
    }
    body.appendChild(d);
  }

  page(title, html) {
    const s = $('phone-screen');
    this.snow(false);
    s.innerHTML = `<div class="ph-title"><button class="ph-back">‹</button><span>${title}</span></div><div class="ph-page">${html}</div>`;
    s.scrollTop = 0;
    s.querySelector('.ph-back').onclick = () => { sfx.click(); this.home(); };
    return s;
  }

  rows(list) {
    return list.map(([l, r, act]) => `<div class="ph-row${act ? ' click' : ''}"${act ? ` data-act="${act}"` : ''}><span>${l}</span><b>${r ?? ''}</b></div>`).join('');
  }

  bind(s, handlers) {
    s.querySelectorAll('[data-act]').forEach((el) => (el.onclick = () => { sfx.click(); handlers[el.dataset.act]?.(); }));
  }

  app(id) {
    const p = G.profile, gp = this.gp;
    switch (id) {
      case 'stats': {
        const h = Math.floor(p.playedMin / 60), m = Math.floor(p.playedMin % 60);
        this.page('Профиль', this.rows([
          ['Имя', p.name], ['ID', G.playerId], ['Сервер', G.serverName], ['Уровень', p.level], ['Опыт', `${p.exp}/${expNeed(p.level)}`],
          ['Наличные', fmtMoney(p.cash)], ['Банк', fmtMoney(p.bank)], ['Здоровье', Math.round(p.health)], ['Сытость', Math.round(p.hunger)],
          ['Права (B)', p.licenses.car ? 'есть' : 'нет'], ['Работа', G.job ? G.job.name : 'безработный'],
          ['Организация', p.faction ? `${G.factions.f.name} (${G.factions.rankName()})` : 'нет'], ['Розыск', G.crime?.wanted ? '★'.repeat(G.crime.wanted) : 'нет'], ['В игре', `${h} ч ${m} мин`],
        ]));
        break;
      }
      case 'gps': {
        const CATS = [
          ['near', '📍', 'Ближайшие'],
          ['main', '⭐', 'Важные места'],
          ['job', '💼', 'Работы'],
          ['car', '🚗', 'Транспорт'],
          ['fun', '🎲', 'Отдых'],
          ['org', '🏛', 'Организации'],
        ];
        const OF = {
          main: ['cityhall', 'bank', 'hospital', 'police', 'gov', 'jail', 'station', 'spawn'],
          job: ['loader', 'miner', 'taxi', 'courier', 'garbage', 'bus', 'gardener', 'porter', 'pizza', 'thief', 'truck', 'guard', 'rent'],
          car: ['dealer', 'tuning', 'gas', 'school', 'park'],
          fun: ['casino', 'arena', 'race', 'gunshop'],
          org: ['gang_north', 'gang_south', 'gang_east', 'mafia', 'fbi', 'army', 'news', 'fire', 'camp'],
        };
        const pl = G.player, all = G.world.pois.filter((x) => x.type !== 'atm' && Number.isFinite(x.x));
        const dist = (x) => Math.hypot(x.x - pl.x, x.z - pl.z);
        let tab = this.gpsTab || 'near';
        const draw = () => {
          let list = tab === 'near' ? [...all].sort((a, b) => dist(a) - dist(b)).slice(0, 10)
            : all.filter((x) => OF[tab]?.includes(x.type)).sort((a, b) => dist(a) - dist(b));
          if (!G.world.gta) list = list.slice(0, 24);
          const tabs = CATS.map(([k, ic, name]) => `<button class="ph-tab${k === tab ? ' on' : ''}" data-tab="${k}"><i>${ic}</i>${name}</button>`).join('');
          const body = list.length
            ? this.rows(list.map((x, i) => [`${x.icon || '📍'} ${x.name}`, Math.round(dist(x)) + ' м', 'p' + i]))
            : '<div class="ph-none">Здесь пока ничего нет</div>';
          const s = this.page('GPS', `<div class="ph-tabs">${tabs}</div>` + body
            + this.rows([['🗺 Открыть большую карту', '', 'big'], ['❌ Убрать метку', '', 'clear']]));
          const h = { clear: () => { G.waypoint = null; notify('Метка удалена', 'info'); }, big: () => { this.close(); openBigMap(); } };
          list.forEach((x, i) => (h['p' + i] = () => { G.waypoint = { x: Number.isFinite(x.doorX) ? x.doorX : x.x, z: Number.isFinite(x.doorZ) ? x.doorZ : x.z }; notify('Метка GPS: ' + x.name + ' · ' + Math.round(dist(x)) + ' м', 'ok'); this.close(); }));
          this.bind(s, h);
          s.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => { sfx.click(); tab = this.gpsTab = b.dataset.tab; draw(); }));
        };
        draw();
        break;
      }
      case 'map': this.close(); openBigMap(); break;
      case 'donate': this.close(); G.don?.open(); break;
      case 'biz': case 'ach': this.close(); G.biz.open(id); break;
      case 'market': this.close(); G.market.open(); break;
      case 'fam': this.close(); G.fam.open(); break;
      case 'nb': this.close(); G.nb.open(); break;
      case 'pals': this.close(); G.pals.open(); break;
      case 'fun': this.close(); G.fun.open(); break;
      case 'ny': this.close(); G.holiday.open(); break;
      case 'bank': {
        const nf = fineCount();
        const s = this.page('Банк', this.rows([['Счёт', fmtMoney(p.bank)], ['Наличные', fmtMoney(p.cash)], ['🏦 Депозит и кредит', G.bankSrv?.debt ? 'долг ' + fmtMoney(G.bankSrv.debt) : G.bankSrv?.dep ? fmtMoney(G.bankSrv.dep) : 'в банке', 'dep'], ['🧾 Штрафы', nf ? `${nf} · ${fmtMoney(fineSum())}` : 'нет', 'fines'], ['📤 Перевод по ID', '', 'tr'], ['🏧 Ближайший банкомат', '', 'atm']]));
        this.bind(s, {
          tr: () => { this.close(); G.gp.bankPay(); },
          dep: () => { this.close(); G.gp.bankDep(); },
          fines: () => { this.close(); if (nf) G.gp.bank(false); else markAtm('Неоплаченных штрафов нет. Ближайший банкомат: '); },
          atm: () => { markAtm(); this.close(); },
        });
        break;
      }
      case 'cars': {
        const list = p.cars.map((c, i) => [CAR_MODELS[c.model]?.name || c.model, '📲 вызвать', 'c' + i]); if (list.length) list.push(['🔧 Гараж: продать, вызвать', `${list.length}/${G.don?.slots || 10}`, 'garage'], ['🛠 Мастерская тюнинга', '📍 GPS', 'tune']);
        const s = this.page('Транспорт', list.length ? this.rows(list) : '<div class="ph-row">Нет транспорта. Купите в автосалоне.</div>' + this.rows([['📍 Автосалон', '', 'dealer'], gp.freeRide() ? ['🛵 Скутер новичка', 'бесплатно', 'scoot'] : ['🛵 Аренда скутера', '', 'rent']]));
        const h = {
          garage: () => { this.close(); gp.carMenu(); },
          tune: () => { const d = nearestPoi('tuning'); if (d) { G.waypoint = spot(d); notify(`GPS: ${d.name}`, 'ok'); } this.close(); },
          dealer: () => { const d = nearestPoi('dealer'); G.waypoint = spot(d); this.close(); },
          scoot: () => { this.close(); if (G.player.vehicle || G.interior) notify('Сначала выйдите на улицу', 'err'); else gp.rent(); },
          rent: () => { const d = nearestPoi('rent'); G.waypoint = spot(d); this.close(); },
        };
        p.cars.forEach((c, i) => (h['c' + i] = () => { gp.spawnOwnedCar(i); this.close(); }));
        this.bind(s, h);
        break;
      }
      case 'job': {
        const my = jobXpList(p).map((j) => [`${j.name} · разряд ${j.lvl}`, `опыт ${j.xp} · +${j.plus} %`]);
        const pay = gp.paydayLeft();
        const s = this.page('Работа', (G.job
          ? this.rows([['Должность', G.job.name], ['Заработано', fmtMoney(G.job.earned)], ['Выполнено', G.job.count], ['🚫 Уволиться', '', 'quit']])
          : this.rows([['Вы безработный', ''], ['📍 Центр занятости (мэрия)', '', 'list']]))
          + `<div class="ph-sub">Мои работы и разряды</div>`
          + (my.length ? this.rows(my) : '<div class="ph-none">Вы ещё не работали</div>')
          + `<div class="ph-sub">PayDay</div>`
          + this.rows([['Наиграно всего', `${pay.played} мин`], ['Следующий PayDay', `через ${pay.min} мин`], ['Как это работает', `каждые ${pay.every} минут по серверному расписанию, если отыграно ${gp.PAY_NEED} мин`]]));
        this.bind(s, { quit: () => { gp.quitJob(); this.close(); }, list: () => { this.close(); gp.jobsList(); } });
        break;
      }
      case 'taxi': {
        const t = G.taxi, v = t.ownCar(), sign = !!v?.taxiSign, online = G.online || G.mp;
        const rows = [];
        if (!sign) rows.push(['Шашка такси на свою машину', fmtMoney(SIGN_PRICE), 'sign']);
        else rows.push(['Шашка такси', 'на машине ✅']);
        rows.push(['Смена', t.on ? 'вы на линии ✅' : 'не на линии']);
        if (sign) rows.push([t.on ? '🔴 Закончить смену' : '🟢 Выйти на смену', '', 'duty']);
        if (t.on) {
          rows.push(['Заработано за смену', fmtMoney(t.earned)], ['Поездок', t.done]);
          const list = t.list;
          if (!list.length) rows.push(['Заказов пока нет — ждём вызовы', '']);
          for (const o of list) {
            const d = Math.hypot(o.from.x - G.player.x, o.from.z - G.player.z);
            rows.push([`${o.bot ? '🧍' : '👤'} ${o.who}: ${o.from.name} → ${o.to.name} · ${Math.round(d)} м`, fmtMoney(o.sum), 'take:' + o.id]);
          }
          if (t.order) rows.push(['▶️ Текущий заказ', t.order.who, 'cur'], ['✖ Отменить заказ', '', 'cancel']);
        }
        rows.push(['— Пассажирам —', '']);
        if (t.call) rows.push(['Ваше такси', t.call.by ? `${t.call.by} · ${t.call.state}` : 'ищем водителя…', 'cancelcall'], ['Отменить вызов', '', 'cancelcall2']);
        else rows.push(['🚕 Вызвать такси к себе', online ? 'заказ уйдёт водителям' : 'только в сетевой игре', 'call']);
        const s = this.page('Такси', this.rows(rows));
        this.bind(s, {
          sign: () => { const e = t.putSign(); if (e) notify(e, 'err'); else notify('Шашка такси поставлена', 'ok'); this.app('taxi'); },
          duty: () => { t.duty(!t.on); this.app('taxi'); },
          cur: () => { this.close(); if (t.order) G.waypoint = { x: t.order.from.x, z: t.order.from.z }; },
          cancel: () => { t.cancelOrder('Заказ отменён'); this.app('taxi'); },
          call: () => { if (t.callTaxi()) this.app('taxi'); },
          cancelcall: () => { t.cancelCall(); this.app('taxi'); },
          cancelcall2: () => { t.cancelCall(); this.app('taxi'); },
        });
        s.querySelectorAll('[data-act^="take:"]').forEach((el) => (el.onclick = () => { sfx.click(); t.take(el.dataset.act.slice(5)); this.app('taxi'); }));
        break;
      }
      case 'house': {
        const s = this.page('Дом', p.house != null ? this.rows([['Дом', '№' + p.house], ['📍 Метка домой', '', 'go']]) : this.rows([['У вас нет дома', ''], ['Дома продаются в жилых районах (зелёные маркеры)', '']]));
        this.bind(s, { go: () => { gp.goHome(); this.close(); } });
        break;
      }
      case 'inv': this.close(); gp.inventory(); break;
      case 'anim': this.close(); gp.animMenu(); break;
      case 'admin': this.close(); admp.open(); break;
      case 'wanted': this.close(); G.factions.wantedList(); break;
      case 'org': {
        const F = G.factions, f = F.f;
        if (!f) {
          const ORGS = [['police', '🚓'], ['fbi', '🕴'], ['army', '🎖'], ['gov', '🏛'], ['news', '📰'], ['fire', '🚒'], ['medic', '🚑'], ['mafia', '♠'], ['gang_north', '🟢'], ['gang_south', '🟣'], ['gang_east', '🟠']];
          const s = this.page('Организации штата', this.rows([['Вы не состоите в организации', ''], ...ORGS.map(([k, ic]) => [`${ic} ${FACTIONS[k].name} (${FACTIONS[k].minLevel} lvl${FACTIONS[k].license ? ' + права' : ''})`, '', k])]));
          const go = (k) => () => { const x = nearestPoi(FACTIONS[k].poi); if (x) { G.waypoint = spot(x); notify('Метка: ' + x.name, 'info'); } this.close(); };
          this.bind(s, Object.fromEntries(ORGS.map(([k]) => [k, go(k)])));
        } else {
          const s = this.page(f.name, this.rows([['Ранг', F.rankName()], ['Очки ранга', `${p.fexp}/${p.frank * 4}`], ['Зарплата / PayDay', fmtMoney(f.salary[p.frank - 1])], ['Форма', p.duty ? 'надета' : 'нет'], ['👕 Форма вкл/выкл', '', 'duty'], ['🚗 Служебный транспорт', '', 'car'], ...(f.mission ? [['📋 ' + f.mission, '', 'mis']] : []), ['🚪 Покинуть', '', 'leave']]));
          this.bind(s, { duty: () => { F.toggleDuty(); this.close(); }, car: () => { F.factionCar(p.faction); this.close(); }, mis: () => { F.commands().mission(); this.close(); }, leave: () => { this.close(); F.commands().quitfaction(); } });
        }
        break;
      }
      case 'police102': {
        const w = G.crime?.wanted || 0;
        const s = this.page('Полиция 102', `<div class="ph-row">📞 Дежурная часть слушает.</div>` + this.rows([['🚨 Сообщить о нападении', '', 'attack'], ['🚗 Сообщить об угоне', '', 'theft'], ['🙌 Сдаться полиции', w ? '★'.repeat(w) : '', 'surr'], ['📍 Ближайший участок', '', 'go']]));
        const reply = (t) => { this.close(); G.player.anim = 'phone'; chat.me(p.name, 'набрал 102'); setTimeout(() => { chat.addLine('[102] Дежурный: ' + t, '#8da2fb'); if (G.player.anim === 'phone') G.player.anim = 'walk'; }, 1800); };
        this.bind(s, {
          attack: () => {
            // нападавший на игрока NPC получает розыск
            const att = G.peds.find((q) => q.fight > 0 && q.target === G.player);
            if (att && att.kind !== 'cop') { att.wanted = Math.max(att.wanted || 0, 1); att.crime = 'Нападение'; }
            reply(w ? 'Гражданин, вы сами в розыске. Оставайтесь на месте!' : att ? `Принято. ${att.name ? att.name + ' объявлен в розыск' : 'Нападавший объявлен в розыск'}, экипаж выехал.` : 'Принято, экипаж выехал. Оставайтесь на месте.');
          },
          theft: () => reply('Заявление об угоне принято. Номер дела: ' + Math.floor(Math.random() * 90000 + 10000)),
          surr: () => { if (!w) { reply('Вы не числитесь в розыске. Хорошего дня!'); return; } reply('Ждите на месте с поднятыми руками, патруль уже едет.'); setTimeout(() => G.police.surrender(), 2000); },
          go: () => { const x = nearestPoi('police'); G.waypoint = spot(x); notify('Метка: Полиция', 'info'); this.close(); },
        });
        break;
      }
      case 'help': {
        this.page('Помощь', this.rows([
          ['Начало', 'Возьмите пособие в мэрии, затем работа носильщиком на вокзале'],
          ['PayDay', 'каждые 5 минут: опыт +1'],
          ['Голос', 'Держать кнопку с микрофоном (на ПК Tab). Одно нажатие — без рук'],
          ['Рынок и семья', '/market и /fam, чат семьи: /fam текст'],
          ['Права', 'Автошкола, $300'],
          ['Транспорт', 'Автосалон или аренда у вокзала'],
          ['Еда', 'Магазин 24/7'],
          ['Команды', '/help в чате'],
          ['RP', '/me /do /try — отыгрыш'],
          ['Новичку', '/beg — милостыня, /search — бутылки в мусорке'],
          ['Розыск ★', 'Не нарушайте закон или уходите от полиции'],
          ['Драка', 'Кнопка 👊 / Q'],
          ['Фракции', 'Полиция, банды, медики — телефон → Организация'],
        ]));
        break;
      }
      case 'settings': this.close(); this.hooks.settings(); break;
      case 'exit': this.close(); this.hooks.exit(); break;
    }
  }
}
