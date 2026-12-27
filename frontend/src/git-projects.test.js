import test from 'node:test';
import assert from 'node:assert/strict';
import {projectSync} from './git-projects.js';
import {diskTabs} from './disk-tabs.js';

const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function fixture(t){
 const calls=[],reads=[],display=[],scopes=[{id:1,path:'/p',roots:['/p','/p/n']},{id:2,path:'/b',roots:['/b']}];
 let emit,answer,colors,stopped=false;
 const api={
  GitObserve:async()=>scopes,
  GitSnapshot:async root=>{
   calls.push(root);
   return answer?.(root)??{info:{root,branch:'old'},changes:[]};
  },
 };
 const sync=projectSync({api,listen:(id,fn)=>{emit=fn;return ()=>{stopped=true;};},
  tree:()=>{},notify:()=>{},failed:assert.fail,read:file=>reads.push(file),
  paint:statuses=>{colors=statuses;},
  branch:(file,info,fresh)=>{if(fresh)display.push([file,info.branch]);},
 });
 t.after(()=>sync.stop());
 return {sync,calls,reads,display,colors:()=>colors,answer:fn=>{answer=fn;},
  signal:(roots,extra={})=>emit({scope:scopes[0],changed:roots,...extra}),stopped:()=>stopped};
}

test('открытие, восстановление, дерево и вкладка объединяют статус и не опрашивают соседей',async t=>{
 const f=fixture(t),paths=['/p/n/a','/p/a','/b/a'];
 f.sync.track('/p',paths,[]);
 f.sync.activate('/p/n/a');
 f.sync.request(['/p/n/a']);
 await delay(80);
 assert.deepEqual(f.calls.splice(0).sort(),['/b','/p','/p/n']);
 for(let i=0;i<50;i++)f.sync.track('/p',paths,[]);
 await delay(70);assert.deepEqual(f.calls,[]);
 f.sync.request(['/p/n']);f.sync.request(['/p/n/a']);f.sync.activate('/p/n/a');
 await delay(70);
 assert.deepEqual(f.calls,['/p/n']);
 f.sync.stop();assert.ok(f.stopped());
});

test('пропущены add и смена ветки, ручная сверка во время проверки и поздний ответ B',async t=>{
 const f=fixture(t),a='/p/n/a',b='/b/a';
 f.sync.track('/p',[a,b],[]);f.sync.activate(a);
 await delay(80);f.calls.length=0;
 let releaseB,releaseA;
 f.answer(root=>root==='/b'?new Promise(r=>{releaseB=r;}):{info:{root,branch:'next'},changes:[{path:'a',status:'A '}]});
 f.sync.activate(b);await delay(60);
 f.sync.activate(a);await delay(65);
 releaseB({info:{root:'/b',branch:'late'}});
 await delay(5);
 assert.deepEqual(f.display.at(-1),[a,'next']);
 assert.equal(f.colors().get('n/a'),'A ');
 f.calls.length=0;
 f.sync.manual();await delay(5);
 assert.deepEqual(f.calls.splice(0).sort(),['/p','/p/n']);
 f.answer(root=>root==='/p/n'?new Promise(r=>{releaseA=r;}):undefined);
 f.sync.request([a]);await delay(65);
 f.sync.manual();
 assert.deepEqual(f.calls,['/p/n','/p']);
 f.answer(null);releaseA({info:{root:'/p/n',branch:'late'}});
 await delay(10);
 assert.deepEqual(f.calls,['/p/n','/p','/p/n']);
 assert.equal(f.display.some(([,name])=>name==='late'),false);
 assert.ok(f.reads.includes(a));
});

test('события во время запроса, смена проекта и полная сверка при потере событий',async t=>{
 const f=fixture(t);
 f.sync.track('/p',['/p/a'],[]);f.sync.activate('/p/a');
 await delay(80);f.calls.length=0;
 let release;
 f.answer(()=>new Promise(r=>{release=r;}));
 f.signal(['/p']);await delay(60);
 for(let i=0;i<100;i++)f.signal(['/p']);
 f.answer(null);release({info:{root:'/p',branch:'late'}});
 await delay(10);assert.deepEqual(f.calls.splice(0),['/p','/p']);
 f.signal([],{full:true});await delay(60);
 assert.deepEqual(f.calls.splice(0).sort(),['/p','/p/n']);
 f.answer(()=>new Promise(r=>{release=r;}));
 f.signal(['/p']);await delay(60);
 f.answer(null);f.sync.track('/b',['/b/b'],[]);f.sync.activate('/b/b');
 release({info:{root:'/p',branch:'late'}});
 await delay(70);
 assert.deepEqual(f.display.at(-1),['/b/b','old']);
 assert.equal(f.display.some(([,name])=>name==='late'),false);
});

test('сверка диска не стирает ввод за время чтения и отбрасывает запоздалый текст',async t=>{
 let complete,warning;
 const tab={text:'before',saved:'before',imageURL:''};
 const disk=diskTabs({api:()=>({GitRead:()=>new Promise(r=>{complete=r;})}),lookup:()=>tab,
  blocked:()=>false,apply:(tab,doc)=>Object.assign(tab,doc,{saved:doc.text}),warn:(_,note)=>{warning=note;}});
 t.after(()=>disk.stop());
 disk.request('a');await delay(40);
 tab.text='mine';complete({text:'other'});await delay(5);
 assert.equal(tab.text,'mine');assert.ok(warning);
 tab.text=tab.saved;disk.request('a');await delay(40);
 disk.request('a');complete({text:'late'});await delay(40);
 assert.equal(tab.text,'before');
 complete({text:'latest\r\n'});await delay(5);
 assert.equal(tab.text,'latest\n');assert.equal(tab.newline,'\r\n');assert.equal(warning,'');
});
