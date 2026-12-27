import test from 'node:test';
import assert from 'node:assert/strict';
import {catalogueTree} from './database/catalogue.js';
import {testWindow} from './clients/test-window.js';

function setup(t,engine='postgres'){
 const {root,one}=testWindow(t),calls=[];
 const client={open:(...args)=>calls.push(args)};
 const update=catalogueTree({client,card:root,item:{engine,id:'source'}});
 return {root,one,update,calls};
}

function catalogue(rows,connectionID='source',kind='tables'){
 return {kind,connectionID,result:{rows}};
}

test('Дерево строится по последней вкладке каталога своего подключения, раскрытие и обновление не вызывают запросы',t=>{
 const {root,one,update,calls}=setup(t);
 const old=catalogue([['archive','old']]);
 const other=catalogue([['sales','users']],'second');
 const query=catalogue([['sales','users']],'source','query');
 update({tabs:[other,query]});
 assert.equal(root.childElementCount,0);
 const current=catalogue([['sales','users','1536','42'],['sales','products'],['public','users']]);
 const tabs=[old,current,other,query];
 update({tabs});
 const groups=root.querySelectorAll('details');
 assert.equal(groups.length,2);
 assert.equal(groups[0].open,false);
 assert.equal(groups[0].querySelectorAll('button').length,2);
 groups[1].querySelector('summary').click();
 update({tabs:[...tabs],active:query});
 assert.equal(root.querySelectorAll('details')[1],groups[1]);
 assert.equal(groups[1].open,true);
 assert.deepEqual(calls,[]);
 groups[1].querySelector('button').click();
 assert.deepEqual(calls,[['source','table',{schema:'public',table:'users'},true]]);
 current.result=null;
 update({tabs});
 assert.equal(root.childElementCount,0);
 update({tabs:[old]});
 assert.equal(one('details').open,true);
 assert.equal(one('button span').textContent,'old');
 update({tabs:[]});
 assert.equal(root.childElementCount,0);
});

test('Размеры в двоичных единицах, известный ноль и отсутствие оценки различаются',t=>{
 const {root,one,update}=setup(t,'clickhouse');
 const rows=['0','64','1536','1048576','1073741824','1099511627776','1125899906842624','NULL',undefined].map((size,i)=>
  ['mydb','table'+i,size,i===0?'0':i===1?'42':'NULL']);
 update({tabs:[catalogue(rows)]});
 assert.equal(one('details').open,true);
 const entries=[...root.querySelectorAll('button')];
 assert.deepEqual(entries.map(row=>row.querySelector('small').textContent),
  ['0 Б','64 Б','1,5 КиБ','1 МиБ','1 ГиБ','1 ТиБ','1 ПиБ','—','—']);
 assert.match(entries[0].dataset.hint,/примерно 0/);
 assert.match(entries[1].dataset.hint,/примерно 42/);
 assert.match(entries.at(-1).dataset.hint,/Число строк неизвестно/);
 assert.equal(entries.at(-1).getAttribute('aria-description'),'Размер неизвестен');
});

test('Имена схем, таблиц и коллекций остаются текстом для ScyllaDB и MongoDB. У Redis дерева нет',t=>{
 const {root}=testWindow(t);
 const tabs=[catalogue([['<img>','<script>']])];
 for(const engine of ['scylla','mongo','redis']){
  const card=document.createElement('div');
  root.append(card);
  catalogueTree({client:{},card,item:{id:'source',engine}})({tabs});
  assert.equal(card.querySelector('img,script'),null);
  if(engine==='redis')assert.equal(card.childElementCount,0);
  else assert.equal(card.querySelector('button').dataset.hint,'<img>.<script> · Число строк неизвестно');
 }
});
