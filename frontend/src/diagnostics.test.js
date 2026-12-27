import {test} from 'node:test';
import assert from 'node:assert/strict';
import {graph,summarize} from './diagnostics.js';

test('Оба графика оставляют разрывы после сна и при недоступном счётчике',()=>{
 const points=[5000,10000,30000,35000,40000].map(time=>({time,cpu:time===35000?null:12,rss:12}));
 const cpu=graph(points,'cpu',20),rss=graph(points,'rss',20);
 assert.deepEqual(cpu.map(line=>line.length),[2,1,1]);
 assert.deepEqual(rss.map(line=>line.length),[2,3]);
 assert.deepEqual(cpu[1][0],rss[1][0]);
});

test('Суммарные CPU и RSS учитывают завершившиеся команды и недоступные значения',()=>{
 const result=summarize({rows:[{rss:11,cpu:null},{rss:null,cpu:0.5,exited:true},{rss:20,cpu:100}]});
 assert.equal(result.rss,31);assert.equal(result.cpu,100.5);
 assert.equal(summarize({rows:[{exited:true}]}).rss,0);
 assert.equal(summarize({rows:null}).cpu,null);
 assert.equal(summarize({rows:[{rss:null}]}).rss,null);
});
