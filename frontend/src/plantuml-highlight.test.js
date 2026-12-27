import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {diagramKind} from './diagram-settings.js';
import {highlightPlantUML} from './plantuml-highlight.js';
const dom=new JSDOM('');
function render(text) {
 const node=dom.window.document.createElement('div');node.innerHTML=highlightPlantUML(text);
 assert.equal(node.textContent,text);
 assert.ok([...node.querySelectorAll('*')].every(child=>child.tagName==='SPAN'&&child.attributes.length===1));return node;
}
test('PlantUML: ключевые слова, типы, строки, комментарии, цвета и стрелки',()=>{
 const node=render('@startuml\n\' Комментарий\nnode "TLS <script>" as N #palegreen {\n component "Клиент\\nГОСТ" as C\n}\nN --> C: 200 OK\n== Этап ==\n@enduml');
 for(const kind of ['keyword','type','string','comment','color','arrow','section','number','punctuation'])assert.ok(node.querySelector(`.puml-${kind}`),kind);
 assert.equal(node.querySelectorAll('script,img,a').length,0);
});
test('PlantUML: незавершенный ввод, CRLF, Unicode и безопасность',()=>{
 for(const text of ['', 'a\r\nb', '  таб\t☃️\n', 'component "незавершено', "/' блок\nnode \"строка\"\n'/",'<img src="https://tracker.test" onerror="alert(1)">\n<script>alert(1)</script>', 'A -> B: "a\\"b"', 'x'.repeat(50000), '['.repeat(50000)])render(text);
});
test('PlantUML: весь корпус сохраняет исходник, включая незавершенные примеры',()=>{
 const root=new URL('../../internal/infrastructure/plantuml/testdata/',import.meta.url);
 for(const dir of [root,new URL('examples/',root)])for(const name of readdirSync(dir).filter(name=>name.endsWith('.puml')))render(readFileSync(new URL(name,dir),'utf8'));
});

test('ER: entity, поля PK/FK и полные знаки кратности',()=>{
 const node=render('@startuml\nentity A {\n *id : BIGINT <<PK>>\n parent_id : BIGINT <<FK>>\n}\nA ||--o{ B\nB }|..o| A\n@enduml');
 assert.ok([...node.querySelectorAll('.puml-type')].some(x=>x.textContent==='entity'));
 assert.deepEqual([...node.querySelectorAll('.puml-arrow')].map(x=>x.textContent),['||--o{','}|..o|']);
});

test('Sequence: box/end box подсвечиваются, название и цвет сохраняются',()=>{
 const node=render('@startuml\nbox "backend" #EAF2F8\nparticipant A\nend box\n@enduml');
 assert.equal([...node.querySelectorAll('.puml-keyword')].filter(x=>x.textContent==='box').length,2);
 assert.equal(node.querySelector('.puml-color').textContent,'#EAF2F8');
});

test('PlantUML: выбор движка по полным примерам последовательностей, компонентов, состояний и вариантов использования',()=>{
 const root=new URL('../../internal/infrastructure/plantuml/testdata/examples/',import.meta.url);
 for(const [name,kind] of Object.entries({'book-catalogue':'component','two-studios':'component','scenario-session':'state','wide-batch':'sequence','tutorial':'sequence','editor-actions':'sequence','export-branches':'sequence','concert-schedule':'sequence','concert-usecase':'usecase','campus':'component','live-activity':'sequence','live-activity-push':'sequence'})){
  assert.equal(diagramKind(readFileSync(new URL(name+'.puml',root),'utf8')),kind,name);
 }
 assert.equal(diagramKind('[API /v1] as A\ncollections Redis\nA --> Redis'),'component');
 assert.equal(diagramKind('hide  empty\tdescription\nA --> B'),'state');
 assert.equal(diagramKind('participant A\nnote over A\n[API] as B\nhide empty description\nend note'),'sequence');
});
test('PlantUML: короткие компоненты, стрелки, пауза, группа и директива',()=>{
 const node=render('[API /v1] as A\ncollections Redis\ngroup#gold Этап\nA -x A\nA --x B\nA <-> B\nA <--> B\n...пауза...\nend\nhide empty description');
 const items=kind=>[...node.querySelectorAll('.puml-'+kind)].map(item=>item.textContent);
 assert.deepEqual(items('type'),['[API /v1]','collections']);
 assert.deepEqual(items('arrow'),['-x','--x','<->','<-->']);
 assert.deepEqual(items('section'),['...пауза...']);
 assert.deepEqual(items('color'),['#gold']);
 assert.deepEqual(items('keyword').slice(-3),['hide','empty','description']);
});

test('PlantUML: параметры стиля и подписанный конец блока сохраняют пробелы из документа',()=>{
 const node=render('skinparam style strictuml\nskinparam defaultFontSize 10\nskinparam padding 2\nskinparam margin 5\nskinparam nodeSep 20\nskinparam rankSep 30\nA\u00a0-> B\u00a0: Текст\nend alt \u00a0пояснение');
 assert.deepEqual([...node.querySelectorAll('.puml-keyword')].map(item=>item.textContent).filter(s=>s!=='skinparam'),['style','strictuml','defaultFontSize','padding','margin','nodeSep','rankSep','end','alt']);
 assert.equal(node.querySelector('.puml-arrow').textContent,'->');
});

test('PlantUML — cloud выбирает компонентный движок и подсвечивается как тип',()=>{
 const source='@startuml\ncloud "Профиль" as P\nP --> A\n@enduml';
 assert.equal(diagramKind(source),'component');
 assert.equal(render(source).querySelector('.puml-type').textContent,'cloud');
 assert.equal(diagramKind('@startuml\ncloud --> A: Ответ\n@enduml'),'sequence');
});
