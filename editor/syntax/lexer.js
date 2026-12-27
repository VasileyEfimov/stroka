import {profiles} from './profiles.js'

// В лексических грамматиках правило задаёт образец, класс и необязательный
// конец многострочного блока. Все группы внутри образцов незахватывающие.
// Правила проверяются слева направо, до общих слов, чисел и операторов.
function compile(profile) {
  const rules = [
    ...profile.rules,
    [/\s+/, null],
    [/(?:0x[\da-fA-F_]+|0[bB][01_]+|\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?)/, 'number'],
    [profile.word || /[\p{L}_][\p{L}\p{M}\d_]*/u, 'word'],
    [/[(){}\[\].,;:]/, 'punctuation'],
    [/[=+*/<>&|!%?~^@#\\$-]/, 'operator'],
    [/./, null]
  ]
  const pattern = new RegExp(rules.map(([re]) => '(' + re.source + ')').join('|'),
    profile.insensitive ? 'gimu' : 'gmu')
  const normalize = profile.insensitive ? word => word.toLowerCase() : word => word
  const words = new Map()
  for (const [kind, list] of Object.entries(profile.words || {})) {
    for (const word of list.split(/\s+/)) words.set(normalize(word), kind)
  }

  return (line, state) => {
    const spans = []
    let pos = 0
    while (pos < line.length) {
      let start = pos
      let kind
      if (!state) {
        pattern.lastIndex = pos
        const match = pattern.exec(line)
        if (!match || !match[0]) break
        const rule = rules[match.findIndex((value, i) => i && value !== undefined) - 1]
        pos = pattern.lastIndex
        kind = rule[1]
        if (kind === 'word') {
          kind = words.get(normalize(match[0]))
          if (!kind && line[pos] === '(') kind = 'variableName2'
        }
        if (kind === 'interpolated') {
          // Кавычки и окружающий текст сохраняют цвет строки.
          for (const part of match[0].matchAll(/\\.|\$(?:\{[^}]*\}?|[\w:]+|[?#@*!-])/g)) {
            if (part[0][0] !== '$') continue
            const at = match.index + part.index
            if (at > start) spans.push([start, at, 'tok-string'])
            start = at + part[0].length
            spans.push([at, start, 'tok-variableName2'])
          }
          kind = 'string'
        }
        if (rule[2]) state = rule
      }
      if (state) {
        const [, blockKind, end] = state
        kind = blockKind
        const close = line.indexOf(end, pos)
        if (close < 0) pos = line.length
        else {
          pos = close + end.length
          state = null
        }
      }
      if (kind && start < pos) spans.push([start, pos, 'tok-' + kind])
    }
    return {line, spans, state}
  }
}

// После вставки или удаления строк выравниваем неизменившийся хвост по концу
// окна. Даже при совпадении текста строку нужно пересчитать, если над ней
// открыли или закрыли многострочный комментарий, строку или другой блок.
export function createLexer(language) {
  const profile = profiles.get(language)
  if (!profile) return null
  const scan = compile(profile)
  let previous, rows = []
  return (text, from, to) => {
    if (text !== previous) {
      const lines = text.split('\n')
      const delta = rows.length - lines.length
      let offset = 0, state = null
      rows = lines.map((line, i) => {
        let old = rows[i]
        if (old?.line !== line) old = rows[i + delta]
        const row = old?.line === line && old.initial === state ? old : {initial: state, ...scan(line, state)}
        state = row.state
        const start = offset
        offset += line.length + 1
        return row.offset === start ? row : {...row, offset: start}
      })
      previous = text
    }
    const result = []
    for (const {offset, line, spans} of rows) {
      if (offset >= to) break
      if (offset + line.length <= from) continue
      for (const [a, b, cls] of spans) {
        if (offset + a >= to) break
        if (offset + b > from) result.push([Math.max(from, offset + a), Math.min(to, offset + b), cls])
      }
    }
    return result
  }
}
