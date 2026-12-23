#!/usr/bin/env bash
# Проверка распаковщика карты iPhone (tools/ios/mappack.h) на Linux: целая часть, обрезанная, повреждённая, полный диск, нет доступа, нет памяти.
# Нужны gcc и zlib1g-dev, для полного диска — sudo.
set -euo pipefail
cd "$(dirname "$0")/../.."
W=$(mktemp -d); trap 'sudo umount "$W/small" 2>/dev/null || true; chmod -R u+w "$W"; rm -rf "$W"' EXIT
gcc -g -O1 -Wall -Werror -fsanitize=address,undefined ${ZLIB:-} tools/tests/mappack.c ${ZLIBA:--lz} -o "$W/check"
gcc -O2 ${ZLIB:-} tools/tests/mappack.c ${ZLIBA:--lz} -o "$W/plain"
python3 - "$W" <<'P'
import os, struct, sys, zlib
w = sys.argv[1]; r = os.urandom(3 << 20); files = [('hd/1.bin', r), ('manifest.json', b'M' * 5000), ('tex/0/2.bin', os.urandom(3 << 20))]
o = b'VXMAP01\n' + struct.pack('<4I', 1, 1, 1, len(files)); at = []
for n, d in files:
    c = zlib.compressobj(9, zlib.DEFLATED, -15); z = c.compress(d) + c.flush(); at.append(len(o))
    o += struct.pack('<HIII', len(n), len(d), len(z), zlib.crc32(d)) + n.encode() + z
open(w + '/good.bin', 'wb').write(o); open(w + '/cut.bin', 'wb').write(o[:len(o) // 2])
b = bytearray(o); b[at[0] + 5000] ^= 255; open(w + '/bad.bin', 'wb').write(b)
P
bad=0
want() { local text="$1"; shift; local got; got=$("$@" 2>&1 | tail -1 || true); if [[ "$got" == *"$text"* ]]; then echo "ОК   $text"; else echo "СБОЙ ждали «$text», получили «$got»"; bad=1; fi; }
mkdir "$W/out" "$W/ro" "$W/small"
want 'ок' "$W/check" "$W/out" "$W/good.bin"
want 'скачан не полностью' "$W/check" "$W/out" "$W/cut.bin"
want 'повреждён' "$W/check" "$W/out" "$W/bad.bin"
chmod 500 "$W/ro"; want 'нет доступа' "$W/plain" "$W/ro" "$W/good.bin"
sudo mount -t tmpfs -o size=2m tmpfs "$W/small"; sudo chmod 777 "$W/small"; want 'не хватает места' "$W/plain" "$W/small" "$W/good.bin"
want 'не выделила память' bash -c "ulimit -v 6000; '$W/plain' '$W/out' '$W/good.bin'"
exit $bad
