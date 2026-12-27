import test from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './database/index.js';
import {setupKafka} from './kafka/index.js';
import {setupKubernetes} from './kubernetes/index.js';
import {testWindow,tick} from './clients/test-window.js';

for(const [kind,setup] of [['db',setupDatabase],['kafka',setupKafka],['k8s',setupKubernetes]]){
 test(kind+' — меню и горячие клавиши переносят только выбранное подключение в своё пространство',async t=>{
  const {root,one,click,window}=testWindow(t),calls=[];
  globalThis.window=window;
  t.after(()=>delete globalThis.window);
  const api={
   ClientList:async ws=>ws==='A'?[{id:'one',name:'Один'},{id:'two',name:'Два'}]:[],
   ClientTransfer:async(...args)=>{calls.push(args);},
  };
  const key=(node,code,modifiers={ctrlKey:true})=>node.dispatchEvent(new window.KeyboardEvent('keydown',{
   key:code==='KeyC'?'с':'м',code,cancelable:true,bubbles:true,...modifiers}));
  const context=node=>node.dispatchEvent(new window.MouseEvent('contextmenu',{bubbles:true,cancelable:true}));
  const panel=setup({root,api,workspace:'A'});
  await tick();
  const second=one('[data-connection=two]');
  second.focus();
  assert.ok(second.classList.contains('selected'));
  assert.equal(key(second,'KeyC'),false);
  assert.equal(key(second,'KeyC',{metaKey:true}),false);
  assert.equal(key(second,'KeyC',{ctrlKey:true,shiftKey:true}),true);
  assert.equal(context(second),false);
  click('Копировать подключение');
  context(second);
  click('Экспортировать YAML…');
  assert.equal(one('.client-transfer'),null);
  if(kind==='db'){
   click('Консоль');
   const editor=one('.db-editor textarea');
   editor.focus();
   assert.equal(key(editor,'KeyC'),true);
   assert.equal(key(editor,'KeyV'),true);
   assert.equal(context(editor),true);
  }
  context(second);
  panel.destroy();
  assert.equal(one('.client-transfer'),null);
  setup({root,api,workspace:'Б'});
  await tick();
  const list=one('.client-list');
  list.focus();
  assert.equal(key(list,'KeyV'),false);
  assert.equal(key(list,'KeyV',{metaKey:true}),false);
  assert.equal(context(list),false);
  click('Вставить подключение');
  context(list);
  click('Импортировать YAML…');
  assert.deepEqual(calls,[
   ['A',kind,'copy','two'],['A',kind,'copy','two'],['A',kind,'copy','two'],['A',kind,'export','two'],
   ['Б',kind,'paste',''],['Б',kind,'paste',''],['Б',kind,'paste',''],['Б',kind,'import',''],
  ]);
 });
}
