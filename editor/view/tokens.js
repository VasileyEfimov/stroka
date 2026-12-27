// Обновляем только строки с изменившейся разметкой. Классы приходят от
// Lezer, текст документа никогда не интерпретируется как HTML.
export function decorate(row, ranges) {
  if (row.tokens?.length === ranges.length && ranges.every(([a, b, style], i) => {
    const old = row.tokens[i]
    return a === old[0] && b === old[1] && style === old[2]
  })) return false
  row.tokens = ranges
  const {text} = row.line
  const content = document.createDocumentFragment()
  // Совпадение может пересекать границы токенов. Пока фокус в поиске,
  // оформляем текст явно, без зависимости от нативного выделения окна.
  function append(parent, from, to) {
    const start = Math.max(row.match?.from ?? to, from)
    const end = Math.min(row.match?.to ?? from, to)
    if (start >= end) return parent.append(text.slice(from, to))
    const mark = document.createElement('mark')
    mark.textContent = text.slice(start, end)
    parent.append(text.slice(from, start), mark, text.slice(end, to))
  }
  let at = 0
  for (const [from, to, classes] of ranges) {
    if (at < from) append(content, at, from)
    const span = document.createElement('span')
    span.className = classes
    append(span, from, to)
    content.append(span)
    at = to
  }
  if (at < text.length) append(content, at, text.length)
  if (!text.length) content.append(document.createElement('br'))
  row.replaceChildren(content)
  return true
}

// Пока Worker уточняет грамматику, оставляем цвет у прежних токенов
// этой строки. Диапазоны, попавшие в замену, заново определит парсер.
export function provisional(row, line, change) {
  if (!row.tokens || !change || change.lineDelta || change.from < line.from || change.end > line.to) return []
  const start = change.from - line.from, end = change.to - line.from
  const delta = change.end - change.to
  const spans = []
  for (const [a, b, classes] of row.tokens) {
    if (b <= start) spans.push([a, b, classes])
    else if (a >= end) spans.push([a + delta, b + delta, classes])
    else if (a <= start && b >= end && b + delta > a) spans.push([a, b + delta, classes])
  }
  return spans
}
