import {decorate, provisional} from './tokens.js'
import {connectSyntax} from '../syntax/window.js'
import {bindInput} from './input.js'
import {selectionBridge} from './selection.js'
import {minimap} from './minimap.js'

const overscan = 30, maxHeight = 30_000_000

// Встроенный редактор может находиться в масштабированном окне.
// По умолчанию координаты мыши и размеры DOM совпадают с разметкой.
const geometryDefault = {rect: node => node.getBoundingClientRect(), px: value => value}

export function mountEditor(host, session, {
  geometry = geometryDefault,
  language = 'text', worker, readOnly = () => false, marker = line => session.marker(line),
  onChange = () => {}, onUpdate = () => {}, gutter, lineHeight = 22, groupTyping = false
} = {}) {
  let rowHeight = lineHeight, match = null
  const viewport = document.createElement('div'), surface = document.createElement('div')
  viewport.className = 'se-viewport'
  surface.className = 'se-document'
  viewport.style.setProperty('--se-row', rowHeight + 'px')
  // Обычный текст исключает команды форматирования из меню WebKit.
  surface.setAttribute('contenteditable', 'plaintext-only')
  if (!surface.isContentEditable) surface.contentEditable = 'true'
  surface.spellcheck = false
  surface.setAttribute('role', 'textbox')
  surface.setAttribute('aria-multiline', 'true')
  surface.setAttribute('aria-label', 'Текст документа')
  // Номера и дополнительные поля не входят в редактируемый DOM.
  // Их строки живут и перемещаются вместе с тем же окном документа.
  const margin = gutter && document.createElement('div')
  if (margin) {
    margin.className = 'se-gutter'
    margin.setAttribute('aria-hidden', 'true')
    viewport.append(margin)
  }
  viewport.append(surface)
  host.classList.add('se-host')
  host.append(viewport)
  const map = minimap(host, viewport, session, geometry)
  const rows = new Map()
  const selection = selectionBridge(surface, session, rows)
  const pageSize = () => Math.max(1, Math.floor(viewport.clientHeight / rowHeight))
  const input = bindInput(surface, session, selection, commit, move, pageSize, resume, readOnly, groupTyping)
  const syntax = worker ? connectSyntax(language, paint, worker) : null
  let first = 0, last = 0, shift = 0

  // WebKit и Chromium ограничивают высоту элемента. При большом масштабе
  // сжимаем только ход полосы прокрутки, сохраняя физическую высоту строк.
  function scale() {
    const height = session.doc.lines * rowHeight
    if (height <= maxHeight) return 1
    return (height - viewport.clientHeight) / (maxHeight - viewport.clientHeight)
  }
  function scrollY() { return Math.round(viewport.scrollTop * scale()) }
  function scrollTo(y) { viewport.scrollTop = Math.round(y / scale()) }

  function paint(offset, spans) {
    if (input.busy) return
    let i = 0, changed = false
    for (let n = first; n <= last; n++) {
      const row = rows.get(n), {from, to} = row.line
      const ranges = []
      while (i < spans.length && offset + spans[i][1] <= from) i++
      for (let j = i; j < spans.length && offset + spans[j][0] < to; j++) {
        const [start, end, classes] = spans[j]
        ranges.push([Math.max(0, offset + start - from), Math.min(to, offset + end) - from, classes])
      }
      if (decorate(row, ranges)) changed = true
    }
    if (changed) selection.restore()
  }

  function position(row, n) {
    row.style.top = (n - 1) * rowHeight - shift + 'px'
    if (row.margin) row.margin.style.top = row.style.top
  }

  function markRow(row) {
    const value = marker(row.line)
    if (row.dataset.mark !== value) row.dataset.mark = value
    if (row.margin) gutter(row.margin, row.line.number, value)
  }

  function render(change = null, force = false) {
    const {doc} = session
    const y = scrollY()
    const top = Math.floor(y / rowHeight)
    const offset = y - viewport.scrollTop
    if (offset !== shift) {
      shift = offset
      for (const [n, row] of rows) position(row, n)
    }
    const begin = Math.max(1, top + 1 - overscan)
    const end = Math.min(doc.lines, top + pageSize() + 2 + overscan)
    if (!force && !change && begin === first && end === last) return
    first = begin
    last = end
    for (const [number, row] of rows) {
      // WebKit сохраняет фон выделения на контейнерах целиком удалённых
      // строк даже после схлопывания Selection. Не отдаём такие узлы
      // сдвинувшемуся тексту. Проверяем только строки в окне отрисовки.
      const replaced = change && change.from < change.to &&
        change.from <= row.line.from && row.line.to <= change.to
      if (number < first || number > last || replaced) {
        row.margin?.remove()
        row.remove()
        rows.delete(number)
      }
    }
    // При вводе в одной строке последующие строки меняют только смещения.
    // Сравнивать их с исходником и собирать DOM заново не нужно.
    const beginEdit = change ? doc.lineAt(change.from) : 0
    const endEdit = change && !change.lineDelta ? doc.lineAt(change.end) : doc.lines
    let previous = null
    for (let n = first; n <= last; n++) {
      let row = rows.get(n)
      if (!row) {
        row = document.createElement('div')
        row.className = 'se-row'
        row.dataset.number = String(n)
        if (margin) {
          row.margin = document.createElement('div')
          margin.insertBefore(row.margin, previous ? previous.margin.nextSibling : margin.firstChild)
        }
        position(row, n)
        surface.insertBefore(row, previous ? previous.nextSibling : surface.firstChild)
        rows.set(n, row)
      }
      previous = row
      if (row.line && !force) {
        if (!change || n < beginEdit) continue
        if (n > endEdit) {
          row.line.from += change.end - change.to
          row.line.to += change.end - change.to
          continue
        }
      }
      const line = doc.line(n)
      const changed = !row.line || row.line.text !== line.text
      row.line = line
      markRow(row)
      row.match = match && match.from < line.to && match.to > line.from
        ? {from: match.from - line.from, to: match.to - line.from} : null
      if (changed || (force && row.textContent !== line.text)) {
        const spans = provisional(row, line, change)
        row.tokens = null
        decorate(row, spans)
      }
    }
    syntax?.update(session, first, last, change)
    if (!input.busy) selection.restore()
  }

  function resume() {
    render(null, true)
    onUpdate(session)
  }

  function size() {
    surface.style.height = Math.min(maxHeight, session.doc.lines * rowHeight) + 'px'
  }

  function reveal() {
    const y = (session.doc.lineAt(session.selection.head) - 1) * rowHeight
    const top = scrollY()
    if (y < top) scrollTo(y)
    else if (y + rowHeight > top + viewport.clientHeight) scrollTo(y + rowHeight - viewport.clientHeight)
  }

  function revealColumn() {
    if (viewport.scrollWidth <= viewport.clientWidth) return
    const s = window.getSelection()
    if (!s.rangeCount || !s.isCollapsed || !surface.contains(s.focusNode)) return
    const rect = geometry.rect(s.getRangeAt(0))
    if (!rect.height) return
    const bounds = geometry.rect(viewport)
    const right = bounds.left + viewport.clientWidth
    const left = bounds.left + (margin?.offsetWidth || 0)
    if (rect.left < left) viewport.scrollLeft -= left - rect.left + 16
    else if (rect.right >= right) viewport.scrollLeft += rect.right - right + 16
  }

  function setMatch(value, restore = true) {
    match = value
    for (const row of rows.values()) {
      const {line} = row
      if (!row.match && (!match || match.to <= line.from || match.from >= line.to)) continue
      row.match = match ? {from: match.from - line.from, to: match.to - line.from} : null
      const spans = row.tokens
      row.tokens = null
      decorate(row, spans)
    }
    if (restore) selection.restore()
  }

  function commit(change) {
    if (!change) return
    if (match) setMatch(null, false)
    onChange(change)
    size()
    reveal()
    render(change)
    revealColumn()
    map.schedule()
    map.move()
    onUpdate(session)
  }

  function move(anchor, head = anchor) {
    session.select(anchor, head)
    reveal()
    render()
    selection.restore()
    revealColumn()
    onUpdate(session)
  }

  function focus() {
    surface.focus({preventScroll: true})
    selection.restore()
  }

  function jump(number) {
    const {to} = session.doc.line(number)
    surface.focus({preventScroll: true})
    scrollTo((number - 0.5) * rowHeight - viewport.clientHeight / 2)
    move(to)
  }

  viewport.onscroll = () => {
    if (!input.busy) render()
    map.move()
  }
  const observer = new ResizeObserver(() => {
    render()
    map.move()
    map.schedule(0)
  })
  size()
  render()
  observer.observe(viewport)
  onUpdate(session)
  return {
    jump, focus, commit,
    minimap: map.visible,
    marks() {
      for (const row of rows.values()) markRow(row)
    },
    zoom(height) {
      if (rowHeight === height) return
      const top = scrollY() / rowHeight
      rowHeight = height
      viewport.style.setProperty('--se-row', height + 'px')
      for (const [number, row] of rows) position(row, number)
      size()
      scrollTo(top * rowHeight)
      render()
      map.move()
    },
    highlight(from, to) {
      if (from == null) { if (match) setMatch(null, false); return }
      session.select(from, to)
      scrollTo((session.doc.lineAt(from) - 0.5) * rowHeight - viewport.clientHeight / 2)
      render()
      setMatch({from, to})
      const found = surface.querySelector('mark')
      if (found) {
        const left = geometry.rect(found).left - geometry.rect(viewport).left
        if (left < (margin?.offsetWidth || 0) || left >= viewport.clientWidth) viewport.scrollLeft += left - viewport.clientWidth / 2
      }
    },
    scroll() { return {top: scrollY(), left: viewport.scrollLeft} },
    restore({top = 0, left = 0}, focusEditor = true) {
      if (focusEditor) surface.focus({preventScroll: true})
      scrollTo(top)
      render()
      viewport.scrollLeft = left
      selection.restore()
    },
    close() {
      observer.disconnect()
      syntax?.close()
      input.close()
      map.close()
      viewport.remove()
      host.classList.remove('se-host')
    }
  }
}
