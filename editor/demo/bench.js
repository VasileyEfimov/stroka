import assert from 'node:assert/strict'
import {Session} from '@stroka/editor'
import {sizes, sample} from './sample.js'

// Замер только ядра. Генерация входа, сборка полного текста и работа
// браузера не входят во время изменения. Одинаковая последовательность
// по всей длине документа, первые 100 итераций отбрасываем на прогрев.
for (const count of sizes) {
  const text = sample(count)
  const start = performance.now()
  const session = new Session(text)
  const opened = performance.now() - start
  const times = []
  for (let i = 0; i < 1100; i++) {
    const number = 1 + (i * 17027) % count
    const t = performance.now()
    const {to} = session.doc.line(number)
    session.replace(to, to, 'x')
    const line = session.doc.line(number)
    const mark = session.marker(line)
    if (i >= 100) times.push(performance.now() - t)
    assert.equal(line.text.at(-1), 'x')
    assert.equal(mark, 'modified')
  }
  assert.equal(session.doc.length, text.length + 1100)
  assert.equal(session.doc.lines, count)
  times.sort((a, b) => a - b)
  console.log(JSON.stringify({lines: count, length: text.length, openMs: +opened.toFixed(2),
    p50us: +(1000 * times[499]).toFixed(2), p95us: +(1000 * times[949]).toFixed(2)}))
}
