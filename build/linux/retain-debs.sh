#!/usr/bin/env bash
# Храним три старшие версии Stroka. Порядок четырёхзначных номеров
# не зависит от времени копирования файла или повторной сборки.
set -euo pipefail
export LC_ALL=C
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
[[ -d bin/linux-x64/install ]] || exit 0
for dir in bin bin/linux-x64 bin/linux-x64/install; do
    [[ ! -L "$dir" ]] || { echo "Пропуск очистки по ссылке: $dir" >&2; exit 0; }
done
packages=()
for file in bin/linux-x64/install/stroka_1.0.[0-9][0-9][0-9][0-9]_amd64.deb; do
    if [[ -f "$file" && ! -L "$file" ]]; then packages+=("$file"); fi
done
for ((i=0; i<${#packages[@]}-3; i++)); do
    rm -v -- "${packages[i]}"
done
