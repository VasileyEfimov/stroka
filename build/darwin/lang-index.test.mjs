import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {withLangIndex} from '../lang-index.mjs';

// Имитируем артефакты компиляторов в отдельном корне. Проверяем, какой
// именно файл доступен Go и Wails и что остаётся после неудачи каждого шага.
function fixture(t, options = {}, fail = '') {
  const root = mkdtempSync(join(tmpdir(), 'stroka-worker-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const stage = join(root, 'stage');
  const dir = join(root, 'internal/infrastructure/indexbin');
  const worker = join(dir, 'worker.bin');
  mkdirSync(stage);
  mkdirSync(dir, {recursive: true});
  const config = {root, stage, os:'macos', host:'darwin', arch:'arm64', universal:true, env:{}, ...options};
  const steps = [];
  const data = file => readFileSync(file, 'utf8');
  const unpacked = () => gunzipSync(readFileSync(worker)).toString('utf8');
  const run = (tool, args, opts) => {
    if (tool === 'cargo') {
      assert.ok(args.includes('--release') && args.includes('--locked'));
      const target = args.includes('--target') ? args[args.indexOf('--target') + 1] : '';
      const out = join(args[args.indexOf('--target-dir') + 1], target, 'release');
      mkdirSync(out, {recursive:true});
      const name = config.os === 'windows' ? 'stroka-index.exe' : 'stroka-index';
      writeFileSync(join(out, name), target || 'native');
      steps.push(target || 'native');
      if (target === 'x86_64-pc-windows-gnu') {
        assert.equal(opts.env.CC_x86_64_pc_windows_gnu, 'x86_64-w64-mingw32-gcc');
        assert.equal(opts.env.AR_x86_64_pc_windows_gnu, 'x86_64-w64-mingw32-ar');
        assert.equal(opts.env.CARGO_TARGET_X86_64_PC_WINDOWS_GNU_LINKER, 'custom-linker');
      }
    } else if (tool === 'lipo' && args.includes('-create')) {
      writeFileSync(args.at(-1), args.slice(1, -2).map(data).join('+'));
      steps.push('lipo');
    } else if (tool === 'lipo') {
      assert.deepEqual(args.slice(1), config.universal ? ['-verify_arch','arm64','x86_64'] : ['-verify_arch','x86_64']);
      steps.push('arch');
    } else if (tool === 'codesign') {
      const file = args.at(-1);
      if (args.includes('--sign')) {
        writeFileSync(file, data(file) + ':signed');
        steps.push('sign');
      } else {
        assert.match(data(file), /:signed$/);
        assert.ok(args.includes('--verify') && args.includes('--strict') && args.includes('--all-architectures'));
        steps.push('verify');
      }
    } else if (tool === 'go') {
      if (process.platform !== 'win32') assert.equal(statSync(worker).mode & 0o777, 0o600);
      if (config.os === 'macos') assert.equal(unpacked(), data(join(stage, 'stroka-index')));
      assert.equal(args.includes('^TestPrivateExecutable$'), config.os === 'windows' && config.host === 'linux');
      steps.push('go');
    } else {
      assert.equal(tool, join(stage, 'stroka-index'));
      assert.deepEqual(args, ['query']);
      assert.equal(JSON.parse(opts.input).request.kind, 'outline');
      steps.push('query');
      return JSON.stringify({items: fail === 'query' ? [] : [{name:'Sample',line:2}]});
    }
    if (steps.at(-1) === fail) throw Error(fail);
  };
  const build = () => withLangIndex(config, () => {
    steps.push('wails:' + unpacked());
    if (fail === 'wails') throw Error(fail);
  }, run);
  return {worker, steps, build};
}

test('обе архитектуры объединены и подписаны до встраивания', t => {
  const {worker, steps, build} = fixture(t);
  build();
  assert.deepEqual(steps, ['aarch64-apple-darwin', 'x86_64-apple-darwin', 'lipo', 'arch', 'sign',
    'verify', 'query', 'go', 'wails:aarch64-apple-darwin+x86_64-apple-darwin:signed']);
  assert.equal(existsSync(worker), false);
});

test('один срез Intel подписывается без объединения', t => {
  const {steps, build} = fixture(t, {universal:false, arch:'x64'});
  build();
  assert.deepEqual(steps, ['x86_64-apple-darwin','arch','sign','verify','query','go','wails:x86_64-apple-darwin:signed']);
});

test('нативная сборка Linux получает сжатую программу', t => {
  const {worker, steps, build} = fixture(t, {os:'linux', host:'linux', arch:'x64'});
  build();
  assert.deepEqual(steps, ['native','go','wails:native']);
  assert.equal(existsSync(worker), false);
});

test('ошибка сборки не оставляет ресурс и не удаляет файл другой сборки', t => {
  for (const fail of ['lipo','verify','query','go','wails']) {
    const {worker, build} = fixture(t, {}, fail);
    assert.throws(build, fail === 'query' ? /индексатор/ : new RegExp(fail));
    assert.equal(existsSync(worker), false);
  }
  const {worker, build} = fixture(t);
  writeFileSync(worker, 'занято');
  assert.throws(build, {code:'EEXIST'});
  assert.equal(readFileSync(worker, 'utf8'), 'занято');
});

test('нативная Windows и сборка для Windows с Linux используют разные цели', t => {
  const native = fixture(t, {os:'windows', host:'win32', arch:'x64'});
  native.build();
  assert.deepEqual(native.steps, ['native','go','wails:native']);
  const env = {CARGO_TARGET_X86_64_PC_WINDOWS_GNU_LINKER: 'custom-linker'};
  const cross = fixture(t, {os:'windows', host:'linux', arch:'x64', env});
  cross.build();
  assert.deepEqual(cross.steps, ['x86_64-pc-windows-gnu','go','wails:x86_64-pc-windows-gnu']);
  assert.deepEqual(env, {CARGO_TARGET_X86_64_PC_WINDOWS_GNU_LINKER: 'custom-linker'});
});
