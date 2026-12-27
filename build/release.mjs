// Запуск из корня проекта или из IDE. Нативные сборки используют Wails,
// пакет Debian дополнительно требует dpkg-dev на машине компоновки.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import config from '../wails.json' with { type: 'json' };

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
const args = ['build', '-m', '-nosyncgomod', '-trimpath'];
try {
  if (mac) {
    if (option) args.push('-platform', 'darwin/universal');
  } else {
    args.push('-platform', os + '/amd64', '-o', relative(bin, output));
    if (windows && !option) args.push('-nsis', '-installscope', 'user');
    if (!windows) args.push('-tags', 'webkit2_41');
  }
  execFileSync('wails', args, { stdio: 'inherit' });

  if (mac) {
    // Wails выдаёт готовый подписанный комплект в корне bin.
    const previous = join(run, name);
    if (existsSync(previous)) renameSync(previous, join(stage, 'previous.app'));
    try {
      renameSync(join(bin, name), previous);
    } catch (error) {
      if (existsSync(join(stage, 'previous.app'))) renameSync(join(stage, 'previous.app'), previous);
      throw error;
    }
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
  }
  console.log('Запуск:', join(run, name));
} finally {
  rmSync(stage, { recursive: true, force: true });
}
