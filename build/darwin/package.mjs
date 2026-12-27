import {execFileSync} from 'node:child_process';
import {chmodSync, mkdirSync, renameSync} from 'node:fs';
import {join} from 'node:path';

const command = (tool, ...args) => execFileSync(tool, args, {encoding: 'utf8'}).trim();

// Работаем только с копиями. Подпись универсального приложения сохраняется
// в run, а каждую одноархитектурную копию подписываем после замены бинарника.
export function macPackages(source, stage, version, executable, run = command) {
  const contents = 'Contents';
  const binary = join(contents, 'MacOS', executable);
  const plist = join(source, contents, 'Info.plist');
  const field = key => run('plutil', '-extract', key, 'raw', '-o', '-', plist);
  if (field('CFBundleExecutable') !== executable || field('CFBundleShortVersionString') !== version ||
      field('CFBundleVersion') !== version || !field('NSMicrophoneUsageDescription')) {
    throw Error('Проверьте версию, исполняемый файл и доступ к микрофону в Info.plist');
  }
  run('lipo', join(source, binary), '-verify_arch', 'arm64', 'x86_64');
  const packages = [];
  for (const [arch, suffix] of [['arm64', 'arm64'], ['x86_64', 'x64']]) {
    const dir = join(stage, suffix);
    const app = join(dir, 'Stroka.app');
    const file = `Stroka-${version}-macOS-${suffix}.zip`;
    const zip = join(stage, file);
    const unpacked = join(dir, 'verify');
    const check = bundle => {
      if (run('lipo', '-archs', join(bundle, binary)) !== arch) throw Error('Неверная архитектура ' + file);
      run('codesign', '--verify', '--deep', '--strict', bundle);
    };
    mkdirSync(dir);
    run('ditto', source, app);
    const thin = join(dir, executable);
    run('lipo', join(source, binary), '-thin', arch, '-output', thin);
    chmodSync(thin, 0o755);
    renameSync(thin, join(app, binary));
    run('codesign', '--force', '--sign', '-', '--timestamp=none', app);
    check(app);
    run('ditto', '-c', '-k', '--norsrc', '--keepParent', app, zip);
    run('ditto', '-x', '-k', zip, unpacked);
    check(join(unpacked, 'Stroka.app'));
    run('cmp', join(app, binary), join(unpacked, 'Stroka.app', binary));
    packages.push(file);
  }
  return packages;
}
