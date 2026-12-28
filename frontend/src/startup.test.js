import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';

const early=readFileSync(new URL('../public/startup.js',import.meta.url),'utf8');

function start(reduced=false){
 const dom=new JSDOM('<div id="app"></div>',{runScripts:'outside-only'});
 const {window:w}=dom;
 const timers=new Map();
 let finished=0;
 w.setTimeout=(fn,delay)=>{timers.set(fn,delay);return fn;};
 w.clearTimeout=fn=>timers.delete(fn);
 w.requestAnimationFrame=fn=>fn();
 w.matchMedia=()=>({matches:reduced});
 w.runtime={EventsEmit(name){
  assert.equal(name,'startup:splash');
  assert.ok(w.document.querySelector('#startup-splash img'));
 }};
 w.eval(early);
 const splash=w.document.getElementById('startup-splash');
 splash.addEventListener('finished',()=>finished++);
 return {w,splash,image:splash.firstChild,ready:()=>splash.dispatchEvent(new w.Event('ready')),
  get finished(){return finished;},timers};
}

test('заставка — от конца ролика к обучению ровно один раз',()=>{
 const app=start();
 try{
  app.ready();app.image.onload();
  assert.equal(app.finished,0);
  assert.match(app.image.src,/animated\.webp$/);
  assert.deepEqual([...app.timers.values()],[4000]);
  assert.match(app.splash.lastChild.src,/still\.webp$/);
  const finish=[...app.timers.keys()][0];
  app.timers.delete(finish);
  finish();
  assert.ok(app.splash.classList.contains('leaving'));
  assert.deepEqual([...app.timers.values()],[280]);
  const close=[...app.timers.keys()][0];
  close();close();
  assert.equal(app.finished,1);
  assert.equal(app.timers.size,0);
  assert.equal(app.splash.isConnected,false);
 }finally{app.w.close();}
});

test('заставка — отключение действует до загрузки ресурсов, ручной просмотр не меняет выбор',()=>{
 const dom=new JSDOM('<dialog id="preferences" open></dialog>',{url:'https://wails.localhost/',runScripts:'outside-only'});
 const {window:w}=dom;
 try{
  const key='stroka.disable-startup-preview';
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  w.HTMLDialogElement.prototype.close=function(){this.open=false;};
  w.localStorage.setItem(key,'true');
  w.runtime={EventsEmit:()=>assert.fail('повторный показ нативного окна')};
  let images=0;
  w.Image=class extends w.Image{constructor(){super();images++;}};
  w.eval(early);
  assert.equal(images,0);
  assert.equal(w.document.getElementById('startup-splash'),null);
  for(const keyName of ['Escape','Enter',' ']){
   for(let i=0;i<2;i++)w.dispatchEvent(new w.Event('stroka:preview-startup'));
   const dialog=w.document.querySelector('dialog#startup-splash[open]');
   assert.ok(dialog);
   assert.equal(w.document.querySelectorAll('#startup-splash').length,1);
   assert.match(dialog.firstChild.src,/animated\.webp$/);
   const event=new w.KeyboardEvent('keydown',{key:keyName,bubbles:true,cancelable:true});
   dialog.dispatchEvent(event);
   assert.equal(event.defaultPrevented,true);
   assert.equal(dialog.isConnected,false);
   assert.ok(w.document.getElementById('preferences').open);
   assert.equal(w.localStorage.getItem(key),'true');
  }
 }finally{w.close();}
});

test('заставка — пропуск до готовности, ошибка ресурса и ограничение движения',()=>{
 for(const mode of ['click','error','timeout','reduce']){
  const app=start(mode==='reduce');
  try{
   if(mode==='click')app.image.click();
   if(mode==='error')app.image.onerror();
   if(mode==='timeout')[...app.timers.keys()][0]();
   if(mode==='reduce')assert.match(app.image.src,/still\.webp$/);
   assert.equal(app.splash.isConnected,true);
   app.ready();
   assert.equal(app.splash.isConnected,false);
   assert.equal(app.finished,1);
   assert.equal(app.timers.size,0);
  }finally{app.w.close();}
 }
});
