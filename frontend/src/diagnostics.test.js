import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {graph,setupDiagnostics,summarize} from './diagnostics.js';

test('Графики оставляют разрывы после сна и при недоступном счётчике',()=>{
 const points=[5000,10000,30000,35000,40000].map(time=>({time,cpu:time===35000?null:12,gpu:time===10000?null:12,rss:12}));
 const cpu=graph(points,'cpu',20),gpu=graph(points,'gpu',20),rss=graph(points,'rss',20);
 assert.deepEqual(cpu.map(line=>line.length),[2,1,1]);
 assert.deepEqual(gpu.map(line=>line.length),[1,3]);
 assert.deepEqual(rss.map(line=>line.length),[2,3]);
 assert.deepEqual(cpu[1][0],rss[1][0]);
 assert.deepEqual(gpu[1][0],rss[1][0]);
});

test('GPU суммируется только по доступным PID, нулевой замер отличается от отсутствующего',()=>{
 assert.equal(summarize({rows:[{gpu:77.125},{gpu:null},{},{gpu:46.25}]}).gpu,123.375);
 assert.equal(summarize({rows:[{gpu:0},{gpu:null}]}).gpu,0);
 assert.equal(summarize({rows:[{gpu:null},{exited:true}]}).gpu,null);
 assert.equal(summarize({rows:null}).gpu,null);
});

test('График GPU, подсказка, группы и список процессов следуют за выбранным временем',async context=>{
 const saved={window:globalThis.window,document:globalThis.document};
 const {window}=new JSDOM('<aside id="diagnostics"></aside>');
 const {document}=window;
 Object.assign(globalThis,{window,document});
 context.after(()=>{
  window.close();
  for(const [key,value] of Object.entries(saved)){
   if(value===undefined)delete globalThis[key];
   else globalThis[key]=value;
  }
 });
 const panel=document.querySelector('aside'),q=s=>panel.querySelector(s);
 const point={pid:10,time:100000,status:0,rows:[
  {pid:10,group:'stroka',name:'Stroka',cpu:5,rss:1048576},
  {pid:11,group:'agent',name:'node',agent:'codex',gpu:80},
  {pid:12,group:'agent',name:'child',agent:'codex',gpu:30},
  {pid:13,group:'terminal',name:'sh',tab:2,gpu:0},
 ]};
 const recent={...point,time:105000,rows:[point.rows[0]]};
 const view=setupDiagnostics(panel,()=>({Diagnostics:async()=>[point,recent]}));
 view.set(true,true);
 await new Promise(resolve=>setImmediate(resolve));
 const graphs=q('.diagnostic-graphs'),gpu=()=>q('.gpu strong').textContent;
 const value=selector=>q(selector).children[2].textContent;
 assert.equal(gpu(),'—');
 assert.equal(value('.diagnostic-total'),'—');
 assert.equal(q('.gpu small').textContent,'150%');
 const plot=q('.gpu .diagnostic-plot');
 plot.getBoundingClientRect=()=>({left:0,width:360});
 plot.dispatchEvent(new window.MouseEvent('pointermove',{clientX:359}));
 assert.match(q('.diagnostic-tip').textContent,/GPU\s110%/);
 assert.equal(gpu(),'—');
 plot.dispatchEvent(new window.MouseEvent('click',{clientX:359}));
 assert.equal(gpu(),'110%');
 assert.equal(graphs.querySelectorAll('.pin:not([hidden])').length,3);
 assert.equal(graphs.getAttribute('aria-valuetext'),q('.diagnostic-tip').textContent);
 assert.equal(value('.diagnostic-total'),'110%');
 assert.equal(value('[data-id=agent] summary'),'110%');
 assert.equal(value('[data-id=agent-codex] summary'),'110%');
 assert.equal(value('[data-id=tab-2] summary'),'0%');
 assert.equal(value('[data-id=git] summary'),'—');
 q('.diagnostic-all').click();
 assert.equal(value('.diagnostic-total'),'110%');
 assert.deepEqual(Array.from(panel.querySelectorAll('.diagnostic-process'),row=>row.children[2].textContent),['—','80%','30%','0%']);
 graphs.dispatchEvent(new window.KeyboardEvent('keydown',{key:'End'}));
 assert.equal(gpu(),'—');
 assert.equal(value('.diagnostic-total'),'—');
});

test('Суммарные CPU и RSS учитывают завершившиеся команды и недоступные значения',()=>{
 const result=summarize({rows:[{rss:11,cpu:null},{rss:null,cpu:0.5,exited:true},{rss:20,cpu:100}]});
 assert.equal(result.rss,31);assert.equal(result.cpu,100.5);
 assert.equal(summarize({rows:[{exited:true}]}).rss,0);
 assert.equal(summarize({rows:null}).cpu,null);
 assert.equal(summarize({rows:[{rss:null}]}).rss,null);
});
