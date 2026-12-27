// Координаты в кодовых единицах UTF-16, как в DOM и Lezer. Строки с 1.
// Индекс переводов строк строится один раз для каждого добавленного текста.
function source(text) {
  let count = 0
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) count++
  const lf = new Uint32Array(count)
  let n = 0
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) lf[n++] = i
  return {text, lf}
}

function lowerBound(lf, offset, lo, hi) {
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2)
    if (lf[mid] < offset) lo = mid + 1
    else hi = mid
  }
  return lo
}

// Лист — ссылка на участок неизменяемого источника, узел — суммы по двум
// поддеревьям. Старые корни остаются доступны истории без копирования текста.
function piece(src, from = 0, to = src.text.length, start = 0, end = src.lf.length) {
  return from === to ? null : {src, from, start, length: to - from, breaks: end - start, height: 1}
}

function branch(left, right) {
  return {left, right, length: left.length + right.length, breaks: left.breaks + right.breaks,
    height: 1 + Math.max(left.height, right.height)}
}

// Восстанавливаем баланс AVL только на пути к месту склейки.
function balance(a, b) {
  if (a.height > b.height + 1) {
    const {left, right} = a
    return left.height >= right.height ? branch(left, branch(right, b))
      : branch(branch(left, right.left), branch(right.right, b))
  }
  if (b.height > a.height + 1) {
    const {left, right} = b
    return right.height >= left.height ? branch(branch(a, left), right)
      : branch(branch(a, left.left), branch(left.right, right))
  }
  return branch(a, b)
}

function join(a, b) {
  if (!a || !b) return a || b
  if (a.height > b.height + 1) return balance(a.left, join(a.right, b))
  if (b.height > a.height + 1) return balance(join(a, b.left), b.right)
  return branch(a, b)
}

function split(node, offset) {
  if (!offset) return [null, node]
  if (offset === node.length) return [node, null]
  if (node.src) {
    const {src, from, start, length, breaks} = node
    const cut = from + offset
    const mid = lowerBound(src.lf, cut, start, start + breaks)
    return [piece(src, from, cut, start, mid), piece(src, cut, from + length, mid, start + breaks)]
  }
  if (offset < node.left.length) {
    const [head, tail] = split(node.left, offset)
    return [head, join(tail, node.right)]
  }
  const [head, tail] = split(node.right, offset - node.left.length)
  return [join(node.left, head), tail]
}

function slice(node, from, to) {
  if (from === to) return ''
  if (node.src) return node.src.text.slice(node.from + from, node.from + to)
  const boundary = node.left.length
  if (to <= boundary) return slice(node.left, from, to)
  if (from >= boundary) return slice(node.right, from - boundary, to - boundary)
  return slice(node.left, from, boundary) + slice(node.right, 0, to - boundary)
}

function check(offset, max) {
  if (!Number.isInteger(offset) || offset < 0 || offset > max) throw new RangeError('Позиция вне документа')
}

export class TextBuffer {
  #root
  constructor(text = '') {
    this.#root = text ? piece(source(text)) : null
  }
  get length() { return this.#root?.length ?? 0 }
  get lines() { return (this.#root?.breaks ?? 0) + 1 }

  read(from = 0, to = this.length) {
    check(from, to)
    check(to, this.length)
    return slice(this.#root, from, to)
  }

  replace(from, to, text) {
    check(from, to)
    check(to, this.length)
    const [head, rest] = split(this.#root, from)
    const [, tail] = split(rest, to - from)
    const next = new TextBuffer()
    next.#root = join(join(head, text ? piece(source(text)) : null), tail)
    return next
  }

  lineAt(offset) {
    check(offset, this.length)
    let node = this.#root, line = 1
    if (!node) return line
    while (!node.src) {
      if (offset < node.left.length) node = node.left
      else {
        offset -= node.left.length
        line += node.left.breaks
        node = node.right
      }
    }
    return line + lowerBound(node.src.lf, node.from + offset, node.start, node.start + node.breaks) - node.start
  }

  // Ищем перевод строки с заданным порядковым номером в текущей
  // версии, одновременно получаем его положение в исходном фрагменте.
  #boundary(number) {
    check(number - 1, this.lines - 1)
    let node = this.#root, offset = 0, index = number - 2
    while (!node.src) {
      if (index < node.left.breaks) node = node.left
      else {
        index -= node.left.breaks
        offset += node.left.length
        node = node.right
      }
    }
    const original = node.start + index
    return {src: node.src, original, position: offset + node.src.lf[original] - node.from}
  }

  start(line) {
    return line === 1 ? 0 : this.#boundary(line).position + 1
  }

  line(number) {
    const from = this.start(number)
    const to = number === this.lines ? this.length : this.start(number + 1) - 1
    return {number, from, to, text: this.read(from, to)}
  }

  // Возвращает исходный номер сохранившейся границы строк. Нужен для
  // отметок относительно неизменённого снимка без обхода остального файла.
  originalLine(number, initial) {
    if (number === 1) return 1
    const {src, original} = this.#boundary(number)
    return src === initial.#root?.src ? original + 2 : null
  }
}
