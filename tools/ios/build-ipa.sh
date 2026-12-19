#!/usr/bin/env bash
# Сборка .ipa (без подписи) для iPhone прямо на Linux: clang + ld64.lld + iOS SDK (theos/sdks).
# Использование: tools/ios/build-ipa.sh [версия]   → dist/CriminalRP-<версия>-unsigned.ipa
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
$CLANG -target arm64-apple-ios14.0 -isysroot "$SDK" -fobjc-arc -O2 -fuse-ld=lld \
  -Wl,-platform_version,ios,14.0,16.5 -Wl,-adhoc_codesign "$ROOT/tools/ios/main.m" \
  -framework UIKit -framework WebKit -framework Foundation -framework CoreGraphics -o "$WORK/CriminalRP"
APP=$WORK/Payload/CriminalRP.app
rm -rf "$WORK/Payload" && mkdir -p "$APP"
cp "$WORK/CriminalRP" "$APP/"
cp -r "$ROOT/www" "$APP/www" && rm -f "$APP/www/sw.js"
python3 "$ROOT/tools/ios/bundle.py" "$APP" "$VER" "$ROOT/www/icons/icon-512.png"
mkdir -p "$ROOT/dist"
OUT=$ROOT/dist/CriminalRP-$VER-unsigned.ipa
rm -f "$OUT" && (cd "$WORK" && zip -qry "$OUT" Payload)
echo "$OUT"
