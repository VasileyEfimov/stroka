import test from 'node:test';
import assert from 'node:assert/strict';
import {setupKafka} from './kafka/index.js';
import {testWindow,tick} from './clients/test-window.js';

const cluster={id:'broker',name:'Проект',host:'localhost',port:9092,engine:'kafka',driver:''};

test('Kafka. Топик, раздел, последние сообщения и повторное чтение с заданного смещения',async t=>{
 const {root,click,one,input,window}=testWindow(t),calls=[];
 const api={ClientList:async()=>[cluster],KafkaRun:async(ws,id,op,query)=>{
  calls.push({ws,id,query});
  const data={topics:['events','3'],partitions:['2','broker'],messages:['123','текст']};
  return {columns:['Объект','Значение'],rows:[data[query.kind]]};
 }};
 const panel=setupKafka({root,workspace:'/A',api});
 await tick();
 click('Топики');await tick();
 click('events');await tick();
 click('2');await tick();
 const offset=one('input[placeholder="Последние 100"]');
 offset.value='9007199254740993';offset.dispatchEvent(new window.Event('input'));
 click('Обновить');await tick();
 assert.deepEqual(calls.map(c=>c.query),[
  {kind:'topics',text:'',schema:'',table:''},
  {kind:'partitions',text:'',schema:'events',table:''},
  {kind:'messages',text:'',schema:'events',table:'2'},
  {kind:'messages',text:'9007199254740993',schema:'events',table:'2'},
 ]);
 assert.ok(calls.every(c=>c.ws==='/A'&&c.id==='broker'));
 assert.equal(one('input').value,'9007199254740993');
 panel.destroy();
 setupKafka({root,workspace:'/A',api});
 await tick();
 assert.equal(one('input').value,'9007199254740993');
 assert.equal(calls.length,4);
});

test('Kafka. Анонимный вход без TLS и SASL PLAIN по TLS',async t=>{
 const {root,one,click,input}=testWindow(t),saved=[];
 const api={ClientList:async()=>[],ClientSave:async(...args)=>{saved.push(args);return cluster;}};
 setupKafka({root,workspace:'/A',api});await tick();
 click('Новое подключение');
 input('name','Тест');
 assert.equal(one('[name=user]').parentNode.hidden,true);
 input('tls',true);input('user','test');input('password','секрет');
 input('savePassword',true);
 assert.ok(one('dialog').textContent.includes('.stroka/.kafka/'));
 input('tls',false);
 assert.equal(one('[name=password]').value,'');
 assert.equal(one('[name=savePassword]').checked,false);
 input('tls',true);input('ca','PEM');input('user','alice');input('password','пароль');
 click('Сохранить');await tick();
 assert.deepEqual(saved,[['/A','kafka',{id:'',name:'Тест',engine:'kafka',driver:'',host:'localhost',port:9092,
  user:'alice',ca:'PEM',tls:true,password:'пароль',savePassword:false,allowAgents:false}]]);
});
