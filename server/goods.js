// Каталог доната. Цены, сроки и награды знает только сервер: игра получает готовый список.
export const DAY = 864e5;
export const VIP = [null,
  { name: 'Silver', vc: 300, pay: 1.2, off: 0.05, xp: 1.1, hour: 8, slots: 2 },
  { name: 'Gold', vc: 650, pay: 1.5, off: 0.1, xp: 1.25, hour: 12, slots: 4 },
  { name: 'Platinum', vc: 1000, pay: 2, off: 0.2, xp: 1.5, hour: 20, slots: 6 }];
export const VIP_DAYS = 30, HOUR_VC = 5, SLOTS = 10, SLOTS_MAX = 30;
// k — вид: car (m — модель), skin (s — номер), acc (a — вещь, slot — место), srv — услуга; pass — только в пропуске, ny — только за новогодние подарки
export const GOODS = [
  { id: 'm5gold', k: 'car', m: 'm5gold', name: 'BMW M5 F90 «Gold»', vc: 1500, d: 'Кузов из золота · 317 км/ч' },
  { id: 'hotrina', k: 'car', m: 'hotrina', name: 'Hotring Racer', vc: 700, d: 'Гоночная машина стадиона' },
  { id: 'hotrinb', k: 'car', m: 'hotrinb', name: 'Hotring Racer GT', vc: 700, d: 'Гоночная машина стадиона' },
  { id: 'chrome07', k: 'car', m: 'chrome07', name: 'ВАЗ-2107 «Хром»', vc: 600, d: 'Зеркальный кузов · 200 км/ч' },
  { id: 'bloodra', k: 'car', m: 'bloodra', name: 'Bloodring Banger', vc: 350, d: 'Крепкий кузов для арены' },
  { id: 'gold07', k: 'car', m: 'gold07', name: 'ВАЗ-2107 «Золото»', pass: 1, d: 'Только в VX PASS' },
  { id: 's46', k: 'skin', s: 46, name: 'Дон', vc: 500 },
  { id: 's47', k: 'skin', s: 47, name: 'Глава Триады', vc: 500 },
  { id: 's48', k: 'skin', s: 48, name: 'Король рок-н-ролла', vc: 450 },
  { id: 's49', k: 'skin', s: 49, name: 'Хозяин улиц', vc: 450 },
  { id: 's50', k: 'skin', s: 50, name: 'Боксёр', vc: 300 },
  { id: 's51', k: 'skin', s: 51, name: 'Святой отец', vc: 300 },
  { id: 's52', k: 'skin', s: 52, name: 'Крупье', vc: 350 },
  { id: 's53', k: 'skin', s: 53, name: 'Леди-механик', vc: 350 },
  { id: 's54', k: 'skin', s: 54, name: 'Роллерша', vc: 300 },
  { id: 's55', k: 'skin', s: 55, name: 'Мастер карате', pass: 1 },
  { id: 'crown', k: 'acc', slot: 'head', name: 'Корона', vc: 400 },
  { id: 'halo', k: 'acc', slot: 'head', name: 'Нимб', vc: 350 },
  { id: 'horns', k: 'acc', slot: 'head', name: 'Рога демона', vc: 300 },
  { id: 'tophat', k: 'acc', slot: 'head', name: 'Цилиндр', vc: 200 },
  { id: 'santa', k: 'acc', slot: 'head', name: 'Шапка Деда Мороза', vc: 100 },
  { id: 'phones', k: 'acc', slot: 'head', name: 'Наушники', vc: 150 },
  { id: 'shades', k: 'acc', slot: 'face', name: 'Очки-авиаторы', vc: 120 },
  { id: 'pixel', k: 'acc', slot: 'face', name: 'Пиксельные очки', vc: 150 },
  { id: 'wings', k: 'acc', slot: 'back', name: 'Крылья ангела', vc: 600 },
  { id: 'dwings', k: 'acc', slot: 'back', name: 'Крылья демона', vc: 600 },
  { id: 'pack', k: 'acc', slot: 'back', name: 'Рюкзак', vc: 120 },
  { id: 'cap', k: 'acc', slot: 'head', name: 'Кепка VX', pass: 1 },
  { id: 'deer', k: 'acc', slot: 'head', name: 'Оленьи рога', ny: 1 },
  { id: 'sack', k: 'acc', slot: 'back', name: 'Мешок с подарками', ny: 1 },
  { id: 'nick', k: 'srv', name: 'Смена ника', vc: 150, d: 'Новое Имя_Фамилия. Старый ник останется за вами' },
  { id: 'slots', k: 'srv', name: '+2 места в гараже', vc: 120, d: 'Больше личного транспорта' },
  { id: 'lic', k: 'srv', name: 'Все лицензии', vc: 150, d: 'Права категории B и лицензия на оружие' },
  { id: 'start', k: 'srv', once: 1, name: 'Набор новичка', vc: 200, d: '$25 000, права, 3 аптечки, 2 ремкомплекта. Один раз', give: { money: 25000, lic: ['car'], inv: { medkit: 3, repair: 2 } } },
  { id: 'cash1', k: 'srv', name: '$10 000', vc: 100, d: 'Обмен монет на игровые деньги', give: { money: 10000 } },
  { id: 'cash2', k: 'srv', name: '$60 000', vc: 500, d: 'Обмен монет на игровые деньги', give: { money: 60000 } },
];
export const PASS = { vc: 500, need: 500, min: 10, task: 100, days: 30, start: Date.UTC(2026, 11, 23), names: ['Зимний', 'Снежный', 'Февральский', 'Весенний', 'Апрельский', 'Майский', 'Летний', 'Июльский', 'Августовский', 'Осенний', 'Октябрьский', 'Ноябрьский'] };
const $ = (money) => ({ money }), it = (k, n) => ({ inv: { [k]: n } }), vc = (n) => ({ vc: n }), acc = (a) => ({ acc: a });
// награды пропуска: [всем, с пропуском Premium] на каждый уровень
export const REWARDS = [
  [$(1000), acc('shades')], [it('burger', 3), $(3000)], [$(1500), it('medkit', 3)], [it('medkit', 2), $(4000)], [vc(10), vc(40)],
  [$(2000), it('repair', 3)], [it('repair', 1), $(5000)], [$(2000), it('canister', 3)], [it('water', 3), $(5000)], [acc('cap'), { skin: 55 }],
  [$(2500), $(6000)], [it('canister', 2), it('medkit', 4)], [$(2500), $(6000)], [it('medkit', 2), it('repair', 4)], [vc(15), vc(50)],
  [$(3000), $(7000)], [it('burger', 4), it('lockpick', 5)], [$(3000), $(7000)], [it('repair', 2), it('canister', 4)], [vc(20), acc('horns')],
  [$(3500), $(8000)], [it('lockpick', 3), it('medkit', 5)], [$(3500), $(8000)], [it('medkit', 3), it('repair', 5)], [vc(25), vc(80)],
  [$(4000), $(10000)], [it('canister', 3), $(10000)], [$(5000), $(12000)], [it('repair', 3), $(12000)], [vc(50), { car: 'gold07' }],
];
