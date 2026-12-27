import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {macPackages} from './package.mjs';

// Проверяем порядок команд и реакцию на ошибки без зависимости от macOS.
// Вместо двоичного файла в тестовом каталоге сохраняем название архитектуры.
function fixture(t, failure) {
  const stage = mkdtempSync(join(tmpdir(), 'stroka-mac-'));
  t.after(() => rmSync(stage, {recursive:true, force:true}));
  const source = join(stage, 'Stroka.app');
  const exe = join('Contents', 'MacOS', 'stroka');
  mkdirSync(join(source, 'Contents', 'MacOS'), {recursive:true});
  writeFileSync(join(source, exe), 'universal');
  const signed = [], verified = [];
  const run = (tool, ...args) => {
    const last = args.at(-1);
    if (tool === 'plutil') {
      return {CFBundleExecutable:'stroka', NSMicrophoneUsageDescription:'Микрофон'}[args[1]] ||
        (failure === 'version' ? '1.0.0143' : '1.0.0146');
    }
    if (tool === 'lipo') {
      if (args[0] === '-archs') return readFileSync(last, 'utf8');
      if (args[1] === '-thin') return writeFileSync(last, args[2]);
      return assert.deepEqual(args.slice(1), ['-verify_arch','arm64','x86_64']);
    }
    if (tool === 'ditto') {
      if (args[0] === '-x') {
        cpSync(args.at(-2), join(last, 'Stroka.app'), {recursive:true});
        if (failure === 'archive') writeFileSync(join(last, 'Stroka.app', exe), 'universal');
      } else cpSync(args.at(-2), last, {recursive:true});
      return;
    }
    if (tool === 'codesign') {
      const arch = readFileSync(join(last, exe), 'utf8');
      if (args.includes('--sign')) signed.push(arch);
      else {
        assert.ok(args.includes('--strict') && args.includes('--verify') && signed.includes(arch));
        if (failure === 'signature' && arch === 'x86_64') throw Error('codesign');
        verified.push(arch);
      }
      return;
    }
    assert.equal(tool, 'cmp');
    assert.deepEqual(readFileSync(args[0]), readFileSync(args[1]));
  };
  return {signed, verified, build: () => macPackages(source,stage,'1.0.0146','stroka',run)};
}

test('две архитектуры, повторная проверка распакованных копий', t => {
  const {build, signed, verified} = fixture(t);
  assert.deepEqual(build(), ['Stroka-1.0.0146-macOS-arm64.zip','Stroka-1.0.0146-macOS-x64.zip']);
  assert.deepEqual(signed, ['arm64','x86_64']);
  assert.deepEqual(verified, ['arm64','arm64','x86_64','x86_64']);
});
test('ошибка версии, подписи или распаковки блокирует весь комплект', t => {
  assert.throws(fixture(t,'version').build, /Info.plist/);
  assert.throws(fixture(t,'signature').build, /codesign/);
  assert.throws(fixture(t,'archive').build, /архитектура/);
});
