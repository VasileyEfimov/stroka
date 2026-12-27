# Сборка в Ubuntu 22.04 сохраняет совместимость glibc с текущей машиной.
# Компиляторы и пакеты разработки остаются в контейнере, не меняя host APT.
FROM golang:1.25-bookworm AS go-toolchain
FROM node:24-bookworm AS node-toolchain
FROM ubuntu:22.04 AS builder
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates git build-essential pkg-config libgtk-3-dev libwebkit2gtk-4.1-dev \
    && rm -rf /var/lib/apt/lists/*
COPY --from=go-toolchain /usr/local/go /usr/local/go
COPY --from=node-toolchain /usr/local/bin/node /usr/local/bin/node
COPY --from=node-toolchain /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/npm
RUN ln -s /usr/local/lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm
ENV PATH="/usr/local/go/bin:${PATH}"
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY editor/package.json ./editor/
COPY editor/core ./editor/core
COPY editor/view ./editor/view
COPY editor/syntax ./editor/syntax
COPY editor/demo/public ./editor/demo/public
COPY frontend/package.json frontend/package-lock.json frontend/.npmrc ./frontend/
RUN cd frontend && npm ci --include=optional
COPY frontend/index.html frontend/vite.config.js ./frontend/
COPY wails.json ./
COPY frontend/src ./frontend/src
COPY frontend/public ./frontend/public
COPY internal/i18n ./internal/i18n
# Корпус нужен для проверки точности и безопасности подсветки PlantUML.
COPY internal/infrastructure/plantuml/testdata ./internal/infrastructure/plantuml/testdata
RUN cd frontend && npm test
COPY main.go ./
COPY build/appicon.png ./build/appicon.png
COPY internal ./internal
RUN go test ./... && go test -race ./internal/... \
    && go build -tags desktop,production,webkit2_41 -o /out/stroka .

# Упаковка использует сведения о библиотеках именно из среды компоновки.
FROM builder AS deb-builder
COPY build/linux ./build/linux
RUN ./build/linux/deb.sh /out/stroka /out

FROM scratch AS deb
COPY --from=deb-builder /out/ /

# Обычный режим по-прежнему экспортирует только бинарник.
FROM scratch AS binary
COPY --from=builder /out/stroka /stroka
