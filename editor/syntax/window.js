// С явным пределом память разбора не зависит от числа строк документа.
// Снаружи окна не предполагаем, что состояние грамматики известно.
const limit = 65536
function bounds(doc, first, last, previous, change) {
  const from = doc.start(first)
  const to = last === doc.lines ? doc.length : doc.start(last + 1)
  // При небольшой прокрутке оставляем окно разбора прежним. Lezer
  // выдаст другие диапазоны из готового дерева без повторного парсинга.
  if (previous && from >= previous.start) {
    const end = previous.end + (change ? change.end - change.to : 0)
    if (to <= end && end <= doc.length && end - previous.start <= limit) {
      return {start: previous.start, end, from, to}
    }
  }
  let start = doc.start(Math.max(1, first - 128))
  let end = last + 128 >= doc.lines ? doc.length : doc.start(last + 129)
  if (end - start > limit) {
    start = Math.max(start, from - Math.max(0, Math.floor((limit - (to - from)) / 2)))
    end = Math.min(end, start + limit)
  }
  return {start, end, from, to: Math.min(to, end)}
}

// Только один запрос в работе. При быстром вводе промежуточные кадры
// пропускаем. Если пропустили правку, сразу передаём актуальное окно.
export function connectSyntax(language, paint, worker) {
  let current, pending, busy = false, closed = false, id = 0

  function send({doc, first, last, change, revision}) {
    const reusable = current && (current.revision === revision ||
      change && current.revision === revision - 1 && change.from >= current.start && change.to <= current.end)
    const range = bounds(doc, first, last, reusable ? current : null, change)
    const {start, end, from, to} = range
    const request = {id, language, from: from - start, to: to - start}
    if (change && current && current.revision === revision - 1 &&
        start === current.start && change.from >= start && change.to <= current.end &&
        change.end <= end && end === current.end + change.end - change.to) {
      request.edit = {from: change.from - start, to: change.to - start, text: doc.read(change.from, change.end)}
    } else if (!current || revision !== current.revision || start !== current.start || end !== current.end) {
      request.source = doc.read(start, end)
    }
    current = {...range, revision}
    busy = true
    worker.postMessage(request)
  }

  worker.onmessage = ({data}) => {
    if (closed) return
    busy = false
    if (data.id === id) paint(current.start, data.spans)
    if (pending) {
      const job = pending
      pending = null
      send(job)
    }
  }

  function close() {
    closed = true
    pending = null
    worker.terminate()
  }
  worker.onerror = close
  return {
    update(session, first, last, change) {
      if (closed) return
      id++
      const job = {doc: session.doc, revision: session.revision, first, last, change}
      if (busy) pending = job
      else send(job)
    },
    close
  }
}
