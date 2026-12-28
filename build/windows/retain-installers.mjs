// Один сценарий для Windows и кросс-сборки из Linux. Каталог выпуска
// определяем от скрипта, чтобы запуск из другой папки не затронул её файлы.
import { lstatSync, readdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

function retainInstallers() {
  let dir = fileURLToPath(new URL('../', import.meta.url));
  for (const part of ['bin', 'windows-x64', 'install']) {
    dir = join(dir, part);
    const info = lstatSync(dir, { throwIfNoEntry: false });
    if (info?.isSymbolicLink()) {
      console.warn('Пропуск очистки по ссылке:', dir);
      return;
    }
    if (!info?.isDirectory()) return;
  }

  // При фиксированной длине номера порядок имён совпадает с порядком
  // версий. Дата файла при повторной сборке или копировании не важна.
  const installers = readdirSync(dir).filter(name => {
    if (!/^Stroka-1\.0\.[0-9]{4}-Setup-x64\.exe$/.test(name)) return false;
    const info = lstatSync(join(dir, name), { throwIfNoEntry: false });
    return info?.isFile() && info.nlink === 1;
  }).sort();
  for (const name of installers.slice(0, -3)) {
    const file = join(dir, name);
    unlinkSync(file);
    console.log('Удалён старый установщик:', file);
  }
}

retainInstallers();
