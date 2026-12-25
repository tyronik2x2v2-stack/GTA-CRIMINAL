// Сколько весят вещи и сколько куда помещается. Один и тот же файл у игры (www/js/kg.js) и сервера (server/kg.js).
export const KG = { burger: 0.3, water: 0.5, medkit: 1, repair: 3, canister: 8, lockpick: 0.1, bottle: 0.3, mandarin: 0.1, sparkler: 0.1, salut: 2 };
// оружие: ключ вещи 'gun:pistol', количество — патроны. Гранаты и бутылки с зажигательной смесью считаются поштучно
export const GUN_KG = { pistol: 1, silenced: 1.2, deagle: 1.8, shotgun: 3.5, sawnoff: 2.5, spas: 4.2, smg: 2.8, uzi: 2.7, tec9: 1.4, rifle: 4, m4: 3.4, sniper: 6, rpg: 7, grenade: 0.5, molotov: 0.8, knife: 0.3, katana: 1.2, bat: 1, taser: 0.5, baton: 0.6 };
export const EACH = ['grenade', 'molotov'], LAW_GUN = ['taser', 'baton'], MELEE = ['knife', 'katana', 'bat', 'baton']; // служебное не передать и не выбросить
export const LIMIT = { me: 40, pack: 15, car: 80, home: 300 };
export const gunOf = (k) => (typeof k === 'string' && k.startsWith('gun:') && Object.hasOwn(GUN_KG, k.slice(4)) ? k.slice(4) : '');
export const isThing = (k) => typeof k === 'string' && (Object.hasOwn(KG, k) || !!gunOf(k));
export const whole = (k) => { const g = gunOf(k); return !!g && !EACH.includes(g); }; // ствол переходит целиком, вместе с патронами
export const kgOf = (k, n = 1) => { const g = gunOf(k); return g ? (EACH.includes(g) ? GUN_KG[g] * n : GUN_KG[g]) : (KG[k] || 0) * n; };
export const weigh = (o) => Object.entries(o || {}).reduce((s, [k, n]) => s + (n > 0 ? kgOf(k, n) : 0), 0);
// всё, что игрок несёт на себе, одним списком
export const carried = (p) => ({ ...p.inv, ...Object.fromEntries(Object.entries(p.weapons || {}).map(([k, n]) => ['gun:' + k, n])) });
export const maxKg = (worn) => LIMIT.me + (['pack', 'sack'].some((x) => worn?.includes(x)) ? LIMIT.pack : 0);
