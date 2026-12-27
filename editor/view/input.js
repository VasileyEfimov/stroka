// Во время композиции браузер сам ведёт промежуточный текст внутри строки.
// В историю попадает одна замена. Остальной ввод проходит через модель.
export function bindInput(surface, session, selection, commit, move, pageSize, resume, readOnly, groupTyping) {
  const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, {granularity: 'grapheme'}) : null
  let composing = false, dragging = false, goal = null

  function step(pos, direction) {
    const {doc} = session
    const line = doc.line(doc.lineAt(pos))
    if (direction < 0 && pos === line.from) return Math.max(0, pos - 1)
    if (direction > 0 && pos === line.to) return Math.min(doc.length, pos + 1)
    const index = pos - line.from
    if (segmenter) {
      const part = segmenter.segment(line.text).containing(direction < 0 ? index - 1 : index)
      return line.from + part.index + (direction > 0 ? part.segment.length : 0)
    }
    const unit = direction < 0 ? Array.from(line.text.slice(0, index)).pop() : Array.from(line.text.slice(index))[0]
    return pos + direction * unit.length
  }

  function insert(text, group) {
    goal = null
    commit(session.insert(text, group))
  }
  function erase(direction) {
    const {anchor, head} = session.selection
    if (anchor !== head) return insert('')
    const edge = step(head, direction)
    if (edge === head) return
    goal = null
    commit(session.replace(Math.min(head, edge), Math.max(head, edge), ''))
  }

  surface.onpointerdown = () => { dragging = true; goal = null; session.breakGroup() }
  function finish() {
    if (!dragging) return
    selection.capture()
    dragging = false
    resume()
  }
  document.addEventListener('pointerup', finish)
  document.addEventListener('pointercancel', finish)
  surface.onblur = () => session.breakGroup()
  surface.onkeyup = event => {
    if (event.key.startsWith('Arrow') && (event.ctrlKey || event.metaKey || event.altKey)) selection.capture()
  }
  surface.onkeydown = event => {
    if (composing || event.isComposing || readOnly()) return
    // Super и AltGr не должны запускать команды редактора.
    if (event.altKey || (event.metaKey && (event.ctrlKey || !/^Mac/.test(navigator.platform)))) return
    const cmd = event.ctrlKey || event.metaKey
    const {doc, selection: {anchor, head}} = session
    const {key, code, shiftKey} = event
    if (cmd && (code === 'KeyZ' || (!shiftKey && code === 'KeyY'))) {
      event.preventDefault()
      commit(code === 'KeyY' || shiftKey ? session.redo() : session.undo())
      return
    }
    if (cmd && !shiftKey && code === 'KeyA') {
      event.preventDefault()
      session.select(0, doc.length)
      selection.restore()
      return
    }
    if (key === 'Tab' && !cmd && !shiftKey) {
      event.preventDefault()
      insert('  ')
      return
    }
    if (cmd && key !== 'Home' && key !== 'End') return
    let pos
    if (key === 'Home') pos = cmd ? 0 : doc.start(doc.lineAt(head))
    else if (key === 'End') pos = cmd ? doc.length : doc.line(doc.lineAt(head)).to
    else if (key === 'ArrowLeft' || key === 'ArrowRight') {
      const left = key === 'ArrowLeft'
      pos = shiftKey || head === anchor ? step(head, left ? -1 : 1)
        : left ? Math.min(head, anchor) : Math.max(head, anchor)
    } else if (['ArrowDown', 'ArrowUp', 'PageUp', 'PageDown'].includes(key)) {
      const line = doc.lineAt(head)
      goal ??= head - doc.start(line)
      const count = key.startsWith('Page') ? pageSize() : 1
      const next = doc.line(Math.min(doc.lines, Math.max(1, line + (key.endsWith('Up') ? -count : count))))
      pos = Math.min(next.to, next.from + goal)
      if (pos < next.to && /[\uDC00-\uDFFF]/.test(next.text[pos - next.from])) pos--
    } else return
    if (!key.endsWith('Up') && !key.endsWith('Down')) goal = null
    event.preventDefault()
    session.breakGroup()
    move(shiftKey ? anchor : pos, pos)
  }

  surface.addEventListener('beforeinput', event => {
    if (composing || event.isComposing) return
    event.preventDefault()
    if (readOnly()) return
    switch (event.inputType) {
      case 'insertText': case 'insertReplacementText': {
        const value = event.data ?? event.dataTransfer?.getData('text/plain')
        if (value != null) insert(value, groupTyping && event.inputType === 'insertText' && value !== '\n' ? 'insertText' : '')
        break
      }
      case 'insertLineBreak': case 'insertParagraph': insert('\n'); break
      case 'deleteContentBackward': erase(-1); break
      case 'deleteContentForward': erase(1); break
      case 'historyUndo': commit(session.undo()); break
      case 'historyRedo': commit(session.redo()); break
    }
  })
  function copy(event) {
    const {anchor, head} = session.selection
    if (anchor === head) return
    event.preventDefault()
    event.clipboardData.setData('text/plain', session.doc.read(Math.min(anchor, head), Math.max(anchor, head)))
    if (event.type === 'cut' && !readOnly()) insert('')
  }
  surface.oncopy = surface.oncut = copy
  surface.onpaste = event => {
    event.preventDefault()
    if (!readOnly()) insert(event.clipboardData.getData('text/plain'))
  }
  surface.ondrop = surface.ondragstart = event => event.preventDefault()
  surface.addEventListener('compositionstart', () => { composing = true })
  surface.addEventListener('compositionend', event => {
    composing = false
    if (!readOnly() && event.data) insert(event.data)
    else resume()
  })
  return {
    get busy() { return composing || dragging },
    close() {
      document.removeEventListener('pointerup', finish)
      document.removeEventListener('pointercancel', finish)
    }
  }
}
