import {TextBuffer} from './buffer.js'

// Вкладка хранит только модель. Прокрутка и масштаб принадлежат её виду.
// Для undo/redo сохраняем прежний корень и обратный диапазон, а не весь текст.
export class Session {
  #base
  #doc
  #undo = []
  #redo = []
  #selection = {anchor: 0, head: 0}
  #revision = 0

  constructor(text = '') {
    this.#base = this.#doc = new TextBuffer(text.replace(/\r\n?/g, '\n'))
  }

  get doc() { return this.#doc }
  get selection() { return this.#selection }
  get revision() { return this.#revision }

  select(anchor, head = anchor) {
    this.#doc.lineAt(anchor)
    this.#doc.lineAt(head)
    this.#selection = {anchor, head}
  }

  insert(text, group = '') {
    const {anchor, head} = this.selection
    return this.replace(Math.min(anchor, head), Math.max(anchor, head), text, group)
  }

  replace(from, to, text, group = '') {
    text = text.replace(/\r\n?/g, '\n')
    const doc = this.doc.replace(from, to, text)
    const end = from + text.length
    const action = {before: this.doc, after: doc, selection: this.selection, from, to, end}
    // Непрерывный набор объединяется в одну отмену. Внешнему виду
    // при этом сообщаем только последнюю фактическую правку.
    const previous = this.#undo.at(-1), now = Date.now()
    const merge = group && previous?.group === group && now - previous.time < 750 &&
      !this.#redo.length && previous.end === from && from === to && !text.includes('\n')
    if (merge) {
      previous.after = doc
      previous.end = end
      previous.time = now
    } else this.#undo.push({...action, group, time: now})
    if (this.#undo.length > 200) this.#undo.shift()
    this.#redo.length = 0
    return this.#apply(doc, {anchor: end, head: end}, from, to, end)
  }

  #apply(doc, selection, from, to, end) {
    const lineDelta = doc.lines - this.#doc.lines
    this.#doc = doc
    this.#selection = selection
    return {from, to, end, lineDelta, revision: ++this.#revision}
  }

  breakGroup() {
    const last = this.#undo.at(-1)
    if (last) last.group = ''
  }

  undo() {
    this.breakGroup()
    const action = this.#undo.pop()
    if (!action) return null
    this.#redo.push(action)
    return this.#apply(action.before, action.selection, action.from, action.end, action.to)
  }

  redo() {
    const action = this.#redo.pop()
    if (!action) return null
    this.#undo.push(action)
    const {from, to, end} = action
    return this.#apply(action.after, {anchor: end, head: end}, from, to, end)
  }

  // На стенде исходный документ играет роль базы Git. Номера исходных
  // строк определяем по сохранившимся переводам строк в таблице фрагментов.
  marker(line) {
    if (this.doc === this.#base) return ''
    const old = this.doc.originalLine(line.number, this.#base)
    if (old === null) return 'added'
    const next = line.number < this.doc.lines
      ? this.doc.originalLine(line.number + 1, this.#base) : this.#base.lines + 1
    if (next !== null && next > old + 1) return 'deleted'
    return this.#base.line(old).text === line.text ? '' : 'modified'
  }
}
