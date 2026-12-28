# Локальная сборка для Apple Silicon и Intel

Используйте один Mac с Xcode Command Line Tools, Go 1.25 или новее,
Node.js 24, npm и стабильным Rust через rustup. Установите недостающие инструменты Apple командой
`xcode-select --install` и дождитесь завершения установки. В корне
проверенного публичного снимка подготовьте обе цели Rust, Wails и зависимости редактора.

```sh
rustup toolchain install stable --profile minimal
export RUSTUP_TOOLCHAIN=stable
rustup target add aarch64-apple-darwin x86_64-apple-darwin
go install github.com/wailsapp/wails/v2/cmd/wails@v2.16.0
gobin="$(go env GOBIN)"
export PATH="${gobin:-$(go env GOPATH)/bin}:$PATH"
wails doctor
npm ci --include=optional --prefix editor
node build/release.mjs macos --universal
```

Cargo собирает индексатор для обоих процессоров по `lang-index/Cargo.lock`.
Скрипт объединяет срезы через `lipo`, подписывает индексатор локально,
проверяет подпись и выполняет пробный разбор кода. Затем Wails встраивает
подписанную программу в `build/bin/macos/run/Stroka.app` с тегом `lang_index`.
Во время работы приложение извлекает её только по запросу анализа кода.
Пользователю не нужно устанавливать Rust.

Скрипт извлекает каждую архитектуру через `lipo`, ставит локальную подпись,
проверяет её и упаковывает копии через `ditto`. После обратной распаковки
он сверяет архитектуру, подпись и содержимое исполняемого файла.
В `build/bin/macos/install/` появятся `Stroka-<версия>-macOS-arm64.zip`
и `Stroka-<версия>-macOS-x64.zip`. Проверьте запуск на целевых Mac
по [инструкции установки](../macOS.md). Для проверки на текущем Mac
без создания ZIP используйте `node build/release.mjs macos`.

Подпись ad hoc не удостоверяет автора. Developer ID и нотариализация
Apple в этом процессе не используются.

Ту же команду выполняет [GitHub Actions](../../.github/workflows/macos.yml)
на macOS при обновлении версии в main. Вручную её можно запустить через
Actions → Stroka для macOS → Run workflow. Артефакт с идентификатором
публичного коммита содержит два ZIP и хранится семь дней. Задание проверяет
подписи обоих пакетов и запуск приложения на архитектуре машины сборки.
Для выпуска 1.0.0148 используется Intel. Публикация выпуска выполняется отдельно.
