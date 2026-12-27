import test from 'node:test'
import assert from 'node:assert/strict'
import {TextBuffer, Session} from '@stroka/editor'

test('Пустой текст, завершающий перевод строки и границы UTF-16', () => {
  const blank = new TextBuffer()
  const doc = blank.replace(0, 0, '\n🐑\n')
  assert.equal(blank.lines, 1)
  assert.equal(doc.lines, 3)
  assert.deepEqual(doc.line(2), {number: 2, from: 1, to: 3, text: '🐑'})
  assert.equal(doc.lineAt(3), 2)
  assert.equal(doc.lineAt(4), 3)
  assert.equal(doc.line(3).text, '')
  assert.equal(doc.replace(0, 4, '').read(), '')
  for (const fn of [() => doc.start(0), () => doc.line(4), () => doc.lineAt(-1),
    () => doc.read(2, 1), () => doc.replace(0, 5, ''), () => doc.read(0.5)]) assert.throws(fn, RangeError)
})

test('Последовательный ввод и склейка тысяч фрагментов', () => {
  let doc = new TextBuffer()
  for (let i = 0; i < 12000; i++) doc = doc.replace(i, i, i % 2 ? '\n' : 'а')
  assert.equal(doc.lines, 6001)
  assert.equal(doc.line(6000).text, 'а')
  assert.equal(doc.replace(1, 11999, 'б').read(), 'аб\n')
})

test('Случайные правки совпадают с эталонной строкой, старый снимок не меняется', () => {
  let seed = 62
  const rand = limit => ((seed = Math.imul(1664525, seed) + 1013904223 >>> 0) % limit)
  let text = 'а\nб\n'.repeat(500), doc = new TextBuffer(text)
  for (let i = 0; i < 3000; i++) {
    const from = rand(text.length + 1), to = Math.min(text.length, from + rand(12))
    const part = ['\n', '', 'новый\nтекст', 'a', '\nб\n', '🧶'][rand(6)]
    const prev = doc
    doc = doc.replace(from, to, part)
    assert.equal(prev.read(), text)
    text = text.slice(0, from) + part + text.slice(to)
    assert.equal(doc.read(), text)
    const lines = text.split('\n'), index = rand(lines.length)
    assert.equal(doc.lines, lines.length)
    const line = doc.line(index + 1)
    assert.equal(line.text, lines[index])
    assert.equal(doc.lineAt(line.from), index + 1)
    assert.equal(doc.lineAt(line.to), index + 1)
  }
})

test('Отмена и возврат восстанавливают диапазоны, выделение и независимые документы', () => {
  const a = new Session('A\r\nB'), b = new Session('A\nB')
  a.select(3, 2)
  assert.deepEqual(a.insert('два\rтри'), {from: 2, to: 3, end: 9, lineDelta: 1, revision: 1})
  assert.equal(a.marker(a.doc.line(2)), 'modified')
  assert.equal(a.marker(a.doc.line(3)), 'added')
  assert.deepEqual(a.undo(), {from: 2, to: 9, end: 3, lineDelta: -1, revision: 2})
  assert.deepEqual(a.selection, {anchor: 3, head: 2})
  assert.equal(a.doc.read(), b.doc.read())
  a.redo()
  assert.equal(a.doc.read(), 'A\nдва\nтри')
  assert.equal(b.revision, 0)
  a.undo()
  a.replace(1, 3, '')
  assert.equal(a.marker(a.doc.line(1)), 'deleted')
  assert.equal(a.redo(), null)
})

test('Сотни замен в начале документа сохраняют смещения его конца и предел истории', () => {
  const s = new Session('вторая\nтретья\n')
  for (let i = 0; i < 250; i++) s.replace(0, 0, 'новая\n')
  assert.equal(s.doc.start(251), 1500)
  assert.equal(s.marker(s.doc.line(252)), '')
  for (let i = 0; i < 200; i++) s.undo()
  assert.equal(s.undo(), null)
  assert.equal(s.doc.lines, 53)
  for (let i = 0; i < 200; i++) s.redo()
  assert.equal(s.doc.line(252).text, 'третья')
})

test('Группа набора сохраняет верные дельты при отмене и повторе', () => {
  const s = new Session('x')
  s.select(1)
  s.insert('а', 'insertText')
  const delta = s.insert('б', 'insertText')
  assert.deepEqual([delta.from, delta.end], [2, 3])
  s.breakGroup()
  s.insert('в', 'insertText')
  s.undo()
  assert.equal(s.doc.read(), 'xаб')
  const back = s.undo()
  assert.deepEqual([back.from, back.to, back.end], [1, 3, 1])
  assert.equal(s.doc.read(), 'x')
  const forward = s.redo()
  assert.deepEqual([forward.from, forward.to, forward.end], [1, 1, 3])
  assert.equal(s.doc.read(), 'xаб')
  s.redo()
  assert.equal(s.doc.read(), 'xабв')
})
