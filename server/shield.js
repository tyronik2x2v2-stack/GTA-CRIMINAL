// Защита новичка: до 2 уровня его нельзя ранить, обыскать, оштрафовать и задержать.
// Пока защита действует, он и сам не может ранить других игроков.
export const SHIELD = 2;
export const shielded = (acc) => (Number(acc?.profile?.level) || 1) < SHIELD;
const LAW_ACTS = ['fine', 'frisk', 'takegun', 'su', 'cuff', 'stun'];
// почему игроку p нельзя сделать это с игроком to; null — можно. Новичка в розыске полиция задержать может
export function blocks(p, to, a) {
  if (LAW_ACTS.includes(a)) return shielded(to.acc) && !(to.w > 0) ? `${to.acc.name} — новичок: до ${SHIELD} уровня его нельзя обыскивать, штрафовать и задерживать` : null;
  if (!['hit', 'gun', 'boom'].includes(a)) return null;
  return shielded(to.acc) ? `${to.acc.name} — новичок: до ${SHIELD} уровня его нельзя ранить` : shielded(p.acc) ? `До ${SHIELD} уровня вы под защитой и сами не можете ранить игроков` : null;
}
