// Предметы инвентаря: названия, цены, картинки и как ими пользоваться
export const ITEMS = {
  burger: { name: 'Бургер', price: 40, desc: '+35 сытости', kind: 'food', use: 'Съесть', d: 'M4 11c0-4 3.5-6 8-6s8 2 8 6zM3 14h18M5 17h14v1a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z', c: '#ffb35c' },
  water: { name: 'Вода', price: 15, desc: '+10 сытости, +5 здоровья', kind: 'food', use: 'Выпить', d: 'M10 2h4v4l2 3v11a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2V9l2-3zM8 13h8', c: '#6cc4ff' },
  medkit: { name: 'Аптечка', price: 250, desc: '+60 здоровья', kind: 'food', use: 'Использовать', d: 'M3 8h18v12H3zM8 8V5h8v3M12 11v6M9 14h6', c: '#ff7d85' },
  repair: { name: 'Ремкомплект', price: 400, desc: 'Чинит вашу машину рядом', kind: 'tool', use: 'Починить машину', d: 'M14.5 6.5a4 4 0 0 0-5 5L4 17l3 3 5.5-5.5a4 4 0 0 0 5-5L15 12l-3-3z', c: '#c6cbd8' },
  canister: { name: 'Канистра 10 л', price: 120, desc: 'Заправляет вашу машину рядом', kind: 'tool', use: 'Залить бензин', d: 'M6 8h12v13H6zM9 8V4h6M9 12l6 6M15 12l-6 6', c: '#ff8a4c' },
  lockpick: { name: 'Отмычка', price: 150, desc: 'Взлом чужих машин', kind: 'tool', use: 'Взломать машину', d: 'M4 20 14 10M14 10a4 4 0 1 0 2-5M7 17l2 2', c: '#d7c08a' },
};
// предметы, которые нельзя купить, но можно носить
export const EXTRA_ITEMS = { bottle: { name: 'Пустая бутылка', desc: 'Магазин 24/7 берёт по $3', d: 'M10 2h4v5c0 2 2 2.5 2 5v8a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2v-8c0-2.5 2-3 2-5zM10 5h4', c: '#7fd0a0' } };
export const itemInfo = (k) => ITEMS[k] || EXTRA_ITEMS[k];
