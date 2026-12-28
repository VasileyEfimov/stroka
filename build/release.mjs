// Запуск из корня проекта или из IDE. Нативные сборки используют Wails,
// пакет Debian дополнительно требует dpkg-dev на машине компоновки.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import config from '../wails.json' with { type: 'json' };
import { macPackages } from './darwin/package.mjs';
import { withLangIndex } from './lang-index.mjs';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const [os, option, ...extra] = process.argv.slice(2);
const mac = os === 'macos';
const windows = os === 'windows';
if ((!mac && !windows && os !== 'linux') || extra.length ||
    (option && option !== (mac ? '--universal' : '--run-only'))) {
  throw Error('Запуск: node build/release.mjs linux|windows [--run-only] или macos [--universal]');
}
if ((mac && process.platform !== 'darwin') ||
    (os === 'linux' && (process.platform !== 'linux' || process.arch !== 'x64'))) {
  throw Error('Собирайте macOS на Mac, Linux — на Linux x64.');
}
const version = config.info.productVersion;
if (!/^1\.0\.\d{4}$/.test(version)) throw Error('Ожидается версия 1.0.XXXX в wails.json');
const bin = 'build/bin';
const dest = join(bin, mac ? 'macos' : os + '-x64');
const run = join(dest, 'run');
const install = join(dest, 'install');
mkdirSync(run, { recursive: true });
mkdirSync(join(bin, 'macos'), { recursive: true });
copyFileSync('build/macOS.md', join(bin, 'macos/README.md'));
const stage = mkdtempSync(join(bin, '.release-'));
const name = windows ? 'stroka.exe' : mac ? 'Stroka.app' : 'stroka';
const output = join(stage, name);
const args = ['build', '-m', '-nosyncgomod', '-trimpath', '-tags', os === 'linux' ? 'webkit2_41,lang_index' : 'lang_index'];
try {
  if (mac) {
    if (option) args.push('-platform', 'darwin/universal');
  } else {
    args.push('-platform', os + '/amd64', '-o', relative(bin, output));
    if (windows && !option) args.push('-nsis', '-installscope', 'user');
  }
  withLangIndex({os, stage, universal: option === '--universal'}, () => {
    execFileSync('wails', args, { stdio: 'inherit' });
  });

  if (mac) {
    // В install попадают только проверенные архивы одной и той же сборки.
    const packages = option ? macPackages(join(bin, name), stage, version, config.outputfilename) : [];
    const previous = join(run, name);
    if (packages.length) mkdirSync(install, { recursive: true });
    const outputs = [[join(bin, name), previous], ...packages.map(file => [join(stage, file), join(install, file)])];
    const moved = [];
    try {
      for (const [source, target] of outputs) {
        if (existsSync(target)) {
          const saved = join(stage, 'previous-' + moved.length);
          renameSync(target, saved);
          moved.push([saved, target]);
        }
        renameSync(source, target);
        moved.push([target, source]);
      }
    } catch (error) {
      for (const [from, to] of moved.reverse()) renameSync(from, to);
      throw error;
    }
    for (const file of packages) console.log('Установка:', join(install, file));
  } else {
    if (!option) {
      const file = windows ? `Stroka-${version}-Setup-x64.exe` : `stroka_${version}_amd64.deb`;
      if (!windows) execFileSync('build/linux/deb.sh', [output, stage], { stdio: 'inherit' });
      const pkg = windows ? output + '.setup.exe' : join(stage, file);
      // Wails при отсутствии makensis только печатает предупреждение.
      if (!existsSync(pkg)) throw Error('Установщик не создан. Проверьте NSIS 3 и makensis в PATH.');
      mkdirSync(install, { recursive: true });
      renameSync(pkg, join(install, file));
      console.log('Установка:', join(install, file));
    }
    renameSync(output, join(run, name));
    if (os === 'linux' && !option) execFileSync('bash', ['build/linux/retain-debs.sh'], { stdio: 'inherit' });
    if (windows && !option) execFileSync(process.execPath, ['build/windows/retain-installers.mjs'], { stdio: 'inherit' });
  }
  console.log('Запуск:', join(run, name));
} finally {
  rmSync(stage, { recursive: true, force: true });
}
