// Первый день в городе: шаги по порядку. Этот файл лежит и в server/, и в www/js/ — правьте оба.
// k — что нужно сделать, poi — куда ведёт метка, prize — награда за шаг
export const STEPS = [
  { k: 'ride', name: 'Возьмите скутер', hint: 'Прокат рядом с вокзалом. Первый час игры скутер бесплатный, права не нужны', poi: 'rent', prize: { money: 100 } },
  { k: 'job', name: 'Первая зарплата', hint: 'Носильщик на вокзале: возьмите чемодан у пассажира и отнесите к стоянке такси. Подойдёт и любая другая работа', poi: 'porter', prize: { money: 300, exp: 1 } },
  { k: 'food', name: 'Поешьте', hint: 'Бургер есть в вашей сумке. Ещё еду продают в магазине 24/7', poi: 'shop', prize: { money: 100, inv: { burger: 2, water: 1 } } },
  { k: 'hall', name: 'Пособие в мэрии', hint: 'Зайдите в мэрию и получите пособие новичка', poi: 'cityhall', prize: { money: 200 } },
  { k: 'licence', name: 'Получите права', hint: 'Автошкола: пять простых вопросов, экзамен стоит $300', poi: 'school', prize: { money: 500, exp: 1 } },
  { k: 'car', name: 'Свой транспорт', hint: 'Автосалон: велосипед стоит $300, машину возьмите, когда накопите', poi: 'dealer', prize: { money: 1500, vc: 50, exp: 2, inv: { repair: 1, canister: 1 } } },
];
const NAMES = { burger: 'бургер', water: 'вода', repair: 'ремкомплект', canister: 'канистра', medkit: 'аптечка' };
export const prizeText = (g) => [g.money && '$' + String(g.money).replace(/\B(?=(\d{3})+$)/g, ' '), g.vc && `${g.vc} VC`, g.exp && `+${g.exp} к опыту`, ...Object.entries(g.inv || {}).map(([k, n]) => (NAMES[k] || k) + (n > 1 ? ` ×${n}` : ''))].filter(Boolean).join(', ');
