#!/usr/bin/env bash
set -euo pipefail

# Пакет собирается на той же системе, где скомпонован исполняемый файл.
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.."
binary=${1:?Укажите путь к собранному приложению}
out=${2:?Укажите каталог пакетов}
version=$(node -p "require('./wails.json').info.productVersion")
[[ $version =~ ^1\.0\.[0-9]{4}$ ]] || { echo "Неверная версия: $version" >&2; exit 1; }
[[ $(dpkg --print-architecture) == amd64 ]] || { echo 'Нужна система amd64.' >&2; exit 1; }
# Не маркируем старую сборку версией из обновлённого дерева исходников.
node - "$binary" <<'JS'
const fs = require('node:fs');
const binary = fs.readFileSync(process.argv[2]);
if (binary.toString('hex', 0, 6) !== '7f454c460201' || binary.readUInt16LE(18) !== 62) {
  throw Error('Для пакета нужен ELF x86-64');
}
if (!binary.includes(fs.readFileSync('wails.json')) || !binary.includes(fs.readFileSync('frontend/dist/index.html'))) {
  throw Error('Пересоберите приложение с текущей версией и интерфейсом');
}
JS

mkdir -p "$out"
out=$(realpath "$out")
work=$(mktemp -d "$out/.deb.XXXXXX")
trap 'rm -rf -- "$work"' EXIT
pkg="$work/debian/stroka"
install -Dm755 "$binary" "$pkg/usr/bin/stroka"
install -Dm644 build/linux/stroka.desktop "$pkg/usr/share/applications/stroka.desktop"
install -Dm644 frontend/src/assets/stroka.png "$pkg/usr/share/icons/hicolor/128x128/apps/stroka.png"

cd "$work"
# dpkg-shlibdeps сопоставляет символы ELF с версиями пакетов дистрибутива.
# Git и открытие внешних ссылок вызываются отдельно, их в ELF нет.
# В Description оставляем ASCII, поскольку QApt в Ubuntu 22.04 искажает UTF-8.
echo 'Source: stroka' > debian/control
mkdir -p "$pkg/DEBIAN"
deps=$(dpkg-shlibdeps -O -edebian/stroka/usr/bin/stroka)
[[ $deps == shlibs:Depends=*libwebkit2gtk-4.1-0* ]] || { echo "Не обнаружен WebKitGTK 4.1: $deps" >&2; exit 1; }
cat > "$pkg/DEBIAN/control" <<CONTROL
Package: stroka
Version: $version
Architecture: amd64
Section: devel
Priority: optional
Maintainer: Efimov Vasily <141634471+VasileyEfimov@users.noreply.github.com>
Installed-Size: $(du -sk "$pkg/usr" | cut -f1)
Depends: ${deps#shlibs:Depends=}, git, xdg-utils
Description: Stroka - IDE for code and Markdown
 Edit code, navigate projects and work with Git, a terminal and AI agents.
CONTROL
# XZ понимают и старые графические установщики локальных пакетов.
name="stroka_${version}_amd64.deb"
dpkg-deb --root-owner-group -Zxz --build "$pkg" "$name"
mv -f -- "$name" "$out/$name"
