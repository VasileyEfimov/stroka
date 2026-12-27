# Как собрать и запустить Stroka на Mac

Для запуска на своём Mac платный сертификат Apple не нужен. Собирайте
приложение на самом Mac. Команды одинаковы для Apple Silicon и Intel.
Если вам прислали только эту инструкцию, понадобится ещё полная копия
исходников Stroka. Папка `build/bin` содержит лишь результаты сборки.

## 1. Подготовьте инструменты

Откройте «Терминал». Если инструменты командной строки Xcode ещё не
установлены, выполните команду и дождитесь окончания установки.

```sh
xcode-select --install
```

Для сборки Stroka нужны Go 1.25 или новее, Node.js 24 с npm и Wails CLI
2.16.0. Если у вас есть [Homebrew](https://brew.sh/), установите Go и Node.js
следующей командой.

```sh
brew install go node@24
```

Добавьте Node.js в `PATH`, установите Wails и проверьте окружение.

```sh
export PATH="$(brew --prefix node@24)/bin:$PATH"
go install github.com/wailsapp/wails/v2/cmd/wails@v2.16.0
gobin="$(go env GOBIN)"
export PATH="${gobin:-$(go env GOPATH)/bin}:$PATH"
go version
node --version
npm --version
wails version
wails doctor
```

Если установили Node.js без Homebrew, пропустите первую строку с `export`.
Изменения `PATH` действуют в текущем окне терминала. Чтобы они сохранялись,
добавьте строки настройки путей в профиль оболочки.

## 2. Соберите приложение

Перейдите в корень репозитория или распакованного архива с исходниками.
В этой папке должны лежать `wails.json`, `go.mod` и каталоги `editor`,
`frontend`, `internal` и `build`. Чтобы перейти в каталог, наберите
в терминале `cd`, пробел, перетащите папку проекта из Finder и нажмите
Enter. Проверьте состав папки. Запустите сборку и откройте результат.

```sh
ls wails.json go.mod build/release.mjs editor/package.json frontend/package.json
node build/release.mjs macos && open build/bin/macos/run/Stroka.app
```

При первой сборке нужен интернет для загрузки зависимостей. Wails сам
установит пакеты интерфейса и соберёт его по настройкам `wails.json`.
Обычная сборка рассчитана на архитектуру текущего Mac. Для универсальной
сборки под Apple Silicon и Intel используйте
`node build/release.mjs macos --universal`. Оба варианта записывают
приложение по одному пути. Проверить архитектуру можно командой
`lipo -archs build/bin/macos/run/Stroka.app/Contents/MacOS/stroka`.
У универсальной сборки в выводе должны быть `arm64` и `x86_64`.

## 3. Установите или обновите Stroka

Откройте в Finder папку результата командой `open build/bin/macos/run`.
Закройте все окна Stroka через Cmd+Q, сохранив изменения. Перетащите
`Stroka.app` в «Программы». При обновлении выберите «Заменить».
Откройте приложение из «Программ» и проверьте версию через
«Справка → О программе». Для работы с репозиториями проверьте
`git --version`. Для разработки с автоматическим обновлением используйте
`wails dev` из корня проекта.

Если не найден `wails`, проверьте `go env GOBIN GOPATH` и повторите
команды настройки `PATH` в том же терминале. При ошибке `EBADENGINE`
проверьте `node --version` и `which node`. Если загрузка зависимостей
прерывалась и сборка не находит Vite, из корня проекта выполните
`npm ci --include=optional --prefix frontend` и повторите сборку.

Для диктовки откройте Петю и нажмите микрофон. При первом запуске
разрешите доступ к системному микрофону. Текст запроса разрешения
включён в шаблоны `build/darwin/Info.plist` и `Info.dev.plist`.
Для локальной расшифровки при первой отправке Stroka загружает
библиотеку Vosk для Intel и Apple Silicon и русскую модель.

## 4. Когда нужен сертификат Apple

| Сценарий | Что нужно знать |
|---|---|
| Собираете Stroka на своём Mac | Wails 2.16.0 автоматически ставит локальную подпись через `codesign`. |
| Передаёте готовую `.app` на другой Mac | Gatekeeper может заблокировать запуск. Получатель может собрать приложение у себя из проверенных исходников. |
| Публикуете приложение вне Mac App Store | Для стандартной проверки Gatekeeper подпишите приложение сертификатом Developer ID Application и пройдите нотариализацию Apple. |

Если macOS блокирует скачанное приложение, сначала проверьте источник.
Не отключайте Gatekeeper. Подробнее в инструкциях [Apple о безопасном
запуске](https://support.apple.com/ru-ru/102445) и [о нотариализации](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution).

Команды сверены с настройками Stroka и [инструкцией Wails 2](https://v2.wails.io/docs/gettingstarted/installation/).
Сборка и запуск на macOS пока не проверены.
