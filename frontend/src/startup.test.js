import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';

const early=readFileSync(new URL('../public/startup.js',import.meta.url),'utf8');
const key='stroka.disable-startup-preview';
const tick=()=>new Promise(resolve=>setImmediate(resolve));

function start(t,{reduced=false,disabled=false,fetch,play}={}){
 const dom=new JSDOM('<div id="app"></div><dialog id="preferences" open></dialog>',
  {url:'https://wails.localhost/',runScripts:'outside-only'});
 const {window:w}=dom;
 t.after(()=>w.close());
 const timers=new Map(),plays=[],revoked=[],requests=[];
 let finished=0,shown=0,paused=0,loads=0;
 w.setTimeout=(fn,delay)=>{const fire=()=>fn();timers.set(fire,delay);return fire;};
 w.clearTimeout=fn=>timers.delete(fn);
 w.matchMedia=()=>({matches:reduced});
 w.runtime={EventsEmit(name){
  assert.equal(name,'startup:splash');
  assert.ok(w.document.getElementById('startup-splash'));
  shown++;
 }};
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
 w.HTMLDialogElement.prototype.close=function(){this.open=false;};
 w.HTMLMediaElement.prototype.play=function(){plays.push(this.muted);return play?.(this);};
 w.HTMLMediaElement.prototype.pause=()=>paused++;
 w.HTMLMediaElement.prototype.load=()=>loads++;
 w.URL.createObjectURL=()=> 'blob:local-film';
 w.URL.revokeObjectURL=url=>revoked.push(url);
 w.fetch=async(path,{signal})=>{
  requests.push({path,signal});
  return fetch?fetch():{ok:true,arrayBuffer:async()=>new w.ArrayBuffer(42)};
 };
 if(disabled)w.localStorage.setItem(key,'true');
 w.eval(early);
 const splash=w.document.getElementById('startup-splash');
 splash?.addEventListener('finished',()=>finished++);
 return {w,splash,plays,requests,revoked,timers,ready:()=>splash.dispatchEvent(new w.Event('ready')),
  get video(){return w.document.querySelector('#startup-splash video');},
  get finished(){return finished;},get shown(){return shown;},get paused(){return paused;},get loads(){return loads;},
  runTimer(ms){
   assert.deepEqual([...timers.values()],[ms]);
   const callback=[...timers.keys()][0];
   timers.delete(callback);
   callback();
  }};
}

test('заставка — конец определяет видео, после перехода один раз запускается обучение',async t=>{
 const app=start(t);
 app.ready();
 await tick();
 assert.equal(app.shown,1);
 assert.equal(app.requests[0].path,'/startup/stroka.webm');
 assert.deepEqual(app.plays,[false]);
 const video=app.video;
 assert.equal(video.src,'blob:local-film');
 assert.ok(video.playsInline);
 // За десять секунд ни старый четырёхсекундный таймер, ни защита
 // от зависания не должны прерывать воспроизведение.
 for(let i=0;i<10;i++){
  const prev=[...app.timers.keys()][0];
  video.dispatchEvent(new app.w.Event('timeupdate'));
  assert.ok(!app.timers.has(prev));
  assert.deepEqual([...app.timers.values()],[5000]);
  assert.equal(app.finished,0);
 }
 video.dispatchEvent(new app.w.Event('ended'));
 assert.ok(app.splash.classList.contains('leaving'));
 app.runTimer(280);
 video.dispatchEvent(new app.w.Event('ended'));
 assert.equal(app.finished,1);
 assert.equal(app.timers.size,0);
 assert.equal(app.splash.isConnected,false);
 assert.equal(video.hasAttribute('src'),false);
 assert.deepEqual(app.revoked,['blob:local-film']);
});

test('заставка — пропуск до готовности немедленно останавливает звук и освобождает декодер',async t=>{
 const app=start(t);
 await tick();
 app.splash.click();
 assert.equal(app.paused,1);
 assert.equal(app.loads,1);
 assert.deepEqual(app.revoked,['blob:local-film']);
 assert.equal(app.splash.isConnected,true);
 app.ready();
 assert.equal(app.finished,1);
 assert.equal(app.timers.size,0);
 assert.equal(app.loads,1);
});

test('заставка — поздний ответ после нажатия Esc не включает видео',async t=>{
 const pending=Promise.withResolvers();
 const app=start(t,{fetch:()=>pending.promise});
 app.w.dispatchEvent(new app.w.KeyboardEvent('keydown',{key:'Escape'}));
 assert.equal(app.requests[0].signal.aborted,true);
 app.ready();
 pending.resolve({ok:true,arrayBuffer:async()=>new app.w.ArrayBuffer(42)});
 await tick();
 assert.deepEqual(app.plays,[]);
 assert.equal(app.finished,1);
 assert.equal(app.timers.size,0);
});

test('заставка — отключение действует до запроса, ручной просмотр не меняет выбор',async t=>{
 const app=start(t,{disabled:true,reduced:true});
 const {w}=app;
 assert.equal(app.splash,null);
 assert.equal(app.requests.length,0);
 for(const keyName of ['Escape','Enter',' ']){
  for(let i=0;i<2;i++)w.dispatchEvent(new w.Event('stroka:preview-startup'));
  await tick();
  const dialog=w.document.querySelector('dialog#startup-splash[open]');
  assert.ok(dialog);
  assert.equal(w.document.querySelectorAll('#startup-splash').length,1);
  assert.ok(app.video);
  const event=new w.KeyboardEvent('keydown',{key:keyName,bubbles:true,cancelable:true});
  dialog.dispatchEvent(event);
  assert.equal(event.defaultPrevented,true);
  assert.equal(dialog.isConnected,false);
  assert.ok(w.document.getElementById('preferences').open);
  assert.equal(w.localStorage.getItem(key),'true');
 }
 assert.equal(app.shown,0);
 assert.equal(app.paused,3);
 assert.equal(app.revoked.length,3);
});

test('заставка — ограничение движения обходится без загрузки ролика',t=>{
 const app=start(t,{reduced:true});
 assert.match(app.splash.querySelector('img').src,/still\.webp$/);
 assert.equal(app.requests.length,0);
 app.ready();
 assert.equal(app.finished,1);
 assert.equal(app.timers.size,0);
});

test('заставка — если WebView запрещает автозапуск со звуком, повторяем без звука',async t=>{
 const app=start(t,{play:async video=>{
  if(!video.muted)throw new DOMException('autoplay','NotAllowedError');
 }});
 await tick();
 assert.deepEqual(app.plays,[false,true]);
 app.video.dispatchEvent(new app.w.Event('ended'));
 assert.equal(app.splash.isConnected,true);
 app.ready();
 assert.equal(app.finished,1);
});

test('заставка — ошибка загрузки, неподдерживаемый кодек и зависание дают статичный кадр',async t=>{
 for(const mode of ['fetch','codec','error','timeout']){
  const app=start(t,{
   fetch:mode==='fetch'?()=>({ok:false}):null,
   play:async()=>{if(mode==='codec')throw new DOMException('codec','NotSupportedError');},
  });
  await tick();
  if(mode==='error')app.video.dispatchEvent(new app.w.Event('error'));
  if(mode==='timeout')app.runTimer(5000);
  assert.match(app.splash.querySelector('img').src,/still\.webp$/);
  assert.equal(app.video,null);
  assert.equal(app.revoked.length,mode==='fetch'?0:1);
  app.runTimer(1500);
  assert.equal(app.splash.isConnected,true);
  app.ready();
  assert.equal(app.finished,1);
  assert.equal(app.timers.size,0);
 }
});

test('заставка — MediaSource получает все данные один раз, пропуск отменяет поздние события',async t=>{
 for(const skip of ['never','before-open','before-end','decode-error']){
  const app=start(t);
  const {w}=app;
  const buffer=new w.EventTarget();
  let source,appended=0,ended=0;
  buffer.appendBuffer=bytes=>{
   assert.equal(bytes.byteLength,42);
   appended++;
  };
  w.MediaSource=class extends w.EventTarget{
   static isTypeSupported(type){return type==='video/webm; codecs="vp9,opus"';}
   constructor(){super();source=this;this.readyState='open';}
   addSourceBuffer(type){assert.ok(w.MediaSource.isTypeSupported(type));return buffer;}
   endOfStream(){ended++;}
  };
  await tick();
  app.ready();
  if(skip==='before-open')app.splash.click();
  source.dispatchEvent(new w.Event('sourceopen'));
  source.dispatchEvent(new w.Event('sourceopen'));
  assert.equal(appended,skip==='before-open'?0:1);
  if(skip==='before-end')app.splash.click();
  if(skip==='decode-error')buffer.dispatchEvent(new w.Event('error'));
  buffer.dispatchEvent(new w.Event('updateend'));
  assert.equal(ended,skip==='never'?1:0);
  if(skip==='never')app.video.dispatchEvent(new w.Event('ended'));
  if(skip==='decode-error')app.runTimer(1500);
  if(skip==='never'||skip==='decode-error')app.runTimer(280);
  assert.equal(app.finished,1);
  assert.deepEqual(app.revoked,['blob:local-film']);
 }
});
