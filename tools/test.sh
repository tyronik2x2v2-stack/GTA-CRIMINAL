#!/bin/bash
# Все проверки: node --test. Модули игры импортируют 'three' (в браузере его подставляет importmap) — здесь тот же файл из www/lib.
cd "$(dirname "$0")/.." || exit 1
exec node --import 'data:text/javascript,import { register } from "node:module"; register("./tools/three-hook.mjs", "file://'"$PWD"'/");' --test "$@"
