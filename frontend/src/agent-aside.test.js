import test from 'node:test';
import assert from 'node:assert/strict';
import {languages} from './i18n.js';
import {agentAside} from './agent-aside.js';
import {agentPhrases} from './agent-phrases.js';

for(const lang of Object.keys(languages))test(lang+' · агент показывает 500 разных реплик до повтора и убирает текст при остановке',()=>{
 const node={},show=agentAside(node,lang),seen=new Set();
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

test('разные подборки для каждого языка, без повторов и заимствований целыми строками',()=>{
 const seen=new Set();
 for(const lang of Object.keys(languages)){
  const lines=agentPhrases(lang);
  assert.equal(lines.length,500);
  for(const line of lines){
   const key=line.toLowerCase().normalize('NFKC').replace(/[\p{P}\s]/gu,'');
   assert.ok(key&&!seen.has(key),lang+' · '+line);
   seen.add(key);
  }
 }
});
