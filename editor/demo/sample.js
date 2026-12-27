export const sizes = [355, 10000, 100000, 1000000]

// Не держим миллион отдельных строк после генерации.
export function sample(count, language = 'yaml') {
  const blocks = []
  let block = ''
  for (let n = 1; n <= count; n++) {
    const id = String(n).padStart(3, '0')
    const row = 'row_' + id
    if (language === 'java') block += 'int ' + row + ' = ' + n + ';'
    else if (language === 'xml') block += '<row id="' + id + '">value_' + id + '</row>'
    else if (language === 'json') block += (n === 1 ? '{' : ' ') + '"' + row + '": ' + n + (n === count ? '}' : ',')
    else block += row + ': value_' + id
    if (n < count) block += '\n'
    if (n % 1024 === 0) {
      blocks.push(block)
      block = ''
    }
  }
  blocks.push(block)
  return blocks.join('')
}
