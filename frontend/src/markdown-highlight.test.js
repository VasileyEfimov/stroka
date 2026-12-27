import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { highlightMarkdown } from './markdown-highlight.js';
const dom = new JSDOM('');
function render(text) {
 const node=dom.window.document.createElement('div');
 node.innerHTML=highlightMarkdown(text);
 assert.equal(node.textContent,text,'подсветка должна сохранять исходник');
 assert.ok([...node.querySelectorAll('*')].every(child=>child.tagName==='SPAN'&&child.attributes.length===1));
 return node;
}
test('конструкции Markdown и отдельные маркеры по примеру IDE', () => {
 const node=render('# Заголовок\n\n## Второй\n\n**Жирный**, *курсив*, ~~зачеркнутый~~, `inline <code>`\n\n[Ссылка](https://example.test) ![картинка](file.png)\n\n- Пункт\n1. Номер\n\n> Цитата\n\n---\n\n```go\n# это не заголовок\n**это не выделение**\n```\n\n| Поле | Значение |\n| --- | --- |\n| a | `b` |\n');
 for(const type of ['heading','marker','strong','em','del','code','link','quote','language']) assert.ok(node.querySelector(`.syntax-${type}`),type);
 assert.equal(node.querySelectorAll('.syntax-heading').length,2);
 assert.ok([...node.querySelectorAll('.syntax-code')].some(node=>node.textContent.includes('# это не заголовок')));
 assert.equal(node.querySelectorAll('a,img,script').length,0);
});
test('разные ограждения, отступы, вложенные списки, setext и ссылка по определению', () => {
 const node=render('Заголовок\n===\n\n\tindented\n\n````js\n```\ntext\n````\n\n> - Пункт **bold**\n>   ~~~\n>   # код\n>   ~~~\n\n- Вложенный блок\n    ```js\n    # код в списке\n    ```\n\n[ref]: https://example.test\n\n[ref]\n');
 assert.ok(node.querySelector('.syntax-heading'));
 assert.ok(node.querySelector('.syntax-code'));
 assert.ok([...node.querySelectorAll('.syntax-link')].some(node=>node.textContent==='[ref]'));
});
test('безопасность HTML, пробелы, Unicode и незавершенный Markdown', () => {
 for(const text of ['', '\n\n', 'a\r\nb', '  таб\t☃️  \n\n', '<img src="https://tracker.test" onerror="alert(1)">\n<script>alert(1)</script>', '# незавершенный\n\n```go\n<svg onload=alert(1)>', '* незакрыто ** `', '[ссылка](javascript:alert(1))']) render(text);
});
test('большой документ и длинные строки сохраняют точное содержимое', () => {
 render(('# Заголовок\n\n- **текст** и `код`\n\n').repeat(1500));
 render('x'.repeat(50000));
});
