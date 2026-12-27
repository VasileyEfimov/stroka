import {Session} from '@stroka/editor'
import {mountEditor} from '@stroka/editor/view'
import '@stroka/editor/style.css'
import {sample, sizes} from './sample.js'

const q = selector => document.querySelector(selector)
const format = new Intl.NumberFormat('ru-RU')
const number = q('#number')
const tabs = sizes.map(count => ({count, language: 'yaml'}))
for (const language of ['xml', 'java', 'json', 'text']) tabs.push({count: 355, language})
let current, view

function update({doc, selection}) {
  number.max = doc.lines
  q('#size').textContent = format.format(doc.lines) + ' строк'
  const line = doc.lineAt(selection.head)
  q('#position').textContent = 'Стр. ' + format.format(line) + '   ·   Стб. ' + (selection.head - doc.start(line) + 1)
}

function open(tab) {
  if (current === tab) return
  if (current) {
    current.scroll = view.scroll()
    current.button.setAttribute('aria-pressed', 'false')
    view.close()
  }
  current = tab
  tab.button.setAttribute('aria-pressed', 'true')
  tab.session ??= new Session(sample(tab.count, tab.language))
  q('#format').textContent = tab.language.toUpperCase()
  const worker = tab.language === 'text' ? null : new Worker(new URL('../syntax/worker.js', import.meta.url), {type: 'module'})
  view = mountEditor(q('main'), tab.session, {language: tab.language, worker, onUpdate: update})
  if (tab.scroll) view.restore(tab.scroll)
  else view.jump(230)
}

for (const tab of tabs) {
  const button = tab.button = document.createElement('button')
  button.textContent = tab.language === 'yaml' ? format.format(tab.count) + ' строк' : tab.language.toUpperCase()
  button.setAttribute('aria-pressed', 'false')
  button.onclick = () => open(tab)
  q('nav').append(button)
}
q('form').onsubmit = event => {
  event.preventDefault()
  view.jump(number.valueAsNumber)
}
q('#end').onclick = () => view.jump(current.session.doc.lines)
open(tabs[0])
