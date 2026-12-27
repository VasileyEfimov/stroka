import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pumlGroups,pumlTools,pumlEdit} from './plantuml.js';

test('каталог PlantUML: уникальные пункты, полные шаблоны всех восьми типов',()=>{
 assert.equal(pumlGroups.length,8);assert.ok(pumlTools.length>=100);
 assert.equal(new Set(pumlTools.map(([id])=>id)).size,pumlTools.length);
 for(const [name,tools] of pumlGroups){assert.ok(name);assert.match(tools[0][2],/^@startuml\n[\s\S]+\n@enduml\n$/);for(const [id,label,text] of tools){assert.ok(id&&label&&text);assert.ok(text.endsWith('\n'));}}
});
test('компонент PlantUML заменяет выделение и не склеивает строки',()=>{
 const source='@startuml\nстарый текст\n@enduml';const edit=pumlEdit(source,10,22,'activity-action');
 assert.equal(edit.text,':Новое действие;\n');assert.equal(edit.start,10);assert.equal(edit.end,22);
 const inline=pumlEdit('abc',3,3,'message');assert.ok(inline.text.startsWith('\nAlice'));assert.equal(inline.selectionStart,3+inline.text.length);assert.equal(inline.selectionEnd,inline.selectionStart);
 assert.equal(pumlEdit('',0,0,'unknown'),null);
});
