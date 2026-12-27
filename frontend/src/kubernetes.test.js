import test from 'node:test';
import assert from 'node:assert/strict';
import {setupKubernetes} from './kubernetes/index.js';
import {testWindow,tick} from './clients/test-window.js';

const cluster={id:'k',name:'Кластер',host:'localhost',port:6443,tls:true,engine:'k8s',driver:''};

test('Kubernetes. От пространства имён до журнала с повторным запросом и восстановлением вкладок',async t=>{
 const {root,click,one}=testWindow(t),queries=[];
 const api={ClientList:async()=>[cluster],KubernetesRun:async(ws,id,op,q)=>{
  queries.push(q);
  const data={namespaces:'default',pods:'pod1',containers:'nginx',logs:'<script>'};
  return {columns:['Имя'],rows:[[data[q.kind]]]};
 }};
 const panel=setupKubernetes({root,workspace:'A',api});
 await tick();
 for(const button of ['Пространства имён','default','pod1','nginx','Обновить']){
  click(button);await tick();
 }
 const logs={kind:'logs',text:'nginx',schema:'default',table:'pod1'};
 assert.deepEqual(queries,[
  {kind:'namespaces',text:'',schema:'',table:''},
  {kind:'pods',text:'',schema:'default',table:''},
  {kind:'containers',text:'',schema:'default',table:'pod1'},logs,logs]);
 assert.equal(one('script'),null);
 assert.equal(one('td').textContent,'<script>');
 panel.destroy();
 setupKubernetes({root,workspace:'A',api});await tick();
 assert.equal(root.querySelectorAll('.client-tab').length,4);
 assert.equal(one('td'),null);
 assert.equal(queries.length,5);
});

test('Kubernetes. Токен не записывается в YAML и не переносится в Basic при вводе имени',async t=>{
 const {root,click,one,input}=testWindow(t),saved=[];
 const api={ClientList:async()=>[],ClientSave:async(...args)=>{saved.push(args);return cluster;}};
 setupKubernetes({root,workspace:'А',api});
 await tick();
 click('Новое подключение');
 input('name','Тест');
 input('password','тестовый токен');
 const keep=one('[name=savePassword]');
 assert.equal(keep.parentNode.hidden,true);
 input('user','имя');
 assert.equal(one('[name=password]').value,'');
 assert.equal(keep.parentNode.hidden,false);
 input('savePassword',true);
 assert.ok(one('dialog').textContent.includes('.stroka/.k8s/'));
 input('user','');
 assert.equal(keep.checked,false);
 input('password','токен');
 click('Сохранить');await tick();
 assert.deepEqual(saved,[['А','k8s',{id:'',name:'Тест',host:'localhost',port:6443,engine:'k8s',driver:'',tls:true,
  password:'токен',savePassword:false,allowAgents:false,ca:'',user:''}]]);
 assert.ok(!root.textContent.includes('токен'));
});
