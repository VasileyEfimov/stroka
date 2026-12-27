// Границы выделения храним в координатах документа. DOM представляет
// только видимую часть, поэтому края длинного выделения в нём обрезаем.
export function selectionBridge(surface, session, rows) {
  function offset(node, index) {
    if (!node || !surface.contains(node)) return null
    if (node === surface) {
      const row = surface.children[index]
      return row ? row.line.from : surface.lastElementChild?.line.to
    }
    const row = (node.nodeType === 3 ? node.parentNode : node).closest('.se-row')
    if (!row) return null
    const range = document.createRange()
    range.setStart(row, 0)
    range.setEnd(node, index)
    return Math.min(row.line.to, row.line.from + range.toString().length)
  }

  function point(position) {
    const row = rows.get(session.doc.lineAt(position))
    if (!row) {
      const first = surface.firstElementChild, last = surface.lastElementChild
      return position < first.line.from ? [first, 0] : [last, last.childNodes.length]
    }
    let rest = position - row.line.from
    const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT)
    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
      if (rest <= text.length) return [text, rest]
      rest -= text.length
    }
    return [row, 0]
  }

  function capture() {
    const s = window.getSelection()
    const a = offset(s.anchorNode, s.anchorOffset), b = offset(s.focusNode, s.focusOffset)
    if (a != null && b != null) session.select(a, b)
  }

  function restore() {
    if (document.activeElement !== surface || !rows.size) return
    const {anchor, head} = session.selection
    const s = window.getSelection()
    if (Math.max(anchor, head) < surface.firstElementChild.line.from ||
        Math.min(anchor, head) > surface.lastElementChild.line.to) {
      s.removeAllRanges()
      return
    }
    s.setBaseAndExtent(...point(anchor), ...point(head))
  }
  return {capture, restore}
}
