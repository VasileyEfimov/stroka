import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseTSV,clipboardTable,pasteEdit,tableRowEdit} from './tables.js';
import {JSDOM} from 'jsdom';
globalThis.window=new JSDOM('').window;
const {renderMarkdown}=await import('./markdown.js');
import {EditHistory} from './history.js';
import {pathTree} from './navigation.js';

test('TSV и Excel: заголовок, CRLF, пустые ячейки, кавычки и переносы',()=>{
 assert.deepEqual(parseTSV('A\tB\r\n"строка\nдва"\t"a\t""b"""\r\n'),[['A','B'],['строка\nдва','a\t"b"']]);
 const table=clipboardTable('A\tB\tC\n1\t2\t\n3\t4');
 assert.equal(table,'| A | B | C |\n| --- | --- | --- |\n| 1 | 2 |  |\n| 3 | 4 |  |');
 assert.match(renderMarkdown(table),/<table>/);
 assert.match(clipboardTable('A\tB\n"one\ntwo"\t3'),/one<br>two/);
 assert.equal(clipboardTable('обычный\nтекст'),null);
 assert.equal(clipboardTable('A\t"нет конца'),null);
 assert.equal(pasteEdit('аб',1,1,'A\tB').text,'\n\n| A | B |\n| --- | --- |\n\n');
});
test('TSV экранирует разметку, HTML и вертикальные черты',()=>{
 const table=clipboardTable('A\tB\n<script>\t[link](https://a) | **bold** \\');
 const html=renderMarkdown(table);
 assert.ok(!html.includes('<script>')&&!html.includes('<a ')&&!html.includes('<strong>'));
 assert.match(table,/\\\|/);
});
test('строки добавляются относительно курсора, сохраняют заголовок и выравнивание',()=>{
 const source='до\n| A | B |\n| :--- | ---: |\n| один | два |\n| три | четыре |\nпосле';
 const apply=(cursor,below)=>{const edit=tableRowEdit(source,cursor,below);return source.slice(0,edit.start)+edit.text+source.slice(edit.end);};
 assert.match(apply(source.indexOf('один'),false),/---: \|\n\|   \|   \|\n\| один/);
 assert.match(apply(source.indexOf('один'),true),/один \| два \|\n\|   \|   \|\n\| три/);
 assert.equal(apply(source.indexOf('A'),false),apply(source.indexOf('---'),true));
 assert.equal(tableRowEdit(source,0,true),null);
 const end='| A |\n| --- |\n| x |';const edit=tableRowEdit(end,end.length,true);
 assert.equal(end+edit.text,end+'\n|   |');
 assert.equal(tableRowEdit('```md\n'+end+'\n```',15,true),null);
 const escaped='| A \\| B | C |\n| --- | --- |\n| x | y |';
 assert.equal(tableRowEdit(escaped,escaped.length,true).text,'\n|   |   |');
});
test('история: группировка, выделение, новая ветка и независимые вкладки',()=>{
 const h=new EditHistory('');h.selection(0,0);h.record('a',1,1,'insertText');h.record('ab',2,2,'insertText');
 assert.equal(h.move(-1).text,'');assert.equal(h.move(1).text,'ab');
 h.selection(0,2);h.breakGroup();h.record('**ab**',2,4);
 assert.deepEqual(h.move(-1),{text:'ab',start:0,end:2});
 h.record('другая',6,6);assert.equal(h.move(1),null);
 const other=new EditHistory('независимая');assert.equal(other.move(-1),null);
 for(let i=0;i<210;i++)h.record(String(i),0,0);
 assert.equal(h.entries.length,200);assert.ok(h.index>=0);
});
test('дерево группирует Unix, диски Windows и UNC; сохраняет исходный путь',()=>{
 const tabs=[{path:'/a/b/one.md'},{path:'/a/c/two.md'},{path:'C:\\a\\note.md'},{path:'\\\\server\\share\\docs\\note.md'}];
 const roots=pathTree(tabs,['/a/new']);
 assert.deepEqual(roots.map(node=>node.name),['/','C:','//server/share']);
 assert.equal(roots[0].children.get('a').children.size,3);
 assert.equal(roots[1].children.get('a').children.get('note.md').tab,tabs[2]);
});
