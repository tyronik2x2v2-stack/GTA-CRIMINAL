// Задания дня: каждый день — 3 задания из общего списка (одинаковые для всех в этот день), награда за каждое и бонус за все.
import { G, fmtMoney } from './state.js';
import { chat } from './chat.js';
import { notify, dialog } from './ui.js';
import { sfx } from './audio.js';

const POOL = [
  { id: 'walk', name: 'Пройти пешком 1 км', goal: 1000, unit: 'м', money: 150 },
  { id: 'drive', name: 'Проехать на машине 3 км', goal: 3000, unit: 'м', money: 250 },
  { id: 'earn', name: 'Заработать $400', goal: 400, unit: '$', money: 200 },
  { id: 'eat', name: 'Поесть 2 раза', goal: 2, unit: '', money: 100 },
  { id: 'mine', name: 'Добыть руду на шахте 8 раз', goal: 8, unit: '', money: 300 },
  { id: 'rp', name: 'Отыграть 5 RP-действий (/me, /do, /try)', goal: 5, unit: '', money: 150 },
  { id: 'time', name: 'Провести в городе 20 минут', goal: 20, unit: 'мин', money: 200 },
  { id: 'run', name: 'Пробежать 500 м', goal: 500, unit: 'м', money: 120 },
  { id: 'payday', name: 'Получить PayDay', goal: 1, unit: '', money: 150 },
];
const BONUS = 500;

const today = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
function hashStr(s) { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; }

function state() {
  const p = G.profile;
  if (!p) return null;
  const day = today();
  if (!p.daily || p.daily.day !== day) {
    // детерминированный выбор 3 заданий по дате
    let h = hashStr(day);
    const ids = POOL.map((t) => t.id);
    const pick = [];
    while (pick.length < 3) { h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0; const id = ids.splice(h % ids.length, 1)[0]; pick.push(id); }
    p.daily = { day, tasks: pick.map((id) => ({ id, prog: 0, done: false })), bonus: false };
  }
  return p.daily;
}

export function track(id, amount = 1) {
  if (id === 'eat') G.nb?.did('food'); else if (id === 'earn' && G.job) G.nb?.did('job');
  const st = state();
  if (!st) return;
  for (const t of st.tasks) {
    if (t.id !== id || t.done) continue;
    const def = POOL.find((x) => x.id === id);
    t.prog = Math.min(def.goal, t.prog + amount);
    if (t.prog >= def.goal) {
      t.done = true;
      G.profile.cash += def.money; G.don?.task();
      sfx.levelup();
      notify(`Задание дня выполнено: ${def.name} (+${fmtMoney(def.money)})`, 'ok', 4500);
      chat.sys(`[Задания дня] «${def.name}» выполнено! Награда: ${fmtMoney(def.money)}`);
      if (!st.bonus && st.tasks.every((x) => x.done)) {
        st.bonus = true;
        G.profile.cash += BONUS;
        G.profile.exp += 1;
        notify(`Все задания дня выполнены! Бонус ${fmtMoney(BONUS)} и +1 EXP`, 'ok', 6000);
        chat.sys(`[Задания дня] Все задания выполнены! Бонус: ${fmtMoney(BONUS)} и +1 EXP`);
      }
      G.gp?.save?.();
    }
  }
}

export function openDaily() {
  const st = state();
  if (!st) return;
  const items = st.tasks.map((t) => {
    const d = POOL.find((x) => x.id === t.id);
    const prog = d.unit === '$' ? `$${Math.floor(t.prog)}/$${d.goal}` : `${Math.floor(t.prog)}/${d.goal}${d.unit ? ' ' + d.unit : ''}`;
    return { label: (t.done ? '✅ ' : '⬜ ') + d.name, right: t.done ? 'готово' : `${prog} · ${fmtMoney(d.money)}`, color: t.done ? '#4ade80' : undefined };
  });
  const left = st.tasks.filter((t) => !t.done).length;
  dialog({
    title: 'Задания дня',
    text: st.bonus ? 'Все задания на сегодня выполнены. Новые появятся завтра!' : `Выполните все три задания и получите бонус ${fmtMoney(BONUS)} + 1 EXP. Осталось: ${left}. Задания обновляются каждый день.`,
    items, ok: null, cancel: 'Закрыть',
  });
}

// Награда за ежедневный вход: серия дней подряд (до 7) — $100 за каждый день серии
export function dailyLogin() {
  const p = G.profile;
  if (!p) return;
  const day = today();
  const s = p.streak || { last: '', n: 0 };
  if (s.last === day) return;
  const y = new Date(); y.setDate(y.getDate() - 1);
  const yesterday = `${y.getFullYear()}-${y.getMonth() + 1}-${y.getDate()}`;
  s.n = s.last === yesterday ? s.n + 1 : 1;
  s.last = day;
  p.streak = s;
  const k = Math.min(7, s.n);
  const reward = k * 100;
  p.cash += reward;
  setTimeout(() => {
    sfx.money();
    notify(`Ежедневный вход: день ${s.n} подряд — +${fmtMoney(reward)}`, 'ok', 6000);
    chat.sys(`[Награда] День ${s.n} подряд в Vexorium: +${fmtMoney(reward)}. Заходите каждый день — награда растёт до ${fmtMoney(700)}!`);
    chat.info('Задания дня — в меню (красная кнопка ☰) → «Задания дня» или /daily');
  }, 3500);
  G.gp?.save?.();
}
