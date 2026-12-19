#!/usr/bin/env bash
# Локальная сборка Android APK (Capacitor) → download/Vexorium.apk (постоянная прямая ссылка в README).
# Нужны: Android SDK (platforms;android-35, build-tools;35.0.0) в ANDROID_HOME, JDK 17+, node.
# Использование: ANDROID_HOME=/путь/к/sdk WORK=/tmp/apkbuild tools/android/build-apk.sh
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
WORK=${WORK:-/tmp/vexorium-apk}
mkdir -p "$WORK"
cp "$ROOT/package.json" "$ROOT/capacitor.config.json" "$WORK/"
rm -rf "$WORK/www" && cp -r "$ROOT/www" "$WORK/www"
cd "$WORK"
[ -d node_modules ] || npm install --no-audit --no-fund
[ -d android ] || npx cap add android
npx cap sync android
M=android/app/src/main/AndroidManifest.xml
# нативный модуль обновления (скачать APK → установщик)
cp "$ROOT"/tools/android/java/*.java android/app/src/main/java/com/criminalrp/game/
grep -q REQUEST_INSTALL_PACKAGES $M || sed -i 's|<uses-permission android:name="android.permission.INTERNET" />|<uses-permission android:name="android.permission.INTERNET" />\n    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />|' $M
# постоянный ключ подписи: обновление ставится поверх старой версии только с тем же ключом
KS="$ROOT/tools/android/vexorium.keystore"
if [ -f "$KS" ]; then mkdir -p ~/.android && cp "$KS" ~/.android/debug.keystore; fi
grep -q screenOrientation $M || sed -i 's|<activity|<activity android:screenOrientation="sensorLandscape"|' $M
sed -i -E 's#(name="(app_name|title_activity_main)">)[^<]*#\1Vexorium#' android/app/src/main/res/values/strings.xml
for d in mdpi hdpi xhdpi xxhdpi xxxhdpi; do
  for f in ic_launcher ic_launcher_round ic_launcher_foreground; do
    [ -f android/app/src/main/res/mipmap-$d/$f.png ] && cp www/icons/icon-192.png android/app/src/main/res/mipmap-$d/$f.png || true
  done
done
rm -rf android/app/src/main/res/mipmap-anydpi-v26
(cd android && ANDROID_SDK_ROOT=$ANDROID_HOME ./gradlew assembleDebug --no-daemon -q)
mkdir -p "$ROOT/download"
cp android/app/build/outputs/apk/debug/app-debug.apk "$ROOT/download/Vexorium.apk"
echo "OK: $ROOT/download/Vexorium.apk"
