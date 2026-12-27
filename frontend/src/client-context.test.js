import {test} from 'node:test';
import assert from 'node:assert/strict';
import {newTab,restore,snapshot} from './clients/model.js';
import {materialize,previewContext,snapshotContext,withContext} from './clients/context.js';

const connection={engine:'redis',id:'cache',name:'Кэш',allowAgents:true,agentVersion:'session-version'};

test('Сеанс сохраняет вкладку Redis без команд авторизации и не меняет другие черновики',()=>{
 const connections=[connection,{id:'db',engine:'postgres'}];
 for(const command of ['AUTH user test-pass','  aUtH "test-pass"','HELLO 3 AUTH user test-pass','ACL SETUSER user >test-pass','CONFIG SET requirepass test-pass']){
  const text='PING\n'+command;
  const active=newTab('a','cache','query',{text});
  const other=newTab('b','cache','query',{text:'GET auth\nGET password'});
  const sql=newTab('c','db','query',{text:'SELECT 1;\nAUTH note'});
  const tabs=[active,other,sql];
  const saved=snapshot({tabs,active,connections});
  assert.equal(active.text,text);
  assert.equal(saved.active,'a');
  assert.deepEqual(saved.tabs,[{...active,text:''},other,sql]);
  assert.doesNotMatch(JSON.stringify(saved),/test-pass|session-version/);
  assert.deepEqual(restore(connections,['query'],{tabs}).tabs,saved.tabs);
 }
});

test('В снимке скрыты команды авторизации, значения заголовков и пароли внутри JSON',()=>{
 const tab={kind:'query',text:'AUTH test-pass\nPING',executed:'PING',error:'token=test-error',commands:['HELLO 3 AUTH user test-command']};
 const visible={offset:0,total:1,filter:'password = test-filter',columns:['Документ','Заголовки','api_key','текст','id'],
  rows:[['{"id":42,"inner":[{"password":"test-mongo","accessToken":"test-token"}]}','request-id: 7\nAuthorization: Bearer test-kafka','test-key','postgres://user:test-uri@host/db','123']]};
 const snap=snapshotContext({kind:'db',workspace:'/ws',connection,tab,title:'Консоль',visible});
 assert.equal(snap.allowed,true);
 assert.equal(snap.data.executed,'PING');
 assert.equal(JSON.parse(snap.data.rows[0][0]).id,42);
 assert.equal(snap.data.rows[0][4],'123');
 for(const terminal of [false,true]){
  assert.doesNotMatch(previewContext(snap,terminal),/test-|session-version/);
 }
 tab.text='GET name';
 tab.executed='AUTH test-pass';
 const updated=snapshotContext({kind:'db',workspace:'/ws',connection,tab});
 assert.equal(updated.data.script,tab.text);
 assert.equal(updated.data.executed,'[скрыто]');
});

test('Запрос данных входа требует версию подключения при каждой отправке',async()=>{
 const item={scope:['/ws','db','cache'],text:'PING',credentials:true,agentVersion:'session-version'};
 let count=0;
 const api={ClientCredentials:async(...args)=>{
  count++;
  assert.deepEqual(args,['/ws','db','cache','session-version']);
  if(count>1)throw Error('подключение изменилось');
  return {password:'разрешённый пароль'};
 }};
 assert.deepEqual(await materialize(api,{...item,credentials:false}),{context:'PING'});
 await assert.rejects(materialize(api,{...item,agentVersion:''}),/новый снимок/);
 assert.equal(count,0);
 const first=await withContext(api,'Объясни',[item]);
 assert.match(first,/разрешённый пароль/);
 assert.doesNotMatch(first,/session-version/);
 await assert.rejects(withContext(api,'Повтори',[item]),/изменилось/);
 assert.equal(count,2);
});
