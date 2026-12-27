import test from 'node:test'
import assert from 'node:assert/strict'
import {Session} from '@stroka/editor'
import {createParser} from '../syntax/parser.js'
import {connectSyntax} from '../syntax/window.js'

for (const [language, sample] of Object.entries({
  yaml: 'ключ: "значение"\n', java: 'class A { int n = 1; }\n', xml: '<row id="1"/>\n', json: '{"id":1}'
})) {
  test('Повторный и инкрементальный разбор совпадают для ' + language, () => {
    const source = language === 'json' ? sample : sample.repeat(100)
    const parse = createParser()
    const before = parse({language, source, from: 0, to: source.length})
    assert.ok(before.length > 0)
    const edit = {from: 2, to: 3, text: 'xy'}
    const text = source.slice(0, 2) + edit.text + source.slice(3)
    const after = parse({edit, from: 0, to: text.length})
    assert.deepEqual(after, createParser()({language, source: text, from: 0, to: text.length}))
  })
}

test('В очередь попадает только последнее окно, старый ответ не меняет вид', () => {
  const sent = [], painted = []
  const worker = {postMessage: job => sent.push(job), terminate() {}}
  const view = connectSyntax('yaml', (offset, spans) => painted.push(spans), worker)
  const session = new Session('x: 1\n'.repeat(50000))
  view.update(session, 1, 50)
  view.update(session, 1, 50, session.insert('1'))
  view.update(session, 1, 50, session.insert('2'))
  assert.equal(sent.length, 1)
  assert.ok(sent[0].source.length < 65536)
  const reply = i => worker.onmessage({data: {id: sent[i].id, spans: [i]}})
  reply(0)
  assert.deepEqual(painted, [])
  assert.ok(sent[1].source.startsWith('12x:'))
  reply(1)
  view.update(session, 1, 50, session.insert('3'))
  assert.deepEqual(sent[2].edit, {from: 2, to: 2, text: '3'})
  reply(2)
  view.update(session, 40000, 40050)
  assert.ok(sent[3].source.startsWith('x:'))
  view.close()
  reply(3)
  assert.deepEqual(painted, [[1], [2]])
})

test('Короткая прокрутка использует готовое дерево, длинная строка ограничена по объёму', () => {
  const jobs = []
  const worker = {postMessage: job => jobs.push(job), terminate() {}}
  const view = connectSyntax('yaml', () => {}, worker)
  const session = new Session('key: a\n'.repeat(5000) + 'x'.repeat(70000))
  view.update(session, 1000, 1100)
  worker.onmessage({data: {id: 1, spans: []}})
  view.update(session, 1010, 1110)
  assert.ok(!('source' in jobs[1]) && !('edit' in jobs[1]))
  worker.onmessage({data: {id: 2, spans: []}})
  view.update(session, 4999, 5001)
  assert.equal(jobs[2].source.length, 65536)
  assert.ok(jobs[2].to <= jobs[2].source.length)
  view.close()
})

test('Состояние блоков пересчитывается после вставки и удаления строк', () => {
  for (const [language, open, close] of [
    ['sql', '/*', '*/'], ['lua', '--[[', ']]'], ['kotlin', '"""', '"""'],
    ['powershell', '<#', '#>'], ['haskell', '{-', '-}'], ['fsharp', '(*', '*)']
  ]) {
    const parse = createParser()
    const source = 'if 1\nif 2\n' + close + '\nif 3'
    parse({language, source, from: 0, to: source.length})
    const prefix = '🐑' + open + '\n'
    const text = prefix + source
    const edit = {from: 0, to: 0, text: prefix}
    const spans = parse({edit, from: 0, to: text.length})
    assert.deepEqual(spans, createParser()({language, source: text, from: 0, to: text.length}))
    const from = text.indexOf('if 2') + 1, to = from + 2
    assert.deepEqual(parse({from, to}), [[from, to, language === 'kotlin' ? 'tok-string' : 'tok-comment']])
    const undo = {from: 0, to: prefix.length, text: ''}
    assert.deepEqual(parse({edit: undo, from: 0, to: source.length}),
      createParser()({language, source, from: 0, to: source.length}))
  }
})

test('Уточнение режима JSON и PHP по мере ввода не оставляет старые диапазоны', () => {
  for (const [language, source, edit] of [
    ['json', '{"key":"abc', {from: 11, to: 11, text: '"}'}],
    ['php', 'echo 42;', {from: 0, to: 0, text: '<?php '}],
    ['typescript', 'const a: number = 123', {from: 6, to: 7, text: 'answer'}],
    ['html', '<script>let a=1</script>', {from: 8, to: 11, text: 'const'}]
  ]) {
    const parse = createParser()
    const initial = parse({language, source, from: 0, to: source.length})
    assert.ok(initial.some(([, , cls]) => cls === (language === 'json' ? 'tok-string' : 'tok-keyword')))
    const text = source.slice(0, edit.from) + edit.text + source.slice(edit.to)
    assert.deepEqual(parse({edit, from: 0, to: text.length}),
      createParser()({language, source: text, from: 0, to: text.length}))
  }
})

test('Посторонний текст в JSON не превращается в операторы', () => {
  const source = '# Заголовок\n<script>текст</script>\n**Обычный текст**'
  for (const language of ['json', 'jsonc']) {
    assert.deepEqual(createParser()({language, source, from: 0, to: source.length}), [])
  }
})

test('Строки, переменные и комментарии не перекрываются', () => {
  const parse = createParser()
  for (const language of ['bash', 'powershell']) {
    const source = '"🐑 $USER # текст" # конец'
    const spans = parse({language, source, from: 0, to: source.length})
    assert.deepEqual(spans.map(([a, b, cls]) => [source.slice(a, b), cls]), [
      ['"🐑 ', 'tok-string'], ['$USER', 'tok-variableName2'],
      [' # текст"', 'tok-string'], ['# конец', 'tok-comment']
    ])
  }
  assert.deepEqual(parse({language: 'constructor', source: 'abc', from: 0, to: 3}), [])
})
