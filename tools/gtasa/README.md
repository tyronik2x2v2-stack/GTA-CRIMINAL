# Карта GTA San Andreas для VEXORIUM

Конвертер читает файлы вашей копии игры и собирает локальный пакет карты. В репозитории лежит только код:
исходные файлы, пакет и сборки с ним исключены через `.gitignore`. Не публикуйте их без разрешения на распространение.
Права на карту и ресурсы принадлежат Rockstar Games и правообладателям.

## Сборка пакета

Нужны `models/` (`gta3.img`, `gta_int.img`), `data/` и `text/american.gxt`. Blender не требуется.

    node --max-old-space-size=3000 tools/gtasa/build-package.mjs --input /путь/к/игре --output /путь/к/пакету --workers 2
    node tools/gtasa/make-places.mjs --package /путь/к/пакету    # расставляет точки → www/js/gtasa-places.js
    node tools/gtasa/check-ground.mjs --package /путь/к/пакету   # ищет места без видимой земли

## Запуск

    node tools/gtasa/serve.mjs --package /путь/к/пакету --port 8099

Игра ищет пакет по адресу `assets/gtasa/`. Если пакета нет, запускается прежний город.

## iPhone

    GTASA=/путь/к/пакету tools/ios/build-ipa.sh   # dist/Vexorium-<версия>-gtasa-PRIVATE.ipa, без подписи

Нужны clang и lld либо `pip install ziglang pillow` (интерпретатор задаёт `PYTHON`). Перед установкой IPA нужно подписать.

## IPA с картой на своём ПК (Windows, Mac, Linux)

Нужны Node.js 20+, ваш архив игры и IPA без карты версии 4.0.0 (артефакт `Vexorium-ios` из GitHub Actions). Около 3 ГБ на диске.

    node tools/gtasa/make-private.mjs --game "GTA San Andreas.zip" --ipa Vexorium-ios.zip --out private

Результат: `private/Vexorium-gtasa-PRIVATE.ipa` без подписи. Игра с картой в браузере на ПК:

    node tools/gtasa/serve.mjs --package private/map

## Известные пробелы

- 90 текстур не найдены, ещё 148 взяты из других архивов TXD (`report` в `manifest.json`).
- Пять двоичных IPL вне `gta.dat` не подключены: `barriers1`, `barriers2`, `truthsfarm`, `crack`, `carter`.
- 21 запись Лас-Вентураса (6013–6034) не имеет описаний IDE; у `desn_baitshop` нет коллизии.

Формат пакета описан в `MAP-PACKAGE-SCHEMA.md`. `parse-map.mjs`, `import-map.mjs` и `blender-export.py` — прежний
инструмент для осмотра файлов и экспорта в GLB, игре он не нужен.

## Анимации и машины (личная часть)

```
node tools/gtasa/build-anims.mjs <папка game> www/assets/gta/anims.json
node tools/gtasa/build-cars.mjs  <папка game> www/assets/gta/cars
```

`www/assets/gta/` закрыта в `.gitignore` и не входит в `version.json`: это оригинальные ресурсы, в открытый репозиторий и релизы их не класть.
Если папка есть, `tools/ios/build-ipa.sh` кладёт её в IPA. Без неё игра работает на своих машинах и прежних позах.

### Повреждения

`build-cars.mjs` кладёт в GLB узел `kit`: кузов без навесных деталей (`shell`), фары по одной и детали `P_*` на своих петлях —
капот, багажник, бамперы, двери, лобовое. У каждой есть вариант `*_ok` и `*_dam` из DFF. Пока машина цела, набор скрыт.
`www/js/carparts.js` собирает детали, а машинам без `*_dam` (M5 F90, Humvee) делит кузов сам. `www/js/vehicledamage.js` считает урон:
масса и множитель из `handling.cfg`, пар ниже 650, пожар ниже 250, взрыв через 5 секунд. Правила движка написаны заново:
в файлах игры есть только модели и таблицы, формул там нет.
