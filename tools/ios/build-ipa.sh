#!/usr/bin/env bash
# Сборка .ipa (без подписи) для iPhone прямо на Linux: clang + ld64.lld + iOS SDK (theos/sdks).
# Использование: tools/ios/build-ipa.sh [версия]   → dist/Vexorium-<версия>-unsigned.ipa
# Карта GTA SA: GTASA=/путь/к/пакету tools/ios/build-ipa.sh → dist/Vexorium-<версия>-gtasa-PRIVATE.ipa (не публиковать).
# Карта отдельно: MAPFILES=1 — маленький IPA, который один раз просит файлы map1.bin… (tools/ios/make-mappack.mjs).
# Нет clang/lld — берётся zig (pip install ziglang, переменная PYTHON задаёт интерпретатор).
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
CLANG=${CLANG:-clang}
PYTHON=${PYTHON:-python3}
FW="-framework UIKit -framework WebKit -framework Foundation -framework CoreGraphics -framework UniformTypeIdentifiers"
DEF=; [ -z "${MAPFILES:-}" ] || DEF=-DVX_MAPFILES
if command -v "$CLANG" >/dev/null; then
  $CLANG -target arm64-apple-ios14.0 -isysroot "$SDK" -fobjc-arc -O2 -fuse-ld=lld \
    -Wl,-platform_version,ios,14.0,16.5 -Wl,-adhoc_codesign $DEF "$ROOT/tools/ios/main.m" -lz $FW -o "$WORK/Vexorium"
else
  $PYTHON -m ziglang cc -target aarch64-ios.14.0 -isysroot "$SDK" -I"$SDK/usr/include" -F"$SDK/System/Library/Frameworks" -L"$SDK/usr/lib" \
    -fobjc-arc -O2 -w -Wl,-headerpad,0x4000 $DEF "$ROOT/tools/ios/main.m" "$SDK/usr/lib/libSystem.B.tbd" "$SDK/usr/lib/libz.1.tbd" -lobjc $FW -o "$WORK/Vexorium"
  # zig пишет в заголовок свою версию SDK — ставим настоящую (16.5), от неё зависит поведение UIKit
  $PYTHON - "$WORK/Vexorium" <<'PY'
import struct, sys
b = bytearray(open(sys.argv[1], 'rb').read()); o = 32
for _ in range(struct.unpack_from('<I', b, 16)[0]):
    c, n = struct.unpack_from('<II', b, o)
    if c == 0x32: struct.pack_into('<I', b, o + 16, 16 << 16 | 5 << 8)
    o += n
open(sys.argv[1], 'wb').write(b)
PY
fi
APP=$WORK/Payload/Vexorium.app
rm -rf "$WORK/Payload" && mkdir -p "$APP"
cp "$WORK/Vexorium" "$APP/"
cp -r "$ROOT/www" "$APP/www" && rm -rf "$APP/www/sw.js" "$APP/www/assets/gtasa"
TAG=unsigned; [ -z "${MAPFILES:-}" ] || TAG=mapfiles
if [ -n "${GTASA:-}" ]; then
  [ -f "$GTASA/manifest.json" ] || { echo "Нет пакета карты: $GTASA/manifest.json"; exit 1; }
  TAG=gtasa-PRIVATE; mkdir -p "$APP/www/assets/gtasa"
  for d in hd lod int col tex manifest.json paths.bin radar.png; do cp -r "$GTASA/$d" "$APP/www/assets/gtasa/"; done
fi
ICON=$ROOT/tools/icon-source.png; [ -f "$ICON" ] || ICON=$ROOT/www/icons/icon-512.png
$PYTHON "$ROOT/tools/ios/bundle.py" "$APP" "$VER" "$ICON"
mkdir -p "$ROOT/dist"
OUT=${OUT:-$ROOT/dist/Vexorium-$VER-$TAG.ipa}
rm -f "$OUT" && (cd "$WORK" && zip -qry "$OUT" Payload)
echo "$OUT"
