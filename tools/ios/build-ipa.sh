#!/usr/bin/env bash
# Сборка .ipa (без подписи) для iPhone прямо на Linux: clang + ld64.lld + iOS SDK (theos/sdks).
# Использование: tools/ios/build-ipa.sh [версия]   → dist/Vexorium-<версия>-unsigned.ipa
# Карта GTA SA: GTASA=/путь/к/пакету tools/ios/build-ipa.sh → dist/Vexorium-<версия>-gtasa-PRIVATE.ipa (не публиковать).
# Папка www/assets/gta (анимации и машины GTA SA) тоже личная: сборку с ней не публиковать.
# Карта отдельно: MAPURLS=www/assets/private.json — лаунчер скачает проверенные пакеты по кнопке «Обновить».
#   MAPSUMS=файл — суммы карты для проверки файлов (tools/ios/map-sums.mjs).
# Нет clang — компилирует zig (pip install ziglang, переменная PYTHON задаёт интерпретатор), но компоновать всё равно должен
# lld (переменная LLD): у компоновщика самого zig размеры сегментов не кратны странице 16 КБ, а команды подписи в файле нет.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
VER=${1:-$(node -p "require('$ROOT/www/version.json').version")}
WORK=${WORK:-$ROOT/build/ios}
SDK=$WORK/sdks/iPhoneOS16.5.sdk
mkdir -p "$WORK"
if [ ! -d "$SDK" ]; then
  git clone -q --depth 1 --filter=blob:none --sparse https://github.com/theos/sdks.git "$WORK/sdks"
  git -C "$WORK/sdks" sparse-checkout set iPhoneOS16.5.sdk
fi
# Проверка файлов в лаунчере: список обязан совпадать с www, а его сумма вшивается в исполняемый файл
node - "$ROOT/www" <<'JS'
const fs = require('fs'), c = require('crypto'), w = process.argv[2];
const bad = JSON.parse(fs.readFileSync(w + '/version.json')).files.filter((f) => !fs.existsSync(w + '/' + f.path) || c.createHash('sha256').update(fs.readFileSync(w + '/' + f.path)).digest('hex') !== f.hash);
if (bad.length) { console.error('version.json устарел, запустите tools/build-version.mjs:', bad.map((f) => f.path).join(', ')); process.exit(1); }
JS
sum() { sha256sum "$1" | cut -d' ' -f1; }
{ echo "#define VX_GAME_SUM \"$(sum "$ROOT/www/version.json")\""
  echo "#define VX_MAP_SUM \"$([ -z "${MAPSUMS:-}" ] || sum "$MAPSUMS")\""; } > "$WORK/vx_sums.h"
CLANG=${CLANG:-clang}
PYTHON=${PYTHON:-python3}
FW="-framework UIKit -framework WebKit -framework Foundation -framework CoreGraphics -framework UniformTypeIdentifiers"
if command -v "$CLANG" >/dev/null; then
  $CLANG -I"$WORK" -target arm64-apple-ios14.0 -isysroot "$SDK" -fobjc-arc -O2 -fuse-ld=lld \
    -Wl,-platform_version,ios,14.0,16.5 -Wl,-adhoc_codesign "$ROOT/tools/ios/main.m" -lz $FW -o "$WORK/Vexorium"
else
  : "${LLD:?Нужен lld: укажите путь в переменной LLD или установите clang и lld}"
  $PYTHON -m ziglang cc -c -target aarch64-ios.14.0 -isysroot "$SDK" -I"$WORK" -I"$SDK/usr/include" -F"$SDK/System/Library/Frameworks" \
    -fobjc-arc -O2 -w "$ROOT/tools/ios/main.m" -o "$WORK/main.o"
  "$LLD" -flavor darwin -arch arm64 -platform_version ios 14.0 16.5 -adhoc_codesign -syslibroot "$SDK" "$WORK/main.o" \
    -lSystem -lobjc -lz -framework CoreFoundation $FW -o "$WORK/Vexorium"
fi
APP=$WORK/Payload/Vexorium.app
rm -rf "$WORK/Payload" && mkdir -p "$APP"
cp "$WORK/Vexorium" "$APP/"
[ -z "${MAPSUMS:-}" ] || cp "$MAPSUMS" "$APP/map.sum"
cp -r "$ROOT/www" "$APP/www" && rm -rf "$APP/www/sw.js" "$APP/www/assets/gtasa"
# www/assets/gta (анимации и машины GTA SA, tools/gtasa/build-anims.mjs и build-cars.mjs) попадает в сборку, если папка есть
TAG=unsigned; [ ! -d "$APP/www/assets/gta" ] || TAG=gta-PRIVATE; [ -z "${MAPURLS:-}" ] || TAG=map-PRIVATE
if [ -n "${GTASA:-}" ]; then
  [ -f "$GTASA/manifest.json" ] || { echo "Нет пакета карты: $GTASA/manifest.json"; exit 1; }
  TAG=gtasa-PRIVATE; mkdir -p "$APP/www/assets/gtasa"
  for d in hd lod int col tex manifest.json paths.bin radar.png; do cp -r "$GTASA/$d" "$APP/www/assets/gtasa/"; done
fi
ICON=$ROOT/tools/icon-source.png; [ -f "$ICON" ] || ICON=$ROOT/www/icons/icon-512.png
$PYTHON "$ROOT/tools/ios/bundle.py" "$APP" "$VER" "$ICON"
# Готовое приложение: версия, части карты и суммы списков, вшитые в исполняемый файл
$PYTHON - "$APP" "$VER" "${MAPURLS:-}" "${MAPSUMS:-}" <<'PY'
import hashlib, json, plistlib, sys
app, ver, urls, sums = sys.argv[1:]
info, exe = plistlib.load(open(app + '/Info.plist', 'rb')), open(app + '/Vexorium', 'rb').read()
parts = info.get('VXMapParts', [])
assert info['CFBundleShortVersionString'] == ver, 'версия в Info.plist: ' + info['CFBundleShortVersionString']
assert info.get('NSMicrophoneUsageDescription') and b'window.vxMic=1' in exe, 'нет доступа к микрофону для голосового чата'
assert len(parts) == (len(json.load(open(urls))) if urls else 0), 'частей карты в Info.plist: %d' % len(parts)
for f in ['www/version.json'] + (['map.sum'] if sums else []):
    assert hashlib.sha256(open(app + '/' + f, 'rb').read()).hexdigest().encode() in exe, 'сумма не вшита: ' + f
print('Приложение проверено: версия %s, частей карты %d, файлов карты в списке %d' % (ver, len(parts), len(open(app + '/map.sum').read().split('\n')) if sums else 0))
PY
mkdir -p "$ROOT/dist"
OUT=${OUT:-$ROOT/dist/Vexorium-$VER-$TAG.ipa}
rm -f "$OUT" && (cd "$WORK" && zip -qry "$OUT" Payload)
echo "$OUT"
