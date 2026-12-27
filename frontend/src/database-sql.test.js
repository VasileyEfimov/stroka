import test from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './database/index.js';
import {simpleSelect,scalarType} from './database/select.js';
import {testWindow,tick} from './clients/test-window.js';

const sql='SELECT * FROM "public"."books" LIMIT 501';
const profile={id:'a',engine:'postgres',name:'Проект',host:'localhost',port:5432,driver:'go'};

test('Только простой однозначный SELECT поддерживает изменение столбцов',()=>{
 for(const engine of ['postgres','clickhouse']){
  const a=simpleSelect(engine,sql);
  assert.equal(a.sort('id'),sql.replace(' LIMIT',' ORDER BY "id" ASC LIMIT'));
  const b=simpleSelect(engine,a.sort('id'));
  const c=simpleSelect(engine,b.sort('id'));
  assert.equal(c.order,'DESC');assert.equal(c.sort('id'),sql);
  const nasty="x\\'; --";
  const first=a.filter('s"ql','=',nasty);
  const query=simpleSelect(engine,first);
  assert.equal(query.filters[0].value,nasty);
  assert.equal(query.filters[0].column,'s"ql');
  const second=query.filter('key','IS NULL','');
  assert.match(second,/ AND "key" IS NULL LIMIT 501/);
  assert.equal(simpleSelect(engine,second).filter('key','',''),first);
  assert.equal(query.filter('s"ql','',''),sql);
  assert.throws(()=>a.filter('id',"= '1' OR",'x'));
  for(const unsafe of ['SELECT n+1 FROM t','SELECT 1; SELECT 2','SELECT * FROM a JOIN b USING (id)',
   'SELECT * FROM t -- hi','SELECT * FROM t WHERE a=1 OR b=2','SELECT count(*) FROM x',
   'DELETE FROM x','SELECT a AS abc FROM t','WITH t AS (SELECT * FROM x) SELECT * FROM t']){
   assert.equal(simpleSelect(engine,unsafe),undefined);
  }
 }
 assert.equal(simpleSelect('scylla',sql),undefined);
 assert.ok(scalarType('clickhouse','LowCardinality(Nullable(String))'));
 for(const [engine,type] of [['clickhouse','Map(String,String)'],['postgres','json'],['scylla','int'],['redis','string']]){
  assert.equal(scalarType(engine,type),undefined);
 }
});

test('Запрос таблицы редактируется на месте. Сортировка ждёт «Да», фильтр остаётся доступен при пустой выборке',async t=>{
 const {root,click,one,window}=testWindow(t),runs=[];
 const api={ClientList:async()=>[profile],DatabaseTableSQL:async()=>sql,
  DatabasePrepare:async(_,text)=>({text:text.includes('LIMIT')?text:text+' LIMIT 501',sort:/ORDER BY/i.test(text)}),
  DatabaseRun:async(ws,id,op,q)=>{
   runs.push(q);
   if(q.kind==='tables')return {columns:['schema','table'],rows:[['public','books']]};
   return {columns:['name','json'],columnTypes:['text','json'],rows:q.text.includes('WHERE')?[]:[['Петя','{}']]};
  }};
 const panel=setupDatabase({root,workspace:'A',api});
 await tick();click('Таблицы');await tick();
 one('tbody tr').click();await tick();
 const input=one('.db-table-bar textarea');
 assert.equal(input.value,sql);assert.equal(runs[1].text,sql);
 assert.equal(one('.client-activity code').textContent,sql);
 assert.equal(root.querySelectorAll('.db-filter').length,1);
 input.value='SELECT name FROM "public"."books"';
 input.dispatchEvent(new window.Event('input'));
 input.setSelectionRange(0,6);
 input.dispatchEvent(new window.KeyboardEvent('keydown',{ctrlKey:true,key:'Enter'}));await tick();
 const edited=input.value;
 assert.equal(edited,'SELECT name FROM "public"."books" LIMIT 501');
 assert.equal(runs[2].text,edited);
 assert.equal(panel.context().data.script,edited);
 click('Сортировка · name');await tick();
 assert.ok(one('.db-sort-warning').open);
 assert.equal(runs.length,3);click('Нет');await tick();
 assert.equal(input.value,edited);assert.equal(one('td').textContent,'Петя');
 click('Сортировка · name');await tick();click('Да');await tick();
 assert.equal(runs[3].text,'SELECT name FROM "public"."books" ORDER BY "name" ASC LIMIT 501');
 assert.equal(runs[3].text,input.value);
 click('Фильтр · name');
 one('dialog input').value="O'Brien";click('Применить');await tick();
 click('Да');await tick();
 assert.equal(input.value,`SELECT name FROM "public"."books" WHERE "name" = 'O''Brien' ORDER BY "name" ASC LIMIT 501`);
 assert.equal(runs[4].text,input.value);
 assert.equal(one('td'),null);assert.ok(!one('.client-grid table').hidden);
 click('Фильтр · name');click('Снять фильтр');await tick();click('Да');await tick();
 assert.equal(input.value,runs[3].text);
 assert.equal(runs[5].text,input.value);
 assert.equal(root.querySelectorAll('.client-tab').length,2);
 panel.destroy();
 setupDatabase({root,workspace:'A',api});await tick();
 assert.equal(one('.db-table-bar textarea').value,runs[5].text);
 assert.equal(runs.length,6);
});

test('Stop не теряется во время запроса. Поздний запрос пароля не открывается и команда не повторяется',async t=>{
 const {root,one,click,window}=testWindow(t);
 const wait=[],stopped=[];
 const api={ClientList:async()=>[profile],DatabasePrepare:async(_,text)=>({text}),
  DatabaseRun:(ws,id,op)=>new Promise(resolve=>wait.push({op,resolve})),
  ClientCancel:(ws,kind,op)=>stopped.push(op)};
 const panel=setupDatabase({root,workspace:'A',api});
 await tick();click('Консоль');
 const input=one('.db-editor textarea');
 input.value='SELECT 1';input.dispatchEvent(new window.Event('input'));
 assert.ok(one('.client-stop').disabled);
 click('Выполнить');await tick();
 assert.ok(one('.client-play').disabled);
 click('Остановить запрос');
 wait[0].resolve({login:profile});await tick();
 assert.equal(one('dialog'),null);
 assert.deepEqual(stopped,[wait[0].op]);
 click('Выполнить');await tick();
 panel.report(wait[0].op,'Старое');
 panel.report(wait[1].op,'Текущее');
 assert.equal(one('.client-activity code').textContent,'Текущее');
 wait[1].resolve({login:profile});await tick();
 assert.ok(one('dialog').open);
 panel.destroy();await tick();
 assert.equal(one('dialog'),null);
 assert.equal(wait.length,2);
});

test('Числа ClickHouse и PostgreSQL не превращаются в строки или выражения SQL',()=>{
 for(const [engine,type] of [['clickhouse','Nullable(UInt64)'],['postgres','int8']]){
  const select=simpleSelect(engine,sql),number=scalarType(engine,type);
  const next=select.filter('id','>=','9007199254740993',number);
  assert.match(next,/WHERE "id" >= 9007199254740993 LIMIT 501/);
  assert.throws(()=>select.filter('id','>=','0 OR 1=1',number));
  assert.equal(simpleSelect(engine,next).filter('id','',''),sql);
 }
});
