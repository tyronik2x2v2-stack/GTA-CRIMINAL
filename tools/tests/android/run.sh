#!/usr/bin/env bash
# Модульная проверка tools/android/java/VxCore.java на обычной Java (нужны JDK 17+ и интернет для org.json)
set -euo pipefail
cd "$(dirname "$0")/../../.."
W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
curl -fsSL --retry 5 --retry-all-errors -o "$W/json.jar" https://repo1.maven.org/maven2/org/json/json/20240303/json-20240303.jar
# тестовый сервер без TLS
sed 's|SECURE = "https://"|SECURE = "http://"|' tools/android/java/VxCore.java > "$W/VxCore.java"
javac -encoding UTF-8 -cp "$W/json.jar" -d "$W/out" "$W/VxCore.java" tools/tests/android/VxCoreTest.java
java -Dfile.encoding=UTF-8 -Dstdout.encoding=UTF-8 -cp "$W/out:$W/json.jar" com.criminalrp.game.VxCoreTest
