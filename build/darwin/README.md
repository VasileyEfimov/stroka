# Локальная сборка для Apple Silicon и Intel

Используйте один Mac с Xcode Command Line Tools, Go 1.25 или новее,
Node.js 24 и npm. Установите недостающие инструменты Apple командой
`xcode-select --install` и дождитесь завершения установки. В корне
проверенного публичного снимка подготовьте Wails и зависимости редактора.

```sh
go install github.com/wailsapp/wails/v2/cmd/wails@v2.16.0
gobin="$(go env GOBIN)"
export PATH="${gobin:-$(go env GOPATH)/bin}:$PATH"
wails doctor
npm ci --include=optional --prefix editor
node build/release.mjs macos --universal
```

Wails собирает `build/bin/macos/run/Stroka.app` для двух архитектур.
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
запуск на Apple Silicon. Публикация выпуска выполняется отдельно.
