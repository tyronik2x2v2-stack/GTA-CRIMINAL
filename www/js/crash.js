// Что делать после того, как система закрыла страницу игры. Оболочка передаёт window.vxCrash:
// { memory: true } — система подтвердила нехватку памяти; { memory: false } — страница упала по другой или неизвестной причине.
// Прежняя оболочка iPhone передаёт просто 1 при любом сбое: называть это нехваткой памяти нельзя.
const KEY = 'vx_crashes', LEVEL = {
  medium: { graphics: 'medium', drawDistance: 200, streamDistance: 768 },
  low: { graphics: 'low', drawDistance: 120, streamDistance: 384, shadows: false },
};
const NAME = { medium: 'среднюю', low: 'облегчённую' };

// на ступень ниже; null — ниже некуда
export function lowerGraphics(s) {
  const to = s.graphics === 'high' ? 'medium' : s.graphics === 'low' ? null : 'low'; if (!to) return null;
  const L = LEVEL[to]; s.graphics = to;
  s.drawDistance = Math.min(s.drawDistance, L.drawDistance); s.streamDistance = Math.min(s.streamDistance, L.streamDistance); if ('shadows' in L) s.shadows = L.shadows;
  return NAME[to];
}

// → { text, changed }: сообщение игроку и менялись ли настройки
export function afterCrash(crash, settings, store = localStorage, now = Date.now()) {
  if (crash?.away) return { text: 'Пока игра была свёрнута, система её выгрузила. Прогресс — с последнего сохранения.', changed: false };
  let log = []; try { log = JSON.parse(store.getItem(KEY) || '[]').filter((t) => now - t < 10 * 60000 && t <= now); } catch { /* журнал повреждён */ }
  log.push(now); try { store.setItem(KEY, JSON.stringify(log.slice(-5))); } catch { /* без журнала */ }
  const memory = crash?.memory === true, again = log.length > 1;
  if (!memory && !again) return { text: 'Страница игры закрылась из-за сбоя и открыта заново. Прогресс — с последнего сохранения.', changed: false };
  const name = lowerGraphics(settings), tail = name ? ` Графика переключена на ${name}, вернуть можно в настройках.` : '';
  if (memory) return { text: 'Система закрыла игру: ей не хватило памяти.' + (tail || ' Графика уже минимальная — закройте другие приложения и попробуйте снова.'), changed: !!name };
  return { text: 'Страница игры закрылась несколько раз подряд.' + (tail || ' Если повторится, отправьте отчёт о вылете разработчику.'), changed: !!name };
}
