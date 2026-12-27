import test from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './database/index.js';
import {createClient} from './clients/usecase.js';
import {testWindow,tick} from './clients/test-window.js';

const sqlAPI={
 DatabaseTableSQL:async(engine,schema,table)=>'SELECT * FROM "' +schema+'"."'+table+'" LIMIT 501',
 DatabasePrepare:async(_,text)=>({text,sort:/ORDER BY/i.test(text)}),
};
const profile={id:'a',engine:'postgres',name:'Проект',host:'localhost',port:5432,driver:'go'};

function harness(session){
 const pending=[],cancelled=[];
 let counter=0;
 const port={
  list:async()=>[profile,{...profile,id:'b',name:'Проект 2'}],
  id:()=>String(++counter),restore:()=>session,remember:next=>{session=next;},
  run:(id,op,request)=>new Promise(resolve=>pending.push({id,op,request,resolve})),
  cancel:op=>cancelled.push(op),
 };
 const client=createClient({port,kinds:['query','table','tables'],changed(){}});
 return {client,cancelled,pending,snapshot:()=>session};
}

test('Сценарии БД без DOM. Ответы идут в свою вкладку независимо от порядка, отмена затрагивает один запрос',async()=>{
 const {client,cancelled,pending}=harness();
 await client.load();
 const left=client.open('a','query',{text:'select 1'},true);
 const right=client.open('b','query',{text:'select 1'},true);
 assert.deepEqual(pending.map(p=>p.id),['a','b']);
 pending[1].resolve({rows:[['2']]});await tick();
 assert.deepEqual(right.result.rows,[['2']]);
 assert.equal(left.busy,pending[0].op);
 pending[0].resolve({rows:[['1']]});await tick();
 assert.deepEqual(left.result.rows,[['1']]);
 client.run(left);
 client.run(right);
 await client.cancel(left);
 assert.deepEqual(cancelled,[pending[2].op]);
 assert.equal(right.busy,pending[3].op);
 client.run(left);
 pending[2].resolve({rows:[['устарело']]});await tick();
 assert.equal(left.busy,pending[4].op);
 assert.equal(left.result,null);
 client.close(left);
 pending[4].resolve({rows:[['закрыто']]});await tick();
 assert.equal(left.result,null);
 assert.equal(client.state.active,right);
 client.destroy();
 assert.deepEqual(cancelled,[pending[2].op,pending[4].op,pending[3].op]);
});

test('Снимок вкладок без операций, ответов и учётных данных. Восстановление не выполняет запрос',async()=>{
 const {client,snapshot}=harness();
 await client.load();
 const tab=client.open('a','query',{text:'select 2'});
 tab.result={rows:[['закрытые данные']]};
 tab.password='секрет';
 client.activate(tab);
 assert.deepEqual(snapshot(),{active:'1',tabs:[{id:'1',kind:'query',connectionID:'a',text:'select 2',schema:'',table:''}]});
 const {client:restored,pending}=harness({tabs:[...snapshot().tabs,{...snapshot().tabs[0],id:'2',connectionID:'другое'}]});
 await restored.load();
 assert.equal(restored.state.tabs.length,1);
 assert.equal(restored.state.active.text,'select 2');
 assert.equal(pending.length,0);
});

test('Форма БД показывает порты пяти СУБД и предупреждение при сохранении пароля',async t=>{
 const {root,click,input,one}=testWindow(t),saved=[];
 const api={...sqlAPI,ClientList:async()=>[],ClientSave:async(...args)=>{saved.push(args);return {...args[2],id:'1',password:''};}};
 setupDatabase({root,api,workspace:'A'});
 await tick();
 click('Новое подключение');
 input('name','Локальная');
 for(const [engine,port] of [['redis',6379],['scylla',9042],['mongo',27017],['postgres',5432],['clickhouse',8123]]){
  input('engine',engine);
  assert.equal(one('[name=driver]'),null);
  assert.equal(one('[name=port]').valueAsNumber,port);
 }
 input('tls',true);
 input('password','секрет');
 assert.equal(one('dialog small').hidden,true);
 input('savePassword',true);
 assert.equal(one('dialog small').hidden,false);
 assert.ok(one("dialog small").textContent.includes(".stroka/.db/"));
 click('Сохранить');await tick();
 assert.deepEqual(saved,[['A','db',{...profile,id:'',name:'Локальная',driver:'go',engine:'clickhouse',database:'default',port:8443,
  user:'',tls:true,password:'секрет',savePassword:true,allowAgents:false}]]);
 assert.equal(one('dialog'),null);
 assert.ok(!root.textContent.includes('секрет'));
});

test('Консоль БД подсвечивает SQL, исполняет выделение, данные отображаются как текст, вкладки привязаны к пространству',async t=>{
 const {root,click,one,window}=testWindow(t),runs=[],transfers=[];
 const api={...sqlAPI,ClientList:async ws=>[{...profile,id:ws}],DatabaseRun:async(...args)=>{
  runs.push(args);
  if(args[3].kind==='tables')return {columns:['Схема','Таблица'],rows:[['public','users']]};
  return {columns:['Значение'],rows:[['<img src=x>']]};
 },ClientTransfer:async(...args)=>{transfers.push(args);}};
 let client=setupDatabase({root,api,workspace:'A'});
 await tick();
 click('Консоль');
 const input=one('textarea');
 assert.equal(document.activeElement,input);
 input.value='select 1; select 2';
 input.dispatchEvent(new window.Event('input'));
 assert.equal(one('.db-source .tok-keyword').textContent,'select');
 input.setSelectionRange(10,18);
 input.dispatchEvent(new window.KeyboardEvent('keydown',{ctrlKey:true,key:'Enter'}));
 await tick();
 assert.deepEqual(runs[0].slice(0,2),['A','A']);
 assert.equal(runs[0][3].text,'select 2');
 assert.ok(!one('img'));
 assert.equal(one('td').textContent,'<img src=x>');
 click('Скопировать подключение без пароля');
 click('Экспортировать YAML без пароля');
 click('Таблицы');await tick();
 one('tbody tr').click();await tick();
 assert.deepEqual(runs[2][3],{kind:'query',schema:'public',table:'users',text:'SELECT * FROM "public"."users" LIMIT 501'});
 client.destroy();
 client=setupDatabase({root,api,workspace:'Б'});
 await tick();
 assert.equal(one('.client-tab'),null);
 click('Вставить подключение из буфера обмена');
 click('Импортировать YAML');
 click('Консоль');
 client.destroy();
 client=setupDatabase({root,api,workspace:'A'});
 await tick();
 assert.deepEqual(transfers,[['A','db','copy','A'],['A','db','export','A'],['Б','db','paste',''],['Б','db','import','']]);
 assert.equal(root.querySelectorAll('.client-tab').length,3);
 assert.equal(one('.client-tab.active').textContent,'public.users · Проект');
 assert.equal(one('td'),null);
 click('SQL · Проект');
 assert.equal(one('textarea').value,'select 1; select 2');
 assert.equal(runs.length,3);
 client.destroy();
});

test('Большая выборка разбита на страницы, листание не повторяет запрос',async t=>{
 const {root,click,one}=testWindow(t);
 let requests=0;
 const api={...sqlAPI,ClientList:async()=>[profile],DatabaseRun:async()=>{
  requests++;
  return {columns:['Значение'],rows:Array.from({length:500},(_,i)=>[String(i)]),truncated:true};
 }};
 setupDatabase({root,workspace:'A',api});
 await tick();
 click('Таблицы');await tick();
 assert.equal(root.querySelectorAll('tbody tr').length,100);
 click('Следующая страница');
 assert.equal(one('td').textContent,'100');
 assert.equal(requests,1);
 assert.match(one('.client-status').textContent,/часть данных/);
});

test('Длинное значение целиком открывается отдельно, в сетке остаётся короткий текст',async t=>{
 const {root,click,one}=testWindow(t),full='<source>\n'+'да '.repeat(40000);
 const api={...sqlAPI,ClientList:async()=>[profile],DatabaseRun:async()=>({
  columns:['Текст'],rows:[[full]],
 })};
 const panel=setupDatabase({root,workspace:'A',api});
 await tick();
 click('Консоль');
 const input=one('textarea');
 input.value='select 1';
 click('Выполнить');await tick();
 assert.equal(one('td').textContent.length,256);
 one('.client-expand').click();
 assert.equal(one('dialog textarea').value,full);
 assert.equal(one('dialog textarea').readOnly,true);
 assert.equal(one('source'),null);
 click('Закрыть');
 panel.destroy();
});

test('Пароль не остаётся в закрытой форме, хранилище вкладок и данных переноса',async t=>{
 const {root,click,one,input}=testWindow(t),calls=[];
 const api={...sqlAPI,ClientList:async()=>[profile],ClientSave:async()=>profile,
  ClientTransfer:async(...args)=>{calls.push(args);}};
 setupDatabase({root,workspace:'A',api});
 await tick();
 click('Настроить Проект');
 const field=one('[name=password]');
 input('password','пароль-тест');
 click('Сохранить');await tick();
 assert.equal(field.value,'');
 click('Консоль');
 click('Скопировать подключение без пароля');
 assert.ok(!JSON.stringify(localStorage).includes('пароль-тест'));
 assert.deepEqual(calls,[['A','db','copy','a']]);
});

test('MongoDB — переключение на коллекции, база входа и команда JSON',async t=>{
 const {root,click,one,input,window}=testWindow(t),queries=[];
 let mongo;
 const api={...sqlAPI,ClientList:async()=>[],ClientSave:async(_,kind,item)=>{
  mongo={...item,id:'db1'};
  return mongo;
 }, DatabaseRun:async(ws,id,op,query)=>{
  queries.push(query);
  return {columns:['БД','Коллекция'],rows:[['test','books']]};
 }};
 setupDatabase({root,api,workspace:'A'});
 await tick();
 click('Новое подключение');
 input('name','Локальная');
 input('engine','mongo');
 assert.equal(one('[name=authSource]').value,'admin');
 click('Сохранить');await tick();
 assert.equal(mongo.database,'test');
 assert.equal(mongo.port,27017);
 click('Коллекции');await tick();
 one('tbody tr').click();await tick();
 assert.equal(queries[1].table,'books');
 click('Консоль');
 const editor=one('.db-editor textarea');
 editor.value='{"find":"books"}';
 editor.dispatchEvent(new window.Event('input'));
 click('Выполнить');await tick();
 assert.equal(queries[2].text,editor.value);
});

test('После исправления YML вкладка возвращается вместе с черновиком, без повторного запуска',async()=>{
 let list=[profile,{...profile,id:'b'}],saved;
 let counter=0;
 const port={id:()=>String(++counter),list:async()=>list,restore:()=>saved,remember:session=>{saved=session;}};
 const client=createClient({port,kinds:['query'],changed(){}});
 await client.load();
 client.open('a','query',{text:'select 42'});
 list={items:[{...profile,id:'b'}],warning:'Ошибка чтения YAML'};
 await client.load();
 assert.equal(client.state.tabs.length,0);
 client.open('b','query',{text:'select 1'});
 assert.equal(saved.tabs.length,2);
 list=[profile,{...profile,id:'b'}];
 await client.load();
 assert.equal(client.state.tabs.length,2);
 assert.equal(client.state.tabs.find(t=>t.connectionID==='a').text,'select 42');
});
