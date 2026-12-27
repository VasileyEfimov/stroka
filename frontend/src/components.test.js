import test from 'node:test';
import assert from 'node:assert/strict';
import {componentEdit} from './components.js';
const apply=(source,a,b,kind)=>{const e=componentEdit(source,a,b,kind);return source.slice(0,e.start)+e.text+source.slice(e.end);};
test('Заголовок меняет текущую строку и заменяет существующий уровень',()=>{
 assert.equal(apply('первая\n## вторая\nтретья',12,12,'h1'),'первая\n# вторая\nтретья');
 assert.equal(apply('# заголовок',3,3,'h1'),'заголовок');
});
test('Строчные команды не захватывают строку после выделения и снимаются повторно',()=>{
 const source='один\nдва\nтри';
 assert.equal(apply(source,0,9,'bullet'),'- один\n- два\nтри');
 assert.equal(apply('- один\n- два',0,12,'ordered'),'1. один\n2. два');
 assert.equal(apply('- [ ] один',0,0,'check'),'один');
});
test('Встроенная разметка сохраняет Unicode и корректно выбирает адрес ссылки',()=>{
 assert.equal(apply('☃️ текст',3,8,'bold'),'☃️ **текст**');
 const e=componentEdit('ссылка',0,6,'link');
 assert.equal(e.text.slice(e.selectionStart,e.selectionEnd),'https://example.com');
 assert.equal(apply('**текст**',0,9,'bold'),'текст');
 assert.equal(apply('`код`',0,5,'code'),'`` `код` ``');
});
test('Блок кода использует безопасный fence, вставки сохраняют строку',()=>{
 assert.equal(apply('```\nкод',0,7,'fence'),'````\n```\nкод\n````');
 assert.equal(apply('текст',2,2,'rule'),'текст\n\n---\n');
 assert.ok(apply('',0,0,'table').includes('| --- | --- |'));
});
