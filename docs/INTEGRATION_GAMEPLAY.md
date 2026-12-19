# Хуки для лида (gameplay-агент)

Всё новое (crime/police/factions/street) создаётся внутри `new Gameplay()` и обновляется из `gp.update(dt)`;
кнопки 👊 (`punch`) и 🎭 (`anim`) регистрируются через `on()` в конструкторе Gameplay — в game.js ничего обязательного добавлять не нужно.
Gameplay теперь сам ставит `G.gp = this` и `G.chat = chat` в начале конструктора.

## 1. world.js — позиции мусорных баков (для /search) — желательно
Перед строкой, где `this.propInst = {}` очищается после постройки инстансов, добавить:
```js
this.trashBins = (this.propInst.trashbin || []).map(([x, , z]) => ({ x, z }));
```
Без этого /search работает на любом тротуаре (fallback).

## 2. game.js — можно удалить/не использовать
- `G.rebuildPlayer` больше не вызывается (смена скина через `G.player.setSkin(id)` / `Ped.setSkin`).
- Подсказка «получите пособие в мэрии» остаётся актуальной (пособие теперь $300).

## 3. Контракт, который используется
- `skinBy(faction)` из models.js, `SKINS[].start/hidden/price/faction`.
- Анимации: beg, handsup, cuffed, punch, baton, phone, lie, sit, wave, mine, carry; `h.setProp?.()`.
- `G.world.jail {x,z,exit}`, POI `gang_north/gang_south/camp/police/shop`, машины `kind:'parked', locked:true`.
- Новые vehicle.kind: `'stolen'` (угнанная, стоит на месте), `'police'` (экипаж погони, управляется police.js).

## 4. Заметки
- Машины погони police.js создаются с `kind:'traffic'` (без водителя), чтобы цикл в game.js
  (`if (!v.driver && v.kind !== 'traffic' ...) v.drive(dt,0,0,true)`) их не тормозил. Ничего менять не нужно.
- audio.js (ничей файл) — добавлены sfx: `punch`, `swing`, `siren(up, k)`, `wanted`.
- 404 на `assets/city/handprops.glb` в консоли — из assets.js (лид/ассеты), не геймплей.
- Клавиши: Q / G — удар (F занята входом в машину), B — меню анимаций.
