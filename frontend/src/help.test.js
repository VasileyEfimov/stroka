import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {localizedManual} from './help/index.js';

// Для рендера нужен глобальный DOM при импорте. Сам тест использует своё
// окно даже после очистки временного window в соседнем тесте.
const {window} = new JSDOM('');
globalThis.window = window;
const {renderMarkdown, markdownLink, markdownHeading} = await import('./markdown.js');

// Пути входных текстов и команды справки повторяют границу с main.js.
// Три клиентские инструкции во вкладках всегда заканчиваются общей памяткой.
const books = {
 manual: 'user-manual.md',
 gitManual: 'git-manual.md',
 agentManual: 'agent-manual.md',
 agentArchitecture: 'agent-architecture.md',
 databaseManual: 'database/manual.md',
 kafkaManual: 'kafka/manual.md',
 kubernetesManual: 'kubernetes/manual.md',
};
const shared = 'clients/connections.md';
const sources = [...Object.values(books), shared];
const languages = ['en','fr','de','it','es','pt','zh','ja','ko'];

test('русский оставляет исходные инструкции, неизвестный язык получает английские', () => {
 for (const id of sources) {
  const original = readFileSync(new URL(id, import.meta.url), 'utf8');
  assert.equal(localizedManual('ru', id, original), original);
  assert.equal(localizedManual('ru-RU', id, original), original);
  assert.equal(localizedManual('sv', id, original), localizedManual('en', id, original));
  assert.equal(localizedManual('pt_PT', id, original), localizedManual('pt', id, original));
 }
 assert.equal(localizedManual('de', 'readme.md', 'текст проекта'), 'текст проекта');
});

test('у каждого источника есть девять самостоятельных переводов с полным набором разделов', () => {
 const minimum = [20, 15, 13, 7, 9, 3, 3, 4];
 for (const [i, id] of sources.entries()) {
  const texts = languages.map(language => localizedManual(language, id, 'Исходник'));
  assert.equal(new Set(texts).size, languages.length, id);
  for (const text of texts) {
   assert.doesNotMatch(text, /[а-яё]|undefined|\[object Object\]/i);
   assert.ok(text.match(/^#{1,3} /gm).length >= minimum[i], id);
  }
 }
});

test('все ссылки оглавлений и переходы между вкладками работают после разбора Markdown', () => {
 const preview = window.document.createElement('div');
 for (const language of languages) {
  for (const [command, id] of Object.entries(books)) {
   const context = language+' '+id;
   let source = localizedManual(language, id, '');
   if (id.endsWith('/manual.md')) source += '\n'+localizedManual(language, shared, '');
   preview.innerHTML = renderMarkdown(source);
   const titles = [...preview.querySelectorAll('h1,h2,h3,h4,h5,h6')];
   assert.equal(preview.querySelectorAll('h1').length, 1, context);
   titles.forEach((title,i) => { title.id = 'manual-section-'+i; });
   const sections = [], related = [];
   for (const link of preview.querySelectorAll('a')) {
    const {url,fragment} = markdownLink(link.getAttribute('href'), '', '');
    if (url) {
     assert.ok(['https://github.com/VasileyEfimov/stroka/releases/latest','https://support.apple.com/102445'].includes(url), context+' '+url);
     continue;
    }
    if (fragment.startsWith('help-')) {
     const target = fragment.slice(5);
     assert.ok(Object.hasOwn(books, target), context);
     assert.notEqual(target, command, context);
     related.push(target);
    } else {
     const heading = markdownHeading(preview, fragment);
     assert.equal(heading?.textContent, link.textContent, context+' '+fragment);
     sections.push(heading.id);
    }
   }
   assert.deepEqual(sections, titles.slice(1).map(heading => heading.id), context);
   if (command === 'manual') {
    assert.deepEqual(related.sort(), Object.keys(books).filter(key => key !== command).sort(), context);
   } else assert.ok(related.includes('manual'), context);
  }
 }
});

test('примеры команд, пути и протоколы сохраняются при переводе', () => {
 const examples = {
  manual: ['.agents','.aws','@startuml','Ctrl+Tab'],
  agentManual: ['Vosk','● REC','OpenCode'],
  agentArchitecture: ['codex app-server','opencode acp','qwen --acp','session/prompt'],
  databaseManual: ['.stroka/.db/','SELECT 42','LIMIT 501','PING','system.local','{"find":"books","filter":{},"limit":20}'],
  kafkaManual: ['.stroka/.kafka/','9092','SASL PLAIN','Base64'],
  kubernetesManual: ['.stroka/.k8s/','6443','pods/log','Bearer'],
  gitManual: ['git rebase --continue','git add'],
 };
 for (const language of languages) {
  for (const [command, snippets] of Object.entries(examples)) {
   const text = localizedManual(language, books[command], '');
   for (const snippet of snippets) assert.ok(text.includes(snippet), language+' '+command+' '+snippet);
  }
 }
});
