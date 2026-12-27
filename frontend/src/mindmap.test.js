import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {readFileSync} from 'node:fs';
import {emptyMindmap,parseMindmap,removeMindmapNode} from './mindmap.js';
const node=(id,x=40)=>({id,x,y:40,text:'Текст <script>опасный</script>',children:['Первый','Второй']});
test('формат майнд-карты: UTF-8, версия, геометрия, ссылки, неизвестные поля и удаление',()=>{
 const value=emptyMindmap();value.nodes=[node('a'),node('b',400)];value.edges=[{id:'e',from:'a',to:'b'}];
 assert.deepEqual(parseMindmap(JSON.stringify(value)),value);assert.deepEqual(parseMindmap(''),emptyMindmap());
 for(const mutate of [v=>v.version=2,v=>v.extra=true,v=>v.nodes[0].x=-1,v=>v.nodes[0].y=null,v=>delete v.nodes[0].text,v=>v.nodes[1].id='a',v=>v.edges[0].to='missing',v=>v.edges[0].to='a',v=>v.edges.push({...v.edges[0],id:'f'}),v=>v.nodes[0].children=[null],v=>v.nodes[0].text='я'.repeat(50001)]){
  const bad=structuredClone(value);mutate(bad);assert.throws(()=>parseMindmap(JSON.stringify(bad)));
 }
 removeMindmapNode(value,'a');assert.equal(value.nodes.length,1);assert.equal(value.edges.length,0);
});
test('майнд-карта во вкладке: создание, подблоки, связи, история, сохранение и ошибки',async()=>{
 const html=readFileSync(new URL('../dist/index.html',import.meta.url),'utf8');const script=html.match(/src="([^"]+\.js)"/)[1];
 const dom=new JSDOM('<div id="app"></div>',{pretendToBeVisual:true,runScripts:'outside-only',url:'http://localhost'});
 const {window:w}=dom;w.TextEncoder=TextEncoder;w.ResizeObserver=class{observe(){}disconnect(){}};w.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};w.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');};
 let opened=null,writes=[];w.go={desktop:{Commands:{Open:async()=>opened,SaveTyped:async(path,text,saveAs,occupied,format)=>{writes.push({text,format});return {path:'/tmp/карта.stroka',text,format};},RememberSession:async()=>{}}}};
 w.runtime={EventsOn:(name,cb)=>{if(name==='command')w.nativeCommand=cb;}};
 try{
 Object.defineProperty(w.navigator,'language',{value:'ru-RU'});
 await w.eval('(async function(){'+readFileSync(new URL('../dist'+script,import.meta.url),'utf8').replaceAll('import.meta','({url:document.URL})')+'\n})()');const d=w.document,step=()=>new Promise(r=>setTimeout(r,0));
 d.querySelector('#startup-tour .tour-skip').click();
 const cmd=async name=>{await w.nativeCommand(name);await step();};
 await cmd('newMindmap');assert.equal(d.querySelector('main').dataset.mode,'edit');assert.ok(d.querySelector('main').classList.contains('has-mindmap'));
 assert.ok([...d.querySelectorAll('[data-mode]')].every(b=>b.disabled));
 const tool=label=>[...d.querySelectorAll('.mindmap-toolbar button')].find(b=>b.textContent===label);
 tool('+ Блок').click();tool('+ Блок').click();assert.equal(d.querySelectorAll('.mindmap-node').length,2);
 let fields=d.querySelectorAll('.mindmap-node textarea');fields[0].value='<img src=x onerror=alert(1)> Русский';fields[0].dispatchEvent(new w.Event('input'));assert.equal(d.querySelectorAll('.mindmap-node img').length,0);
 d.querySelector('.mindmap-add-child').click();assert.equal(d.querySelectorAll('.mindmap-child').length,1);
 let headers=d.querySelectorAll('.mindmap-node-header');headers[0].click();tool('Связать').click();headers[1].click();assert.equal(d.querySelectorAll('[data-edge]').length,1);
 headers[0].dispatchEvent(new w.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));assert.equal(JSON.parse(d.querySelector('#editor').value).nodes[0].x,100);
 await cmd('undo');assert.equal(JSON.parse(d.querySelector('#editor').value).nodes[0].x,80);await cmd('redo');
 tool('Удалить').click();assert.equal(d.querySelectorAll('.mindmap-node').length,1);assert.equal(d.querySelectorAll('[data-edge]').length,0);await cmd('undo');assert.equal(d.querySelectorAll('.mindmap-node').length,2);
 await cmd('save');assert.equal(writes.length,1);assert.equal(writes[0].format,'mindmap');assert.equal(parseMindmap(writes[0].text).nodes.length,2);assert.equal(d.querySelector('#state').textContent,'Сохранён');
 opened={path:'/tmp/bad.stroka',text:'{"version":2}'};const count=d.querySelectorAll('[role=tab]').length;await cmd('open');assert.equal(d.querySelectorAll('[role=tab]').length,count);assert.match(d.querySelector('#status').textContent,/Повреждена/);
 await cmd('manual');assert.ok(d.querySelector('#mindmap').hidden);await cmd('closeTab');assert.equal(d.querySelectorAll('.mindmap-node').length,2);assert.equal(d.querySelector('main').dataset.mode,'edit');
 // Идентификатор из внешнего JSON не интерполируется в CSS-селектор.
 const external=emptyMindmap();external.nodes=[node('узел"[сложный]')];opened={path:'/tmp/external.stroka',text:JSON.stringify(external)};await cmd('open');d.querySelector('.mindmap-add-child').click();assert.equal(d.querySelectorAll('.mindmap-child').length,3);assert.equal(d.activeElement,d.querySelector('.mindmap-child:last-of-type textarea'));
 }finally{dom.window.close();}
});
