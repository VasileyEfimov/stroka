#!/usr/bin/env bash
set -Eeuo pipefail

# Путь проекта определяется по скрипту: запуск из IDE не зависит от ее cwd.
project_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
run_after_build=false
target=binary
case "${1:-}" in
    '') ;;
    --run) run_after_build=true ;;
    --deb) target=deb ;;
    *) echo 'Использование: build/docker-build.sh [--run|--deb]' >&2; exit 2 ;;
esac
if (( $# > 1 )); then
    echo 'Допускается только один аргумент: --run или --deb.' >&2
    exit 2
fi
for command_name in docker df flock mktemp; do
    command -v "$command_name" >/dev/null || { echo "Не найдена команда: $command_name" >&2; exit 1; }
done
docker buildx version >/dev/null
# Проверяем реальное хранилище Docker; удаленный daemon этим скриптом не поддерживается.
docker_root=$(docker info --format '{{.DockerRootDir}}')
if [[ ! -d "$docker_root" ]]; then
    echo "Хранилище Docker недоступно локально: $docker_root" >&2
    exit 1
fi
echo 'Место для сборки: ожидается до 8 GiB для инструментов, слоев и кеша; нужен запас 10 GiB.'
df -h -- "$docker_root" "$project_dir"
free_bytes=$(df -B1 --output=avail -- "$docker_root" | tail -n 1 | tr -d ' ')
if (( free_bytes < 10 * 1024 * 1024 * 1024 )); then
    echo 'Недостаточно места в хранилище Docker: требуется минимум 10 GiB.' >&2
    exit 1
fi
free_bytes=$(df -B1 --output=avail -- "$project_dir" | tail -n 1 | tr -d ' ')
if (( free_bytes < 1024 * 1024 * 1024 )); then
    echo 'Недостаточно места в проекте: требуется минимум 1 GiB для результата.' >&2
    exit 1
fi
dest="$project_dir/build/bin/linux-x64"
mkdir -p "$dest/run" "$project_dir/build/bin/macos"
cp "$project_dir/build/macOS.md" "$project_dir/build/bin/macos/README.md"
# Блокировка исключает одновременную замену одного бинарника двумя сборками.
exec 9<"$project_dir/build"
flock -n 9 || { echo 'Другая сборка Stroka уже выполняется.' >&2; exit 1; }
output_dir=$(mktemp -d "$project_dir/build/bin/.docker-build.XXXXXX")
builder_name="stroka-${output_dir##*.docker-build.}"
builder_created=false
buildkit_image='moby/buildkit:buildx-stable-1'
image_existed=false
if docker image inspect "$buildkit_image" >/dev/null 2>&1; then image_existed=true; fi
cleanup() {
    local status=$?
    trap - EXIT
    # Удаляем только собственный builder: его контейнер, том, базовые слои и кеш.
    if "$builder_created"; then
        if ! docker buildx rm "$builder_name"; then
            echo "Не удалось удалить builder $builder_name; выполните docker buildx rm $builder_name." >&2
            status=1
        fi
    fi
    # Ранее существовавший служебный образ сохраняем. Новый удаляем без force:
    # Docker откажет в удалении, если его использует другой контейнер.
    if ! "$image_existed" && docker image inspect "$buildkit_image" >/dev/null 2>&1; then
        if ! docker image rm "$buildkit_image"; then
            echo "Образ $buildkit_image оставлен: Docker не разрешил его удаление." >&2
        fi
    fi
    rm -rf -- "$output_dir"
    return "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
# Отдельный BuildKit держит все базовые образы внутри собственного тома.
# Сеть host нужна из-за неработающего DNS в Docker bridge на текущей машине.
docker buildx create --name "$builder_name" --driver docker-container \
    --driver-opt network=host --driver-opt "image=$buildkit_image"
builder_created=true
docker buildx build --builder "$builder_name" --network host --progress plain \
    --target "$target" --output "type=local,dest=$output_dir" \
    -f "$project_dir/build/Dockerfile" "$project_dir"
# При неудаче старый бинарник сохраняется. Успешный результат заменяется атомарно.
test -s "$output_dir/stroka"
chmod +x "$output_dir/stroka"
if [[ $target == deb ]]; then
    packages=("$output_dir"/stroka_*_amd64.deb)
    [[ ${#packages[@]} == 1 && -s ${packages[0]} ]]
    mkdir -p "$dest/install"
    mv -f -- "${packages[0]}" "$dest/install/"
    echo "Пакет: $dest/install/${packages[0]##*/}"
fi
mv -f -- "$output_dir/stroka" "$dest/run/stroka"
if [[ $target == deb ]]; then
    bash "$project_dir/build/linux/retain-debs.sh"
fi
cleanup
flock -u 9
exec 9>&-
echo "Сборка завершена: $dest/run/stroka"
if "$run_after_build"; then
    cd "$project_dir"
    exec "$dest/run/stroka"
fi
