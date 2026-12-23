#!/usr/bin/env bash
# Сборка Vexorium для Windows (x64): download/Vexorium-PC.zip
# Нужен Go 1.24+. Работает на Linux (кросс-компиляция без cgo).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
WORK="${WORK:-$(mktemp -d)}"
VER="$(node -e "console.log(require('$ROOT/www/version.json').version)")"
rm -rf "$WORK/src" && mkdir -p "$WORK/src"
cp "$ROOT"/tools/pc/{main,pack,patch,delta,packs,selfupdate,why}.go "$ROOT/tools/pc/go.mod" "$ROOT/tools/pc/go.sum" "$WORK/src/"
# VXKEY=ключ — личная сборка: сама скачает карту и машины GTA SA по списку www/assets/private.enc (не публиковать)
printf %s "${VXKEY:-}" > "$WORK/src/key.txt"
# DELTA=файл из delta.mjs — вместе с NEED_MAP: exe соберёт новую версию из старых vex*.bin
# NEED_MAP=1 — маленький exe без игры внутри: он берёт её из Vexorium.ipa или vex1.bin… рядом с собой
if [ -n "${NEED_MAP:-}" ]; then mkdir -p "$WORK/src/www" && echo 1 > "$WORK/src/www/need-map"; [ -z "${DELTA:-}" ] || cp "$DELTA" "$WORK/src/www/delta.gz"; else cp -r "$ROOT/www" "$WORK/src/www"; rm -rf "$WORK/src/www/assets/gtasa" "$WORK/src/www/assets/gta" "$WORK/src/www/assets/cars/"{bmw_f90_m5_mobile_24mb.glb,car-destruction*}; fi
cd "$WORK/src"
# иконка и манифест Windows
python3 - "$ROOT/www/img/logo.jpg" "$WORK/src/icon.png" <<'PY'
import sys
from PIL import Image
im = Image.open(sys.argv[1]).convert('RGBA')
s = min(im.size); im = im.crop(((im.width - s) // 2, (im.height - s) // 2, (im.width + s) // 2, (im.height + s) // 2)).resize((256, 256))
im.save(sys.argv[2])
PY
mkdir -p winres
cat > winres/winres.json <<EOF
{
  "RT_GROUP_ICON": { "#1": { "0000": ["icon.png"] } },
  "RT_MANIFEST": { "#1": { "0409": { "identity": { "name": "Vexorium", "version": "$VER.0" }, "description": "Vexorium RolePlay", "minimum-os": "win10", "execution-level": "as invoker", "dpi-awareness": "per monitor v2", "use-common-controls-v6": true } } },
  "RT_VERSION": { "#1": { "0000": { "fixed": { "file_version": "$VER.0", "product_version": "$VER.0" }, "info": { "0409": { "ProductName": "Vexorium RolePlay", "FileDescription": "Vexorium RolePlay", "ProductVersion": "$VER", "FileVersion": "$VER" } } } } }
}
EOF
cp icon.png winres/icon.png
GOFLAGS=-mod=mod go run github.com/tc-hib/go-winres@latest make --arch amd64
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 GOFLAGS=-mod=mod go build -trimpath -ldflags "-s -w -H windowsgui" -o "$WORK/Vexorium/Vexorium.exe" .
cat > "$WORK/Vexorium/Прочитай меня.txt" <<EOF
Vexorium RolePlay $VER для Windows 10/11

Запуск: распакуйте папку и откройте Vexorium.exe.
Если Windows покажет «Windows защитил ваш компьютер» — нажмите «Подробнее» → «Выполнить в любом случае».
Если игра не открывается — установите Microsoft Edge WebView2 Runtime (обычно уже есть в Windows 10/11).

Управление: WASD — ходьба/езда, мышь — камера, Shift — бег, Пробел — прыжок, F — сесть/выйти из машины,
E — действие, Q — удар, X — огонь, R — перезарядка, C — оружие, M — карта, V — вид камеры,
T или Enter — чат, N — двигатель, L — замок, H — сигнал, Esc — меню.
EOF
mkdir -p "$ROOT/download"
rm -f "$ROOT/download/Vexorium-PC.zip"
# zipfile помечает русские имена как UTF-8; архив от zip Windows распаковывала с ошибкой
(cd "$WORK" && python3 -c "import zipfile as z; a = z.ZipFile('$ROOT/download/Vexorium-PC.zip', 'w', z.ZIP_DEFLATED, compresslevel=9); [a.write('Vexorium/' + n) for n in ('Vexorium.exe', 'Прочитай меня.txt')]; a.close()")
ls -la "$ROOT/download/Vexorium-PC.zip"
