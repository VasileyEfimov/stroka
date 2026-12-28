import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
const {window} = new JSDOM('');
globalThis.window = window;
Object.defineProperty(window.navigator,'language',{value:'ru-RU'});
const { renderMarkdown, markdownLink } = await import('./markdown.js');
test('стандартный Markdown: заголовок, списки, цитаты и код',()=>{
 const html=renderMarkdown('# Заголовок\n\n**жирный**\n\n- пункт\n\n> цитата\n\n```js\n1 < 2\n```');
 for(const tag of ['<h1>','<strong>','<ul>','<blockquote>','<pre>']) assert.ok(html.includes(tag));
 assert.ok(html.includes('1 &lt; 2'));
});
test('документ не содержит скриптов, обработчиков и внешних изображений',()=>{
 const html=renderMarkdown('<script>alert(1)</script><img src="https://tracker.test" onerror="alert(1)"><a href="javascript:alert(1)">x</a>');
 assert.ok(!/script|onerror|<img|javascript:/i.test(html));
});

test('ссылки Markdown разрешаются от документа с однократным декодированием и учётом диска',()=>{
 const resolve=(link,from='/repo/100% #1/документ.md')=>{
  const contents=renderMarkdown('[Перейти](<'+link+'>)');
  const a=window.document.createElement('div');a.innerHTML=contents;
  return markdownLink(a.querySelector('a').getAttribute('href'),from,'/other');
 };
 assert.deepEqual(resolve('https://example.test/README.md?a=1&b=2#doc'),{url:'https://example.test/README.md?a=1&b=2#doc'});
 assert.deepEqual(resolve('//example.test/path'),{url:'https://example.test/path'});
 assert.deepEqual(resolve('./Файл %23%2520.markdown#часть-1'),{path:'/repo/100% #1/Файл #%20.markdown',fragment:'часть-1'});
 assert.equal(resolve('../доки/./A.MD?raw=1').path,'/repo/доки/A.MD');
 assert.equal(resolve('file:///tmp/other.md').path,'/tmp/other.md');
 assert.equal(resolve('../A.md','C:\\repo\\src\\file.md').path,'C:\\repo\\A.md');
 assert.equal(resolve('file:///D:/папка/a.md','C:\\file.md').path,'D:\\папка\\a.md');
 assert.equal(resolve('other.md','').path,'/other/other.md');
 assert.deepEqual(resolve('#часть'),{fragment:'часть'});
});

test('ссылки Markdown не запускают сторонние протоколы и не открывают произвольные типы файлов',()=>{
 for(const href of ['javascript:alert(1)','mailto:help@example.test','data:text/plain,x.md','ftp://site/file.md','note.sh','%00.md','%zz.md','%5C%5Cserver/private.md']){
  assert.throws(()=>markdownLink(href,'/docs/README.md',''));
 }
 assert.throws(()=>markdownLink('next.md','',''),/сохраните/);
});

test('панельная разметка GFM: таблицы, задачи и зачёркнутый текст',()=>{
 const html=renderMarkdown('~~текст~~\n\n- [ ] задача\n\n| А | Б |\n| --- | --- |\n| 1 | 2 |');
 assert.match(html,/<del>текст<\/del>/);assert.match(html,/<table>/);assert.match(html,/type="checkbox"/);
});
