import {execFileSync} from 'node:child_process';
import {chmodSync, closeSync, constants, copyFileSync, openSync, readFileSync, realpathSync, unlinkSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {gzipSync} from 'node:zlib';

// Сборка Go с //go:embed требует ровно один файл по фиксированному пути.
// Промежуточные файлы Cargo и подписанные копии держим вне исходников Go.
export function withLangIndex({
  os, stage, universal = false, root = process.cwd(),
  host = process.platform, arch = process.arch, env = process.env,
}, build, run = execFileSync) {
  const project = join(root, 'lang-index');
  const target = join(project, 'target');
  const worker = join(root, 'internal/infrastructure/indexbin/worker.bin');
  const cargoEnv = {...env};
  const crossWindows = os === 'windows' && (host !== 'win32' || arch !== 'x64');
  delete cargoEnv.CARGO_BUILD_TARGET;
  const cargo = (triple = '') => {
    const args = ['build', '--manifest-path', join(project, 'Cargo.toml'),
      '--target-dir', target, '--release', '--locked'];
    if (triple) args.push('--target', triple);
    run('cargo', args, {env: cargoEnv, stdio: 'inherit'});
    return join(target, triple, 'release', os === 'windows' ? 'stroka-index.exe' : 'stroka-index');
  };

  let binary;
  if (os === 'macos') {
    // Wails собирает оба среза с одними исходниками. Универсальный
    // worker можно извлечь и запустить на любом из двух процессоров.
    const architectures = universal ? ['arm64', 'x86_64'] : [arch === 'arm64' ? 'arm64' : 'x86_64'];
    const inputs = architectures.map(cpu => cargo((cpu === 'arm64' ? 'aarch64' : cpu) + '-apple-darwin'));
    binary = join(stage, 'stroka-index');
    const command = (tool, ...args) => run(tool, args, {stdio: 'inherit'});
    if (universal) command('lipo', '-create', ...inputs, '-output', binary);
    else copyFileSync(inputs[0], binary, constants.COPYFILE_EXCL);
    chmodSync(binary, 0o755);
    command('lipo', binary, '-verify_arch', ...architectures);
    // Внешняя подпись .app не распространяется на извлечённый процесс.
    // Подписываем после lipo и до встраивания, не меняя кеш Cargo.
    command('codesign', '--force', '--sign', '-', '--timestamp=none', binary);
    command('codesign', '--verify', '--strict', '--all-architectures', binary);
    // Проверяем запуск подписанной копии на процессоре машины сборки.
    // Для запроса структуры достаточно исходника в памяти, без записи кеша.
    const request = {kind: 'outline', path: 'sample.go', text: 'package sample\nfunc Sample() {}\n'};
    const reply = run(binary, ['query'], {encoding: 'utf8',
      input: JSON.stringify({root: realpathSync(root), request}), stdio: ['pipe', 'pipe', 'inherit']});
    if (!JSON.parse(reply).items?.some(item => item.name === 'Sample' && item.line === 2)) {
      throw Error('Подписанный индексатор не распознал тестовое объявление');
    }
  } else if (crossWindows) {
    // Си-парсеры tree-sitter и линковщик Rust должны использовать одну
    // целевую платформу. Не меняем компилятор самой IDE и окружение Wails.
    cargoEnv.CC_x86_64_pc_windows_gnu ||= 'x86_64-w64-mingw32-gcc';
    cargoEnv.AR_x86_64_pc_windows_gnu ||= 'x86_64-w64-mingw32-ar';
    cargoEnv.CARGO_TARGET_X86_64_PC_WINDOWS_GNU_LINKER ||= cargoEnv.CC_x86_64_pc_windows_gnu;
    binary = cargo('x86_64-pc-windows-gnu');
  } else {
    binary = cargo();
  }

  // Сжимаем готовый файл после всех проверок и подписи. Отдельный open
  // позволяет удалить неполную запись и не тронуть файл другой сборки.
  const image = gzipSync(readFileSync(binary), {level: 6});
  const fd = openSync(worker, 'wx', 0o600);
  try {
    try { writeFileSync(fd, image); } finally { closeSync(fd); }
    // При кросс-сборке проверяем извлечение и очистку, не запускаем PE на Linux.
    const tests = ['test', '-tags', 'lang_index'];
    if (crossWindows) tests.push('-run', '^TestPrivateExecutable$');
    run('go', [...tests, './internal/infrastructure/indexbin'], {stdio: 'inherit'});
    build();
  } finally {
    unlinkSync(worker);
  }
}
