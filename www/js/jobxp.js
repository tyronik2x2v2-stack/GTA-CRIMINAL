// Опыт работы: у каждой работы свой разряд. Чем больше работаешь, тем выше разряд и тем больше платят за ту же работу.
// Опыт копится за деньги, заработанные на этой работе, поэтому длинные и дорогие работы растут быстрее коротких.
import { G, fmtMoney } from './state.js';

export const JOB_NAME = {
  loader: 'Грузчик', miner: 'Шахтёр', taxi: 'Таксист', courier: 'Доставщик', garbage: 'Мусорщик', bus: 'Водитель маршрутки',
  gardener: 'Садовник', porter: 'Носильщик', pizza: 'Развозчик пиццы', thief: 'Автоугонщик', truck: 'Дальнобойщик', guard: 'Инкассатор', ownTaxi: 'Такси на своей машине',
};
const STEP = 60; // очков опыта на один разряд
export const MAX_LEVEL = 10;

const rec = (p, type) => {
  p.jobXp ||= {};
  return (p.jobXp[type] ||= { xp: 0, done: 0 });
};

export const jobLevel = (xp) => Math.min(MAX_LEVEL, 1 + Math.floor((xp || 0) / STEP));
export const jobXpOf = (p, type) => (p.jobXp?.[type]?.xp | 0);
export const jobDone = (p, type) => (p.jobXp?.[type]?.done | 0);
// надбавка за разряд: +3 % к оплате за каждый разряд выше первого
export const jobBonus = (p, type) => 1 + (jobLevel(jobXpOf(p, type)) - 1) * 0.03;

// опыт за заработанные деньги: 1 очко за каждые 100 (но не меньше 1 за выплату) → новый разряд, если вырос
export function addJobXp(type, sum) {
  const p = G.profile;
  if (!type || !(sum > 0)) return 0;
  const r = rec(p, type), before = jobLevel(r.xp);
  r.xp += Math.min(6, Math.max(1, Math.round(sum / 250))); // за одну работу — не больше 6 очков, чтобы не прыгать через разряд
  r.done++;
  const now = jobLevel(r.xp);
  if (now > before) {
    const name = JOB_NAME[type] || type, plus = Math.round((jobBonus(p, type) - 1) * 100);
    return now;
  }
  return 0;
}

// строка для меню работы и телефона
export function jobXpText(p, type) {
  const xp = jobXpOf(p, type), lvl = jobLevel(xp), next = lvl >= MAX_LEVEL ? 0 : STEP - (xp % STEP);
  const plus = Math.round((jobBonus(p, type) - 1) * 100);
  return `Ваш разряд: ${lvl}${lvl >= MAX_LEVEL ? ' (высший)' : ` · до следующего ${next} очк.`} · опыт ${xp} · выполнено ${jobDone(p, type)} · надбавка к оплате +${plus} %`;
}

// все работы игрока: что и сколько проработано
export function jobXpList(p = G.profile) {
  return Object.entries(p.jobXp || {})
    .filter(([t, r]) => r && r.xp > 0)
    .sort((a, b) => b[1].xp - a[1].xp)
    .map(([t, r]) => ({ type: t, name: JOB_NAME[t] || t, xp: r.xp, lvl: jobLevel(r.xp), done: r.done | 0, plus: Math.round((jobBonus(p, t) - 1) * 100) }));
}
