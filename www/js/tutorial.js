// Обучение новичка: пошаговые подсказки с подсветкой кнопок. Шаг засчитывается, когда игрок сам это сделал.
import { G } from './state.js';
import { input } from './input.js';
import { sfx } from './audio.js';
import { chat } from './chat.js';

const STEPS = [
  { t: 'Добро пожаловать в Vexorium!', d: 'Это ролевой город. Вы начинаете бездомным без гроша — работайте, копите, покупайте машины и дома, вступайте в организации. Пройдём короткое обучение (1–2 минуты).', btn: 'Начать' },
  { t: 'Ходьба', d: 'Двигайте джойстик слева (на ПК — W A S D), чтобы идти. Пройдите несколько шагов.', glow: ['#joystick'], check: (s) => s.walk > 5 },
  { t: 'Камера', d: 'Проведите пальцем по правой части экрана — камера повернётся. Кнопка с глазом меняет вид: от 1-го лица, близко, далеко.', glow: ['[data-act=camera]'], check: (s) => s.yaw > 1.2 || s.acts.camera },
  { t: 'Бег', d: 'Большая кнопка справа внизу — бег: держите её или нажмите один раз, чтобы бежать всё время (на ПК — Shift), и двигайтесь. Тонкая голубая полоска под сытостью — силы.', glow: ['#btn-run'], check: (s) => s.runT > 1.2 },
  { t: 'Прыжок', d: 'Нажмите кнопку прыжка (на ПК — пробел).', glow: ['#btn-jump'], check: (s) => s.jumped },
  { t: 'Удар', d: 'Кнопка с кулаком — удар. Бить прохожих — преступление: появится розыск ★ и приедет полиция. Ударьте воздух для пробы.', glow: ['#btn-punch'], check: (s) => s.acts.punch },
  { t: 'Ваш HUD', d: 'Справа вверху — ваш ник и ID (его называют администрации), здоровье ❤, броня, сытость 🍔, наличные, счёт в банке и уровень. Круглый значок — оружие и патроны: нажмите на него, чтобы сменить. Следите за сытостью: голод отнимает здоровье. Еда — в магазине 24/7.', glow: ['#hud'], btn: 'Понятно' },
  { t: 'Карта', d: 'Откройте карту — на ней мэрия, работы, магазины, автосалон, АЗС и больница. Закройте её, когда посмотрите.', glow: ['[data-act=map]'], check: (s) => s.acts.map },
  { t: 'Транспорт', d: 'Подойдите к своему транспорту и нажмите кнопку с машиной — сядете за руль. Дальше кнопка с мотором заводит двигатель, большие педали справа — газ и тормоз (он же задний ход), стрелки слева — руль (на ПК — W A S D). Скутер можно арендовать без прав, для машины нужны права из автошколы.', glow: ['#btn-enter'], btn: 'Далее' },
  { t: 'Как заработать', d: 'Первые деньги: /beg — просить милостыню, /search у мусорок — бутылки (сдать в 24/7). В мэрии — пособие новичка и центр занятости: грузчик, шахтёр, мусорщик и садовник с 1 уровня; таксист, доставщик и водитель маршрутки со 2-го. Арена — дуэли 1 на 1 (/duel). Оружие: склад организации или оружейный магазин (нужна лицензия с 3 уровня).', btn: 'Далее' },
  { t: 'RP и помощь', d: 'Это RP-сервер: отыгрывайте роль. В чате: /me действие, /do описание, /try попытка, /todo фраза*действие, /w шёпот, /n НонРП. Быстрое меню — кнопка с кругом из точек (на ПК — B): документы, анимации, инвентарь, транспорт. Документы — /pass и /lic, вся помощь — /help. Вопрос админам — /report. Красная кнопка ☰ — меню: настройки, задания дня, выход.', glow: ['[data-act=chat]', '[data-act=menu]'], btn: 'Далее' },
  { t: 'Первая цель', d: 'Дойдите до мэрии — жёлтая метка «М» на мини-карте — и получите пособие новичка.', check: (s) => s.cityhall },
];
const REWARD = 500;

let st = null;
const $ = (id) => document.getElementById(id);

export function tutorialActive() { return !!st; }

export function startTutorial(gp, force = false) {
  const p = G.profile;
  if (st || (!force && p.tut)) return;
  st = { i: -1, gp, walk: 0, yaw: 0, runT: 0, jumped: false, cityhall: false, acts: {}, lastYaw: G.player.camYaw };
  let el = $('tut');
  if (!el) {
    el = document.createElement('div');
    el.id = 'tut';
    el.innerHTML = '<div class="tut-step"></div><h3></h3><p></p><div class="tut-row"><button class="tut-skip">Пропустить</button><button class="tut-next"></button></div>';
    $('game').appendChild(el);
  }
  el.querySelector('.tut-skip').onclick = () => { sfx.click(); finish(true); };
  el.querySelector('.tut-next').onclick = () => { sfx.click(); next(); };
  // засчитываем нажатия кнопок интерфейса
  input.onAny = (a) => { if (st) st.acts[a] = true; };
  el.classList.remove('hidden');
  next();
}

function glow(list) {
  document.querySelectorAll('.tut-glow').forEach((e) => e.classList.remove('tut-glow'));
  for (const q of list || []) document.querySelectorAll('#game ' + q).forEach((e) => e.classList.add('tut-glow'));
}

function next() {
  if (!st) return;
  st.i++;
  if (st.i >= STEPS.length) { finish(false); return; }
  const s = STEPS[st.i], el = $('tut');
  st.acts = {};
  st.walk = 0; st.yaw = 0; st.runT = 0; st.jumped = false;
  el.querySelector('.tut-step').textContent = `Обучение · ${st.i + 1}/${STEPS.length}`;
  el.querySelector('h3').textContent = s.t;
  el.querySelector('p').textContent = s.d;
  const nb = el.querySelector('.tut-next');
  nb.textContent = s.btn || 'Выполните задание…';
  nb.disabled = !s.btn;
  el.classList.remove('done');
  glow(s.glow);
  if (s.t === 'Первая цель') {
    const ch = G.world.pois.find((x) => x.type === 'cityhall');
    if (ch) G.waypoint = { x: ch.x, z: ch.z };
  }
  st.wait = 0;
  if (st.i > 0) sfx.checkpoint?.();
}

function finish(skipped) {
  if (!st) return;
  glow([]);
  $('tut')?.classList.add('hidden');
  input.onAny = null;
  const gp = st.gp;
  st = null;
  if (G.profile.tut) { if (!skipped) chat.sys('Обучение пройдено ещё раз.'); return; }
  G.profile.tut = 1;
  if (!skipped) {
    gp.addMoney(REWARD, 'за обучение');
    chat.sys(`[Обучение] Пройдено! Награда: $${REWARD}. Повторить — /tutorial. Удачи в Vexorium!`);
  } else chat.info('Обучение пропущено. Пройти его в любой момент — /tutorial');
  gp.save?.();
}

// вызывается каждый кадр
export function updateTutorial(dt) {
  if (!st || st.i < 0) return;
  const pl = G.player, s = STEPS[st.i];
  if (!pl.vehicle) st.walk += (pl.speed || 0) * dt;
  let dy = pl.camYaw - st.lastYaw;
  dy = Math.atan2(Math.sin(dy), Math.cos(dy));
  st.yaw += Math.abs(dy);
  st.lastYaw = pl.camYaw;
  if (pl.speed > 4) st.runT += dt;
  if (pl.jumpY > 0.3) st.jumped = true;
  const ch = G.world.pois.find((x) => x.type === 'cityhall');
  if (G.profile.benefitTaken || (ch && Math.hypot(pl.x - ch.x, pl.z - ch.z) < 7)) st.cityhall = true;
  if (s.check && !st.wait && s.check(st)) {
    // шаг выполнен: короткая пауза с галочкой и дальше
    st.wait = 1;
    $('tut').classList.add('done');
    $('tut').querySelector('.tut-next').textContent = '✓ Отлично!';
    sfx.money?.();
    setTimeout(() => next(), 900);
  }
}
