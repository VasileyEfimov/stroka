import {parseMixed, TreeFragment} from '@lezer/common'
import {classHighlighter, highlightTree, tagHighlighter, tags} from '@lezer/highlight'
import {parser as cpp} from '@lezer/cpp'
import {parser as css} from '@lezer/css'
import {parser as go} from '@lezer/go'
import {parser as htmlParser, configureNesting} from '@lezer/html'
import {parser as java} from '@lezer/java'
import {parser as javascript} from '@lezer/javascript'
import {parser as json} from '@lezer/json'
import {parser as phpParser} from '@lezer/php'
import {parser as python} from '@lezer/python'
import {parser as rust} from '@lezer/rust'
import {parser as scss} from '@lezer/sass'
import {parser as xml} from '@lezer/xml'
import {parser as yamlParser} from '@lezer/yaml'
import {createLexer} from './lexer.js'

const jsx = javascript.configure({dialect: 'jsx'})
const typescript = javascript.configure({dialect: 'ts'})
const tsx = javascript.configure({dialect: 'ts jsx'})
const yaml = yamlParser.configure({dialect: 'coreSchema'})
const yamlColors = [classHighlighter, tagHighlighter([{tag: tags.content, class: 'tok-string'}])]
const html = htmlParser.configure({wrap: configureNesting([
  {tag: 'script', attrs: a => a.lang === 'ts', parser: typescript},
  {tag: 'script', attrs: a => a.type === 'application/json', parser: json},
  {tag: 'script', parser: javascript},
  {tag: 'style', attrs: a => a.lang === 'scss', parser: scss},
  {tag: 'style', parser: css}
])})
const php = phpParser.configure({wrap: parseMixed(node =>
  node.name === 'Text' ? {parser: html} : null)})
const phpCode = phpParser.configure({top: 'Program'})
const languages = new Map(Object.entries({
  c: cpp, cpp, css, go, html, java, javascript, jsx, typescript, tsx, json,
  php, 'php-template': php, python, rust, scss, xml, yaml
}))

// У незаконченной строки в JSON нет узла String. На время ввода используем
// те же устойчивые к ошибкам правила, что и для JSONC и JSON Lines.
function incomplete(tree) {
  const cursor = tree.cursor()
  do {
    if (cursor.type.isError) return true
  } while (cursor.next())
  return false
}

// Каждый Worker хранит одно окно. При прокрутке меняется только диапазон
// выдачи. Позиции дерева и лексера совпадают с координатами документа UTF-16.
export function createParser() {
  let text = '', tree, parser, lexer, phpFile
  return ({language, source, edit, from, to}) => {
    let fragments = []
    if (source !== undefined) {
      parser = languages.get(language)
      phpFile = language === 'php'
      lexer = parser ? null : createLexer(language)
      text = source
      tree = null
    } else if (edit) {
      text = text.slice(0, edit.from) + edit.text + text.slice(edit.to)
      if (tree) fragments = TreeFragment.applyChanges(TreeFragment.addTree(tree), [{
        fromA: edit.from, toA: edit.to, fromB: edit.from, toB: edit.from + edit.text.length
      }])
    }
    if (!parser && !lexer) return []
    // В середине длинного PHP-файла открывающий тег обычно уже за
    // пределами окна. Шаблоны .phtml всегда начинаем разбирать с разметки.
    if (phpFile && (source !== undefined || edit)) {
      const mode = text.includes('<?') || /^\s*</.test(text) ? php : phpCode
      if (mode !== parser) {
        parser = mode
        fragments = []
      }
    }
    if (parser && (!tree || edit)) {
      tree = parser.parse(text, fragments)
      if (parser === json) lexer = incomplete(tree) ? lexer || createLexer('jsonc') : null
    }
    if (lexer) return lexer(text, from, to)
    const spans = []
    highlightTree(tree, parser === yaml ? yamlColors : classHighlighter, (start, end, classes) => {
      spans.push([start, end, classes])
    }, from, to)
    return spans
  }
}
