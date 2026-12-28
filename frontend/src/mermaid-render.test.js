import {test} from 'node:test';
import assert from 'node:assert/strict';
import {renderMermaid} from './mermaid-render.js';

test('Mermaid строит группы, переносы, развилки, двунаправленные связи и подписи со скобками',async()=>{
 const source=`flowchart TB
 subgraph users["Запросы"]
  A["Клиент<br/>Приложение"]
  B["Почта"]
 end
 subgraph storage["Хранилища"]
  C[("База данных")]
  D[("Журнал")]
 end
 A --> C & D
 A <-->|состояние| B
 B -->|POST /send (API)| C
 users -.->|обмен| storage`;
 const {svg,width,height}=await renderMermaid(source,true);
 assert.ok(width>0&&height>0);
 assert.equal(svg.match(/class="cluster"/g).length,2);
 assert.equal(svg.match(/class="node /g).length,4);
 assert.equal(svg.match(/class="edge flowchart-link/g).length,5);
 for(const label of ['Клиент','Приложение','POST /send (API)','состояние','обмен'])assert.ok(svg.includes(label),label);
 assert.match(svg,/edge-pattern-dotted/);
 assert.ok(svg.includes('--mermaid-flowchartEdgeLabelColor,#f8faff'));
 assert.equal((await renderMermaid(source.replace('|POST /send (API)|','|"POST /send (API)"|'),true)).svg,svg);
});

test('Mermaid строит другие типы и меняет палитру независимо от предыдущего блока',async()=>{
 const text='sequenceDiagram\n  A->>B: Запрос\n  B-->>A: Ответ';
 const dark=await renderMermaid(text,true),light=await renderMermaid(text,false);
 assert.match(dark.svg,/Запрос/);assert.match(light.svg,/Ответ/);
 assert.notEqual(dark.svg,light.svg);
 assert.match((await renderMermaid('pie title Всего\n "Готово": 2\n "Осталось": 1',false)).svg,/Готово/);
});

test('Mermaid отклоняет ошибку и превышение лимита без поломки следующих схем',async()=>{
 await assert.rejects(renderMermaid('flowchart LR\n A[',false));
 await assert.rejects(renderMermaid('a'.repeat(50001),true),/50 000/);
 const {svg}=await renderMermaid('graph LR\n A["Пример"] --> B\n click A "javascript:alert(1)"',true);
 assert.doesNotMatch(svg,/<script|<foreignObject|onload=|javascript:/i);
});

test('Архитектура агентов — встроенные схемы строятся в обеих палитрах',async()=>{
 const {readFileSync}=await import('node:fs');
 const manual=readFileSync(new URL('./agent-architecture.md',import.meta.url),'utf8');
 const schemes=[...manual.matchAll(/^```mermaid\n([\s\S]+?)\n```/gm)];
 assert.equal(schemes.length,2);
 for(const [,source] of schemes)for(const dark of [true,false]){
  const {svg,width,height}=await renderMermaid(source,dark);
  assert.ok(width>0&&height>0&&/агент/i.test(svg));
  assert.doesNotMatch(svg,/Пет[ия]/);
 }
});
