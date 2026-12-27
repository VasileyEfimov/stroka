// Снимок формы документа ограничен высотой миникарты. Прокрутка сдвигает
// только рамку, перерисовка текста выполняется после паузы во вводе.
export function minimap(host, viewport, session, geometry) {
  const panel = document.createElement('div')
  panel.className = 'se-map'
  panel.tabIndex = 0
  panel.setAttribute('role', 'scrollbar')
  panel.setAttribute('aria-label', 'Миникарта документа')
  panel.setAttribute('aria-valuemin', '0')
  panel.setAttribute('aria-valuemax', '100')
  const canvas = document.createElement('canvas'), frame = document.createElement('span')
  panel.append(canvas, frame)
  host.append(panel)
  let timer

  function draw() {
    if (panel.hidden) return
    const {doc} = session
    const width = canvas.width = panel.clientWidth
    const height = canvas.height = panel.clientHeight
    const rows = Math.min(height, doc.lines)
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#7396ab'
    for (let y = 0; y < rows; y++) {
      const row = 1 + Math.floor(y * doc.lines / rows)
      const from = doc.start(row)
      const to = row < doc.lines ? doc.start(row + 1) - 1 : doc.length
      const text = doc.read(from, Math.min(from + width, to))
      const indent = text.search(/\S/)
      if (indent >= 0) ctx.fillRect(indent, Math.floor(y * height / rows), text.length - indent, 1)
    }
  }

  function move() {
    if (panel.hidden) return
    const total = viewport.scrollHeight
    const ratio = Math.min(1, viewport.clientHeight / total)
    const height = Math.min(panel.clientHeight, Math.max(5, ratio * panel.clientHeight))
    frame.style.height = height + 'px'
    const pos = viewport.scrollTop / Math.max(1, total - viewport.clientHeight)
    panel.setAttribute('aria-valuenow', String(Math.round(pos * 100)))
    frame.style.transform = 'translateY(' + pos * (panel.clientHeight - height) + 'px)'
  }

  function jump(event) {
    const rect = geometry.rect(panel)
    const pos = (geometry.px(event.clientY) - rect.top) / rect.height
    viewport.scrollTop = pos * viewport.scrollHeight - viewport.clientHeight / 2
  }
  panel.onkeydown = event => {
    const top = viewport.scrollTop
    const next = {ArrowUp: top - 40, ArrowDown: top + 40, Home: 0, End: viewport.scrollHeight,
      PageUp: top - viewport.clientHeight, PageDown: top + viewport.clientHeight}[event.key]
    if (next === undefined) return
    event.preventDefault()
    viewport.scrollTop = next
  }
  panel.onpointerdown = event => {
    if (event.button !== 0) return
    panel.setPointerCapture(event.pointerId)
    jump(event)
  }
  panel.onpointermove = event => {
    if (panel.hasPointerCapture(event.pointerId)) jump(event)
  }

  return {
    move,
    visible(show) {
      panel.hidden = !show
      if (show) { move(); draw() }
    },
    schedule(delay = 300) {
      clearTimeout(timer)
      timer = setTimeout(draw, delay)
    },
    close() { clearTimeout(timer); panel.remove() }
  }
}
