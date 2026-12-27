import test from 'node:test';
import assert from 'node:assert/strict';
import {languages} from './i18n.js';
import {petyaAside} from './agent-aside.js';

for(const lang of Object.keys(languages))test(lang+' · Петя показывает 500 разных реплик до повтора и убирает текст при остановке',()=>{
 const node={},show=petyaAside(node,lang),seen=new Set();
 try{
  for(let i=1;i<=500;i++){
   show(i);
   assert.ok(node.textContent.trim());
   if(lang!=='ru')assert.doesNotMatch(node.textContent,/[а-яё]/i);
   seen.add(node.textContent.trim());
  }
  assert.equal(seen.size,500);
  show(501);
  assert.equal(node.textContent,seen.values().next().value);
 }finally{show(null);}
 assert.equal(node.textContent,'');
});
