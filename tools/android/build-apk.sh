#!/usr/bin/env bash
# Локальная сборка Android APK (Capacitor) → download/Vexorium.apk (постоянная прямая ссылка в README).
# Нужны: Android SDK (platforms;android-35, build-tools;35.0.0) в ANDROID_HOME, JDK 17+, node.
# Использование: ANDROID_HOME=/путь/к/sdk WORK=/tmp/apkbuild tools/android/build-apk.sh
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
WORK=${WORK:-/tmp/vexorium-apk}
mkdir -p "$WORK"
cp "$ROOT/package.json" "$ROOT/capacitor.config.json" "$WORK/"
rm -rf "$WORK/www" && cp -r "$ROOT/www" "$WORK/www" && rm -rf "$WORK/www/assets/gtasa" "$WORK/www/assets/gta" # личное и исходники
cd "$WORK"
[ -d node_modules ] || npm install --no-audit --no-fund
[ -d android ] || npx cap add android
npx cap sync android
M=android/app/src/main/AndroidManifest.xml
# нативный модуль обновления: файлы игры, личные файлы, замена самой программы
cp "$ROOT"/tools/android/java/*.java android/app/src/main/java/com/criminalrp/game/
grep -q REQUEST_INSTALL_PACKAGES $M || sed -i 's|<uses-permission android:name="android.permission.INTERNET" />|<uses-permission android:name="android.permission.INTERNET" />\n    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />|' $M
grep -q UPDATE_PACKAGES_WITHOUT $M || sed -i 's|<uses-permission android:name="android.permission.INTERNET" />|<uses-permission android:name="android.permission.INTERNET" />\n    <uses-permission android:name="android.permission.UPDATE_PACKAGES_WITHOUT_USER_ACTION" />|' $M
# микрофон для голосового чата; разрешение у игрока спрашивает Android, когда он первый раз нажмёт кнопку
grep -q RECORD_AUDIO $M || sed -i 's|<uses-permission android:name="android.permission.INTERNET" />|<uses-permission android:name="android.permission.INTERNET" />\n    <uses-permission android:name="android.permission.RECORD_AUDIO" />\n    <uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />\n    <uses-feature android:name="android.hardware.microphone" android:required="false" />|' $M
grep -q 'VxShell' $M || sed -i 's|</application>|    <receiver android:name=".VxShell$Result" android:exported="false" />\n    </application>|' $M
# эмодзи из служб Google игре не нужны, а при их перезапуске система закрывала бы и игру
grep -q EmojiCompat $M || sed -i -e '0,/<manifest /s|<manifest |<manifest xmlns:tools="http://schemas.android.com/tools" |' -e 's|</application>|    <provider android:name="androidx.startup.InitializationProvider" android:authorities="${applicationId}.androidx-startup" android:exported="false" tools:node="merge">\n            <meta-data android:name="androidx.emoji2.text.EmojiCompatInitializer" tools:node="remove" />\n        </provider>\n    </application>|' $M
# VXKEY=ключ — личная сборка: сама скачает карту и машины GTA SA по списку www/assets/private.enc (не публиковать)
mkdir -p android/app/src/main/assets && printf %s "${VXKEY:-}" > android/app/src/main/assets/vxkey.txt
# постоянный ключ подписи: обновление ставится поверх старой версии только с тем же ключом
KS="$ROOT/tools/android/vexorium.keystore"
if [ -f "$KS" ]; then mkdir -p ~/.android && cp "$KS" ~/.android/debug.keystore; fi
grep -q screenOrientation $M || sed -i 's|<activity|<activity android:screenOrientation="sensorLandscape"|' $M
sed -i -E 's#(name="(app_name|title_activity_main)">)[^<]*#\1Vexorium#' android/app/src/main/res/values/strings.xml
# полный экран: тема без ActionBar и строки состояния (MainActivity дополнительно прячет системные панели)
ST=android/app/src/main/res/values/styles.xml
if [ -f $ST ] && ! grep -q windowFullscreen $ST; then
  sed -i -E 's#(<style name="AppTheme.NoActionBar(Launch)?"[^>]*>)#\1\n        <item name="android:windowFullscreen">true</item>\n        <item name="android:windowDrawsSystemBarBackgrounds">true</item>\n        <item name="android:statusBarColor">@android:color/transparent</item>\n        <item name="android:navigationBarColor">@android:color/transparent</item>#' $ST
fi
grep -q 'android:theme="@style/AppTheme.NoActionBarLaunch"' $M || grep -q 'AppTheme.NoActionBar' $M || sed -i 's|<activity|<activity android:theme="@style/AppTheme.NoActionBarLaunch"|' $M
for d in mdpi hdpi xhdpi xxhdpi xxxhdpi; do
  for f in ic_launcher ic_launcher_round ic_launcher_foreground; do
    [ -f android/app/src/main/res/mipmap-$d/$f.png ] && cp www/icons/icon-192.png android/app/src/main/res/mipmap-$d/$f.png || true
  done
done
rm -rf android/app/src/main/res/mipmap-anydpi-v26
(cd android && ANDROID_SDK_ROOT=$ANDROID_HOME ./gradlew assembleDebug --no-daemon -q)
# голосовой чат без этого разрешения молчит: проверяем манифест, который попал в apk
grep -rlq android.permission.RECORD_AUDIO android/app/build/intermediates/*merged_manifest*/ || { echo 'В apk нет разрешения на микрофон'; exit 1; }
mkdir -p "$ROOT/download"
cp android/app/build/outputs/apk/debug/app-debug.apk "$ROOT/download/Vexorium.apk"
echo "OK: $ROOT/download/Vexorium.apk"
