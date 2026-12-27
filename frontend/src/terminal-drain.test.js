import test from 'node:test';
import assert from 'node:assert/strict';
import {terminalDrain} from './terminal-drain.js';

test('PTY объединяет сигналы до и во время term.write и завершает после последнего байта',async()=>{
 const log=[];
 let finish,count=0;
 const ready=terminalDrain({
  poll:async()=>({data:btoa(++count===1?'a':'b'),exited:count===2}),
  closed:()=>false,exit:()=>log.push('exit'),
  write:(bytes,done)=>{log.push(String.fromCharCode(...bytes));finish=done;},
 });
 const first=ready();
 await ready();
 for(let i=0;i<20;i++)await ready();
 assert.equal(count,1);
 finish();await Promise.resolve();await Promise.resolve();
 assert.deepEqual(log,['a','b']);
 finish();await first;await ready();
 assert.equal(count,2);assert.deepEqual(log,['a','b','exit']);
});

test('пустая вкладка не опрашивается повторно',async()=>{
 let polls=0;
 const ready=terminalDrain({poll:async()=>{polls++;return {};},closed:()=>false});
 await ready();await new Promise(r=>setTimeout(r,150));assert.equal(polls,1);
});

test('ввод немедленно разблокирует отложенное чтение потока',async()=>{
 let polls=0;
 const ready=terminalDrain({poll:async()=>{polls++;return {data:btoa('x')};},write:(_,done)=>done(),closed:()=>false,interval:()=>500});
 await ready();await ready();
 assert.equal(polls,1);
 ready.input();assert.equal(polls,2);
});

test('хвост PTY читается по more после разбора порции без нового сигнала',async()=>{
 const data=[];
 let resolve,count=0;
 const done=new Promise(f=>{resolve=f;});
 const ready=terminalDrain({
  poll:async()=>({data:btoa(String.fromCharCode(++count)),more:count<3,exited:count===3}),
  closed:()=>false,write:(bytes,next)=>{data.push(...bytes);next();},exit:resolve,
 });
 await ready();await done;
 assert.deepEqual(data,[1,2,3]);
});
