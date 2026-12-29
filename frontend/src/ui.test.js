import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

test('режимы, предпросмотр, сохранение и отмена закрытия вкладки', async () => {
 const html = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
 const script = html.match(/src="([^"]+\.js)"/)[1];
 const dom = new JSDOM('<div id="app"></div>', { pretendToBeVisual: true, runScripts: 'outside-only', url: 'http://localhost' });
 const { window } = dom;
 let writes = 0;
 window.go = { desktop: { Commands: {
  Save: async (path, text) => { writes++; return { path: path || '/tmp/test.md', text }; },
  Open: async () => null, Quit: async () => {},
 } } };
 window.runtime = { EventsOn(name,callback) { if(name === 'command') window.nativeCommand = callback; }, EventsOff() {} };
 window.HTMLDialogElement.prototype.showModal = function() { this.setAttribute('open', ''); };
 window.HTMLDialogElement.prototype.close = function() { this.removeAttribute('open'); };
 window.ResizeObserver = class { observe() {} disconnect() {} };
 // В браузере сборка загружается как строгий ES-модуль. Иначе функции
 // внутри блоков затеняют внешние переменные после минификации.
 Object.defineProperty(window.navigator,'language',{value:'ru-RU',configurable:true});
 window.eval('(async function(){"use strict";' + readFileSync(new URL(`../dist${script}`, import.meta.url), 'utf8').replaceAll('import.meta','({url:document.URL})') + '\n})()');
 const doc = window.document;
 doc.querySelector('#startup-tour .tour-skip').click();
 const editor = doc.querySelector('#editor');
 for (const mode of ['edit', 'preview', 'split']) {
  doc.querySelector(`button[data-mode=${mode}]`).click();
  assert.equal(doc.querySelector('main').dataset.mode, mode);
  assert.equal(doc.querySelector(`button[data-mode=${mode}]`).getAttribute('aria-pressed'), 'true');
 }
 editor.value = '# Проверка\n\n**текст**';
 editor.dispatchEvent(new window.Event('input'));
 assert.match(doc.querySelector('#preview').innerHTML, /<strong>текст<\/strong>/);
 assert.equal(doc.querySelector('#state').textContent, 'Изменён');
 doc.querySelector('[data-command=closeTab]').click();
 assert.ok(doc.querySelector('#confirm').open);
 doc.querySelector('[data-answer=cancel]').click();
 await new Promise(resolve => setTimeout(resolve, 0));
 assert.equal(editor.value, '# Проверка\n\n**текст**');
 doc.querySelector('[data-command=save]').click();
 await new Promise(resolve => setTimeout(resolve, 0));
 assert.equal(writes, 1);
 assert.equal(doc.querySelector('#state').textContent, 'Сохранён');
 assert.equal(doc.querySelector('#state').dataset.hint, '/tmp/test.md');
 assert.equal(doc.querySelector('.document-bar'), null);
 dom.window.close();
});

const tick = () => new Promise(resolve => setTimeout(resolve, 0));
function setup(commands = {}, preferences = {}, beforeLoad, keepTour=false) {
 const html = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
 const script = html.match(/src="([^"]+\.js)"/)[1];
 const dom = new JSDOM('<div id="app"></div>', { pretendToBeVisual: true, runScripts: 'outside-only', url: 'http://localhost' });
 const { window } = dom;
 window.go = { desktop: { Commands: { Open: async () => null, Save: async (path,text) => ({path,text}), Quit: async () => {}, ...commands } } };
 window.runtime = { EventsOn(name,callback) { if(name === 'command') window.nativeCommand = callback; if(name==='workspace-search-results')window.searchProgress=callback; }, EventsOff() {} };
 window.HTMLDialogElement.prototype.showModal = function() { this.setAttribute('open', ''); };
 window.HTMLDialogElement.prototype.close = function() { this.removeAttribute('open'); };
 for (const [key,value] of Object.entries(preferences)) window.localStorage.setItem(key,value);
 beforeLoad?.(window);
 window.ResizeObserver = class { observe() {} disconnect() {} };
 // В браузере сборка загружается как строгий ES-модуль. Иначе функции
 // внутри блоков затеняют внешние переменные после минификации.
 Object.defineProperty(window.navigator,'language',{value:'ru-RU',configurable:true});
 window.eval('(async function(){"use strict";' + readFileSync(new URL(`../dist${script}`, import.meta.url), 'utf8').replaceAll('import.meta','({url:document.URL})') + '\n})()');
 const doc = window.document;
 if(!keepTour)doc.querySelector('#startup-tour .tour-skip')?.click();
 return { dom, window, doc, editor: doc.querySelector('#editor'), click: name => doc.querySelector(`[data-command=${name}]`).click() };
}

test('имя агента в подсказке значка, чате и уведомлении меняется сразу, пустая строка отличается от сброса',()=>{
 const {window,doc,click}=setup();
 const q=selector=>doc.querySelector(selector);
 const key='stroka.agent-name';
 const submit=()=>q('#agent-name-dialog button[type=submit]').click();
 function check(name,label,value){
  assert.equal(q('.agent-brand').textContent,name);
  assert.equal(q('.agent-joke').dataset.host,name);
  assert.equal(q('.agent-notice b').textContent,name+' ждёт подтверждения');
  assert.equal(q('#agents-toggle').dataset.hint,label+' (Ctrl+Shift+A) · Правая кнопка — выбрать агента');
  assert.equal(q('#agents-toggle').getAttribute('aria-label'),label);
  assert.equal(window.localStorage.getItem(key),value);
 }
 try{
  check('Петя','Агент Петя',null);
  click('agentName');
  assert.equal(q('#agent-name').value,'Петя');
  q('#agent-name').value='  <b>Pedro</b>  ';
  submit();
  check('<b>Pedro</b>','Агент <b>Pedro</b>','<b>Pedro</b>');
  assert.equal(q('.agent-brand b'),null);
  window.nativeCommand('agentName');
  assert.equal(q('#agent-name').value,'<b>Pedro</b>');
  q('.agent-name-default').click();
  q('.agent-name-cancel').click();
  check('<b>Pedro</b>','Агент <b>Pedro</b>','<b>Pedro</b>');
  click('agentName');
  q('#agent-name').value='  ';
  submit();
  check('Агент','Агент','');
  click('agentName');
  q('.agent-name-default').click();
  submit();
  check('Петя','Агент Петя',null);
  click('agentName');
  q('#agent-name').dispatchEvent(new window.Event('input'));
  submit();
  check('Петя','Агент Петя','Петя');
  window.localStorage.setItem(key,'Лев');
  window.dispatchEvent(new window.StorageEvent('storage',{key}));
  check('Лев','Агент Лев','Лев');
  window.localStorage.clear();
  window.dispatchEvent(new window.StorageEvent('storage'));
  check('Петя','Агент Петя',null);
 }finally{window.close();}
});

test('Отключить превью — общая отметка в двух меню и настройках, независимая от вводного ролика',async()=>{
 const key='stroka.disable-startup-preview',tour='stroka.hide-startup-tour';
 const name='disableStartupPreview',updates=[];
 const {window,doc,click}=setup({SetMenuChecks:async items=>updates.push(items.includes(name))},{[tour]:'true'});
 const q=selector=>doc.querySelector(selector);
 const item=q('nav [data-command=disableStartupPreview]');
 const check=async disabled=>{
  await tick();
  assert.equal(item.getAttribute('aria-pressed'),String(disabled));
  assert.equal(updates.at(-1),disabled);
  assert.equal(window.localStorage.getItem(key),disabled?'true':null);
  assert.equal(window.localStorage.getItem(tour),'true');
 };
 try{
  assert.equal(item.textContent,'Отключить превью');
  await check(false);
  click(name);await check(true);
  const next=setup({},{[key]:window.localStorage.getItem(key)},undefined,true);
  try{
   assert.equal(next.doc.querySelector('[data-command=disableStartupPreview]').getAttribute('aria-pressed'),'true');
   assert.ok(next.doc.querySelector('#startup-tour[open]'));
  }finally{next.window.close();}
  await window.nativeCommand(name);await check(false);
  await window.nativeCommand('preferences');
  q('#prefs-tab-preview').click();
  assert.equal(q('#prefs-preview').hidden,false);
  const box=q('#prefs-preview #prefs-disableStartupPreview');
  const motion=q('#prefs-allowStartupMotion');
  const motionKey='stroka.allow-startup-motion';
  assert.equal(motion.checked,false);
  motion.click();
  assert.equal(window.localStorage.getItem(motionKey),null);
  q('.prefs-apply').click();await check(false);
  assert.equal(window.localStorage.getItem(motionKey),'true');
  assert.equal(box.checked,false);
  box.click();await check(false);
  assert.equal(motion.disabled,true);
  q('.prefs-apply').click();await check(true);
  let plays=0;
  window.addEventListener('stroka:preview-startup',()=>plays++);
  q('#prefs-play-preview').click();
  assert.equal(plays,1);
  assert.equal(box.checked,true);
  await check(true);
  const splash=doc.createElement('dialog');
  splash.id='startup-splash';
  doc.body.append(splash);
  q('#preferences').dispatchEvent(new window.Event('cancel',{cancelable:true}));
  assert.ok(q('#preferences').open);
  splash.remove();
  box.click();
  assert.equal(motion.disabled,false);
  motion.click();q('.prefs-cancel').click();await check(true);
  assert.equal(window.localStorage.getItem(motionKey),'true');
  window.localStorage.removeItem(key);
  window.dispatchEvent(new window.StorageEvent('storage',{key}));
  await check(false);
 }finally{window.close();}
});

test('вводный ролик можно скрыть при запуске и один раз воспроизвести без изменения выбора',()=>{
 const key='stroka.hide-startup-tour';
 const first=setup({}, {},undefined,true);
 try{
  const box=first.doc.querySelector('#startup-tour input');
  assert.equal(box.checked,false);
  box.click();
  assert.equal(first.window.localStorage.getItem(key),'true');
  box.click();
  assert.equal(first.window.localStorage.getItem(key),null);
  box.click();
  first.doc.querySelector('.tour-skip').click();
  assert.equal(first.window.localStorage.getItem(key),'true');
 }finally{first.window.close();}
 const {window,doc,click}=setup({},{[key]:true,'stroka.agent-name':''},undefined,true);
 try{
  assert.equal(doc.querySelector('#startup-tour'),null);
  assert.equal(doc.querySelector('.agent-brand').textContent,'Агент');
  window.nativeCommand('showTour');
  assert.equal(doc.querySelector('#startup-tour input'),null);
  const old=doc.querySelector('#startup-tour img');
  doc.querySelector('.tour-skip').click();
  click('showTour');
  assert.notEqual(doc.querySelector('#startup-tour img').src,old.src);
  const steps=[];
  const defer=window.setTimeout;
  window.setTimeout=(fn,ms,...args)=>ms>10000?steps.push(fn):defer(fn,ms,...args);
  old.onload();
  assert.equal(steps.length,0);
  for(const part of ['space','agent','git']){
   const image=doc.querySelector('#startup-tour img');
   assert.ok(image.src.includes('/tour/ru-'+part+'.gif'));
   image.onload();
   assert.equal(steps.length,1);
   steps.shift()();
  }
  assert.equal(doc.querySelector('#startup-tour'),null);
  assert.equal(window.localStorage.getItem(key),'true');
 }finally{window.close();}
});

test('ссылки Markdown открывают браузер или вкладку, повторный переход сохраняет правки и историю',async()=>{
 const urls=[],reads=[],sessions=[],scrolls=[];
 const first={path:'/docs/src/index.md',text:'[**Веб**](https://example.test/page.md?a=1&b=2#h)\n\n[Далее][next]\n\n[next]: ../раздел%201.MD#установка\n\n[Сюда](#начало-1)\n\n# Начало\n\n## Начало'};
 const second={path:'/docs/раздел 1.MD',text:'## Установка\n\n[Назад](src/index.md)'};
 const {dom,doc,editor,window,click}=setup({
  RestoreSession:async()=>({documents:[first]}),
  OpenPath:async path=>{reads.push(path);return second;},
  RememberSession:async(paths,active)=>sessions.push([paths.join(','),active]),
 });
 window.runtime.BrowserOpenURL=url=>urls.push(url);
 window.HTMLElement.prototype.scrollIntoView=function(){if(this.matches('h1,h2'))scrolls.push(this);};
 const follow=async selector=>{
  const event=new window.MouseEvent('click',{bubbles:true,cancelable:true});
  doc.querySelector('#preview '+selector).dispatchEvent(event);
  assert.ok(event.defaultPrevented);await tick();
 };
 try{
  await tick();assert.deepEqual(urls,[]);assert.deepEqual(reads,[]);
  await follow('strong');assert.deepEqual(urls,['https://example.test/page.md?a=1&b=2#h']);
  await follow('a[href^="#"]');assert.equal(scrolls.at(-1),doc.querySelector('#preview h2'));
  await follow('a[href^=".."]');
  assert.deepEqual(reads,[second.path]);assert.equal(editor.value,second.text);
  assert.equal(scrolls.at(-1).textContent,'Установка');
  assert.deepEqual(sessions.at(-1),[first.path+','+second.path,second.path]);
  editor.value+='\n\nЧерновик';editor.dispatchEvent(new window.Event('input'));
  await follow('a');assert.equal(editor.value,first.text);
  click('preview');await follow('a[href^=".."]');
  assert.match(editor.value,/Черновик/);assert.deepEqual(reads,[second.path]);
  assert.equal(doc.querySelectorAll('#tabs [role=tab]').length,2);
  click('undo');assert.equal(editor.value,second.text);
 }finally{dom.window.close();}
});

test('ссылки Markdown внутри пространства используют проверку пути и оставляют вкладку при ошибке',async()=>{
 const calls=[],urls=[];
 const {dom,doc,window,editor,click}=setup({
  WorkspaceLast:async()=>'/ws',WorkspaceOpen:async root=>({root,plain:true,nodes:[]}),
  RestoreWorkspaceSession:async()=>({documents:[{path:'/ws/docs/readme.md',text:'[Нет](missing.md) [Код](bad.sh) [Сайт](http://example.test/) [Открыть](../ok.markdown)'}]}),
  WorkspaceOpenFile:async(rel,text)=>{calls.push([rel,text]);if(rel!=='ok.markdown')throw Error('Файл недоступен');return {path:'/ws/ok.markdown',text:'Открыт'};},
 });
 window.runtime.BrowserOpenURL=url=>urls.push(url);
 try{
  await tick();click('preview');
  const links=doc.querySelectorAll('#preview a');
  links[0].click();await tick();assert.match(doc.querySelector('#status').textContent,/Файл недоступен/);
  links[1].click();await tick();assert.equal(doc.querySelectorAll('#tabs [role=tab]').length,1);
  links[2].click();await tick();assert.deepEqual(urls,['http://example.test/']);
  links[3].click();await tick();assert.equal(editor.value,'Открыт');
  assert.deepEqual(calls,[['docs/missing.md',false],['ok.markdown',false]]);
  assert.equal(doc.querySelector('main').dataset.mode,'preview');
  assert.equal(doc.querySelectorAll('#tabs [role=tab]').length,2);
 }finally{dom.window.close();}
});

test('новые вкладки сохраняют независимый текст, повторное открытие активирует вкладку', async () => {
 let opened = { path: '/tmp/one.md', text: '# Один' };
 const remembered = [], writes = [];
 const {dom,window,doc,editor,click} = setup({
  Open: async () => opened,
  Remember: async path => remembered.push(path),
  Save: async (path,text) => { writes.push({path,text}); return {path,text}; },
 });
 click('open'); await tick();
 assert.equal(doc.querySelectorAll('[role=tab]').length,2);
 editor.value = '# Несохранённый'; editor.dispatchEvent(new window.Event('input'));
 opened = {path:'/tmp/two.md',text:'# Два'};
 click('open'); await tick();
 assert.equal(doc.querySelectorAll('[role=tab]').length,3);
 assert.equal(editor.value,'# Два');
 assert.equal(doc.querySelector('#confirm').open,false);
 doc.querySelectorAll('[role=tab]')[1].click(); await tick();
 assert.equal(editor.value,'# Несохранённый');
 assert.equal(doc.querySelector('#state').textContent,'Изменён');
 opened = {path:'/tmp/one.md',text:'Устаревший текст'};
 click('open'); await tick();
 assert.equal(doc.querySelectorAll('[role=tab]').length,3);
 assert.equal(editor.value,'# Несохранённый');
 click('save'); await tick();
 assert.deepEqual(writes,[{path:'/tmp/one.md',text:'# Несохранённый'}]);
 assert.equal(remembered.at(-1),'/tmp/one.md');
 click('new'); await tick();
 assert.equal(doc.querySelectorAll('[role=tab]').length,4);
 assert.equal(editor.value,'');
 click('closeTab'); await tick();
 assert.equal(doc.querySelectorAll('[role=tab]').length,3);
 dom.window.close();
});

test('восстановление последнего файла, отсутствие и ошибка восстановления', async () => {
 for (const restore of [async () => ({path:'/tmp/last.md',text:'# Последний'}), async () => null, async () => { throw new Error('файл удалён'); }]) {
  const {dom,doc,editor} = setup({Restore:restore});
  assert.equal(editor.readOnly,true);
  await tick();
  assert.equal(editor.readOnly,false);
  assert.equal(doc.querySelectorAll('[role=tab]').length,1);
  if(doc.querySelector('#state').dataset.hint === '/tmp/last.md') assert.equal(editor.value,'# Последний');
  else assert.match(editor.value,/Добро пожаловать/);
  dom.window.close();
 }
});

test('выход проверяет все вкладки, отмена и ошибка сохранения сохраняют документы', async () => {
 let quits = 0, count = 0, fail = true;
 const {dom,window,doc,editor,click} = setup({
  Open:async () => ({path:`/tmp/${++count}.md`,text:'Исходный'}),
  Save:async (path,text) => { if(fail) throw new Error('нет доступа'); return {path,text}; },
  Quit:async () => { quits++; },
 });
 for(let i=0;i<2;i++) { click('open'); await tick(); editor.value=`Правка ${i}`; editor.dispatchEvent(new window.Event('input')); }
 click('close');
 assert.equal(editor.value,'Правка 0');
 doc.querySelector('[data-answer=discard]').click(); await tick();
 assert.equal(editor.value,'Правка 1');
 doc.querySelector('[data-answer=cancel]').click(); await tick();
 assert.equal(quits,0);
 assert.equal(doc.querySelectorAll('[role=tab]').length,3);
 click('closeTab'); doc.querySelector('[data-answer=save]').click(); await tick();
 assert.equal(doc.querySelectorAll('[role=tab]').length,3);
 assert.match(doc.querySelector('#status').textContent,/нет доступа/);
 fail=false;
 click('close'); doc.querySelector('[data-answer=save]').click(); await tick();
 doc.querySelector('[data-answer=save]').click(); await tick();
 assert.equal(quits,1);
 dom.window.close();
});

test('отмена открытия и сохранения, закрытие фоновой вкладки и последней вкладки', async () => {
 let opened = {path:'/tmp/one.md',text:'Первый'}, cancelSave = true;
 const remembered = [];
 const {dom,window,doc,editor,click} = setup({
  Open:async () => opened,
  Save:async (path,text,saveAs,occupied) => { assert.ok(occupied.includes('/tmp/two.md')); return cancelSave ? null : {path,text}; },
  Remember:async path => remembered.push(path),
 });
 click('open'); await tick();
 editor.value='Правка'; editor.dispatchEvent(new window.Event('input'));
 opened = null; click('open'); await tick();
 assert.equal(editor.value,'Правка');
 opened = {path:'/tmp/two.md',text:'Второй'}; click('open'); await tick();
 const before = remembered.at(-1);
 // Фоновый документ становится видимым только для подтверждения его изменений.
 doc.querySelectorAll('.tab-close')[1].click();
 doc.querySelector('[data-answer=save]').click(); await tick();
 assert.equal(doc.querySelectorAll('[role=tab]').length,3);
 assert.equal(doc.querySelector('#confirm').open,false);
 doc.querySelectorAll('[role=tab]')[2].click(); await tick();
 doc.querySelectorAll('.tab-close')[1].click();
 doc.querySelector('[data-answer=cancel]').click(); await tick();
 assert.equal(editor.value,'Второй');
 assert.equal(remembered.at(-1),before);
 doc.querySelectorAll('.tab-close')[1].click();
 doc.querySelector('[data-answer=discard]').click(); await tick();
 assert.equal(editor.value,'Второй');
 assert.equal(doc.querySelectorAll('[role=tab]').length,2);
 click('closeTab'); await tick(); click('closeTab'); await tick();
 assert.equal(doc.querySelectorAll('[role=tab]').length,1);
 assert.equal(editor.value,'');
 dom.window.close();
});

test('восстановление блокирует команды, ошибка памяти не отменяет открытие', async () => {
 let restore, opens=0;
 const {dom,doc,editor,click} = setup({
  Restore: () => new Promise(resolve => { restore=resolve; }),
  Open:async () => { opens++; return {path:'/tmp/note.md',text:'Заметка'}; },
  Remember:async () => { throw new Error('нет доступа к настройке'); },
 });
 click('new'); click('open');
 assert.equal(opens,0);
 assert.equal(doc.querySelectorAll('[role=tab]').length,1);
 restore(null); await tick(); click('open'); await tick();
 assert.equal(editor.value,'Заметка');
 assert.equal(doc.querySelectorAll('[role=tab]').length,2);
 assert.match(doc.querySelector('#status').textContent,/Не удалось запомнить/);
 assert.equal(editor.readOnly,false);
 dom.window.close();
});


test('цветовые схемы восстанавливаются и не меняют несохранённый документ', () => {
 const {dom,window,doc,editor} = setup({}, {'stroka.theme':'amethyst'});
 assert.equal(doc.documentElement.dataset.theme,'amethyst');
 const picker = doc.querySelector('details#theme');
 const choose=id=>{
  picker.querySelector('summary').click();
  picker.querySelector(`[data-command="theme:${id}"]`).click();
  assert.equal(picker.open,false);
  assert.equal(picker.querySelector('[aria-pressed=true]').dataset.command,'theme:'+id);
 };
 editor.value = 'Несохранённый текст'; editor.dispatchEvent(new window.Event('input'));
 for (const theme of ['graphite','light','ocean','amethyst','indigo']) {
  choose(theme);
  assert.equal(doc.documentElement.dataset.theme,theme);
  assert.equal(window.localStorage.getItem('stroka.theme'),theme);
  assert.equal(editor.value,'Несохранённый текст');
  assert.equal(doc.querySelector('#state').textContent,'Изменён');
 }
 // Запрет записи настройки не отменяет переключение темы.
 window.Storage.prototype.setItem = () => { throw new Error('нет доступа'); };
 choose('ocean');
 assert.equal(doc.documentElement.dataset.theme,'ocean');
 dom.window.close();
 const invalid = setup({}, {'stroka.theme':'unknown','stroka.split':'broken'});
 assert.equal(invalid.doc.documentElement.dataset.theme,'ocean');
 assert.equal(invalid.doc.querySelector('#splitter').getAttribute('aria-valuenow'),'50');
 invalid.dom.window.close();
});

test('меню цветовых схем показывает образцы, синхронизирует выбор и закрывается без изменений',async()=>{
 let checks;
 const {dom,doc,window,editor}=setup({SetMenuChecks:async items=>{checks=items;}},{'stroka.theme':'light'});
 try{
  await tick();
  const menu=doc.querySelector('#theme'),summary=menu.querySelector('summary');
  const items=[...menu.querySelectorAll('.menu button')];
  const key=key=>doc.activeElement.dispatchEvent(new window.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
  const names=items.map(item=>item.textContent);
  assert.equal(names.length,19);
  assert.deepEqual(names.slice(0,3),['Графит','Светлая','Океан']);
  assert.deepEqual(names,[...doc.querySelectorAll('nav .theme-options button')].map(item=>item.textContent));
  assert.ok(items.every(item=>item.dataset.command==='theme:'+item.querySelector('.theme-sample').dataset.theme));
  assert.equal(summary.textContent,'Светлая');
  assert.ok(checks.includes('theme:light'));
  summary.focus();key('ArrowDown');
  assert.ok(menu.open);
  assert.equal(doc.activeElement,items[1]);
  key('End');assert.equal(doc.activeElement,items.at(-1));
  key('ArrowDown');assert.equal(doc.activeElement,items[0]);
  key('ArrowUp');assert.equal(doc.activeElement,items.at(-1));
  key('Home');assert.equal(doc.activeElement,items[0]);
  key('Escape');
  assert.equal(menu.open,false);
  assert.equal(doc.activeElement,summary);
  assert.equal(doc.documentElement.dataset.theme,'light');
  summary.click();items[0].click();await tick();
  assert.equal(doc.activeElement,summary);
  assert.equal(summary.textContent,'Графит');
  assert.ok(checks.includes('theme:graphite')&&!checks.includes('theme:light'));
  await window.nativeCommand('theme:light');
  assert.equal(summary.textContent,'Светлая');
  assert.equal(menu.querySelector('[aria-pressed=true]'),items[1]);
  const group=doc.querySelector('#markdown-tools details');
  group.querySelector('summary').click();
  summary.dispatchEvent(new window.MouseEvent('mouseenter'));
  assert.ok(menu.open&&!group.open);
  editor.click();assert.equal(menu.open,false);
  assert.equal(window.localStorage.getItem('stroka.theme'),'light');
 }finally{dom.window.close();}
});

test('разделитель: перетаскивание, границы, отмена, клавиатура и режимы', () => {
 const {dom,window,doc,editor} = setup({}, {'stroka.split':'65'});
 const divider=doc.querySelector('#splitter'), main=doc.querySelector('main');
 let captured=null;
 divider.setPointerCapture = id => { captured=id; };
 divider.hasPointerCapture = id => captured===id;
 divider.releasePointerCapture = () => { captured=null; };
 main.getBoundingClientRect = () => ({left:100,width:1000});
 divider.getBoundingClientRect = () => ({width:7});
 const pointer = (name,x,id=1,button=0) => {
  const event = new window.Event(name,{bubbles:true,cancelable:true});
  Object.assign(event,{clientX:x,pointerId:id,button}); divider.dispatchEvent(event);
 };
 assert.equal(divider.getAttribute('aria-valuenow'),'65');
 const text=editor.value;
 pointer('pointerdown',753.5);
 pointer('pointermove',400);
 assert.equal(divider.getAttribute('aria-valuenow'),'30');
 pointer('pointermove',10000,2);
 assert.equal(divider.getAttribute('aria-valuenow'),'30');
 pointer('pointermove',-200);
 assert.equal(divider.getAttribute('aria-valuenow'),'20');
 pointer('pointermove',5000);
 assert.equal(divider.getAttribute('aria-valuenow'),'80');
 pointer('pointercancel',5000);
 assert.equal(main.classList.contains('resizing'),false);
 assert.equal(captured,null);
 pointer('pointermove',500);
 assert.equal(divider.getAttribute('aria-valuenow'),'80');
 divider.dispatchEvent(new window.KeyboardEvent('keydown',{key:'ArrowLeft',shiftKey:true,bubbles:true}));
 assert.equal(divider.getAttribute('aria-valuenow'),'70');
 assert.equal(window.localStorage.getItem('stroka.split'),'70');
 for (const mode of ['edit','preview','split']) {
  doc.querySelector(`button[data-mode=${mode}]`).click();
  assert.equal(divider.hidden,mode!=='split');
  assert.equal(divider.getAttribute('aria-valuenow'),'70');
 }
 divider.dispatchEvent(new window.MouseEvent('dblclick'));
 assert.equal(divider.getAttribute('aria-valuenow'),'50');
 assert.equal(editor.value,text);
 dom.window.close();
});

test('подсветка обновляется при вводе и переключении вкладок, синхронизирует прокрутку', async () => {
 const {dom,window,doc,editor,click}=setup({Open:async()=>({path:'/tmp/highlight.md',text:'# Другой\n\n```js\n1 < 2\n```'})});
 const layer=doc.querySelector('#highlight'), content=doc.querySelector('#highlight-content');
 editor.value='# Мой текст\n\n**выделение**';editor.dispatchEvent(new window.Event('input'));
 assert.equal(content.textContent,editor.value+'\n');
 assert.ok(content.querySelector('.syntax-heading'));
 assert.ok(content.querySelector('.syntax-strong'));
 editor.setSelectionRange(3,8);
 doc.querySelector('#theme [data-command="theme:amethyst"]').click();
 assert.equal(editor.selectionStart,3);assert.equal(editor.selectionEnd,8);
 click('open');await tick();
 assert.equal(content.textContent,editor.value+'\n');
 assert.ok(content.querySelector('.syntax-code'));
 doc.querySelector('[role=tab]').click();await tick();
 assert.equal(editor.value,'# Мой текст\n\n**выделение**');
 assert.equal(content.textContent,editor.value+'\n');
 editor.scrollTop=90;editor.scrollLeft=20;editor.dispatchEvent(new window.Event('scroll'));
 assert.equal(layer.scrollTop,90);assert.equal(layer.scrollLeft,20);
 assert.equal(layer.getAttribute('aria-hidden'),'true');
 dom.window.close();
});

test('верхние меню применяют разметку, блокируются в просмотре; ярлык восстанавливает прежнее закрытое состояние',()=>{
 const {dom,doc,editor,window}=setup({}, {'stroka.navigation-collapsed':'true'});
 assert.equal(doc.querySelector('[data-panel=navigation]').getAttribute('aria-expanded'),'false');
 doc.querySelector('[data-panel=navigation]').click();
 assert.equal(doc.querySelectorAll('#markdown-tools details').length,5);
 assert.deepEqual([...doc.querySelectorAll('header img')].map(img=>img.closest('.sheet-launch')?.getAttribute('aria-label')),['K8s','Redis','SSH','Bash','PostgreSQL','ScyllaDB','ClickHouse']);
 editor.value='первая\nвторая';editor.setSelectionRange(9,9);
 doc.querySelector('[data-component=h2]').click();
 assert.equal(editor.value,'первая\n## вторая');
 editor.setSelectionRange(0,6);doc.querySelector('[data-component=bold]').click();
 assert.equal(editor.value,'**первая**\n## вторая');
 doc.querySelector('[data-component=bold]').click();
 assert.equal(editor.value,'первая\n## вторая');
 doc.querySelector('button[data-mode=preview]').click();
 assert.ok(doc.querySelector('[data-component=bold]').disabled);
 assert.ok(!doc.querySelector('#navigation').hidden);
 assert.ok(!doc.querySelector('#minimap').hidden);
 doc.querySelector('button[data-mode=edit]').click();assert.ok(!doc.querySelector('[data-component=bold]').disabled);
 assert.equal(window.localStorage.getItem('stroka.active-panel'),'navigation');
 dom.window.close();
});
test('хоткеи с русской раскладкой сохраняют один раз, масштаб ограничен и не меняет исходник',async()=>{
 let writes=0;
 const {dom,doc,editor,window}=setup({Save:async(path,text,saveAs)=>{writes++;return {path:'/tmp/key.md',text};}}, {'stroka.zoom':'120','stroka.theme':'ivory'});
 const source=editor.value;
 const key=(key,code,extra={})=>doc.dispatchEvent(new window.KeyboardEvent('keydown',{key,code,ctrlKey:true,bubbles:true,cancelable:true,...extra}));
 key('ы','KeyS');await tick();assert.equal(writes,1);
 key('ы','KeyS',{repeat:true});await tick();assert.equal(writes,1);
 assert.equal(doc.documentElement.dataset.theme,'ivory');
 assert.equal(doc.querySelector('#zoom').textContent,'120%');
 const wheel=new window.WheelEvent('wheel',{ctrlKey:true,deltaY:-100,cancelable:true,bubbles:true});editor.dispatchEvent(wheel);assert.ok(wheel.defaultPrevented);
 assert.equal(doc.querySelector('#zoom').textContent,'130%');
 for(let i=0;i<20;i++) key('+','Equal');
 assert.equal(doc.querySelector('#zoom').textContent,'200%');
 key('0','Digit0');assert.equal(doc.querySelector('#zoom').textContent,'100%');
 assert.equal(editor.value,source);
 key('n','KeyN');await tick();assert.equal(doc.querySelectorAll('[role=tab]').length,2);
 key('Tab','Tab',{shiftKey:true});await tick();assert.equal(editor.value,source);
 dom.window.close();
});
test('поиск обходит исходник циклически, замена меняет одно совпадение',()=>{
 const {dom,doc,editor,click}=setup();editor.value='один два один';editor.setSelectionRange(0,0);
 click('replace');doc.querySelector('#search-text').value='один';doc.querySelector('#search-next').click();
 assert.equal(editor.selectionStart,0);assert.equal(editor.selectionEnd,4);
 doc.querySelector('#replace-text').value='три';doc.querySelector('#replace-one').click();
 assert.equal(editor.value,'три два один');assert.equal(editor.selectionStart,8);
 doc.querySelector('#search-next').click();assert.equal(editor.selectionStart,8);
 doc.querySelector('#search-close').click();assert.ok(!doc.querySelector('#search').open);
 dom.window.close();
});


test('Shift-навигация без зацикливания, ввода и открытого диалога', async () => {
 const {dom,window,doc,editor} = setup();
 const key = (target, key, code, extra={}) => {
  const event = new window.KeyboardEvent('keydown',{key,code,shiftKey:true,bubbles:true,cancelable:true,...extra});
  target.dispatchEvent(event); return event.defaultPrevented;
 };
 const selected = () => doc.querySelector('[aria-selected=true]').dataset.tab;
 const first = selected();
 assert.equal(key(doc.body,'T','KeyT',{ctrlKey:true}),true); await tick();
 const second = selected(); assert.notEqual(first,second);
 key(doc.body,'ArrowLeft','ArrowLeft'); await tick(); assert.equal(selected(),first);
 key(doc.body,'ArrowLeft','ArrowLeft'); await tick(); assert.equal(selected(),first);
 key(doc.body,'ArrowRight','ArrowRight'); await tick(); assert.equal(selected(),second);
 key(doc.body,'ArrowRight','ArrowRight'); await tick(); assert.equal(selected(),second);
 assert.equal(key(editor,'T','KeyT'),false);
 assert.equal(key(editor,'T','KeyT',{ctrlKey:true,repeat:true}),true);
 assert.equal(doc.querySelectorAll('.tab').length,2);
 assert.equal(key(editor,'ArrowLeft','ArrowLeft'),false);
 assert.equal(key(doc.querySelector('#search-text'),'T','KeyT'),false);
 doc.querySelector('#about').showModal();
 assert.equal(key(doc.body,'T','KeyT'),false);
 assert.equal(doc.querySelectorAll('.tab').length,2);
 dom.window.close();
});

test('таблица в прокручиваемой области, умбра и открытие панели по ярлыку', () => {
 const {dom,window,doc,editor} = setup({}, {'stroka.theme':'umber','stroka.navigation-collapsed':'true'});
 assert.equal(doc.documentElement.dataset.theme,'umber');
 assert.equal(doc.querySelector('[data-panel=navigation]').getAttribute('aria-expanded'),'false');
 doc.querySelector('[data-panel=navigation]').click();
 assert.equal(window.localStorage.getItem('stroka.active-panel'),'navigation');
 editor.value='| Один | Два |\n| :--- | ---: |\n| Ячейка | **Текст** |';
 editor.dispatchEvent(new window.Event('input'));
 assert.equal(doc.querySelectorAll('#preview .table-scroll table').length,1);
 assert.equal(doc.querySelector('#preview .table-scroll').tabIndex,0);
 assert.equal(doc.querySelector('#preview td strong').textContent,'Текст');
 assert.equal(doc.querySelector('#state').parentElement.className,'tabs-bar');
 assert.equal(doc.querySelector('#tabs #state'),null);
 doc.querySelector('button[data-mode=preview]').click();
 assert.equal(doc.querySelector('#minimap-content [tabindex]'),null);
 dom.window.close();
});


test('Ctrl+колесо масштабирует только просмотр в смешанном и одиночном режиме', () => {
 const {dom,window,doc,editor}=setup({}, {'stroka.preview-zoom':'50'});
 const preview=doc.querySelector('#preview');
 const wheel=(ctrlKey,deltaY)=>{const e=new window.WheelEvent('wheel',{ctrlKey,deltaY,bubbles:true,cancelable:true});preview.dispatchEvent(e);return e.defaultPrevented;};
 const source=editor.value;
 assert.equal(doc.querySelector('#preview-zoom').textContent,'Просмотр: 100%');
 assert.equal(wheel(false,-100),false);
 assert.equal(wheel(true,-100),true);
 assert.equal(doc.querySelector('#preview-zoom').textContent,'Просмотр: 110%');
 assert.equal(doc.querySelector('#zoom').textContent,'100%');
 doc.querySelector('button[data-mode=preview]').click();
 for(let i=0;i<30;i++) wheel(true,-100);
 assert.equal(doc.querySelector('#preview-zoom').textContent,'Просмотр: 200%');
 for(let i=0;i<30;i++) wheel(true,100);
 assert.equal(doc.querySelector('#preview-zoom').textContent,'Просмотр: 50%');
 doc.querySelector('#preview-zoom').click();
 assert.equal(doc.querySelector('#preview-zoom').textContent,'Просмотр: 100%');
 assert.equal(editor.value,source);
 doc.querySelector('#about').showModal();assert.equal(wheel(true,-100),false);
 dom.window.close();
});


test('Шрифт интерфейса — мгновенная смена, перезапуск, системное меню и соседние окна',async()=>{
 const key='stroka.ui-font',updates=[];
 const bridge={SetMenuChecks:async checks=>updates.push([...checks].filter(name=>name.startsWith('uiFont:')))};
 const {dom,doc,editor,window}=setup(bridge,{'stroka.theme':'light','stroka.ide-zoom':'90'});
 const item=name=>doc.querySelector('[data-command="uiFont:'+name+'"]');
 const selected=()=>[...doc.querySelectorAll('.interface-font [aria-pressed=true]')].map(b=>b.textContent);
 try{
  await tick();
  assert.equal(doc.querySelector('nav .interface-font summary').textContent,'Шрифт интерфейса');
  assert.equal(window.localStorage.getItem(key),null);
  assert.equal(doc.documentElement.dataset.uiFont,'openmono');
  assert.deepEqual(selected(),['OpenMono Regular']);
  assert.deepEqual(updates.at(-1),['uiFont:openmono']);
  assert.match(doc.querySelector('#openmono-license').textContent,/SIL OPEN FONT LICENSE Version 1\.1/);
  editor.value='Правка без сохранения';editor.dispatchEvent(new window.Event('input'));
  editor.setSelectionRange(2,6);
  item('system').click();await tick();
  assert.deepEqual(selected(),['Системный']);
  assert.deepEqual(updates.at(-1),['uiFont:system']);
  assert.equal(window.localStorage.getItem(key),'system');
  assert.equal(doc.documentElement.dataset.uiFont,'system');
  assert.equal(doc.documentElement.dataset.theme,'light');
  assert.equal(doc.body.style.zoom,'0.9');
  assert.equal(doc.querySelector('#editor'),editor);
  assert.equal(editor.value,'Правка без сохранения');
  assert.deepEqual([editor.selectionStart,editor.selectionEnd],[2,6]);
  const second=setup({}, {[key]:window.localStorage.getItem(key)});
  try{assert.equal(second.doc.documentElement.dataset.uiFont,'system');}finally{second.dom.window.close();}
  await window.nativeCommand('uiFont:openmono');await tick();
  assert.deepEqual(selected(),['OpenMono Regular']);
  assert.deepEqual(updates.at(-1),['uiFont:openmono']);
  assert.equal(window.localStorage.getItem(key),'openmono');
  for(const name of ['system',null,'system','unknown']){
   if(name===null)window.localStorage.removeItem(key);
   else window.localStorage.setItem(key,name);
   window.dispatchEvent(new window.StorageEvent('storage',{key}));
   await tick();
   const expected=name==='system'?'system':'openmono';
   assert.equal(doc.documentElement.dataset.uiFont,expected);
   assert.deepEqual(updates.at(-1),['uiFont:'+expected]);
  }
  assert.equal(editor.value,'Правка без сохранения');
 }finally{dom.window.close();}
});

test('Масштаб IDE общий для пространств, сохраняется отдельно от вкладок и отмечен в обоих меню',async()=>{
 const updates=[];
 const commands={
  WorkspaceList:async()=>['/first','/second'],WorkspaceLast:async()=>'/first',
  WorkspaceOpen:async root=>({root,plain:true,nodes:[]}),
  RestoreWorkspaceSession:async root=>({documents:[{path:root+'/a.md',text:'# Текст'}]}),
  SetMenuChecks:async checks=>updates.push([...checks].filter(name=>name.startsWith('ideZoom:'))),
 };
 const key='stroka.ide-zoom';
 const {dom,doc,window,editor}=setup(commands,{'stroka.active-panel':'space','stroka.zoom':'120'});
 const selected=()=>[...doc.querySelectorAll('nav .ide-zoom [aria-pressed=true]')].map(button=>button.textContent);
 const item=value=>doc.querySelector('[data-command="ideZoom:'+value+'"]');
 let saved;
 try{
  await tick();await tick();
  assert.equal(doc.querySelector('nav .ide-zoom summary').textContent,'Масштаб IDE');
  assert.deepEqual([...doc.querySelectorAll('.ide-zoom button')].map(b=>b.textContent),['100%','95%','90%','85%','80%','75%']);
  assert.deepEqual(selected(),['100%']);
  assert.deepEqual(updates.at(-1),['ideZoom:100']);
  editor.value='Черновик';editor.dispatchEvent(new window.Event('input'));
  const zooms=window.localStorage.getItem('stroka.tab-zoom');
  item(75).click();await tick();
  assert.equal(doc.body.style.zoom,'0.75');
  assert.equal(editor.value,'Черновик');
  assert.equal(doc.querySelector('#zoom').textContent,'120%');
  assert.equal(window.localStorage.getItem('stroka.tab-zoom'),zooms);
  assert.deepEqual(updates.at(-1),['ideZoom:75']);
  pickWorkspace(doc,'/second');await tick();await tick();
  assert.equal(doc.querySelector('#workspace-switch').value,'/second');
  assert.deepEqual(selected(),['75%']);
  await window.nativeCommand('ideZoom:85');
  await window.nativeCommand('ideZoom:70');
  pickWorkspace(doc,'/first');await tick();await tick();
  assert.equal(editor.value,'Черновик');
  assert.deepEqual(selected(),['85%']);
  doc.querySelector('#zoom').click();
  assert.equal(doc.querySelector('#zoom').textContent,'100%');
  assert.equal(doc.body.style.zoom,'0.85');
  saved=window.localStorage.getItem(key);
  assert.equal(saved,'85');
 }finally{dom.window.close();}
 const reopened=setup({},{[key]:saved});
 try{
  assert.equal(reopened.doc.body.style.zoom,'0.85');
  reopened.doc.querySelector('[data-command="ideZoom:100"]').click();
  assert.equal(reopened.doc.body.style.zoom,'1');
  assert.equal(reopened.window.localStorage.getItem(key),'100');
 }finally{reopened.dom.window.close();}
});

test('Масштаб IDE игнорирует повреждённое значение и принимает изменение из другого окна',()=>{
 const key='stroka.ide-zoom';
 const {dom,window,doc}=setup({},{[key]:'78'});
 try{
  const pressed=()=>doc.querySelector('.ide-zoom [aria-pressed=true]').textContent;
  assert.equal(pressed(),'100%');
  window.localStorage.setItem(key,'90');
  window.dispatchEvent(new window.StorageEvent('storage',{key,newValue:'90'}));
  assert.equal(pressed(),'90%');
  assert.equal(doc.body.style.zoom,'0.9');
 }finally{dom.window.close();}
});

test('меню Вид управляет миникартой и схемой, нативные команды используют то же состояние', async () => {
 const {dom,window,doc,editor}=setup({}, {'stroka.minimap-visible':'false'});
 assert.equal(doc.querySelector('#minimap').hidden,true);
 const source=editor.value;
 doc.querySelector('[data-command=toggleMinimap]').click();
 assert.equal(doc.querySelector('#minimap').hidden,false);
 assert.equal(window.localStorage.getItem('stroka.minimap-visible'),'true');
 await window.nativeCommand('toggleMinimap');
 assert.equal(doc.querySelector('#minimap').hidden,true);
 for(const mode of ['edit','split','preview']) {
  doc.querySelector(`button[data-mode=${mode}]`).click();
  assert.equal(doc.querySelector('#minimap').hidden,true);
 }
 doc.querySelector('[data-command="theme:umber"]').click();
 assert.equal(doc.querySelector('#theme summary').textContent,'Тёмная умбра');
 assert.equal(doc.querySelector('[data-command="theme:umber"]').getAttribute('aria-pressed'),'true');
 await window.nativeCommand('theme:ivory');
 assert.equal(doc.documentElement.dataset.theme,'ivory');
 assert.equal(window.localStorage.getItem('stroka.theme'),'ivory');
 assert.equal(editor.value,source);
 doc.querySelector('[data-command=toggleMinimap]').click();
 assert.equal(doc.querySelector('#minimap').hidden,false);
 dom.window.close();
});

test('О программе и приветствие описывают приоритеты IDE, окно сохраняет данные сборки', () => {
 const {dom,window,doc,editor,click}=setup();
 click('about');
 const about=doc.querySelector('#about');
 assert.equal(about.open,true);
 const description=about.querySelector('p').textContent;
 assert.match(description,/^Stroka — среда разработки/);
 for(const feature of ['Git','терминал','пространств','Markdown','PlantUML','майнд-карты','агенту','базам данных','Kafka','Kubernetes'])assert.ok(description.includes(feature),feature);
 assert.doesNotMatch(description,/кто и когда/);
 assert.doesNotMatch(about.textContent,/Пет[яиею]/);
 assert.match(about.querySelector('#client-licenses').textContent,/scylladb/);
 assert.match(about.querySelector('#xterm-license').textContent,/xterm\.js authors/);
 assert.ok(editor.value.includes(description));
 const version=JSON.parse(readFileSync(new URL('../../wails.json',import.meta.url),'utf8')).info.productVersion;
 assert.match(version,/^1\.0\.\d{4}$/);
 assert.equal(about.querySelector('#build-version').textContent,'Версия сборки '+version);
 assert.match(about.textContent,/Разработчик: Efimov Vasily/);
 assert.doesNotMatch(about.textContent,/Kombek Inc/);
 assert.match(about.textContent,/github\.com\/VasileyEfimov/);
 assert.match(about.textContent,/© 2026\. All rights reserved\./);
 assert.doesNotMatch(about.textContent,/Прототип|Go \+ Wails/);
 assert.equal(about.querySelectorAll('button').length,1);
 const close=doc.querySelector('#about-close');
 assert.equal(close.getAttribute('aria-label'),'Закрыть');
 assert.equal(close.textContent,'×');
 close.click();assert.equal(about.open,false);
 click('about');
 about.getBoundingClientRect=()=>({left:50,top:50,right:550,bottom:450});
 const press=(x,y)=>about.dispatchEvent(new window.MouseEvent('click',{clientX:x,clientY:y,bubbles:true}));
 press(62,68);assert.equal(about.open,true);
 about.querySelector('summary').click();assert.equal(about.open,true);
 press(600,150);assert.equal(about.open,false);
 dom.window.close();
});

test('Ctrl+Z/redo: ввод, компоненты, вставка и история отдельных вкладок',async()=>{
 const {dom,doc,editor,window,click}=setup();
 click('new');await tick();
 const input=text=>{editor.dispatchEvent(new window.InputEvent('beforeinput',{inputType:'insertText',bubbles:true}));editor.value=text;editor.setSelectionRange(text.length,text.length);editor.dispatchEvent(new window.InputEvent('input',{inputType:'insertText',bubbles:true}));};
 const key=(code,shiftKey=false)=>editor.dispatchEvent(new window.KeyboardEvent('keydown',{key:code==='KeyZ'?'я':'н',code,ctrlKey:true,shiftKey,bubbles:true,cancelable:true}));
 input('a');input('ab');key('KeyZ');assert.equal(editor.value,'');key('KeyZ',true);assert.equal(editor.value,'ab');
 editor.setSelectionRange(0,2);doc.querySelector('[data-component=bold]').click();assert.equal(editor.value,'**ab**');
 click('undo');assert.equal(editor.value,'ab');assert.equal(editor.selectionEnd,2);
 click('redo');assert.equal(editor.value,'**ab**');
 click('new');await tick();input('другая');key('KeyZ');assert.equal(editor.value,'');
 doc.querySelectorAll('[role=tab]')[1].click();await tick();assert.equal(editor.value,'**ab**');
 key('KeyZ');assert.equal(editor.value,'ab');
 const paste=new window.Event('paste',{bubbles:true,cancelable:true});paste.clipboardData={getData:()=> 'A\tB\n1\t2'};
 editor.dispatchEvent(paste);assert.ok(paste.defaultPrevented);assert.match(editor.value,/\| A \| B \|/);
 key('KeyZ');assert.equal(editor.value,'ab');key('KeyY');assert.match(editor.value,/\| 1 \| 2 \|/);
 dom.window.close();
});
test('строки таблицы отменяются одним действием, вне таблицы есть сообщение',()=>{
 const {dom,doc,editor,window,click}=setup();
 const source='| A | B |\n| --- | --- |\n| 1 | 2 |';
 editor.value=source;editor.dispatchEvent(new window.Event('input'));editor.setSelectionRange(source.indexOf('1'),source.indexOf('1'));
 doc.querySelector('[data-component=rowAbove]').click();assert.equal(editor.value.split('\n').length,4);
 click('undo');assert.equal(editor.value,source);
 doc.querySelector('[data-component=rowBelow]').click();assert.ok(editor.value.endsWith('\n|   |   |'));
 click('undo');assert.equal(editor.value,source);
 editor.value='текст';editor.dispatchEvent(new window.Event('input'));doc.querySelector('[data-component=rowAbove]').click();
 assert.match(doc.querySelector('#status').textContent,/курсор/);assert.equal(editor.value,'текст');
 dom.window.close();
});
test('навигация: полные пути, переходы, видимость, создание и ошибка без потери текста',async()=>{
 let opened={path:'/tmp/project/one.md',text:'Один'};const creates=[];
 const {dom,doc,editor,window,click}=setup({Open:async()=>opened,
  CreateMarkdown:async(parent,name)=>{creates.push([parent,name]);if(name==='занят')throw Error('уже существует');return {path:parent+'/'+name+'.md',text:''};},
  CreateDirectory:async(parent,name)=>parent+'/'+name,
 },{'stroka.navigation-visible':'false'});
 assert.ok(doc.querySelector('#navigation').hidden);click('toggleNavigation');doc.querySelector('[data-panel=navigation]').click();assert.ok(!doc.querySelector('#navigation').hidden);
 click('open');await tick();opened={path:'/tmp/project/sub/two.md',text:'Два'};click('open');await tick();
 assert.equal(doc.querySelectorAll('.tree-file[data-path]').length,2);
 doc.querySelector('[data-path="/tmp/project/one.md"]').click();await tick();assert.equal(editor.value,'Один');
 const summary=doc.querySelector('[data-directory="/tmp/project"]');summary.click();
 doc.querySelector('#create-markdown').click();assert.ok(doc.querySelector('#create-entry').open);
 doc.querySelector('#entry-name').value='новый';doc.querySelector('#create-form').dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));await tick();
 assert.deepEqual(creates,[['/tmp/project','новый']]);assert.equal(doc.querySelector('#state').dataset.hint,'/tmp/project/новый.md');
 assert.equal(doc.querySelectorAll('.tree-file[data-path]').length,3);
 doc.querySelector('#create-directory').click();doc.querySelector('#entry-name').value='каталог';doc.querySelector('#create-form').dispatchEvent(new window.Event('submit',{cancelable:true}));await tick();
 assert.ok(doc.querySelector('[data-directory="/tmp/project/каталог"]'));
 editor.value='несохранённый';editor.dispatchEvent(new window.Event('input'));
 doc.querySelector('#create-markdown').click();doc.querySelector('#entry-name').value='занят';doc.querySelector('#create-form').dispatchEvent(new window.Event('submit',{cancelable:true}));await tick();
 assert.match(doc.querySelector('#create-error').textContent,/существует/);assert.equal(editor.value,'несохранённый');assert.ok(doc.querySelector('#create-entry').open);
 dom.window.close();
});

test('IME отменяется целиком, выделение разрывает группу обычного ввода',async()=>{
 const {dom,doc,editor,window,click}=setup();click('new');await tick();
 const input=text=>{editor.dispatchEvent(new window.InputEvent('beforeinput',{inputType:'insertText',bubbles:true}));editor.value=text;editor.setSelectionRange(text.length,text.length);editor.dispatchEvent(new window.InputEvent('input',{inputType:'insertText',bubbles:true}));};
 input('abc');editor.setSelectionRange(0,3);input('замена');click('undo');assert.equal(editor.value,'abc');
 editor.setSelectionRange(3,3);editor.dispatchEvent(new window.CompositionEvent('compositionstart'));
 input('abcに');input('abc日本');editor.dispatchEvent(new window.CompositionEvent('compositionend'));
 click('undo');assert.equal(editor.value,'abc');assert.equal(editor.selectionStart,3);
 click('redo');assert.equal(editor.value,'abc日本');dom.window.close();
});

test('PlantUML: формат, инструменты, новые вкладки, предпросмотр и сохранение', async () => {
 let resolveRender, savedFormat;
 const {dom,window,doc,editor,click}=setup({
  Open:async()=>({path:'/tmp/example.PUML',text:'@startuml\nAlice -> Bob\n@enduml'}),
  RenderPlantUML:()=>new Promise(resolve=>{resolveRender=resolve;}),
  SaveTyped:async(path,text,saveAs,occupied,format)=>{savedFormat=format;return {path:'/tmp/new.puml',text};},
 });
 click('open');await tick();
 assert.equal(doc.querySelector('main').dataset.mode,'split');
 assert.equal(doc.querySelector('#markdown-tools').hidden,true);
 assert.equal(doc.querySelector('#puml-tools').hidden,false);
 assert.ok(doc.querySelector('#highlight .puml-keyword'));
 assert.ok(doc.querySelector('#highlight .puml-arrow'));
 await new Promise(resolve=>setTimeout(resolve,400));
 resolveRender('data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciPjwvc3ZnPg==');await tick();
 assert.ok(doc.querySelector('#preview img'));
 assert.equal(doc.querySelector('[data-puml=class]'),null);
 assert.equal(doc.querySelector('[data-puml=activity]'),null);
 assert.ok(doc.querySelector('[data-puml=alt]'));
 assert.ok(doc.querySelector('[data-puml=loop]'));
 doc.querySelector('[data-puml=note]').click();
 assert.match(editor.value,/note right/);
 click('undo');await tick();assert.doesNotMatch(editor.value,/note right/);
 window.document.dispatchEvent(new window.KeyboardEvent('keydown',{key:'T',code:'KeyT',ctrlKey:true,shiftKey:true,bubbles:true}));
 await tick();
 assert.match(doc.querySelector('.tab.active').textContent,/Без названия.puml/);
 assert.equal(editor.value,'');
 click('save');await tick();assert.equal(savedFormat,'puml');
 click('new');await tick();
 assert.match(doc.querySelector('.tab.active').textContent,/Без названия.puml/);
 doc.querySelector('[role=tab]').click();await tick();
 assert.equal(doc.querySelector('#markdown-tools').hidden,false);
 assert.equal(doc.querySelector('#puml-tools').hidden,true);
 dom.window.close();
});

test('устаревшая диаграмма не попадает во вкладку Markdown', async()=>{
 let done;
 const {dom,doc,click}=setup({
  Open:async()=>({path:'/tmp/test.puml',text:'@startuml\nA -> B\n@enduml'}),
  RenderPlantUML:()=>new Promise(resolve=>{done=resolve;}),
 });
 click('open');await tick();await new Promise(resolve=>setTimeout(resolve,400));
 doc.querySelector('[role=tab]').click();await tick();
 done('data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciPjwvc3ZnPg==');await tick();
 assert.ok(doc.querySelector('#preview h1'));
 assert.equal(doc.querySelector('#preview img'),null);
 dom.window.close();
});

test('ярлыки взаимоисключают панели, повторный клик закрывает; Вид скрывает только навигацию',()=>{
 const {dom,doc,window,click}=setup();
 const nav=doc.querySelector('[data-panel=navigation]'), space=doc.querySelector('[data-panel=space]');
 assert.deepEqual([...doc.querySelectorAll('[data-panel]')].map(b=>b.dataset.hint),['Пространство','Навигация','Календарь','Диагностика']);
 assert.equal(doc.querySelector('#navigation-toggle'),null);
 space.click();
 assert.equal(doc.querySelector('#navigation').hidden,true);
 assert.equal(doc.querySelector('#space').hidden,false);
 nav.click();
 assert.equal(doc.querySelector('#navigation').hidden,false);
 assert.equal(doc.querySelector('#space').hidden,true);
 nav.click();
 assert.equal(doc.querySelector('#navigation').hidden,true);
 assert.equal(window.localStorage.getItem('stroka.active-panel'),'none');
 click('toggleNavigation');
 assert.equal(nav.hidden,true);
 assert.equal(space.hidden,false);
 space.click();click('toggleNavigation');
 assert.equal(nav.hidden,false);
 assert.equal(doc.querySelector('#space').hidden,false);
 assert.equal(doc.querySelector('#navigation').hidden,true);
 dom.window.close();
});

test('ширина левой панели возвращается при разворачивании окна и повторном запуске',async()=>{
 const key='stroka.navigation-width';
 const open=(width,preference)=>setup({
  WorkspaceLast:async()=>'/project',
  WorkspaceOpen:async root=>({root,plain:true,nodes:[]}),
  RestoreWorkspaceSession:async()=>({documents:[]}),
 },{'stroka.active-panel':'space',[key]:preference},w=>{w.innerWidth=width;});
 const resize=(w,width)=>{w.innerWidth=width;w.dispatchEvent(new w.Event('resize'));};
 const width=doc=>doc.querySelector('.work-area').style.getPropertyValue('--navigation-width');
 const first=open(1920,'300');
 let stored;
 try{
  await tick();
  const bar=first.doc.querySelector('#navigation-splitter');
  bar.dispatchEvent(new first.window.KeyboardEvent('keydown',{key:'ArrowRight'}));
  assert.equal(width(first.doc),'310px');
  resize(first.window,640);
  assert.equal(width(first.doc),'213px');
  first.window.dispatchEvent(new first.window.Event('blur'));
  stored=first.window.localStorage.getItem(key);
  assert.equal(stored,'310');
 }finally{first.dom.window.close();}
 const {dom,doc,window,click}=open(1100,stored);
 try{
  await tick();
  assert.equal(width(doc),'310px');
  assert.equal(doc.querySelector('#space').hidden,false);
  resize(window,1920);
  assert.equal(width(doc),'310px');
  const bar=doc.querySelector('#navigation-splitter');
  assert.equal(bar.getAttribute('aria-valuenow'),'310');
  for(const name of ['navigation','calendar','space']){
   doc.querySelector('[data-panel='+name+']').click();
   assert.equal(doc.querySelector('#'+name).hidden,false);
   assert.equal(width(doc),'310px');
  }
  click('manual');assert.equal(doc.querySelector('#manual-navigation').hidden,false);
  resize(window,900);assert.equal(width(doc),'300px');
  window.dispatchEvent(new window.Event('blur'));
  resize(window,1920);assert.equal(width(doc),'310px');
  assert.equal(window.localStorage.getItem(key),'310');
 }finally{dom.window.close();}
});

test('только ручное изменение ширины заменяет сохранённый размер левой панели',()=>{
 const key='stroka.navigation-width';
 const {dom,doc,window}=setup({},{[key]:'350'},w=>{w.innerWidth=1280;});
 try{
  const bar=doc.querySelector('#navigation-splitter');
  doc.querySelector('#panel-shortcuts').getBoundingClientRect=()=>({right:40});
  bar.setPointerCapture=()=>{};
  const pointer=(type,x,id=1)=>bar.dispatchEvent(new window.PointerEvent(type,{pointerId:id,button:0,clientX:x}));
  const resize=width=>{window.innerWidth=width;window.dispatchEvent(new window.Event('resize'));};
  const press=key=>bar.dispatchEvent(new window.KeyboardEvent('keydown',{key}));
  pointer('pointerdown',296);pointer('pointerup',296);
  pointer('lostpointercapture',296);
  assert.equal(window.localStorage.getItem(key),'350');
  pointer('pointerdown',296);pointer('pointermove',277);pointer('pointerup',277);
  assert.equal(window.localStorage.getItem(key),'237');
  resize(1920);assert.equal(bar.getAttribute('aria-valuenow'),'237');
  press('End');assert.equal(window.localStorage.getItem(key),'640');
  assert.equal(bar.getAttribute('aria-valuemax'),'640');
  resize(1280);pointer('pointerdown',466);pointer('pointermove',300);pointer('pointermove',1200);pointer('pointerup',1200);
  assert.equal(window.localStorage.getItem(key),'426');resize(1920);
  press('Home');assert.equal(window.localStorage.getItem(key),'220');
  pointer('pointerdown',260);pointer('pointermove',360);
  window.dispatchEvent(new window.Event('blur'));
  assert.equal(window.localStorage.getItem(key),'320');
  resize(0);window.dispatchEvent(new window.Event('blur'));resize(1920);
  assert.equal(bar.getAttribute('aria-valuenow'),'320');
 }finally{dom.window.close();}
});

test('новое состояние панели восстанавливается раньше прежнего сворачивания',()=>{
 const {dom,doc}=setup({}, {'stroka.active-panel':'space','stroka.navigation-collapsed':'false','stroka.navigation-visible':'false'});
 assert.equal(doc.querySelector('#space').hidden,false);
 assert.equal(doc.querySelector('[data-panel=navigation]').hidden,true);
 assert.equal(doc.querySelector('#navigation').hidden,true);
 dom.window.close();
});

test('верхние меню и Markdown переключаются наведением только после клика',()=>{
 const {dom,doc,window}=setup();
 const menus=[...doc.querySelectorAll('nav[aria-label="Главное меню"] > details,#markdown-tools > details')];
 const summary=i=>menus[i].querySelector('summary');
 summary(4).dispatchEvent(new window.MouseEvent('mouseenter'));
 assert.ok(menus.every(m=>!m.open));
 summary(4).click();assert.equal(menus[4].open,true);
 summary(5).dispatchEvent(new window.MouseEvent('mouseenter'));
 assert.equal(menus[4].open,false);assert.equal(menus[5].open,true);
 summary(6).click();
 assert.equal(menus[5].open,false);assert.equal(menus[6].open,true);
 summary(0).dispatchEvent(new window.MouseEvent('mouseenter'));
 assert.equal(menus[0].open,true);assert.equal(menus[6].open,false);
 summary(0).click();assert.ok(menus.every(m=>!m.open));
 summary(4).click();doc.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape'}));
 assert.ok(menus.every(m=>!m.open));
 summary(4).click();doc.querySelector('#editor').click();
 assert.ok(menus.every(m=>!m.open));
 dom.window.close();
});

test('календарь: зима на границе года, понедельник, високосный февраль и видимость',()=>{
 const {dom,doc,window,click}=setup({}, {},w=>{
  w.Date=class extends w.Date{constructor(...a){super(...(a.length?a:[2024,0,15,12]));}};
 });
 const shortcut=doc.querySelector('[data-panel=calendar]');
 shortcut.click();
 assert.equal(doc.querySelector('#calendar').hidden,false);
 assert.equal(doc.querySelector('#navigation').hidden,true);
 assert.equal(doc.querySelector('#navigation-splitter').hidden,false);
 assert.equal(doc.querySelector('#calendar-grid th').textContent,'Пн');
 assert.equal(doc.querySelector('[aria-current=date]').textContent,'15');
 const captions=()=>[...doc.querySelectorAll('#calendar-grid caption')].map(c=>c.textContent);
 assert.deepEqual(captions(),['декабрь 2023','январь 2024','февраль 2024']);
 assert.equal(doc.querySelector('#calendar-grid table:last-child').querySelectorAll('[data-date]').length,29);
 assert.equal(doc.querySelector('[data-date="2024-2-29"]').cellIndex,3);
 assert.ok(doc.querySelector('.weekend[data-date="2024-1-6"]'));
 doc.querySelector('#calendar-previous').click();
 assert.equal(doc.querySelector('#calendar-month').textContent,'Осень');
 assert.deepEqual(captions(),['сентябрь 2023','октябрь 2023','ноябрь 2023']);
 doc.querySelector('#calendar-next').click();doc.querySelector('#calendar-next').click();
 assert.deepEqual(captions(),['март 2024','апрель 2024','май 2024']);
 doc.querySelector('#calendar-today').click();
 assert.equal(doc.querySelector('#calendar-month').textContent,'Зима');
 assert.equal(doc.querySelector('[aria-current=date]').dataset.date,'2024-1-15');
 window.nativeCommand('toggleCalendar');
 assert.equal(shortcut.hidden,true);assert.equal(doc.querySelector('#calendar').hidden,true);
 assert.equal(doc.querySelector('#navigation-splitter').hidden,true);
 assert.equal(window.localStorage.getItem('stroka.calendar-visible'),'false');
 click('toggleCalendar');shortcut.click();
 assert.equal(doc.querySelector('#calendar').hidden,false);
 shortcut.click();assert.equal(doc.querySelector('#calendar').hidden,true);
 dom.window.close();
});

test('календарь Git загружает историю при показе, разделяет вкладки и отбрасывает старые ответы',async()=>{
 let path='/repo/old.md',head='first',finish;
 const calls=[],now=new Date();now.setHours(12,0,0,0);
 const entries=[1,2].map(n=>({time:now.getTime()/1000+n,hash:'abc00000'+n,author:'автор'+n,subject:'<b>тема</b>'}));
 const {dom,doc,window,click}=setup({
  Open:async()=>({path,text:'текст'}),
  GitInfo:async file=>file.startsWith('/repo/')?{root:'/repo',name:'repo',head}:{},
  GitFileTimeline:async(file,revision)=>{
   calls.push([file,revision]);
   if(file==='/repo/old.md')return new Promise(r=>{finish=r;});
   if(revision==='error')throw Error('ошибка Git');
   return revision==='first'?entries:entries.slice(0,1);
  },
 });
 const q=s=>doc.querySelector(s),shortcut=q('[data-panel=calendar]');
 try{
  click('open');await tick();assert.deepEqual(calls,[]);
  shortcut.click();await tick();
  path='/repo/new.md';click('open');await tick();finish([]);await tick();
  assert.deepEqual(calls,[['/repo/old.md','first'],['/repo/new.md','first']]);
  const day=q('#calendar-grid .today button');assert.equal(day.dataset.count,'2');
  day.dispatchEvent(new window.MouseEvent('mouseenter'));
  assert.equal(q('#calendar-popup').parentNode,doc.body);
  assert.equal(q('.calendar-log strong').textContent,'автор2');
  assert.equal(q('.calendar-log b'),null);assert.match(q('.calendar-log').textContent,/<b>тема/);
  q('#calendar-next').click();assert.equal(q('#calendar-popup'),null);
  q('#calendar-previous').click();shortcut.click();shortcut.click();await tick();
  assert.equal(calls.length,2);
  head='second';window.dispatchEvent(new window.Event('focus'));await tick();
  assert.equal(q('.today button').dataset.count,'1');
  head='error';window.dispatchEvent(new window.Event('focus'));await tick();
  assert.equal(q('.calendar-note').hidden,false);assert.equal(q('.calendar-commits'),null);
  path='/other.md';click('open');await tick();
  assert.equal(q('.calendar-note').hidden,true);assert.equal(q('.calendar-commits'),null);
  assert.equal(calls.length,4);
 }finally{dom.window.close();}
});

test('стрелки сдвигают ленту на две вкладки разной ширины, не переключая документ',async()=>{
 const {dom,doc,window,click}=setup();
 try{
  const bar=doc.querySelector('#tabs'),left=doc.querySelector('#tabs-left'),right=doc.querySelector('#tabs-right');
  assert.ok(left.hidden&&right.hidden);
  let width=300;
  Object.defineProperties(bar,{clientWidth:{get:()=>width},scrollWidth:{value:950}});
  window.matchMedia=query=>({matches:query.includes('prefers-reduced-motion'),addEventListener(){},removeEventListener(){}});
  for(let i=0;i<5;i++){click('new');await tick();}
  const offsets=[5,94,226,391,568,770];
  [...bar.children].forEach((item,i)=>Object.defineProperty(item,'offsetLeft',{value:offsets[i]}));
  const active=bar.querySelector('.active');
  assert.ok(!left.hidden&&!right.hidden&&left.disabled&&!right.disabled);
  function step(button,expected){
   button.click();bar.dispatchEvent(new window.Event('scroll'));
   assert.equal(bar.scrollLeft,expected);
   assert.equal(bar.querySelector('.active'),active);
  }
  step(right,221);step(right,563);step(right,650);
  assert.ok(right.disabled&&!left.disabled);
  step(left,386);step(left,89);step(left,0);
  assert.ok(left.disabled&&!right.disabled);
  width=949;
  bar.querySelector('.tab-close').click();await tick();
  assert.ok(left.hidden&&right.hidden);
 }finally{dom.window.close();}
});

function tabDragFixture(context) {
 const {doc,window}=context,bar=doc.querySelector('#tabs');
 bar.getBoundingClientRect=()=>({left:0,right:600,top:40,bottom:68,width:600,height:28});
 const geometry=()=>doc.querySelectorAll('.tab').forEach((item,index)=>item.getBoundingClientRect=()=>({left:index*100,right:(index+1)*100,width:100,top:40,bottom:68,height:28}));
 const pointer=(target,type,x,y=54,extra={})=>{
  const event=new window.MouseEvent(type,{bubbles:true,cancelable:true,clientX:x,clientY:y,button:0,...extra});
  Object.defineProperty(event,'pointerId',{value:7});
  target.dispatchEvent(event);
 };
 return {bar,geometry,pointer,order:()=>[...doc.querySelectorAll('[role=tab]')].map(b=>b.dataset.tab)};
}
test('перенос вкладок в обе стороны сохраняет активный документ, его историю и клик',async()=>{
 const context=setup(),{dom,doc,editor,click,window}=context;
 click('new');await tick();click('new');await tick();
 editor.value='Изменение';editor.dispatchEvent(new window.Event('input'));
 const activeId=doc.querySelector('.tab.active [role=tab]').dataset.tab;
 const {bar,geometry,pointer,order}=tabDragFixture(context);
 const original=order();geometry();
 pointer(doc.querySelector('[role=tab]'),'pointerdown',50);
 pointer(bar,'pointermove',297);
 assert.ok(doc.querySelector('#tab-drop-marker'));
 pointer(bar,'pointerup',297);
 assert.deepEqual(order(),[original[1],original[2],original[0]]);
 assert.equal(doc.querySelector('.tab.active [role=tab]').dataset.tab,activeId);
 assert.equal(editor.value,'Изменение');
 assert.equal(doc.querySelector('#tab-drop-marker'),null);
 await tick();
 geometry();
 pointer(doc.querySelectorAll('[role=tab]')[2],'pointerdown',250);
 pointer(bar,'pointermove',1);pointer(bar,'pointerup',1);
 assert.deepEqual(order(),original);
 geometry();
 pointer(doc.querySelector('.tab.active [role=tab]'),'pointerdown',250);
 pointer(bar,'pointermove',1);pointer(bar,'pointerup',1);
 assert.deepEqual(order(),[original[2],original[0],original[1]]);
 assert.equal(doc.querySelector('.tab.active [role=tab]').dataset.tab,activeId);
 assert.equal(editor.value,'Изменение');
 geometry();
 pointer(doc.querySelector('.tab.active [role=tab]'),'pointerdown',50);
 pointer(bar,'pointermove',297);pointer(bar,'pointerup',297);
 assert.deepEqual(order(),original);
 click('undo');assert.notEqual(editor.value,'Изменение');
 click('redo');assert.equal(editor.value,'Изменение');
 await tick();
 doc.querySelector('[role=tab]').click();await tick();
 assert.equal(doc.querySelector('.tab.active [role=tab]').dataset.tab,original[0]);
 dom.window.close();
});

test('перенос: Escape, выход за полосу, pointercancel, малая дистанция и крестик',async()=>{
 const context=setup(),{dom,doc,window,click}=context;
 click('new');await tick();click('new');await tick();
 const {bar,geometry,pointer,order}=tabDragFixture(context),original=order();
 geometry();const first=doc.querySelector('[role=tab]');
 pointer(first,'pointerdown',50);pointer(bar,'pointermove',53);pointer(bar,'pointerup',53);
 assert.deepEqual(order(),original);assert.equal(doc.querySelector('#tab-drop-marker'),null);
 pointer(first,'pointerdown',50);pointer(bar,'pointermove',280);
 doc.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
 pointer(bar,'pointerup',280);assert.deepEqual(order(),original);
 pointer(first,'pointerdown',50);pointer(bar,'pointermove',280);pointer(bar,'pointermove',280,150);
 assert.equal(doc.querySelector('#tab-drop-marker'),null);
 pointer(bar,'pointerup',280,150);assert.deepEqual(order(),original);
 pointer(first,'pointerdown',50);pointer(bar,'pointermove',280);pointer(bar,'pointercancel',280);
 assert.equal(doc.querySelector('#tab-drop-marker'),null);assert.deepEqual(order(),original);
 pointer(doc.querySelector('.tab-close'),'pointerdown',90);pointer(bar,'pointermove',280);
 assert.equal(doc.querySelector('#tab-drop-marker'),null);
 doc.querySelector('.tab-close').click();await tick();assert.equal(order().length,2);
 dom.window.close();
});

test('сессия восстанавливает все файлы в порядке и активную вкладку; частичная ошибка не мешает',async()=>{
 const documents=[{path:'/two.md',text:'Два'},{path:'/one.md',text:'Один'}],writes=[];
 const {dom,doc,editor,click}=setup({RestoreSession:async()=>({documents,activePath:'/two.md',warnings:['/missing.md: файл отсутствует']}),RememberSession:async(paths,activePath)=>writes.push({paths:[...paths],activePath})});
 assert.equal(editor.readOnly,true);await tick();
 assert.deepEqual([...doc.querySelectorAll('[role=tab]')].map(b=>b.dataset.hint),['/two.md','/one.md']);
 assert.equal(editor.value,'Два');
 assert.match(doc.querySelector('#status').textContent,/missing.md/);
 assert.equal(editor.readOnly,false);
 doc.querySelectorAll('[role=tab]')[1].click();await tick();
 assert.deepEqual(writes.at(-1),{paths:['/two.md','/one.md'],activePath:'/one.md'});
 click('closeTab');await tick();
 assert.deepEqual(writes.at(-1),{paths:['/two.md'],activePath:'/two.md'});
 click('closeTab');await tick();
 assert.deepEqual(writes.at(-1),{paths:[],activePath:''});
 dom.window.close();
});

test('перестановка сохраняет порядок сессии; записи выполняются последовательно перед выходом',async()=>{
 const documents=[{path:'/one.md',text:'Один'},{path:'/two.md',text:'Два'},{path:'/three.md',text:'Три'}];
 const writes=[];let release,quit=0;
 const context=setup({RestoreSession:async()=>({documents,activePath:'/two.md',warnings:[]}),
  RememberSession:(paths,activePath)=>{writes.push({paths:[...paths],activePath});if(writes.length===1)return new Promise(resolve=>release=resolve);return Promise.resolve();},
  Quit:async()=>quit++});
 const {dom,doc,click}=context;await tick();
 const {bar,geometry,pointer}=tabDragFixture(context);geometry();
 pointer(doc.querySelector('[role=tab]'),'pointerdown',50);pointer(bar,'pointermove',297);pointer(bar,'pointerup',297);
 await tick();
 assert.deepEqual(writes[0],{paths:['/two.md','/three.md','/one.md'],activePath:'/two.md'});
 click('close');await tick();assert.equal(writes.length,1);assert.equal(quit,0);
 release();await tick();await tick();
 assert.equal(writes.length,2);assert.deepEqual(writes[1],writes[0]);assert.equal(quit,1);
 dom.window.close();
});

test('ошибка записи сессии оставляет окно открытым и документы на месте',async()=>{
 let quit=0;
 const {dom,doc,editor,click}=setup({RestoreSession:async()=>({documents:[{path:'/one.md',text:'Один'}],activePath:'/one.md',warnings:[]}),RememberSession:async()=>{throw Error('нет места');},Quit:async()=>quit++});
 await tick();click('close');await tick();
 assert.equal(quit,0);assert.equal(editor.value,'Один');
 assert.match(doc.querySelector('#status').textContent,/Не удалось запомнить вкладки.*нет места/);
 assert.equal(editor.readOnly,false);assert.equal(doc.querySelectorAll('[role=tab]').length,1);
 dom.window.close();
});

test('пространство: восстановление, значки, сохранение перед переносом и конфликт', async()=>{
 const calls=[];const state={root:'/space',nodes:[{path:'Общее',name:'Общее',directory:true,children:[]}],trash:[]};let conflicts=1;
 const {dom,doc,editor,window,click}=setup({
  RestoreSession:async()=>({documents:[{path:'/outside.md',text:'old'}],activePath:'/outside.md'}),
  RememberSession:async()=>{},WorkspaceLast:async()=>'/space',WorkspaceOpen:async()=>state,
  WorkspaceImport:async(source,parent,name,move)=>{calls.push(['import',source,parent,name,move]);if(conflicts-->0)throw Error('CONFLICT: занято');return state;},
  Save:async(path,text)=>{calls.push(['save',path,text]);return {path,text};},
 });
 await tick();await tick();
 doc.querySelector('[data-panel=space]').click();
 assert.match(doc.querySelector('#space').textContent,/Общее/);
 assert.equal(doc.querySelector('.workspace-badge'),null);
 editor.value='new';editor.dispatchEvent(new window.Event('input'));
 doc.querySelector('#space summary').dispatchEvent(new dom.window.MouseEvent('contextmenu',{bubbles:true,cancelable:true}));
 [...doc.querySelectorAll('.workspace-context button')].find(b=>b.textContent==='Перенести вкладку сюда').click();await tick();
 assert.equal(calls[0][0],'save');assert.equal(calls[1][0],'import');
 const dialog=doc.querySelector('.workspace-dialog');assert.ok(dialog.open);dialog.querySelector('input').value='renamed.md';dialog.querySelector('form').dispatchEvent(new window.Event('submit',{cancelable:true}));await tick();
 assert.equal(doc.querySelector('.tab.active [role=tab]').dataset.hint,'/space/Общее/renamed.md');
 assert.ok(doc.querySelector('.workspace-badge'));assert.equal(editor.value,'new');
 assert.equal(calls.at(-1)[3],'renamed.md');
 dom.window.close();
});

test('пространство: восстановление JSON требует согласия, отмена не открывает пространство', async()=>{
 const calls=[];
 const {dom,doc}=setup({RestoreSession:async()=>({documents:[]}),WorkspaceLast:async()=>'/broken',WorkspaceOpen:async(...args)=>{calls.push(args);throw Error('RECOVER: broken');}});
 await tick();await tick();const dialog=doc.querySelector('dialog[open]');assert.ok(dialog);assert.match(dialog.textContent,/Восстановить config/);
 [...dialog.querySelectorAll('button')].find(b=>b.textContent==='Отмена').click();await tick();
 assert.equal(calls.length,1);assert.match(doc.querySelector('#space').textContent,/Пространство не выбрано/);dom.window.close();
});

test('пространство: ошибка удаления сохраняет пути вкладок, подтверждение непустого каталога', async()=>{
 const state={root:'/space',nodes:[{path:'Личное',name:'Личное',directory:true,children:[{path:'Личное/note.md',name:'note.md',directory:false}]}],trash:[]};let attempts=0;
 const {dom,doc}=setup({RestoreSession:async()=>({documents:[{path:'/space/Личное/note.md',text:'text'}]}),RememberSession:async()=>{},WorkspaceLast:async()=>'/space',WorkspaceOpen:async()=>state,WorkspaceChange:async()=>{attempts++;throw Error('нет доступа');}});
 await tick();await tick();doc.querySelector('#space summary').click();
 (doc.querySelector('#space summary')||doc.querySelector('#space .tree-file')).dispatchEvent(new dom.window.MouseEvent('contextmenu',{bubbles:true,cancelable:true}));
 [...doc.querySelectorAll('.workspace-context button')].find(b=>b.textContent==='Удалить').click();await tick();
 assert.equal(attempts,0);let dialog=doc.querySelector('dialog[open]');assert.match(dialog.textContent,/непустой/);[...dialog.querySelectorAll('button')].find(b=>b.textContent==='Продолжить').click();await tick();
 assert.equal(attempts,1);assert.equal(doc.querySelector('.tab.active [role=tab]').dataset.hint,'/space/Личное/note.md');dom.window.close();
});

test('пространство: успешное удаление сохраняет текст без пути и не воссоздает исходник',async()=>{
 const state={root:'/space',nodes:[{path:'note.md',name:'note.md',directory:false}],trash:[]};let remembered;
 const {dom,doc,editor}=setup({RestoreSession:async()=>({documents:[{path:'/space/note.md',text:'важный текст'}]}),RememberSession:async(paths)=>{remembered=paths;},WorkspaceLast:async()=>'/space',WorkspaceOpen:async()=>state,OpenPath:async path=>({path,text:'важный текст'}),WorkspaceChange:async()=>({...state,nodes:[],trash:[{id:'one',original:'note.md'}]})});
 await tick();await tick();doc.querySelector('#space .tree-file').click();await tick();
 (doc.querySelector('#space summary')||doc.querySelector('#space .tree-file')).dispatchEvent(new dom.window.MouseEvent('contextmenu',{bubbles:true,cancelable:true}));
 [...doc.querySelectorAll('.workspace-context button')].find(b=>b.textContent==='Удалить').click();await tick();
 assert.equal(editor.value,'важный текст');assert.equal(doc.querySelector('.workspace-badge'),null);assert.equal(remembered.length,0);assert.equal(doc.querySelector('#state').textContent,'Изменён');dom.window.close();
});

test('встроенная инструкция: оглавление, запрет правок, сеанс и возврат к файлу', async () => {
 const writes=[],sessions=[];
 const {dom,doc,window,editor,click}=setup({Save:async(...args)=>{writes.push(args);},RememberSession:async(...args)=>sessions.push(args)});
 editor.value='# Мой файл';editor.dispatchEvent(new window.Event('input'));
 doc.querySelector('[data-panel=calendar]').click();
 const original=doc.querySelector('[role=tab]').dataset.tab;
 click('manual');await tick();
 const manual=doc.querySelector('.tab.active [role=tab]').dataset.tab;
 assert.equal(doc.querySelector('main').dataset.mode,'preview');
 assert.equal(editor.readOnly,true);
 assert.equal(doc.querySelector('#state').textContent,'Только чтение');
 assert.equal(doc.querySelector('#manual-navigation').hidden,false);
 assert.ok(doc.querySelectorAll('#manual-contents button').length>8);
 assert.ok([...doc.querySelectorAll('#manual-contents button')].some(button=>button.textContent==='Установка и обновление'));
 assert.equal(doc.querySelectorAll('#manual-contents button').length,doc.querySelectorAll('#preview h1,#preview h2,#preview h3').length);
 for(const mode of ['edit','split'])assert.equal(doc.querySelector(`[data-mode=${mode}]`).disabled,true);
 for(const name of ['edit','split','save','saveAs','undo','redo','paste','cut','replace','find'])await window.nativeCommand(name);
 assert.equal(doc.querySelector('main').dataset.mode,'preview');
 assert.equal(writes.length,0);
 click('manual');assert.equal(doc.querySelectorAll('[role=tab]').length,2);
 for(const button of doc.querySelectorAll('[data-panel]')){assert.equal(button.disabled,true);button.click();assert.equal(doc.querySelector('#manual-navigation').hidden,false);}
 doc.querySelector(`[data-tab="${original}"]`).click();await tick();
 assert.equal(editor.value,'# Мой файл');assert.equal(editor.readOnly,false);
 for(const button of doc.querySelectorAll('[data-panel]'))assert.equal(button.disabled,false);
 assert.equal(doc.querySelector('#manual-navigation').hidden,true);
 assert.equal(doc.querySelector('#calendar').hidden,false);
 doc.querySelector(`[data-tab="${manual}"]`).click();await tick();
 assert.equal(doc.querySelector('#manual-navigation').hidden,false);
 assert.ok(sessions.every(([paths,activePath])=>paths.length===0 && activePath===''));
 click('closeTab');await tick();
 assert.equal(doc.querySelectorAll('[role=tab]').length,1);
 for(const button of doc.querySelectorAll('[data-panel]'))assert.equal(button.disabled,false);
 assert.equal(doc.querySelector('#manual-navigation').hidden,true);
 assert.equal(editor.value,'# Мой файл');
 assert.equal(doc.querySelector('main').dataset.mode,'split');
 dom.window.close();
});

test('режим независим для md и puml и сохраняется при переходах через инструкцию', async () => {
 let opened={path:'/tmp/mode.md',text:'# Markdown'};
 const {dom,doc,window,click}=setup({Open:async()=>opened});
 click('open');await tick();
 const md=doc.querySelector('.tab.active [role=tab]').dataset.tab;
 doc.querySelector('[data-mode=edit]').click();
 opened={path:'/tmp/mode.puml',text:'@startuml\nAlice -> Bob\n@enduml'};
 click('open');await tick();
 const puml=doc.querySelector('.tab.active [role=tab]').dataset.tab;
 assert.equal(doc.querySelector('main').dataset.mode,'split');
 for(const [mdMode,pumlMode] of [['edit','preview'],['preview','edit'],['split','split']]) {
  await window.nativeCommand('activate',Number(md));doc.querySelector(`[data-mode=${mdMode}]`).click();
  await window.nativeCommand('activate',Number(puml));doc.querySelector(`[data-mode=${pumlMode}]`).click();
  await window.nativeCommand('activate',Number(md));assert.equal(doc.querySelector('main').dataset.mode,mdMode);
  click('manual');assert.equal(doc.querySelector('main').dataset.mode,'preview');
  await window.nativeCommand('activate',Number(puml));assert.equal(doc.querySelector('main').dataset.mode,pumlMode);
  await window.nativeCommand('activate',Number(md));assert.equal(doc.querySelector('main').dataset.mode,mdMode);
 }
 dom.window.close();
});

test('пространство: контекстные меню защищают системные каталоги и показывают восстановление',async()=>{
 const state={root:'/space',nodes:[{path:'Общее',name:'Общее',directory:true},{path:'Личное',name:'Личное',directory:true},{path:'Корзина',name:'Корзина',directory:true,children:[{path:'Корзина/id',name:'develop',directory:true}]}],trash:[{id:'id',original:'develop'}]};
 const {dom,doc}=setup({RestoreSession:async()=>({documents:[]}),WorkspaceLast:async()=>'/space',WorkspaceOpen:async()=>state});await tick();await tick();
 const menu=path=>{doc.querySelector(`[data-path="${path}"]`).dispatchEvent(new dom.window.MouseEvent('contextmenu',{bubbles:true,cancelable:true}));return doc.querySelector('.workspace-context')?.textContent||'';};
 assert.equal(doc.querySelector('.workspace-actions'),null);
 assert.doesNotMatch(menu('Общее'),/Переименовать|Удалить|Переместить/);
 assert.equal(menu('Корзина'),'Цвет названия…');
 assert.match(menu('Личное'),/Переименовать/);assert.doesNotMatch(menu('Личное'),/Переместить/);
 assert.match(menu('Корзина/id'),/Восстановить/);assert.match(menu('Корзина/id'),/Удалить/);
 assert.equal(doc.querySelector('[data-path="Общее"]').draggable,false);
 dom.window.close();
});

test('Git каталога в пространстве: создание, добавление без диалога, запоздалый ответ и обновление панели',async()=>{
 const state={root:'/ws',nodes:[{name:'src',path:'src',directory:true,children:[{name:'a.md',path:'src/a.md'}]},
  {name:'Корзина',path:'Корзина',directory:true}]};
 let resolve,initialized=false,refreshes=0;
 const calls=[],checks=[];
 const {dom,doc,window}=setup({
  WorkspaceLast:async()=>state.root,WorkspaceOpen:async()=>state,
  RestoreWorkspaceSession:async()=>({documents:[{path:'/ws/src/a.md',text:'начало'}]}),
  WorkspaceRefresh:async()=>{refreshes++;return state;},
  GitInfo:async()=>initialized?{root:'/ws/src',name:'src',branch:'main'}:{},
  GitWorkspaceMenu:async(root,path,dir)=>{
   if(!dir)return {};
   checks.push([root,path]);
   if(path==='')return new Promise(r=>{resolve=r;});
   return initialized?{root:'/ws/src'}:{root:'',init:true};
  },
  GitWorkspaceRun:async(...args)=>{calls.push(args);initialized=true;},
 });
 const menu=async path=>{
  doc.querySelector('#space [data-path="'+path+'"]').dispatchEvent(new window.MouseEvent('contextmenu',{bubbles:true,cancelable:true}));
  await tick();return doc.querySelector('.workspace-context');
 };
 try{
  await tick();await tick();
  assert.equal(doc.querySelector('.git-bar').hidden,true);
  assert.equal((await menu('src/a.md')).querySelector('.workspace-git button'),null);
  assert.equal((await menu('Корзина')).querySelector('.workspace-git'),null);
  await menu('');const current=await menu('src');resolve({root:'/ws'});await tick();
  assert.deepEqual(checks,[['/ws',''],['/ws','src']]);
  const group=current.querySelector('.workspace-git');
  assert.equal(group.previousElementSibling.tagName,'HR');
  assert.equal(group.previousElementSibling.previousElementSibling.textContent,'Создать майнд-карту');
  assert.equal(group.textContent,'Создать Git репозиторий');
  group.querySelector('button').click();await tick();
  assert.equal(refreshes,1);assert.equal(doc.querySelector('.git-bar').hidden,false);
  const add=(await menu('src')).querySelector('.workspace-git button');
  assert.equal(add.textContent,'Добавить файлы в Git');
  add.click();await tick();
  assert.equal(doc.querySelector('dialog[open]'),null);
  assert.deepEqual(calls,[['/ws','src',true,'','init'],['/ws','src',true,'/ws/src','add']]);
 }finally{dom.window.close();}
});

test('Git файлов дерева: отмена только для изменённых и удалённых, новые снимаются с индекса',async()=>{
 const names=['clean','new','added','modified','staged','partial','editedNew','ignored','conflict','stale'];
 const changes=[['new','??'],['added','A '],['modified',' M'],['staged','M '],['partial','MM'],
  ['editedNew','AM'],['ignored','!!'],['conflict','UU'],['stale','??'],['gone',' D']];
 const state={root:'/ws',nodes:names.map(name=>({name,path:name}))};
 const calls=[],requests=[];
 const {dom,doc,window}=setup({
  WorkspaceLast:async()=>state.root,WorkspaceOpen:async()=>state,WorkspaceRefresh:async()=>state,
  RestoreWorkspaceSession:async()=>({documents:[{path:'/ws/clean',text:'другой файл'}]}),
  GitWorkspaceStatus:async()=>changes.map(([path,status])=>({path,status})),
  GitWorkspaceMenu:async(root,rel)=>({root,untracked:rel==='new',added:['added','editedNew',''].includes(rel)}),
  GitWorkspaceRun:async(...args)=>calls.push(args),
  GitInfo:async()=>({root:'/ws',name:'ws',head:'1234567890',branch:'main'}),
  GitRun:async q=>{requests.push(q);return 'token';},
 });
 const menu=async name=>{
  doc.querySelector('#space [data-'+(name==='gone'?'deleted-':'')+'path="'+name+'"]').dispatchEvent(new window.MouseEvent('contextmenu',{bubbles:true,cancelable:true}));
  await tick();return [...doc.querySelectorAll('.workspace-context [aria-label=Git] button,.workspace-context[aria-label=Git] button')];
 };
 try{
  await tick();await tick();
  for(const name of names){
   const items=await menu(name),labels=items.map(b=>b.textContent);
   const expected=['Добавить в .gitignore'];
   if(name==='new')expected.unshift('Добавить в Git');
   if(['added','editedNew'].includes(name))expected.push('Удалить из Git');
   if(['modified','staged','partial'].includes(name))expected.push('Отменить изменения');
   assert.deepEqual(labels,expected,name);
  }
  (await menu('new'))[0].click();await tick();
  (await menu('new'))[1].click();await tick();
  (await menu('added')).at(-1).click();await tick();
  const all=(await menu('')).at(-1);
  assert.equal(all.textContent,'Удалить все новые из Git');all.click();await tick();
  assert.deepEqual(calls,[['/ws','new',false,'/ws','add'],['/ws','new',false,'/ws','ignore'],
    ['/ws','added',false,'/ws','unstageNew'],['/ws','',true,'/ws','unstageNew']]);
  (await menu('modified')).at(-1).click();await tick();
  assert.equal(requests[0].file,'/ws/modified');assert.equal(requests[0].action,'rollbackPreview');
  doc.querySelector('.git-actions button').click();
  const deleted=await menu('gone');
  assert.deepEqual(deleted.map(b=>b.textContent),['Отменить изменения']);
  deleted[0].click();await tick();
  assert.equal(requests.length,2);assert.equal(requests[1].file,'/ws/gone');
  doc.querySelector('.git-actions .git-danger').click();await tick();
  assert.equal(requests.length,3);assert.equal(requests[2].action,'rollback');
  assert.equal(requests[2].file,'/ws/gone');assert.deepEqual([...requests[2].paths],['gone']);
  assert.equal(requests[2].token,'token');assert.ok(requests[2].confirm);
 }finally{dom.window.close();}
});

async function gitSelectionFixture(t,groups,active='/ws/note.md'){
 const state={root:'/ws',nodes:['lib','pkg'].map(dir=>({path:dir,name:dir,directory:true,
  children:['a','b','c'].map(name=>({path:dir+'/'+name,name}))}))};
 const checks=[],calls=[],requests=[];
 const {dom,doc,window,editor}=setup({
  WorkspaceLast:async()=>state.root,WorkspaceOpen:async()=>state,WorkspaceRefresh:async()=>state,
  RestoreWorkspaceSession:async()=>({documents:[{path:active,text:'исходный текст'}]}),
  GitWorkspaceFiles:async(root,paths)=>{checks.push([root,[...paths]]);return groups();},
  GitWorkspaceFilesRun:async(root,paths,repo,action)=>{calls.push([root,[...paths],repo,action]);return paths.length;},
  GitInfo:async path=>({root:path.startsWith('/ws/lib')?'/ws/lib':'/ws',head:'1234567890',branch:'main'}),
  GitRun:async q=>{requests.push(q);return 'snapshot';},
 });
 t.after(()=>dom.window.close());
 await tick();await tick();
 const mouse=(path,type,keys={})=>doc.querySelector('#space [data-path="'+path+'"]')
  .dispatchEvent(new window.MouseEvent(type,{bubbles:true,cancelable:true,...keys}));
 const selected=()=>[...doc.querySelectorAll('#space .tree-file[aria-selected=true]')].map(row=>row.dataset.path);
 const buttons=()=>[...doc.querySelectorAll('.workspace-context [aria-label=Git] button')];
 const menu=async(path='lib/b')=>{mouse(path,'contextmenu');await tick();return buttons();};
 // Диапазон пересекает границу каталогов, последний файл добавлен через один.
 mouse('lib/a','click',{ctrlKey:true});
 mouse('pkg/a','click',{shiftKey:true});
 mouse('pkg/c','click',{ctrlKey:true});
 assert.deepEqual(selected(),['lib/a','lib/b','lib/c','pkg/a','pkg/c']);
 assert.equal(doc.querySelectorAll('[role=tab]').length,1);
 return {doc,window,editor,mouse,selected,buttons,menu,checks,calls,requests};
}

test('Git выделения: в каждую команду попадают только подходящие пути, выбор сохраняется',async t=>{
 const {menu,checks,calls,selected}=await gitSelectionFixture(t,()=>[
  {root:'/ws',untracked:[0,4],ignore:[0,3,4],added:[2],modified:[3]},
 ]);
 const paths=selected();
 const labels=['Добавить в Git','Добавить в .gitignore','Удалить из Git','Отменить изменения'];
 for(const name of labels.slice(0,3)){
  const items=await menu();
  assert.deepEqual(checks.at(-1),['/ws',paths]);
  assert.deepEqual(items.map(b=>b.textContent),labels);
  items.find(b=>b.textContent===name).click();await tick();
  assert.deepEqual(selected(),paths);
 }
 assert.deepEqual(calls,[
  ['/ws',['lib/a','pkg/c'],'/ws','add'],
  ['/ws',['lib/a','pkg/a','pkg/c'],'/ws','ignore'],
  ['/ws',['lib/c'],'/ws','unstageNew'],
 ]);
});

test('Git выделения: запоздалый ответ не добавляет команды в меню без подходящих файлов',async t=>{
 let finish;
 const {doc,menu,mouse,buttons,checks}=await gitSelectionFixture(t,()=>finish?[]:new Promise(resolve=>{finish=resolve;}));
 await menu();
 mouse('lib/a','click',{ctrlKey:true});
 assert.deepEqual(await menu('pkg/a'),[]);
 assert.equal(checks.length,2);
 finish([{root:'/ws',untracked:[0]}]);await tick();
 assert.deepEqual(buttons(),[]);
 assert.deepEqual([...doc.querySelectorAll('.workspace-context button')].map(b=>b.textContent),['Переместить','Удалить']);
});

test('Git выделения: несохранённый .gitignore в последней группе блокирует запись во всех',async t=>{
 const {menu,editor,window,doc,calls}=await gitSelectionFixture(t,()=>[
  {root:'/ws/lib',ignore:[0,1]},{root:'/ws/pkg',ignore:[4]},
 ],'/ws/pkg/.gitignore');
 editor.value='*.tmp';editor.dispatchEvent(new window.Event('input'));
 (await menu()).find(b=>b.textContent==='Добавить в .gitignore').click();await tick();
 assert.deepEqual(calls,[]);
 assert.match(doc.querySelector('#status').textContent,/Сначала сохраните правки в \.gitignore/);
 assert.equal(editor.value,'*.tmp');
});

test('Git выделения: после отказа в другом репозитории виден итог первой группы и ошибка',async t=>{
 const {menu,window,doc,calls}=await gitSelectionFixture(t,()=>[
  {root:'/ws/lib',ignore:[0,1,2]},{root:'/ws/pkg',ignore:[3,4]},
 ]);
 const bridge=window.go.desktop.Commands;
 const write=bridge.GitWorkspaceFilesRun;
 bridge.GitWorkspaceFilesRun=async(...args)=>{
  if(args[2]==='/ws/pkg')throw Error('отказ в записи');
  await write(...args);
  return 2; // Третий путь уже попал под правило между открытием меню и записью.
 };
 (await menu()).find(b=>b.textContent==='Добавить в .gitignore').click();await tick();
 assert.deepEqual(calls,[['/ws',['lib/a','lib/b','lib/c'],'/ws/lib','ignore']]);
 assert.match(doc.querySelector('#status').textContent,/Обработано файлов: 2 из 5\. отказ в записи/);
});

test('Git выделения: при нулевом результате и отсутствии подходящих путей нет повторной записи',async t=>{
 let covered=false;
 const {menu,window,doc}=await gitSelectionFixture(t,()=>[
  {root:'/ws/lib',ignore:covered?null:[0,2],modified:null,untracked:[],added:null},
 ]);
 window.go.desktop.Commands.GitWorkspaceFilesRun=async()=>{covered=true;return 0;};
 const items=await menu();
 assert.deepEqual(items.map(b=>b.textContent),['Добавить в .gitignore']);
 items[0].click();await tick();
 assert.match(doc.querySelector('#status').textContent,/Обработано файлов: 0 из 5\./);
 assert.deepEqual(await menu(),[]);
});

test('Git выделения: добавление по репозиториям и один диалог отката для файлов выбранного репозитория',async t=>{
 const {menu,doc,calls,requests}=await gitSelectionFixture(t,()=>[
  {root:'/ws/lib',untracked:[0],modified:[1,2]},
  {root:'/ws/pkg',untracked:[3],modified:[4]},
 ]);
 (await menu()).find(b=>b.textContent==='Добавить в Git').click();await tick();
 assert.deepEqual(calls,[['/ws',['lib/a'],'/ws/lib','add'],['/ws',['pkg/a'],'/ws/pkg','add']]);
 const rollback=(await menu()).filter(b=>b.textContent.startsWith('Отменить изменения'));
 assert.equal(rollback.length,2);
 rollback.find(b=>b.textContent.includes('lib')).click();await tick();
 assert.deepEqual(requests.map(q=>q.action),['rollbackPreview']);
 assert.equal(doc.querySelectorAll('dialog[open]').length,1);
 assert.equal(doc.querySelector('.git-preview').textContent,'b\nc');
 doc.querySelector('.git-actions .git-danger').click();await tick();
 assert.deepEqual(requests.map(q=>q.action),['rollbackPreview','rollback']);
 for(const q of requests){
  assert.equal(q.root,'/ws/lib');
  assert.deepEqual([...q.paths],['b','c']);
 }
 assert.equal(requests[1].token,'snapshot');assert.equal(requests[1].confirm,true);
});

test('пространство: внешний перенос файла отдаёт один локальный URI и только копирование',async()=>{
 const file={name:'тест #3% +.md',path:'docs/тест #3% +.md'};
 const encoded='docs/'+encodeURIComponent(file.name);
 for(const [root,base] of [
  ['/tmp/a ?\\b','file:///tmp/a%20%3F%5Cb/'],
  ['C:\\My work','file:///C:/My%20work/'],
  ['\\\\server\\share','file://server/share/']
 ]){
  const state={root,nodes:[{name:'docs',path:'docs',directory:true,children:[file]},
   {name:'link',path:'link',blocked:true},{name:'Корзина',path:'Корзина',directory:true,children:[{name:'x',path:'Корзина/x'}]}]};
  const {dom,doc}=setup({WorkspaceLast:async()=>root,WorkspaceOpen:async()=>state});
  try{
   await tick();await tick();
   const row=path=>doc.querySelector('[data-path="'+path+'"]');
   const drag=path=>{
    const items={},dataTransfer={setData:(k,v)=>items[k]=v};
    row(path).ondragstart({dataTransfer});
    row(path).ondragend();
    return {items,effect:dataTransfer.effectAllowed};
   };
   assert.deepEqual(drag(file.path),{items:{'text/uri-list':base+encoded},effect:'copy'});
   assert.equal(drag('docs').items['text/uri-list'],undefined);
   assert.equal(drag('Корзина/x').items['text/uri-list'],undefined);
   assert.equal(row('link').draggable,false);
  }finally{dom.window.close();}
 }
});

test('пространство: перетаскивание корневых каталогов и перемещение открытого файла сохраняют историю',async()=>{
 const calls=[];const state={root:'/space',nodes:[{path:'Общее',name:'Общее',directory:true,children:[{path:'Общее/a.md',name:'a.md'}]},{path:'Личное',name:'Личное',directory:true},{path:'Работа',name:'Работа',directory:true},{path:'Корзина',name:'Корзина',directory:true}],trash:[]};
 const {dom,doc,editor,window,click}=setup({RestoreSession:async()=>({documents:[{path:'/space/Общее/a.md',text:'старый'}]}),RememberSession:async()=>{},WorkspaceLast:async()=>'/space',WorkspaceOpen:async()=>state,WorkspaceChange:async(...args)=>{calls.push(args);return state;},Save:async(path,text)=>({path,text})});await tick();await tick();
 const drag=(from,to)=>{const source=doc.querySelector(`[data-path="${from}"]`),target=doc.querySelector(`[data-path="${to}"]`);source.ondragstart({dataTransfer:{setData(){}}});target.ondragover({stopPropagation(){},preventDefault(){}});return target;};
 let target=drag('Работа','Личное');assert.ok(target.classList.contains('workspace-insert'));target.ondrop({preventDefault(){},stopPropagation(){}});await tick();assert.deepEqual(calls[0],['reorder','Работа','Личное']);
 editor.value='новый';editor.dispatchEvent(new window.Event('input'));
 target=drag('Общее/a.md','Личное');assert.ok(target.classList.contains('workspace-drop'));target.ondrop({preventDefault(){},stopPropagation(){}});await tick();await tick();
 assert.deepEqual(calls.at(-1),['move','Общее/a.md','Личное']);assert.equal(doc.querySelector('.tab.active [role=tab]').dataset.hint,'/space/Личное/a.md');assert.equal(editor.value,'новый');click('undo');assert.equal(editor.value,'старый');dom.window.close();
});

test('цвет каталога: выбор, сохранение, отмена, сброс и иконки обоих деревьев',async()=>{
 const state={root:'/tmp/colors',nodes:[{name:'Общее',path:'Общее',directory:true,children:[{name:'a.md',path:'Общее/a.md'},{name:'a.puml',path:'Общее/a.puml'},{name:'a.txt',path:'Общее/a.txt'},{name:'a.bin',path:'Общее/a.bin'}]},{name:'Корзина',path:'Корзина',directory:true,children:[]}]};
 const {dom,window,doc,click}=setup({RestoreSession:async()=>({documents:[]}),WorkspaceLast:async()=>state.root,WorkspaceOpen:async()=>state,Open:async()=>({path:'/tmp/colors/Общее/a.md',text:'# Цвет'})});
 try{
 await tick();await tick();click('open');await tick();
 const row=doc.querySelector('#space [data-path="Общее"]'),trash=doc.querySelector('#space [data-path="Корзина"]');
 assert.equal(row.style.color,'rgb(233, 148, 54)');assert.equal(trash.style.color,'rgb(88, 185, 232)');assert.ok(trash.querySelector('.trash-icon'));
 assert.deepEqual([...doc.querySelectorAll('#space .file-icon')].map(x=>x.dataset.kind),['md','puml','txt','file']);
 const menu=()=>{row.dispatchEvent(new window.MouseEvent('contextmenu',{bubbles:true}));[...doc.querySelectorAll('.workspace-context button')].find(x=>x.textContent==='Цвет названия…').click();};
 const press=text=>[...doc.querySelectorAll('.directory-color-dialog button')].find(x=>x.textContent===text).click();
 menu();doc.querySelector('input[type=color]').value='#aabbcc';press('Применить');await tick();
 assert.equal(JSON.parse(window.localStorage.getItem('stroka.directory-colors'))['/tmp/colors/Общее'],'#aabbcc');
 assert.equal(doc.querySelector('#file-tree [data-directory="/tmp/colors/Общее"]').style.color,'rgb(170, 187, 204)');
 menu();doc.querySelector('input[type=color]').value='#ffffff';press('Отмена');await tick();assert.equal(row.style.color,'rgb(170, 187, 204)');
 menu();press('По умолчанию');assert.equal(row.style.color,'rgb(233, 148, 54)');assert.deepEqual(JSON.parse(window.localStorage.getItem('stroka.directory-colors')),{});
 }finally{dom.window.close();}
});


test('меню PlantUML: восемь типов, переключение, вставка и отмена, режим просмотра',async()=>{
 const {dom,window,doc,editor,click}=setup({Open:async()=>({path:'/tmp/menu.puml',text:'@startuml\nAlice -> Bob: Запрос\n@enduml\n'})});
 try{
 click('open');await tick();
 const menus=[...doc.querySelectorAll('#puml-tools > details')];assert.equal(menus.length,8);
 assert.ok(doc.querySelectorAll('[data-puml]').length>=100);
 menus[0].querySelector('summary').click();assert.equal(menus[0].open,true);
 menus[1].querySelector('summary').dispatchEvent(new window.MouseEvent('mouseenter'));assert.equal(menus[0].open,false);assert.equal(menus[1].open,true);
 doc.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));assert.ok(menus.every(x=>!x.open));
 const original=editor.value;editor.setSelectionRange(10,10);
 doc.querySelector('[data-puml=seq-activation]').click();assert.match(editor.value,/activate Bob/);click('undo');assert.equal(editor.value,original);click('redo');assert.match(editor.value,/deactivate Bob/);
 click('preview');assert.ok([...doc.querySelectorAll('[data-puml]')].every(x=>x.disabled));
 const before=editor.value;doc.querySelector('[data-puml=state-diagram]').click();assert.equal(editor.value,before);
 click('edit');assert.ok([...doc.querySelectorAll('[data-puml]')].every(x=>!x.disabled));
 menus[0].querySelector('summary').click();doc.querySelector('[data-command=manual]').click();await tick();assert.ok(menus.every(x=>!x.open));
 }finally{dom.window.close();}
});

test('пространство: стандартный серый, прежние Общее/Корзина и выбранный цвет',async()=>{
 const state={root:'/colors',nodes:[{name:'Общее',path:'Общее',directory:true},{name:'Личное',path:'Личное',directory:true,children:[{name:'Вложенный',path:'Личное/Вложенный',directory:true}]},{name:'Работа',path:'Работа',directory:true},{name:'Корзина',path:'Корзина',directory:true}]};
 const {dom,doc}=setup({RestoreSession:async()=>({documents:[]}),WorkspaceLast:async()=>state.root,WorkspaceOpen:async()=>state},{'stroka.directory-colors':JSON.stringify({'/colors/Работа':'#abcdef'})});
 try{await tick();await tick();
 const color=path=>doc.querySelector('#space [data-path="'+path+'"]').style.color;
 assert.equal(color('Общее'),'rgb(233, 148, 54)');assert.equal(color('Корзина'),'rgb(88, 185, 232)');
 assert.equal(color('Личное'),'var(--directory-gray)');assert.equal(color('Личное/Вложенный'),'var(--directory-gray)');assert.equal(color('Работа'),'rgb(171, 205, 239)');
 assert.ok(doc.querySelector('.workspace-path'));
 }finally{dom.window.close();}
});


test('масштабы изолированы для вкладок md/puml/инструкции и восстанавливаются для пути',async()=>{
 let current={path:'/tmp/zoom-a.md',text:'# A'};
 const {dom,window,doc,editor,click}=setup({Open:async()=>current,Save:async(path,text,saveAs)=>({path:saveAs?'/tmp/zoom-copy.md':path,text})},{'stroka.preview-zoom':'50'});
 const wheel=(target,deltaY)=>doc.querySelector(target).dispatchEvent(new window.WheelEvent('wheel',{ctrlKey:true,deltaY,bubbles:true,cancelable:true}));
 const scales=()=>[doc.querySelector('#zoom').textContent,doc.querySelector('#preview-zoom').textContent];
 let saved;
 try{
 click('open');await tick();const aId=doc.querySelector('.tab.active [role=tab]').dataset.tab;
 wheel('#editor',-100);wheel('#preview',-100);wheel('#preview',-100);assert.deepEqual(scales(),['110%','Просмотр: 120%']);
 current={path:'/tmp/zoom-b.puml',text:'@startuml\nAlice -> Bob\n@enduml'};click('open');await tick();const bId=doc.querySelector('.tab.active [role=tab]').dataset.tab;
 assert.deepEqual(scales(),['100%','Просмотр: 100%']);wheel('#editor',100);wheel('#preview',100);assert.deepEqual(scales(),['90%','Просмотр: 90%']);
 await window.nativeCommand('activate',Number(aId));assert.deepEqual(scales(),['110%','Просмотр: 120%']);
 click('manual');wheel('#preview',-100);assert.deepEqual(scales(),['100%','Просмотр: 110%']);
 await window.nativeCommand('activate',Number(bId));assert.deepEqual(scales(),['90%','Просмотр: 90%']);
 doc.querySelector('#zoom').click();doc.querySelector('#preview-zoom').click();assert.deepEqual(scales(),['100%','Просмотр: 100%']);
 await window.nativeCommand('activate',Number(aId));assert.deepEqual(scales(),['110%','Просмотр: 120%']);assert.equal(editor.value,'# A');
 click('new');await tick();assert.deepEqual(scales(),['100%','Просмотр: 100%']);wheel('#editor',100);
 await window.nativeCommand('activate',Number(aId));assert.deepEqual(scales(),['110%','Просмотр: 120%']);
 click('saveAs');await tick();assert.deepEqual(JSON.parse(window.localStorage.getItem('stroka.tab-zoom'))['/tmp/zoom-copy.md'],{editor:110,preview:120,split:50});
 saved=window.localStorage.getItem('stroka.tab-zoom');assert.deepEqual(JSON.parse(saved)['/tmp/zoom-a.md'],{editor:110,preview:120,split:50});
 }finally{dom.window.close();}
 const reopened=setup({Open:async()=>({path:'/tmp/zoom-a.md',text:'# A'})},{'stroka.tab-zoom':saved});
 try{reopened.click('open');await tick();assert.equal(reopened.doc.querySelector('#zoom').textContent,'110%');assert.equal(reopened.doc.querySelector('#preview-zoom').textContent,'Просмотр: 120%');}finally{reopened.dom.window.close();}
});

test('экспорт PNG: меню только на готовой схеме, имя/каталог, отмена и ошибка',async()=>{
 const calls=[];let result='/exports/schema.png',failure=false;
 const {dom,window,doc,click}=setup({Open:async()=>({path:'/tmp/export.puml',text:'@startuml\nAlice -> Bob\n@enduml'}),RenderPlantUML:async()=> 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxMCIgaGVpZ2h0PSIxMCIvPg==',ExportPNG:async(...args)=>{calls.push(args);if(failure)throw Error('нет места');return result;}});
 try{
 click('open');await tick();doc.querySelector('#preview').dispatchEvent(new window.MouseEvent('contextmenu',{bubbles:true}));assert.equal(doc.querySelector('.diagram-context'),null);
 await new Promise(r=>setTimeout(r,400));const image=doc.querySelector('.plantuml-diagram');Object.defineProperty(image,'naturalWidth',{value:10});
 window.Image=class {naturalWidth=10;naturalHeight=10;set src(value){queueMicrotask(()=>this.onload());}};
 window.HTMLCanvasElement.prototype.getContext=()=>({drawImage(){}});window.HTMLCanvasElement.prototype.toDataURL=()=> 'data:image/png;base64,UE5H';
 const menu=()=>{image.dispatchEvent(new window.MouseEvent('contextmenu',{bubbles:true,clientX:10,clientY:10}));return doc.querySelector('.diagram-context button');};
 assert.equal(menu().textContent,'Экспорт в PNG');doc.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));assert.equal(doc.querySelector('.diagram-context'),null);
 menu().click();await tick();await tick();assert.equal(calls.length,1);assert.deepEqual(calls[0].slice(1),['export.png','/tmp']);assert.match(doc.querySelector('#status').textContent,/PNG сохранён/);
 result='';menu().click();await tick();assert.equal(calls.length,2);
 failure=true;menu().click();await tick();assert.match(doc.querySelector('#status').textContent,/нет места/);
 assert.equal(doc.querySelector('#editor').value,'@startuml\nAlice -> Bob\n@enduml');
 }finally{dom.window.close();}
});

test('изображение: только просмотр, все режимы заблокированы, сохранение и правка недоступны', async () => {
 let writes=0;
 const imageURL='data:image/svg+xml;base64,'+Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="30" height="20"><text>тест</text></svg>').toString('base64');
 const {dom,window,doc,editor,click}=setup({Open:async()=>({path:'/tmp/рисунок.svg',format:'image',text:'',imageURL}),Save:async()=>{writes++;}});
 click('open');await tick();
 assert.equal(doc.querySelector('main').dataset.mode,'preview');
 assert.ok(editor.readOnly);
 assert.ok([...doc.querySelectorAll('button[data-mode]')].every(b=>b.disabled));
 assert.equal(doc.querySelector('#preview img').getAttribute('src'),imageURL);
 assert.equal(doc.querySelector('#preview svg'),null);
 assert.equal(doc.querySelector('#document-format').textContent,'Изображение');
 assert.equal(doc.querySelector('#state').textContent,'Только чтение');
 for(const name of ['edit','split','preview','save','saveAs','undo','redo','paste','find','replace'])await window.nativeCommand(name);
 assert.equal(doc.querySelector('main').dataset.mode,'preview');assert.equal(writes,0);
 editor.value='подмена';editor.dispatchEvent(new window.Event('input'));assert.equal(editor.value,'');
 click('new');await tick();assert.equal(doc.querySelector('main').dataset.mode,'edit');
 assert.ok([...doc.querySelectorAll('button[data-mode]')].every(b=>!b.disabled));
 doc.querySelectorAll('[role=tab]')[1].click();await tick();assert.equal(doc.querySelector('main').dataset.mode,'preview');assert.ok(editor.readOnly);
 click('closeTab');await tick();assert.equal(doc.querySelector('#confirm').open,false);
 dom.window.close();
});

test('обычный текст: только редактирование, без Markdown, вставка TSV и сохранение расширения', async () => {
 const writes=[];
 const text='# Заголовок\n<script>текст</script>\n**Обычный текст**';
 const {dom,window,doc,editor,click}=setup({Open:async()=>({path:'/tmp/config.json',text}),SaveTyped:async(path,text,saveAs,occupied,format)=>{writes.push({path,text,format});return {path,text};}});
 click('open');await tick();assert.equal(editor.value,text);assert.equal(editor.readOnly,false);
 assert.equal(doc.querySelector('main').dataset.mode,'edit');
 assert.ok([...doc.querySelectorAll('button[data-mode]')].every(b=>b.disabled));
 assert.equal(doc.querySelector('#highlight-content').textContent,text+'\n');
 assert.equal(doc.querySelector('#highlight-content span'),null);
 assert.equal(doc.querySelector('#highlight-content script'),null);
 for(const name of ['preview','split','edit'])await window.nativeCommand(name);
 assert.equal(doc.querySelector('main').dataset.mode,'edit');
 const paste=new window.Event('paste',{bubbles:true,cancelable:true});Object.defineProperty(paste,'clipboardData',{value:{getData:()=> 'А\tБ\n1\t2'}});
 editor.setSelectionRange(text.length,text.length);editor.dispatchEvent(paste);
 assert.equal(editor.value,text+'А\tБ\n1\t2');
 await window.nativeCommand('undo');assert.equal(editor.value,text);
 await window.nativeCommand('redo');assert.equal(editor.value,text+'А\tБ\n1\t2');
 click('save');await tick();assert.deepEqual(writes,[{path:'/tmp/config.json',text:text+'А\tБ\n1\t2',format:'text'}]);
 click('new');await tick();assert.equal(doc.querySelector('#document-format').textContent,'Текст');
 click('manual');await tick();assert.equal(doc.querySelector('main').dataset.mode,'preview');
 doc.querySelectorAll('[role=tab]')[1].click();await tick();assert.equal(doc.querySelector('main').dataset.mode,'edit');assert.equal(editor.readOnly,false);
 dom.window.close();
});

test('восстановление изображения и текста удерживает фиксированные режимы и не делает файлы измененными', async () => {
 const imageURL='data:image/png;base64,iVBORw0KGgo=';
 const {dom,doc,editor}=setup({RestoreSession:async()=>({documents:[{path:'/a.txt',text:'обычный текст',format:'text'},{path:'/a.png',text:'',format:'image',imageURL}],activePath:'/a.png'}),RememberSession:async()=>{}});
 await tick();await tick();assert.equal(doc.querySelector('main').dataset.mode,'preview');assert.equal(doc.querySelector('#state').textContent,'Только чтение');
 doc.querySelectorAll('[role=tab]')[0].click();await tick();assert.equal(editor.value,'обычный текст');assert.equal(doc.querySelector('main').dataset.mode,'edit');assert.equal(doc.querySelector('#state').textContent,'Сохранён');
 dom.window.close();
});

test('контекстное меню Навигации создает объекты именно в каталоге вызова', async () => {
 const calls=[];
 const {dom,window,doc,click}=setup({Open:async()=>({path:'/tmp/notes/a.md',text:'# Файл'}),
  CreateFile:async(parent,name)=>{calls.push(['file',parent,name]);return {path:parent+'/'+name,text:'',format:'text'};},
  CreateDirectory:async(parent,name)=>{calls.push(['directory',parent,name]);return parent+'/'+name;},
  CreateMarkdown:async(parent,name)=>{calls.push(['md',parent,name]);return {path:parent+'/'+name+'.md',text:''};},
  CreatePlantUML:async(parent,name)=>{calls.push(['puml',parent,name]);return {path:parent+'/'+name+'.puml',text:''};},
 });
 click('open');await tick();
 for(const [kind,title,name,target] of [['directory','Создать каталог','новый','/tmp'],['file','Создать файл','Dockerfile','/tmp/notes'],['md','Создать Markdown','текст','/tmp/notes'],['puml','Создать PlantUML','схема','/tmp']]) {
  const row=[...doc.querySelectorAll('#file-tree summary')].find(r=>r.dataset.directory===target);
  const event=kind==='puml'?new window.KeyboardEvent('keydown',{bubbles:true,key:'F10',shiftKey:true}):new window.MouseEvent('contextmenu',{bubbles:true});
  row.dispatchEvent(event);
  assert.deepEqual([...doc.querySelectorAll('.workspace-context button')].map(b=>b.textContent),['Создать каталог','Создать файл','Создать Markdown','Создать PlantUML','Создать майнд-карту','Цвет названия…']);
  [...doc.querySelectorAll('.workspace-context button')].find(b=>b.textContent===title).click();
  assert.ok(doc.querySelector('#create-entry').open);assert.equal(doc.querySelector('#create-parent').textContent,target);
  assert.equal(doc.querySelector('.workspace-context'),null);
  doc.querySelector('#entry-name').value=name;doc.querySelector('#create-form').dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));await tick();
  assert.deepEqual(calls.at(-1),[kind,target,name]);assert.equal(doc.querySelector('#create-entry').open,false);
 }
 assert.equal(doc.querySelector('#document-format').textContent,'PlantUML');
 dom.window.close();
});

test('разделитель изолирован по вкладкам и сохраняется с масштабами по пути',async()=>{
 let current={path:'/tmp/a.md',text:'# A'};let preferences;
 const first=setup({Open:async()=>current});
 const {dom,window,doc,click}=first;
 const value=()=>doc.querySelector('#splitter').getAttribute('aria-valuenow');
 const key=name=>doc.querySelector('#splitter').dispatchEvent(new window.KeyboardEvent('keydown',{key:name,bubbles:true,cancelable:true}));
 try{
  click('open');await tick();const a=Number(doc.querySelector('.tab.active [role=tab]').dataset.tab);
  key('End');assert.equal(value(),'80');
  current={path:'/tmp/b.puml',text:'@startuml\nAlice -> Bob\n@enduml'};click('open');await tick();const b=Number(doc.querySelector('.tab.active [role=tab]').dataset.tab);
  assert.equal(value(),'50');key('Home');assert.equal(value(),'20');
  await window.nativeCommand('activate',a);assert.equal(value(),'80');
  await window.nativeCommand('preview');await window.nativeCommand('split');assert.equal(value(),'80');
  await window.nativeCommand('activate',b);assert.equal(value(),'20');
  doc.querySelector('#splitter').dispatchEvent(new window.MouseEvent('dblclick',{bubbles:true}));assert.equal(value(),'50');
  await window.nativeCommand('activate',a);assert.equal(value(),'80');
  preferences=window.localStorage.getItem('stroka.tab-zoom');assert.equal(JSON.parse(preferences)['/tmp/a.md'].split,80);assert.equal(JSON.parse(preferences)['/tmp/b.puml'].split,50);
 }finally{dom.window.close();}
 const reopened=setup({Open:async()=>({path:'/tmp/a.md',text:'# A'})},{'stroka.tab-zoom':preferences});
 try{reopened.click('open');await tick();assert.equal(reopened.doc.querySelector('#splitter').getAttribute('aria-valuenow'),'80');}finally{reopened.dom.window.close();}
});

test('номера исходных строк md/puml обновляются при вводе и undo, скрыты у других типов',async()=>{
 let current={path:'/tmp/a.md',text:'# A\n\nпоследняя\n'};
 const {dom,window,doc,editor,click}=setup({Open:async()=>current});
 try{
  click('open');await tick();assert.equal(doc.querySelector('#line-numbers').hidden,false);
  assert.deepEqual([...doc.querySelector('#line-number-content').children].map(e=>e.textContent),['1','2','3','4']);
  editor.value+='новая\nстрока';editor.dispatchEvent(new window.Event('input'));assert.equal(doc.querySelector('#line-number-content').children.length,5);
  await window.nativeCommand('undo');assert.equal(doc.querySelector('#line-number-content').children.length,4);
  current={path:'/tmp/a.puml',text:'@startuml\nAlice -> Bob\n@enduml'};click('open');await tick();assert.equal(doc.querySelector('#line-number-content').children.length,3);assert.equal(doc.querySelector('#line-numbers').hidden,false);
  for(const path of ['/tmp/a.txt','/tmp/a.png']){current={path,text:''};click('open');await tick();assert.equal(doc.querySelector('#line-numbers').hidden,true);}
  click('manual');await tick();assert.equal(doc.querySelector('#line-numbers').hidden,true);
 }finally{dom.window.close();}
});

test('несохраненное состояние синхронно в Навигации и Пространстве, включая неактивные вкладки',async()=>{
 const a={path:'/space/Общее/a.md',text:'# A'},b={path:'/space/Общее/b.puml',text:'@startuml\nA -> B\n@enduml'};
 let fail=true;
 const {dom,window,doc,editor,click}=setup({RestoreSession:async()=>({documents:[a,b],activePath:a.path}),RememberSession:async()=>{},
  WorkspaceLast:async()=>'/space',WorkspaceOpen:async()=>({root:'/space',nodes:[{name:'Общее',path:'Общее',directory:true,children:[{name:'a.md',path:'Общее/a.md'},{name:'b.puml',path:'Общее/b.puml'}]}]}),
  Save:async(path,text)=>{if(fail)throw Error('Ошибка сохранения');return {path,text};},
 });
 const rows=()=>[doc.querySelector('#file-tree [data-path="/space/Общее/a.md"]'),doc.querySelector('#space [data-path="Общее/a.md"]')];
 const dirty=want=>{for(const row of rows()){assert.ok(row);assert.equal(row.classList.contains('unsaved'),want);}};
 try{
  await tick();await tick();await tick();dirty(false);
  editor.value+='\nправка';editor.dispatchEvent(new window.Event('input'));dirty(true);
  const bId=Number([...doc.querySelectorAll('[role=tab]')].find(e=>e.dataset.hint===b.path).dataset.tab);await window.nativeCommand('activate',bId);dirty(true);
  const aId=Number([...doc.querySelectorAll('[role=tab]')].find(e=>e.dataset.hint===a.path).dataset.tab);await window.nativeCommand('activate',aId);
  await window.nativeCommand('undo');dirty(false);await window.nativeCommand('redo');dirty(true);
  click('save');await tick();dirty(true);fail=false;click('save');await tick();dirty(false);
 }finally{dom.window.close();}
});

test('Tab и Shift+Tab удерживают фокус xterm и идут в PTY ровно один раз, даже без keyCode',async()=>{
 const writes=[];
 const {dom,doc,window}=setup({
  TerminalOpen:async()=>({id:42,shell:'shell'}),TerminalPoll:async()=>({}),
  TerminalWrite:async(id,data)=>writes.push([id,data]),
 },{},w=>{
  w.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}});
  w.HTMLCanvasElement.prototype.getContext=()=>null;
 });
 try{
  await tick();
  doc.querySelector('#terminal-shortcut').click();await tick();
  const input=doc.querySelector('.terminal-view .xterm-helper-textarea');
  assert.ok(input);
  assert.equal(doc.activeElement,input);
  const tab=(node,keyCode,shiftKey=false)=>{
   const options={key:'Tab',code:'Tab',keyCode,shiftKey,bubbles:true,cancelable:true};
   const event=new window.KeyboardEvent('keydown',options);
   node.dispatchEvent(event);
   node.dispatchEvent(new window.KeyboardEvent('keyup',options));
   return event.defaultPrevented;
  };
  for(const keyCode of [9,0]){
   assert.ok(tab(input,keyCode));
   assert.ok(tab(input,keyCode,true));
  }
  assert.equal(tab(doc.querySelector('.terminal-add'),9),false);
  await tick();
  assert.deepEqual(writes,[[42,'\t'],[42,'\x1b[Z'],[42,'\t'],[42,'\x1b[Z']]);
 }finally{window.dispatchEvent(new window.Event('pagehide'));dom.window.close();}
});

test('Ctrl+P в xterm отправляет один управляющий байт в русской и английской раскладках',async()=>{
 const writes=[];
 const {dom,doc,window}=setup({
  TerminalOpen:async()=>({id:42,shell:'shell'}),TerminalPoll:async()=>({}),
  TerminalWrite:async(id,data)=>writes.push([id,data]),
 },{},w=>{
  w.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}});
  w.HTMLCanvasElement.prototype.getContext=()=>null;
 });
 try{
  await tick();doc.querySelector('#terminal-shortcut').click();await tick();
  const input=doc.querySelector('.terminal-view .xterm-helper-textarea');
  const press=(options,target=input)=>{
   const init={key:'з',code:'KeyP',keyCode:0,ctrlKey:true,bubbles:true,cancelable:true,...options};
   const event=new window.KeyboardEvent('keydown',init);
   target.dispatchEvent(event);
   target.dispatchEvent(new window.KeyboardEvent('keyup',init));
   return event.defaultPrevented;
  };
  press({key:'p',keyCode:80});
  assert.ok(press({}));
  assert.ok(press({key:'с',code:'KeyC'}));
  assert.ok(press({key:'я',code:'KeyZ'}));
  press({shiftKey:true});press({altKey:true});press({metaKey:true});press({isComposing:true});
  assert.equal(press({},doc.querySelector('.terminal-add')),false);
  await tick();
  assert.equal(doc.activeElement,input);
  assert.deepEqual(writes,[[42,'\x10'],[42,'\x10'],[42,'\x03'],[42,'\x1a']]);
 }finally{window.dispatchEvent(new window.Event('pagehide'));dom.window.close();}
});

test('новый терминал берёт корень текущего пространства, а без него каталог файла или домашний',async()=>{
 const entries=[{root:'/проект с пробелами',plain:true},{root:'/empty'}];
 const directories=[];
 const {dom,doc,window,click}=setup({
  WorkspaceEntries:async()=>entries,WorkspaceLast:async()=>'',
  WorkspaceOpen:async root=>({...entries.find(entry=>entry.root===root),nodes:[]}),
  RestoreWorkspaceSession:async root=>({documents:root===entries[0].root?[{path:root+'/src/app/main.go',text:'package main'}]:[]}),
  Open:async()=>({path:'/outside/docs/note.md',text:'Текст'}),
  // Проверяем аргумент моста до создания xterm, которому нужен настоящий браузер.
  TerminalOpen:async directory=>{directories.push(directory);throw Error('Тестовый вызов');},
 },{'stroka.active-panel':'space'});
 try{
  await tick();
  doc.querySelector('#terminal-shortcut').click();await tick();
  const add=async()=>{doc.querySelector('.terminal-add').click();await tick();};
  click('open');await tick();await add();
  assert.deepEqual(directories,['','/outside/docs']);
  pickWorkspace(doc,entries[0].root);await tick();await add();
  assert.equal(directories[2],entries[0].root);
  pickWorkspace(doc,entries[1].root);await tick();
  doc.querySelector('#terminal-panel').dispatchEvent(new window.KeyboardEvent('keydown',{code:'KeyT',ctrlKey:true,shiftKey:true,bubbles:true}));
  await tick();assert.equal(directories[3],entries[1].root);
  click('open');await tick();await add();
  assert.equal(directories[4],entries[1].root);
 }finally{dom.window.close();}
});

function terminalSetup(layout,commands={}){
 let opened=0;
 const closed=[];
 const {dom,doc,window}=setup({
  TerminalOpen:async()=>({id:++opened,shell:'sh'}),TerminalPoll:async()=>({}),
  TerminalClose:async id=>closed.push(id),...commands,
 },layout?{'stroka.terminal-layout':JSON.stringify(layout)}:{},w=>{
  w.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}});
  w.HTMLCanvasElement.prototype.getContext=()=>null;
 });
 const saved=()=>JSON.parse(window.localStorage.getItem('stroka.terminal-layout'));
 const panes=()=>[...doc.querySelectorAll('.terminal-pane')];
 const labels=()=>panes().map(p=>[...p.querySelectorAll('[role=tab]')].map(b=>b.textContent));
 const split=async()=>{doc.querySelector('.terminal-split').click();await tick();};
 return {dom,doc,window,saved,panes,labels,split,closed};
}

test('терминал разделяет поровну, соединяет все вкладки с сохранением сеансов и сбрасывает ширину',async()=>{
 const {dom,doc,window,saved,panes,labels,split,closed}=terminalSetup({visible:true,count:2});
 try{
  await tick();
  const first=doc.querySelector('.terminal-view');
  assert.deepEqual(labels(),[['sh · 1','sh · 2']]);
  await split();
  assert.equal(saved().ratio,.5);
  assert.equal(doc.querySelector('.terminal-split').getAttribute('aria-label'),'Соединить панели');
  assert.deepEqual(panes().map(p=>p.querySelector('.terminal-add').textContent),['+','+']);
  assert.equal(doc.querySelector('.terminal-hide').textContent,'−');
  assert.equal(doc.querySelectorAll('.terminal-view:not([hidden])').length,2);
  const divider=doc.querySelector('.terminal-divider');
  divider.dispatchEvent(new window.KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true}));
  assert.equal(saved().ratio,.48);
  for(const pane of panes()){pane.querySelector('.terminal-add').click();await tick();}
  assert.deepEqual(labels(),[['sh · 1','sh · 2','sh · 4'],['sh · 3','sh · 5']]);
  const input=doc.activeElement;
  assert.ok(panes()[1].contains(input));
  await split();
  assert.equal(doc.activeElement,input);
  assert.equal(doc.querySelector('.terminal-view'),first);
  assert.deepEqual(labels(),[['sh · 1','sh · 2','sh · 4','sh · 3','sh · 5']]);
  assert.deepEqual(closed,[]);
  await split();
  assert.equal(saved().ratio,.5);
  panes()[1].querySelector('.terminal-tab button:last-child').click();await tick();
  assert.deepEqual(closed,[6]);
  assert.equal(panes().length,1);
  assert.equal(saved().split,0);
 }finally{dom.window.close();}
});

test('терминал восстанавливает обе части и выбирает адресата ввода после смены фокуса',async()=>{
 const layout={visible:false,count:4,order:[2,0,3,1],split:2,ratio:.63,selected:[0,1],right:true};
 const {dom,doc,window,saved,panes,labels}=terminalSetup(layout);
 try{
  await tick();
  assert.deepEqual(saved(),layout);
  assert.ok(doc.querySelector('#terminal-panel').hidden);
  doc.querySelector('#terminal-shortcut').click();
  assert.deepEqual(labels(),[['sh · 3','sh · 1'],['sh · 4','sh · 2']]);
  assert.ok(panes()[1].contains(doc.activeElement));
  const input=panes()[0].querySelector('.terminal-view:not([hidden]) textarea');
  input.focus();assert.equal(saved().right,false);
  input.dispatchEvent(new window.KeyboardEvent('keydown',{key:'ArrowRight',shiftKey:true,bubbles:true}));
  assert.deepEqual(saved().selected,[1,1]);
  doc.activeElement.dispatchEvent(new window.KeyboardEvent('keydown',{code:'KeyT',ctrlKey:true,shiftKey:true,bubbles:true}));
  await tick();
  assert.deepEqual(labels(),[['sh · 3','sh · 1','sh · 5'],['sh · 4','sh · 2']]);
 }finally{dom.window.close();}
});

test('терминал по Shift+←/→ проходит обе полосы в порядке вкладок без пропусков',async()=>{
 const writes=[];
 const layout={visible:true,count:4,order:[2,0,3,1],split:2,selected:[0,1]};
 const {dom,doc,window,saved,panes,split}=terminalSetup(layout,{TerminalWrite:async(id,data)=>writes.push([id,data])});
 try{
  await tick();
  const [left,right]=panes();
  const active=p=>p.querySelector('.terminal-view:not([hidden]) textarea');
  active(left).focus();
  function arrow(key,expected){
   const init={key,code:key,keyCode:key==='ArrowLeft'?37:39,shiftKey:true,bubbles:true,cancelable:true};
   const down=new window.KeyboardEvent('keydown',init);
   doc.activeElement.dispatchEvent(down);
   doc.activeElement.dispatchEvent(new window.KeyboardEvent('keyup',init));
   assert.ok(down.defaultPrevented);
   const pane=doc.querySelector('.terminal-pane.current');
   assert.equal(pane.querySelector('[aria-selected=true]').textContent,'sh · '+expected);
   assert.equal(doc.activeElement,active(pane));
   assert.equal(saved().right,pane===right);
   assert.deepEqual(saved().order,layout.order);
  }
  // Справа выбрана дальняя вкладка. На границе нужна ближайшая.
  for(const id of [1,4,2,2])arrow('ArrowRight',id);
  left.querySelector('[role=tab]').click();
  active(right).focus();
  for(const id of [4,1,3,3])arrow('ArrowLeft',id);
  await split();
  for(const id of [1,4,2,2])arrow('ArrowRight',id);
  await tick();
  assert.deepEqual(writes,[]);
 }finally{window.dispatchEvent(new window.Event('pagehide'));dom.window.close();}
});

test('терминал по Shift+стрелке делает один шаг до отпускания стрелки',async()=>{
 const writes=[];
 const {dom,doc,window,saved,panes}=terminalSetup({visible:true,count:3,split:1,selected:[0,1]},
  {TerminalWrite:async(id,data)=>writes.push([id,data])});
 try{
  await tick();
  panes()[0].querySelector('textarea').focus();
  function arrow(type,shiftKey,repeat=false){
   doc.activeElement.dispatchEvent(new window.KeyboardEvent(type,{
    key:'ArrowRight',code:'ArrowRight',keyCode:39,shiftKey,repeat,bubbles:true,cancelable:true,
   }));
  }
  arrow('keydown',true);
  arrow('keydown',true);
  arrow('keydown',true,true);
  arrow('keydown',false,true);
  arrow('keyup',false);
  assert.equal(saved().right,true);
  assert.deepEqual(saved().selected,[0,0]);
  arrow('keydown',false);
  arrow('keyup',false);
  arrow('keydown',true);
  arrow('keyup',true);
  assert.deepEqual(saved().selected,[0,1]);
  await tick();
  assert.deepEqual(writes,[[2,'\x1b[C']]);
 }finally{window.dispatchEvent(new window.Event('pagehide'));dom.window.close();}
});

test('терминал по Tab+←/→ переносит фокус между выбранными вкладками без ввода в PTY',async()=>{
 const writes=[];
 const layout={visible:true,count:4,split:2,selected:[0,1],right:true};
 const {dom,doc,window,saved,panes}=terminalSetup(layout,{TerminalWrite:async(id,data)=>writes.push([id,data])});
 try{
  await tick();
  const [left,right]=panes().map(p=>p.querySelector('.terminal-view:not([hidden]) textarea'));
  right.focus();
  function key(type,key,options={}){
   const keyCode={Tab:9,ArrowLeft:37,ArrowRight:39,ArrowUp:38}[key];
   const event=new window.KeyboardEvent(type,{key,code:key,keyCode,cancelable:true,bubbles:true,...options});
   doc.activeElement.dispatchEvent(event);
   return event.defaultPrevented;
  }
  function press(name,options){
   const prevented=key('keydown',name,options);
   key('keyup',name,options);
   return prevented;
  }
  assert.ok(key('keydown','Tab',{keyCode:0}));
  key('keydown','Tab',{repeat:true});
  assert.ok(press('ArrowLeft'));
  assert.equal(doc.activeElement,left);
  assert.equal(saved().right,false);
  assert.ok(press('ArrowLeft'));
  assert.ok(press('ArrowRight'));
  assert.equal(doc.activeElement,right);
  assert.equal(saved().right,true);
  key('keyup','Tab');
  assert.deepEqual(saved().selected,[0,1]);
  press('ArrowUp');
  key('keydown','Tab');
  key('keydown','ArrowLeft');
  key('keyup','Tab');
  key('keydown','ArrowLeft');
  key('keydown','ArrowLeft',{repeat:true});
  key('keyup','ArrowLeft');
  press('ArrowRight');
  await tick();
  assert.deepEqual(writes,[[4,'\x1b[A'],[1,'\x1b[C']]);

  press('Tab');
  press('Tab',{shiftKey:true});
  key('keydown','Tab');
  press('ArrowUp');
  key('keyup','Tab');
  key('keydown','Tab');
  window.dispatchEvent(new window.Event('blur'));
  press('ArrowRight');
  assert.equal(doc.activeElement,left);
  await tick();
  assert.deepEqual(writes.slice(2),[[1,'\t'],[1,'\x1b[Z'],[1,'\t'],[1,'\x1b[A'],[1,'\x1b[C']]);
 }finally{window.dispatchEvent(new window.Event('pagehide'));dom.window.close();}
});

test('терминал не создаёт пустую панель при ошибке запуска и не дублирует запрос разделения',async()=>{
 let calls=0,reject;
 const {dom,doc,panes,saved}=terminalSetup({visible:true,count:1},{
  TerminalOpen:async()=>++calls===1?{id:1,shell:'sh'}:new Promise((_,fail)=>{reject=fail;}),
 });
 try{
  await tick();
  const previous=saved(),split=doc.querySelector('.terminal-split');
  split.click();split.click();doc.querySelector('.terminal-add').click();
  assert.equal(calls,2);assert.ok(split.disabled);
  reject(Error('Сбой запуска'));await tick();
  assert.equal(panes().length,1);assert.deepEqual(saved(),previous);
  assert.match(doc.querySelector('.terminal-message').textContent,/Сбой запуска/);
  assert.ok(!split.disabled);
 }finally{dom.window.close();}
});

test('терминал проверяет индексы раскладки и применяет общий лимит вкладок',async()=>{
 const {dom,doc,labels,split,saved}=terminalSetup({visible:true,count:16,order:Array(16).fill(3),split:1,ratio:'bad',selected:[5,500]});
 try{
  await tick();
  assert.equal(new Set(labels().flat()).size,16);
  assert.deepEqual(saved().selected,[0,14]);assert.equal(saved().ratio,.5);
  assert.equal(doc.querySelectorAll('.terminal-add:disabled').length,2);
  await split();
  assert.ok(doc.querySelector('.terminal-split').disabled);
  assert.equal(labels().length,1);
  assert.equal(saved().count,16);
 }finally{dom.window.close();}
});

test('терминал ждёт восстановления корня, сбой оболочки сохраняет настройку для следующего запуска',async()=>{
 const saved=JSON.stringify({visible:true,count:3}),calls=[];
 let finish;
 const {dom,doc,window}=setup({
  WorkspaceEntries:async()=>[{root:'/проект',plain:true}],
  WorkspaceLast:async()=>'/проект',
  WorkspaceOpen:async root=>({root,plain:true,nodes:[]}),
  RestoreWorkspaceSession:()=>new Promise(resolve=>{finish=resolve;}),
  TerminalOpen:async directory=>{calls.push(directory);throw Error('Оболочка недоступна');},
 },{'stroka.terminal-layout':saved});
 try{
  await tick();assert.deepEqual(calls,[]);
  finish({documents:[{path:'/проект/src/test.md',text:'test'}]});await tick();await tick();
  assert.deepEqual(calls,['/проект']);
  assert.equal(doc.querySelector('#terminal-panel').hidden,false);
  assert.equal(doc.querySelector('#terminal-shortcut').getAttribute('aria-expanded'),'true');
  assert.match(doc.querySelector('.terminal-message').textContent,/Оболочка недоступна/);
  assert.equal(window.localStorage.getItem('stroka.terminal-layout'),saved);
 }finally{dom.window.close();}
});

test('терминал пропускает повреждённое состояние и число вкладок сверх лимита',async()=>{
 for(const value of ['{','{"visible":true,"count":17}','{"visible":"true","count":1}','{"visible":true,"count":1.5}']){
  let opened=0;
  const {dom,doc}=setup({TerminalOpen:async()=>{opened++;throw Error('Лишний процесс');}},{'stroka.terminal-layout':value});
  try{
   assert.equal(opened,0);assert.ok(doc.querySelector('#terminal-panel').hidden);
  }finally{dom.window.close();}
 }
});

test('терминал: панель, ограничения высоты, сохранение и изоляция сочетаний без системного моста',async()=>{
 const {dom,window,doc}=setup();
 const button=doc.querySelector('#terminal-shortcut'),panel=doc.querySelector('#terminal-panel'),splitter=doc.querySelector('#terminal-splitter');
 assert.ok(panel.hidden);button.click();await new Promise(r=>setTimeout(r,0));
 assert.equal(panel.hidden,false);assert.equal(button.getAttribute('aria-expanded'),'true');
 assert.match(doc.querySelector('.terminal-message').textContent,/доступен в приложении/);
 assert.ok(Math.abs(parseFloat(panel.style.height)/window.innerHeight-1/3)<.001);
 splitter.dispatchEvent(new window.KeyboardEvent('keydown',{key:'End',bubbles:true,cancelable:true}));
 assert.ok(Math.abs(Number(window.localStorage.getItem('stroka.terminal-height'))-1/2)<.001);
 const count=doc.querySelectorAll('#tabs [role=tab]').length;
 panel.dispatchEvent(new window.KeyboardEvent('keydown',{code:'KeyT',key:'T',ctrlKey:true,shiftKey:true,bubbles:true,cancelable:true}));
 await new Promise(r=>setTimeout(r,0));assert.equal(doc.querySelectorAll('#tabs [role=tab]').length,count);
 button.click();button.click();assert.ok(Math.abs(parseFloat(panel.style.height)/window.innerHeight-1/2)<.001);
 splitter.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Home',bubbles:true,cancelable:true}));
 assert.ok(Math.abs(Number(window.localStorage.getItem('stroka.terminal-height'))-1/7)<.001);
 splitter.dispatchEvent(new window.MouseEvent('dblclick',{bubbles:true}));
 assert.ok(Math.abs(Number(window.localStorage.getItem('stroka.terminal-height'))-1/3)<.001);
 dom.window.close();
});


test('моноширинный редактор и новые названия схем с прежними идентификаторами',()=>{
 const {dom,window,doc}=setup({}, {'stroka.editor-font':'terminator','stroka.theme':'noontime'});
 assert.equal(doc.querySelector('#editor-font'),null);assert.equal(doc.documentElement.dataset.editorFont,undefined);
 assert.equal(window.localStorage.getItem('stroka.editor-font'),null);
 assert.equal(doc.querySelector('#theme summary').textContent,'Белая ночь');
 for(const [id,title] of [['noontime','Белая ночь'],['cource','Серебро'],['cource-night','Ночь']]){
  assert.equal(doc.querySelector('#theme [data-command="theme:'+id+'"]').textContent,title);
  assert.equal(doc.querySelector('[data-command="theme:'+id+'"]').textContent,title);
 }
 for(const theme of ['paper','mint','midnight','forest','gray','sand','noontime','cource','cource-night']){doc.querySelector(`[data-command="theme:${theme}"]`).click();assert.equal(window.localStorage.getItem('stroka.theme'),theme);}
 dom.window.close();
});

test('эффекты окна: обе шкалы, старые настройки, команды и сброс',async()=>{
 const percents=[],levels=[];
 const {dom,window,doc,editor,click}=setup({
  SetWindowTransparency:async value=>{percents.push(value);},
  SetWindowBlur:async value=>{levels.push(value);},
 },{'stroka.window-transparency':'25','stroka.workspace-transparency':'35','stroka.window-blur':'6'});
 const initial=editor.value,storage=window.localStorage;
 const opacity=doc.querySelector('#window-transparency'),blur=doc.querySelector('#window-blur');
 assert.equal(doc.querySelector('#workspace-transparency'),null);
 assert.equal(storage.getItem('stroka.workspace-transparency'),null);
 assert.equal(doc.querySelector('.work-area').style.opacity,'');
 assert.equal(storage.getItem('stroka.window-transparency'),'15');
 assert.deepEqual(percents,[15]);assert.deepEqual(levels,[6]);
 for(const slider of [opacity,blur])assert.deepEqual([slider.min,slider.max,slider.step],['0','15','1']);
 click('appearance');assert.equal(doc.querySelector('#appearance').open,true);
 opacity.value=7;opacity.dispatchEvent(new window.Event('input'));
 blur.value=11;blur.dispatchEvent(new window.Event('change'));await tick();
 assert.equal(doc.querySelector('#window-transparency-value').textContent,'7%');
 assert.equal(doc.querySelector('#window-blur-value').textContent,'11');
 assert.match(doc.querySelector('#window-blur-status').textContent,/только в меню.*матовость фона.*Радиус задаёт система/);
 assert.equal(storage.getItem('stroka.window-transparency'),'7');assert.equal(storage.getItem('stroka.window-blur'),'11');
 await window.nativeCommand('opacity:workspace:50');
 assert.equal(storage.getItem('stroka.workspace-transparency'),null);
 assert.equal(doc.querySelector('.work-area').style.opacity,'');
 await window.nativeCommand('opacity:window:40');await window.nativeCommand('blur:window:3');
 assert.equal(opacity.value,'15');assert.equal(blur.value,'3');
 doc.querySelector('#appearance-reset').click();await tick();
 assert.deepEqual(percents,[15,7,15,0]);assert.deepEqual(levels,[6,11,3,0]);
 assert.equal(storage.getItem('stroka.window-transparency'),'0');assert.equal(storage.getItem('stroka.window-blur'),'0');
 assert.equal(editor.value,initial);
 dom.window.close();
});

test('эффекты окна: устаревшая ошибка не отменяет последний выбор',async()=>{
 const calls=[];let fail;
 const {dom,window,doc}=setup({
  SetWindowTransparency(value){
   calls.push(value);
   if(value===3)return new Promise((resolve,reject)=>{fail=reject;});
   if(value===11)throw new Error('Сбой окна');
  },
  SetWindowBlur:async value=>{if(value)throw new Error('Размытие недоступно');},
 });
 await tick();
 const opacity=doc.querySelector('#window-transparency'),status=doc.querySelector('#window-transparency-status');
 for(const value of [3,5,7]){opacity.value=value;opacity.dispatchEvent(new window.Event('input'));}
 assert.deepEqual(calls,[0,3]);
 await window.nativeCommand('blur:window:8');assert.match(doc.querySelector('#window-blur-status').textContent,/Размытие недоступно/);
 fail(new Error('Устаревший запрос'));await tick();
 assert.deepEqual(calls,[0,3,7]);assert.equal(status.textContent,'');
 await window.nativeCommand('opacity:window:11');assert.match(status.textContent,/Сбой окна/);
 await window.nativeCommand('opacity:reset');
 assert.equal(status.textContent,'');assert.equal(opacity.value,'0');assert.equal(doc.querySelector('#window-blur').value,'0');
 assert.match(doc.querySelector('#window-blur-status').textContent,/только в меню/);
 dom.window.close();
});

test('эффекты окна: браузер без хранилища и нативных методов',async()=>{
 const {dom,window,doc}=setup({},{},target=>{
  Object.defineProperty(target,'localStorage',{get(){throw new target.DOMException('Доступ запрещён','SecurityError');}});
 });
 assert.equal(doc.querySelector('#window-transparency').value,'0');
 assert.equal(doc.querySelector('#window-blur').value,'0');
 await window.nativeCommand('opacity:window:9');await window.nativeCommand('blur:window:12');
 assert.equal(doc.querySelector('#app').style.opacity,'0.91');
 assert.equal(doc.querySelector('#app').style.filter,'');
 assert.match(doc.querySelector('#window-transparency-status').textContent,/браузере/);
 assert.match(doc.querySelector('#window-blur-status').textContent,/настольном приложении/);
 dom.window.close();
});

test('PlantUML: rectangle внутри компонентной схемы сохраняет настройки заметок и подсветку',async()=>{
 const text=`@startuml
top to bottom direction
skinparam componentStyle rectangle
skinparam shadowing false
actor A
node N {
 rectangle "Группа" {
  component "API: v1" as C
 }
 frame F {
  database D
 }
}
note right of "API: v1"
usecase U
end note
@enduml`;
 const {dom,window,doc,editor,click}=setup({Open:async()=>({path:'/tmp/schema.puml',text})});
 click('open');await tick();
 const kind=doc.querySelector('#diagram-settings-kind'),notes=doc.querySelector('[data-diagram-option=hideNotes]');
 assert.equal(kind.textContent,'Компоненты / развёртывание');
 assert.equal(notes.disabled,false);
 assert.ok([...doc.querySelectorAll('#highlight .puml-type')].some(node=>node.textContent==='frame'));
 const words=[...doc.querySelectorAll('#highlight .puml-keyword')].map(node=>node.textContent);
 for(const word of ['componentStyle','shadowing','false'])assert.ok(words.includes(word),word);
 editor.value='@startuml\nrectangle "Система" {\n usecase U\n}\n@enduml';
 editor.dispatchEvent(new window.Event('input'));
 assert.equal(kind.textContent,'Варианты использования');
 assert.equal(notes.disabled,true);
 editor.value='@startuml\nparticipant frame\nframe -> B: Запрос\n@enduml';
 editor.dispatchEvent(new window.Event('input'));
 assert.equal(kind.textContent,'Последовательности');
 for(const [body,sequence] of [
  ['entity Лендинг as landing #green\nparticipant "Сервис" as api.v1\nautonumber 1.1\nlanding -> api.v1',true],
  ['entity A\nentity B\nA->B: запрос',true],
  ['entity Лендинг as landing #green',true],
  ['entity actor\nentity B\nactor ||--o{ B',false],
  ['entity A\nentity B\nA ||--o{ B : A -> B',false],
  ['entity A {\nparticipant : int\n}',false],
 ]){
  editor.value='@startuml\n'+body+'\n@enduml';
  editor.dispatchEvent(new window.Event('input'));
  assert.equal(kind.textContent,sequence?'Последовательности':'Сущности / ER');
  assert.equal(doc.querySelector('[data-diagram-option=numbering]').disabled,!sequence);
  assert.equal(doc.querySelector('[data-diagram-option=hideDetails]').disabled,sequence);
  assert.equal(notes.disabled,false);
 }
 dom.window.close();
});

test('параметры рендеринга не меняют документ, поддержка зависит от типа',async()=>{
 const requests=[];const {dom,window,doc,editor,click}=setup({Open:async()=>({path:'/tmp/a.puml',text:'@startuml\nA -> B: тест\n@enduml'}),RenderPlantUMLWithOptions:async(text,options)=>{requests.push({text,options});return 'data:image/svg+xml;base64,PHN2Zy8+';}});
 click('open');await tick();const initial=editor.value;
 assert.equal(doc.querySelector('[data-diagram-option=direction]').disabled,true);
 const width=doc.querySelector('[data-diagram-option=participantWidth]');width.value=120;width.dispatchEvent(new window.Event('change'));
 const palette=doc.querySelector('[data-diagram-option=palette]');palette.value='dark';palette.dispatchEvent(new window.Event('change'));
 await new Promise(resolve=>setTimeout(resolve,200));assert.ok(requests.length);
 assert.equal(requests.at(-1).options.participantWidth,120);assert.equal(requests.at(-1).options.palette,'dark');assert.equal(editor.value,initial);
 assert.equal(JSON.parse(window.localStorage.getItem('stroka.diagram-options')).participantWidth,120);
 doc.querySelector('#diagram-settings-reset').click();assert.equal(width.value,'180');
 dom.window.close();
});

function pickWorkspace(doc,path){
 const button=doc.querySelector('#workspace-switch');
 if(button.getAttribute('aria-expanded')!=='true')button.click();
 const option=[...doc.querySelectorAll('#workspace-switch-list [role=option]')].find(item=>item.dataset.root===path);
 assert.ok(option,path);option.click();
}

test('пространства: переключение не теряет текст, несохранённую вкладку и выбор при ошибке',async()=>{
 const state=root=>({root,plain:true,nodes:[{path:'.env',name:'.env'},{path:'src',name:'src',directory:true},{path:'socket',name:'socket',blocked:true}]});
 const calls=[];
 const {dom,doc,editor,window}=setup({
  RestoreSession:async()=>({documents:[{path:'/first/.env',text:'FOO=old'}]}),
  WorkspaceList:async()=>['/first','/second','/missing'],WorkspaceLast:async()=>'/first',
  WorkspaceOpen:async root=>{if(root==='/missing')throw Error('папка отсутствует');return state(root);},
  WorkspaceExpand:async (rel,expanded)=>{calls.push([rel,expanded]);const s=state('/second');Object.assign(s.nodes[1],{expanded,children:[{path:'src/a.go',name:'a.go'}]});return s;},
  WorkspaceOpenFile:async (rel,asText)=>{calls.push([rel,asText]);return {path:'/second/'+rel,format:'text',text:'package main\nfunc main() {}'};},
  ChooseDirectory:async()=>'/project',WorkspaceAttach:async root=>state(root),
  WorkspaceForget:async path=>{calls.push(path);return ['/second','/project'];},
 },{'stroka.active-panel':'space'});
 await tick();await tick();
 const row=path=>doc.querySelector('#space [data-path="'+path+'"]');
 const switchTo=async path=>{pickWorkspace(doc,path);await tick();};
 doc.querySelector('#workspace-switch').click();
 assert.equal(doc.querySelectorAll('#workspace-switch-list [role=option]').length,3);
 doc.querySelector('#workspace-switch').click();
 editor.value='FOO=unsaved';editor.dispatchEvent(new window.Event('input'));
 assert.ok(row('.env').classList.contains('unsaved'));
 row('.env').focus();row('.env').dispatchEvent(new window.KeyboardEvent('keydown',{key:'c',code:'KeyC',ctrlKey:true,bubbles:true,cancelable:true}));
 await switchTo('/second');
 assert.equal(editor.value,'');assert.equal(doc.querySelectorAll('#tabs [role=tab]').length,0);
 assert.ok(doc.querySelector('main').classList.contains('empty'));assert.ok(!row('.env').classList.contains('unsaved'));
 assert.equal(doc.querySelector('.workspace-badge'),null);
 row('socket').click();await tick();assert.deepEqual(calls,[]);
 row('src').dispatchEvent(new window.MouseEvent('contextmenu',{bubbles:true,cancelable:true}));
 assert.doesNotMatch(doc.querySelector('.workspace-context').textContent,/Вставить/);
 doc.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape'}));
 await switchTo('/missing');assert.equal(doc.querySelector('#workspace-switch').value,'/second');
 assert.equal(editor.value,'');
 row('src').click();await tick();row('src/a.go').click();await tick();
 assert.deepEqual(calls,[['src',true],['src/a.go',false]]);
 assert.equal(doc.querySelector('#document-format').textContent,'Go');
 assert.ok(doc.querySelector('#highlight-content .tok-keyword'));assert.equal(doc.querySelector('#line-numbers').hidden,false);
 assert.equal(doc.querySelectorAll('#tabs [role=tab]').length,1);
 await switchTo('/first');assert.equal(editor.value,'FOO=unsaved');
 const opening=window.nativeCommand('openFolder');await tick();
 assert.equal(doc.querySelector('#workspace-switch').value,'/first');
 doc.querySelector('.workspace-folder-window .primary').click();await opening;
 assert.equal(doc.querySelector('#workspace-switch').value,'/project');
 assert.equal(editor.value,'');
 doc.querySelector('[aria-label="Управление пространствами"]').click();
 [...doc.querySelectorAll('.workspace-context button')].find(b=>b.textContent==='Убрать из списка…').click();await tick();
 const dialog=doc.querySelector('.workspace-dialog');assert.ok(dialog.open);
 const forget=dialog.querySelector('#workspace-forget');forget.click();
 assert.deepEqual([...dialog.querySelectorAll('[role=option]')].map(item=>item.dataset.root),['/first','/second','/missing']);
 assert.ok(dialog.querySelector('.kind-folder'));forget.click();
 dialog.querySelector('button:last-child').click();await tick();
 assert.equal(calls.at(-1),'/first');assert.equal(editor.value,'');
 await switchTo('/second');assert.match(editor.value,/package main/);dom.window.close();
});

test('дерево: вставка копии, перенос с историей, запрет перезаписи, отмена окончательного удаления',async()=>{
 const calls=[],writes=[];
 const root='/project',file={path:'a.py',name:'a.py'};
 const state={root,plain:true,nodes:[{path:'dst',name:'dst',directory:true,expanded:true},file]};
 const {dom,doc,editor,window,click}=setup({
  RestoreSession:async()=>({documents:[{path:'/project/a.py',text:'x = 0'}]}),
  WorkspaceLast:async()=>root,WorkspaceOpen:async()=>state,
  SaveTyped:async(path,text)=>{writes.push([path,text]);return {path,text};},
  WorkspaceChange:async(action,path,name)=>{
   calls.push([action,path,name]);
   if(action==='trash')throw Error('TRASH_UNAVAILABLE: раздел недоступен');
   if(action==='rename')throw Error('CONFLICT: занято');
   if(action==='move')return {...state,nodes:[{...state.nodes[0],children:[{...file,path:'dst/a.py'}]}]};
   return state;
  },
 },{'stroka.active-panel':'space'});
 await tick();await tick();
 const key=async(path,key,code,ctrlKey=true)=>{
  const el=doc.querySelector('#space [data-path="'+path+'"]');el.focus();
  el.dispatchEvent(new window.KeyboardEvent('keydown',{key,code,ctrlKey,bubbles:true,cancelable:true}));await tick();
 };
 await key('a.py','с','KeyC');await key('','м','KeyV');assert.deepEqual(calls.at(-1),['copy','a.py','']);
 editor.value='x = 1';editor.dispatchEvent(new window.Event('input'));
 await key('a.py','x','KeyX');await key('dst','v','KeyV');await tick();
 assert.deepEqual(calls.at(-1),['move','a.py','dst']);assert.deepEqual(writes,[]);assert.equal(doc.querySelector('#state').textContent,'Изменён');
 const title=()=>doc.querySelector('.tab.active [role=tab]').dataset.hint;
 assert.equal(title(),'/project/dst/a.py');click('undo');assert.equal(editor.value,'x = 0');
 await key('dst/a.py','F2','F2',false);
 const form=doc.querySelector('dialog[open] form');form.querySelector('input').value='exists.py';
 form.dispatchEvent(new window.Event('submit',{cancelable:true}));await tick();await tick();
 assert.equal(title(),'/project/dst/a.py');assert.deepEqual(calls.at(-1),['rename','dst/a.py','exists.py']);
 await key('dst/a.py','Delete','Delete',false);
 const answer=async text=>{[...doc.querySelectorAll('dialog[open] button')].find(btn=>btn.textContent===text).click();await tick();};
 await answer('Продолжить');assert.match(doc.querySelector('dialog[open]').textContent,/окончательно/);
 await answer('Отмена');assert.deepEqual(calls.at(-1),['trash','dst/a.py','']);
 assert.equal(title(),'/project/dst/a.py');assert.equal(editor.value,'x = 0');assert.deepEqual(writes,[]);dom.window.close();
});

test('открытие исходника SVG, CRLF, сохранение и отсутствие исполнения разметки',async()=>{
 const text='<svg xmlns="http://www.w3.org/2000/svg">\r\n<script>alert(1)</script>\r\n</svg>';
 const writes=[],path='/work/icon.svg';
 const {dom,window,doc,editor}=setup({
  Open:async()=>({path,format:'image',imageURL:'data:image/svg+xml;base64,PHN2Zy8+'}),
  OpenText:async()=>({path,format:'text',text}),
  SaveTyped:async(path,text,saveAs,occupied,format)=>{writes.push([path,text,format]);return {path,text};},
 });
 await window.nativeCommand('open');await window.nativeCommand('openText');
 assert.equal(doc.querySelectorAll('[role=tab]').length,2);
 assert.equal(editor.readOnly,false);assert.equal(editor.value,text.replaceAll('\r\n','\n'));
 assert.equal(doc.querySelector('#highlight-content').textContent,editor.value+'\n');
 assert.equal(doc.querySelector('#highlight-content script'),null);assert.ok(doc.querySelector('#highlight-content .tok-typeName'));
 assert.equal(doc.querySelector('#state').textContent,'Сохранён');
 await window.nativeCommand('save');
 assert.deepEqual(writes,[[path,text,'text']]);assert.equal(doc.querySelector('main').dataset.mode,'edit');
 assert.equal(doc.querySelector('#document-format').textContent,'XML');dom.window.close();
});

test('меню старого корня не действует на одноимённый файл нового пространства',async()=>{
 const state=root=>({root,plain:true,nodes:[{path:'same.go',name:'same.go'}]});
 let finish;const calls=[];
 const {dom,doc,window}=setup({
  RestoreSession:async()=>({documents:[]}),
  WorkspaceLast:async()=>'/one',WorkspaceList:async()=>['/one','/two'],
  WorkspaceOpen:path=>path==='/one'?state(path):new Promise(resolve=>{finish=()=>resolve(state(path));}),
  WorkspaceChange:async(...args)=>{calls.push(args);return state('/two');},
 },{'stroka.active-panel':'space'});
 await tick();await tick();
 const row=doc.querySelector('#space .tree-file');
 const context=()=>row.dispatchEvent(new window.MouseEvent('contextmenu',{bubbles:true,cancelable:true}));
 context();const stale=[...doc.querySelectorAll('.workspace-context button')].find(b=>b.textContent==='Удалить');
 pickWorkspace(doc,'/two');
 context();assert.equal(doc.querySelector('.workspace-context'),null);
 finish();await tick();stale.click();await tick();
 assert.equal(doc.querySelector('#workspace-switch').value,'/two');assert.equal(doc.querySelector('dialog[open]'),null);assert.deepEqual(calls,[]);
 dom.window.close();
});

test('переименование Markdown в исходник обновляет режим, язык и сохраняет правки в памяти',async()=>{
 const state=name=>({root:'/code',plain:true,nodes:[{name,path:name}]});
 const {dom,doc,editor,window}=setup({
  RestoreSession:async()=>({documents:[{path:'/code/note.md',text:'# Заметка'}]}),
  WorkspaceLast:async()=>'/code',WorkspaceOpen:async()=>state('note.md'),
  WorkspaceChange:async(action,path,name)=>state(name),
 },{'stroka.active-panel':'space'});
 await tick();await tick();
 editor.value='package example';editor.dispatchEvent(new window.Event('input'));
 doc.querySelector('#space .tree-file').dispatchEvent(new window.KeyboardEvent('keydown',{key:'F2',bubbles:true}));
 const form=doc.querySelector('dialog[open] form');form.querySelector('input').value='example.go';
 form.dispatchEvent(new window.Event('submit',{cancelable:true}));await tick();
 assert.equal(doc.querySelector('#document-format').textContent,'Go');
 assert.equal(doc.querySelector('#state').textContent,'Изменён');
 assert.equal(doc.querySelector('main').dataset.mode,'edit');assert.equal(editor.value,'package example');
 await window.nativeCommand('undo');assert.equal(editor.value,'# Заметка');dom.window.close();
});

test('Git привязан к активному файлу, поздний ответ не подменяет другой репозиторий',async()=>{
 let file='/first/a.txt',reply;
 const {dom,doc,click}=setup({
  Open:async()=>({path:file,text:'x'}),
  GitInfo:path=>path==='/first/a.txt'?new Promise(resolve=>{reply=resolve;}):Promise.resolve(path==='/second/b.txt'?{root:'/second',name:'second',branch:'work'}:{}),
 });
 try{
  click('open');await tick();
  file='/second/b.txt';click('open');await tick();
  reply({root:'/first',name:'first',branch:'main'});await tick();
  assert.equal(doc.querySelector('.git-repo').textContent,'second');
  assert.equal(doc.querySelector('.git-branch').textContent,'work');
  assert.equal(doc.querySelector('footer').firstElementChild.className,'git-bar');
  assert.ok(doc.querySelector('.text-zoom-tools + #status + #document-format + #document-encoding'));
  assert.equal(doc.querySelector('.text-zoom-tools').lastElementChild.id,'preview-zoom');
  assert.match(doc.querySelector('#status').textContent,/Строк: 1 · Символов: 1/);
  assert.ok(doc.querySelector('.git-bar').firstChild.classList.contains('git-toggle'));
  assert.deepEqual([...doc.querySelectorAll('.git-bar .git-icon')].map(b=>b.dataset.hint),['Fetch','Log и Console','Clone','Merge','Rollback','Pull','Commit','Push']);
  file='/outside.txt';click('open');await tick();
  assert.equal(doc.querySelector('.git-bar').hidden,true);
  click('new');await tick();assert.equal(doc.querySelector('.git-bar').hidden,true);
 }finally{dom.window.close();}
});

test('Git ищет по скрытым веткам, экранирует имена и подтверждает удаление на сервере',async()=>{
 const refs=Array.from({length:9},(_,i)=>({id:'refs/remotes/origin/task-'+i,kind:'remotes',name:'origin/task-'+i,remote:'origin',subject:'<img src=x>',hash:'abcde0'+i,time:100}));
 refs.unshift({name:'main',kind:'heads',id:'refs/heads/main',hash:'11111111'});
 const requests=[];
 const {dom,window,doc,click}=setup({
  Open:async()=>({path:'/repo/a.go',text:'a'}),
  GitInfo:async()=>({root:'/repo',name:'repo',branch:'main',head:'11111111',refs}),
  GitRun:async q=>{requests.push(q);},
 });
 try{
  click('open');await tick();doc.querySelector('.git-toggle').click();await tick();
  const dialog=doc.querySelector('#git-dialog');
  assert.equal(dialog.querySelectorAll('.git-ref').length,6);
  assert.equal(dialog.querySelector('[aria-current=true] .git-age').textContent,'1111111');
  assert.equal(dialog.querySelector('.git-detail img'),null);
  assert.match(dialog.textContent,/<img src=x>/);
  assert.equal(dialog.querySelector('[data-hint="Удалить main"]'),null);
  const search=dialog.querySelector('input');search.value='TASK-8';search.dispatchEvent(new window.Event('input'));
  assert.equal(dialog.querySelectorAll('.git-ref').length,1);
  dialog.querySelector('.git-remove').click();assert.equal(requests.length,0);
  assert.match(dialog.textContent,/на сервере/);
  dialog.querySelector('.git-danger').click();await tick();
  assert.equal(requests[0].ref,'refs/remotes/origin/task-8');
  assert.equal(requests[0].confirm,true);
  assert.equal(requests[0].hash,'abcde08');
 }finally{dom.window.close();}
});

function gitForm(run,changes={},preferences={}){
 const calls=[],info={root:'/repo',name:'repo',branch:'main',head:'11111111',refs:[],remotes:['origin'],...changes};
 let reads=0;
 const context=setup({
  Open:async()=>({path:info.root+'/a.txt',text:'initial'}),
  GitInfo:async()=>({...info}),
  GitRun:async q=>{calls.push(q);return run(q,info);},
  GitRead:async()=>{reads++;return {path:'/repo/a.txt',text:'обновлено'};},
  GitChanges:async()=>[{path:'a.txt',status:' M'},{path:'b.txt',status:'??'}],
 },preferences);
 const dialog=context.doc.querySelector('#git-dialog'),q=selector=>dialog.querySelector(selector);
 const press=async name=>{
  const button=[...dialog.querySelectorAll('button')].find(item=>item.textContent===name);
  assert.ok(button&&!button.disabled,'Нет активной кнопки '+name);
  button.click();await tick();
 };
 const open=async name=>{context.doc.querySelector('.git-bar [aria-label="'+name+'"]').click();await tick();};
 return {...context,dialog,calls,reads:()=>reads,q,press,open};
}

function checkGitSplit(grid){
 const grip=grid.querySelector('[role=separator]');
 assert.equal(grip.getAttribute('aria-orientation'),'vertical');
 assert.equal(grip.nextElementSibling,grid.querySelector('pre'));
 Object.defineProperty(grid,'clientWidth',{value:800});
 grid.firstElementChild.getBoundingClientRect=()=>({width:320});
 grip.setPointerCapture=()=>{};
 grip.onpointerdown({button:0,pointerId:1,isPrimary:true,clientX:340,preventDefault(){}});
 grip.onpointermove({pointerId:2,clientX:0});
 assert.equal(grid.style.getPropertyValue('--git-left'),'');
 grip.onpointermove({pointerId:1,clientX:420});grip.onlostpointercapture();
 assert.equal(grid.style.getPropertyValue('--git-left'),'50%');
 grip.ondblclick();assert.equal(grid.style.getPropertyValue('--git-left'),'');
}

test('Commit показывает операции рядом с путями и не меняет размер следующего окна Git',async()=>{
 const {dom,window,click,dialog,calls,q,open,press}=gitForm(()=>'+правка');
 const files=[
  ['MM','src/code.go','modified','Изменён'],['AM','docs/введение.md','added','Создан'],
  [' D','old.txt','deleted','Удалён'],['D ','before.txt','deleted','Удалён'],
  ['??','new.txt','untracked','Не в Git'],['!!','.env','ignored','Исключён'],
 ];
 window.go.desktop.Commands.GitChanges=async()=>files.map(([status,path])=>({status,path}));
 try{
  click('open');await tick();await open('Commit');
  q('.git-untracked summary').click();await tick();
  const rows=[...dialog.querySelectorAll('.git-file')];assert.equal(rows.length,files.length);
  for(const [i,[status,path,color,label]] of files.entries()){
   const row=rows[i],item=row.querySelector('.git-filename'),badge=row.querySelector('.git-badge');
   assert.equal(item.textContent,path);assert.equal(item.previousElementSibling,badge);
   assert.equal(row.dataset.gitStatus,color);assert.equal(badge.textContent,label);assert.ok(badge.dataset.hint.endsWith(status));
  }
  await press('old.txt');assert.deepEqual([...calls[0].paths],['old.txt']);
  checkGitSplit(q('.git-grid'));
  assert.equal(dialog.querySelectorAll('.git-resize').length,8);
  dialog.getBoundingClientRect=()=>({left:80,top:50,right:850,bottom:600,width:770,height:550});
  const grip=q('.git-resize[data-side=se]');
  grip.setPointerCapture=()=>{};
  const pointer=(x,y)=>({button:0,pointerId:1,isPrimary:true,clientX:x,clientY:y,preventDefault(){}});
  grip.onpointerdown(pointer(849,599));grip.onpointermove(pointer(949,669));grip.onlostpointercapture();
  assert.equal(dialog.style.getPropertyValue('--git-dialog-width'),'870px');
  assert.equal(dialog.style.getPropertyValue('--git-dialog-height'),'620px');
  assert.equal(q('.git-preview').textContent,'+правка');
  await press('Отмена');await open('Rollback');
  checkGitSplit(q('.git-grid'));
  assert.equal(q('.git-resize'),null);assert.equal(dialog.style.getPropertyValue('--git-dialog-width'),'');
  assert.ok(!dialog.classList.contains('git-resizable'));
 }finally{dom.window.close();}
});

test('Commit разделяет отслеживаемые, новые и игнорируемые файлы, Rollback не включает новые и игнорируемые',async()=>{
 const {dom,window,click,dialog,calls,q,open,press}=gitForm(req=>req.action==='ignored'?'cache/one.tmp\0skip.tmp\0':'');
 const changes=[{path:'b.txt',status:'??'},{path:'skip.tmp',status:'!!'},{path:'cache/',status:'!!'},{path:'a.txt',status:' M'},{path:'staged',status:'A '}];
 window.go.desktop.Commands.GitChanges=async()=>changes;
 try{
  click('open');await tick();await open('Rollback');
  assert.equal(q('.git-untracked'),null);
  assert.equal(dialog.querySelectorAll('.git-file').length,1);
  await press('Отмена');await open('Commit');
  const group=q('.git-untracked'),summary=q('.git-untracked summary');
  assert.equal(summary.textContent,'Неотслеживаемые файлы');
  assert.equal(group.open,false);assert.equal(group,q('.git-files').lastChild);
  assert.deepEqual([...dialog.querySelectorAll('.git-files>.git-file input')].map(b=>b.checked),[true,true]);
  assert.equal(calls.length,0);
  const all=q('.git-check input'),added=q('.git-untracked input');
  all.click();all.click();assert.equal(added.checked,false);
  summary.click();await tick();await tick();
  assert.deepEqual(calls.map(c=>c.action),['ignored']);
  const ignored=[...group.querySelectorAll('.git-ignored input')];
  assert.deepEqual(ignored.map(b=>b.getAttribute('aria-label')),['cache/one.tmp','skip.tmp']);
  assert.ok(ignored.every(b=>b.disabled&&!b.checked));
  added.click();summary.click();await tick();
  assert.match(summary.textContent,/выбрано 1/);
  all.click();assert.ok(added.checked);
  summary.click();await tick();assert.equal(calls.length,1);
  q('textarea').value='Новый файл';q('textarea').dispatchEvent(new window.Event('input'));
  await press('Commit');assert.equal(calls[1].action,'commit');assert.equal(calls[1].paths.join(','),'b.txt');
 }finally{dom.window.close();}
});

test('Commit только с игнорируемыми путями остаётся доступен для просмотра без записи',async()=>{
 const {dom,window,click,q,open,calls}=gitForm(()=>{});
 window.go.desktop.Commands.GitChanges=async()=>[{path:'.env',status:'!!'}];
 try{
  click('open');await tick();await open('Commit');
  assert.equal(q('.git-untracked').open,false);
  q('summary').click();await tick();await tick();
  assert.ok(q('.git-ignored input').disabled);
  q('textarea').value='Тест';q('textarea').dispatchEvent(new window.Event('input'));
  assert.ok(q('.git-primary').disabled);assert.equal(calls.length,0);
 }finally{dom.window.close();}
});

test('Git Pull показывает обе стороны, отменяется без записи и подтверждает ровно один способ',async()=>{
 for(const method of ['Merge','Rebase']){
  const choice={hash:'aaabbbcc',ahead:3,behind:4,token:'получено'};
  const {dom,doc,editor,dialog,calls,reads,q,open,press,click}=gitForm(req=>req.strategy?'':JSON.stringify(choice));
  try{
   click('open');await tick();
   for(const action of ['Отмена',method]){
    await open('Pull');q('input').value='release/test';
    await press('Pull');
    assert.match(dialog.textContent,/origin\/release\/test → main/);
    assert.match(dialog.textContent,/1111111\) — 3/);
    assert.match(dialog.textContent,/aaabbbc\) — 4/);
    assert.equal(doc.activeElement.textContent,'Отмена');
    assert.equal(reads(),0);assert.equal(editor.value,'initial');
    await press(action);
    assert.ok(!dialog.open);
    if(action==='Отмена')assert.equal(calls.length,1);
   }
   assert.equal(calls.length,3);
   const request=calls[2];
   assert.equal(request.action,'pull');assert.equal(request.name,'release/test');
   assert.equal(request.strategy,method.toLowerCase());assert.equal(request.remote,'origin');
   assert.equal(request.confirm,true);assert.equal(request.hash,choice.hash);assert.equal(request.token,choice.token);
   assert.equal(reads(),1);assert.equal(editor.value,'обновлено');
  }finally{dom.window.close();}
 }
});

test('Git Pull различает fast-forward, сбой Fetch, несохранённый текст и остановку Rebase',async()=>{
 let mode='fetch';
 const {dom,window,editor,click,calls,q,dialog,open,press}=gitForm(req=>{
  if(mode==='fetch')throw Error('ошибка сети');
  if(mode==='ff')return '';
  if(req.strategy)throw Error('git rebase --continue');
  return JSON.stringify({ahead:1,behind:1,token:'hash',hash:'abcdef12'});
 });
 try{
  click('open');await tick();
  await open('Pull');await press('Pull');
  assert.match(q('.git-error').textContent,/ошибка сети/);
  mode='ff';await press('Pull');assert.ok(!dialog.open);
  assert.equal(editor.value,'обновлено');
  mode='conflict';await open('Pull');await press('Pull');await press('Rebase');
  assert.match(q('.git-error').textContent,/git rebase --continue/);
  assert.equal(q('.git-primary'),null);await press('Закрыть');
  editor.value='несохранено';editor.dispatchEvent(new window.Event('input'));
  await open('Pull');await press('Pull');
  assert.match(q('.git-error').textContent,/сохраните/);
  assert.equal(editor.value,'несохранено');assert.equal(calls.length,4);
 }finally{dom.window.close();}
});

test('Git Commit завершает слияние по снимку индекса без выбора отдельных файлов',async()=>{
 const merge={token:'снимок',changes:[{path:'a.txt',status:'M'},{path:'новый.txt',status:'A'}]};
 const {dom,window,click,calls,q,open,press,dialog}=gitForm((req,info)=>{
  if(req.action==='diff')return '+версия из индекса';
  if(req.action==='commit'){info.head='22222222';delete info.merge;}
  return '';
 },{merge});
 try{
  click('open');await tick();await open('Commit');
  assert.match(q('h2').textContent,/слияни/i);
  assert.match(q('.git-hint').textContent,/весь индекс/);
  assert.equal(q('input[type=checkbox]'),null);
  assert.equal(dialog.querySelectorAll('.git-file').length,2);
  assert.match(dialog.textContent,/новый.txt/);
  assert.doesNotMatch(dialog.textContent,/b\.txt/);
  assert.ok(q('.git-primary').disabled);
  await press('a.txt');
  assert.match(q('.git-preview').textContent,/версия из индекса/);
  assert.equal(calls[0].token,merge.token);
  q('textarea').value='Слияние';q('textarea').dispatchEvent(new window.Event('input'));
  await press('Commit and Push');
  assert.equal(calls[1].action,'commit');assert.equal(calls[1].message,'Слияние');
  assert.deepEqual([...calls[1].paths],['a.txt','новый.txt']);
  assert.ok(calls[1].confirm);assert.equal(calls[1].token,merge.token);
  assert.equal(calls[2].action,'outgoing');assert.equal(calls[2].head,'22222222');
  await press('Отмена');await open('Commit');
  assert.ok(q('input[type=checkbox]'));assert.equal(q('textarea').value,'Слияние');
 }finally{dom.window.close();}
});

test('Git Merge при конфликте открывает три панели, пакетное принятие пропускает красные строки',async()=>{
 const versions={base:'a\nb\nc\nd\ne\n',left:'A\nb\nLEFT\nd\ne\n',right:'a\nb\nRIGHT\nd\nE\n',token:'путь'};
 const refs=[{id:'refs/heads/feature',hash:'22222222',name:'feature',kind:'heads'}];
 const {dom,click,calls,q,open,press,dialog,reads}=gitForm((req,info)=>{
  if(req.action==='merge'){
   info.merge={token:'старый',changes:[{status:'U',path:'a.txt'}]};throw Error('conflict');
  }
  if(req.action==='conflict')return JSON.stringify(versions);
  if(req.action==='resolve'){
   delete info.remotes;
   info.merge={token:'новый',changes:[{status:'M',path:'a.txt'}]};
  }
  return '';
 },{refs});
 try{
  click('open');await tick();await open('Merge');await press('Merge');
  assert.equal(dialog.querySelectorAll('.merge-pane').length,3);
  assert.equal(dialog.querySelectorAll('.git-splitter').length,2);
  assert.equal(dialog.querySelectorAll('.git-resize').length,8);
  assert.match(q('.merge-left .merge-title').textContent,/main/);
  assert.match(q('.merge-right .merge-title').textContent,/feature/);
  const mid=q('.merge-result textarea');
  assert.equal(mid.value,versions.base);
  await press('Применить все изменения с обеих сторон');
  assert.equal(mid.value,'A\nb\nc\nd\nE\n');assert.ok(q('.git-primary').disabled);
  assert.equal(dialog.querySelectorAll('.merge-band[data-kind=conflict]').length,3);
  const undo=q('[data-hint="Отменить действие"]'),redo=q('[data-hint="Повторить действие"]');
  const key=()=>mid.dispatchEvent(new dom.window.KeyboardEvent('keydown',{ctrlKey:true,code:'KeyZ',bubbles:true,cancelable:true}));
  undo.focus();undo.click();
  assert.equal(mid.value,versions.base);
  assert.equal(dialog.querySelectorAll('.merge-band[data-kind=change]').length,4);
  assert.ok(q('[data-take=left]'));assert.ok(q('[data-take=right]'));
  redo.click();
  mid.scrollTop=973;mid.scrollLeft=37;mid.setSelectionRange(2,4);
  const take=()=>q('[data-take=right]').click();
  take();mid.scrollTop=3000;
  undo.focus();undo.click();
  const restored=()=>{
   assert.equal(mid.value,'A\nb\nc\nd\nE\n');
   assert.equal(dialog.querySelectorAll('.merge-band[data-kind=conflict]').length,3);
   assert.ok(q('[data-take=left]'));assert.ok(q('[data-take=right]'));assert.ok(q('[data-take=both]'));
   assert.deepEqual([mid.selectionStart,mid.selectionEnd,mid.scrollTop,mid.scrollLeft],[2,4,973,37]);
  };
  restored();redo.click();key();restored();take();
  assert.equal(mid.value,'A\nb\nRIGHT\nd\nE\n');
  assert.equal(calls.filter(r=>r.action==='resolve').length,0);
  await press('Сохранить и добавить в Git');
  const req=calls.at(-1);
  assert.equal(req.action,'resolve');assert.equal(req.result,mid.value);
  assert.equal(req.paths.join(','),'a.txt');assert.equal(req.token,versions.token);assert.ok(req.confirm);
  assert.equal(reads(),2);
  assert.match(dialog.textContent,/Commit · Слияние/);assert.equal(q('.git-conflict'),null);
  assert.equal(dialog.querySelectorAll('.git-resize').length,8);
  assert.ok([...dialog.querySelectorAll('.git-primary')].every(b=>b.disabled));
 }finally{dom.window.close();}
});

test('Git Commit сохраняет черновик, ручную правку конфликта и защищает от закрытия и ошибки записи',async()=>{
 const merge={token:'индекс',changes:[{status:'U',path:'a.txt'},{status:'U',path:'b.txt'}]};
 let fail=true;
 const {dom,window,click,q,open,press,dialog,calls}=gitForm(req=>{
  if(req.action==='conflict')return JSON.stringify({base:'исходник',left:'<b>left</b>',right:'right',token:'t'});
  if(req.action==='resolve'){
   if(fail)throw Error('изменён на диске');
   merge.changes.find(c=>c.path===req.paths[0]).status='M';
  }
  return '';
 },{merge});
 try{
  click('open');await tick();await open('Commit');
  q('.git-message').value='Мой коммит';
  await press('Разрешить');
  assert.equal(q('.merge-left b'),null);
  const mid=q('.merge-result textarea');
  mid.value='свой текст';mid.dispatchEvent(new window.Event('input'));
  await press('Отмена');assert.ok(dialog.open);await press('Продолжить редактирование');
  assert.equal(mid.value,'свой текст');
  q('[data-take=keep]').click();
  await press('Сохранить и добавить в Git');
  assert.match(q('.git-error').textContent,/изменён на диске/);assert.equal(mid.value,'свой текст');
  fail=false;await press('Сохранить и добавить в Git');
  assert.equal(q('.merge-file select').value,'b.txt');
  q('[data-take=left]').click();await press('Сохранить и добавить в Git');
  assert.equal(q('.git-message').value,'Мой коммит');
  assert.deepEqual(calls.filter(c=>c.action==='resolve').map(c=>c.result),['свой текст','свой текст','<b>left</b>']);
 }finally{dom.window.close();}
});

test('Git Pull при конфликте не перезаписывает несохранённую вкладку, после отмены можно вернуться через Merge',async()=>{
 const {dom,window,editor,click,open,press,q,calls}=gitForm((req,info)=>{
  if(req.action==='pull'){
   if(!req.strategy)return JSON.stringify({hash:'ha',ahead:1,behind:1,token:'план'});
   info.merge={token:'m',changes:[{path:'a.txt',status:'U'}]};throw Error('Merge');
  }
  if(req.action==='conflict')return JSON.stringify({base:'',left:'left',right:'right',token:'t'});
  return '';
 });
 try{
  click('open');await tick();await open('Pull');q('input').value='master';await press('Pull');await press('Merge');
  assert.match(q('.merge-right .merge-title').textContent,/origin\/master/);
  await press('Отмена');
  editor.value='несохранённая правка';editor.dispatchEvent(new window.Event('input'));
  await open('Merge');q('[data-take=left]').click();await press('Сохранить и добавить в Git');
  assert.match(q('.git-error').textContent,/сохраните/);
  assert.equal(calls.some(c=>c.action==='resolve'),false);
  assert.equal(editor.value,'несохранённая правка');
  await press('Отмена');await press('Отбросить');
 }finally{dom.window.close();}
});

test('Git Commit при конфликте показывает пути и запрещает обе кнопки до разрешения',async()=>{
 const merge={token:'снимок',changes:[{path:'b.md',status:'M'},{path:'конфликт.txt',status:'U'}]};
 const {dom,window,click,calls,q,open,press,dialog}=gitForm(()=>'',{merge});
 try{
  click('open');await tick();await open('Commit');
  assert.match(dialog.textContent,/git add/);
  assert.equal(q('.git-file'),q('.git-conflict'));
  assert.equal(q('.git-conflict .git-badge').textContent,'Конфликт');
  assert.equal(q('.git-conflict .git-filename').textContent,'конфликт.txt');
  q('textarea').value='Черновик';q('textarea').dispatchEvent(new window.Event('input'));
  const actions=dialog.querySelectorAll('.git-primary');
  assert.equal(actions.length,2);
  assert.ok([...actions].every(button=>button.disabled));
  await press('Отмена');assert.equal(calls.length,0);
  await open('Rollback');assert.ok(q('input[type=checkbox]'));
  assert.doesNotMatch(dialog.textContent,/слияни/i);
 }finally{dom.window.close();}
});

test('Git Commit разрешает завершить слияние без отличий от HEAD',async()=>{
 const merge={token:'снимок',changes:null};
 const {dom,window,click,calls,q,open,press,dialog}=gitForm(()=>'',{merge});
 try{
  click('open');await tick();await open('Commit');
  assert.match(dialog.textContent,/совпадает с HEAD/);assert.equal(q('.git-grid'),null);
  q('textarea').value='Выбрана текущая версия';q('textarea').dispatchEvent(new window.Event('input'));
  await press('Commit');
  assert.equal(calls.length,1);assert.equal(calls[0].paths.length,0);
  assert.equal(calls[0].token,merge.token);assert.equal(calls[0].confirm,true);
 }finally{dom.window.close();}
});

test('Git помнит последнее сообщение успешного коммита для каждого репозитория после перезапуска',async()=>{
 const first='Правка формы\n\nПроверка <данных> и &',second='Вторая правка';
 let preferences;
 const {dom,window,click,open,press,q}=gitForm((req,info)=>{
  if(req.action==='commit'){
   if(req.message==='ошибка')throw Error('отказ Git');
   info.head=req.message===first?'22222222':'33333333';
  }
  return '';
 });
 function fill(value){
  q('textarea').value=value;
  q('textarea').dispatchEvent(new window.Event('input'));
 }
 try{
  click('open');await tick();await open('Commit');
  assert.equal(q('textarea').value,'');
  fill(first);await press('Commit');await open('Commit');
  const message=q('textarea');
  assert.equal(message.value,first);
  assert.equal(message.selectionStart,0);assert.equal(message.selectionEnd,first.length);
  assert.equal(q('.git-primary').disabled,false);
  fill('отмена');await press('Отмена');await open('Commit');
  assert.equal(q('textarea').value,first);
  fill('ошибка');await press('Commit');
  assert.equal(q('textarea').value,'ошибка');await press('Отмена');await open('Commit');
  assert.equal(q('textarea').value,first);
  fill(second);await press('Commit and Push');await press('Отмена');
  preferences={...window.localStorage};
 }finally{dom.window.close();}
 for(const root of ['/repo','/other']){
  const next=gitForm(()=>{}, {root},preferences);
  try{
   next.click('open');await tick();await next.open('Commit');
   assert.equal(next.q('textarea').value,root==='/repo'?second:'');
   assert.equal(next.calls.length,0);
  }finally{next.dom.window.close();}
 }
});

test('Git Commit and Push сохраняет выбор, открывает Push с новым HEAD и ждёт подтверждения',async()=>{
 for(const cancel of [true,false]){
  const {dom,window,click,dialog,calls,q,open,press}=gitForm((req,info)=>{
   if(req.action==='commit'){info.head='22222222';return '';}
   if(req.action==='outgoing')return '2222222 Пример';
   if(req.action==='push')throw Error('сервер отклонил запрос');
  });
  try{
   click('open');await tick();await open('Commit');
   const [plain,both]=dialog.querySelectorAll('.git-actions .git-primary');
   assert.equal(plain.textContent,'Commit');assert.equal(both.textContent,'Commit and Push');
   assert.ok(plain.disabled&&both.disabled);
   q('textarea').value='Пример';q('textarea').dispatchEvent(new window.Event('input'));
   q('.git-file input').click();assert.ok(plain.disabled&&both.disabled);
   q('.git-untracked summary').click();q('.git-untracked input').click();assert.ok(!plain.disabled&&!both.disabled);
   await press('Commit and Push');
   assert.equal(calls.map(r=>r.action).join(','),'commit,outgoing');
   assert.equal(calls[0].paths.join(','),'b.txt');assert.equal(calls[0].message,'Пример');
   assert.equal(calls[0].head,'11111111');assert.equal(calls[1].head,'22222222');
   assert.equal(q('.git-preview').textContent,'2222222 Пример');
   assert.match(dialog.textContent,/Коммит создан локально/);
   if(cancel){
    await press('Отмена');assert.ok(!dialog.open);assert.equal(calls.length,2);
   }else{
    q('input').value='feature/demo';await press('Push');
    assert.equal(calls[2].action,'push');assert.equal(calls[2].head,'22222222');
    assert.equal(calls[2].name,'feature/demo');
    assert.match(q('.git-error').textContent,/сервер отклонил/);
    assert.equal(q('textarea'),null);
   }
  }finally{dom.window.close();}
 }
});

test('Git Commit and Push не отправляет при ошибке коммита, без сервера и при смене ветки',async()=>{
 for(const mode of ['failure','offline','changed']){
  const {dom,window,click,calls,q,open,press}=gitForm((req,info)=>{
   if(mode==='failure')throw Error('коммит не выполнен');
   info.head='22222222';
   if(mode==='changed')info.branch='other';
  },mode==='offline'?{remotes:[]}:undefined);
  try{
   click('open');await tick();await open('Commit');
   q('textarea').value='Пример';q('textarea').dispatchEvent(new window.Event('input'));
   if(mode==='offline'){
    assert.ok(q('.git-actions button:last-child').disabled);
    await press('Commit');
   }else{
    await press('Commit and Push');
    if(mode==='failure'){
     assert.equal(q('textarea').value,'Пример');assert.match(q('.git-error').textContent,/коммит не выполнен/);
    }else assert.match(q('.git-error').textContent,/Проверьте текущую ветку/);
   }
   assert.equal(calls.map(r=>r.action).join(','),'commit');
  }finally{dom.window.close();}
 }
});

test('Git блокирует смену ветки при несохранённой правке и перечитывает чистый документ',async()=>{
 const refs=[{id:'refs/heads/work',name:'work',kind:'heads',hash:'123456789'}];
 let calls=0;
 const {dom,window,doc,editor,click}=setup({
  Open:async()=>({path:'/repo/a.txt',text:'initial'}),
  GitInfo:async()=>({root:'/repo',name:'repo',branch:'main',head:'00000000',refs}),
  GitRun:async()=>{calls++;},GitRead:async()=>({path:'/repo/a.txt',text:'new'}),
 });
 const change=async()=>{
  doc.querySelector('.git-toggle').click();await tick();
  doc.querySelector('.git-ref').click();await tick();
 };
 try{
  click('open');await tick();
  editor.value='unsaved';editor.dispatchEvent(new window.Event('input'));
  await change();assert.equal(calls,0);assert.equal(editor.value,'unsaved');
  assert.match(doc.querySelector('.git-error').textContent,/сохраните/);
  doc.querySelector('#git-dialog').dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape'}));
  click('save');await tick();await change();
  assert.equal(calls,1);assert.equal(editor.value,'new');
  click('undo');assert.equal(editor.value,'new');
 }finally{dom.window.close();}
});

test('пустое пространство и скрытый черновик переживают отмену выхода, пути разделены',async()=>{
 const writes=[],saved=[];let quits=0;
 const {dom,doc,editor,window,click}=setup({
  WorkspaceLast:async()=>'/one',WorkspaceList:async()=>['/one','/two'],
  WorkspaceOpen:async root=>({root,plain:true,nodes:[]}),
  RestoreWorkspaceSession:async root=>({documents:root==='/one'?[{path:'/one/App.java',text:'public class App {}'}]:[]}),
  RememberWorkspaceSession:async(root,paths,active)=>writes.push([root,[...paths],active]),
  SaveTyped:async(path,text)=>{saved.push([path,text]);return {path,text};},
  Quit:async()=>{quits++;},
 },{'stroka.active-panel':'space'});
 try{
  const select=async root=>{pickWorkspace(doc,root);await tick();};
  await tick();
  assert.ok(doc.querySelector('#highlight-content .tok-keyword'));assert.ok(doc.querySelector('#diagram-settings').hidden);
  editor.value='class Edited {}';editor.dispatchEvent(new window.Event('input'));
  await select('/two');
  assert.equal(editor.value,'');assert.equal(doc.querySelectorAll('#tabs .tab').length,0);
  assert.ok(editor.readOnly);click('closeTab');await tick();assert.equal(doc.querySelectorAll('#tabs .tab').length,0);
  click('new');await tick();assert.equal(doc.querySelectorAll('#tabs .tab').length,1);click('closeTab');await tick();
  const close=window.nativeCommand('close');await tick();assert.ok(doc.querySelector('#confirm').textContent.includes('/one/App.java'));
  doc.querySelector('[data-answer=cancel]').click();await close;
  assert.equal(quits,0);assert.equal(editor.value,'');assert.equal(doc.querySelectorAll('#tabs .tab').length,0);
  await select('/one');assert.equal(editor.value,'class Edited {}');click('undo');assert.equal(editor.value,'public class App {}');
  click('redo');await select('/two');
  const again=window.nativeCommand('close');await tick();doc.querySelector('[data-answer=save]').click();await again;
  assert.equal(quits,1);assert.deepEqual(saved,[['/one/App.java','class Edited {}']]);
  assert.ok(writes.every(([root,paths])=>paths.every(p=>p.startsWith(root+'/'))));
  assert.deepEqual(writes.at(-1),['/two',[],'']);
 }finally{dom.window.close();}
});

test('Git и основная инструкция доступны отдельно, «Диаграмма» появляется только для PlantUML',async()=>{
 const {dom,doc,click}=setup({Open:async()=>({path:'/a.puml',text:'@startuml\nA -> B\n@enduml'})});
 try{
  const settings=doc.querySelector('#diagram-settings');assert.ok(settings.hidden);
  click('open');await tick();assert.ok(!settings.hidden);click('gitManual');assert.ok(settings.hidden);
  assert.equal(doc.querySelector('#preview h1').textContent,'Инструкция Git');
  const items=[...doc.querySelectorAll('#manual-contents button')].map(b=>b.textContent);
  assert.ok(items.includes('Изменения строк'));
  assert.ok(items.includes('Git в дереве пространства'));
  assert.deepEqual(items.slice(2,13),['Fetch','Log и Console','Log','Console','Clone','Merge','Abort Merge','Rollback','Pull','Commit','Push']);
  click('manual');assert.equal(doc.querySelector('#manual-navigation .panel-title').textContent,'Инструкция пользователя');
  click('gitManual');assert.equal(doc.querySelectorAll('#tabs .tab').length,4);
  assert.equal(doc.querySelector('#manual-navigation .panel-title').textContent,'Инструкция Git');
 }finally{dom.window.close();}
});

test('Инструкция по агенту — оглавление, повторное открытие и возврат к черновику',async()=>{
 const writes=[];
 const {dom,doc,window,editor,click}=setup({Save:async()=>writes.push('save')});
 try{
  editor.value='Мой черновик';editor.dispatchEvent(new window.Event('input'));
  const menu=doc.querySelector('nav [data-command=agentManual]');
  assert.equal(menu.closest('details').querySelector('summary').textContent,'Справка');
  menu.click();await tick();
  assert.equal(doc.querySelector('#preview h1').textContent,'Инструкция по агенту');
  assert.equal(doc.querySelector('#manual-navigation .panel-title').textContent,'Инструкция по агенту');
  const toc=[...doc.querySelectorAll('#manual-contents button')].map(button=>button.textContent);
  assert.deepEqual(toc,[...doc.querySelectorAll('#preview h1,#preview h2')].map(h=>h.textContent));
  for(const entry of ['Первый запрос','Подключение и вход','Параметры и контекст','Изменённые файлы','Разрешения и остановка','Если что-то не получается'])assert.ok(toc.includes(entry));
  await window.nativeCommand('agentManual');
  assert.equal(doc.querySelectorAll('#tabs .tab').length,2);
  for(const action of ['edit','save','saveAs'])await window.nativeCommand(action);
  assert.equal(doc.querySelector('main').dataset.mode,'preview');
  assert.ok(editor.readOnly);
  assert.equal(writes.length,0);
  click('closeTab');await tick();
  assert.equal(editor.value,'Мой черновик');
  assert.ok(!editor.readOnly);
 }finally{dom.window.close();}
});

test('подтверждение замены показывает имя как текст и требует явного согласия',()=>{
 const responses=[];let ask;
 const {dom,doc,window}=setup({}, {}, w=>{
  w.runtime.EventsOn=(event,listener)=>{if(event==='confirm-overwrite')ask=listener;};
  w.runtime.EventsEmit=(id,yes)=>responses.push([id,yes]);
 });
 try{
  ask('one','Заменить PNG?','<img src=x>.png');
  const dialog=doc.querySelector('dialog[open]');assert.equal(dialog.querySelector('img'),null);
  assert.equal(doc.activeElement.textContent,'Отмена');dialog.dispatchEvent(new window.Event('cancel'));
  ask('two','Заменить майнд-карту?','документ.stroka');doc.querySelector('dialog[open] .danger').click();
  assert.deepEqual(responses,[['one',false],['two',true]]);assert.equal(doc.querySelector('dialog[open]'),null);
 }finally{dom.window.close();}
});

test('одноимённые вкладки показывают верхний каталог только в активном пространстве',async()=>{
 const api='/ws/service/src/main/config.yaml',web='/ws/client/config.yaml';
 const {dom,doc,editor,window,click}=setup({
  WorkspaceLast:async()=>'/ws',WorkspaceList:async()=>['/ws','/other'],
  WorkspaceOpen:async root=>({root,plain:true,nodes:[]}),
  RestoreWorkspaceSession:async root=>({documents:(root==='/ws'?[api,'/ws/client/README.md']:['/other/src/config.yaml']).map(path=>({path,text:path}))}),
  Open:async()=>({path:web,text:'web'}),
 },{'stroka.active-panel':'space'});
 try{
  const tabs=()=>[...doc.querySelectorAll('#tabs [role=tab]')];
  const labels=()=>tabs().map(t=>t.textContent);
  await tick();assert.deepEqual(labels(),['config.yaml','README.md']);
  click('open');await tick();
  assert.deepEqual(labels(),['service/config.yaml','README.md','client/config.yaml']);
  assert.equal(tabs()[0].dataset.hint,api);
  assert.equal(tabs()[0].nextElementSibling.getAttribute('aria-label'),'Закрыть service/config.yaml');
  assert.ok(tabs()[2].querySelector('.workspace-badge + .file-icon.icon-yaml'));
  editor.value='изменено';editor.dispatchEvent(new window.Event('input'));
  assert.equal(labels()[2],'• client/config.yaml');
  pickWorkspace(doc,'/other');await tick();assert.deepEqual(labels(),['config.yaml']);
  pickWorkspace(doc,'/ws');await tick();
  assert.deepEqual(labels(),['service/config.yaml','README.md','• client/config.yaml']);
  tabs()[0].nextElementSibling.click();await tick();
  assert.deepEqual(labels(),['README.md','• config.yaml']);
  assert.equal(editor.value,'изменено');assert.equal(tabs()[1].dataset.hint,web);
 }finally{dom.window.close();}
});

test('одноимённые вкладки разделяют каталог и имя через / на Windows, в корне и вне пространства',async()=>{
 const root='C:\\work\\repo\\';
 const paths=['one\\src\\Dockerfile','two\\src\\Dockerfile','Dockerfile'].map(path=>root+path);
 paths.push('C:\\work\\repo-copy\\external\\Dockerfile');
 const {dom,doc}=setup({
  WorkspaceLast:async()=>root,WorkspaceOpen:async root=>({root,plain:true,nodes:[]}),
  RestoreWorkspaceSession:async()=>({documents:paths.map(path=>({path,text:'FROM scratch'}))}),
 });
 try{
  await tick();
  const tabs=[...doc.querySelectorAll('#tabs [role=tab]')];
  assert.deepEqual(tabs.map(tab=>tab.textContent),['one/Dockerfile','two/Dockerfile','./Dockerfile','external/Dockerfile']);
  assert.deepEqual(tabs.map(tab=>tab.dataset.hint),paths);
  assert.ok(tabs.every(tab=>tab.querySelector('.icon-docker')));
  assert.equal(tabs[3].querySelector('.workspace-badge'),null);
 }finally{dom.window.close();}
});

test('масштаб 100% равен прежним 90%, значок вкладки следует за значком пространства',async()=>{
 const {dom,doc,window,editor}=setup({
  WorkspaceLast:async()=>'/code',
  WorkspaceOpen:async root=>({root,plain:true,nodes:['App.java','Dockerfile','custom'].map(name=>({path:name,name}))}),
  RestoreWorkspaceSession:async()=>({documents:['App.java','Dockerfile','custom'].map(name=>({path:'/code/'+name,text:'class Test {}'})),activePath:'/code/App.java'}),
 },{'stroka.active-panel':'space','stroka.tab-zoom':JSON.stringify({'/code/Dockerfile':{editor:140,preview:110}})});
 try{
  await tick();
  const tabs=doc.querySelectorAll('#tabs [role=tab]');
  assert.equal(tabs.length,3);
  for(const tab of tabs){
   const icon=tab.querySelector('.workspace-badge + .file-icon');
   const file=[...doc.querySelectorAll('.workspace-tree .tree-file')].find(row=>tab.dataset.hint==='/code/'+row.dataset.path);
   assert.equal(icon.dataset.kind,file.querySelector('.file-icon').dataset.kind);
   assert.equal(icon.nextSibling.textContent,file.dataset.path);
   assert.equal(tab.nextElementSibling.getAttribute('aria-label'),'Закрыть '+file.dataset.path);
  }
  editor.dispatchEvent(new window.WheelEvent('wheel',{bubbles:true,ctrlKey:true,deltaY:-100}));
  assert.equal(doc.querySelector('#zoom').textContent,'110%');
  doc.querySelector('#zoom').click();doc.querySelector('#preview-zoom').click();
  assert.equal(doc.querySelector('main').style.getPropertyValue('--editor-font-size'),'13.5px');
  for(const pane of ['#preview','#minimap-content'])assert.equal(doc.querySelector(pane).style.getPropertyValue('--preview-scale'),'0.9');
  assert.equal(doc.querySelector('.work-area').style.getPropertyValue('--preview-scale'),'');
  tabs[1].click();await tick();
  assert.equal(doc.querySelector('#zoom').textContent,'140%');
 }finally{dom.window.close();}
});

test('Git окрашивает только номера строк, ввод и отмена не запускают Git, смена HEAD убирает метки',async()=>{
 let head='first',base='one\nold\nthird\nlast',reads=0;
 const {dom,doc,editor,window,click}=setup({
  Open:async()=>({path:'/repo/note.txt',text:'one\nnew\nthird\nextra\nlast'}),
  GitInfo:async()=>({root:'/repo',name:'repo',branch:'main',head}),
  GitLineBase:async()=>{reads++;return base;},
 });
 const colors=()=>[...doc.querySelectorAll('#line-number-content>div')].map(row=>row.dataset.gitStatus||'');
 try{
  click('open');await tick();assert.equal(doc.querySelector('#line-numbers').hidden,false);
  assert.deepEqual(colors(),['','modified','','added','']);
  editor.value='one\nold\nlast';editor.dispatchEvent(new window.Event('input'));
  assert.deepEqual(colors(),['','','deleted']);
  click('undo');assert.deepEqual(colors(),['','modified','','added','']);
  doc.querySelector('#zoom').click();
  assert.equal(doc.querySelectorAll('#highlight [data-git-status],#preview [data-git-status]').length,0);
  assert.equal(reads,1);
  head='committed';base=editor.value;window.dispatchEvent(new window.Event('focus'));await tick();
  assert.deepEqual(colors(),['','','','','']);assert.equal(reads,2);
  click('new');await tick();assert.equal(doc.querySelector('#line-number-content [data-git-status]'),null);
 }finally{dom.window.close();}
});

test('неотслеживаемый файл не получает зелёные номера, индекс меняет их без смены HEAD',async()=>{
 for(const head of ['','first']){
  let added=false;
  const {dom,doc,window,editor,click}=setup({
   Open:async()=>({path:'/repo/old.md',text:'первая\nвторая'}),
   GitInfo:async()=>({root:'/repo',name:'repo',branch:'main',head}),
   GitLineBase:async()=>added?{text:'',inHead:false}:null,
  });
  const check=expected=>{
   const rows=doc.querySelectorAll('#line-number-content>[data-git-status]');
   assert.equal(rows.length,expected);
   for(const row of rows)assert.equal(row.dataset.gitStatus,'added');
   if(!expected)assert.equal(doc.querySelector('.change-rail:not([hidden]) [data-kind=added]'),null);
  };
  try{
   click('open');await tick();check(0);
   editor.value+='!';editor.dispatchEvent(new window.Event('input'));check(0);
   added=true;window.dispatchEvent(new window.Event('focus'));await tick();check(2);
   added=false;window.dispatchEvent(new window.Event('focus'));await tick();check(0);
   assert.equal(editor.value,'первая\nвторая!');
  }finally{dom.window.close();}
 }
});

test('запоздавшая база Git от старой вкладки не меняет номера новой',async()=>{
 let path='/repo/old.md',finish;
 const {dom,doc,click}=setup({
  Open:async()=>({path,text:'test'}),
  GitInfo:async()=>({root:'/repo',name:'repo',branch:'main',head:'head'}),
  GitLineBase:file=>file.endsWith('old.md')?new Promise(resolve=>{finish=resolve;}):Promise.resolve(''),
 });
 try{
  click('open');await tick();path='/repo/new.md';click('open');await tick();
  finish('test');await tick();
  assert.equal(doc.querySelector('#line-number-content>div').dataset.gitStatus,'added');
 }finally{dom.window.close();}
});

test('«Отменить изменения» есть только у цветного номера и правит одну строку с возможностью Ctrl+Z',async()=>{
 const before='one\nновая версия\nthree';
 let saves=0;
 const {dom,doc,editor,window,click}=setup({
  Open:async()=>({path:'/repo/a.md',text:before}),
  Save:async()=>{saves++;},
  GitInfo:async()=>({root:'/repo',name:'repo',head:'head'}),
  GitLineBase:async()=>'one\ntwo\nthree\nfour',
 });
 const menu=n=>{
  doc.querySelector('[data-line="'+n+'"] .git-number').dispatchEvent(new window.MouseEvent('contextmenu',{bubbles:true,cancelable:true}));
  return doc.querySelector('[aria-label=Git][role=menu]');
 };
 try{
  click('open');await tick();
  assert.equal(menu(1).children.length,2);
  assert.equal(menu(2).lastChild.textContent,'Отменить изменения');
  menu(2).lastChild.click();assert.equal(editor.value,'one\ntwo\nthree');
  menu(3).lastChild.click();assert.equal(editor.value,'one\ntwo\nthree\nfour');
  click('undo');assert.equal(editor.value,'one\ntwo\nthree');
  click('undo');assert.equal(editor.value,before);
  assert.equal(saves,0);
 }finally{dom.window.close();}
});

test('Rollback у номера использует значок панели, отменяет только выбранную правку и поддерживает Ctrl+Z',async()=>{
 const before='one\nновая версия\nthree\nвставка\nfive\nseven';
 const {dom,doc,editor,click}=setup({
  Open:async()=>({path:'/repo/a.md',text:before}),
  GitInfo:async()=>({root:'/repo',name:'repo',head:'head'}),
  GitLineBase:async()=>({text:'one\ntwo\nthree\nfive\nsix\nseven',inHead:true}),
 });
 const icon=n=>doc.querySelector('[data-line="'+n+'"] .git-revert');
 try{
  click('open');await tick();
  assert.equal(icon(1),null);
  const path=doc.querySelector('.git-bar [data-hint="Rollback"] path').getAttribute('d');
  for(const [n,after] of [[2,before.replace('новая версия','two')],[4,before.replace('вставка\n','')],[6,before.replace('seven','six\nseven')]]){
   assert.equal(icon(n).querySelector('path').getAttribute('d'),path);
   icon(n).click();assert.equal(editor.value,after);
   click('undo');assert.equal(editor.value,before);
  }
 }finally{dom.window.close();}
});

test('кнопка Rollback различает новый файл и пустой файл из HEAD без запроса истории',async()=>{
 let inHead=false;
 const {dom,doc,click,editor}=setup({
  Open:async()=>({path:inHead?'/repo/empty.md':'/repo/new.md',text:'добавлено'}),
  GitInfo:async()=>({root:'/repo',name:'repo',head:'head'}),
  GitLineBase:async()=>({text:'',inHead}),
 });
 try{
  click('open');await tick();
  assert.ok(doc.querySelector('[data-git-status="added"]'));
  assert.equal(doc.querySelector('.git-revert'),null);
  inHead=true;click('open');await tick();
  doc.querySelector('.git-revert').click();
  assert.equal(editor.value,'');
 }finally{dom.window.close();}
});

test('история из номера строки открывает прежнюю версию без записи и отбрасывает запоздалый ответ',async()=>{
 let finish,reads=0;
 const {dom,doc,editor,window,click}=setup({
  Open:async()=>({path:'/repo/a.md',text:'не сохранено'}),
  GitInfo:async()=>({root:'/repo',name:'repo',head:'head'}),
  GitLineBase:async()=>'исходник',
  GitFileHistory:async(file,head,offset)=>{
   assert.deepEqual([file,head,offset],['/repo/a.md','head',0]);
   return {entries:['new','old'].map(hash=>({hash,path:'a.md',time:1700000000,author:'автор',subject:'<b>тема</b>'}))};
  },
  GitFileVersion:async(file,head,index)=>{reads++;return index?'<img src=old>':new Promise(r=>{finish=r;});},
 });
 try{
  click('open');await tick();
  doc.querySelector('.git-number').dispatchEvent(new window.MouseEvent('contextmenu',{bubbles:true,cancelable:true}));
  doc.querySelector('[aria-label=Git][role=menu] button').click();await tick();
  assert.equal(doc.querySelectorAll('.git-revision').length,2);
  checkGitSplit(doc.querySelector('.git-history'));
  assert.equal(doc.querySelectorAll('#git-dialog .git-resize').length,8);
  doc.querySelectorAll('.git-revision')[1].click();await tick();
  finish('новый текст');await tick();
  assert.equal(reads,2);assert.equal(doc.querySelector('.git-history .git-preview').textContent,'<img src=old>');
  assert.equal(doc.querySelector('.git-history :is(img,b)'),null);
  doc.querySelector('.git-history-close').click();
  assert.equal(editor.value,'не сохранено');
 }finally{dom.window.close();}
});

test('авторы привязаны к вкладке и HEAD, у файла вне Git нет меню',async()=>{
 let head='first',reads=0,finish,path='/repo/a.md';
 const {dom,doc,window,click}=setup({
  Open:async()=>({path,text:'one\nnew\nthree'}),
  GitInfo:async file=>file.startsWith('/repo/')?{root:'/repo',name:'repo',head}:{},
  GitLineBase:async()=>'one\ntwo\nthree',
  GitBlame:async(file,hash)=>{
   reads++;
   if(hash==='first')await new Promise(r=>{finish=r;});
   return [{start:1,count:3,hash:'ab012345',author:hash,time:1710000000,subject:'Тема'}];
  }
 });
 const context=()=>{
  doc.querySelector('.git-number').dispatchEvent(new window.MouseEvent('contextmenu',{bubbles:true,cancelable:true}));
  return doc.querySelector('[aria-label=Git][role=menu]');
 };
 try{
  click('open');await tick();
  assert.equal(reads,0);
  const authors=context().lastChild;
  assert.equal(authors.getAttribute('aria-checked'),'false');
  authors.click();await tick();
  head='second';window.dispatchEvent(new window.Event('focus'));await tick();
  finish();await tick();
  assert.equal(reads,2);
  assert.match(doc.querySelector('.git-author').textContent,/second/);
  assert.equal(doc.querySelector('[data-line="2"] .git-author').textContent,'');
  assert.match(context().lastChild.textContent,/Скрыть/);
  assert.equal(doc.querySelector('[aria-label=Git] [role=menuitemcheckbox]').getAttribute('aria-checked'),'true');
  doc.querySelector('[aria-label=Git][role=menu]').lastChild.click();
  assert.equal(doc.querySelector('.git-author'),null);
  path='/tmp/no.md';click('open');await tick();
  assert.equal(context(),null);assert.equal(doc.querySelector('.git-author'),null);
 }finally{dom.window.close();}
});

test('карты редактора и пространства переключаются отдельно и сохраняют видимость',async()=>{
 const bridge={WorkspaceLast:async()=>'/app',WorkspaceOpen:async()=>({root:'/app',nodes:[{name:'a',path:'a'}]})};
 const key='stroka.workspace-minimap-visible';
 const first=setup(bridge,{'stroka.active-panel':'space'});
 let saved;
 try{
  await tick();
  const {doc,window,click}=first;
  const map=doc.querySelector('#space .workspace-minimap'),editor=doc.querySelector('#minimap');
  assert.equal(map.hidden,false);
  assert.equal(doc.getElementById(map.getAttribute('aria-controls')),doc.querySelector('.workspace-tree'));
  assert.equal(doc.querySelector('[data-command=toggleMinimap]').textContent,'Показать/скрыть миникарту редактора');
  const toggle=doc.querySelector('[data-command=toggleWorkspaceMinimap]');
  assert.equal(toggle.textContent,'Показать/скрыть миникарту пространства');
  click('toggleWorkspaceMinimap');
  assert.ok(map.hidden&&!editor.hidden);
  assert.equal(toggle.getAttribute('aria-pressed'),'false');
  saved=window.localStorage.getItem(key);assert.equal(saved,'false');
 }finally{first.dom.window.close();}
 const {dom,doc,window}=setup(bridge,{[key]:saved,'stroka.active-panel':'space'});
 try{
  await tick();
  const map=doc.querySelector('#space .workspace-minimap');
  assert.ok(map.hidden);
  await window.nativeCommand('toggleMinimap');
  await window.nativeCommand('toggleWorkspaceMinimap');
  assert.ok(!map.hidden&&doc.querySelector('#minimap').hidden);
  assert.equal(window.localStorage.getItem(key),'true');
 }finally{dom.window.close();}
});

test('скрытые миникарты оставляют метки и переходы, правая кнопка на карте не открывает меню дерева',async()=>{
 const nodes=Array.from({length:400},(_,i)=>({name:i+'.md',path:i+'.md'}));
 const {dom,doc,window,click}=setup({
  WorkspaceLast:async()=>'/ws',WorkspaceOpen:async()=>({root:'/ws',nodes}),
  RestoreWorkspaceSession:async()=>({documents:[{path:'/ws/310.md',text:'after'}]}),
  GitInfo:async()=>({root:'/ws',name:'ws',head:'head'}),GitLineBase:async()=>'before',
  GitWorkspaceStatus:async()=>[{path:'310.md',status:' M'}],
 },{'stroka.active-panel':'space','stroka.workspace-minimap-visible':'false','stroka.minimap-visible':'false'});
 const q=s=>doc.querySelector(s),frame=()=>new Promise(resolve=>window.requestAnimationFrame(resolve));
 const context=node=>node.dispatchEvent(new window.MouseEvent('contextmenu',{bubbles:true,cancelable:true}));
 try{
  await tick();
  const tree=q('.workspace-tree'),map=q('.workspace-minimap'),rail=map.previousElementSibling;
  const rowRail=q('.document-area>.change-rail');
  for(const node of [tree,tree.parentElement,rail,rowRail])Object.defineProperty(node,'clientHeight',{value:400});
  Object.defineProperty(tree,'scrollHeight',{value:9208});
  rail.getBoundingClientRect=()=>({top:0,height:400});
  await frame();
  assert.ok(map.hidden&&q('#minimap').hidden&&!rowRail.hidden&&!rail.hidden);
  assert.equal(rail.firstChild.dataset.kind,'modified');
  assert.equal(map.querySelector('path'),null);
  rail.dispatchEvent(new window.MouseEvent('click',{clientY:310}));
  assert.ok(tree.scrollTop>6800);
  click('toggleWorkspaceMinimap');click('toggleMinimap');await frame();
  for(const node of [map,map.querySelector('svg'),rail.firstChild]){
   assert.equal(context(node),false);
   assert.equal(q('.workspace-context'),null);
  }
  click('toggleWorkspaceMinimap');click('toggleMinimap');await frame();
  assert.ok(map.hidden&&q('#minimap').hidden&&!rowRail.hidden&&!rail.hidden);
  context(tree);assert.ok(q('.workspace-context'));
 }finally{dom.window.close();}
});

test('большое дерево возвращает статусы и выделение при прокрутке, сворачивании и повторном раскрытии',async()=>{
 const children=Array.from({length:500},(_,i)=>({name:i+'.js',path:'src/'+i+'.js'}));
 const root='/big',state={root,nodes:[{name:'src',path:'src',directory:true,children},{name:'end',path:'end'}]};
 const {dom,doc,editor,window}=setup({
  WorkspaceLast:async()=>root,WorkspaceOpen:async()=>state,
  WorkspaceOpenFile:async rel=>({path:root+'/'+rel,text:'let x=1;'}),
  GitWorkspaceStatus:async()=>[{path:'src/0.js',status:' M'},{path:'src/499.js',status:'A '},{path:'src/deleted',status:' D'}],
 },{'stroka.active-panel':'space'});
 const find=path=>doc.querySelector('#space [data-path="'+path+'"]');
 const scroll=top=>{const tree=doc.querySelector('.workspace-tree');tree.scrollTop=top;tree.dispatchEvent(new window.Event('scroll'));};
 try{
  await tick();
  assert.ok(doc.querySelectorAll('#space .tree-file').length<100);
  assert.equal(find('src/0.js').dataset.gitStatus,'modified');
  assert.equal(find('src/499.js'),null);
  find('src/0.js').click();await tick();
  editor.focus();editor.value='let x=2;';editor.dispatchEvent(new window.Event('input'));
  scroll(23*490);
  assert.equal(find('src/0.js'),null);
  assert.equal(find('src/499.js').dataset.gitStatus,'added');
  assert.ok(doc.querySelector('#space [data-deleted-path="src/deleted"]').oncontextmenu);
  scroll(0);
  assert.ok(find('src/0.js').classList.contains('unsaved'));
  assert.ok(find('src/0.js').classList.contains('selected'));
  find('src').click();assert.ok(find('end'));assert.equal(find('src/0.js'),null);
  find('src').click();assert.ok(find('src/0.js').classList.contains('unsaved'));
 }finally{dom.window.close();}
});

test('меню пространства открывает выбранный путь в независимом окне, не трогая черновик',async()=>{
 const entries=[{root:'/one/demo',plain:true},{root:'/two/demo'},{root:'/three/код с пробелами',plain:true}];
 const loads=[],windows=[],writes=[];
 const {dom,doc,editor,window}=setup({
  WorkspaceEntries:async()=>entries,WorkspaceLast:async()=>entries[0].root,
  WorkspaceOpen:async root=>{loads.push(root);return {...entries.find(entry=>entry.root===root),nodes:[]};},
  WorkspaceOpenWindow:async root=>{windows.push(root);if(root===entries[2].root)throw Error('каталог недоступен');},
  RememberWorkspaceSession:async root=>writes.push(root),
  RestoreWorkspaceSession:async root=>({documents:[{path:root+'/note.md',text:root}]}),
 },{'stroka.active-panel':'space'});
 const current=()=>doc.querySelector('#workspace-switch');
 const menu=()=>doc.querySelector('.workspace-context[role=menu]');
 const show=i=>{
  current().click();
  const row=doc.querySelectorAll('#workspace-switch-list [role=option]')[i];
  const e=new window.MouseEvent('contextmenu',{button:2,bubbles:true,cancelable:true});
  row.querySelector('small').dispatchEvent(e);
  assert.ok(e.defaultPrevented);assert.equal(current().getAttribute('aria-expanded'),'true');
  assert.ok(row.isConnected&&row.classList.contains('focused'));
  assert.deepEqual([...menu().children].map(el=>el.textContent),['Открыть в этом окне','Открыть в новом окне','Убрать из списка']);
  assert.equal(menu().lastChild.disabled,row.dataset.root===current().value);
 };
 try{
  await tick();editor.value='черновик';editor.dispatchEvent(new window.Event('input'));
  const before=writes.length;
  show(1);menu().children[1].click();await tick();
  assert.equal(current().getAttribute('aria-expanded'),'false');
  assert.equal(menu(),null);assert.deepEqual(windows,['/two/demo']);
  assert.deepEqual(loads,['/one/demo']);assert.equal(writes.length,before);
  assert.equal(editor.value,'черновик');assert.equal(current().value,'/one/demo');
  show(0);menu().children[1].click();await tick();assert.equal(windows.at(-1),'/one/demo');
  show(2);menu().children[1].click();await tick();assert.equal(windows.at(-1),entries[2].root);
  assert.match(doc.querySelector('#status').textContent,/каталог недоступен/);
  assert.equal(current().value,'/one/demo');assert.equal(editor.value,'черновик');
  show(1);menu().firstChild.click();await tick();
  assert.equal(current().value,'/two/demo');assert.equal(editor.value,'/two/demo');
  assert.deepEqual(loads,['/one/demo','/two/demo']);
  pickWorkspace(doc,'/one/demo');await tick();assert.equal(editor.value,'черновик');
  current().click();
  current().dispatchEvent(new window.KeyboardEvent('keydown',{key:'F10',shiftKey:true,bubbles:true}));
  assert.ok(menu());
  menu().firstChild.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  assert.equal(menu(),null);assert.equal(windows.length,3);
  assert.equal(doc.activeElement,current());assert.equal(current().getAttribute('aria-expanded'),'true');
  current().dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  assert.equal(current().getAttribute('aria-expanded'),'false');
 }finally{dom.window.close();}
});

test('меню пространства сохраняет список, убирает только указанную запись и закрывается по клику снаружи',async()=>{
 const entries=[{root:'/one/demo',plain:true},{root:'/two/demo'},{root:'/three/demo',plain:true}];
 const removed=[],loads=[];
 const {dom,doc,editor,window}=setup({
  WorkspaceEntries:async()=>entries,WorkspaceLast:async()=>entries[0].root,
  WorkspaceOpen:async root=>{loads.push(root);return {root,plain:true,nodes:[]};},
  WorkspaceOpenWindow:async()=>{},
  WorkspaceForget:async path=>{
   removed.push(path);
   if(path===entries[2].root)throw Error('не удалось сохранить список');
   return [entries[0].root,entries[2].root];
  },
  RestoreWorkspaceSession:async root=>({documents:[{path:root+'/note.md',text:root}]}),
 },{'stroka.active-panel':'space'});
 const current=()=>doc.querySelector('#workspace-switch'),list=()=>doc.querySelector('#workspace-switch-list');
 const menu=()=>doc.querySelector('.workspace-context[role=menu]');
 const show=i=>list().children[i].dispatchEvent(new window.MouseEvent('contextmenu',{button:2,bubbles:true,cancelable:true}));
 const press=key=>doc.activeElement.dispatchEvent(new window.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
 try{
  await tick();editor.value='правки';editor.dispatchEvent(new window.Event('input'));
  current().click();const original=list();original.scrollTop=42;
  show(0);menu().lastChild.click();assert.deepEqual(removed,[]);
  press('ArrowUp');assert.equal(doc.activeElement,menu().children[1]);
  show(2);show(1);assert.equal(list(),original);assert.equal(list().scrollTop,42);
  assert.equal(doc.querySelectorAll('.workspace-context[role=menu]').length,1);
  assert.equal(list().children[0].getAttribute('aria-selected'),'true');
  press('Escape');assert.equal(menu(),null);assert.equal(list(),original);assert.equal(doc.activeElement,current());
  press('ContextMenu');press('ArrowUp');assert.equal(doc.activeElement,menu().lastChild);
  menu().lastChild.click();await tick();
  assert.deepEqual(removed,['/two/demo']);assert.equal(menu(),null);assert.equal(list(),null);
  current().click();assert.deepEqual([...list().children].map(el=>el.dataset.root),['/one/demo','/three/demo']);
  show(1);menu().lastChild.click();await tick();
  assert.match(doc.querySelector('#status').textContent,/не удалось сохранить список/);
  current().click();assert.equal(list().children.length,2);show(1);
  editor.dispatchEvent(new window.MouseEvent('pointerdown',{bubbles:true}));
  assert.equal(menu(),null);assert.equal(list(),null);assert.equal(current().getAttribute('aria-expanded'),'false');
  assert.equal(editor.value,'правки');assert.deepEqual(loads,['/one/demo']);
 }finally{dom.window.close();}
});

test('одноимённые вкладки выделяют разные подкаталоги, в том числе внутри длинных имён',async()=>{
 const pairs=[
  ['alpha-very-long-common-tail','bravo-very-long-common-tail'],
  ['very-long-common-prefix-client','very-long-common-prefix-server'],
  ['a-long-shared-prefix-client-shared-long-tail','a-long-shared-prefix-server-shared-long-tail']
 ];
 const paths=['/ws/api/src/client/main/config.yaml','/ws/api/src/server/test/config.yaml','/ws/api/src/server/prod/config.yaml',
  ...pairs.flatMap((pair,i)=>pair.map(folder=>'/ws/api/src/'+folder+'/data'+i+'.json'))];
 const {dom,doc}=setup({
  WorkspaceLast:async()=>'/ws',WorkspaceOpen:async root=>({root,plain:true,nodes:[]}),
  RestoreWorkspaceSession:async()=>({documents:paths.map(path=>({path,text:path}))}),
 });
 try{
  await tick();
  const tabs=[...doc.querySelectorAll('#tabs [role=tab]')];
  const labels=tabs.map(t=>t.textContent);
  assert.deepEqual(labels.slice(0,3),['api/client/config.yaml','api/server/test/config.yaml','api/server/prod/config.yaml']);
  assert.deepEqual(tabs.map(tab=>tab.dataset.hint),paths);
  assert.equal(new Set(labels).size,labels.length);
  for(const [i,pair] of pairs.entries())for(const [j,name] of pair.entries()){
   const [root,part,file]=labels[3+2*i+j].split('/');
   assert.equal(root,'api');assert.equal(file,'data'+i+'.json');
   assert.ok(part.length<=14);
   assert.equal(part.startsWith('..'),i!==0);
   assert.equal(part.endsWith('..'),i!==1);
   assert.ok(name.includes(part.replaceAll('..','')));
   assert.ok(part.includes((i?['client','server']:['alpha','bravo'])[j]),part);
  }
  tabs[2].nextElementSibling.click();await tick();
  assert.equal(doc.querySelectorAll('#tabs [role=tab]')[1].textContent,'api/server/config.yaml');
 }finally{dom.window.close();}
});

test('типы корней видны до открытия, выбор с клавиатуры не меняет тип и не теряет путь',async()=>{
 const entries=[{root:'/one/demo',plain:true},{root:'/two/demo'},{root:'/three/<test>.md',plain:true}];
 const loads=[];
 const {dom,doc,window}=setup({
  WorkspaceEntries:async()=>entries,WorkspaceLast:async()=>entries[0].root,
  WorkspaceOpen:async root=>{loads.push(root);return {...entries.find(entry=>entry.root===root),nodes:[]};},
 },{'stroka.active-panel':'space'});
 const current=()=>doc.querySelector('#workspace-switch');
 const press=key=>current().dispatchEvent(new window.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
 try{
  await tick();assert.ok(current().querySelector('.kind-folder'));
  current().click();
  const options=doc.querySelectorAll('#workspace-switch-list [role=option]');
  assert.equal(options.length,3);
  assert.deepEqual([...options].map(item=>item.querySelector('small').textContent),entries.map(item=>item.root));
  assert.ok(options[0].querySelector('.kind-folder'));
  assert.ok(options[1].querySelector('.kind-space'));
  assert.equal(options[2].querySelector('test'),null);
  assert.deepEqual(loads,['/one/demo']);
  press('End');press('Escape');assert.equal(current().value,'/one/demo');
  assert.equal(current().getAttribute('aria-expanded'),'false');
  press('ArrowDown');press('Enter');await tick();
  assert.ok(current().querySelector('.kind-space'));assert.equal(current().value,'/two/demo');
  press('Home');press('Enter');await tick();assert.equal(current().value,'/one/demo');
  current().click();doc.querySelector('#editor').focus();
  assert.equal(doc.querySelector('#workspace-switch-list'),null);
 }finally{dom.window.close();}
});

test('кнопка «+» спрашивает окно после выбора папки и оставляет черновик при отмене или новом окне',async()=>{
 const folder='/work/пример <теста>',calls=[],dirs=['',folder,folder,folder,folder];
 const {dom,doc,editor,window}=setup({
  WorkspaceLast:async()=>'/old',WorkspaceEntries:async()=>[{root:'/old',plain:true}],
  WorkspaceOpen:async root=>({root,plain:true,nodes:[]}),
  RestoreWorkspaceSession:async root=>({documents:[{path:root+'/note.md',text:root}]}),
  ChooseDirectory:async()=>dirs.shift(),
  WorkspaceAttach:async root=>{calls.push(['attach',root]);return {root,plain:true,nodes:[]};},
  WorkspacePrepareWindow:async(root,create)=>{calls.push(['prepare',root,create]);return {root,plain:true};},
  WorkspaceOpenWindow:async root=>calls.push(['window',root]),
 },{'stroka.active-panel':'space'});
 const plus=async()=>{doc.querySelector('#space [data-icon=add]').click();await tick();};
 const dialog=()=>doc.querySelector('.workspace-folder-window[open]');
 const choose=async title=>{
  [...dialog().querySelectorAll('button')].find(button=>button.textContent===title).click();
  await tick();assert.equal(dialog(),null);
 };
 try{
  await tick();editor.value='черновик';editor.dispatchEvent(new window.Event('input'));
  await plus();assert.equal(dialog(),null);
  await plus();assert.equal(dialog().querySelector('p').textContent,folder);
  assert.equal(doc.activeElement.textContent,'В этом окне');
  await choose('Отмена');
  await plus();dialog().dispatchEvent(new window.Event('cancel',{cancelable:true}));await tick();
  assert.equal(dialog(),null);assert.deepEqual(calls,[]);assert.equal(editor.readOnly,false);
  await plus();await choose('В новом окне');
  assert.deepEqual(calls,[['prepare',folder,false],['window',folder]]);
  const picker=doc.querySelector('#workspace-switch');
  assert.equal(picker.value,'/old');assert.equal(editor.value,'черновик');
  picker.click();assert.equal(doc.querySelector('#workspace-switch-list [role=option]:last-child').dataset.root,folder);picker.click();
  await plus();await choose('В этом окне');
  assert.deepEqual(calls.at(-1),['attach',folder]);
  assert.equal(doc.querySelector('#workspace-switch').value,folder);assert.equal(editor.value,folder);
  pickWorkspace(doc,'/old');await tick();assert.equal(editor.value,'черновик');
 }finally{dom.window.close();}
});

test('создание пространства связывает название, родительский каталог и редактируемый путь',async()=>{
 const opened=[],dirs=['/tmp/Проекты/','','/','C:\\','\\\\server\\share'];
 const {dom,doc,window}=setup({
  WorkspaceDefault:async()=>'/home/user/stroka',
  ChooseDirectory:async()=>dirs.shift(),
  WorkspaceOpen:async(root,create,recover)=>{opened.push([root,create,recover]);return {root,nodes:[]};}
 },{'stroka.active-panel':'space'});
 try{
  await tick();doc.querySelector('#space>button:last-child').click();await tick();
  const name=doc.querySelector('#workspace-name'),path=doc.querySelector('#workspace-path');
  const input=(el,text)=>{el.value=text;el.dispatchEvent(new window.Event('input'));};
  const browse=async()=>{doc.querySelector('.workspace-browse').click();await tick();};
  const submit=()=>name.form.querySelector('[type=submit]').click();
  assert.equal(doc.activeElement,name);assert.equal(name.value,'stroka');
  assert.equal(path.value,'/home/user/stroka');assert.ok(name.form.querySelector('[value=current]').checked);
  input(name,'');assert.equal(path.value,'/home/user/');
  input(name,'Код проекта');await browse();assert.equal(path.value,'/tmp/Проекты/Код проекта');
  await browse();assert.equal(path.value,'/tmp/Проекты/Код проекта');
  input(name,'Архив');assert.equal(path.value,'/tmp/Проекты/Архив');
  await browse();assert.equal(path.value,'/Архив');
  await browse();assert.equal(path.value,'C:\\Архив');
  await browse();assert.equal(path.value,'\\\\server\\share\\Архив');
  input(path,'/work/Проект');assert.equal(name.value,'Проект');
  for(const invalid of ['..','два/имени','   ']){
   input(name,invalid);submit();await tick();assert.equal(opened.length,0);
   assert.equal(name.form.querySelector('[role=alert]').hidden,false);
  }
  input(name,'Готово');submit();await tick();
  assert.deepEqual(opened,[['/work/Готово',true,false]]);
  assert.equal(doc.querySelector('#workspace-switch').value,'/work/Готово');
 }finally{dom.window.close();}
});

test('создание пространства в другом окне сохраняет черновик, выбор окна и регистрацию при ошибке запуска',async()=>{
 const calls=[],windows=[],loads=[];
 const {dom,doc,editor,window}=setup({
  WorkspaceLast:async()=>'/old',WorkspaceEntries:async()=>[{root:'/old',plain:true}],
  WorkspaceOpen:async root=>{loads.push(root);return {root,plain:true,nodes:[]};},
  WorkspaceDefault:async()=>'/work/stroka',
  RestoreWorkspaceSession:async root=>({documents:[{path:root+'/note.md',text:root}]}),
  WorkspacePrepareWindow:async(root,create)=>{
   calls.push([root,create]);
   if(root==='/work/папка'&&create)throw Error('EXISTS: каталог уже существует');
   return {root,plain:!create};
  },
  WorkspaceOpenWindow:async root=>{windows.push(root);if(root==='/work/сбой')throw Error('ошибка запуска');}
 },{'stroka.active-panel':'space'});
 const create=async title=>{
  doc.querySelector('[aria-label="Управление пространствами"]').click();
  [...doc.querySelectorAll('.workspace-context button')].find(b=>b.textContent==='Создать пространство').click();await tick();
  const name=doc.querySelector('#workspace-name');
  name.value=title;name.dispatchEvent(new window.Event('input'));
  name.form.querySelector('[value=new]').click();name.form.querySelector('[type=submit]').click();await tick();
 };
 try{
  await tick();editor.value='черновик';editor.dispatchEvent(new window.Event('input'));
  await create('новое');assert.deepEqual(windows,['/work/новое']);
  await create('папка');doc.querySelector('dialog[open] button:not(.primary)').click();await tick();
  assert.equal(windows.length,1);
  await create('папка');doc.querySelector('dialog[open] button.primary').click();await tick();
  await create('сбой');
  assert.match(doc.querySelector('#status').textContent,/добавлен в список.*ошибка запуска/);
  assert.deepEqual(calls,[['/work/новое',true],['/work/папка',true],['/work/папка',true],['/work/папка',false],['/work/сбой',true]]);
  assert.deepEqual(windows,['/work/новое','/work/папка','/work/сбой']);
  assert.deepEqual(loads,['/old']);assert.equal(editor.value,'черновик');
  const picker=doc.querySelector('#workspace-switch');assert.equal(picker.value,'/old');
  picker.click();
  assert.deepEqual([...doc.querySelectorAll('#workspace-switch-list small')].map(e=>e.textContent),['/old',...windows]);
 }finally{dom.window.close();}
});

test('описание создания пространства, подключение существующей папки и открытие структуры',async()=>{
 const calls=[];
 const {dom,doc,window}=setup({
  WorkspaceDefault:async()=>'/new',ChooseDirectory:async()=>'/managed',
  WorkspaceOpen:async(root,create,recover)=>{
   calls.push([root,create,recover]);
   if(root==='/exists')throw Error('EXISTS: каталог уже существует');
   return {root,nodes:[]};
  },
  WorkspaceAttach:async root=>({root,plain:true,nodes:[]}),
 },{'stroka.active-panel':'space'});
 const action=async title=>{
  doc.querySelector('[aria-label="Управление пространствами"]').click();
  const buttons=[...doc.querySelectorAll('.workspace-context button')];
  assert.ok(!buttons.some(b=>b.textContent==='Загрузить пространство'));
  buttons.find(b=>b.textContent===title).click();await tick();
 };
 const submit=async path=>{
  const input=doc.querySelector('#workspace-path');
  const hint=doc.getElementById(input.getAttribute('aria-describedby')).textContent;
  for(const name of ['Общее','Личное','Работа','Корзина','config.stroka.json','без изменений'])assert.ok(hint.includes(name));
  assert.ok(hint.length<200);input.value=path;input.dispatchEvent(new window.Event('input'));
  input.form.dispatchEvent(new window.Event('submit',{cancelable:true}));await tick();
 };
 try{
  await action('Создать пространство');await submit('/new');
  assert.ok(doc.querySelector('#workspace-switch .kind-space'));
  await action('Создать пространство');await submit('/exists');
  doc.querySelector('dialog[open] button.primary').click();await tick();
  assert.ok(doc.querySelector('#workspace-switch .kind-folder'));
  await action('Открыть пространство');
  assert.ok(doc.querySelector('#workspace-switch .kind-space'));
  assert.deepEqual(calls,[['/new',true,false],['/exists',true,false],['/managed',false,false]]);
 }finally{dom.window.close();}
});

test('прокрутка, курсор и режим вкладок независимы для каждого пространства и возвращаются после перезапуска',async()=>{
 const docs=['/shared/a.md','/shared/b.md'].map(path=>({path,text:'Строка\n'.repeat(300)}));
 const bridge={
  WorkspaceLast:async()=>'/one',WorkspaceList:async()=>['/one','/two'],
  WorkspaceOpen:async root=>({root,plain:true,nodes:[]}),
  RestoreWorkspaceSession:async()=>({documents:docs,activePath:docs[0].path}),
  RememberWorkspaceSession:async()=>{},
 };
 const select=async(doc,index)=>{doc.querySelectorAll('#tabs [role=tab]')[index].click();await tick();};
 const change=async(doc,root)=>{pickWorkspace(doc,root);await tick();};
 const position=({doc,editor})=>[editor.scrollTop,editor.scrollLeft,doc.querySelector('#preview').scrollTop,
  doc.querySelector('#preview').scrollLeft,editor.selectionStart,editor.selectionEnd,doc.querySelector('main').dataset.mode];
 const first=setup(bridge,{'stroka.active-panel':'space'});
 const a=[431,6,856,14,100,104,'split'];
 let preferences;
 try{
  await tick();
  const {doc,editor,window}=first,preview=doc.querySelector('#preview');
  editor.setSelectionRange(100,104);editor.scrollTop=431;editor.scrollLeft=6;preview.scrollTop=856;preview.scrollLeft=14;
  await select(doc,1);assert.deepEqual(position(first),[0,0,0,0,0,0,'split']);
  doc.querySelector('button[data-mode=preview]').click();preview.scrollTop=241;
  await select(doc,0);assert.deepEqual(position(first),a);
  await change(doc,'/two');assert.deepEqual(position(first),[0,0,0,0,0,0,'split']);
  editor.scrollTop=980;preview.scrollTop=103;
  await change(doc,'/one');assert.deepEqual(position(first),a);
  await select(doc,1);assert.equal(preview.scrollTop,241);assert.equal(doc.querySelector('main').dataset.mode,'preview');
  await select(doc,0);editor.scrollTop=458;
  await window.nativeCommand('close');
  preferences={...window.localStorage};
  assert.ok(!JSON.stringify(preferences).includes('Строка'));
 }finally{first.dom.window.close();}
 const second=setup(bridge,preferences);
 try{
  await tick();
  assert.deepEqual(position(second),[458,...a.slice(1)]);
  await select(second.doc,1);assert.equal(second.doc.querySelector('#preview').scrollTop,241);
  assert.equal(second.doc.querySelector('main').dataset.mode,'preview');
  await change(second.doc,'/two');assert.deepEqual(position(second),[980,0,103,0,0,0,'split']);
 }finally{second.dom.window.close();}
});

test('без localStorage черновики сохраняют прокрутку в памяти, скрытая панель не затирает координаты',async()=>{
 const {dom,doc,editor,click}=setup({}, {},w=>Object.defineProperty(w,'localStorage',{get(){throw Error('disabled');}}));
 try{
  const preview=doc.querySelector('#preview');
  editor.scrollTop=380;preview.scrollTop=520;
  doc.querySelector('button[data-mode=edit]').click();preview.scrollTop=0;
  click('new');await tick();
  assert.equal(editor.scrollTop,0);
  doc.querySelector('#tabs [role=tab]').click();await tick();
  assert.equal(editor.scrollTop,380);
  doc.querySelector('button[data-mode=split]').click();assert.equal(preview.scrollTop,520);
 }finally{dom.window.close();}
});

test('Clone подключает копию только по явному выбору и не запоминает флажок',async()=>{
 const copies=[],attached=[];
 const {dom,doc,window}=setup({
  GitRun:async q=>{copies.push(q.action);return '/tmp/copy';},
  WorkspaceAttach:async root=>{attached.push(root);return {root,plain:true,nodes:[]};},
 });
 try{
  const popup=doc.querySelector('#git-dialog');
  for(const attach of [false,true,false]){
   const before=attached.length;
   await window.nativeCommand('gitClone');
   const box=popup.querySelector('input[aria-label="Подключить копию как пространство"]');
   assert.equal(box.checked,false);
   if(attach)box.click();
   popup.querySelector('.git-primary').click();await tick();
   assert.equal(popup.open,false);
   assert.equal(attached.length-before,attach?1:0);
  }
  assert.deepEqual(copies,['clone','clone','clone']);
  assert.deepEqual(attached,['/tmp/copy']);
 }finally{dom.window.close();}
});

test('верхнее меню Git повторяет панель и отключается вне рабочего дерева, кроме Clone',async()=>{
 const states=[],opens=[];
 let file='/repo/main.md',resolveOld;
 const {dom,doc,window,click}=setup({
  Open:async()=>({path:file,text:'пример'}),
  GitInfo:async(path,full)=>{
   if(full)opens.push(path);
   if(path==='/slow')return new Promise(resolve=>{resolveOld=resolve;});
   return path.startsWith('/repo/')?{root:'/repo',name:'repo',branch:'main',remotes:['origin'],refs:[]}:{};
  },
  GitRun:async()=>assert.fail('Выбор в меню не должен выполнять операцию без подтверждения'),
  GitChanges:async()=>[],
  SetGitMenuEnabled:async enabled=>states.push(enabled),
 });
 try{
  await tick();
  const groups=[...doc.querySelectorAll('nav[aria-label="Главное меню"]>details')];
  assert.deepEqual(groups.map(g=>g.querySelector('summary').textContent),['Файл','Правка','Вид','Git','Настройки','Справка']);
  assert.ok(!groups[0].textContent.includes('Clone'));
  const commands=[...groups[3].querySelectorAll('button')],popup=doc.querySelector('#git-dialog');
  assert.deepEqual(commands.map(b=>b.textContent),['Ветки и теги…','Fetch…','Log и Console','Clone…','Merge…','Rollback…','Pull…','Commit…','Push…']);
  const enabled=()=>commands.filter(b=>!b.disabled).map(b=>b.dataset.command);
  assert.deepEqual(enabled(),['gitClone']);
  await window.nativeCommand('gitClone');assert.equal(popup.getAttribute('aria-label'),'Clone');popup.oncancel({preventDefault(){}});
  click('open');await tick();assert.equal(states.at(-1),true);assert.equal(enabled().length,9);
  for(const item of commands){
   groups[3].open=true;
   await window.nativeCommand(item.dataset.command);
   if(item.dataset.command==='gitLog'){
    assert.equal(doc.querySelector('#git-panel').hidden,false);
    assert.equal(item.getAttribute('aria-pressed'),'true');
    click('gitLog');assert.equal(item.getAttribute('aria-pressed'),'false');continue;
   }
   assert.ok(popup.open&&!groups[3].open);
   assert.ok(popup.getAttribute('aria-label').startsWith(item.textContent.slice(0,-1)),item.textContent);
   popup.oncancel({preventDefault(){}});
  }
  assert.deepEqual(opens,Array(7).fill('/repo/main.md'));
  file='/slow';click('open');await tick();
  assert.deepEqual(enabled(),['gitClone']);
  file='/outside.md';click('open');await tick();
  resolveOld({root:'/repo',branch:'old'});await tick();
  assert.deepEqual(enabled(),['gitClone']);assert.equal(states.at(-1),false);
  await window.nativeCommand('gitFetch');assert.equal(popup.open,false);
  doc.querySelectorAll('#tabs [role=tab]')[1].click();await tick();
  assert.equal(enabled().length,9);assert.equal(states.at(-1),true);
  click('gitManual');await tick();assert.equal(states.at(-1),false);assert.deepEqual(enabled(),['gitClone']);
 }finally{dom.window.close();}
});

test('Markdown использует Worker для схем, повторно использует результат и отбрасывает запоздалый ответ',async()=>{
 const waits=[],jobs=[],responses=[],workers=[];
 const first='~~~mermaid\nflowchart LR\nA-->B\n~~~';
 const {dom,doc,editor,window,click}=setup({Open:async()=>({path:'/note.md',text:first+'\n\n'+first+'\n\n~~~js\n42\n~~~'})},{},w=>{
  w.fetch=async url=>{waits.push(url);return {ok:true,arrayBuffer:async()=>new ArrayBuffer(1)};};
  w.URL.createObjectURL=()=>'blob:engine';w.URL.revokeObjectURL=()=>{};
  w.Worker=class{
   constructor(url){assert.equal(url,'blob:engine');workers.push(this);}
   postMessage(job){jobs.push(job);responses.push(this.onmessage);}
   terminate(){this.stopped=true;}
  };
 });
 const wait=()=>new Promise(resolve=>setTimeout(resolve,240));
 const enter=text=>{editor.value=text;editor.dispatchEvent(new window.Event('input'));};
 const result={data:{url:'data:image/svg+xml;base64,PHN2Zy8+',width:400,height:200}};
 try{
  click('open');await tick();await wait();
  assert.equal(waits.length,1);assert.equal(jobs.length,1);assert.equal(jobs[0].source,'flowchart LR\nA-->B');
  responses[0](result);
  assert.equal(doc.querySelectorAll('#preview button.mermaid-preview img').length,2);
  assert.equal(doc.querySelector('#preview code.language-js').textContent.trim(),'42');
  enter('# Текст\n\n'+first);assert.ok(doc.querySelector('#preview .mermaid-preview'));
  enter(first.replace('A-->B','A-->C'));await wait();assert.equal(jobs.length,2);
  enter(first.replace('A-->B','A['));await wait();
  responses[1](result);assert.equal(doc.querySelector('#preview img'),null);
  responses[2]({data:{error:'<img src=x onerror=alert(1)>'}});
  assert.equal(doc.querySelector('#preview img'),null);
  assert.match(doc.querySelector('#preview .mermaid-error').textContent,/onerror=/);
  assert.ok(doc.querySelector('#preview code.language-mermaid'));
  enter(first);await wait();
  click('new');await tick();responses[3](result);
  assert.ok(workers.at(-1).stopped);assert.equal(doc.querySelector('#preview img'),null);
  assert.equal(editor.value,'');
 }finally{dom.window.close();}
});

test('свёрнутые ветки пространства независимы при переключении и повторном запуске',async()=>{
 const entries=[{root:'/one'},{root:'/two'}];
 const commands={
  WorkspaceLast:async()=>'/one',WorkspaceEntries:async()=>entries,
  WorkspaceOpen:async root=>({root,plain:false,nodes:['src','lib'].map(name=>({
   path:name,name,directory:true,children:[{path:name+'/inner',name:'inner',directory:true}],
  }))}),
  RestoreWorkspaceSession:async()=>({documents:[]}),
 };
 const folder=(doc,path)=>doc.querySelector('#space [data-path="'+path+'"]').parentElement;
 const flags=doc=>['src','src/inner','lib','lib/inner'].map(path=>folder(doc,path).open);
 const select=async(doc,path)=>{pickWorkspace(doc,path);await tick();};
 const first=setup(commands,{'stroka.active-panel':'space'});
 let saved;
 try{
  const {doc}=first;await tick();
  assert.deepEqual(flags(doc),[true,true,true,true]);
  folder(doc,'src/inner').firstChild.click();
  folder(doc,'lib').firstChild.click();
  assert.deepEqual(flags(doc),[true,false,false,true]);
  await select(doc,'/two');assert.deepEqual(flags(doc),[true,true,true,true]);
  folder(doc,'src').firstChild.click();
  await select(doc,'/one');assert.deepEqual(flags(doc),[true,false,false,true]);
  saved={...first.window.localStorage};
 }finally{first.dom.window.close();}
 const second=setup(commands,saved);
 try{
  const {doc}=second;await tick();
  assert.deepEqual(flags(doc),[true,false,false,true]);
  folder(doc,'src/inner').firstChild.click();
  await select(doc,'/two');assert.deepEqual(flags(doc),[false,true,true,true]);
  await select(doc,'/one');assert.deepEqual(flags(doc),[true,true,false,true]);
 }finally{second.dom.window.close();}
});

function searchShortcut(window,code,shiftKey=false){
 const event=new window.KeyboardEvent('keydown',{code,key:code==='KeyF'?'а':'к',ctrlKey:true,shiftKey,bubbles:true,cancelable:true});
 window.document.activeElement.dispatchEvent(event);assert.ok(event.defaultPrevented);
}

test('подстановка выделения во вкладке и пространстве берёт только первую строку и сохраняет замену',async()=>{
 const text='до  текст \nещё строка';
 const {dom,doc,editor,window}=setup({
  WorkspaceLast:async()=>'/ws',WorkspaceOpen:async root=>({root,nodes:[]}),
  RestoreWorkspaceSession:async()=>({documents:[{path:'/ws/file.md',text}]}),
 },{'stroka.active-panel':'space'});
 try{
  await tick();
  for(const global of [false,true]){
   const dialog=doc.querySelector(global?'#workspace-search':'#search');
   const [input,replacement]=dialog.querySelectorAll('input');
   const close=dialog.querySelector(global?'.close':'#search-close');
   for(const code of global?['KeyF','KeyR']:['KeyF','KeyR','KeyH']){
    editor.focus();editor.setSelectionRange(3,text.length);
    searchShortcut(window,code,global);
    assert.ok(dialog.open);assert.equal(input.value,' текст ');
    assert.equal(replacement.value,code==='KeyF'?'':'замена');
    replacement.value='замена';
    assert.equal(editor.value,text);
    close.click();
   }
   editor.focus();editor.setSelectionRange(text.indexOf('\n'),text.length);
   searchShortcut(window,'KeyF',global);
   assert.equal(input.value,'');
   close.click();
  }
 }finally{dom.window.close();}
});

test('подстановка выделения по ширине открытого поля не разрывает символы и не мешает ручному вводу',async()=>{
 const text='Я👩‍💻е\u0301'+'Ш'.repeat(10000);
 const {dom,doc,editor,window}=setup({
  WorkspaceLast:async()=>'/ws',WorkspaceOpen:async root=>({root,nodes:[]}),
  RestoreWorkspaceSession:async()=>({documents:[{path:'/ws/file.md',text}]}),
 },{'stroka.active-panel':'space'});
 try{
  await tick();
  for(const global of [false,true]){
   const dialog=doc.querySelector(global?'#workspace-search':'#search');
   const input=dialog.querySelector('input');
   let measured=0;
   Object.defineProperties(input,{
    clientWidth:{get(){return dialog.open?(global?50:30):0;}},
    scrollWidth:{get(){measured=Math.max(measured,this.value.length);return [...this.value].length*10;}},
   });
   editor.focus();editor.select();
   searchShortcut(window,'KeyR',global);
   assert.equal(input.value,global?'Я👩‍💻':'Я');
   assert.ok(measured<text.length);
   input.value='длинный ручной запрос';
   searchShortcut(window,'KeyF',global);
   assert.equal(input.value,'длинный ручной запрос');
   dialog.querySelector(global?'.close':'#search-close').click();
  }
 }finally{dom.window.close();}
});

test('подстановка выделения из предпросмотра через меню происходит до перехода к исходнику',()=>{
 const {dom,window,doc,editor,click}=setup();
 try{
  editor.value='# Начало\n\n**текст**';editor.dispatchEvent(new window.Event('input'));
  editor.setSelectionRange(2,8);
  doc.querySelector('button[data-mode=preview]').click();
  const range=doc.createRange();range.selectNodeContents(doc.querySelector('#preview strong'));
  window.getSelection().removeAllRanges();window.getSelection().addRange(range);
  click('workspaceFind');assert.equal(doc.querySelector('#workspace-search input').value,'текст');
  doc.querySelector('#workspace-search .close').click();
  click('replace');assert.equal(doc.querySelector('#search-text').value,'текст');
 }finally{dom.window.close();}
});

test('Ctrl+R заменяет всё во вкладке буквально одним шагом с отменой и сохраняет Ctrl+H',()=>{
 const {dom,window,doc,editor,click}=setup();
 try{
  editor.value='тест тест Тест';editor.dispatchEvent(new window.Event('input'));
  editor.setSelectionRange(0,4);searchShortcut(window,'KeyR');
  assert.equal(doc.querySelector('#search-text').value,'тест');
  assert.equal(doc.querySelector('#replace-all').hidden,false);
  doc.querySelector('#replace-text').value='$&';doc.querySelector('#replace-all').click();
  assert.equal(editor.value,'$& $& Тест');
  doc.querySelector('#search-close').click();click('undo');
  assert.equal(editor.value,'тест тест Тест');
  searchShortcut(window,'KeyF');assert.equal(doc.querySelector('#replace-all').hidden,true);
  doc.querySelector('#search-close').click();
  searchShortcut(window,'KeyH');assert.equal(doc.querySelector('#replace-all').hidden,false);
 }finally{dom.window.close();}
});

test('поиск по пространству открывает разные вкладки из свёрнутого дерева и игнорирует запоздалый ответ',async()=>{
 const requests=[],opened=[];let cancelled=0;
 const {dom,doc,editor,window,click}=setup({
  WorkspaceLast:async()=>'/ws',WorkspaceOpen:async root=>({root,plain:true,nodes:[{name:'src',path:'src',directory:true}]}),
  WorkspaceSearch:(root,phrase,counts,id)=>new Promise(resolve=>requests.push({root,phrase,id,resolve})),
  WorkspaceSearchContext:async()=>'<img src=x>\nначало\nвот искомое слово\nодин\nдва\nтри',
  WorkspaceCancelSearch:async()=>{cancelled++;},
  WorkspaceOpenFile:async(path,source)=>{opened.push([path,source]);return {path:'/ws/'+path,text:'строка\nвот искомое слово'};},
  RestoreWorkspaceSession:async()=>({documents:[]}),
 },{'stroka.active-panel':'space'});
 try{
  await tick();const dialog=doc.querySelector('#workspace-search'),q=s=>dialog.querySelector(s);
  searchShortcut(window,'KeyF',true);assert.ok(dialog.open);assert.ok(q('.replace').hidden);
  assert.equal(doc.querySelector('#search').open,false);
  const search=value=>{q('input').value=value;q('input').dispatchEvent(new window.Event('input'));q('[type=submit]').click();};
  search('отмена');search('искомое');assert.equal(cancelled,1);
  assert.equal(requests[1].root,'/ws');assert.equal(requests[1].phrase,'искомое');
  const first={path:'src/a.md',count:1,line:3};
  window.searchProgress(requests[0].id,[{path:'old',count:1}]);
  window.searchProgress(requests[1].id,[first]);
  assert.match(q('[role=status]').textContent,/Поиск/);
  assert.equal(dialog.querySelectorAll('.result-file').length,1);
  q('.result-toggle').click();await tick();
  const context=q('.result-context');
  assert.equal(context.children.length,5);assert.equal(context.querySelector('img'),null);
  assert.equal(context.querySelector('mark').textContent,'искомое');
  q('.result-file').click();await tick();
  assert.equal(dialog.open,true);
  requests[1].resolve({files:[first,{path:'src/b.txt',count:1}]});
  requests[0].resolve({files:[]});await tick();
  assert.equal(dialog.querySelectorAll('.result-file').length,2);
  assert.equal(context.hidden,false);assert.equal(q('.result-context'),context);
  q('.result-toggle').click();assert.ok(context.hidden);
  assert.equal(editor.value.slice(editor.selectionStart,editor.selectionEnd),'искомое');
  dialog.querySelectorAll('.result-file')[1].click();await tick();
  q('.result-file').click();await tick();
  assert.deepEqual(opened,[['src/a.md',false],['src/b.txt',false],['src/a.md',false]]);
  assert.equal(doc.querySelectorAll('#tabs .tab').length,2);
  assert.equal(doc.querySelector('#space [data-path=src]').parentElement.open,false);
  search('нет');requests.at(-1).resolve({files:[],skipped:1});await tick();
  assert.match(q('[role=status]').textContent,/Совпадений нет.*1/);
  search('долго');q('.close').click();requests.at(-1).resolve({files:[{path:'stale.md',count:1}]});await tick();
  assert.equal(q('.results button'),null);assert.equal(cancelled,2);
 }finally{dom.window.close();}
});

test('Ctrl+Shift+R подтверждает выбранные файлы, не пишет вкладки на диск, показывает ошибки и сохраняет отмену',async()=>{
 let counts;const writes=[];
 const {dom,doc,editor,window,click}=setup({
  WorkspaceLast:async()=>'/ws',WorkspaceOpen:async root=>({root,nodes:[]}),
  RestoreWorkspaceSession:async()=>({documents:[{path:'/ws/a.md',text:'старое'},{path:'/ws/b.txt',text:'раз'}],activePath:'/ws/a.md'}),
  WorkspaceSearch:async(root,phrase,open)=>{
   counts=open;
   return {files:[{path:'a.md',count:2},{path:'b.txt',count:1},{path:'c.txt',count:2,digest:'c'},
    {path:'d',count:1,digest:'d'},{path:'changed',count:1,digest:'e'},{path:'map.stroka',count:1,digest:'f'}]};
  },
  WorkspaceReplace:async(root,file,phrase,value)=>{
   writes.push([root,file.path,file.digest,phrase,value]);
   if(file.path==='changed')throw Error('файл изменился');
  },
 });
 try{
  await tick();const dialog=doc.querySelector('#workspace-search'),q=s=>dialog.querySelector(s);
  editor.value='раз и раз';editor.dispatchEvent(new window.Event('input'));
  searchShortcut(window,'KeyR',true);
  assert.ok(dialog.open);assert.equal(q('.replace').hidden,false);
  const [input,replace]=dialog.querySelectorAll('form input');
  input.value='раз';replace.value='$&';q('[type=submit]').click();await tick();
  assert.deepEqual({...counts},{'/ws/a.md':2,'/ws/b.txt':1});
  const boxes=dialog.querySelectorAll('.results input');
  q('.summary input').click();assert.ok(q('.replace').disabled);
  q('.summary input').click();assert.ok(boxes[0].checked);
  boxes[3].click();assert.ok(boxes[5].disabled);q('.replace').click();
  assert.equal(writes.length,0);assert.equal(editor.value,'раз и раз');
  q('.back').click();assert.ok(q('.confirmation').hidden);
  q('.replace').click();q('.confirm').click();await tick();
  assert.deepEqual(writes,[['/ws','c.txt','c','раз','$&'],['/ws','changed','e','раз','$&']]);
  assert.equal(editor.value,'$& и $&');
  assert.match(q('.results').textContent,/changed.*изменился/);
  assert.match(q('[role=status]').textContent,/Заменено: 5.*Пропущено: 1/);
  q('.close').click();click('undo');assert.equal(editor.value,'раз и раз');
  doc.querySelectorAll('#tabs .tab')[1].querySelector('button').click();await tick();
  assert.equal(editor.value,'$&');click('undo');assert.equal(editor.value,'раз');
 }finally{dom.window.close();}
});

test('дерево запоминает свёрнутый каталог после переименования в большом пространстве',async()=>{
 let name='src';
 const state=()=>({root:'/ws',nodes:[{name,path:name,directory:true,children:Array.from({length:500},(_,i)=>({name:String(i),path:name+'/'+i}))}]});
 const {dom,doc,window}=setup({
  WorkspaceLast:async()=>'/ws',WorkspaceOpen:async()=>state(),
  WorkspaceChange:async(action,path,value)=>{
   assert.deepEqual([action,path],['rename','src']);name=value;return state();
  },
  RestoreWorkspaceSession:async()=>({documents:[]}),
 },{'stroka.active-panel':'space'});
 try{
  await tick();
  const row=()=>doc.querySelector('#space [data-path="'+name+'"]');
  assert.ok(row().parentElement.open);
  row().click();assert.ok(!row().parentElement.open);
  row().dispatchEvent(new window.KeyboardEvent('keydown',{key:'F2',cancelable:true,bubbles:true}));await tick();
  doc.querySelector('.workspace-dialog input').value='app';
  doc.querySelector('.workspace-dialog [type=submit]').click();await tick();
  assert.equal(name,'app');assert.ok(!row().parentElement.open);
  assert.deepEqual(JSON.parse(window.localStorage.getItem('stroka.workspace-closed:/ws')),['app']);
  row().click();assert.ok(row().parentElement.open);
  assert.equal(window.localStorage.getItem('stroka.workspace-closed:/ws'),null);
 }finally{dom.window.close();}
});

test('совпадение через границы токенов заметно, а строка по центру редактора',()=>{
 const {dom,doc,editor,window,click}=setup();
 try{
  editor.value='alpha **beta** gamma';editor.dispatchEvent(new window.Event('input'));
  editor.setSelectionRange(0,0);
  Object.defineProperties(editor,{clientHeight:{value:300},scrollHeight:{value:1800}});
  doc.querySelector('#highlight').getBoundingClientRect=()=>({top:50});
  window.HTMLElement.prototype.getClientRects=function(){return this.tagName==='MARK'?[{top:803,height:24}]:[];};
  click('find');
  doc.querySelector('#search-text').value='a **beta';
  doc.querySelector('#search-next').click();
  assert.equal(editor.scrollTop,615);
  const marks=()=>[...doc.querySelectorAll('#highlight-content mark')];
  assert.ok(marks().length>1);
  assert.equal(marks().map(m=>m.textContent).join(''),'a **beta');
  doc.querySelector('#search-text').dispatchEvent(new window.Event('input'));
  assert.equal(marks().length,0);
  assert.equal(doc.querySelector('#highlight-content').textContent,editor.value+'\n');
 }finally{dom.window.close();}
});

test('переключатель пространства остаётся открытым, пока Git меняет список удалённых файлов',async()=>{
 let changes=[];
 const {dom,doc,window}=setup({
  WorkspaceEntries:async()=>['/ws','/two'].map(root=>({root,plain:true})),
  WorkspaceLast:async()=>'/ws',WorkspaceOpen:async root=>({root,plain:true,nodes:[]}),
  RestoreWorkspaceSession:async()=>({documents:[]}),
  GitWorkspaceStatus:async()=>changes,
 },{'stroka.active-panel':'space'});
 try{
  await tick();await tick();
  const picker=doc.querySelector('#workspace-switch');
  picker.click();
  const list=doc.querySelector('#workspace-switch-list');
  const press=key=>picker.dispatchEvent(new window.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
  press('End');list.scrollTop=42;
  for(const present of [true,false]){
   changes=present?[{path:'removed.js',status:' D'}]:[];
   window.dispatchEvent(new window.Event('focus'));
   await tick();
   assert.equal(!!doc.querySelector('.git-missing'),present);
   assert.equal(doc.querySelector('#workspace-switch-list'),list);
   assert.equal(doc.activeElement,picker);
   assert.equal(list.scrollTop,42);
   assert.equal(list.querySelector('.focused').dataset.root,'/two');
  }
  press('Escape');
  assert.equal(list.isConnected,false);
 }finally{dom.window.close();}
});

test('Git выделяет игнорируемые файлы, включая содержимое исключённых папок, но не каталоги',async()=>{
 const changes=[{path:'cache/',status:'!!'},{path:'temp.txt',status:'!!'},{path:'new.txt',status:'??'}];
 const {dom,doc,editor,window,click}=setup({
  WorkspaceLast:async()=>'/ws',WorkspaceOpen:async root=>({root,plain:true,nodes:[
   {path:'cache',name:'cache',directory:true,expanded:true,children:[{path:'cache/a.txt',name:'a.txt'}]},
   {path:'temp.txt',name:'temp.txt'},{path:'new.txt',name:'new.txt'},
  ]}),
  RestoreWorkspaceSession:async()=>({documents:[{path:'/ws/cache/a.txt',text:'a'}]}),
  GitWorkspaceStatus:async()=>changes,
 },{'stroka.active-panel':'space'});
 try{
  await tick();
  const row=path=>doc.querySelector('.workspace-tree [data-path="'+path+'"]');
  assert.equal(row('cache').dataset.gitStatus,undefined);
  assert.equal(row('cache/a.txt').dataset.gitStatus,'ignored');
  assert.equal(row('temp.txt').dataset.gitStatus,'ignored');
  assert.match(row('temp.txt').dataset.hint,/игнорируется/);
  assert.equal(row('new.txt').dataset.gitStatus,'untracked');
  assert.match(row('new.txt').dataset.hint,/не отслеживается/);
  changes[2].status='A ';
  click('save');await tick();await tick();
  assert.equal(row('new.txt').dataset.gitStatus,'added');
  assert.match(row('new.txt').dataset.hint,/добавлен в индекс/);
  assert.equal(doc.querySelector('#tabs [role=tab]').dataset.gitStatus,'ignored');
  editor.value='новый текст';editor.dispatchEvent(new window.Event('input'));
  assert.ok(row('cache/a.txt').classList.contains('unsaved'));
  changes.splice(0,1);click('save');await tick();await tick();
  assert.equal(row('cache/a.txt').dataset.gitStatus,undefined);
 }finally{dom.window.close();}
});

test('цвет Git в активной и фоновой вкладках, приоритет несохранённых правок и обновление после записи',async()=>{
 let changes=[{path:'ops/a.go',status:' M'},{path:'b.md',status:'??'}];
 const {dom,doc,editor,window,click}=setup({
  WorkspaceLast:async()=>'/ws',WorkspaceOpen:async root=>({root,plain:true,nodes:[]}),
  RestoreWorkspaceSession:async()=>({documents:[{path:'/ws/ops/a.go',text:'a'},{path:'/ws/b.md',text:'b'},{path:'/other/file',text:'external'}]}),
  GitWorkspaceStatus:async dir=>dir==='/other'?[{path:'file',status:' D'}]:changes,
 });
 try{
  await tick();
  const buttons=()=>[...doc.querySelectorAll('#tabs [role=tab]')];
  const colors=()=>buttons().map(b=>b.dataset.gitStatus);
  assert.deepEqual(colors(),['modified','untracked','deleted']);
  editor.value='aa';editor.dispatchEvent(new window.Event('input'));
  assert.ok(buttons()[0].classList.contains('unsaved'));
  changes=[];click('save');await tick();await tick();
  assert.equal(buttons()[0].classList.contains('unsaved'),false);
  assert.deepEqual(colors(),[undefined,undefined,'deleted']);
 }finally{dom.window.close();}
});

test('закрытие фонового документа не заменяет текст, выделение и разметку активного',async()=>{
 const {dom,doc,editor}=setup({RestoreSession:async()=>({documents:[
  {path:'/main.md',text:'# Основной'},{path:'/large.yaml',text:'строка: 1\n'.repeat(12000)},
 ]})});
 try{
  await tick();
  editor.setSelectionRange(2,7);
  const heading=doc.querySelector('#preview h1');
  doc.querySelectorAll('#tabs .tab-close')[1].click();await tick();
  assert.equal(doc.querySelectorAll('#tabs .tab').length,1);
  assert.equal(doc.querySelector('#preview h1'),heading);assert.ok(heading);
  assert.equal(editor.selectionStart,2);assert.equal(editor.selectionEnd,7);
  doc.querySelector('.tab-close').click();await tick();assert.equal(editor.value,'');
 }finally{dom.window.close();}
});

test('длинный исходник прокручивает только видимые номера и не дублирует текст в миникарте',async()=>{
 const {dom,doc,window,editor}=setup({RestoreSession:async()=>({documents:[
  {path:'/large.yaml',text:'key: string for test\n'.repeat(5100)},
 ]})});
 try{
  await tick();
  const rows=doc.querySelector('#line-number-content');
  assert.ok(rows.childElementCount>0&&rows.childElementCount<100);
  assert.equal(rows.firstChild.textContent,'1');assert.ok(doc.querySelector('#minimap-content svg'));
  editor.scrollTop=72000;editor.dispatchEvent(new window.Event('scroll'));
  assert.ok(Number(rows.firstChild.textContent)>1000);
  assert.ok(rows.childElementCount<100);
  editor.scrollTop=0;editor.dispatchEvent(new window.Event('scroll'));
  assert.equal(rows.firstChild.textContent,'1');
 }finally{dom.window.close();}
});

test('вкладка, открытая во время поиска с заменой, меняется только в памяти',async()=>{
 let finish,id,writes=0;
 const {dom,doc,editor,window,click}=setup({
  WorkspaceLast:async()=>'/ws',WorkspaceOpen:async root=>({root,nodes:[]}),
  RestoreWorkspaceSession:async()=>({documents:[]}),
  WorkspaceSearch:(root,phrase,counts,request)=>new Promise(resolve=>{finish=resolve;id=request;}),
  WorkspaceOpenFile:async()=>({path:'/ws/file.txt',text:'раз и два'}),
  WorkspaceReplace:async()=>{writes++;},
 });
 try{
  await tick();click('workspaceReplace');
  const dialog=doc.querySelector('#workspace-search'),q=s=>dialog.querySelector(s);
  const [input,replacement]=dialog.querySelectorAll('form input');
  input.value='раз';replacement.value='три';q('[type=submit]').click();
  const file={path:'file.txt',count:1,digest:'before'};
  window.searchProgress(id,[file]);
  assert.ok(q('.replace').disabled);
  q('.result-file').click();await tick();
  assert.ok(dialog.open);assert.ok(q('.replace').disabled);
  finish({files:[file]});await tick();assert.equal(q('.replace').disabled,false);
  q('.replace').click();q('.confirm').click();await tick();
  assert.equal(writes,0);assert.equal(editor.value,'три и два');
  q('.close').click();click('undo');assert.equal(editor.value,'раз и два');
 }finally{dom.window.close();}
});

test('отмена закрытия фоновой вкладки с правками сохраняет документы и фокус',async()=>{
 const {dom,doc,window,editor}=setup({RestoreSession:async()=>({documents:[
  {path:'/a.md',text:'а'},{path:'/b.md',text:'б'},
 ]})});
 try{
  await tick();
  editor.value='изменено';editor.dispatchEvent(new window.Event('input'));
  doc.querySelectorAll('#tabs [role=tab]')[1].click();await tick();
  doc.querySelector('#tabs .tab-close').click();
  assert.ok(doc.querySelector('#confirm').open);
  doc.querySelector('[data-answer=cancel]').click();await tick();
  assert.equal(editor.value,'б');
  assert.equal(doc.querySelectorAll('#tabs .tab').length,2);
  doc.querySelector('#tabs [role=tab]').click();await tick();
  assert.equal(editor.value,'изменено');
 }finally{dom.window.close();}
});

test('Git показывает замены символов, удаление и пустую строку в одном окне HEAD',async()=>{
 const {dom,doc,window,click}=setup({
  Open:async()=>({path:'/repo/a.java',text:'a\ngetNames(user, "новое слово");\nnew\nc\ne\nf'}),
  GitInfo:async()=>({root:'/repo',name:'repo',head:'head'}),
  GitLineBase:async()=>'a\ngetName(userId, "старая фраза");\nc\nd\ne\nf',
 });
 try{
  click('open');await tick();
  const hover=async n=>{
   const label=doc.querySelector('[data-line="'+n+'"]>.git-number');
   label.dispatchEvent(new window.MouseEvent('mouseover',{bubbles:true}));
   await new Promise(resolve=>setTimeout(resolve,330));
  };
  const q=selector=>doc.querySelector('.git-original '+selector);
  await hover(2);
  assert.equal(q('.previous .git-fragment.added').textContent,'s');
  assert.equal(q('.previous .git-fragment.deleted').textContent,'Id');
  assert.equal(q('.previous .git-fragment.modified').textContent,'старая фраза');
  assert.ok(q('.tok-string'));
  assert.equal(q('[data-kind=added]').textContent,'');
  assert.equal(q('[data-kind=deleted] code').textContent,'d');
  await hover(5);
  assert.equal(q('.previous').dataset.kind,'deleted');
  assert.equal(q('.git-original-more'),null);
 }finally{dom.window.close();}
});

test('пустая подсказка Git не показывается у файла в индексе и внутри длинной вставки',async()=>{
 const fragment='добавлено\n'.repeat(14);
 const docs=[
  {path:'/repo/staged.md',text:fragment,base:''},
  {path:'/repo/insert.md',text:'начало\n'+fragment+'конец',base:'начало\nконец'},
  {path:'/repo/tail.md',text:'начало\n'+fragment,base:'начало\n'},
  {path:'/repo/blank.md',text:'  \n\t\n'+fragment,base:'  \n\t\n'},
 ];
 let current;
 const {dom,doc,window,click}=setup({
  Open:async()=>current,
  GitInfo:async()=>({root:'/repo',name:'repo',head:'head'}),
  GitLineBase:async()=>({text:current.base,inHead:!!current.base}),
 });
 async function hover(n){
  const label=doc.querySelector('[data-line="'+n+'"][data-git-status="added"]>.git-number');
  assert.ok(label,current.path);
  label.dispatchEvent(new window.MouseEvent('mouseover',{bubbles:true}));
  await new Promise(resolve=>setTimeout(resolve,330));
  return doc.querySelector('.git-original');
 }
 try{
  for(const [i,n] of [1,8,15,3].entries()){
   current=docs[i];click('open');await tick();
   assert.equal(await hover(n),null,current.path);
   if(i===1)assert.match((await hover(2)).textContent,/начало/);
  }
 }finally{dom.window.close();}
});

test('наведение на красный номер сохраняет девять строк и показывает только скрытый хвост удаления',async()=>{
 const prefix='1\n2\n3\n4\n';
 const {dom,doc,window,click}=setup({
  Open:async()=>({path:'/repo/a.md',text:prefix+'конец'}),
  GitInfo:async()=>({root:'/repo',name:'repo',head:'head'}),
  GitLineBase:async()=>prefix+'лишнее\n'.repeat(27)+'конец',
 });
 try{
  click('open');await tick();
  const label=doc.querySelector('[data-git-status="deleted"]>.git-number');
  label.dispatchEvent(new window.MouseEvent('mouseover',{bubbles:true}));
  await new Promise(resolve=>setTimeout(resolve,330));
  assert.equal(doc.querySelectorAll('.git-original-line').length,9);
  assert.equal(doc.querySelectorAll('.git-original-line[data-kind=deleted]').length,5);
  assert.equal(doc.querySelector('.git-original').lastChild.textContent,'… Ещё 22 удалённые строки');
 }finally{dom.window.close();}
});

test('Git сохраняет язык старого пути после переименования и текст специальных символов',async()=>{
 const text='public class Demo {\r\n  String html = "<img src=x>";\r\n}\r\n';
 const {dom,doc,window,click}=setup({
  Open:async()=>({path:'/repo/new.txt',text:'текст'}),
  GitInfo:async()=>({root:'/repo',name:'repo',head:'head'}),
  GitLineBase:async()=>'a',
  GitFileHistory:async()=>({entries:[{hash:'123456789',path:'old.java',time:1700000000,author:'Автор'}]}),
  GitFileVersion:async()=>text,
 });
 try{
  click('open');await tick();
  doc.querySelector('.git-number').dispatchEvent(new window.MouseEvent('contextmenu',{bubbles:true,cancelable:true}));
  doc.querySelector('[aria-label=Git][role=menu] button').click();await tick();
  const pre=doc.querySelector('.git-history .git-preview');
  assert.equal(pre.textContent,text);assert.ok(pre.querySelector('.tok-keyword'));
  assert.equal(pre.querySelector('img'),null);
 }finally{dom.window.close();}
});

test('Commit, Merge и Push показывают синтаксис кода и патча, исключают устаревшие ответы',async()=>{
 const patch='diff --git a/a.java b/a.java\nindex 000..123\n--- a/a.java\n+++ b/a.java\n@@ -1 +1 @@\n-private int x;\n+public String s = "<img src=x>";';
 const refs=['first','second'].map((name,i)=>({name,id:'refs/heads/'+name,kind:'heads',hash:String(i+2).repeat(40)}));
 let finish;
 const {dom,window,click,calls,q,open,press}=gitForm(req=>{
  if(req.action==='mergePreview'&&req.ref===refs[0].id)return new Promise(r=>{finish=r;});
  if(req.action==='outgoing'&&!req.hash)return refs[0].hash+'  <img src=x>';
  return patch;
 },{refs});
 window.go.desktop.Commands.GitChanges=async()=>[{path:'a.java',status:' M'}];
 const check=()=>{
  const pre=q('pre.git-preview');
  assert.equal(pre.textContent,patch);
  assert.equal(pre.querySelector('.hunk').textContent,'@@ -1 +1 @@');
  assert.equal(pre.querySelector('.old-file').textContent,'--- a/a.java');
  assert.equal(pre.querySelector('.new-file').textContent,'+++ b/a.java');
  assert.equal(pre.querySelector('.added .git-sign').textContent,'+');
  assert.equal(pre.querySelector('.deleted .git-sign').textContent,'-');
  assert.ok(pre.querySelector('.added .tok-keyword'));assert.ok(pre.querySelector('.deleted .tok-keyword'));
  assert.equal(q('img'),null);
 };
 try{
  click('open');await tick();await open('Commit');
  q('.git-filename').click();await tick();check();await press('Отмена');
  await open('Merge');q('select').selectedIndex=1;q('select').dispatchEvent(new window.Event('change'));
  await tick();finish('старое');await tick();check();await press('Отмена');
  await open('Push');q('.git-outgoing-item').click();await tick();check();
  checkGitSplit(q('.git-outgoing.with-patch'));
  assert.equal(calls.at(-1).hash,refs[0].hash);
  q('input').dispatchEvent(new window.Event('input'));
  assert.equal(q('pre.git-preview').textContent,'');
  assert.equal(q('.git-outgoing.with-patch'),null);
  assert.deepEqual(calls.map(q=>q.action),['diff','mergePreview','mergePreview','outgoing','outgoing']);
 }finally{dom.window.close();}
});

test('Диагностика получает историю при открытии, фиксирует пик и отбрасывает запоздалые ответы',async()=>{
 const calls=[];
 const point=(time,cpu)=>({pid:200,time,status:4,partial:!cpu,rows:[
  {group:'stroka',name:'Stroka',pid:200,cpu,rss:1048576},
  {group:'agent',name:'node',agent:'qwen',pid:310,cpu:0,rss:0},
  {group:'terminal',name:'<b>git</b>',tab:2,pid:301,cpu:1,rss:null},
 ]});
 let notify,resolve;
 const {dom,doc,window,click}=setup({
  Diagnostics:async(on,visible,token)=>{
   calls.push([on,visible,token]);
   if(visible)return new Promise(done=>{resolve=done;});
  },
 },{},w=>{
  const original=w.runtime.EventsOn;
  w.runtime.EventsOn=(name,cb)=>{if(name==='diagnostic-point')notify=cb;else original(name,cb);};
 });
 try{
  const open=doc.querySelector('[data-panel=diagnostics]'),panel=doc.querySelector('#diagnostics');
  const q=s=>panel.querySelector(s),cpu=()=>q('.cpu strong').textContent;
  await tick();assert.deepEqual(calls,[[true,false,1]]);
  open.click();await tick();
  notify(2,point(105000,2));
  resolve([point(100000,15)]);await tick();
  assert.equal(cpu(),'3%');assert.match(panel.textContent,/PID 200/);
  assert.match(panel.textContent,/Вкладка 2/);assert.match(panel.textContent,/Агенты.*Qwen Code.*node · 310/s);assert.match(panel.textContent,/<b>git<\/b>/);assert.equal(q('.diagnostic-list b'),null);
  const plot=q('.diagnostic-plot');
  plot.getBoundingClientRect=()=>({left:0,width:360});
  plot.dispatchEvent(new window.MouseEvent('pointermove',{clientX:359}));
  assert.match(q('.diagnostic-tip').textContent,/16%/);assert.equal(cpu(),'3%');
  plot.dispatchEvent(new window.MouseEvent('click',{clientX:359}));
  notify(2,point(110000,9));assert.equal(cpu(),'16%');
  q('button').click();assert.equal(cpu(),'10%');
  q('.diagnostic-graphs').dispatchEvent(new window.KeyboardEvent('keydown',{key:'Home'}));
  assert.equal(cpu(),'16%');
  open.click();await tick();notify(2,point(115000,32));assert.equal(q('.diagnostic-stroke').getAttribute('d'),null);
  open.click();await tick();resolve([point(100000,15),point(115000,0)]);await tick();
  assert.equal(cpu(),'16%');q('button').click();assert.equal(q('.diagnostic-partial').hidden,false);
  window.nativeCommand('toggleDiagnostics');await tick();
  assert.equal(open.hidden,true);assert.equal(panel.hidden,true);
  assert.equal(window.localStorage.getItem('stroka.diagnostics-enabled'),'false');
  assert.equal(q('.diagnostic-list details'),null);
  assert.deepEqual(calls.at(-1),[false,false,5]);
  click('toggleDiagnostics');await tick();
  assert.equal(open.hidden,false);assert.deepEqual(calls.at(-1),[true,false,6]);
  open.click();await tick();open.click();resolve([point(120000,55)]);await tick();
  assert.equal(q('.diagnostic-list details'),null);
 }finally{dom.window.close();}
});

test('Диагностика клиентов — история, итоги, разбивка БД и фокус при обновлении',async()=>{
 const sample={active:2,activeMs:5600,completed:3,failed:1,cancelled:2,maxMs:123,rows:42};
 const point={time:100000,pid:201,status:0,rows:[{group:'stroka',pid:201,cpu:15,rss:1048576}],
  clients:{db:sample,kafka:{completed:4},k8s:{failed:1}},engines:{postgres:sample,'private-host':sample}};
 let update;
 const {dom,doc,window}=setup({Diagnostics:async(_,visible)=>visible?[point]:null},{},w=>{
  const on=w.runtime.EventsOn;
  w.runtime.EventsOn=(name,cb)=>name==='diagnostic-point'?update=cb:on(name,cb);
 });
 try{
  await tick();doc.querySelector('[data-panel=diagnostics]').click();await tick();
  const panel=doc.querySelector('#diagnostics');
  const get=id=>panel.querySelector('[data-id="'+id+'"]');
  const summary=id=>get(id).querySelector('summary');
  const cells=id=>Array.from(summary(id).children,el=>el.textContent);
  assert.deepEqual(cells('db'),['БД','2','6']);
  assert.deepEqual(cells('kafka'),['Kafka','0','4']);
  assert.deepEqual(cells('k8s'),['Kubernetes','0','1']);
  assert.equal(panel.querySelector('.cpu strong').textContent,'15%');
  assert.equal(panel.querySelector('.rss strong').textContent,'1');
  assert.doesNotMatch(panel.textContent,/private-host/);
  summary('db').click();summary('db-postgres').click();summary('db-postgres').focus();
  assert.match(get('db-postgres').textContent,/5,6 с.*Успешно3.*Ошибки1.*Отменено2.*123 мс.*Получено строк42/);
  update(2,{...point,time:105000,engines:{},clients:{db:{},k8s:{active:1}}});
  assert.equal(doc.activeElement,summary('db-postgres'));
  assert.ok(get('db').open&&get('db-postgres').open);
  assert.deepEqual(cells('db-postgres'),['PostgreSQL','0','0']);
  const move=key=>panel.querySelector('.diagnostic-graphs').dispatchEvent(new window.KeyboardEvent('keydown',{key}));
  move('Home');assert.deepEqual(cells('db-postgres'),['PostgreSQL','2','6']);
  move('End');assert.deepEqual(cells('k8s'),['Kubernetes','1','0']);
 }finally{dom.window.close();}
});

test('Log показывает граф, ветки, коммит, патч и фильтры, Console сохраняет только события окна',async()=>{
 const requests=[],patches=[];
 let emit,release;
 const page={head:'abc',branch:'main',version:'v',more:true,ahead:1,
  refs:[{kind:'heads',id:'refs/heads/main',name:'main',hash:'abc'},
   {kind:'remotes',id:'refs/remotes/origin/other',name:'origin/other',remote:'origin',hash:'def'},
   {kind:'tags',id:'refs/tags/v1',name:'v1',hash:'def'}],
  entries:[{hash:'abc',subject:'Коммит <b>один</b>',time:100,author:'Иван',parents:['def','fff']},
   {hash:'def',subject:'Коммит два',time:90,author:'Аня',parents:['fff']}]};
 const {dom,doc,window,click}=setup({
  Open:async()=>({path:'/repo/a.go',text:'initial'}),
  GitInfo:async()=>({root:'/repo',name:'repo',head:'abc',branch:'main'}),
  GitLog:async query=>{
   requests.push(query);
   if(query.ref==='refs/remotes/origin/other')return new Promise(done=>{release=done;});
   return query.offset?{entries:[{hash:'fff',subject:'Старт',time:1,author:'Аня'}]}:page;
  },
  GitLogCommit:async(file,root,hash)=>({files:[{status:'M',path:'src/'+hash+'.go'}],branches:['main','origin/other'],message:'Выбран '+hash}),
  GitLogPatch:async(...args)=>{patches.push(args);return 'diff --git a/abc.go b/abc.go\n+package main';},
 },{},w=>{
  const before=w.runtime.EventsOn;
  w.runtime.EventsOn=(name,cb)=>{if(name==='git-console')emit=cb;else before(name,cb);};
 });
 const q=s=>doc.querySelector(s);
 try{
  click('open');await tick();assert.equal(requests.length,0);
  q('#terminal-shortcut').click();
  emit({id:1,time:2000,directory:'/repo',command:'git add -- test',done:true,output:'<img onerror=run()>'});
  const toggle=q('.git-bar [aria-controls=git-panel]');
  toggle.click();await tick();
  assert.equal(q('#terminal-panel').hidden,true);
  assert.equal(q('#git-panel').hidden,false);
  assert.equal(requests.length,1);
  assert.equal(q('.log-subject b'),null);
  assert.equal(q('.log-subject').textContent,page.entries[0].subject);
  assert.ok(q('.log-graph circle'));assert.ok(q('.log-file-icon svg'));
  assert.ok(q('.log-ref.tip .ahead'));assert.match(q('.log-branches').textContent,/Удалённые/);
  assert.match(q('.log-message').textContent,/Выбран abc/);
  q('.log-entry[data-index="1"]').click();await tick();
  assert.match(q('.log-message').textContent,/Выбран def/);
  q('.log-file').click();await tick();assert.equal(patches[0][2],'def');
  assert.match(q('.git-log-patch .git-preview').textContent,/package main/);
  q('#git-dialog').oncancel({preventDefault(){}});
  q('.log-more').click();await tick();
  assert.equal(requests.at(-1).version,'v');assert.equal(requests.at(-1).offset,2);
  assert.equal(doc.querySelectorAll('.log-entry').length,3);
  q('[data-ref="refs/remotes/origin/other"]').click();
  q('[data-ref="refs/tags/v1"]').click();await tick();
  release({entries:[]});await tick();assert.equal(q('.log-subject').textContent,page.entries[0].subject);
  const input=q('.log-filters input');input.value='проект';
  input.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Enter'}));await tick();
  assert.equal(requests.at(-1).text,'проект');assert.equal(requests.at(-1).ref,'refs/tags/v1');
  q('#git-tab-Console').click();
  assert.equal(q('.console-lines img'),null);assert.match(q('.console-lines').textContent,/git add/);
  const command={id:2,time:2100,directory:'/repo',command:'git push'};
  emit(command);emit({...command,done:true,error:'failed',exit:128});
  assert.equal(doc.querySelectorAll('.console-entry').length,2);
  assert.match(q('.console-lines').textContent,/128/);
  q('.console-controls button:last-child').click();emit(command);assert.equal(q('.console-entry'),null);
  for(let id=3;id<310;id++)emit({...command,id,done:true});
  assert.equal(doc.querySelectorAll('.console-entry').length,300);
  const count=requests.length;
  toggle.click();await tick();assert.equal(requests.length,count);assert.equal(q('#terminal-panel').hidden,false);
  toggle.click();assert.equal(q('#git-tab-Console').getAttribute('aria-selected'),'true');
  q('#terminal-shortcut').click();assert.equal(q('#git-panel'),null);
  assert.equal(q('#terminal-panel').hidden,false);
 }finally{dom.window.close();}
});

test('Git Log отбрасывает сведения старого репозитория и очищает панель у пустой вкладки',async()=>{
 let root='/a',release;
 const {dom,doc,click}=setup({
  Open:async()=>({path:root+'/a.go',text:'test'}),
  GitInfo:async()=>({root,name:root,branch:'main',head:'abc'}),
  GitLog:async q=>({entries:[{hash:q.root,subject:q.root,author:'Автор',time:50}]}),
  GitLogCommit:async(file,repo)=>repo==='/a'?new Promise(done=>{release=done;}):{message:repo},
 });
 try{
  click('open');await tick();click('gitLog');await tick();
  root='/b';click('open');await tick();
  release({message:'устарело'});await tick();
  assert.equal(doc.querySelector('.log-message strong').textContent,'/b');
  click('new');await tick();
  assert.equal(doc.querySelector('.log-message strong'),null);
  assert.equal(doc.querySelector('.log-entry'),null);
 }finally{dom.window.close();}
});

test('Abort Merge появляется последней только при неразрешённом слиянии и проверяет подтверждение',async()=>{
 const merge={token:'merge',changes:[{status:'U',path:'a.txt'}]};
 const {dom,doc,click,open,press,calls,reads,editor}=gitForm((req,info)=>{
  if(req.action==='abortPreview')return 'before';
  if(req.action==='abortMerge'){delete info.merge;return '';}
 },{merge});
 try{
  click('open');await tick();
  const bar=doc.querySelector('.git-bar');
  assert.equal(bar.lastElementChild.dataset.hint,'Abort Merge');
  await open('Abort Merge');await press('Отмена');
  assert.deepEqual(calls.map(q=>q.action),['abortPreview']);
  await open('Abort Merge');await press('Abort Merge');
  assert.equal(calls.at(-1).token,'before');assert.equal(calls.at(-1).action,'abortMerge');
  assert.equal(calls.at(-1).confirm,true);assert.equal(reads(),1);
  assert.equal(editor.value,'обновлено');assert.equal(bar.lastElementChild.dataset.hint,'Push');
  assert.equal(doc.querySelector('.git-abort'),null);
 }finally{dom.window.close();}
});

test('Abort Merge защищает несохранённый текст и не предлагается для rebase',async()=>{
 for(const data of [{conflicts:['a.txt']},{merge:{changes:[{status:'M',path:'a.txt'}]}},{merge:{token:'v',changes:[{status:'U',path:'a.txt'}]}}]){
  const {dom,doc,window,click,editor,open,press,calls}=gitForm(()=>'token',data);
  try{
   click('open');await tick();
   if(!data.merge?.token){assert.equal(doc.querySelector('.git-abort'),null);continue;}
   editor.value='новая правка';editor.dispatchEvent(new window.Event('input'));
   await open('Abort Merge');await press('Abort Merge');
   assert.match(doc.querySelector('.git-error').textContent,/сохраните/);
   assert.equal(calls.length,1);assert.equal(editor.value,'новая правка');
  }finally{dom.window.close();}
 }
});

test('Win+Shift+S для Flameshot свободно, Ctrl+Shift+S и Cmd+Shift+S на Mac сохраняют как',async()=>{
 const writes=[];
 const {dom,editor,window}=setup({Save:async(path,text,as)=>{writes.push(as);return {path:'/tmp/key.md',text};}});
 const key=(platform,ctrlKey=false)=>{
  Object.defineProperty(window.navigator,'platform',{value:platform,configurable:true});
  const event=new window.KeyboardEvent('keydown',{key:'Ы',code:'KeyS',metaKey:!ctrlKey,ctrlKey,shiftKey:true,bubbles:true,cancelable:true});
  editor.dispatchEvent(event);return event.defaultPrevented;
 };
 try{
  assert.equal(key('Linux x86_64'),false);assert.equal(key('Win32'),false);
  await tick();assert.deepEqual(writes,[]);
  assert.equal(key('Linux x86_64',true),true);await tick();
  assert.equal(key('MacIntel'),true);await tick();
  assert.deepEqual(writes,[true,true]);
 }finally{dom.window.close();}
});

test('дерево копирует в буфер ОС по Ctrl+C и из меню, вырезание остаётся локальным',async()=>{
 const calls=[],node={name:'Мой файл #1',path:'Мой файл #1'};
 const {dom,window,doc}=setup({
  WorkspaceList:async()=>['/root'],WorkspaceLast:async()=>'/root',
  WorkspaceOpen:async root=>({root,plain:true,nodes:[node]}),
  WorkspaceCopyToClipboard:async(...args)=>{calls.push(args);if(calls.length===2)throw Error('занят');},
 },{'stroka.active-panel':'space'});
 try{
  await tick();await tick();
  const row=doc.querySelector('#space [data-path="Мой файл #1"]');
  const key=key=>row.dispatchEvent(new window.KeyboardEvent('keydown',{key,ctrlKey:true,bubbles:true,cancelable:true}));
  row.focus();key('c');key('x');await tick();
  assert.deepEqual(calls,[['/root',node.path,false]]);
  const menu=()=>row.dispatchEvent(new window.MouseEvent('contextmenu',{bubbles:true,cancelable:true}));
  menu();[...doc.querySelectorAll('.workspace-context button')].find(b=>b.textContent.startsWith('Копировать')).click();
  await tick();assert.deepEqual(calls,[['/root',node.path,false],['/root',node.path,false]]);
  menu();assert.match(doc.querySelector('.workspace-context').textContent,/Вставить/);
 }finally{dom.window.close();}
});

test('шпаргалки ищут по описанию и команде, копируют без терминала и проверяют ввод',async()=>{
 const data={K8s:[{command:'kubectl logs   POD',description:'Новые строки лога'},{command:'kubectl get pods',description:'Список'}]},changes=[];
 const {dom,doc,window}=setup({CommandSheets:async()=>data,ChangeSheet:async(s,op,before,after)=>{
  changes.push([s,op]);const list=data[s];
  if(op==='add')list.push(after);else list.splice(list.indexOf(before),1,...(op==='edit'?[after]:[]));
  return data;
 }});
 const copied=[];window.runtime.ClipboardSetText=async text=>copied.push(text);
 const panel=doc.querySelector('#command-sheet'),query=panel.querySelector('input');
 const button=k=>panel.querySelector('[data-action='+k+']');
 const search=text=>{query.value=text;query.dispatchEvent(new window.Event('input'));};
 const confirm=()=>panel.querySelector('.sheet-actions button:last-child').click();
 const codes=()=>Array.from(panel.querySelectorAll('.sheet-row code'),el=>el.textContent);
 try{
  assert.deepEqual([...doc.querySelectorAll('nav .sheet-launch')].map(b=>b.getAttribute('aria-label')),['K8s','Redis','SSH','Bash','PostgreSQL','ScyllaDB','ClickHouse']);
  const group=doc.querySelector('.sheet-launchers');
  assert.ok(group.hidden);
  doc.querySelector('[data-command=toggleSheets]').click();
  assert.ok(!group.hidden);
  assert.equal(window.localStorage.getItem('stroka.sheets-visible'),'true');
  doc.querySelector('.sheet-launch').click();await tick();
  assert.equal(doc.activeElement,query);assert.ok(button('paste').disabled);
  search('лОГ');assert.deepEqual(codes(),['kubectl logs   POD']);
  button('copy').focus();assert.equal(panel.querySelector('.stroka-hint').textContent,'Скопировать команду');
  button('copy').click();await tick();assert.deepEqual(copied,['kubectl logs   POD']);
  search('GET');assert.deepEqual(codes(),['kubectl get pods']);search('');assert.equal(codes().length,2);
  button('add').click();const [cmd,descr]=panel.querySelectorAll('textarea');
  cmd.value='echo\nexit';descr.value='Пример';confirm();await tick();assert.equal(changes.length,0);
  assert.match(panel.querySelector('.sheet-message').textContent,/одна непустая/);
  cmd.value='echo <b>';confirm();await tick();assert.equal(codes().at(-1),'echo <b>');
  button('edit').click();panel.querySelector('textarea').value='example';confirm();await tick();assert.equal(codes()[0],'example');
  button('delete').click();confirm();await tick();assert.equal(codes().length,2);
  assert.deepEqual(changes,[['K8s','add'],['K8s','edit'],['K8s','delete']]);
  query.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));assert.equal(panel.open,false);
  window.nativeCommand('toggleSheets');
  assert.ok(group.hidden);
  assert.equal(window.localStorage.getItem('stroka.sheets-visible'),'false');
 }finally{dom.window.close();}
});

test('шпаргалки восстанавливаются и меняют видимость в GTK в порядке команд',async()=>{
 const calls=[];
 const {dom,doc,window}=setup({
  InstallSheetButtons:async visible=>{calls.push(visible);return true;},
 },{'stroka.sheets-visible':'true'});
 try{
  await tick();
  assert.ok(doc.querySelector('nav.sheet-nav').hidden);
  assert.equal(doc.querySelector('[data-command=toggleSheets]').getAttribute('aria-pressed'),'true');
  window.nativeCommand('toggleSheets');window.nativeCommand('toggleSheets');
  await tick();
  assert.deepEqual(calls,[true,false,true]);
  assert.ok(doc.querySelector('nav.sheet-nav').hidden);
 }finally{dom.window.close();}
});

test('шпаргалки игнорируют устаревшие ответы и ждут подтверждения импорта YAML',async()=>{
 let resolve,open,reads=0;
 const imports=[],scopes=[],incoming={SSH:[{command:'ssh host',description:'Пример'}],Redis:[]};
 const {dom,doc}=setup({
  CommandSheets:async()=>++reads===1?new Promise(r=>resolve=r):{Redis:[],K8s:[],SSH:[]},
  PreviewSheetImport:async section=>{scopes.push(section);return incoming;},
  ImportSheets:async delta=>{imports.push(delta);return incoming;},
  ExportSheets:async section=>{scopes.push(section);return true;},
 },{'stroka.sheets-visible':'true'},w=>{const on=w.runtime.EventsOn;w.runtime.EventsOn=(name,cb)=>{if(name==='command-sheet')open=cb;else on(name,cb);};});
 const panel=doc.querySelector('#command-sheet');
 const click=label=>[...panel.querySelectorAll('.sheet-view button')].find(b=>b.textContent===label).click();
 const more=()=>panel.querySelector('[data-action=more]').click();
 try{
  open('K8s');open('SSH');await tick();resolve(incoming);await tick();
  assert.equal(doc.querySelector('#sheet-title').textContent,'SSH');assert.equal(panel.querySelector('.sheet-row'),null);
  more();click('Экспортировать · SSH');await tick();click('Импортировать · все разделы');await tick();
  assert.match(panel.textContent,/Redis · новых команд: 0/);assert.match(panel.textContent,/SSH · новых команд: 1/);
  click('Отмена');assert.deepEqual(imports,[]);
  more();click('Импортировать · все разделы');await tick();click('Импортировать');await tick();
  assert.deepEqual(imports,[incoming]);assert.deepEqual(scopes,['SSH','','']);assert.equal(panel.querySelector('.sheet-row code').textContent,'ssh host');
  await dom.window.nativeCommand('close');assert.equal(panel.open,false);
 }finally{dom.window.close();}
});

test('двойной щелчок по файлу вызывает системное приложение только для внешнего документа',async()=>{
 const calls=[],root='/ws',drawing='план.DRAWIO';
 const nodes=[{name:drawing,path:drawing},{name:'файл.md',path:'файл.md'},{name:'alias.pdf',path:'alias.pdf',blocked:true}];
 let release;
 const {dom,doc,window,editor}=setup({
  WorkspaceList:async()=>[root],WorkspaceLast:async()=>root,WorkspaceOpen:async()=>({root,plain:true,nodes}),
  WorkspaceTreeFile:async(base,path,external)=>{
   calls.push([base,path,external]);
   if(path===drawing&&!external&&calls.length===1)return new Promise(resolve=>release=resolve);
   return path===drawing?null:{path:base+'/'+path,format:'md',text:'Заметка'};
  },
  WorkspaceOpenFile:async(rel,text)=>{assert.ok(text);return {path:root+'/'+rel,format:'text',text:'<mxfile/>'};},
 },{'stroka.active-panel':'space'});
 const row=name=>doc.querySelector('#space [data-path="'+name+'"]');
 const send=(name,detail,type='click')=>row(name).dispatchEvent(new window.MouseEvent(type,{detail,bubbles:true,cancelable:true}));
 const second=name=>{send(name,2);send(name,2,'dblclick');};
 try{
  await tick();await tick();
  const tabs=()=>doc.querySelectorAll('#tabs [role=tab]').length;
  const before=tabs(),initial=editor.value;
  assert.equal(row(drawing).querySelector('.file-icon').dataset.kind,'drawio');
  send(drawing,1);second(drawing);await tick();
  assert.deepEqual(calls,[[root,drawing,false]]);
  release(null);await tick();
  assert.deepEqual(calls,[[root,drawing,false],[root,drawing,true]]);
  send(drawing,1);await tick();
  assert.equal(calls.length,3);assert.equal(calls.at(-1)[2],false);
  assert.equal(tabs(),before);assert.equal(editor.value,initial);
  second(drawing);await tick();assert.equal(calls.length,4);assert.equal(calls.at(-1)[2],true);
  assert.equal(tabs(),before);assert.doesNotMatch(doc.querySelector('#state').textContent,/Ошибка/);
  send('alias.pdf',1);second('alias.pdf');await tick();assert.equal(calls.length,4);
  send('файл.md',1);await tick();second('файл.md');await tick();
  assert.equal(calls.length,5);assert.deepEqual(calls.at(-1),[root,'файл.md',false]);assert.equal(editor.value,'Заметка');
  row(drawing).dispatchEvent(new window.MouseEvent('contextmenu',{bubbles:true,cancelable:true}));
  [...doc.querySelectorAll('.workspace-context button')].find(b=>b.textContent==='Открыть как текст').click();
  await tick();assert.equal(calls.length,5);
  assert.ok(doc.querySelector('#tabs .file-icon[data-kind=drawio]'));
 }finally{dom.window.close();}
});

function agentWorkspaces(root='/one'){
 return {
  WorkspaceEntries:async()=>['/one','/two'].map(root=>({root,plain:true})),
  WorkspaceLast:async()=>root,
  WorkspaceOpen:async root=>({root,plain:true,nodes:[]}),
  RestoreWorkspaceSession:async root=>({documents:[{path:root+'/test.md',text:'Заметка'}]}),
 };
}

test('Петя — перезапуск возвращает выбранный чат пространства до настроек, даже со второй страницы',async()=>{
 const calls=[],recent={id:'recent',title:'Свежий',updated:23},old={id:'chosen',title:'Секретное название',updated:17};
 let restart=false,complete;
 const api={
  ...agentWorkspaces(),
  AgentChats:async(id,a,r,cursor)=>{
   calls.push(['список',a,r,cursor]);
   if(!restart)return {chats:[old,recent]};
   return cursor?{chats:[old]}:{chats:[recent],cursor:'дальше'};
  },
  AgentLoad:async(id,a,r,chat)=>{
   calls.push(['чат',chat]);
   if(restart)await new Promise(resolve=>{complete=resolve;});
   return [{kind:'answer',text:'Закрытый текст '+chat,hasChildren:true}];
  },
  AgentSettings:async(id,a,r,chat)=>{calls.push(['настройки',chat]);return {controls:[]};},
  AgentSend:async(id,a,r,text,chat)=>{calls.push(['отправка',a,r,chat,text]);return {chat,text:'Готово'};},
  AgentChildren:async()=>[],
 };
 let saved;
 const first=setup(api,{'stroka.agent':'opencode'});
 try{
  await tick();await tick();
  assert.deepEqual(calls,[]);
  first.doc.querySelector('#agents-toggle').click();await tick();
  assert.deepEqual(calls,[['список','opencode','/one',''],['чат','recent'],['настройки','recent']]);
  first.doc.querySelector('.agent-chats').click();await tick();
  first.doc.querySelector('.agent-list button:last-child').click();await tick();
  assert.equal(first.doc.querySelector('.agent-chats b').textContent,old.title);
  saved=JSON.parse(JSON.stringify(first.window.localStorage));
  assert.doesNotMatch(JSON.stringify(saved),/Секретное название|Закрытый текст/);
 }finally{first.dom.window.close();}
 restart=true;calls.length=0;
 const {dom,doc,editor,window}=setup(api,{...saved,'stroka.agent':'codex'});
 const q=selector=>doc.querySelector(selector);
 try{
  await tick();await tick();
  assert.equal(q('#agents').hidden,false);
  assert.equal(q('.agent-select b').textContent,'OpenCode');
  assert.deepEqual(calls,[['список','opencode','/one',''],['список','opencode','/one','дальше'],['чат','chosen']]);
  const input=q('#agents textarea');
  input.value='Набрано при загрузке';input.oninput();
  q('.agent-send').click();
  assert.equal(calls.length,3);
  editor.focus();complete();await tick();await tick();
  assert.equal(doc.activeElement,editor);
  assert.equal(input.value,'Набрано при загрузке');
  assert.match(q('.agent-log').textContent,/Закрытый текст chosen/);
  assert.equal(q('.agent-children').hidden,false);
  assert.deepEqual(calls.slice(3),[['настройки','chosen']]);
  q('.agent-send').click();await tick();
  assert.deepEqual(calls.at(-1),['отправка','opencode','/one','chosen','Набрано при загрузке']);
  q('.agent-new').click();await tick();
  q('.agent-hide').click();q('#agents-toggle').click();await tick();
  assert.equal(q('.agent-chats b').textContent,'Новый чат');
  assert.equal(calls.filter(([kind])=>kind==='чат').length,1);
  assert.equal(window.localStorage.getItem('stroka.agent-chat:opencode:/one'),'chosen');
 }finally{dom.window.close();}
});

test('Петя — перезапуск со свёрнутой панелью, новый ID и удаление в общей истории',async()=>{
 let saved,emit,finish;
 const first=setup({
  ...agentWorkspaces(),
  AgentChats:async()=>({chats:[]}),
  AgentLoad:async()=>[],
  AgentSend:async id=>{emit({id,kind:'session',text:'session-1'});return new Promise(done=>{finish=done;});},
 },{'stroka.agent':'deepseek'},w=>{
  const on=w.runtime.EventsOn;
  w.runtime.EventsOn=(k,cb)=>k==='agent-update'?emit=cb:on(k,cb);
 });
 try{
  await tick();first.doc.querySelector('#agents-toggle').click();await tick();
  const input=first.doc.querySelector('#agents textarea');
  input.value='Приватный запрос';input.oninput();first.doc.querySelector('.agent-send').click();
  first.doc.querySelector('.agent-hide').click();
  saved=JSON.parse(JSON.stringify(first.window.localStorage));
  assert.doesNotMatch(JSON.stringify(saved),/Приватный запрос/);
  finish({chat:'session-1',text:'Ответ'});await tick();
 }finally{first.dom.window.close();}
 const calls=[];
 const {dom,doc,window}=setup({
  ...agentWorkspaces(),
  AgentChats:async()=>{calls.push('список');return {canDelete:true,chats:[{id:'session-1',title:'Сохранённый'}]};},
  AgentLoad:async(id,a,r,chat)=>{calls.push(chat);return [{kind:'answer',text:'Ответ'}];},
  AgentChangeChat:async()=>{},
 },{...saved,'stroka.agent-chat:opencode:/one':'session-1'});
 const q=selector=>doc.querySelector(selector);
 try{
  await tick();await tick();
  assert.equal(q('#agents').hidden,true);
  assert.deepEqual(calls,[]);
  q('#agents-toggle').click();await tick();
  assert.deepEqual(calls,['список','session-1']);
  q('.agent-chats').click();await tick();
  q('.agent-list button').dispatchEvent(new window.MouseEvent('contextmenu',{bubbles:true}));
  q('.agent-chat-menu button').click();
  q('.agent-chat-dialog .danger').click();await tick();
  assert.equal(q('.agent-chats b').textContent,'Новый чат');
  for(const name of ['opencode','deepseek'])assert.equal(window.localStorage.getItem('stroka.agent-chat:'+name+':/one'),'');
 }finally{dom.window.close();}
});

test('Петя — сокращённая история Codex открывается и продолжается в том же чате',async()=>{
 const sends=[],note='Показана последняя часть чата. Полная история осталась в Codex.';
 let readOnly=false;
 const {dom,doc}=setup({
  ...agentWorkspaces(),
  AgentChats:async()=>({chats:[{id:'full',title:'Другой чат'},{id:'large',title:'Длинный чат'}]}),
  AgentLoad:async(id,agent,root,chat)=>chat==='large'?[
   {kind:'question',text:'Последний запрос',historyTruncated:true,readOnly},
   {kind:'answer',text:'Продолжить?\n\n- Да\n- Нет'},
  ]:[{kind:'answer',text:'Вся история'}],
  AgentSettings:async()=>({controls:[]}),
  AgentSend:async(id,agent,root,text,chat)=>{sends.push([agent,root,text,chat]);return {chat,text:'Готово'};},
 },{'stroka.agent-visible:/one':'true','stroka.agent-chat:codex:/one':'large'});
 const q=selector=>doc.querySelector(selector);
 const open=async title=>{
  q('.agent-chats').click();await tick();
  [...doc.querySelectorAll('.agent-list button')].find(button=>button.firstElementChild.textContent===title).click();
  await tick();
 };
 try{
  await tick();await tick();
  assert.equal(q('.agent-chats b').textContent,'Длинный чат');
  assert.equal(q('.agent-history-note').textContent,note);
  assert.equal(q('.agent-question').textContent,'Последний запрос');
  assert.deepEqual(sends,[]);
  q('.agent-reply').click();await tick();
  assert.deepEqual(sends,[['codex','/one','Да','large']]);
  assert.match(q('.agent-log').textContent,/Готово/);
  assert.equal(q('.agent-history-note').textContent,note);
  await open('Другой чат');
  assert.equal(q('.agent-history-note').textContent,'');
  assert.match(q('.agent-log').textContent,/Вся история/);
  readOnly=true;
  await open('Длинный чат');
  assert.equal(q('.agent-history-note').textContent,note);
  assert.match(q('.agent-status').textContent,/Доступен просмотр истории/);
  assert.ok(q('#agents textarea').disabled);
  q('.agent-new').click();await tick();
  assert.equal(q('.agent-history-note').textContent,'');
  assert.equal(sends.length,1);
 }finally{dom.window.close();}
});

test('Петя — перезапуск не смешивает пространства при позднем ответе и не готовит новый сеанс для просмотра',async()=>{
 const calls=[];
 let complete;
 const {dom,doc}=setup({
  ...agentWorkspaces(),
  AgentChats:async(id,a,r)=>({chats:[{id:r,title:r}]}),
  AgentLoad:async(id,a,r,chat)=>{
   calls.push([a,r,chat]);
   if(r==='/one')await new Promise(done=>{complete=done;});
   return [{kind:'answer',text:'История '+chat,readOnly:r==='/two'}];
  },
  AgentSettings:async(id,a,r,chat)=>{calls.push(['настройки',chat]);return {controls:[]};},
 },{
  'stroka.active-panel':'space','stroka.agent-visible:/one':'true',
  'stroka.agent:/one':'qwen','stroka.agent-chat:qwen:/one':'/one',
  'stroka.agent:/two':'codex','stroka.agent-chat:codex:/two':'/two',
 });
 const q=selector=>doc.querySelector(selector);
 try{
  await tick();await tick();pickWorkspace(doc,'/two');await tick();
  complete();await tick();
  assert.deepEqual(calls,[['qwen','/one','/one'],['codex','/two','/two']]);
  assert.match(q('.agent-log').textContent,/История \/two/);
  assert.ok(q('#agents textarea').disabled);
  pickWorkspace(doc,'/one');await tick();
  assert.match(q('.agent-log').textContent,/История \/one/);
  assert.equal(q('.agent-select b').textContent,'Qwen Code');
  assert.deepEqual(calls.slice(2),[['настройки','/one']]);
 }finally{dom.window.close();}
});

test('Петя — перезапуск при сбое списка и удалённом чате не подставляет чужой разговор',async()=>{
 let retry=true;
 const calls=[];
 const key='stroka.agent-chat:codex:/one';
 const {dom,doc,window}=setup({
  ...agentWorkspaces(),
  AgentChats:async()=>{calls.push('список');return {chats:[{id:'другой',title:'Чужой чат'}],cursor:retry?'повтор':''};},
  AgentLoad:async()=>{calls.push('загрузка');return [];},
  AgentSettings:async(id,a,r,chat)=>{calls.push('настройки '+chat);return {controls:[]};},
 },{'stroka.agent-visible:/one':'true',[key]:'удалённый'});
 const q=selector=>doc.querySelector(selector);
 try{
  await tick();await tick();
  assert.deepEqual(calls,['список','список']);
  assert.match(q('.agent-status').textContent,/повторил страницу/);
  assert.equal(window.localStorage.getItem(key),'удалённый');
  retry=false;q('.agent-hide').click();q('#agents-toggle').click();await tick();
  assert.deepEqual(calls.slice(2),['список','настройки ']);
  assert.match(q('.agent-status').textContent,/отсутствует/);
  assert.equal(window.localStorage.getItem(key),'');
  assert.equal(q('.agent-chats b').textContent,'Новый чат');
 }finally{dom.window.close();}
});

test('Петя — ввод в Codex при первом открытии до восстановления вкладок',async()=>{
 let restore,settings;
 const {dom,doc,editor,window}=setup({
  WorkspaceEntries:async()=>[{root:'/ws',plain:true}],
  WorkspaceLast:async()=>'/ws',
  WorkspaceOpen:async root=>({root,plain:true,nodes:[]}),
  RestoreWorkspaceSession:()=>new Promise(resolve=>{restore=resolve;}),
  AgentSettings:()=>new Promise(resolve=>{settings=resolve;}),
  AgentAvailability:async()=>({codex:true}),
 });
 const q=selector=>doc.querySelector(selector);
 try{
  await tick();
  q('#agents-toggle').click();
  const input=q('#agents textarea');
  assert.equal(q('.agent-select b').textContent,'Codex');
  assert.equal(doc.activeElement,input);
  input.value='черновик';input.oninput();
  restore({documents:[{path:'/ws/file.md',text:'текст'}]});await tick();
  assert.equal(doc.activeElement,input);
  assert.equal(input.value,'черновик');
  assert.ok(q('.agent-send').disabled);
  editor.focus();
  q('.agent-composer').click();
  assert.equal(doc.activeElement,input);
  settings({controls:[]});await tick();
  assert.equal(doc.activeElement,input);
  assert.equal(q('.agent-send').disabled,false);
  editor.focus();
  q('.agent-tools').click();
  assert.equal(doc.activeElement,input);
  input.setSelectionRange(1,3);
  input.click();
  assert.equal(input.selectionStart,1);
  assert.equal(input.selectionEnd,3);
  q('.agent-add').click();
  assert.equal(q('.agent-add-menu').hidden,false);
  assert.equal(q('.agent-history').hidden,true);
  input.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  assert.equal(q('#agents').hidden,false);
 }finally{dom.window.close();}
});

test('Петя — черновик до загрузки каталога сохраняется, добровольный уход из поля не отменяется',async()=>{
 let finish,ready;
 const {dom,doc,editor}=setup({
  RestoreSession:()=>new Promise(resolve=>{finish=resolve;}),
  AgentSettings:()=>new Promise(resolve=>{ready=resolve;}),
 });
 try{
  doc.querySelector('#agents-toggle').click();
  const input=doc.querySelector('#agents textarea');
  input.value='Вопрос';input.oninput();
  finish({documents:[{path:'/ws/test.md',text:''}]});await tick();
  assert.equal(doc.activeElement,input);
  assert.equal(input.value,'Вопрос');
  editor.focus();ready({controls:[]});await tick();
  assert.equal(doc.activeElement,editor);
 }finally{dom.window.close();}
});

test('Панель агентов — отдельные диалоги, путь без содержимого, разрешение и сворачивание',async()=>{
 let emit,finish,checks=0;
 const sends=[],answers=[];
 const {dom,doc,window}=setup({
  RestoreSession:async()=>({documents:[{path:'/project/demo.md',text:'Текст не передаётся'}]}),
  AgentAvailability:async()=>{checks++;return {codex:true,qwen:true};},
  AgentSend:(...args)=>{sends.push(args);return new Promise(done=>{finish=done;});},
  AgentAnswer:async(...args)=>{answers.push(args);return true;},
  AgentReset:async()=>{},
 },{},w=>{
  const on=w.runtime.EventsOn;
  w.runtime.EventsOn=(name,cb)=>name==='agent-update'?emit=cb:on(name,cb);
 });
 const q=selector=>doc.querySelector(selector);
 await tick();await tick();
 assert.equal(checks,0);
 const toggle=q('#agents-toggle'),input=q('#agents textarea');
 assert.equal(q('#agents').hidden,true);
 toggle.click();
 assert.equal(doc.activeElement,input);
 assert.equal(q('.agent-project').textContent,'project');
 input.value='Вопрос';
 input.dispatchEvent(new window.Event('input'));
 input.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
 assert.equal(sends.length,1);
 const id=sends[0][0];
 assert.deepEqual(sends[0].slice(1),['codex','/project','Вопрос','']);
 emit({id,kind:'permission',text:'pwd',choices:[{value:'once',name:'Разрешить один раз'}],ticket:8});
 const allow=q('.agent-allow');allow.click();allow.click();
 assert.deepEqual(answers,[[id,8,'once']]);
 toggle.click();
 assert.ok(q('#agents').hidden);
 toggle.dispatchEvent(new window.MouseEvent('contextmenu',{bubbles:true}));
 q('.agents-menu button:nth-child(2)').click();
 assert.equal(q('.agent-select b').textContent,'Qwen Code');
 finish({chat:'a',text:'<img src="https://invalid.test">'});
 await tick();
 assert.equal(q('.agent-answer'),null);
 q('.agent-select').click();q('.agents-menu button').click();
 assert.match(q('.agent-answer').textContent,/img src/);
 assert.equal(q('.agent-answer img'),null);
 emit({id,kind:'text',text:'запоздалый ответ'});
 assert.doesNotMatch(q('.agent-answer').textContent,/запоздалый/);
 q('.agent-new').click();await tick();
 assert.equal(q('.agent-answer'),null);
 input.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
 assert.equal(q('#agents').hidden,true);
 dom.window.close();
});

test('Панель агентов — ручное копирование ссылки Codex и временный ключ Qwen',async()=>{
 let emit,resolve,copy;
 const calls=[];
 const {dom,doc,window}=setup({
  RestoreSession:async()=>({documents:[{path:'/ws/file.md',text:''}]}),
  AgentSettings:async(_,agent)=>({needsLogin:!calls.some(c=>c[1]===agent)}),
  AgentLogin:(...args)=>{calls.push(args);return new Promise(done=>{resolve=done;});},
  AgentAvailability:async()=>({codex:true,qwen:true}),
  AgentStop:async id=>{assert.equal(id,calls.at(-1)[0]);resolve();},
 },{},w=>{
  const on=w.runtime.EventsOn;
  w.runtime.EventsOn=(name,cb)=>name==='agent-update'?emit=cb:on(name,cb);
  w.runtime.ClipboardSetText=async url=>{copy=url;return true;};
 });
 const q=selector=>doc.querySelector(selector);
 await tick();await tick();
 doc.dispatchEvent(new window.KeyboardEvent('keydown',{key:'A',code:'KeyA',ctrlKey:true,shiftKey:true,bubbles:true}));
 await tick();assert.ok(!q('.agent-login').hidden);
 q('.agent-login').click();assert.ok(q('.agent-key').hidden);
 q('.agent-browser').click();
 assert.deepEqual(calls[0].slice(1),['codex','/ws','']);
 const url='https://auth.openai.com/oauth/authorize?fake=1';
 emit({id:calls[0][0],kind:'auth',text:url});
 assert.equal(q('.agent-link input').value,url);
 assert.equal(copy,undefined);
 q('.agent-link button').click();assert.equal(copy,url);
 resolve();await tick();
 assert.equal(q('.agent-link input').value,'');
 assert.ok(q('.agent-login').hidden);
 assert.match(q('.agent-status').textContent,/Вход выполнен/);
 q('.agent-select').click();q('.agents-menu button:nth-child(2)').click();
 await tick();assert.ok(!q('.agent-login').hidden);
 q('.agent-login').click();
 q('.agent-key input').value='fake-secret';
 q('.agent-key button').click();
 assert.deepEqual(calls[1].slice(1),['qwen','/ws','fake-secret']);
 assert.equal(q('.agent-key input').value,'');
 assert.doesNotMatch(JSON.stringify(window.localStorage),/fake-secret|auth.openai.com/);
 q('.agent-send').click();await tick();
 dom.window.close();
});

test('Панель агентов — история CLI для текущего каталога, продолжение и новый чат',async()=>{
 const sends=[],pages=[];
 const {dom,doc}=setup({
  RestoreSession:async()=>({documents:[{path:'/ws/file.md',text:''}]}),
  AgentChats:async(id,agent,root,cursor)=>{
   pages.push([agent,root,cursor]);
   return cursor?{chats:[{id:'y',title:'Давний',updated:1}]}:{chats:[{id:'x',title:'Разговор из CLI',updated:2}],cursor:'next'};
  },
  AgentLoad:async(id,agent,root,chat)=>{
   assert.deepEqual([agent,root,chat],['codex','/ws','x']);
   return [{kind:'question',text:'Просьба'},{kind:'answer',text:'Ответ из CLI'}];
  },
  AgentSend:async(id,agent,root,text,chat)=>{sends.push(chat);return {text:'Готово',chat:chat||'new'};},
  AgentAvailability:async()=>({codex:true}),
 });
 const q=selector=>doc.querySelector(selector);
 await tick();await tick();
 q('#agents-toggle').click();
 assert.deepEqual(pages,[]);
 q('.agent-chats').click();await tick();
 assert.equal(q('.agent-list button span').textContent,'Разговор из CLI');
 q('.agent-more').click();await tick();
 assert.equal(doc.querySelectorAll('.agent-list button').length,2);
 assert.deepEqual(pages,[['codex','/ws',''],['codex','/ws','next']]);
 q('.agent-list button').click();await tick();
 assert.match(q('.agent-answer').textContent,/Ответ из CLI/);
 assert.equal(q('.agent-chats b').textContent,'Разговор из CLI');
 for(const message of ['Продолжение','Новое сообщение']){
  const input=q('#agents textarea');
  input.value=message;input.oninput();q('.agent-send').click();await tick();
  q('.agent-new').click();
  assert.equal(q('.agent-answer'),null);
 }
 assert.deepEqual(sends,['x','']);
 dom.window.close();
});

test('Петя — меню чата меняет выбранную строку, отмена и ошибка сохраняют переписку',async()=>{
 for(const agent of ['opencode','deepseek','codex','qwen']){
  const calls=[],loads=[];
  let fail=true;
  const {dom,doc,window}=setup({
   RestoreSession:async()=>({documents:[{path:'/ws/test.md',text:''}]}),
   AgentChats:async()=>({canRename:true,canDelete:true,chats:[{id:'one',title:'Первый'},{id:'two',title:'Второй'}]}),
   AgentLoad:async(id,agent,root,chat)=>{loads.push(chat);return [{kind:'answer',text:'Ответ'}];},
   AgentChangeChat:async(id,...args)=>{calls.push(args);if(fail)throw Error('Клиент занят');},
   AgentSettings:async()=>({controls:[]}),
  },{'stroka.agent':agent});
  const q=selector=>doc.querySelector(selector);
  const rows=()=>[...doc.querySelectorAll('.agent-list button')];
  const menu=()=>[...doc.querySelectorAll('.agent-chat-menu button')];
  const context=i=>{
   const event=new window.MouseEvent('contextmenu',{bubbles:true,cancelable:true,button:2});
   rows()[i].firstChild.dispatchEvent(event);assert.ok(event.defaultPrevented);
   assert.deepEqual(menu().map(b=>b.textContent),['Переименовать','Удалить']);
  };
  const pick=(i,n)=>{
   context(i);
   const item=menu()[n];
   item.dispatchEvent(new window.MouseEvent('pointerdown',{bubbles:true}));
   item.click();
   assert.ok(q('.agent-chat-dialog[open]'));
  };
  try{
   await tick();
   q('#agents-toggle').click();await tick();
   const input=q('#agents textarea');
   input.value='Новый черновик';input.oninput();
   q('.agent-chats').click();await tick();
   context(1);
   menu()[0].dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
   assert.equal(menu().length,0);
   assert.equal(doc.activeElement,rows()[1]);
   pick(1,1);
   assert.equal(doc.activeElement.textContent,'Отмена');
   doc.activeElement.click();
   assert.deepEqual(calls,[]);assert.deepEqual(loads,[]);
   rows()[0].click();await tick();
   input.value='Текст';input.oninput();
   q('.agent-chats').click();await tick();
   pick(0,0);
   const name=q('.agent-chat-dialog input'),save=q('.agent-chat-dialog .primary');
   assert.equal(name.value,'Первый');
   name.value='  ';name.oninput();assert.ok(save.disabled);
   name.value='  <b>Тема</b>  ';name.oninput();save.click();save.click();
   await tick();
   assert.match(q('.agent-chat-dialog').textContent,/Клиент занят/);
   assert.equal(q('.agent-chats b').textContent,'Первый');
   assert.deepEqual(calls,[[agent,'/ws','one','rename','<b>Тема</b>']]);
   fail=false;save.click();await tick();
   assert.equal(q('.agent-chat-dialog'),null);
   assert.equal(q('.agent-chats b').textContent,'<b>Тема</b>');
   assert.equal(rows()[0].firstChild.textContent,'<b>Тема</b>');
   assert.equal(rows()[0].querySelector('b'),null);
   pick(1,1);
   q('.agent-chat-dialog .danger').click();await tick();
   assert.deepEqual(calls.at(-1),[agent,'/ws','two','delete','']);
   assert.deepEqual(loads,['one']);
   assert.equal(rows().length,1);assert.equal(input.value,'Текст');
   assert.match(q('.agent-answer').textContent,/Ответ/);
   pick(0,1);q('.agent-chat-dialog .danger').click();await tick();
   assert.equal(q('.agent-chats b').textContent,'Новый чат');
   assert.equal(q('.agent-answer'),null);
   assert.equal(doc.activeElement,input);
   assert.equal(input.value,'Новый черновик');
  }finally{dom.window.close();}
 }
});

test('Петя — меню чата учитывает возможности клиента и общую историю OpenCode и DeepSeek',async()=>{
 let deleted=false;
 const {dom,doc,window}=setup({
  RestoreSession:async()=>({documents:[{path:'/ws/test.md',text:''}]}),
  AgentChats:async()=>({canDelete:true,chats:deleted?[]:[{id:'one',title:'Тема'}]}),
  AgentChangeChat:async()=>{deleted=true;},
  AgentLoad:async()=>[{kind:'answer',text:'Ответ'}],
 },{'stroka.agent':'opencode'});
 const q=selector=>doc.querySelector(selector);
 const select=async i=>{
  q('.agent-select').click();doc.querySelectorAll('.agents-menu button')[i].click();
  q('.agent-chats').click();await tick();
 };
 try{
  await tick();q('#agents-toggle').click();q('.agent-chats').click();await tick();
  q('.agent-list button').click();await tick();
  await select(3);
  q('.agent-list button').dispatchEvent(new window.MouseEvent('contextmenu',{bubbles:true}));
  assert.equal(q('.agent-chat-menu').textContent,'Удалить');
  q('.agent-chat-menu button').click();
  q('.agent-chat-dialog .danger').click();await tick();
  await select(2);
  assert.equal(q('.agent-chats b').textContent,'Новый чат');
  assert.equal(q('.agent-list button'),null);
  assert.equal(q('.agent-answer'),null);
 }finally{dom.window.close();}
});

test('Панель агентов — булавка, положение между запусками и разные каталоги',async()=>{
 const options=root=>({RestoreSession:async()=>({documents:[{path:root+'/file.md',text:''}]})});
 const first=setup(options('/one'));
 await tick();await tick();
 const q=selector=>first.doc.querySelector(selector);
 q('#agents-toggle').click();
 q('.agent-pin').click();
 assert.ok(q('#agents').classList.contains('agent-floating'));
 const grip=q('.agent-grip');
 for(const shiftKey of [true,false]){
  grip.dispatchEvent(new first.window.KeyboardEvent('keydown',{key:'ArrowLeft',shiftKey,bubbles:true}));
 }
 const width=q('#agents').style.width,left=q('#agents').style.left;
 assert.equal(width,'354px');
 q('.agent-hide').click();
 const saved=JSON.parse(JSON.stringify(first.window.localStorage));
 first.dom.window.close();
 for(const path of ['/two','/one']){
  const {dom,doc}=setup(options(path),saved);
  await tick();await tick();
  doc.querySelector('#agents-toggle').click();
  const panel=doc.querySelector('#agents');
  assert.equal(panel.classList.contains('agent-floating'),path==='/one');
  if(path==='/one'){
   assert.equal(panel.style.left,left);
   assert.equal(panel.style.width,width);
   panel.querySelector('.agent-pin').click();
   assert.equal(panel.classList.contains('agent-floating'),false);
   assert.equal(panel.style.height,'');
  }
  dom.window.close();
 }
});

test('Панель агентов — закрытие не прерывает работу, разрешения и ответ приходят в фоне',async()=>{
 let emit,finish,request,stopped=0,allowed=0;
 const {dom,doc}=setup({
  RestoreSession:async()=>({documents:[{path:'/ws/file.md',text:''}]}),
  AgentSend:id=>{request=id;return new Promise(done=>{finish=done;});},
  AgentStop:async()=>stopped++,AgentReset:async()=>stopped++,
  AgentAnswer:async(id,ticket,ok)=>{if(id===request&&ticket===5&&ok)allowed++;return true;},
  AgentAvailability:async()=>({codex:true}),
 },{},w=>{
  const on=w.runtime.EventsOn;
  w.runtime.EventsOn=(name,cb)=>name==='agent-update'?emit=cb:on(name,cb);
 });
 const q=selector=>doc.querySelector(selector);
 await tick();await tick();
 const toggle=q('#agents-toggle');
 toggle.click();q('.agent-pin').click();
 const input=q('#agents textarea');
 input.value='Вопрос';input.oninput();q('.agent-send').click();
 q('.agent-hide').click();
 assert.equal(toggle.dataset.activity,'working');
 emit({id:request,kind:'permission',text:'pwd',choices:[{value:'once',name:'Разрешить один раз'}],ticket:5});
 assert.equal(toggle.dataset.activity,'waiting');
 assert.equal(allowed,0);
 const notice=q('.agent-notice');
 assert.ok(!notice.hidden);
 assert.match(notice.textContent,/Петя ждёт подтверждения.*Codex · ws/);
 assert.doesNotMatch(notice.textContent,/pwd/);
 doc.body.click();
 assert.ok(notice.hidden);
 assert.equal(allowed,0);
 toggle.click();
 assert.equal(q('.agent-permission').hidden,false);
 q('.agent-allow').click();
 assert.equal(allowed,1);
 q('.agent-hide').click();
 emit({id:request,kind:'text',text:'Часть'});
 finish({chat:'thread',text:'Полный ответ'});await tick();
 assert.ok(q('#agents').hidden);
 assert.equal(toggle.dataset.activity,'');
 toggle.click();
 assert.match(q('.agent-answer').textContent,/Полный ответ/);
 assert.equal(stopped,0);
 dom.window.close();
});

test('Петя выбирает значок при запуске запроса и сохраняет его в фоне и после разрешения',async()=>{
 const pending=[];
 let emit;
 const {dom,doc,window}=setup({
  RestoreSession:async()=>({documents:[{path:'/ws/file.md',text:''}]}),
  AgentSettings:async()=>({controls:[]}),
  AgentSend:id=>new Promise(done=>pending.push({id,done})),
  AgentAnswer:async()=>true,
 },{},w=>{
  const on=w.runtime.EventsOn;
  w.runtime.EventsOn=(name,cb)=>name==='agent-update'?emit=cb:on(name,cb);
  w.HTMLCanvasElement.prototype.getContext=()=>null;
 });
 try{
  const q=selector=>doc.querySelector(selector);
  const toggle=q('#agents-toggle'),input=q('#agents textarea');
  const icon=()=>q('.agent-indicator canvas').dataset.indicator;
  const select=async n=>{
   q('.agent-select').click();q('.agents-menu button:nth-child('+n+')').click();await tick();
  };
  const send=()=>{
   input.value='Вопрос';input.oninput();
   input.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Enter',ctrlKey:true,bubbles:true}));
  };
  await tick();toggle.click();await tick();
  assert.equal(icon(),undefined);
  window.Math.random=()=>0;
  send();
  assert.equal(icon(),'Кольцо');
  window.Math.random=()=>.9999;
  await select(2);
  send();
  assert.equal(icon(),'Петушок');
  send();
  assert.equal(pending.length,2);
  await select(1);
  assert.equal(icon(),'Кольцо');
  emit({id:pending[0].id,kind:'permission',ticket:1,text:'pwd',choices:[{value:'once',name:'Один раз'}]});
  assert.equal(icon(),undefined);
  q('.agent-allow').click();await tick();
  assert.equal(icon(),'Кольцо');
  toggle.click();
  assert.equal(icon(),undefined);
  // Отложенный запрос Qwen стартует, пока панель скрыта.
  window.Math.random=()=>.501;
  pending[1].done({chat:'qwen',text:'Готово'});await tick();
  assert.equal(pending.length,3);
  window.Math.random=()=>0;
  toggle.click();await tick();
  assert.equal(icon(),'Кольцо');
  await select(2);
  assert.equal(icon(),'Сфера');
  pending[0].done({chat:'codex',text:'Готово'});await tick();
  assert.equal(icon(),'Сфера');
  pending[2].done({chat:'qwen',text:'Готово'});await tick();
  assert.equal(icon(),undefined);
 }finally{dom.window.close();}
});

test('Агент Петя — выбор настроек, только явные вложения, ход и уточнение Codex',async()=>{
 let emit,finish,copy;
 const settings=[],sends=[],steers=[];
 const {dom,doc,window}=setup({
  RestoreSession:async()=>({documents:[{path:'/ws/demo.md',text:'Исходный текст'}]}),
  AgentSettings:async(...args)=>{
   settings.push(args);
   return {needsLogin:false,controls:[
    {id:'model',value:'test',options:[{value:'test',name:'Test Model'}]},
    {id:'speed',value:args[5]||'standard',options:[{value:'standard',name:'Обычная'},{value:'priority',name:'Fast'}]},
   ]};
  },
  AgentChooseFiles:async()=>['/ws/demo.md','/other/a.go','/ws/src/b.js'],
  AgentSend:(...args)=>{sends.push(args);return new Promise(done=>{finish=done;});},
  AgentSteer:async(...args)=>{steers.push(args);return steers.length>1;},
 },{},w=>{
  const on=w.runtime.EventsOn;
  w.runtime.EventsOn=(name,cb)=>name==='agent-update'?emit=cb:on(name,cb);
  w.runtime.ClipboardSetText=async text=>{copy=text;return true;};
 });
 try{
  const q=selector=>doc.querySelector('#agents '+selector);
  await tick();await tick();
  assert.equal(settings.length,0);
  doc.querySelector('#agents-toggle').click();await tick();
  const input=q('textarea'),type=text=>{input.value=text;input.oninput();};
  const enter=mods=>input.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true,...mods}));
  assert.equal(q('.agent-top .agent-brand').textContent,'Петя');
  assert.equal(q('.agent-login').hidden,true);
  assert.ok(q('.agent-usage').hidden);
  assert.equal(q('.agent-options span').textContent,'Test Model');
  assert.equal(q('[data-option=speed]').getAttribute('aria-label'),'Скорость · Обычная');
  const speed=q('[data-option=speed]');
  speed.click();doc.querySelector('.agent-choices [role=option]:last-child').click();await tick();
  assert.deepEqual(settings.at(-1).slice(1),['codex','/ws','','speed','priority']);
  assert.equal(q('[data-option=speed]').value,'priority');
  q('.agent-add').click();q('.agent-current-file').click();
  q('.agent-add').click();q('.agent-pick-files').click();await tick();
  assert.equal(doc.querySelectorAll('.agent-attachments button').length,3);
  q('.agent-attachments button:last-child').click();
  type('Привет');
  assert.equal(enter({shiftKey:true}),true);
  assert.equal(sends.length,0);
  enter();
  assert.equal(sends[0][3],'Привет\n\nФайлы для этого сообщения:\n"demo.md"\n"/other/a.go"');
  assert.ok(q('.agent-attachments').hidden);
  const phrase=q('.agent-joke').textContent;
  assert.ok(phrase);
  const hint=()=>doc.querySelector('#agents-toggle').dataset.hint;
  assert.match(hint(),/^Агент Петя .*\nВыполняется запрос$/);
  window.nativeCommand('agentName');
  doc.querySelector('#agent-name').value='Педро';
  doc.querySelector('#agent-name-dialog button[type=submit]').click();
  assert.match(hint(),/^Агент Педро .*\nВыполняется запрос$/);
  assert.equal(q('.agent-joke').dataset.host,'Педро');
  assert.equal(q('.agent-joke').textContent,phrase);
  const icon=q('.agent-indicator canvas');
  assert.equal(icon.closest('.agent-aside'),q('.agent-joke').parentElement);
  assert.equal(icon.parentElement.getAttribute('aria-hidden'),'true');
  const chosen=icon.dataset.indicator;
  assert.ok(chosen);
  type('Дополнение');enter();
  assert.equal(input.value,'Дополнение');
  assert.equal(steers.length,0);
  enter({ctrlKey:true});await tick();
  const id=sends[0][0];
  assert.deepEqual(steers,[[id,'Дополнение']]);
  assert.ok(!q('.agent-queue').hidden);
  emit({id,kind:'ready'});await tick();
  assert.equal(steers.length,2);
  assert.ok(q('.ac-steer-icon svg'));
  assert.equal(q('.ac-steer-icon').parentNode.textContent,'Дополнение');
  assert.equal(icon.dataset.indicator,chosen);
  assert.ok(q('.agent-queue').hidden);
  emit({id,kind:'usage',text:'{"used":343,"size":1000}'});
  assert.equal(q('.agent-usage span').textContent,'34%');
  assert.equal(q('.agent-usage').hidden,false);
  assert.match(q('.agent-usage').getAttribute('aria-label'),/343 из/);
  q('.agent-usage').click();
  assert.match(q('.agent-detail').textContent,/Осталось 657 токенов/);
  emit({id,kind:'usage',text:'{"used":0,"size":1000}'});
  assert.ok(q('.agent-detail').hidden&&q('.agent-usage').hidden);
  emit({id,kind:'text',text:'Сначала `код`.\n\n'});
  const op=data=>emit({id,kind:'operation',text:JSON.stringify(data)});
  op({id:'c',kind:'execute',title:'echo test',state:'inProgress'});
  op({id:'c',delta:'первая\nвторая\nтретья\n'});
  await new Promise(resolve=>window.requestAnimationFrame(resolve));
  assert.deepEqual(Array.from(doc.querySelectorAll('.ac-tail span'),row=>row.textContent),['вторая','третья']);
  op({id:'c',state:'completed',output:'test\n<img src=x>',exitCode:0});
  op({id:'worker',kind:'subagent',agent:'Developer',model:'test',state:'started'});
  op({id:'worker',state:'completed',output:'Проверено'});
  op({id:'file',kind:'edit',state:'completed',files:[{path:'app.js',action:'update',patch:'@@ -1 +1 @@\n-const x = 1\n+const x = 2'}]});
  op({id:'other',kind:'edit',files:[{path:'main.go',action:'compare',before:'a\nb',after:'a\nc\nd'}]});
  finish({chat:'a',text:'Сначала `код`.\n\n```js\nconst a = 1;\n```'});await tick();
  assert.equal(q('.agent-joke').textContent,'');
  assert.match(hint(),/^Агент Педро [^\n]+$/);
  assert.equal(icon.dataset.indicator,undefined);
  assert.equal(doc.querySelectorAll('.ac-detail').length,4);
  assert.equal(q('.ac-agent .ac-role').textContent,'Готово');
  assert.equal(q('.ac-file .ac-added').textContent,'+1');
  assert.equal(q('.ac-file .ac-removed').textContent,'−1');
  assert.equal(doc.querySelectorAll('.ac-file .ac-added')[1].textContent,'+2');
  q('.ac-detail summary').click();q('.ac-file summary').click();await tick();await tick();
  assert.match(q('.ac-detail .ac-body').textContent,/test\n<img src=x>/);
  assert.equal(q('.agent-answer img'),null);
  assert.match(q('.ac-file .git-patch-line.added').textContent,/const x = 2/);
  assert.ok(q('.ac-text .tok-keyword'));
  q('.ac-text .ac-copy').click();assert.equal(copy,'const a = 1;');
  q('.agent-new').click();await tick();
  assert.ok(q('.agent-usage').hidden);
  assert.equal(q('.ac-detail'),null);
 }finally{dom.window.close();}
});

test('Петя — откреплённая панель использует только актуальный снимок кода',async()=>{
 const {dom,doc,window}=setup();
 try{
  await tick();
  // В jsdom нет ни разметки, ни декодера SVG. Задерживаем готовность
  // изображения, чтобы сменить документ во время подготовки полосы.
  const q=s=>doc.querySelector(s),images=[];
  const until=async condition=>{
   for(let i=0;i<100&&!condition();i++)await new Promise(r=>setTimeout(r,20));
   assert.ok(condition());
  };
  window.Image=class{
   decode(){return new Promise(done=>images.push({src:decodeURIComponent(this.src),done}));}
  };
  let draws=0,alpha=255;
  window.HTMLCanvasElement.prototype.getContext=()=>({
   drawImage(){draws++;},getImageData(){return {data:[0,0,0,alpha]};},
  });
  const panel=q('#agents'),log=q('.agent-log'),host=q('.text-editor');
  host.innerHTML='<div class="se-viewport"><div class="se-document"><div class="se-row" style="padding-left:12px"><span class="tok-string"></span></div></div></div>';
  const viewport=q('.se-viewport'),token=q('.tok-string');
  Object.defineProperties(viewport,{clientWidth:{value:640},clientHeight:{value:480}});
  for(const node of [panel,viewport,token.parentNode]){
   node.getBoundingClientRect=()=>({top:0,bottom:400,left:0,right:500});
  }
  const scroll=()=>log.dispatchEvent(new window.Event('scroll'));
  token.textContent='<img src="test"> & код';
  panel.hidden=false;panel.classList.add('agent-floating');
  await until(()=>images.length===1);
  assert.match(images[0].src,/&lt;img src="test"&gt; &amp; код/);
  assert.doesNotMatch(images[0].src,/<img/);
  token.textContent='обновлено';await tick();
  images[0].done();await tick();
  assert.equal(draws,0);
  assert.equal(q('.agent-snapshot'),null);
  await until(()=>images.length===2);
  assert.match(images[1].src,/обновлено/);
  images[1].done();await tick();
  const snapshot=q('.agent-snapshot');
  assert.equal(snapshot.getAttribute('aria-hidden'),'true');
  scroll();assert.equal(q('.agent-frozen'),snapshot);
  await until(()=>!q('.agent-frozen'));
  scroll();assert.equal(q('.agent-frozen'),snapshot);
  assert.equal(draws,1);
  doc.documentElement.dataset.theme='ivory';await tick();
  assert.equal(snapshot.width,0);assert.ok(!snapshot.isConnected);
  // Декодер может вернуть пустое изображение вместо текста.
  alpha=0;
  await until(()=>images.length===3);
  images[2].done();await tick();scroll();
  assert.equal(q('.agent-snapshot'),null);
  panel.classList.remove('agent-floating');await tick();
  assert.equal(token.textContent,'обновлено');
 }finally{dom.window.close();}
});

test('Петя — длинная лента, раскрытая команда, поток во время чтения истории и смена чата',async()=>{
 let emit,id,finish,fail;
 const lines=Array.from({length:240},(_,i)=>({kind:i%2?'answer':'question',text:'Строка '+i}));
 const op={at:0,id:'cmd',kind:'execute',title:'echo test',output:'test',state:'completed'};
 Object.assign(lines[1],{finished:true,ops:new Map([[op.id,op]])});
 const {dom,doc,window}=setup({
  RestoreSession:async()=>({documents:[{path:'/ws/demo.md',text:''}]}),
  AgentSettings:async()=>({controls:[]}),
  AgentChats:async()=>({chats:[{id:'one',title:'Чат'}]}),
  AgentLoad:async()=>lines,
  AgentSend:key=>new Promise((resolve,reject)=>{id=key;finish=resolve;fail=reject;}),
 },{},w=>{
  const on=w.runtime.EventsOn;
  w.runtime.EventsOn=(name,cb)=>name==='agent-update'?emit=cb:on(name,cb);
 });
 try{
  const q=selector=>doc.querySelector(selector);
  await tick();q('#agents-toggle').click();await tick();
  const log=q('.agent-log'),input=q('#agents textarea');
  // В jsdom нет разметки. Короткие сообщения в середине переписки
  // занимают 60 пикселей, остальные 130. Высоту пустых страниц задаёт лента.
  const height=node=>{
   if(!node.matches('.agent-page'))return 130;
   return parseFloat(node.style.height)||node.childElementCount*(/Строка 1\d\d/.test(node.textContent)?60:130);
  };
  const sum=nodes=>nodes.reduce((total,node)=>total+height(node),0);
  const margin=()=>parseFloat(log.firstElementChild?.style.marginTop)||0;
  const rect=window.HTMLElement.prototype.getBoundingClientRect;
  window.HTMLElement.prototype.getBoundingClientRect=function(){
   if(this===log)return {top:0,bottom:400,height:400};
   if(this.parentNode!==log)return rect.call(this);
   const siblings=[...log.children];
   const top=margin()+sum(siblings.slice(0,siblings.indexOf(this)))-log.scrollTop;
   return {top,bottom:top+height(this),height:height(this)};
  };
  let y=0;
  Object.defineProperties(log,{
   clientHeight:{value:400},scrollHeight:{get:()=>margin()+sum([...log.children])},
   scrollTop:{get:()=>y,set:v=>{y=Math.max(0,Math.min(v,log.scrollHeight-400));}},
  });
  const scroll=v=>{log.scrollTop=v;log.dispatchEvent(new window.Event('scroll'));};
  const send=text=>{input.value=text;input.oninput();q('.agent-send').click();};
  q('.agent-chats').click();await tick();q('.agent-list button').click();await tick();
  assert.equal(y,log.scrollHeight-400);
  assert.match(log.lastElementChild.textContent,/Строка 239/);
  assert.ok(log.querySelectorAll('.agent-answer').length<24);
  const before=log.scrollHeight-y;
  scroll(y-850);
  assert.equal(log.scrollHeight-y,before+850);
  // Пока движется колесо, запись в scrollTop оборвала бы плавный ход.
  // После остановки координаты меняются, видимое сообщение остаётся.
  const wheel=()=>{
   const next=y-1040;
   log.dispatchEvent(new window.WheelEvent('wheel',{deltaY:-1040}));
   scroll(next);
   assert.equal(y,next);
   assert.ok(margin()<0);
  };
  wheel();wheel();
  const distance=before+850+2*1040;
  assert.equal(log.scrollHeight-y,distance);
  await new Promise(resolve=>setTimeout(resolve,300));
  assert.equal(margin(),0);
  assert.equal(log.scrollHeight-y,distance);
  wheel();
  scroll(0);
  assert.equal(margin(),0);
  assert.equal(q('.agent-question').textContent,'Строка 0');
  q('.ac-detail summary').click();await tick();
  assert.ok(q('.ac-detail[open]'));
  scroll(log.scrollHeight);
  assert.equal(q('.ac-detail'),null);
  send('Продолжай');
  scroll(0);
  assert.match(q('.ac-detail[open] .ac-body').textContent,/test/);
  emit({id,kind:'text',text:'Часть'});
  assert.match(log.lastElementChild.textContent,/Часть/);
  finish({chat:'one',text:'Конец'});await tick();
  assert.equal(y,0);
  scroll(log.scrollHeight);
  assert.match(log.lastElementChild.textContent,/Конец/);
  send('Повтор');fail(Error('Нет связи'));await tick();
  assert.equal(input.value,'Повтор');
  assert.match(log.lastElementChild.textContent,/Конец/);
  // Отступ в обратную сторону сбрасывается при переключении в ходе жеста.
  scroll(14000);
  log.dispatchEvent(new window.WheelEvent('wheel',{deltaY:-600}));
  scroll(y-600);
  assert.ok(margin()>0);
  q('.agent-new').click();await tick();scroll(0);
  assert.ok(q('.agent-intro'));
  assert.equal(q('.agent-page'),null);
  // Переписка разрастается и без загрузки истории через AgentLoad.
  for(let i=0;i<16;i++){
   send('Вопрос '+i);
   finish({chat:'two',text:'Ответ '+i});await tick();
  }
  assert.ok(log.querySelectorAll('.agent-question').length<16);
  assert.match(log.lastElementChild.textContent,/Ответ 15/);
  scroll(0);
  assert.equal(q('.agent-question').textContent,'Вопрос 0');
  assert.equal(log.textContent.includes('Строка 0'),false);
 }finally{dom.window.close();}
});

test('Петя — поток ответа прокручивается раз за кадр и не возвращает читателя из истории',async()=>{
 let emit,id,finish;
 const {dom,doc,window}=setup({
  RestoreSession:async()=>({documents:[{path:'/ws/demo.md',text:''}]}),
  AgentSettings:async()=>({controls:[]}),
  AgentSend:key=>new Promise(resolve=>{id=key;finish=resolve;}),
 },{},w=>{
  const on=w.runtime.EventsOn;
  w.runtime.EventsOn=(name,cb)=>name==='agent-update'?emit=cb:on(name,cb);
 });
 try{
  const q=selector=>doc.querySelector(selector);
  const frame=()=>new Promise(resolve=>window.requestAnimationFrame(resolve));
  await tick();await tick();
  const toggle=q('#agents-toggle');
  toggle.click();await tick();
  const input=q('#agents textarea'),log=q('.agent-log');
  input.value='Начни';input.oninput();q('.agent-send').click();
  const text=()=>log.lastElementChild?.lastElementChild?.textContent||'';
  const stream=value=>emit({id,kind:'text',text:value});
  const height=()=>300+text().length;
  let y=180,reads=0,writes=0;
  Object.defineProperties(log,{
   scrollHeight:{get(){reads++;return height();}},
   clientHeight:{value:120},
   scrollTop:{get:()=>y,set(value){writes++;y=Math.min(value,height()-120);}},
  });
  stream('А');
  assert.equal(text(),'А');
  reads=writes=0;
  for(let i=0;i<120;i++)stream('я');
  await frame();
  assert.equal(text(),'А'+'я'.repeat(120));
  assert.equal(y,height()-120);
  assert.ok(reads<=2,'измерений scrollHeight за кадр: '+reads);
  assert.equal(writes,1);
  stream(' до ');
  emit({id,kind:'operation',text:JSON.stringify({id:'c',kind:'execute',title:'pwd',state:'completed'})});
  stream(' после');
  y=0;
  await frame();
  assert.match(text(),/до.*pwd.*после/s);
  assert.equal(y,0);
  stream('пауза');
  toggle.click();toggle.click();
  stream('продолжение');
  await frame();
  assert.match(text(),/послепаузапродолжение$/);
  stream('незаконченный текст');
  finish({chat:'thread',text:'Итог'});await tick();await frame();
  assert.match(text(),/Итог/);
  assert.doesNotMatch(text(),/незаконченный текст/);
 }finally{dom.window.close();}
});

test('Петя — таблицы Markdown в ответе по частям и в истории чата',async()=>{
 let emit,id,finish;
 const text='Оценка\n\n| Этап | Трудозатраты |\n|---|---:|\n| Весь интерфейс | 5–8 дней |\n| **Итого** | **14–24 рабочих дня** |\n\nПосле таблицы';
 const history='Файл | Описание | Ссылка\n:--- | :---: | ---:\n`a\\|b` | <img src=x> | [Сайт](https://example.test)\n\n```md\n'+text+'\n```';
 const {dom,doc}=setup({
  RestoreSession:async()=>({documents:[{path:'/ws/demo.md',text:''}]}),
  AgentSettings:async()=>({controls:[]}),
  AgentSend:key=>new Promise(resolve=>{id=key;finish=resolve;}),
  AgentChats:async()=>({chats:[{id:'old',title:'Прошлый чат',updated:1}]}),
  AgentLoad:async()=>[{kind:'question',text},{kind:'answer',text:history}],
 },{},w=>{
  const on=w.runtime.EventsOn;
  w.runtime.EventsOn=(name,cb)=>name==='agent-update'?emit=cb:on(name,cb);
 });
 try{
  const q=selector=>doc.querySelector(selector);
  await tick();await tick();
  q('#agents-toggle').click();await tick();
  const input=q('#agents textarea');
  input.value='Оцени работу';input.oninput();q('.agent-send').click();
  const cut=text.indexOf('---:')+1;
  for(const chunk of [text.slice(0,cut),text.slice(cut)])emit({id,kind:'text',text:chunk});
  finish({chat:'new',text});await tick();
  const table=q('.agent-answer .table-scroll table');
  assert.ok(table);
  assert.equal(table.parentNode.tabIndex,0);
  assert.deepEqual([...table.tHead.rows[0].cells].map(c=>c.textContent),['Этап','Трудозатраты']);
  assert.equal(table.tHead.rows[0].cells[1].style.textAlign,'right');
  assert.equal(table.tBodies[0].rows.length,2);
  assert.equal(table.rows[2].cells[1].style.textAlign,'right');
  assert.deepEqual([...table.querySelectorAll('strong')].map(c=>c.textContent),['Итого','14–24 рабочих дня']);
  assert.equal(table.parentNode.previousElementSibling.textContent,'Оценка');
  assert.equal(table.parentNode.nextElementSibling.textContent,'После таблицы');
  q('.agent-chats').click();await tick();
  q('.agent-list button').click();await tick();
  assert.equal(q('.agent-question').textContent,text);
  assert.equal(doc.querySelectorAll('.agent-answer table').length,1);
  assert.equal(q('.agent-answer td code').textContent,'a|b');
  assert.equal(q('.agent-answer td:nth-child(2)').style.textAlign,'center');
  assert.equal(q('.agent-answer td:nth-child(2)').textContent,'<img src=x>');
  assert.equal(q('.agent-answer img'),null);
  assert.equal(q('.agent-answer td .ac-link').textContent,'Сайт');
  assert.equal(q('.agent-answer pre').textContent,text);
 }finally{dom.window.close();}
});

test('Петя — блоки Markdown всех клиентов, локальные схемы и отмена при смене чата',async()=>{
 const clients=[],diagrams=[],workers=[];
 const text=[
  '## План','> **Этапы**\n>\n> 3. Сборка\n>    - [x] Linux\n>    - [ ] Windows',
  '---','| A | B |\n|---|---|\n| 1 | 2 |','~~~mermaid\ngraph LR\nA-->B\n~~~',
  '~~~puml\n@startuml\nA -> B\n@enduml\n~~~','~~~dot\ngraph G {}\n~~~',
 ].join('\n\n');
 const {dom,doc}=setup({
  RestoreSession:async()=>({documents:[{path:'/ws/demo.md',text:''}]}),
  AgentSettings:async()=>({controls:[]}),
  AgentSend:async(id,agent)=>{clients.push(agent);return {chat:'test',text};},
  RenderPlantUML:async source=>{diagrams.push(source);return 'data:image/svg+xml;base64,PHN2Zy8+';},
 },{},w=>{
  w.fetch=async()=>({ok:true,arrayBuffer:async()=>new ArrayBuffer(1)});
  w.URL.createObjectURL=()=>'blob:engine';w.URL.revokeObjectURL=()=>{};
  w.HTMLImageElement.prototype.decode=async()=>{};
  w.Worker=class{
   postMessage(job){this.source=job.source;workers.push(this);}
   terminate(){this.stopped=true;}
  };
 });
 try{
  const q=selector=>doc.querySelector(selector);
  await tick();await tick();q('#agents-toggle').click();
  for(let n=1;n<=4;n++){
   q('.agent-select').click();q('.agents-menu button:nth-child('+n+')').click();await tick();
   const input=q('#agents textarea');
   input.value='Покажи план';input.oninput();q('.agent-send').click();await tick();
   assert.equal(q('.ac-text h2').textContent,'План');
   assert.equal(q('.ac-text blockquote ol').start,3);
   const tasks=[...doc.querySelectorAll('.ac-text ol ul input:disabled')];
   assert.deepEqual(tasks.map(t=>t.checked),[true,false]);
   assert.ok(q('.ac-text hr'));
   assert.equal(q('.ac-text td').textContent,'1');
   assert.equal(q('.ac-snippet:not([data-diagram]) pre').textContent,'graph G {}');
   await new Promise(resolve=>setTimeout(resolve,240));
   assert.equal(diagrams[n-1],'@startuml\nA -> B\n@enduml');
   assert.equal(workers[n-1].source,'graph LR\nA-->B');
   const plant=q('[data-diagram=puml]');
   assert.ok(plant.querySelector('img'));
   plant.querySelector('.ac-source').click();
   assert.ok(!plant.querySelector('pre').hidden);
   assert.equal(plant.querySelector('pre').textContent,diagrams[n-1]);
   if(n===4)q('.agent-hide').click();
   await tick();
   workers[n-1].onmessage({data:{error:'<img src=x>'}});
   if(n===4){
    assert.ok(workers[n-1].stopped);
    assert.equal(q('.agent-answer'),null);
   }else{
    assert.match(q('.mermaid-error').textContent,/<img src=x>/);
    assert.equal(q('[data-diagram=mmd] img'),null);
    assert.ok(!q('[data-diagram=mmd] pre').hidden);
   }
  }
  assert.deepEqual(clients,['codex','qwen','opencode','deepseek']);
 }finally{dom.window.close();}
});

test('Петя — путь в раскрытой карточке открывает файл один раз и сохраняет правки вкладки',async()=>{
 let emit;
 const reads=[],files=['./docs/новый #1.md','/ws/start.md','нет.md','https://example.test/x','main.go'];
 const {dom,doc,editor,window}=setup({
  WorkspaceLast:async()=>'/ws',
  WorkspaceOpen:async root=>({root,plain:true,nodes:[]}),
  RestoreWorkspaceSession:async()=>({documents:[{path:'/ws/start.md',text:'Исходный'}]}),
  WorkspaceOpenFile:async rel=>{
   reads.push(rel);
   if(rel==='нет.md')throw Error('Файл недоступен');
   return {path:'/ws/'+rel,text:'На диске'};
  },
  AgentSettings:async()=>({controls:[]}),
  AgentSend:async id=>{
   emit({id,kind:'operation',text:JSON.stringify({id:'1',kind:'edit',state:'completed',
    files:files.map(path=>({path,action:'add',patch:'данные'}))})});
   return {chat:'c',text:'Готово'};
  },
 },{},w=>{
  const on=w.runtime.EventsOn;
  w.runtime.EventsOn=(name,cb)=>name==='agent-update'?emit=cb:on(name,cb);
 });
 try{
  const q=selector=>doc.querySelector(selector);
  await tick();await tick();q('#agents-toggle').click();await tick();
  const input=q('#agents textarea');
  input.value='Обнови';input.oninput();q('.agent-send').click();await tick();
  const cards=[...doc.querySelectorAll('.ac-file')];
  assert.equal(cards[4].querySelector('summary svg text').textContent,'GO');
  for(const card of cards)card.querySelector('summary').click();
  await tick();
  assert.deepEqual(reads,[]);
  const go=async n=>{cards[n].querySelector('.ac-open-file').click();await tick();};
  await go(0);
  assert.equal(editor.value,'На диске');
  editor.value='Мои правки';editor.dispatchEvent(new window.Event('input'));
  await go(1);assert.equal(editor.value,'Исходный');
  await go(0);assert.equal(editor.value,'Мои правки');
  assert.equal(doc.querySelectorAll('#tabs [role=tab]').length,2);
  assert.equal(cards[0].open,true);
  await go(2);assert.match(q('.agent-status').textContent,/Файл недоступен/);
  await go(3);assert.match(q('.agent-status').textContent,/Некорректный путь/);
  assert.deepEqual(reads,['docs/новый #1.md','нет.md']);
  assert.equal(editor.value,'Мои правки');
 }finally{dom.window.close();}
});

test('Агент Петя — объединяются только соседние успешные чтения, раскрытие и ошибки сохраняются',async()=>{
 let emit,id,finish;
 const {dom,doc,window}=setup({
  RestoreSession:async()=>({documents:[{path:'/ws/demo.md',text:''}]}),
  AgentSettings:async()=>({controls:[]}),
  AgentSend:key=>new Promise(resolve=>{id=key;finish=resolve;}),
 },{},w=>{
  const on=w.runtime.EventsOn;
  w.runtime.EventsOn=(name,cb)=>name==='agent-update'?emit=cb:on(name,cb);
 });
 try{
  const q=selector=>doc.querySelector(selector);
  const frame=()=>new Promise(resolve=>window.requestAnimationFrame(resolve));
  const op=data=>emit({id,kind:'operation',text:JSON.stringify(data)});
  await tick();await tick();
  q('#agents-toggle').click();await tick();
  const input=q('#agents textarea');
  input.value='Просмотри файлы';input.oninput();q('.agent-send').click();
  op({id:'a',kind:'read',title:'a.md',state:'completed',duration:1100,output:'А'});
  op({id:'b',kind:'execute',title:'cat b.md',state:'completed',fileRead:true,duration:1000});
  op({id:'c',kind:'tool',title:'ReadFile: c.md',state:'in_progress'});
  await frame();
  assert.equal(q('.ac-reads').open,false);
  assert.equal(q('.ac-reads .ac-name').textContent,'Чтение файлов · 2');
  assert.equal(q('.ac-reads .ac-duration').textContent,'1 с');
  assert.ok(q('.ac-reads + .ac-detail .ac-state.running'));
  q('.ac-reads summary').click();await tick();
  q('.ac-reads .ac-group summary').click();await tick();
  assert.match(q('.ac-reads .ac-group .ac-body').textContent,/А/);
  op({id:'c',state:'completed'});
  op({id:'d',kind:'read',title:'d.md',state:'failed'});
  op({id:'e',kind:'read',title:'e.md',state:'completed'});
  emit({id,kind:'text',text:'Следующий раздел'});
  op({id:'f',kind:'read',title:'f.md',state:'completed'});
  finish({chat:'a',text:'Следующий раздел'});await tick();
  assert.equal(doc.querySelectorAll('.ac-reads').length,1);
  assert.equal(q('.ac-reads[open] .ac-name').textContent,'Чтение файлов · 3');
  assert.ok(q('.ac-reads .ac-group .ac-detail[open]'));
  assert.equal(doc.querySelectorAll('.ac-reads .ac-group>.ac-detail').length,3);
  assert.ok(q('.ac-reads + .ac-detail .ac-state.error'));
  assert.equal(doc.querySelectorAll('.agent-answer>div>.ac-group>.ac-detail').length,4);
  assert.equal(q('.ac-state.running'),null);
 }finally{dom.window.close();}
});

test('Агент Петя — очередь ACP последовательно продолжает тот же чат в фоне',async()=>{
 const sends=[];
 let finish;
 const {dom,doc,window}=setup({
  RestoreSession:async()=>({documents:[{path:'/ws/demo.md',text:''}]}),
  AgentSettings:async()=>({needsLogin:false,controls:[]}),
  AgentSend:(...args)=>{sends.push(args);return new Promise(done=>{finish=done;});},
 });
 try{
  const q=selector=>doc.querySelector(selector);
  await tick();await tick();
  q('#agents-toggle').click();await tick();
  for(const n of [3,2]){
   q('.agent-select').click();q('.agents-menu button:nth-child('+n+')').click();await tick();
   assert.ok(q('.agent-login').hidden);
  }
  const input=q('#agents textarea');
  for(const text of ['один','два','три']){
   input.value=text;input.oninput();
   input.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Enter',ctrlKey:true,bubbles:true}));
  }
  assert.equal(sends.length,1);
  assert.equal(doc.querySelectorAll('.agent-queue button').length,2);
  q('.agent-hide').click();
  assert.equal(q('.agent-joke').textContent,'');
  for(const text of ['1','2','3']){
   finish({chat:'session',text});await tick();
  }
  assert.deepEqual(sends.map(args=>args.slice(1)),[['qwen','/ws','один',''],['qwen','/ws','два','session'],['qwen','/ws','три','session']]);
  q('#agents-toggle').click();await tick();
  assert.equal(doc.querySelectorAll('.agent-answer').length,3);
 }finally{dom.window.close();}
});

test('Петя — после остановки замечание с изображением уходит один раз в тот же чат',async()=>{
 for(const [agent,action,first] of [['opencode','click',false],['opencode','Enter',true],['qwen','Ctrl+Enter',false],['deepseek','Enter',false],['codex','Ctrl+Enter',true]]){
  const calls=[];
  let emit,stop;
  const {dom,doc,window}=setup({
   RestoreSession:async()=>({documents:[{path:'/ws/demo.md',text:''}]}),
   AgentChooseFiles:async()=>['/ws/снимок.png'],
   AgentSend:(id,name,root,text,chat)=>{
    calls.push([name,root,text,chat]);
    if(text==='Вопрос'){
     if(first)emit({id,kind:'session',text:'chat'});
     else emit({id,kind:'text',text:'Начало ответа'});
     return new Promise((resolve,reject)=>{stop=()=>reject(Error('context canceled'));});
    }
    return Promise.resolve({chat:'chat',text:'Получено'});
   },
   AgentStop:async()=>stop(),
  },{'stroka.agent':agent},w=>{
   const on=w.runtime.EventsOn;
   w.runtime.EventsOn=(name,cb)=>name==='agent-update'?emit=cb:on(name,cb);
  });
  try{
   const q=selector=>doc.querySelector(selector);
   await tick();await tick();q('#agents-toggle').click();await tick();
   const input=q('#agents textarea'),send=q('.agent-send');
   const type=text=>{input.value=text;input.oninput();};
   const enter=ctrlKey=>input.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Enter',ctrlKey,bubbles:true}));
   if(!first){type('Привет');enter(false);await tick();}
   type('Вопрос');enter(false);
   q('.agent-add').click();q('.agent-pick-files').click();await tick();
   type('Замечание');enter(true);
   const count=calls.length;
   send.click();await tick();
   assert.equal(calls.length,count);
   assert.match(q('.agent-queue').textContent,/Отложено · Замечание/);
   q('.agent-queue button').click();
   assert.equal(input.value,'Замечание');
   assert.match(q('.agent-attachments').textContent,/снимок.png/);
   if(action==='click')send.click();else enter(action==='Ctrl+Enter');
   await tick();
   assert.deepEqual(calls.slice(count),[[agent,'/ws','Замечание\n\nФайлы для этого сообщения:\n"снимок.png"','chat']]);
   assert.ok(q('.agent-queue').hidden&&q('.agent-attachments').hidden);
   assert.equal(input.value,'');
   assert.equal(doc.querySelectorAll('.agent-question').length,count+1);
  }finally{dom.window.close();}
 }
});

test('Петя — если после остановки чат недоступен, сохраняет черновик с вложением',async()=>{
 let stop;
 const calls=[];
 const {dom,doc,window}=setup({
  RestoreSession:async()=>({documents:[{path:'/ws/demo.md',text:''}]}),
  AgentChooseFiles:async()=>['/tmp/кадр.png'],
  AgentSend:async(id,agent,root,text,chat)=>{
   calls.push([text,chat]);
   if(calls.length===2)return new Promise((resolve,reject)=>{stop=()=>reject(Error('context canceled'));});
   if(calls.length===3)throw Error('Чат не найден в истории этого пространства');
   return {chat:'old',text:'Ответ'};
  },
  AgentStop:async()=>stop(),
 },{'stroka.agent':'opencode'});
 try{
  const q=selector=>doc.querySelector(selector);
  await tick();await tick();q('#agents-toggle').click();await tick();
  const input=q('#agents textarea'),send=q('.agent-send');
  for(const text of ['Привет','Вопрос','Замечание']){
   input.value=text;input.oninput();
   if(text==='Замечание'){q('.agent-add').click();q('.agent-pick-files').click();await tick();}
   input.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Enter',ctrlKey:true,bubbles:true}));
   await tick();
  }
  send.click();await tick();
  q('.agent-queue button').click();send.click();await tick();
  assert.match(q('.agent-status').textContent,/Чат не найден/);
  assert.equal(input.value,'Замечание');
  assert.match(q('.agent-attachments').textContent,/кадр.png/);
  assert.equal(calls.length,3);
  send.click();await tick();
  assert.deepEqual(calls.map(call=>call[1]),['','old','old','old']);
  assert.deepEqual(calls[3],calls[2]);
  assert.equal(doc.querySelectorAll('.agent-sent-files').length,1);
 }finally{dom.window.close();}
});

test('Петя — координаты внешнего файла при 144 DPI и переход через границу поля',async()=>{
 let drop;
 const files=[];
 const {dom,doc,window}=setup({
  RestoreSession:async()=>({documents:[{path:'/ws/a.md',text:''}]}),
  AgentFiles:async paths=>{files.push(...paths);return paths;},
 },{},w=>{w.runtime.OnFileDrop=(cb,useTarget)=>{drop=useTarget?()=>{}:cb;};});
 try{
  await tick();
  const panel=doc.querySelector('#agents'),log=panel.querySelector('.agent-log'),input=panel.querySelector('textarea');
  doc.querySelector('#agents-toggle').click();await tick();
  Object.defineProperty(window.navigator,'platform',{value:'Linux x86_64',configurable:true});
  Object.assign(window,{innerWidth:2560,outerWidth:3840,devicePixelRatio:1});
  doc.elementFromPoint=(x,y)=>x>=2200&&x<2560&&y>=1230&&y<1280?input:null;
  // Координаты GTK, зафиксированные на экране 3840×2160 с Xft.dpi=144.
  drop(3550,1889,['/ws/screen.png']);
  drop(2366,1259,['/ws/miss.png']);
  await tick();
  assert.deepEqual(files,['/ws/screen.png']);
  // WebView2 сообщает CSS-координаты даже при различии ширины окна и документа.
  Object.defineProperty(window.navigator,'platform',{value:'Win32'});
  drop(2366,1259,['C:/Images/file.png']);await tick();
  assert.deepEqual(files,['/ws/screen.png','C:/Images/file.png']);
  function drag(target,type){
   const event=new window.Event(type,{bubbles:true,cancelable:true});
   event.dataTransfer={types:['text/uri-list']};
   target.dispatchEvent(event);
  }
  const highlighted=()=>panel.classList.contains('agent-dropping');
  drag(log,'dragenter');
  drag(log,'dragleave');
  assert.ok(highlighted(),'Уход с дочернего элемента не гасит рамку сразу');
  drag(input,'dragenter');
  drag(log,'dragenter');
  drag(input,'dragleave');
  await new Promise(resolve=>setTimeout(resolve,110));
  assert.ok(highlighted(),'Переход между дочерними элементами в любом порядке');
  drag(log,'dragleave');
  await new Promise(resolve=>setTimeout(resolve,110));
  assert.ok(!highlighted(),'Уход из окна без drop');
  drag(input,'dragenter');
  drag(doc.body,'dragover');
  assert.ok(!highlighted(),'Уход с панели в редактор');
 }finally{dom.window.close();}
});

test('Петя — перенос из Dolphin не открывает файл поверх окна и не вставляет URI',async()=>{
 let drop;
 const calls=[];
 const {dom,doc,window}=setup({
  RestoreSession:async()=>({documents:[{path:'/ws/a.md',text:'Исходный текст'}]}),
  AgentFiles:async(paths,paste)=>{calls.push([paths,paste]);return paths;},
 },{},w=>{w.runtime.OnFileDrop=(cb,target)=>{assert.equal(target,false);drop=cb;};});
 try{
  await tick();
  const q=selector=>doc.querySelector(selector);
  const panel=q('#agents'),input=q('#agents textarea');
  doc.elementFromPoint=()=>input;
  const dolphin=['text/uri-list','text/html'];
  function drag(target,type,types=dolphin){
   const event=new window.Event(type,{bubbles:true,cancelable:true});
   event.dataTransfer={types,files:[],dropEffect:'none',getData:()=>'file:///outside/other.png'};
   target.dispatchEvent(event);
   return event;
  }
  const toggle=q('#agents-toggle');
  let received=0;
  window.addEventListener('drop',()=>received++);
  // Даже если панель закрыта или элемент остановил всплытие, навигации быть не должно.
  toggle.addEventListener('drop',e=>e.stopPropagation());
  for(const type of ['dragenter','dragover','drop'])assert.ok(drag(toggle,type).defaultPrevented,type);
  drop(0,0,['/outside/hidden.png']);
  toggle.click();await tick();
  input.value='черновик';input.oninput();
  for(const target of [input,q('.agent-log')]){
   for(const types of [dolphin,['Files'],['text/uri-list']]){
    const over=drag(target,'dragover',types);
    assert.ok(over.defaultPrevented);
    assert.equal(over.dataTransfer.dropEffect,'copy');
    assert.ok(panel.classList.contains('agent-dropping'));
    assert.ok(drag(target,'drop',types).defaultPrevented);
    assert.ok(!panel.classList.contains('agent-dropping'));
   }
  }
  assert.equal(received,6,'События drop должны доходить до обработчика Wails');
  assert.equal(calls.length,0);
  assert.ok(!drag(input,'drop',['text/plain']).defaultPrevented);
  const paths=['/outside/Снимок #1.png'];
  drop(10,10,paths);await tick();
  assert.equal(calls.length,1);
  assert.deepEqual(calls[0][0],paths);
  assert.equal(calls[0][1],false);
  assert.equal(doc.querySelectorAll('.agent-attachments button').length,1);
  assert.match(q('.agent-attachments button').textContent,/Снимок #1\.png/);
  assert.equal(input.value,'черновик');
 }finally{dom.window.close();}
});

test('Агент Петя — дерево и ОС, вставка файла и текста, ссылки и загрузка',async()=>{
 const node={name:'Мой файл #1.go',path:'Мой файл #1.go'};
 const sends=[],downloads=[],urls=[];
 let drop,files=['/outside/2.md'],copied,emit;
 const {dom,doc,window}=setup({
  WorkspaceList:async()=>['/root'],WorkspaceLast:async()=>'/root',
  WorkspaceOpen:async root=>({root,plain:true,nodes:[node]}),
  AgentFiles:async(paths,paste)=>paste?files:paths,
  AgentSaveFile:async(...args)=>{downloads.push(args);return true;},
  AgentSend:async(...args)=>{
   sends.push(args);
   emit({id:args[0],kind:'operation',text:JSON.stringify({id:'f',kind:'attachment',attachment:{format:'base64',name:'data.bin',content:'AQ=='}})});
   return {chat:'d',text:'[Справка](https://example.test/a?x=3&y=4) [Данные](out/Файл%201.zip) [Не открывать](javascript:alert)\n\n```python\nprint(0)\n```'};
  },
 },{'stroka.active-panel':'space'},w=>{
  const on=w.runtime.EventsOn;
  w.runtime.EventsOn=(name,cb)=>name==='agent-update'?emit=cb:on(name,cb);
  w.runtime.OnFileDrop=(cb,target)=>{assert.equal(target,false);drop=cb;};
  w.runtime.ClipboardGetText=async()=>'обычный текст';
  w.runtime.ClipboardSetText=async value=>{copied=value;return true;};
  w.runtime.BrowserOpenURL=url=>urls.push(url);
 });
 try{
  await tick();await tick();
  const q=selector=>doc.querySelector(selector);
  drop(0,0,['/outside/hidden']);
  q('#agents-toggle').click();await tick();
  const row=q('#space [data-path]'+':not([data-path=""])'),input=q('#agents textarea');
  doc.elementFromPoint=()=>input;
  row.ondragstart({dataTransfer:{setData(){}}});
  input.dispatchEvent(new window.Event('drop',{bubbles:true,cancelable:true}));
  row.ondragend();
  assert.equal(doc.querySelectorAll('.agent-attachments button').length,1);
  drop(10,10,['/root/'+node.path,'/outside/1.md']);await tick();
  const paste=()=>input.dispatchEvent(new window.KeyboardEvent('keydown',{key:'v',code:'KeyV',bubbles:true,ctrlKey:true,cancelable:true}));
  paste();await tick();
  assert.equal(doc.querySelectorAll('.agent-attachments button').length,3);
  files=[];paste();await tick();
  assert.equal(input.value,'обычный текст');
  assert.equal(sends.length,0);
  q('.agent-send').click();await tick();
  assert.equal(sends[0][3],'обычный текст\n\nФайлы для этого сообщения:\n"Мой файл #1.go"\n"/outside/1.md"\n"/outside/2.md"');
  assert.equal(downloads.length,0);
  const external=q('.agent-answer .ac-link');
  external.dispatchEvent(new window.MouseEvent('contextmenu',{bubbles:true,cancelable:true}));
  const menu=q('.workspace-context [role=menuitem]');
  assert.equal(menu.textContent,'Копировать');menu.click();
  assert.equal(copied,'https://example.test/a?x=3&y=4');assert.equal(urls.length,0);
  external.click();assert.deepEqual(urls,[copied]);
  assert.equal(doc.querySelectorAll('.agent-answer .ac-link').length,2);
  q('.agent-answer .ac-local').click();
  q('.agent-answer .ac-snippet .ac-save').click();
  q('.agent-answer .ac-group .ac-save').click();
  assert.deepEqual(downloads,[['/root/out/Файл 1.zip','','file',''],['','snippet.py','text','print(0)'],['','data.bin','base64','AQ==']]);
 }finally{dom.window.close();}
});

test('Автосохранение — чистые вкладки пропускаются после открытия, отмены и Ctrl+S',async()=>{
 const writes=[];
 let fire;
 const {dom,doc,editor,window,click}=setup({
  RestoreSession:async()=>({documents:[{path:'/ws/file.md',text:'a\r\n'}]}),
  Save:async(path,text)=>{writes.push(['save',text]);return {path,text};},
  Autosave:async(path,text)=>{writes.push(['auto',text]);},
 },{'stroka.autosave':'true'},w=>{
  const original=w.setInterval;
  w.setInterval=(fn,ms,...rest)=>{
   if(ms===30000){fire=fn;return 810;}
   return original.call(w,fn,ms,...rest);
  };
 });
 try{
  await tick();await tick();
  const type=value=>{editor.value=value;editor.dispatchEvent(new window.Event('input'));};
  assert.equal(fire(),undefined);
  type('b\n');click('undo');await tick();
  assert.equal(editor.value,'a\n');
  assert.equal(fire(),undefined);
  type('c\n');click('save');await tick();await tick();
  assert.equal(doc.querySelector('#state').textContent,'Сохранён');
  assert.equal(fire(),undefined);
  type('d\n');await fire();
  assert.equal(fire(),undefined);
  assert.deepEqual(writes,[['save','c\r\n'],['auto','d\r\n']]);
 }finally{dom.window.close();}
});

test('Автосохранение — интервал, запись снимка без блокировки ввода и остановка при конфликте',async()=>{
 const writes=[];
 let fire,period,finish;
 const {dom,doc,editor,window,click}=setup({
  RestoreSession:async()=>({documents:[{path:'/ws/file.md',text:'a\r\n'}]}),
  Autosave:(...args)=>{writes.push(args);return new Promise(resolve=>{finish=resolve;});},
 },{},w=>{
  const original=w.setInterval;
  w.setInterval=(fn,ms,...rest)=>{
   if(ms===30000||ms===60000){fire=fn;period=ms;return 810;}
   return original.call(w,fn,ms,...rest);
  };
 });
 try{
  await tick();await tick();
  const button=doc.querySelector('#autosave');
  assert.equal(button.dataset.hint,'Включить автосохранение');
  assert.equal(button.getAttribute('aria-pressed'),'false');
  const type=value=>{editor.value=value;editor.dispatchEvent(new window.Event('input'));};
  type('b\n');
  button.click();assert.equal(period,30000);
  assert.equal(button.dataset.hint,'Выключить автосохранение');
  const writing=fire();
  assert.equal(editor.readOnly,false);
  type('c\n');await fire();
  assert.deepEqual(writes,[['/ws/file.md','b\r\n','a\r\n','md']]);
  finish();await writing;
  assert.equal(doc.querySelector('#state').textContent,'Изменён');
  click('autosave60');assert.equal(period,60000);
  assert.equal(button.dataset.hint,'Выключить автосохранение');
  const second=fire();finish();await second;
  assert.equal(writes[1][2],'b\r\n');
  assert.equal(doc.querySelector('#state').textContent,'Сохранён');
  click('autosaveOff');type('d');await fire();
  assert.equal(writes.length,2);
  assert.equal(window.localStorage.getItem('stroka.autosave'),'false');
  window.go.desktop.Commands.Autosave=async()=>{writes.push('conflict');throw Error('Файл изменён');};
  button.click();assert.equal(period,60000);await fire();await fire();
  assert.equal(doc.querySelector('#disk-warning').hidden,false);
  assert.equal(writes.length,3);assert.equal(editor.value,'d');
  assert.equal(doc.querySelector('dialog[open]'),null);
 }finally{dom.window.close();}
});

test('Галочки меню — восстановление, нативные команды, повторный выбор и отложенные обновления',async()=>{
 const updates=[];
 let resume;
 const {dom,doc,window,click}=setup({
  SetMenuChecks:async checks=>{
   updates.push([...checks]);
   if(updates.length===1)await new Promise(resolve=>{resume=resolve;});
  },
 },{'stroka.terminal-reader':'true','stroka.minimap-visible':'false','stroka.sheets-visible':'true'});
 try{
  await tick();await tick();
  const checked=name=>doc.querySelector('[data-command="'+name+'"]').getAttribute('aria-pressed');
  for(const name of ['toggleNavigation','toggleCalendar','toggleDiagnostics','toggleWorkspaceMinimap','toggleSheets','terminalReader','autosaveOff']){
   assert.equal(checked(name),'true',name);
   assert.ok(updates[0].includes(name),name);
  }
  assert.equal(checked('toggleMinimap'),'false');
  await window.nativeCommand('terminalReader');
  assert.equal(window.localStorage.getItem('stroka.terminal-reader'),'false');
  click('toggleSheets');click('toggleMinimap');click('toggleNavigation');
  doc.querySelector('#autosave').click();
  assert.equal(checked('autosave30'),'true');
  click('autosave60');click('systemLog');
  assert.equal(checked('systemLog'),'true');
  doc.querySelector('#system-log .log-hide').click();
  doc.querySelector('button[data-mode=edit]').click();
  await tick();assert.equal(updates.length,1);
  resume();await tick();
  for(const name of ['toggleMinimap','edit','autosave60'])assert.ok(updates.at(-1).includes(name),name);
  for(const name of ['terminalReader','toggleNavigation','toggleSheets','systemLog','split','autosaveOff','autosave30']){
   assert.equal(checked(name),'false',name);
   assert.ok(!updates.at(-1).includes(name),name);
  }
  const count=updates.length;
  await window.nativeCommand('autosave60');await tick();
  assert.equal(updates.length,count+1);
  assert.deepEqual(updates.at(-1),updates.at(-2));
 }finally{dom.window.close();}
});

test('Системные логи — ошибки до открытия, очистка, сворачивание и возврат терминала',async()=>{
 const {dom,doc,window,click}=setup({Open:async()=>{throw Error('Не удалось открыть token=private-value Authorization: Bearer abcdef1234');}});
 try{
  await tick();
  click('open');await tick();
  doc.querySelector('#terminal-shortcut').click();
  click('systemLog');
  const panel=doc.querySelector('#system-log');
  assert.ok(panel&&!panel.hidden&&doc.querySelector('#terminal-panel').hidden);
  assert.match(panel.textContent,/\[Open\] Не удалось открыть token=\*{3}/);
  assert.doesNotMatch(panel.textContent,/private-value|abcdef1234/);
  window.dispatchEvent(new window.ErrorEvent('error',{message:'Ошибка обработки'}));
  assert.match(panel.textContent,/Ошибка обработки/);
  panel.querySelector('.log-hide').click();
  assert.ok(!doc.querySelector('#terminal-panel').hidden);
  click('systemLog');
  panel.querySelectorAll('button')[1].click();assert.ok(!panel.querySelector('.console-entry'));
  panel.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  assert.ok(panel.hidden);
  assert.equal(doc.querySelector('[data-command=systemLog]').getAttribute('aria-pressed'),'false');
 }finally{dom.window.close();}
});

test('Системные логи клиентов — параллельные операции, отмена и ошибки без содержимого',async()=>{
 let finish;
 const {dom,doc,click}=setup({
  WorkspaceLast:async()=>'/private-root',WorkspaceOpen:async root=>({root,plain:true,nodes:[]}),
  RestoreWorkspaceSession:async()=>({documents:[]}),
  ClientList:async(_,kind)=>({items:[{id:'private-id',name:'private-name',engine:kind==='db'?'postgres':kind}]}),
  DatabaseRun:()=>new Promise(resolve=>{finish=resolve;}),
  KafkaRun:async()=>{throw Error('private-error private-server');},
  KubernetesRun:async()=>{throw 'context canceled';},
 },{'stroka.diagnostics-enabled':'false'});
 try{
  const run=async id=>{
   doc.querySelector('#'+id+'-shortcut').click();await tick();
   doc.querySelector('.client-mount:not([hidden]) .client-actions button:last-child').click();await tick();
  };
  await tick();await tick();
  await run('db');await run('kafka');await run('k8s');
  click('systemLog');
  const panel=doc.querySelector('#system-log');
  assert.match(panel.textContent,/\[БД\] №1 · Список объектов · начало/);
  assert.match(panel.textContent,/\[Kafka\] №2 · Топики · ошибка · \d+ мс/);
  assert.match(panel.textContent,/\[Kubernetes\] №3 · Пространства имён · отменено/);
  finish({columns:['private-column'],rows:[['private-field']],commands:['private-query'],truncated:true});
  await tick();
  assert.match(panel.textContent,/№1 · Список объектов · выполнено · строк 1 · выборка ограничена/);
  assert.equal(panel.querySelectorAll('.console-error').length,1);
  assert.equal(panel.querySelectorAll('.console-entry').length,6);
  assert.doesNotMatch(panel.textContent,/private|context canceled/);
  panel.querySelectorAll('button')[1].click();
  assert.doesNotMatch(panel.textContent,/БД|Kafka|Kubernetes/);
 }finally{dom.window.close();}
});

test('Петя — список вверх, отмена без фокуса и полные имена моделей OpenCode',async()=>{
 const changes=[];
 const options=Array.from({length:50},(_,i)=>({value:'p'+i+'/model',name:'Провайдер '+i+'/Модель 1/2'}));
 options.push({value:'other/last',name:'[Другой] Последняя'});
 const {dom,doc,window}=setup({
  RestoreSession:async()=>({documents:[{path:'/ws/a.md',text:''}]}),
  AgentSettings:async(_,agent,root,chat,key,value)=>{
   if(key)changes.push([key,value]);
   return {controls:[{id:'model',value:value||options[0].value,options}]};
  },
 },{'stroka.agent':'opencode'});
 try{
  const q=selector=>doc.querySelector(selector);
  await tick();q('#agents-toggle').click();await tick();
  const button=q('[data-option=model]');
  const key=name=>button.dispatchEvent(new window.KeyboardEvent('keydown',{key:name,bubbles:true,cancelable:true}));
  button.getBoundingClientRect=()=>({top:250,left:510,width:70});
  assert.equal(button.textContent,'Модель 1/2');
  assert.equal(button.dataset.hint,'Модель · Провайдер 0/Модель 1/2');
  for(const name of ['pointerdown','pointerup'])button.dispatchEvent(new window.MouseEvent(name,{bubbles:true}));
  assert.equal(q('.agent-choice-menu'),null);
  button.click();
  const menu=q('.agent-choice-menu');
  assert.equal(menu.style.bottom,window.innerHeight-242+'px');
  assert.equal(menu.style.maxHeight,'232px');
  assert.equal(menu.querySelectorAll('[role=option]').length,51);
  assert.equal(q('.agent-choice[aria-selected=true]').textContent,options[0].name);
  assert.equal(button.getAttribute('aria-expanded'),'true');
  assert.equal(doc.activeElement,button);
  const old=q('.agent-choice:last-child');
  doc.body.dispatchEvent(new window.MouseEvent('pointerdown',{bubbles:true}));
  assert.notEqual(doc.activeElement,button);
  assert.equal(q('.agent-choice-menu'),null);
  button.click();old.click();key('Escape');
  assert.ok(!q('#agents').hidden&&!q('.agent-choice-menu'));
  button.click();window.dispatchEvent(new window.Event('blur'));
  assert.equal(button.getAttribute('aria-expanded'),'false');
  assert.deepEqual(changes,[]);
  button.focus();key('ArrowDown');key('End');key('Enter');await tick();
  assert.deepEqual(changes,[['model','other/last']]);
  assert.equal(q('[data-option=model]').textContent,'Последняя');
  assert.equal(q('[data-option=model]').value,'other/last');
 }finally{dom.window.close();}
});

test('Подсказки — вкладка, дерево и подпись ссылки остаются без системного title',async()=>{
 const text='[ссылка](./doc.md "Описание ссылки")';
 const {dom,doc,editor}=setup({RestoreSession:async()=>({documents:[{path:'/ws/file.md',text}]})});
 try{
  await tick();await tick();
  for(const selector of ['#tabs [role=tab]','#file-tree .tree-file']){
   assert.equal(doc.querySelector(selector).dataset.hint,'/ws/file.md');
  }
  assert.equal(doc.querySelector('#preview a').dataset.hint,'Описание ссылки');
  assert.equal(doc.querySelector('body [title]'),null);
  assert.equal(editor.value,text);
 }finally{dom.window.close();}
});

test('Подсказки — один слой для Git, панелей и значков GTK с защитой от запоздалых событий',async()=>{
 let sheet;
 const {dom,doc,window}=setup({
  RestoreSession:async()=>({documents:[{path:'/ws/a.md',text:''}]}),
  GitInfo:async()=>({root:'/ws',branch:'main'}),
 },{},w=>{
  const on=w.runtime.EventsOn;
  w.runtime.EventsOn=(name,cb)=>{if(name==='command-sheet-hint')sheet=cb;else on(name,cb);};
 });
 try{
  await tick();await tick();
  const q=selector=>doc.querySelector(selector);
  const hover=node=>node.dispatchEvent(new window.MouseEvent('pointerover',{bubbles:true}));
  const tip=()=>q('.stroka-hint');
  for(const selector of ['.git-icon','#agents-toggle','.sheet-launch','#terminal-shortcut','#autosave','[data-mode=edit]']){
   const button=q(selector);
   assert.ok(button.hasAttribute('data-hint')&&!button.hasAttribute('title'),selector);
  }
  const git=q('.git-icon');
  hover(git);hover(git.querySelector('svg'));
  assert.equal(doc.querySelectorAll('.stroka-hint').length,1);
  assert.equal(tip().textContent,git.getAttribute('aria-label'));
  git.dispatchEvent(new window.MouseEvent('pointerout',{bubbles:true}));
  assert.equal(tip(),null);
  sheet('Bash',0.5,2);sheet('Redis',0.45,1);
  await new Promise(resolve=>setTimeout(resolve,400));
  assert.equal(tip().textContent,'Bash');
  sheet('',0,3);
  assert.equal(tip(),null);
  const left=q('#terminal-shortcut');
  left.dataset.hint='<b>Терминал</b>';
  hover(left);await new Promise(resolve=>setTimeout(resolve,400));
  assert.equal(tip().textContent,left.dataset.hint);
  assert.equal(tip().children.length,0);
  left.dataset.hint='Новое название';await tick();
  assert.equal(tip().textContent,left.dataset.hint);
  doc.body.dispatchEvent(new window.MouseEvent('pointerdown',{bubbles:true}));
  assert.equal(tip(),null);
 }finally{dom.window.close();}
});

test('Петя — Qwen, свёртка, вставка пути изображения и просмотр активного чата',async()=>{
 const {dom,doc,window}=setup({
  RestoreSession:async()=>({documents:[{path:'/ws/a.md',text:''}]}),
  AgentSettings:async()=>({controls:[{id:'model',value:'full-id',options:[{value:'full-id',name:'[long-provider] qwen3',description:'Полное описание'}]}]}),
  AgentChats:async()=>({chats:[{id:'live',title:'Живой чат'}]}),
  AgentLoad:async()=>[{kind:'answer',readOnly:true,text:'История'}],
  AgentFiles:async(paths,clipboard)=>clipboard?[]:paths,
 },{'stroka.agent':'qwen'},w=>{w.runtime.ClipboardGetText=async()=>'file:///ws/Screen%20Shot.png';});
 try{
  await tick();doc.querySelector('#agents-toggle').click();await tick();
  const q=selector=>doc.querySelector('#agents '+selector);
  assert.equal(q('.agent-options span').textContent,'qwen3');
  assert.equal(q('.agent-options button').value,'full-id');
  assert.equal(q('.agent-options button').getAttribute('aria-label'),'Модель · [long-provider] qwen3');
  assert.equal(q('.agent-options button').getAttribute('aria-description'),'Полное описание');
  const input=q('textarea');
  Object.defineProperty(input,'scrollHeight',{value:517});
  input.value='Строка\n'.repeat(30);input.oninput();
  const collapse=q('.agent-collapse'),grip=q('.agent-resize');
  Object.defineProperty(doc.querySelector('#agents'),'clientHeight',{value:600});
  Object.defineProperty(input,'offsetHeight',{get:()=>parseFloat(input.style.height)||46});
  const resize=key=>grip.dispatchEvent(new window.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
  assert.ok(collapse.hidden);
  resize('ArrowUp');assert.ok(!collapse.hidden);
  resize('ArrowDown');assert.ok(collapse.hidden);
  resize('ArrowDown');assert.ok(collapse.hidden);
  resize('End');assert.ok(!collapse.hidden);
  collapse.click();
  assert.ok(collapse.hidden);assert.equal(input.style.height,'46px');assert.equal(input.scrollTop,517);
  resize('End');resize('Home');assert.ok(collapse.hidden);
  resize('End');grip.dispatchEvent(new window.MouseEvent('dblclick'));assert.ok(collapse.hidden);
  input.focus();
  input.dispatchEvent(new window.KeyboardEvent('keydown',{code:'KeyV',key:'v',ctrlKey:true,bubbles:true}));
  await tick();await tick();
  assert.match(q('.agent-chip').textContent,/Screen Shot.png/);
  assert.doesNotMatch(input.value,/Screen/);
  q('.agent-chats').click();await tick();
  q('.agent-list button').click();await tick();
  assert.ok(input.disabled&&q('.agent-send').disabled);
  assert.match(q('.agent-log').textContent,/История/);
 }finally{dom.window.close();}
});

test('Терминал различает Ctrl+V, Ctrl+Shift+V, Ctrl+C и Ctrl+Shift+C, не передаёт поиск проекта и Super',async()=>{
 const sent=[],copied=[];
 const {dom,doc,window}=setup({
  TerminalOpen:async()=>({id:42,shell:'shell'}),TerminalPoll:async()=>({}),
  TerminalWrite:async(id,data)=>sent.push(data),
 },{},w=>{
  w.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}});
  w.HTMLCanvasElement.prototype.getContext=()=>null;
  w.runtime.ClipboardGetText=async()=>'текст';
  w.runtime.ClipboardSetText=async value=>copied.push(value);
 });
 try{
  await tick();doc.querySelector('#terminal-shortcut').click();await tick();
  const input=doc.querySelector('.xterm-helper-textarea');
  const key=(target,options)=>target.dispatchEvent(new window.KeyboardEvent('keydown',{bubbles:true,cancelable:true,ctrlKey:true,key:'м',code:'KeyV',...options}));
  assert.equal(key(input,{}),false);
  assert.equal(key(input,{shiftKey:true}),false);
  key(input,{key:'p',code:'KeyP'});
  await tick();
  assert.deepEqual(sent,['\x16','текст','\x10']);
  assert.equal(key(input,{key:'С',code:'KeyC',shiftKey:true}),false);
  assert.equal(key(input,{key:'с',code:'KeyC'}),false);
  await tick();
  assert.deepEqual(copied,[]);
  assert.deepEqual(sent,['\x16','текст','\x10','\x03']);
  key(input,{key:'F',code:'KeyF',shiftKey:true});
  assert.equal(doc.querySelector('#workspace-search').open,false);
  assert.equal(key(input,{metaKey:true,shiftKey:true,code:'KeyS',key:'S'}),true);
  assert.equal(key(doc.body,{metaKey:true,shiftKey:true,code:'KeyS',key:'S'}),true);
  assert.equal(key(doc.body,{shiftKey:true,code:'KeyW',key:'W'}),true);
 }finally{window.dispatchEvent(new window.Event('pagehide'));dom.window.close();}
});

test('Петя — разрешения, клавиатура и фокус на панели, в редакторе и терминале',async()=>{
 let emit,id,finish,bells=0,streams=0;
 const answers=[];
 const {dom,doc,window,editor}=setup({
  RestoreSession:async()=>({documents:[{path:'/ws/demo.md',text:''}]}),
  AgentSend:key=>new Promise(resolve=>{id=key;finish=resolve;}),
  AgentBell:async()=>{bells++;return true;},
  AgentAnswer:async(...args)=>{answers.push(args);return true;},
 },{},w=>{
  w.AudioContext=class{constructor(){streams++;}};
  const on=w.runtime.EventsOn;
  w.runtime.EventsOn=(name,cb)=>name==='agent-update'?emit=cb:on(name,cb);
 });
 try{
  const q=selector=>doc.querySelector(selector);
  const key=name=>doc.activeElement.dispatchEvent(new window.KeyboardEvent('keydown',{key:name,bubbles:true,cancelable:true}));
  const request=ticket=>emit({id,kind:'permission',text:'pwd',ticket,choices:[
   {value:'deny',name:'Отклонить'},
   {value:'once',name:'Разрешить один раз'},
   {value:'always',name:'Разрешить всегда',description:'<img src=x>'},
  ]});
  await tick();q('#agents-toggle').click();
  const input=q('#agents textarea');
  input.value='Вопрос';input.oninput();key('Enter');
  assert.equal(key(' '),true);
  request(1);
  assert.ok(q('.agent-notice').hidden);
  assert.equal(doc.activeElement.value,'once');
  assert.equal(key(' '),false);
  assert.equal(q('.agent-permission img'),null);
  key('ArrowRight');assert.equal(doc.activeElement.value,'always');
  assert.equal(key(' '),false);
  assert.deepEqual(answers,[]);
  key('ArrowLeft');assert.equal(doc.activeElement.value,'once');
  key('ArrowUp');assert.equal(doc.activeElement.value,'deny');
  key('ArrowDown');key('ArrowDown');key('Enter');
  assert.equal(doc.activeElement,input);
  assert.ok(q('.agent-notice').hidden);
  q('#agents').focus();request(2);
  assert.ok(q('.agent-notice').hidden);
  assert.equal(doc.activeElement.value,'once');
  key('Escape');
  assert.ok(!q('#agents').hidden&&q('.agent-permission').hidden);
  assert.equal(doc.activeElement,input);
  assert.equal(streams,0);assert.equal(bells,0);
  const terminal=doc.createElement('textarea');
  q('#terminal-panel').append(terminal);
  for(const [i,target] of [editor,terminal].entries()){
   target.focus();request(3+i);
   assert.equal(doc.activeElement,target);
   assert.ok(!q('.agent-notice').hidden);
   q('.agent-notice').click();request(3+i);
   assert.ok(q('.agent-notice').hidden);
   assert.ok(!q('.agent-permission').hidden);
   q('.agent-skip').click();
   assert.equal(doc.activeElement,input);
  }
  await tick();assert.equal(bells,2);assert.equal(streams,0);
  assert.deepEqual(answers,[[id,1,'always'],[id,2,'skip'],[id,3,'skip'],[id,4,'skip']]);
  finish({chat:'abc',text:'Готово'});await tick();
 }finally{dom.window.close();}
});

test('Петя — смена параметров на ходу предшествует очереди в новом чате',async()=>{
 const calls=[];
 let finish,apply;
 const result=value=>({controls:[{id:'model',value,options:[{value:'a'},{value:'b'},{value:'c'}]}]});
 const {dom,doc,window}=setup({
  RestoreSession:async()=>({documents:[{path:'/ws/demo.md',text:''}]}),
  AgentSettings:async(_,agent,root,chat,key,value)=>{
   if(!key)return result('a');
   calls.push([chat,key,value]);
   return new Promise(resolve=>{apply=()=>resolve(result(value));});
  },
  AgentSend:(_,agent,root,text,chat)=>new Promise(resolve=>{calls.push([chat,text]);finish=resolve;}),
 },{'stroka.agent':'opencode'});
 try{
  const q=selector=>doc.querySelector(selector);
  await tick();q('#agents-toggle').click();await tick();
  const input=q('#agents textarea');
  for(const text of ['один','два']){
   input.value=text;input.oninput();
   input.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Enter',ctrlKey:true,bubbles:true}));
  }
  const mark=()=>q('.agent-settings-mark');
  assert.equal(mark(),null);
  for(const i of [2,1,2,3]){
   q('[data-option=model]').click();
   const before=mark();
   q('.agent-choice:nth-child('+i+')').click();
   if(i===1){assert.equal(mark(),null);continue;}
   assert.equal(q('.agent-status').textContent,'Новые параметры агента вступят в силу со следующего запроса');
   assert.equal(mark().getAttribute('aria-hidden'),'true');
   assert.ok(mark().querySelector('circle'));
   if(before)assert.equal(mark(),before);
  }
  assert.equal(q('[data-option=model]').value,'c');
  assert.deepEqual(calls,[['','один']]);
  q('.agent-hide').click();
  finish({chat:'s',text:'1'});await tick();
  assert.deepEqual(calls,[['','один'],['s','model','c']]);
  apply();await tick();
  assert.deepEqual(calls[2],['s','два']);
  q('#agents-toggle').click();await tick();
  assert.equal(mark(),null);
  finish({chat:'s',text:'2'});await tick();
 }finally{dom.window.close();}
});

test('Петя — после смены модели очередь учитывает явный выбор прежней глубины и скорости',async()=>{
 const calls=[];
 let finish;
 const values={model:'a',effort:'high',speed:'standard'};
 const options={model:['a','b','c'],effort:['low','high'],speed:['standard','priority']};
 const {dom,doc,window}=setup({
  RestoreSession:async()=>({documents:[{path:'/ws/demo.md',text:''}]}),
  AgentSettings:async(_,agent,root,chat,key,value)=>{
   if(key)calls.push([key,value]);
   if(key==='model'){
    values.effort='low';values.speed='priority';
    if(value==='c')options.effort=['low'];
   }
   if(key)values[key]=value;
   return {controls:Object.entries(options).map(([id,items])=>({id,value:values[id],options:items.map(value=>({value}))}))};
  },
  AgentSend:(_,agent,root,text)=>new Promise(resolve=>{calls.push([text,...Object.values(values)]);finish=resolve;}),
 });
 try{
  const q=selector=>doc.querySelector(selector);
  await tick();q('#agents-toggle').click();await tick();
  const input=q('#agents textarea');
  const send=text=>{
   input.value=text;input.oninput();
   input.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Enter',ctrlKey:true,bubbles:true}));
  };
  const pick=(key,i)=>{
   q('[data-option='+key+']').click();
   q('.agent-choice:nth-child('+i+')').click();
  };
  send('один');send('два');
  pick('model',2);pick('effort',1);pick('effort',2);pick('speed',1);
  assert.deepEqual(calls,[['один','a','high','standard']]);
  finish({chat:'s',text:'1'});await tick();
  assert.deepEqual(calls.slice(1),[
   ['model','b'],['effort','high'],['speed','standard'],['два','b','high','standard'],
  ]);
  send('три');pick('model',3);pick('effort',2);
  finish({chat:'s',text:'2'});await tick();
  assert.deepEqual(calls.slice(5),[['model','c']]);
  assert.match(q('.agent-status').textContent,/effort недоступен/);
  assert.equal(q('.agent-settings-mark'),null);
  assert.match(q('.agent-queue').textContent,/Отложено · три/);
 }finally{dom.window.close();}
});

test('Петя — подытог ответа всех клиентов, повтор события, фон, ошибка, список и раскрытие',async()=>{
 let emit,id,finish,fail,reads=0;
 const {dom,doc,window}=setup({
  RestoreSession:async()=>({documents:[{path:'/ws/demo.md',text:''}]}),
  AgentSettings:async()=>({controls:[]}),
  GitRead:async()=>{reads++;return {text:'не читать'};},
  AgentSend:key=>new Promise((resolve,reject)=>{id=key;finish=resolve;fail=reject;}),
 },{},w=>{
  const on=w.runtime.EventsOn;
  w.runtime.EventsOn=(name,cb)=>name==='agent-update'?emit=cb:on(name,cb);
 });
 const q=selector=>doc.querySelector(selector);
 const start=()=>{const input=q('#agents textarea');input.value='Исправь';input.oninput();q('.agent-send').click();};
 const op=data=>emit({id,kind:'operation',text:JSON.stringify(data)});
 try{
  await tick();await tick();q('#agents-toggle').click();await tick();
  for(let n=1;n<=4;n++){
   q('.agent-select').click();q('.agents-menu button:nth-child('+n+')').click();await tick();
   start();
   op({id:'skip',kind:'edit',state:'declined',files:[{path:'пропущен',action:'add',patch:'привет'}]});
   op({id:'failed',kind:'edit',state:'failed',files:[{path:'ошибка',action:'add',patch:'привет'}]});
   op({id:'running',kind:'edit',state:'in_progress',files:[{path:'запущен',action:'add',patch:'привет'}]});
   const files=[{path:'src/main.md',action:'compare',before:'общая\na',after:'общая\nb\nc'},
    {path:'bin/main.md',action:'update',patch:'--- a/main.md\n+++ b/main.md\n@@ -1,2 +1,2 @@\n общая\n-a\n+b'},
    {path:'<img src=x>',action:'large'},...['a','b','c','d','e'].map(path=>({path,action:'add',patch:'a'}))];
   op({id:'ok',kind:'edit',state:'in_progress',files});op({id:'ok',state:'completed'});
   op({id:'ok',state:'completed',files});
   await new Promise(resolve=>window.requestAnimationFrame(resolve));
   assert.ok(!q('.ac-summary'));
   q('.agent-hide').click();
   finish({chat:'chat',text:'Завершил'});await tick();
   q('#agents-toggle').click();await tick();
   assert.match(q('.ac-summary-head').textContent,/Готово/);
   assert.match(q('.ac-summary strong').textContent,/8$/);
   assert.equal(doc.querySelectorAll('.ac-change').length,5);
   assert.equal(q('.ac-change').textContent,'src/main.md+2−1');
   assert.equal(doc.querySelectorAll('.ac-change')[1].textContent,'bin/main.md+1−1');
   assert.equal(q('.ac-change:disabled').textContent,'<img src=x>Нет патча');
   assert.equal(q('.ac-summary img'),null);
   const [first,second]=doc.querySelectorAll('.ac-change');
   const tab=q('#tabs .active'),before=reads;
   first.click();
   assert.equal(q('.ac-summary pre').textContent,'-a\n+b\n+c');
   assert.equal(first.getAttribute('aria-expanded'),'true');
   first.click();assert.equal(q('.ac-summary pre'),null);
   second.click();
   assert.equal(q('.ac-summary pre').textContent,'-a\n+b');
   assert.equal(q('.ac-summary .git-patch-line.deleted').textContent,'-a');
   assert.equal(q('.ac-summary .git-patch-line.added').textContent,'+b');
   assert.equal(q('#tabs .active'),tab);
   assert.equal(doc.querySelectorAll('#tabs [role=tab]').length,1);
   assert.equal(reads,before);
   q('.agent-hide').click();q('#agents-toggle').click();await tick();
   assert.equal(q('.ac-summary pre').textContent,'-a\n+b');
   assert.equal(q('.ac-more').textContent,'Показать ещё 3');
   q('.ac-more').click();assert.equal(doc.querySelectorAll('.ac-change').length,8);
   q('.ac-more').click();assert.equal(doc.querySelectorAll('.ac-change').length,5);
   q('.ac-fold').click();assert.ok(q('.ac-summary-list').hidden);
   q('.ac-fold').click();assert.ok(!q('.ac-summary-list').hidden);
   start();finish({chat:'chat',text:'Без изменений'});await tick();
   assert.equal(doc.querySelectorAll('.ac-summary').length,1);
   start();op({id:'f',state:'completed',files:files.slice(0,1)});fail('Сбой');await tick();
   assert.equal(q('.agent-answer:last-child .ac-summary-head').textContent,'!Ошибка');
  }
 }finally{dom.window.close();}
});

test('Петя — уточнение между командами остаётся на месте при позднем ответе Codex',async()=>{
 let emit,finish,steer,id;
 const {dom,doc,window}=setup({
  RestoreSession:async()=>({documents:[{path:'/ws/demo.md',text:''}]}),
  AgentSend:key=>new Promise(resolve=>{id=key;finish=resolve;}),
  AgentSteer:()=>new Promise(resolve=>{steer=resolve;}),
 },{},w=>{
  const on=w.runtime.EventsOn;
  w.runtime.EventsOn=(k,cb)=>k==='agent-update'?emit=cb:on(k,cb);
 });
 try{
  const q=selector=>doc.querySelector(selector);
  await tick();q('#agents-toggle').click();
  const input=q('#agents textarea');
  function send(text,ctrlKey=false){
   input.value=text;input.oninput();
   input.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Enter',ctrlKey,bubbles:true}));
  }
  send('Начало');
  const op=(key,title)=>emit({id,kind:'operation',text:JSON.stringify({id:key,kind:'execute',title,state:'completed'})});
  emit({id,kind:'text',text:'Первый'});
  op('a','whoami');
  send('Поправка',true);
  op('b','pwd');
  emit({id,kind:'text',text:'Второй'});
  steer(true);await tick();
  send('Ещё',true);
  emit({id,kind:'text',text:'Конец'});
  steer(true);await tick();
  function check(){
   const text=q('.agent-log').textContent;
   assert.match(text,/Начало.*Первый.*whoami.*Поправка.*pwd.*Второй.*Ещё.*Конец/s);
   assert.doesNotMatch(text,/Запрос|Уточнение/);
   assert.equal(q('.ac-prompt-icon').dataset.hint,'Запрос');
   assert.equal(q('.ac-steer-icon').dataset.hint,'Уточнение');
   assert.equal(q('.ac-steer-icon').tabIndex,0);
   assert.equal(doc.querySelectorAll('.ac-steer-icon').length,2);
  }
  check();
  finish({chat:'one',text:'ПервыйВторойКонец'});await tick();
  check();
  q('.agent-hide').click();q('#agents-toggle').click();
  check();
 }finally{dom.window.close();}
});

test('Петя — раздел субагентов появляется в момент запуска только в своём чате',async()=>{
 let emit,id,finish;
 const reads=[];
 const {dom,doc}=setup({
  RestoreSession:async()=>({documents:[{path:'/ws/demo.md',text:''}]}),
  AgentSettings:async()=>({controls:[]}),
  AgentSend:key=>new Promise(resolve=>{id=key;finish=resolve;}),
  AgentChildren:async(key,agent,root,parent,child)=>{
   reads.push([parent,child]);
   return parent==='p'?[{id:'one',title:'Проверка',parent}]:[];
  },
  AgentChats:async()=>({chats:[{id:'empty',title:'Обычный'},{id:'saved',title:'Сохранённый'}]}),
  AgentLoad:async(key,a,r,chat)=>[{kind:'answer',text:'Ответ',hasChildren:chat==='saved'}],
 },{'stroka.agent':'deepseek'},w=>{
  const on=w.runtime.EventsOn;
  w.runtime.EventsOn=(k,cb)=>k==='agent-update'?emit=cb:on(k,cb);
 });
 try{
  const q=selector=>doc.querySelector(selector);
  await tick();q('#agents-toggle').click();await tick();
  const input=q('#agents textarea'),group=q('.agent-children');
  const send=()=>{input.value='Запрос';input.oninput();q('.agent-send').click();};
  send();emit({id,kind:'session',text:'p'});
  emit({id,kind:'children',text:'other'});
  assert.ok(group.hidden);
  emit({id,kind:'children',text:'p'});
  assert.ok(!group.hidden&&!group.open);
  emit({id,kind:'childrenFailed',text:'p'});
  assert.ok(group.hidden,'Неудачный запуск не оставляет пустую секцию');
  emit({id,kind:'children',text:'p'});
  group.open=true;await tick();await tick();
  assert.deepEqual(reads,[],'До завершения хода клиент занят');
  finish({chat:'p',text:'Ответ',hasChildren:true});await tick();await tick();
  assert.deepEqual(reads,[['p','']]);
  assert.equal(q('.agent-children-list').textContent,'Проверка');
  q('.agent-new').click();await tick();
  assert.ok(group.hidden&&!group.open);
  send();emit({id,kind:'session',text:'plain'});
  emit({id,kind:'children',text:'plain'});
  assert.ok(!group.hidden);
  finish({chat:'plain',text:'Отказ'});await tick();
  assert.ok(group.hidden,'Отказ в результате хода опережает последнее событие');
  emit({id,kind:'children',text:'plain'});
  assert.ok(group.hidden,'Запоздалый запуск прошлого хода игнорируется');
  async function select(title){
   q('.agent-chats').click();await tick();
   [...doc.querySelectorAll('.agent-list button')].find(b=>b.dataset.hint===title).click();
   await tick();await tick();
  }
  await select('Сохранённый');
  assert.ok(!group.hidden&&!group.open);
  await select('Обычный');
  assert.ok(group.hidden&&!group.open);
  assert.equal(reads.length,1);
  await select('Сохранённый');
  group.open=true;await tick();await tick();
  assert.ok(group.hidden&&!group.open,'Пустая выдача убирает раздел');
  assert.deepEqual(reads,[['p',''],['saved','']]);
 }finally{dom.window.close();}
});

test('Петя — свёрнутые чаты OpenCode и позднее разрешение во время просмотра',async()=>{
 let emit,revision=0;
 const sends=[],reads=[],answers=[];
 const {dom,doc}=setup({
  RestoreSession:async()=>({documents:[{path:'/ws/demo.md',text:''}]}),
  AgentSend:async(id,agent,root,text,chat)=>{sends.push(chat);return {chat:'p',text:'Передано',hasChildren:true};},
  AgentChildren:async(id,agent,root,parent,child)=>{
   reads.push([agent,root,parent,child]);
   return [{id:'a',title:'Аналитик <img>',parent:'p',lines:child?[
    {kind:'question',text:'Задание'},{kind:'answer',text:'<img> Отчёт '+(++revision)}
   ]:[]},{id:'b',title:'Не тот чат',parent:'other'}];
  },
  AgentAnswer:async(...args)=>{answers.push(args);return true;},
  AgentBell:async()=>true,
 },{'stroka.agent':'opencode'},w=>{
  const on=w.runtime.EventsOn;
  w.runtime.EventsOn=(k,cb)=>k==='agent-update'?emit=cb:on(k,cb);
 });
 try{
  const q=selector=>doc.querySelector(selector);
  await tick();q('#agents-toggle').click();await tick();
  const input=q('#agents textarea'),group=q('.agent-children');
  assert.ok(group.hidden);
  input.value='Обзор';input.oninput();q('.agent-send').click();await tick();
  assert.ok(!group.hidden&&!group.open);
  assert.deepEqual(reads,[]);
  group.open=true;await tick();await tick();
  const card=q('.agent-children-list details');
  assert.ok(card&&!card.open);
  assert.equal(q('.agent-children-list').textContent,'Аналитик <img>');
  card.open=true;await tick();await tick();
  assert.match(card.textContent,/Задание.*Отчёт 1/);
  assert.equal(group.querySelector('img'),null);
  const event={id:'permission-1',kind:'permission',agent:'opencode',root:'/ws',chat:'p',text:'Субагент · Аналитик\npwd',ticket:1,choices:[{value:'once',name:'Один раз'}]};
  emit({...event,root:'/other'});
  assert.ok(q('.agent-permission').hidden);
  emit({...event});
  assert.equal(q('#agents-toggle').dataset.activity,'waiting');
  assert.match(q('.agent-permission pre').textContent,/Обзор.*Аналитик/s);
  input.value='Черновик';input.oninput();q('.agent-send').click();
  assert.equal(input.value,'Черновик');
  assert.ok(q('.agent-send').disabled);
  q('.agent-allow').click();await tick();
  assert.ok(q('.agent-send').disabled);
  emit({...event,kind:'permissionClosed'});
  assert.ok(!q('.agent-send').disabled);
  assert.deepEqual(answers,[['permission-1',1,'once']]);
  assert.ok(q('.agent-permission').hidden);
  card.open=false;await tick();card.open=true;await tick();await tick();
  assert.match(card.textContent,/Отчёт 2/);
  assert.deepEqual(reads.map(row=>row[3]),['','a','a']);
  assert.deepEqual(reads[2],['opencode','/ws','p','a']);
  assert.deepEqual(sends,['']);
  input.value='Дальше';input.oninput();q('.agent-send').click();await tick();
  assert.deepEqual(sends,['','p']);
  q('.agent-new').click();
  assert.ok(group.hidden&&!group.open&&!q('.agent-children-list').textContent);
 }finally{dom.window.close();}
});

test('Петя — повторное поручение OpenCode обновляет открытую карточку и ответ родителя',async()=>{
 let emit,id,finish,release;
 const reads=[],sends=[];
 const {dom,doc}=setup({
  RestoreSession:async()=>({documents:[{path:'/ws/demo.md',text:''}]}),
  AgentSettings:async()=>({controls:[]}),
  AgentChats:async()=>({chats:[]}),
  AgentLoad:async()=>null,
  AgentSend:(key,a,r,text,chat)=>new Promise(resolve=>{id=key;finish=resolve;sends.push(chat);}),
  AgentChildren:async(key,a,r,parent,child)=>{
   reads.push(child);
   const lines=[{kind:'question',text:'Задание'}];
   if(reads.length===3)await new Promise(resolve=>{release=resolve;});
   else if(reads.length===4||reads.length>=8)lines.push({kind:'answer',text:'Файл записан'});
   return [{id:'a',title:'Аналитик',parent,lines}];
  },
 },{'stroka.agent':'opencode'},w=>{
  const on=w.runtime.EventsOn;
  w.runtime.EventsOn=(k,cb)=>k==='agent-update'?emit=cb:on(k,cb);
 });
 try{
  const q=selector=>doc.querySelector(selector);
  await tick();q('#agents-toggle').click();await tick();
  const input=q('#agents textarea'),group=q('.agent-children');
  const send=()=>{
   input.value='Запрос';input.oninput();q('.agent-send').click();
   emit({id,kind:'session',text:'p'});
   emit({id,kind:'operation',text:JSON.stringify({id:'job',kind:'subagent',agent:'Аналитик',state:'dispatched'})});
  };
  let seq=0;
  const child=state=>emit({id:'a',agent:'opencode',root:'/ws',chat:'p',kind:'childStatus',text:JSON.stringify({state,seq:++seq,updated:Date.now()})});
  const chunk=text=>emit({id:'m',agent:'opencode',root:'/ws',chat:'p',kind:'backgroundChunk',text});
  send();child('running');child('completed');
  chunk('Первый итог');
  finish({chat:'p',text:'Жду',hasChildren:true});await tick();await tick();
  assert.match(q('.agent-log').textContent,/Задание передано.*Жду.*Первый итог/s);
  assert.match(group.textContent,/Завершено/);
  assert.deepEqual(reads,[]);
  group.open=true;await tick();await tick();
  const card=q('.agent-children-list details');
  card.open=true;await tick();await tick();
  assert.deepEqual(reads,['','a']);
  send();child('running');
  assert.deepEqual(reads,['','a']);
  finish({chat:'p',text:'Передал'});await tick();await tick();
  assert.match(card.textContent,/В работе/);
  child('completed');release();await tick();await tick();
  assert.deepEqual(reads,['','a','a','a']);
  assert.match(card.textContent,/Завершено.*Файл записан/s);
  assert.ok(card.open);
  q('.agent-new').click();await tick();
  input.value='Черновик';input.oninput();
  emit({agent:'opencode',root:'/ws',chat:'p',kind:'backgroundOperation',id:'cmd',text:JSON.stringify({id:'cmd',kind:'execute',title:'pwd',state:'completed'})});
  chunk('Отправил ');chunk('на ревью');
  child('failed');
  assert.equal(q('.agent-answer'),null);
  assert.equal(input.value,'Черновик');
  assert.ok(group.hidden);
  q('.agent-chats').click();await tick();q('.agent-list button').click();await tick();
  assert.match(q('.agent-log').textContent,/Передал.*pwd.*Отправил на ревью/s);
  assert.match(group.textContent,/Ошибка/);
  child('unknown');
  group.open=true;await tick();await tick();
  q('.agent-children-list details').open=true;await tick();await tick();
  assert.match(group.textContent,/Ждём статус.*запрос разрешения/s);
  assert.ok(q('.agent-joke').textContent);
  assert.ok(q('.agent-child-typing.uncertain'));
  const count=reads.length;
  q('.agent-child-typing button').click();await tick();
  assert.equal(reads.length,count+1);
  chunk('Получен ответ');chunk(' от аналитика');
  await new Promise(resolve=>setTimeout(resolve,2150));
  assert.equal(reads.length,count+2);
  assert.match(group.textContent,/В истории есть ответ.*Файл записан/s);
  assert.equal(q('.agent-joke').textContent,'');
  assert.deepEqual(sends,['','p']);
 }finally{dom.window.close();}
});

test('Петя — старый субагент сверяется с историей без повтора задания и ложного завершения',async()=>{
 let emit,finish,check,seen,loads=0,sends=0,reads=0;
 const {dom,doc}=setup({
  RestoreSession:async()=>({documents:[{path:'/ws/demo.md',text:''}]}),
  AgentSettings:async()=>({controls:[]}),
  AgentSend:()=>{sends++;return new Promise(done=>{finish=done;});},
  AgentLoad:async(key,a,r,id)=>{loads++;assert.equal(id,'p');return [{kind:'answer',text:'Итог родителя',hasChildren:true}];},
  AgentChildren:async(key,a,r,parent,id)=>{
   const row={parent,id:'old',title:'Аналитик',progress:seen};
   if(!id)return [row];
   reads++;
   assert.equal(id,'old');
   const lines=[{kind:'answer',text:'Прошлый ответ'}];
   if(reads>=2)lines.push({kind:'question',text:'Новое поручение'});
   if(reads>=3)lines.push({kind:'answer',text:'Новый ответ'});
   return [{...row,lines,observation:['','','tool','answer'][reads],canReload:true}];
  },
 },{'stroka.agent':'opencode'},w=>{
  const on=w.runtime.EventsOn,delay=w.setTimeout;
  w.runtime.EventsOn=(k,cb)=>k==='agent-update'?emit=cb:on(k,cb);
  w.setTimeout=(fn,ms,...args)=>ms===5000?(check=fn,0):delay(fn,ms,...args);
 });
 try{
  const q=selector=>doc.querySelector(selector);
  await tick();q('#agents-toggle').click();await tick();
  const input=q('#agents textarea'),group=q('.agent-children');
  input.value='Запрос';input.oninput();q('.agent-send').click();
  finish({chat:'p',text:'Жду',hasChildren:true});await tick();await tick();
  const progress=(seq,updated)=>{seen={seq,state:'unknown',stage:'reused',updated};emit({id:'old',agent:'opencode',root:'/ws',chat:'p',kind:'childStatus',text:JSON.stringify(seen)});};
  progress(1,Date.now()-6000);
  assert.match(group.textContent,/Старый чат без событий/);
  assert.equal(group.open,false);
  check();await tick();
  assert.equal(reads,1);
  assert.doesNotMatch(group.textContent,/ответ/i);
  group.open=true;await tick();await tick();
  q('.agent-children-list details').open=true;await tick();await tick();
  assert.match(group.textContent,/Инструмент без результата.*разрешения.*sessionID/s);
  q('.agent-child-typing button').click();await tick();
  assert.match(group.textContent,/Ответ в истории.*Новое поручение.*Новый ответ/s);
  assert.doesNotMatch(group.textContent,/Завершено/);
  assert.equal(loads,0);
  input.value='Черновик';input.oninput();
  q('.agent-child-note button').click();await tick();await tick();
  assert.equal(loads,1);
  assert.equal(input.value,'Черновик');
  assert.match(q('.agent-log').textContent,/Итог родителя/);
  group.open=false;await tick();
  const count=reads;
  progress(2,Date.now()-6000);check();await tick();
  assert.equal(reads,count);
  input.value='';input.oninput();
  q('.agent-new').click();await tick();check();await tick();
  assert.equal(reads,count);
  assert.equal(sends,1);
 }finally{dom.window.close();}
});

test('Петя — реплики и три точки субагента после ответа родителя',async()=>{
 let emit;
 const reads=[],sends=[];
 const {dom,doc}=setup({
  RestoreSession:async()=>({documents:[{path:'/ws/demo.md',text:''}]}),
  AgentSettings:async()=>({controls:[]}),
  AgentSend:async(id,a,r,text)=>{sends.push(text);return {chat:'p',text:'Жду',hasChildren:true};},
  AgentChildren:async(key,a,r,parent,id)=>{
   reads.push(id);
   return [{id:'a',title:'Аналитик',parent,progress:{state:'running',seq:1,updated:Date.now()},lines:[{kind:'question',text:'Задача'}]}];
  },
 },{'stroka.agent':'opencode'},w=>{
  const on=w.runtime.EventsOn;
  w.runtime.EventsOn=(k,cb)=>k==='agent-update'?emit=cb:on(k,cb);
 });
 try{
  const q=selector=>doc.querySelector(selector);
  await tick();q('#agents-toggle').click();await tick();
  const input=q('#agents textarea'),group=q('.agent-children'),toggle=q('#agents-toggle');
  input.value='Запрос';input.oninput();q('.agent-send').click();await tick();
  const update=(seq,state,more={})=>emit({id:'a',agent:'opencode',root:'/ws',chat:'p',
   kind:state==='offline'?'childOffline':'childStatus',text:JSON.stringify({state,updated:Date.now(),seq,...more})});
  update(3,'running',{stage:'retry',http:429,attempt:2,retryAt:Date.now()+60000});
  assert.equal(toggle.dataset.activity,'working');
  const joke=()=>q('.agent-joke').textContent;
  const first=joke();
  assert.ok(first);
  const icon=q('.agent-indicator canvas').dataset.indicator;
  group.open=true;await tick();await tick();
  const card=q('.agent-children-list details');
  card.open=true;await tick();await tick();
  assert.match(group.textContent,/HTTP 429.*Повтор.*Попытка 2.*Задача/s);
  const dots=q('.agent-child-typing');
  assert.equal(dots.querySelectorAll('i').length,3);
  assert.ok(!dots.hidden);
  update(4,'running',{updated:Date.now()-124000,stage:'tool'});
  assert.match(group.textContent,/Нет событий 2 мин/);
  assert.deepEqual(reads,['','a']);
  assert.equal(joke(),first);
  assert.equal(q('.agent-indicator canvas').dataset.indicator,icon);
  card.querySelector('summary').click();await tick();
  assert.ok(!card.open&&group.open);
  update(7,'completed');update(6,'running');await tick();
  assert.match(group.textContent,/Завершено/);
  assert.ok(dots.hidden);
  assert.ok(joke(),'После результата субагента ждём продолжения основного ответа');
  emit({id:'m',agent:'opencode',root:'/ws',chat:'p',kind:'backgroundChunk',text:'Итог'});
  assert.ok(joke());
  await new Promise(resolve=>setTimeout(resolve,2100));
  assert.equal(joke(),'');
  assert.equal(toggle.dataset.activity,'');
  update(8,'running');await tick();
  assert.ok(joke());
  toggle.click();assert.equal(joke(),'');
  toggle.click();assert.ok(joke());
  update(9,'offline');await tick();
  assert.match(group.textContent,/Связь с OpenCode потеряна/);
  assert.equal(toggle.dataset.activity,'');
  assert.equal(joke(),'');
  assert.deepEqual(sends,['Запрос']);
 }finally{dom.window.close();}
});


test('Петя — продолжение Qwen приходит в исходный чат даже раньше возврата AgentSend',async()=>{
 let emit,finish;
 const sends=[];
 const {dom,doc}=setup({
  RestoreSession:async()=>({documents:[{path:'/ws/demo.md',text:''}]}),
  AgentAvailability:async()=>({qwen:true}),
  AgentSettings:async()=>({controls:[]}),
  AgentSend:(id,agent,root,text,chat)=>{sends.push([agent,text,chat]);return new Promise(done=>{finish=done;});},
  AgentChats:async()=>({chats:[]}),
  AgentLoad:async()=>null,
 },{'stroka.agent':'qwen'},w=>{
  const on=w.runtime.EventsOn;
  w.runtime.EventsOn=(k,cb)=>k==='agent-update'?emit=cb:on(k,cb);
 });
 try{
  const q=selector=>doc.querySelector(selector);
  await tick();q('#agents-toggle').click();await tick();
  const input=q('#agents textarea');
  input.value='Обзор';input.oninput();q('.agent-send').click();await tick();
  const event={kind:'backgroundAnswer',agent:'qwen',root:'/ws',chat:'p',text:'Фоновый ответ',id:'turn1'};
  emit(event);
  finish({chat:'p',text:'Первый ответ'});await tick();
  emit(event);
  emit({...event,id:'wrong',root:'/other'});
  assert.equal(doc.querySelectorAll('.agent-answer').length,2);
  assert.match(q('.agent-log').textContent,/Первый ответ.*Фоновый ответ/s);
  q('.agent-new').click();await tick();
  input.value='Черновик';input.oninput();
  emit({...event,id:'turn2',text:'Второй результат'});
  assert.equal(q('.agent-answer'),null);
  assert.equal(input.value,'Черновик');
  q('.agent-chats').click();await tick();q('.agent-list button').click();await tick();
  assert.equal(doc.querySelectorAll('.agent-answer').length,3);
  assert.match(q('.agent-log').textContent,/Фоновый ответ.*Второй результат/s);
  assert.deepEqual(sends,[['qwen','Обзор','']]);
 }finally{dom.window.close();}
});

test('Markdown — PlantUML, puml и Mermaid в одном документе, ошибки и смена вкладки',async()=>{
 const context='@startuml\nactor "Пользователь / SDK" as U\ncomponent "Сервис" as S\ncloud "A & B" as P\nU --> S\nS --> P\n@enduml';
 const usecase='@startuml\nleft to right direction\nactor A\nrectangle "Сервис" {\nusecase "Сохранить" as UC1\n}\nA --> UC1\n@enduml';
 const fence=(lang,source)=>['```'+lang,source,'```'].join('\n');
 const text=['# Схемы',fence('plantuml',context),fence('PlantUML',context),fence('puml',usecase),
  fence('plantuml','ошибка'),fence('plantuml','чужой адрес'),fence('mermaid','graph LR\nA-->B'),fence('text',context)].join('\n\n');
 const url='data:image/svg+xml;base64,PHN2Zy8+',calls=[],jobs=[];
 let release;
 const {dom,doc,editor,window,click}=setup({
  Open:async()=>({path:'/note.md',text}),
  RenderPlantUML:async source=>{
   calls.push(source);
   if(source==='ошибка')throw Error('<img src=x>');
   if(source==='чужой адрес')return 'https://example.test/x.svg';
   if(source==='поздно')return new Promise(done=>{release=done;});
   return url;
  },
 },{},w=>{
  w.HTMLImageElement.prototype.decode=async function(){
   Object.defineProperties(this,{naturalWidth:{value:700},naturalHeight:{value:320}});
  };
  w.fetch=async()=>({ok:true,arrayBuffer:async()=>new ArrayBuffer(1)});
  w.URL.createObjectURL=()=>'blob:engine';w.URL.revokeObjectURL=()=>{};
  w.Worker=class{
   postMessage(job){jobs.push(job.source);this.onmessage({data:{url,width:360,height:150}});}
   terminate(){}
  };
 });
 const wait=()=>new Promise(resolve=>setTimeout(resolve,260));
 const q=selector=>doc.querySelector(selector);
 const enter=value=>{editor.value=value;editor.dispatchEvent(new window.Event('input'));};
 try{
  click('open');await tick();await wait();
  assert.equal(editor.value,text);
  assert.deepEqual(calls,[context,usecase,'ошибка','чужой адрес']);
  assert.deepEqual(jobs,['graph LR\nA-->B']);
  assert.equal(doc.querySelectorAll('#preview img[alt="Схема PlantUML"]').length,3);
  assert.equal(doc.querySelectorAll('#preview img').length,4);
  assert.equal(q('#preview code.language-text').textContent.trim(),context);
  assert.equal(q('#preview code.language-plantuml').textContent.trim(),'ошибка');
  assert.match(q('#preview .mermaid-error').textContent,/PlantUML · <img src=x>/);
  assert.match(q('#preview').textContent,/Некорректный ответ PlantUML/);
  const image=q('#preview button img');
  assert.equal(image.width,700);
  image.click();
  const dialog=q('dialog.mermaid-dialog');
  assert.equal(dialog.getAttribute('aria-label'),'Схема PlantUML');
  assert.equal(dialog.querySelector('img').src,url);
  dialog.close();
  enter('# Изменение\n\n'+text);
  assert.equal(doc.querySelectorAll('#preview img').length,4);
  assert.equal(calls.length,4);
  enter(fence('plantuml','поздно'));await wait();
  click('new');await tick();release(url);await tick();
  assert.equal(q('#preview img'),null);
  assert.equal(editor.value,'');
 }finally{dom.window.close();}
});

test('Архитектура агентов — следом за инструкцией, оглавление и схемы в одной вкладке',async()=>{
 const writes=[],schemes=[];
 const {dom,doc,editor,window,click}=setup({
  Save:async()=>writes.push('save'),
  RenderPlantUML:async text=>{schemes.push(text);return 'data:image/svg+xml;base64,PHN2Zy8+';},
 },{},w=>{
  w.HTMLImageElement.prototype.decode=async()=>{};
  w.fetch=async()=>({ok:true,arrayBuffer:async()=>new ArrayBuffer(1)});
  w.URL.createObjectURL=()=>'blob:engine';w.URL.revokeObjectURL=()=>{};
  w.Worker=class{
   postMessage(job){
    schemes.push(job.source);
    this.onmessage({data:{url:'data:image/svg+xml;base64,PHN2Zy8+',width:450,height:300}});
   }
   terminate(){}
  };
 });
 try{
  const q=selector=>doc.querySelector(selector);
  editor.value='Мой файл';editor.dispatchEvent(new window.Event('input'));
  const button=q('nav [data-command=agentManual]').nextElementSibling;
  assert.equal(button.dataset.command,'agentArchitecture');
  assert.equal(button.textContent.trim(),'Архитектура агентов');
  assert.equal(button.nextElementSibling.dataset.command,'about');
  button.click();await tick();
  assert.equal(q('#manual-navigation .panel-title').textContent,'Архитектура агентов');
  const headings=[...doc.querySelectorAll('#preview h1,#preview h2')].map(h=>h.textContent);
  assert.deepEqual([...doc.querySelectorAll('#manual-contents button')].map(b=>b.textContent),headings);
  assert.ok(headings.includes('Где остаются данные'));
  assert.match(q('#preview').textContent,/Agent Harness/);
  await new Promise(resolve=>setTimeout(resolve,300));
  assert.deepEqual(schemes.map(text=>text.split('\n')[0]),['flowchart TB','@startuml','flowchart TB']);
  assert.equal(doc.querySelectorAll('#preview .mermaid-preview img').length,3);
  assert.equal(q('#preview .mermaid-error'),null);
  for(const name of ['agentArchitecture','edit','save','saveAs'])await window.nativeCommand(name);
  assert.equal(doc.querySelectorAll('#tabs .tab').length,2);
  assert.equal(q('main').dataset.mode,'preview');
  assert.ok(editor.readOnly);
  assert.deepEqual(writes,[]);
  click('closeTab');await tick();
  assert.equal(editor.value,'Мой файл');
 }finally{dom.window.close();}
});

test('Панели клиентов — вкладки и отмена при переходе А → Б → А в собранном окне',async()=>{
 const cancelled=[],loads=[];
 const commands={
  WorkspaceList:async()=>['/first','/second'],WorkspaceLast:async()=>'/first',
  WorkspaceOpen:async root=>({root,plain:true,nodes:[]}),
  RestoreWorkspaceSession:async root=>({documents:[{path:root+'/a.md',text:'# Текст'}]}),
  ClientList:async(root,kind)=>{
   loads.push([root,kind]);
   return [{id:root+kind,name:'Сервер',engine:kind==='db'?'postgres':kind,driver:'go'}];
  },
  DatabasePrepare:async(_,text)=>({text}),
  DatabaseRun:()=>new Promise(()=>{}),
  ClientCancel:async(...args)=>{cancelled.push(args);},
 };
 const {dom,doc,window,editor}=setup(commands,{'stroka.active-panel':'space'});
 const press=async id=>{doc.querySelector('#'+id+'-shortcut').click();await tick();};
 const change=async path=>{pickWorkspace(doc,path);await tick();await tick();};
 try{
  await tick();await tick();
  await press('db');
  const panel=doc.querySelector('#client-tools');
  panel.querySelector('.client-actions button').click();
  const sql=panel.querySelector('textarea');
  sql.value='select 42';
  sql.dispatchEvent(new window.Event('input'));
  panel.querySelector('.client-query-bar button').click();
  assert.ok(panel.querySelector('.client-stop:not(:disabled)'));
  editor.value='# Продолжаю работать';
  editor.dispatchEvent(new window.Event('input'));
  assert.equal(editor.value,'# Продолжаю работать');
  await press('kafka');await press('k8s');await press('db');
  assert.equal(cancelled.length,0);
  assert.equal(panel.querySelector('textarea').value,'select 42');
  await change('/second');
  assert.equal(panel.querySelector('textarea'),null);
  assert.deepEqual(cancelled[0].slice(0,2),['/first','db']);
  assert.deepEqual(loads.at(-1),['/second','db']);
  await change('/first');
  assert.equal(panel.querySelector('textarea').value,'select 42');
  assert.ok(!panel.querySelector('.client-stop:not(:disabled)'));
  await press('db');
  assert.ok(panel.hidden);
 }finally{dom.window.close();}
});

test('Справка — отдельные инструкции БД, Kafka и Kubernetes с оглавлениями',async()=>{
 const {dom,doc,window,editor}=setup();
 try{
  for(const [id,title,folder,section] of [
   ['databaseManual','Базы данных','.db','MongoDB'],
   ['kafkaManual','Kafka','.kafka','Чтение сообщений'],
   ['kubernetesManual','Kubernetes','.k8s','Поды и журнал контейнера'],
  ]){
   const menu=doc.querySelector('nav [data-command='+id+']');
   assert.equal(menu.closest('details').querySelector('summary').textContent,'Справка');
   assert.equal(menu.textContent.trim(),title);
   menu.click();await tick();
   const preview=doc.querySelector('#preview');
   assert.equal(preview.querySelector('h1').textContent,title);
   assert.ok(preview.textContent.includes('.stroka/'+folder+'/'));
   assert.ok(preview.textContent.includes('Ctrl+V'));
   const labels=[...doc.querySelectorAll('#manual-contents button')].map(b=>b.textContent);
   assert.ok(labels.includes(section));
   assert.deepEqual(labels,[...preview.querySelectorAll('h1,h2,h3')].map(h=>h.textContent));
   assert.equal(editor.readOnly,true);
   const count=doc.querySelectorAll('#tabs .tab').length;
   await window.nativeCommand(id);
   assert.equal(doc.querySelectorAll('#tabs .tab').length,count);
  }
 }finally{dom.window.close();}
});

test('Контекст вкладки — Петя получает проверенный снимок, права проверяются перед отправкой',async()=>{
 const sends=[],auth=[];
 const {dom,doc,window}=setup({
  WorkspaceLast:async()=>'/ws',WorkspaceOpen:async root=>({root,plain:true,nodes:[]}),
  RestoreWorkspaceSession:async()=>({documents:[]}),
  AgentSettings:async()=>({controls:[]}),
  AgentSend:async(...args)=>{sends.push(args);return {chat:'test',text:'ok'};},
  ClientList:async()=>({items:[{id:'one',name:'Аналитика',engine:'postgres',allowAgents:true,agentVersion:'session-version',user:'reader',host:'private-host'}]}),
  DatabasePrepare:async(_,text)=>({text}),
  DatabaseRun:async()=>({columns:['id','password','Документ','Заголовки'],rows:[['42','server-secret','{"password":"inline-mongo"}','Authorization: Bearer inline-auth']]}),
  ClientCredentials:async(...args)=>{auth.push(args);return {password:'auth-test'};},
 });
 try{
  const q=selector=>doc.querySelector(selector);
  await tick();await tick();
  q('#db-shortcut').click();await tick();
  q('.client-actions button').click();
  const sql=q('.db-editor textarea');
  sql.value='SELECT 42';sql.dispatchEvent(new window.Event('input'));
  q('.client-query-bar button').click();await tick();
  q('#agents-toggle').click();await tick();
  async function attach(allow){
   q('.agent-add').click();q('.agent-client-context').click();
   const dialog=q('.client-context-dialog[open]');
   assert.ok(dialog.open);
   const preview=dialog.querySelector('textarea').value;
   assert.match(preview,/SELECT 42/);assert.match(preview,/скрыто/);
   assert.doesNotMatch(preview,/private-host|reader|server-secret|inline-mongo|inline-auth|session-version/);
   if(allow)dialog.querySelector('input').click();
   dialog.querySelector('.primary').click();await tick();
   assert.equal(q('.agent-attachments').hidden,false);
  }
  async function send(){
   const input=q('#agents textarea');
   input.value='Объясни';input.oninput();
   q('.agent-send').click();await tick();await tick();
  }
  await attach(false);
  q('.agent-attachments button').click();
  assert.ok(q('.agent-attachments').hidden);
  await attach(false);
  sql.value='SELECT 99';sql.dispatchEvent(new window.Event('input'));
  await send();
  assert.equal(auth.length,0);
  assert.match(sends[0][3],/SELECT 42/);
  assert.doesNotMatch(sends[0][3],/SELECT 99|auth-test|server-secret|private-host|inline-mongo|inline-auth|session-version/);
  await attach(true);
  assert.equal(auth.length,0);
  await send();
  assert.deepEqual(auth,[['/ws','db','one','session-version']]);
  assert.match(sends[1][3],/auth-test/);
  assert.doesNotMatch(sends[1][3],/session-version|inline-mongo|inline-auth|server-secret/);
  assert.doesNotMatch(q('#agents').textContent,/auth-test/);
  assert.doesNotMatch(JSON.stringify(window.localStorage),/auth-test|server-secret|session-version/);
 }finally{dom.window.close();}
});

test('Контекст вкладки — терминал получает одну строку без Enter и управляющих символов',async()=>{
 const writes=[];
 const {dom,doc}=terminalSetup({visible:true,count:1},{
  WorkspaceLast:async()=>'/ws',WorkspaceOpen:async root=>({root,plain:true,nodes:[]}),
  RestoreWorkspaceSession:async()=>({documents:[]}),
  ClientList:async()=>({items:[{id:'id',name:'Журнал',engine:'k8s'}]}),
  KubernetesRun:async()=>({columns:['Имя','Журнал'],rows:[['test\n\x1b[31m\u2028','token=cluster-secret']]}),
  TerminalWrite:async(id,text)=>writes.push(text),
 });
 try{
  await tick();await tick();
  doc.querySelector('#k8s-shortcut').click();await tick();
  doc.querySelector('.client-actions button').click();await tick();
  doc.querySelector('.client-send-terminal').click();await tick();
  const preview=doc.querySelector('.client-context-dialog');
  assert.ok(preview.querySelector('input').disabled);
  assert.equal(writes.length,0);
  preview.querySelector('.primary').click();await tick();await tick();
  assert.match(writes.join(''),/test/);
  assert.doesNotMatch(writes.join(''),/cluster-secret/);
  assert.doesNotMatch(writes.join(''),/[\x00-\x1f\x7f-\x9f\u2028\u2029]/);
  assert.ok(doc.querySelector('#client-tools').hidden);
 }finally{dom.window.close();}
});

test('Дерево — кратковременные каталоги в корне не сдвигают строки', {timeout:5000}, async()=>{
 const directory=path=>({name:path.split('/').pop(),path,directory:true});
 const scope={id:1,path:'/ws',roots:[]};
 const src={...directory('src'),children:[directory('src/.agents'),directory('src/.aws')]};
 const state=nodes=>({root:'/ws',nodes:[src,...nodes]});
 let disk=state([]),emit,read;
 const {dom,doc}=setup({
  WorkspaceLast:async()=>'/ws',WorkspaceOpen:async()=>disk,
  WorkspaceRefresh:async()=>{read?.();return disk;},
  RestoreWorkspaceSession:async()=>({documents:[]}),
  GitObserve:async()=>[scope],GitSnapshot:async()=>({changes:[]}),
 },{'stroka.active-panel':'space'},window=>{
  const on=window.runtime.EventsOn;
  window.runtime.EventsOn=(name,fn)=>{
   if(name==='project-changed')emit=fn;
   else return on(name,fn);
  };
 });
 const row=path=>doc.querySelector('#workspace-tree [data-path="'+path+'"]');
 const change=async(nodes,files,removed=[])=>{
  disk=state(nodes);
  const done=new Promise(resolve=>{read=resolve;});
  emit({scope,tree:true,files,removed});
  await done;await tick();
 };
 try{
  await tick();await tick();
  const tree=doc.querySelector('#workspace-tree');
  assert.ok(row('src/.agents'));assert.ok(row('src/.aws'));
  row('src').click();
  tree.scrollTop=94;
  const paths=['/ws/.agents','/ws/.aws'];
  const hidden=[directory('.agents'),directory('.aws')];
  for(let i=0;i<2;i++){
   await change(hidden,paths);
   assert.equal(row('.agents'),null);assert.equal(row('.aws'),null);
   await change([],paths,paths);
   assert.equal(doc.querySelector('#workspace-tree'),tree);
   assert.equal(tree.scrollTop,94);
   assert.ok(row('src').classList.contains('selected'));
   assert.equal(row('src').parentElement.open,false);
  }
  await change([...hidden,directory('.agent'),{path:'note.md',name:'note.md'}],['/ws/note.md']);
  assert.ok(row('.agent'));assert.ok(row('note.md'));
  assert.equal(row('.agents'),null);assert.equal(row('.aws'),null);
  await change([{path:'.aws',name:'.aws'}],paths,paths);
  assert.ok(row('.aws').classList.contains('tree-file'));
 }finally{dom.window.close();}
});

function pinFixture(context){
 const {doc,window}=context;
 const order=()=>[...doc.querySelectorAll('#tabs [role=tab]')].map(button=>button.dataset.tabPath);
 const button=path=>[...doc.querySelectorAll('#tabs [role=tab]')].find(item=>item.dataset.tabPath===path);
 function choose(path,name){
  button(path).dispatchEvent(new window.MouseEvent('contextmenu',{bubbles:true,cancelable:true,button:2}));
  const item=[...doc.querySelectorAll('.workspace-context [role=menuitem]')].find(item=>item.textContent===name);
  assert.ok(item,name);
  item.click();
 }
 function caption(path,value,key='Enter'){
  button(path).dispatchEvent(new window.MouseEvent('dblclick',{bubbles:true}));
  const input=doc.querySelector('#tabs .tab-caption');
  assert.equal(doc.activeElement,input);
  input.value=value;
  if(key)input.dispatchEvent(new window.KeyboardEvent('keydown',{bubbles:true,cancelable:true,key}));
  else input.blur();
  assert.equal(doc.querySelector('#tabs input'),null);
 }
 return {button,order,choose,caption};
}

test('Закреплённые вкладки — подпись, путь, значок Пети, отмена ввода, открепление и оглавление',async()=>{
 const paths=['/ws/api/config.md','/ws/web/config.md'];
 const app=setup({
  WorkspaceLast:async()=>'/ws',WorkspaceOpen:async root=>({root,plain:true,nodes:[]}),
  RestoreWorkspaceSession:async()=>({documents:paths.map((path,i)=>({path,text:'Документ '+i}))}),
 });
 const {dom,doc,window,editor,click}=app;
 try{
  await tick();
  const {button,order,choose,caption}=pinFixture(app),path=paths[1];
  choose(path,'Закрепить');
  assert.deepEqual(order(),[path,paths[0]]);
  assert.equal(editor.value,'Документ 0');
  const pin=button(path);
  assert.equal(pin.textContent,'web/config.md');
  assert.equal(pin.querySelector('svg').outerHTML,doc.querySelector('.agent-pin svg').outerHTML);
  pin.click();await tick();
  assert.equal(button(path),pin);
  assert.equal(editor.value,'Документ 1');
  caption(path,'  <b>  ');
  assert.equal(pin.textContent,'<b>');
  assert.equal(pin.dataset.hint,path);
  assert.equal(pin.querySelector('b'),null);
  caption(path,'Отменено','Escape');
  caption(path,'Отменено',null);
  assert.equal(pin.textContent,'<b>');
  caption(path,'   ');
  assert.equal(pin.textContent,'web/config.md');
  caption(path,'W');
  assert.equal(editor.value,'Документ 1');
  assert.equal(doc.querySelector('#state').dataset.hint,path);
  choose(path,'Открепить');
  assert.equal(button(path).textContent,'web/config.md');
  assert.equal(button(path).closest('.pinned'),null);
  choose(path,'Закрепить');
  assert.equal(button(path).textContent,'web/config.md');
  click('manual');await tick();
  assert.ok([...doc.querySelectorAll('#manual-navigation button')].some(item=>item.textContent==='Закреплённые вкладки'));
  const manual=doc.querySelector('#tabs .active [role=tab]');
  manual.dispatchEvent(new window.MouseEvent('contextmenu',{bubbles:true,cancelable:true}));
  assert.equal(doc.querySelector('.workspace-context'),null);
 }finally{dom.window.close();}
});

test('Закреплённые вкладки — границы перетаскивания, независимые подписи общих файлов и перезапуск',async()=>{
 const paths=['/shared/a.md','/shared/b.md','/shared/c.md','/shared/d.md'];
 const [a,b,c,d]=paths;
 const sessions=new Map();
 const bridge={
  WorkspaceLast:async()=>'/one',WorkspaceList:async()=>['/one','/two'],
  WorkspaceOpen:async root=>({root,plain:true,nodes:[]}),
  RestoreWorkspaceSession:async root=>({documents:(sessions.get(root)||paths).map(path=>({path,text:'Текст документа'})),activePath:a}),
  RememberWorkspaceSession:async(root,list)=>sessions.set(root,[...list]),
 };
 const first=setup(bridge,{'stroka.active-panel':'space'});
 let preferences;
 try{
  await tick();
  const {order,choose,caption,button}=pinFixture(first);
  choose(c,'Закрепить');caption(c,'Сборка');
  choose(d,'Закрепить');
  assert.deepEqual(order(),[c,d,a,b]);
  const {bar,geometry,pointer}=tabDragFixture(first);
  function drag(path,to){
   geometry();
   pointer(button(path),'pointerdown',order().indexOf(path)*100+50);
   pointer(bar,'pointermove',to);
   pointer(bar,'pointerup',to);
  }
  drag(c,405);
  assert.deepEqual(order(),[d,c,a,b]);
  drag(b,5);
  assert.deepEqual(order(),[d,c,b,a]);
  await tick();
  pickWorkspace(first.doc,'/two');await tick();
  assert.deepEqual(order(),paths);
  assert.equal(button(c).textContent,'c.md');
  choose(c,'Закрепить');caption(c,'Тест');
  pickWorkspace(first.doc,'/one');await tick();
  assert.equal(button(c).textContent,'Сборка');
  await first.window.nativeCommand('close');
  preferences={...first.window.localStorage};
  assert.ok(!JSON.stringify(preferences).includes('Текст документа'));
 }finally{first.dom.window.close();}
 const second=setup(bridge,preferences);
 try{
  await tick();
  const {order,button,choose}=pinFixture(second);
  assert.deepEqual(order(),[d,c,b,a]);
  assert.equal(button(c).textContent,'Сборка');
  choose(d,'Открепить');
  assert.deepEqual(order(),[c,d,b,a]);
  pickWorkspace(second.doc,'/two');await tick();
  assert.deepEqual(order(),[c,a,b,d]);
  assert.equal(button(c).textContent,'Тест');
 }finally{second.dom.window.close();}
});

test('Закреплённые вкладки — отмена закрытия черновика сохраняет подпись, успешное закрытие её сбрасывает',async()=>{
 const path='/ws/note.md';
 const app=setup({
  WorkspaceLast:async()=>'/ws',WorkspaceOpen:async root=>({root,plain:true,nodes:[]}),
  RestoreWorkspaceSession:async()=>({documents:[{path,text:'Исходник'}]}),
  Open:async()=>({path,text:'Исходник'}),
 });
 const {dom,doc,editor,window,click}=app;
 try{
  await tick();
  const {choose,caption,button}=pinFixture(app);
  choose(path,'Закрепить');caption(path,'N');
  editor.value='Черновик';
  editor.dispatchEvent(new window.Event('input'));
  assert.ok(button(path).classList.contains('unsaved'));
  choose(path,'Закрыть вкладку');
  assert.ok(doc.querySelector('#confirm').open);
  doc.querySelector('[data-answer=cancel]').click();await tick();
  assert.equal(button(path).textContent,'N');
  assert.equal(editor.value,'Черновик');
  click('closeTab');
  doc.querySelector('[data-answer=discard]').click();await tick();
  assert.equal(button(path),undefined);
  click('open');await tick();
  assert.equal(button(path).textContent,'note.md');
  assert.equal(button(path).closest('.pinned'),null);
 }finally{dom.window.close();}
});

test('Дерево — пять минут для каждого нового каталога, сброс при повторе и смене пространства', {timeout:5000}, async()=>{
 const dir=path=>({name:path,path,directory:true});
 const first={id:1,path:'/repo/one',roots:[]},second={id:2,path:'/repo/two',roots:[]};
 const scopes=[first,second];
 let now=0,root=first.path,nodes=[dir('.agents')],emit,hold,resolve,onRead;
 const timers=new Set();
 const snapshot=()=>({root,plain:true,nodes});
 const {dom,doc,window}=setup({
  WorkspaceEntries:async()=>scopes.map(({path})=>({root:path,plain:true})),
  WorkspaceLast:async()=>root,
  WorkspaceOpen:async path=>{root=path;return snapshot();},
  WorkspaceRefresh:async()=>{onRead?.();return hold?new Promise(done=>{resolve=done;}):snapshot();},
  RestoreWorkspaceSession:async()=>({documents:[]}),
  GitObserve:async path=>scopes.filter(scope=>scope.path===path),GitSnapshot:async()=>({changes:[]}),
 },{'stroka.active-panel':'space'},w=>{
  const on=w.runtime.EventsOn;
  w.runtime.EventsOn=(name,fn)=>{
   if(name==='project-changed')emit=fn;
   else return on(name,fn);
  };
  const set=w.setTimeout,clear=w.clearTimeout;
  w.performance.now=()=>now;
  w.setTimeout=(fn,ms,...args)=>{
   if(ms!==300_000)return set(fn,ms,...args);
   const item={fn,due:now+ms};
   timers.add(item);
   return item;
  };
  w.clearTimeout=id=>{if(!timers.delete(id))clear(id);};
 });
 const advance=async at=>{
  now=at;
  for(const item of timers)if(item.due<=at){timers.delete(item);item.fn();}
  await tick();
 };
 const row=path=>doc.querySelector('#workspace-tree [data-path="'+path+'"]');
 const refresh=async(...names)=>{
  nodes=names.map(dir);
  doc.querySelector('#space [aria-label="Обновить дерево"]').click();await tick();
 };
 try{
  await tick();await tick();
  assert.ok(row('.agents'));assert.equal(timers.size,0);
  await refresh('.aws');
  assert.equal(row('.agents'),null);assert.equal(row('.aws'),null);
  await advance(50_000);await refresh('.agents','.aws');
  assert.equal(timers.size,2);
  // Наблюдатель свёл удаление и повторное создание в одну пачку.
  await advance(100_000);
  emit({scope:first,tree:true,files:[root+'/.agents'],removed:[root+'/.agents']});
  await new Promise(done=>{onRead=done;});await tick();
  await advance(299_999);await refresh('.agents','.aws');
  assert.equal(row('.agents'),null);assert.equal(row('.aws'),null);
  await advance(300_000);
  assert.ok(row('.aws'));assert.equal(row('.agents'),null);
  await advance(350_000);assert.equal(row('.agents'),null);
  // Ручное чтение началось до срока. Пока ответ шёл, каталог исчез
  // без уведомления. Проверка по таймеру должна перечитать дерево.
  await advance(399_999);
  hold=true;
  await refresh('.agents','.aws');
  const stale=snapshot();
  nodes=[dir('.aws')];
  await advance(400_000);
  hold=false;
  resolve(stale);await tick();
  assert.equal(row('.agents'),null);
  await new Promise(done=>{onRead=done;});await tick();
  assert.equal(row('.agents'),null);
  assert.equal(timers.size,0);
  await refresh('.agents','.aws');
  hold=true;resolve=null;
  const previous=snapshot();
  await advance(700_000);
  assert.equal(typeof resolve,'function');
  nodes=[dir('.agents')];
  pickWorkspace(doc,second.path);await tick();await tick();
  resolve(previous);await tick();
  assert.ok(row('.agents'));assert.equal(row('.aws'),null);
  hold=false;
  await refresh('.agents','.aws');
  assert.equal(timers.size,1);
  window.dispatchEvent(new window.Event('beforeunload'));
  assert.equal(timers.size,0);
  await advance(1_000_000);assert.equal(row('.aws'),null);
 }finally{dom.window.close();}
});

test('Закреплённые вкладки — сохранение под другим именем переносит подпись на новый путь',async()=>{
 const original='/ws/old.md',renamed='/ws/new.md';
 const app=setup({
  WorkspaceLast:async()=>'/ws',WorkspaceOpen:async root=>({root,plain:true,nodes:[]}),
  RestoreWorkspaceSession:async()=>({documents:[{path:original,text:'Файл'}]}),
  Save:async(path,text,saveAs)=>({path:saveAs?renamed:path,text}),
 });
 const {dom,window,click}=app;
 try{
  await tick();
  const {choose,caption,button}=pinFixture(app);
  choose(original,'Закрепить');caption(original,'X');
  click('saveAs');await tick();
  assert.equal(button(original),undefined);
  assert.equal(button(renamed).textContent,'X');
  assert.equal(button(renamed).dataset.hint,renamed);
  const views=JSON.parse(window.localStorage.getItem('stroka.tab-views:/ws'));
  assert.equal(views[renamed].pin,'X');
  assert.equal(views[original],undefined);
 }finally{dom.window.close();}
});

const replyExample='Как показывать новые `.agents` и `.aws` в корне пространства?\n\n- Скрывать до обновления\n- Показывать через **5 минут**\n- Всегда скрывать';

test('Варианты Пети — клавиатура и мышь отправляют только выбранный ответ',async()=>{
 const sends=[];
 const {dom,doc,window}=setup({
  RestoreSession:async()=>({documents:[{path:'/ws/file.md',text:''}]}),
  AgentSettings:async()=>({controls:[]}),
  AgentSend:async(...args)=>{sends.push(args);return {chat:'code',text:sends.length<4?replyExample:'Готово'};},
 });
 try{
  const q=s=>doc.querySelector('#agents '+s);
  await tick();await tick();doc.querySelector('#agents-toggle').click();await tick();
  const input=q('textarea');
  const key=(key,mods={})=>doc.activeElement.dispatchEvent(new window.KeyboardEvent('keydown',{bubbles:true,cancelable:true,key,...mods}));
  input.value='Уточни';input.oninput();q('.agent-send').click();await tick();
  assert.equal(doc.querySelectorAll('.agent-reply').length,3);
  assert.equal(q('.agent-reply strong').textContent,'5 минут');
  key('ArrowUp');assert.equal(doc.activeElement,q('.agent-reply'));
  key('ArrowDown');assert.equal(doc.activeElement.textContent,'Показывать через 5 минут');
  key('Escape');assert.equal(doc.activeElement,input);
  key('ArrowUp');key('ArrowDown');key('Enter');await tick();
  assert.equal(sends[1][3],'Показывать через 5 минут');
  assert.equal(sends[1][4],'code');
  assert.equal(doc.querySelectorAll('.agent-reply').length,3);
  input.value='Отдельный черновик';input.oninput();
  q('.agent-add').click();q('.agent-current-file').click();
  input.focus();
  key('ArrowUp');assert.equal(doc.activeElement,input);
  const old=q('.agent-reply');
  old.click();old.click();await tick();
  assert.equal(sends.length,3);
  assert.equal(sends[2][3],'Скрывать до обновления');
  assert.equal(input.value,'Отдельный черновик');
  assert.ok(q('.agent-attachments button'));
  key('3',{altKey:true,code:'Digit3'});await tick();
  assert.equal(sends[3][3],'Всегда скрывать');assert.equal(q('.agent-reply'),null);
  assert.equal(input.value,'Отдельный черновик');assert.ok(q('.agent-attachments button'));
 }finally{dom.window.close();}
});

test('Варианты Пети — уточнение из потока, запрос прав, карточки инструментов и защита от повтора',async()=>{
 let emit,finish,id;
 const steers=[];
 const {dom,doc}=setup({
  RestoreSession:async()=>({documents:[{path:'/ws/file.md',text:''}]}),
  AgentSettings:async()=>({controls:[]}),
  AgentSend:request=>{id=request;return new Promise(done=>{finish=done;});},
  AgentSteer:async(...args)=>{steers.push(args);return true;},
  AgentDecide:async()=>{},
 },{},w=>{
  const on=w.runtime.EventsOn;
  w.runtime.EventsOn=(name,cb)=>name==='agent-update'?emit=cb:on(name,cb);
 });
 try{
  const q=s=>doc.querySelector('#agents '+s);
  await tick();await tick();doc.querySelector('#agents-toggle').click();await tick();
  const input=q('textarea');
  input.value='Спроси';input.oninput();q('.agent-send').click();
  emit({id,kind:'text',text:replyExample.slice(0,20)});
  emit({id,kind:'text',text:replyExample.slice(20)});
  await new Promise(resolve=>setTimeout(resolve,300));
  assert.equal(doc.querySelectorAll('.agent-reply').length,3);
  emit({id,kind:'permission',ticket:1,text:'pwd',choices:[{value:'once',name:'Один раз'}]});
  assert.equal(q('.agent-reply'),null);
  emit({id,kind:'permissionClosed'});
  emit({id,kind:'operation',text:JSON.stringify({id:'read',kind:'read',title:'Тест',state:'completed'})});
  await tick();await tick();
  const first=q('.agent-reply');
  first.click();first.click();await tick();
  assert.deepEqual(steers,[[id,'Скрывать до обновления']]);
  assert.equal(q('.agent-reply'),null);
  finish({chat:'code',text:replyExample});await tick();
  assert.equal(q('.agent-reply'),null);
 }finally{dom.window.close();}
});

test('Варианты Пети — код, ссылки, вложенные и обычные списки остаются текстом',async()=>{
 const examples=['Сделано\n\n- Первое\n- Второе','Почему?\n\n- [ ] A\n- [x] Б','Как?\n\n- [A](https://example.org)\n- Б',
  'Как?\n\n- A\n  - вложенный\n- Б','```\n'+replyExample+'\n```','Как?\n\n- A\n- Б\n\nРешение принято.'];
 const {dom,doc}=setup({
  RestoreSession:async()=>({documents:[{path:'/ws/file.md',text:''}]}),
  AgentSettings:async()=>({controls:[]}),AgentSend:async()=>({chat:'code',text:examples.shift()}),
 });
 try{
  await tick();await tick();doc.querySelector('#agents-toggle').click();await tick();
  const input=doc.querySelector('#agents textarea');
  for(const sample of [...examples]){
   input.value='Проверь';input.oninput();doc.querySelector('.agent-send').click();await tick();
   assert.equal(doc.querySelector('.agent-reply'),null,sample);
  }
  assert.equal(examples.length,0);
 }finally{dom.window.close();}
});

async function voiceFixture(t,methods={}){
 const starts=[],finishes=[],cancels=[],sent=[],events={};
 const app=setup({
  WorkspaceLast:async()=>'/ws',WorkspaceList:async()=>['/ws','/other'],
  WorkspaceOpen:async root=>({root,plain:true,nodes:[]}),
  RestoreWorkspaceSession:async root=>({documents:[{path:root+'/note.md',text:'Исходник'}]}),
  RememberWorkspaceSession:async()=>{},AgentAvailability:async()=>({codex:true,qwen:true}),
  AgentSettings:async()=>({controls:[]}),
  AgentVoiceStart:async id=>{starts.push(id);return methods.start?.(id);},
  AgentVoiceFinish:async id=>{finishes.push(id);return methods.finish?.(id);},
  AgentVoiceCancel:async id=>{cancels.push(id);},
  AgentChooseFiles:methods.files,
  AgentSend:async(...args)=>{sent.push(args);return methods.send?methods.send(...args):{chat:'main',text:'Готово'};},
 },{'stroka.active-panel':'space'},w=>{
  const on=w.runtime.EventsOn;
  w.runtime.EventsOn=(name,handler)=>{events[name]=handler;return on(name,handler);};
 });
 const {doc,window}=app;
 t.after(()=>app.dom.window.close());
 const q=s=>doc.querySelector(s);
 await tick();q('#agents-toggle').click();await tick();
 const input=q('#agents textarea'),mic=q('.agent-mic'),submit=q('.agent-send'),wave=q('.agent-voice-wave');
 assert.ok(!mic.hidden&&!mic.disabled);
 const type=value=>{input.value=value;input.dispatchEvent(new window.Event('input'));};
 const press=key=>input.dispatchEvent(new window.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
 return {...app,q,input,mic,wave,submit,starts,finishes,cancels,sent,type,press,
  state:events['agent-voice-state'],level:events['agent-voice-level']};
}

test('Диктовка Пети — живая шкала, тишина, отправка вместе с текстом и файлом без дублей',async t=>{
 let resolve;
 const {mic,input,submit,wave,starts,finishes,sent,type,q,state,level}=await voiceFixture(t,{
  finish:()=>new Promise(done=>{resolve=done;}),
 });
 type('Проверь');
 q('.agent-add').click();q('.agent-current-file').click();
 mic.click();await tick();
 assert.match(mic.textContent,/● REC 00:00/);
 assert.equal(starts.length,1);
 assert.ok(!submit.disabled&&!wave.hidden);
 const curve=()=>wave.querySelector('path').getAttribute('d');
 const silence=curve(),id=starts[0];
 level('другой',1);level(id,NaN);level(id,0);
 assert.equal(curve(),silence);
 level(id,.75);
 assert.notEqual(curve(),silence);
 assert.equal(wave.getAttribute('aria-valuenow'),'75');
 const peak=curve();
 level(id,0);
 assert.notEqual(curve(),peak);
 assert.notEqual(curve(),silence);
 for(let i=0;i<64;i++)level(id,0);
 assert.equal(curve(),silence);
 submit.click();submit.click();
 assert.deepEqual(finishes,[id]);
 assert.equal(input.value,'Проверь');
 assert.ok(input.readOnly&&submit.disabled&&wave.hidden);
 assert.match(q('.agent-voice-info').textContent,/загрузка модели/);
 state('другой','error','Старая ошибка');
 state(id,'progress','Подготовка <b>модели</b>');
 assert.equal(q('.agent-voice-info').textContent,'Подготовка <b>модели</b>');
 assert.equal(q('.agent-voice-info b'),null);
 resolve('  результат  ');await tick();
 assert.equal(sent.length,1);
 assert.equal(sent[0][3],'Проверь\nрезультат\n\nФайлы для этого сообщения:\n"note.md"');
 assert.notEqual(sent[0][0],id);
 assert.equal(input.value,'');assert.equal(input.readOnly,false);
 assert.equal(mic.dataset.state,'idle');
 assert.ok(q('.agent-attachments').hidden);
});

test('Диктовка Пети — лимит и сигнал готовности останавливают запись без отправки, Enter отправляет один раз',async t=>{
 const {mic,submit,starts,finishes,sent,press,state,window,wave}=await voiceFixture(t,{finish:()=> 'Голос'});
 mic.click();await tick();
 const now=window.performance.now();
 window.performance.now=()=>now+120001;
 await new Promise(resolve=>setTimeout(resolve,1100));
 assert.equal(mic.dataset.state,'ready');
 assert.match(mic.textContent,/02:00/);
 assert.ok(wave.hidden&&!submit.disabled);
 assert.deepEqual(finishes,[]);assert.deepEqual(sent,[]);
 mic.click();mic.click();await tick();
 state(starts[0],'ready','');
 assert.equal(mic.dataset.state,'recording');
 state(starts[1],'ready','');
 assert.equal(mic.dataset.state,'ready');
 assert.deepEqual(sent,[]);
 press('Enter');press('Enter');await tick();
 assert.deepEqual(finishes,[starts[1]]);
 assert.equal(sent.length,1);
 assert.equal(sent[0][3],'Голос');
});

test('Диктовка Пети — Esc во время старта, отмена, ошибка и пустое распознавание не теряют черновик',async t=>{
 let resolve,count=0;
 const {mic,input,submit,starts,cancels,sent,press,type,state,q}=await voiceFixture(t,{
  start:()=>count++===0?new Promise(done=>{resolve=done;}):undefined,finish:()=> '   ',
 });
 type('Не отправляй отдельно');
 mic.click();assert.ok(submit.disabled);
 press('Escape');
 assert.equal(mic.dataset.state,'idle');assert.equal(q('#agents').hidden,false);
 resolve();await tick();
 assert.ok(cancels.includes(starts[0]));
 mic.click();await tick();mic.click();
 assert.ok(cancels.includes(starts[1]));
 mic.click();await tick();state(starts[2],'error','Микрофон отключён');
 assert.equal(mic.dataset.state,'idle');
 assert.match(q('.agent-status').textContent,/Микрофон отключён/);
 mic.click();await tick();submit.click();await tick();
 assert.match(q('.agent-status').textContent,/не распознана/);
 assert.equal(input.value,'Не отправляй отдельно');assert.deepEqual(sent,[]);
 assert.equal(new Set(starts).size,4);
});

test('Диктовка Пети — запоздалый результат не попадает в новый чат, другую папку или скрытую панель',async t=>{
 const completions=[];
 const {mic,submit,starts,cancels,sent,q,doc,type,input}=await voiceFixture(t,{
  finish:()=>new Promise(resolve=>completions.push(resolve)),
 });
 for(const action of [()=>q('.agent-new').click(),()=>q('.agent-hide').click(),()=>pickWorkspace(doc,'/other')]){
  mic.click();await tick();submit.click();
  action();await tick();
  assert.ok(cancels.includes(starts.at(-1)));
  if(q('#agents').hidden){q('#agents-toggle').click();await tick();}
  type('В другом месте');
  completions.shift()('Старое сообщение');await tick();
  assert.equal(input.value,'В другом месте');
  assert.deepEqual(sent,[]);
 }
});

test('Диктовка Пети — ошибки микрофона, распознавания и отправки сохраняют доступный текст',async t=>{
 let starts=0,finishes=0;
 const {mic,input,submit,q,type,sent}=await voiceFixture(t,{
  start(){if(!starts++)throw Error('Нет доступа');},
  finish(){if(!finishes++)throw Error('Нет модели');return 'диктовка';},
  send(){throw Error('Клиент отключён');},
 });
 type('Текст');
 mic.click();await tick();
 assert.match(q('.agent-status').textContent,/Нет доступа/);
 assert.equal(input.value,'Текст');
 mic.click();await tick();submit.click();await tick();
 assert.match(q('.agent-status').textContent,/Нет модели/);
 assert.equal(input.value,'Текст');assert.ok(!input.readOnly);
 mic.click();await tick();submit.click();await tick();
 assert.equal(input.value,'Текст\nдиктовка');
 assert.match(q('.agent-status').textContent,/Клиент отключён/);
 assert.equal(sent.length,1);
});

test('Диктовка Пети — опоздавшее вложение требует проверки, выход отменяет активную запись',async t=>{
 let finish,files;
 const {q,mic,submit,input,sent,window,starts,cancels}=await voiceFixture(t,{
  finish:()=>new Promise(resolve=>{finish=resolve;}),
  files:()=>new Promise(resolve=>{files=resolve;}),
 });
 mic.click();await tick();
 q('.agent-add').click();q('.agent-pick-files').click();
 submit.click();
 files(['/ws/late.md']);await tick();
 finish('Готово');await tick();
 assert.equal(input.value,'Готово');
 assert.match(q('.agent-status').textContent,/Проверьте/);
 assert.deepEqual(sent,[]);
 submit.click();await tick();
 assert.match(sent[0][3],/Готово[\s\S]*"late.md"/);
 mic.click();await tick();
 window.dispatchEvent(new window.Event('beforeunload'));
 assert.deepEqual(cancels,[starts.at(-1)]);
});

const trustChoices=[
 {value:'always',name:'Всегда'},{value:'deny',name:'Отказать'},
 {value:'once',name:'Один раз',autoApprove:true},{value:'session',name:'На сеанс'},
];

async function trustPanel(agent,commands={},preferences={}){
 const sends=[],answers=[],bells=[];
 let emit,finish;
 const app=setup({
  RestoreSession:async()=>({documents:[{path:'/ws/file.md',text:''}]}),
  AgentSettings:async()=>({controls:[]}),
  AgentSend:(...args)=>{sends.push(args);return new Promise(done=>{finish=done;});},
  AgentAnswer:async(...args)=>{answers.push(args);return true;},
  AgentBell:async()=>{bells.push(true);return true;},
  ...commands,
 },{'stroka.agent':agent,...preferences},w=>{
  const on=w.runtime.EventsOn;
  w.runtime.EventsOn=(name,cb)=>name==='agent-update'?emit=cb:on(name,cb);
 });
 const q=selector=>app.doc.querySelector(selector);
 await tick();await tick();q('#agents-toggle').click();await tick();
 const shield=q('.agent-trust'),input=q('#agents textarea');
 function send(){
  input.value='Проверь';input.oninput();q('.agent-send').click();
  return sends.at(-1)[0];
 }
 const event=(n,changes={})=>({kind:'permission',id:'permission-'+n,ticket:1,agent,root:'/ws',chat:'chat',
  text:'go test ./...',choices:trustChoices,...changes});
 return {...app,q,input,shield,send,sends,answers,bells,emit,event,finish:(text='Готово')=>finish({chat:'chat',text})};
}

for(const agent of ['codex','qwen','opencode','deepseek']){
 test('Доверие Пети — разовое разрешение и ручной выбор в '+agent,async()=>{
  const {dom,doc,q,shield,input,editor,send,sends,answers,bells,emit,event,finish}=await trustPanel(agent);
  try{
   assert.equal(shield.getAttribute('aria-label'),'Доверять агенту');
   assert.equal(shield.getAttribute('aria-pressed'),'false');
   assert.match(shield.dataset.hint,/Не доверять/);
   const id=send();
   emit({id,kind:'session',text:'chat'});
   editor.focus();
   emit(event(1));
   assert.ok(!q('.agent-permission').hidden&&!q('.agent-notice').hidden);
   assert.equal(bells.length,1);
   shield.click();
   assert.equal(shield.getAttribute('aria-pressed'),'true');
   assert.match(shield.dataset.hint,/снова спрашивать/);
   emit(event(1));
   assert.deepEqual(answers,[]);
   q('.agent-deny').click();await tick();
   emit(event(1,{kind:'permissionClosed'}));
   input.value='Черновик';input.oninput();
   q('.agent-add').click();q('.agent-current-file').click();
   editor.focus();
   emit(event(2));emit(event(2));await tick();
   emit(event(2,{kind:'permissionClosed'}));emit(event(2));
   assert.deepEqual(answers,[['permission-1',1,'deny'],['permission-2',1,'once']]);
   assert.equal(doc.activeElement,editor);
   assert.ok(q('.agent-permission').hidden&&q('.agent-notice').hidden);
   assert.equal(bells.length,1);
   finish('Продолжить?\n\n- Да\n- Нет');await tick();
   assert.equal(doc.querySelectorAll('.agent-reply').length,2);
   assert.equal(sends.length,1);
   q('.agent-reply').click();
   assert.equal(sends[1][3],'Да');
   assert.equal(input.value,'Черновик');
   assert.ok(q('.agent-attachments button'));
   finish();await tick();
   shield.click();emit(event(3));
   assert.ok(!q('.agent-permission').hidden);
   assert.equal(answers.length,2);
  }finally{dom.window.close();}
 });
}

test('Доверие Пети — коды, область, повторы, отмена и ошибки передачи решения',async()=>{
 const calls=[];
 let complete;
 const {dom,q,input,shield,send,emit,finish,bells}=await trustPanel('codex',{
  AgentAnswer:async(...args)=>{
   calls.push(args);
   if(args[1]===7)return false;
   if(args[1]===8&&args[2]==='once')throw Error('Сбой');
   if(args[1]===9)return new Promise(done=>{complete=done;});
   return true;
  },
  AgentStop:async()=>{},
 });
 try{
  shield.click();
  const id=send();
  const ask=(ticket,choices=trustChoices)=>emit({id,kind:'permission',text:'Разрешить один раз',ticket,choices});
  const once=trustChoices[2];
  const manual=[
   [{value:'once',name:'Разрешить один раз'}],
   [once,{value:'once-1'}],
   [{value:'turn'},{value:'session'},{value:'always'}],
   [{value:'session',autoApprove:true}],
   [once,null],
  ];
  for(const [index,choices] of manual.entries()){
   input.focus();
   ask(index+1,choices);
   assert.ok(!q('.agent-permission').hidden);
   emit({id,kind:'permissionClosed'});
  }
  assert.deepEqual(calls,[]);
  input.focus();
  ask(6);ask(6);await tick();ask(6);ask(1);
  assert.deepEqual(calls,[[id,6,'once']]);
  assert.ok(q('.agent-permission').hidden);
  assert.equal(dom.window.document.activeElement,input);
  q('.agent-hide').click();ask(7);await tick();
  assert.ok(!q('.agent-notice').hidden);
  assert.equal(bells.length,1);
  q('#agents-toggle').click();await tick();
  assert.equal(shield.getAttribute('aria-pressed'),'true');
  assert.match(q('.agent-status').textContent,/Повторите выбор/);
  emit({id,kind:'permissionClosed'});
  ask(8);await tick();ask(8);
  assert.ok(!q('.agent-permission').hidden);
  q('.agent-skip').click();await tick();
  ask(9);emit({id,kind:'permissionClosed'});complete(false);await tick();
  assert.ok(q('.agent-permission').hidden);
  assert.deepEqual(calls.map(c=>c.slice(1)),[[6,'once'],[7,'once'],[8,'once'],[8,'skip'],[9,'once']]);
  q('.agent-send').click();ask(10);
  assert.equal(shield.getAttribute('aria-pressed'),'false');
  finish();await tick();
  shield.click();ask(11);
  assert.equal(calls.length,5);
 }finally{dom.window.close();}
});

test('Доверие Пети — фоновые события строго своего чата, сброс при смене чата, агента и пространства',async()=>{
 const {dom,doc,q,shield,send,answers,emit,event,finish}=await trustPanel('opencode',agentWorkspaces(),{'stroka.active-panel':'space'});
 const request=(n,fields)=>event(n,{root:'/one',...fields});
 const off=()=>assert.equal(shield.getAttribute('aria-pressed'),'false');
 try{
  shield.click();send();finish();await tick();
  q('.agent-hide').click();
  emit(request(1));await tick();
  emit(request(1,{kind:'permissionClosed'}));emit(request(1));
  assert.deepEqual(answers,[['permission-1',1,'once']]);
  q('#agents-toggle').click();await tick();
  for(const [n,fields] of [[2,{chat:'other'}],[3,{chat:''}],[4,{ticket:2}]]){
   emit(request(n,fields));
   assert.ok(!q('.agent-permission').hidden);
   emit(request(n,{kind:'permissionClosed'}));
  }
  emit(request(5,{kind:'permissionClosed'}));emit(request(5));
  assert.ok(q('.agent-permission').hidden);
  q('.agent-new').click();await tick();off();
  shield.click();emit(request(6));
  assert.ok(!q('.agent-permission').hidden);
  emit(request(6,{kind:'permissionClosed'}));
  for(const name of ['qwen','opencode']){
   q('.agent-select').click();q('.agents-menu [data-agent='+name+']').click();await tick();off();
  }
  shield.click();send();finish();await tick();
  q('.agent-hide').click();pickWorkspace(doc,'/two');await tick();
  emit(request(7));await tick();
  assert.equal(answers.length,1);
  pickWorkspace(doc,'/one');await tick();
  if(q('#agents').hidden)q('#agents-toggle').click();
  await tick();off();
  assert.ok(!q('.agent-permission').hidden);
 }finally{dom.window.close();}
});

test('Доверие Пети — сбой первого хода и открытие пространства из каталога файла',async()=>{
 const {dom,doc,q,click,shield,emit}=await trustPanel('qwen',{
  ...agentWorkspaces(''),Open:async()=>({path:'/one/note.md',text:''}),
  AgentSend:async id=>{
   emit({id,kind:'session',text:'failed-chat'});
   throw Error('Связь прервана');
  },
 },{'stroka.active-panel':'space'});
 try{
  click('open');await tick();
  assert.equal(q('.agent-project').dataset.hint,'/one');
  shield.click();
  assert.equal(shield.getAttribute('aria-pressed'),'true');
  pickWorkspace(doc,'/one');await tick();
  assert.equal(q('.agent-project').dataset.hint,'/one');
  assert.equal(shield.getAttribute('aria-pressed'),'false');
  shield.click();
  assert.equal(shield.getAttribute('aria-pressed'),'true');
  const input=q('#agents textarea');
  input.value='Запуск';input.oninput();q('.agent-send').click();await tick();
  assert.match(q('.agent-status').textContent,/Связь прервана/);
  assert.equal(shield.getAttribute('aria-pressed'),'false');
 }finally{dom.window.close();}
});

test('Доверие Пети — очередь нового чата ждёт закрытия формы OpenCode',async()=>{
 const {dom,window,input,shield,send,sends,emit,event,finish}=await trustPanel('opencode');
 try{
  shield.click();
  const id=send();
  emit({id,kind:'session',text:'chat'});
  input.value='Уточнение';input.oninput();
  input.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Enter',ctrlKey:true,bubbles:true,cancelable:true}));
  emit(event(1));await tick();
  finish();await tick();
  assert.equal(sends.length,1);
  emit(event(1,{kind:'permissionClosed'}));await tick();
  assert.equal(sends.length,2);
  assert.equal(sends[1][3],'Уточнение');
  finish();await tick();
 }finally{dom.window.close();}
});

test('Доверие Пети — остановка загрузки истории и отключение клиента',async()=>{
 let cancel,reset;
 const {dom,q,shield}=await trustPanel('codex',{
  AgentChats:async()=>({chats:[{id:'other',title:'Другой чат'}]}),
  AgentLoad:()=>new Promise((resolve,reject)=>{cancel=()=>reject(Error('Отменено'));}),
  AgentStop:async()=>cancel(),
  AgentReset:()=>new Promise(done=>{reset=done;}),
 });
 try{
  shield.click();
  q('.agent-chats').click();await tick();
  q('.agent-list button').click();
  assert.ok(shield.disabled);
  q('.agent-send').click();await tick();
  assert.equal(shield.getAttribute('aria-pressed'),'false');
  assert.ok(!shield.disabled);
  shield.click();
  q('.agent-chats').click();await tick();
  q('.agent-disconnect').click();
  assert.ok(shield.disabled);
  reset();await tick();
  assert.ok(!shield.disabled);
  assert.equal(shield.getAttribute('aria-pressed'),'false');
 }finally{dom.window.close();}
});

test('при каждом запуске доступен ролик, пропуск не прерывает восстановление и не открывает чужие файлы',async()=>{
 for(const escape of [true,false]){
  let finish,opened=0;
  const {dom,doc,window,editor}=setup({
   RestoreSession:()=>new Promise(resolve=>{finish=resolve;}),
   Open:async()=>{opened++;},
  },{},undefined,true);
  try{
   const tour=doc.querySelector('#startup-tour'),buttons=tour.querySelectorAll('.tour-chapters button');
   assert.ok(tour.open);assert.equal(doc.activeElement,tour.querySelector('.tour-skip'));
   assert.equal(buttons.length,3);
   await window.nativeCommand('open');assert.equal(opened,0);
   const images=[];
   for(const [index,name] of ['space','agent','git','space'].entries()){
    const step=index%3;
    if(index)buttons[step].click();
    const image=tour.querySelector('img');
    assert.ok(image.src.includes('/tour/ru-'+name+'.gif?'));
    assert.equal(buttons[step].getAttribute('aria-pressed'),'true');
    images.push(image);
   }
   assert.notEqual(images[0].src,images[3].src);
   images[0].onerror();assert.ok(tour.open);
   if(escape)tour.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
   else tour.querySelector('.tour-skip').click();
   finish({documents:[{text:'мой сеанс',path:'/example/work.md'}]});
   await tick();
   assert.equal(doc.querySelector('#startup-tour'),null);
   assert.equal(editor.value,'мой сеанс');
   assert.equal(opened,0);
  }finally{dom.window.close();}
 }
});

test('при ограничении движения ролик ждёт запуска, ошибка ресурса не блокирует окно',()=>{
 const {dom,doc}=setup({}, {}, w=>{w.matchMedia=query=>({matches:query.includes('prefers-reduced-motion'),addEventListener(){},removeEventListener(){}});},true);
 try{
  const tour=doc.querySelector('#startup-tour');
  assert.equal(tour.querySelector('img'),null);
  tour.querySelector('.tour-screen button').click();
  tour.querySelector('img').onerror();
  assert.equal(doc.querySelector('#startup-tour'),null);
 }finally{dom.window.close();}
});

async function navigationTest(commands={},documents=[{path:'/ws/main.go',text:'package p\nfunc call() { ping() }'}],enabled=true){
 const listeners=[];
 const app=setup({
  WorkspaceLast:async()=>'/ws',WorkspaceOpen:async root=>({root,plain:true,nodes:[]}),
  RestoreWorkspaceSession:async()=>({documents,activePath:documents[0].path}),
  CodeAnalysis:async()=>{},CodeIndexStatus:async root=>({root,ready:true,files:2,symbols:3,skipped:0}),
  ...commands,
 },enabled?{'stroka.code-analysis:/ws':'true'}:{},window=>{
  const on=window.runtime.EventsOn;
  window.runtime.EventsOn=(name,cb)=>{if(name==='code-index-status')listeners.push(cb);else on(name,cb);};
 });
 const {window,editor,doc}=app;
 await tick();await tick();
 const key=(key,mods={},node=editor)=>node.dispatchEvent(new window.KeyboardEvent('keydown',{key,...mods,bubbles:true,cancelable:true}));
 const type=(node,value)=>{node.value=value;node.dispatchEvent(new window.Event('input',{bubbles:true}));};
 return {...app,key,type,listeners,progress:state=>listeners.forEach(cb=>cb(state)),
  filter:doc.querySelector('#code-filter'),dialog:doc.querySelector('#code-navigation'),
  selected:()=>editor.value.slice(editor.selectionStart,editor.selectionEnd)};
}

test('навигация по коду — Ctrl или Cmd до и после наведения, без правки выделения и запроса к индексу',async()=>{
 const text='package p\nfunc call() { g.client.Dirty() }\n// Dirty\nvar s = "Dirty"';
 const calls=[];
 const {window,editor,doc,key,selected}=await navigationTest({
  CodeNavigate:async(root,r)=>{if(r.kind!=='interfaces')calls.push(r.kind);return {items:[]};},
 },[{path:'/ws/main.go',text},{path:'/ws/other.go',text:'package p'}]);
 try{
  const pane=editor.closest('.editor-pane');
  const name=doc.querySelectorAll('#highlight-content .tok-propertyName')[1];
  assert.equal(name.textContent,'Dirty');
  let target=name;
  doc.elementFromPoint=()=>pane.classList.contains('code-hover-probe')?target:editor;
  const move=mods=>editor.dispatchEvent(new window.MouseEvent('pointermove',{bubbles:true,...mods}));
  const link=()=>doc.querySelector('.code-hover-link')?.textContent;
  const ctrl={ctrlKey:true};
  editor.setSelectionRange(0,7);
  move(ctrl);
  assert.equal(link(),'Dirty');assert.ok(pane.classList.contains('code-hover-pointer'));
  assert.ok(!pane.classList.contains('code-hover-probe'));
  editor.dispatchEvent(new window.KeyboardEvent('keyup',{key:'Control',bubbles:true}));
  assert.equal(link(),undefined);
  move();key('Control',ctrl);assert.equal(link(),'Dirty');
  editor.dispatchEvent(new window.KeyboardEvent('keyup',{key:'Control',ctrlKey:true,bubbles:true}));
  assert.equal(link(),undefined);
  for(const kind of ['keyword','comment','string']){
   target=doc.querySelector('#highlight-content .tok-'+kind);
   assert.ok(target);move(ctrl);assert.equal(link(),undefined);
  }
  target=name;
  move({metaKey:true});assert.equal(link(),undefined);
  Object.defineProperty(window.navigator,'platform',{value:'MacIntel'});
  move({metaKey:true});assert.equal(link(),'Dirty');
  editor.dispatchEvent(new window.Event('scroll'));assert.equal(link(),undefined);
  move(ctrl);window.dispatchEvent(new window.Event('blur'));assert.equal(link(),undefined);
  move(ctrl);pane.dispatchEvent(new window.Event('pointerleave'));assert.equal(link(),undefined);
  assert.equal(selected(),'package');assert.equal(editor.value,text);assert.deepEqual(calls,[]);
  move(ctrl);assert.equal(link(),'Dirty');
  doc.querySelectorAll('#tabs [role=tab]')[1].click();await tick();
  assert.ok(!pane.classList.contains('code-hover-pointer'));
  doc.querySelector('#code-analysis').click();
  target=doc.querySelector('#highlight-content .tok-variableName');
  move(ctrl);assert.equal(link(),undefined);assert.deepEqual(calls,[]);
 }finally{window.close();}
});

test('навигация по коду — Ctrl над SQL, HTML и CSS без изменения разметки или выделения',async()=>{
 const documents=[
  {path:'/ws/data.sql',text:"SELECT * FROM clients WHERE name='clients'; -- clients"},
  {path:'/ws/page.htm',text:'<div class="card title-row" title="another">hello</div>'},
  {path:'/ws/site.css',text:'.title-row { color: red; }'},
  {path:'/ws/Job.java',text:'class Job { Task task = x -> x; String s = "->"; }'},
 ];
 const {window,editor,doc,selected}=await navigationTest({},documents);
 try{
  const pane=editor.closest('.editor-pane');
  const code=doc.querySelector('#highlight-content');
  let node,at;
  doc.elementFromPoint=()=>pane.classList.contains('code-hover-probe')?node.parentElement:editor;
  doc.caretPositionFromPoint=()=>({offsetNode:node,offset:at});
  const measured=[];
  window.Range.prototype.getClientRects=function(){
   measured.push(this.toString());
   return [{left:10,right:61,width:51,top:2,bottom:15}];
  };
  function move(text,x=20){
   const walker=doc.createTreeWalker(code,window.NodeFilter.SHOW_TEXT);
   while((node=walker.nextNode()))if(node.data.includes(text))break;
   assert.ok(node,text);
   at=node.data.indexOf(text)+2;
   editor.dispatchEvent(new window.MouseEvent('pointermove',{bubbles:true,ctrlKey:true,clientX:x,clientY:8}));
   return pane.classList.contains('code-hover-word');
  }
  editor.setSelectionRange(0,6);
  const before=code.innerHTML;
  assert.ok(move('clients'));
  assert.equal(measured.at(-1),'clients');
  assert.equal(code.innerHTML,before);assert.equal(selected(),'SELECT');
  assert.ok(!move('clients',100));
  assert.ok(!move('SELECT'));assert.ok(!move("'clients'"));assert.ok(!move('-- clients'));
  doc.querySelectorAll('#tabs [role=tab]')[1].click();await tick();
  doc.caretPositionFromPoint=undefined;
  doc.caretRangeFromPoint=()=>({startContainer:node,startOffset:at});
  assert.ok(move('title-row'));assert.equal(measured.at(-1),'title-row');
  assert.ok(!move('another'));assert.ok(!move('hello'));
  doc.querySelectorAll('#tabs [role=tab]')[2].click();await tick();
  move('title-row');assert.equal(code.querySelector('.code-hover-link').textContent,'title-row');
  doc.querySelectorAll('#tabs [role=tab]')[3].click();await tick();
  assert.ok(move('->'));assert.equal(measured.at(-1),'->');
  assert.ok(!move('"->"'));
 }finally{window.close();}
});

test('навигация по коду — F12 в TSX видит черновик JSX, общий поиск также видит Python',async()=>{
 const documents=[
  {path:'/ws/main.tsx',text:'const node = <Entry />;'},
  {path:'/ws/ui.jsx',text:'// UI'},{path:'/ws/module.pyi',text:'# module'},
 ];
 const calls=[];
 const {window,editor,doc,key,dialog,type}=await navigationTest({
  CodeNavigate:async(root,r)=>{calls.push(r);return {items:[]};},
 },documents);
 try{
  for(const [i,text] of [[1,'function Entry() {}'],[2,'class Entry: ...'],[0,null]]){
   doc.querySelectorAll('#tabs [role=tab]')[i].click();await tick();
   if(text)type(editor,text);
  }
  assert.equal(key('F12'),false);await tick();
  assert.equal(calls[0].path,'main.tsx');assert.equal(calls[0].kind,'definition');
  assert.deepEqual(Array.from(calls[0].overlays,x=>x.path),['ui.jsx']);
  window.nativeCommand('codeSymbols');await tick();
  assert.ok(dialog.open);assert.equal(calls[1].kind,'search');
  assert.deepEqual(Array.from(calls[1].overlays,x=>x.path),['ui.jsx','module.pyi']);
 }finally{window.close();}
});

test('навигация по коду — структура текущей ревизии, фильтр, клавиатура и возврат в пределах файла',async()=>{
 const requests=[];
 const source='// тест 😀\nclass Test {\n void first() {}\n void second() {}\n}';
 const {window,doc,editor,dialog,filter,selected,key,type}=await navigationTest({
  CodeNavigate:async(root,r)=>{
   requests.push([root,r]);
   return {items:['first','second'].map((name,i)=>({name,path:r.path,kind:'method',owner:'Test',signature:'<img> '+name+'()',
    start:r.text.indexOf(name),end:r.text.indexOf(name)+name.length,line:3+i}))};
  },
 },[{path:'/ws/src/Test.java',text:'class Test {}'}]);
 try{
  type(editor,source);
  editor.setSelectionRange(3,7);editor.scrollTop=42;editor.scrollLeft=13;
  assert.equal(key('F12',{ctrlKey:true}),false);await tick();
  assert.ok(dialog.open);assert.equal(doc.activeElement,filter);
  assert.equal(requests[0][0],'/ws');
  const request=requests[0][1];
  assert.equal(request.kind,'outline');assert.equal(request.path,'src/Test.java');assert.equal(request.text,source);
  assert.equal(dialog.querySelector('img'),null);
  assert.match(dialog.textContent,/Test · <img> first\(\)src\/Test.java:3/);
  type(filter,'Seco');assert.equal(dialog.querySelectorAll('[role=option]').length,1);
  type(filter,'');key('ArrowDown',{},filter);
  assert.match(dialog.querySelector('[aria-selected=true]').textContent,/second/);
  key('Enter',{},filter);await tick();
  assert.ok(!dialog.open);assert.equal(selected(),'second');
  assert.equal(doc.activeElement,editor);
  assert.equal(key('ArrowLeft',{altKey:true}),false);
  assert.equal(selected(),'тест');assert.equal(editor.scrollTop,42);assert.equal(editor.scrollLeft,13);
  key('ArrowRight',{altKey:true});assert.equal(selected(),'second');
  assert.equal(requests.length,1);
  assert.equal(editor.value,source);
 }finally{window.close();}
});

test('навигация по коду — Ctrl+клик, LF и UTF-16, переход по открытому черновику, выбор реализации мышью',async()=>{
 const requests=[],reads=[];
 const target='// 😀\nexport function ping(){}';
 const item={path:'lib.mjs',name:'ping',kind:'function',signature:'function ping()',line:2,
  start:target.indexOf('ping'),end:target.indexOf('ping')+4};
 const {window,editor,doc,dialog,key,selected,type}=await navigationTest({
  CodeNavigate:async(root,r)=>{requests.push(r);return {items:r.kind==='implementation'?[item,{...item,path:'copy.cjs'}]:[item]};},
  WorkspaceOpenFile:async path=>{reads.push(path);return {path:'/ws/'+path,text:target.replace('\n','\r\n')};},
 },[{path:'/ws/start.js',text:'// вызываем\r\nping()'},{path:'/ws/lib.mjs',text:'// empty'}]);
 try{
  doc.querySelectorAll('#tabs [role=tab]')[1].click();await tick();
  type(editor,target);
  doc.querySelector('#tabs [role=tab]').click();await tick();
  editor.setSelectionRange(2,2);
  const controlClick=type=>editor.dispatchEvent(new window.MouseEvent(type,{bubbles:true,cancelable:true,ctrlKey:true}));
  controlClick('pointerdown');editor.setSelectionRange(14,14);controlClick('click');await tick();
  assert.equal(requests[0].kind,'definition');assert.equal(requests[0].offset,14);
  assert.equal(requests[0].text,'// вызываем\nping()');
  assert.deepEqual(Array.from(requests[0].overlays,x=>[x.path,x.text]),[['lib.mjs',target]]);
  assert.equal(selected(),'ping');assert.equal(editor.value,target);assert.equal(reads.length,0);
  window.nativeCommand('codeBack');await tick();
  assert.equal(editor.selectionStart,2);
  assert.equal(key('b',{ctrlKey:true,altKey:true,code:'KeyB'}),false);await tick();
  assert.ok(dialog.open);assert.equal(requests[1].kind,'implementation');
  dialog.querySelectorAll('[role=option]')[1].click();await tick();
  assert.equal(selected(),'ping');assert.deepEqual(reads,['copy.cjs']);
  assert.equal(doc.querySelectorAll('#tabs [role=tab]').length,3);
  assert.equal(editor.value,target);
  key('ArrowRight',{altKey:true});
  assert.equal(doc.querySelector('#tabs .active [role=tab]').dataset.hint,'/ws/copy.cjs');
 }finally{window.close();}
});

test('навигация по коду — новые запросы отменяют старые, отключение анализа закрывает поиск',async()=>{
 const calls=[],status=[];
 const {doc,window,dialog,editor,key,filter,type,listeners,progress}=await navigationTest({
  CodeIndexStatus:async(root,force)=>{status.push(force);return {root,ready:true,files:1,symbols:2,skipped:3};},
  CodeNavigate:(root,r)=>new Promise(resolve=>calls.push({r,resolve})),
 });
 const delay=()=>new Promise(resolve=>setTimeout(resolve,240));
 try{
  key('F12',{ctrlKey:true,shiftKey:true});await tick();
  assert.ok(dialog.open);
  assert.match(dialog.textContent,/Файлов: 1 · Символов: 2 · Пропущено: 3/);
  type(filter,'f');type(filter,'fo');type(filter,'foo');await delay();
  assert.equal(calls.length,2);
  assert.equal(calls[1].r.kind,'search');assert.equal(calls[1].r.query,'foo');
  const result=name=>({items:[{path:'x.go',kind:'function',name,signature:name+'()',line:1}]});
  calls[1].resolve(result('foo'));await tick();
  calls[0].resolve(result('old'));await tick();
  assert.match(dialog.textContent,/foo\(\)/);assert.doesNotMatch(dialog.textContent,/old/);
  doc.querySelector('#code-refresh').click();await tick();
  assert.ok(status.at(-1));assert.equal(calls.length,2);
  assert.equal(listeners.length,1);
  const ready={root:'/ws',running:false,ready:true,files:2,symbols:2,skipped:0,total:1,processed:1};
  progress({...ready,root:'/other'});
  progress({...ready,running:true,processed:0});progress({...ready,running:true});
  assert.equal(calls.length,2);
  assert.match(dialog.textContent,/Индексируется пространство/);
  progress(ready);progress(ready);await tick();
  assert.equal(calls.length,3);assert.equal(calls[2].r.query,'foo');
  window.localStorage.setItem('stroka.code-analysis:/ws','false');
  window.dispatchEvent(new window.StorageEvent('storage',{key:'stroka.code-analysis:/ws'}));
  progress(ready);
  calls[2].resolve(result('late'));await tick();
  assert.ok(!dialog.open);assert.equal(dialog.querySelector('[role=option]'),null);
  assert.equal(key('F12'),true);assert.equal(key('F12',{ctrlKey:true,shiftKey:true}),true);
  editor.dispatchEvent(new window.MouseEvent('click',{bubbles:true,ctrlKey:true}));
  window.nativeCommand('codeOutline');await tick();
  assert.equal(calls.length,3);
 }finally{window.close();}
});

test('навигация по коду — готовность первого индекса обновляет открытый список ровно один раз',async()=>{
 let checks=0,queries=0;
 const {window,dialog,key,filter,progress}=await navigationTest({
  CodeIndexStatus:async root=>{checks++;return {root,ready:false};},
  CodeNavigate:async()=>({items:++queries===1?[]:[{path:'pick.go',kind:'function',name:'pick',line:1}]}),
 });
 try{
  key('F12',{ctrlKey:true,shiftKey:true});await tick();assert.equal(queries,1);
  const ready={root:'/ws',ready:true,files:1,symbols:1,skipped:0};
  progress(ready);progress(ready);await tick();
  assert.equal(queries,2);assert.match(dialog.textContent,/pick.go/);
  progress({...ready,running:true});key('Escape',{},filter);
  const previous=checks;
  progress(ready);await new Promise(resolve=>setTimeout(resolve,1300));
  assert.equal(checks,previous);assert.equal(queries,2);
 }finally{window.close();}
});

test('навигация по коду — отмена и устаревшие координаты не меняют документ',async()=>{
 const calls=[],reads=[];
 const {window,doc,editor,key,dialog,filter,type}=await navigationTest({
  CodeNavigate:(root,r)=>new Promise(resolve=>calls.push(resolve)),
  WorkspaceOpenFile:path=>new Promise(resolve=>reads.push(resolve)),
 });
 const result={items:[{name:'run',path:'more.go',kind:'function',start:5,end:8,line:1}]};
 try{
  key('F12');editor.setSelectionRange(1,1);calls.shift()(result);await tick();
  assert.equal(reads.length,0);
  key('F12');doc.querySelector('#agents textarea').focus();calls.shift()(result);await tick();
  assert.equal(reads.length,0);
  editor.focus();key('F12');calls.shift()({items:[{...result.items[0],path:'../private.go'}]});await tick();
  assert.equal(reads.length,0);
  key('F12');calls.shift()(result);await tick();
  type(editor,'changed');reads.shift()({path:'/ws/more.go',text:'func run()'});await tick();
  assert.equal(editor.value,'changed');
  key('F12');calls.shift()(result);await tick();
  reads.shift()({path:'/ws/more.go',text:'func other()'});await tick();
  assert.match(doc.querySelector('#status').textContent,/Файл изменился/);
  key('F12',{ctrlKey:true});key('Escape',{},filter);
  calls.shift()(result);await tick();assert.ok(!dialog.open);
  assert.equal(doc.querySelectorAll('#tabs [role=tab]').length,1);
  assert.equal(key('F12',{isComposing:true}),true);
  assert.equal(key('F12',{},doc.querySelector('#agents textarea')),true);
  assert.equal(calls.length,0);
 }finally{window.close();}
});

test('навигация по коду — история в пределах пространства, пропуск ответа от предыдущего корня',async()=>{
 const pending=[];
 const {window,doc,editor,key,selected}=await navigationTest({
  WorkspaceEntries:async()=>['/ws','/other'].map(root=>({root,plain:true})),
  RestoreWorkspaceSession:async root=>({documents:[{path:root+'/main.go',text:'func run() {} // '+root}]}),
  CodeNavigate:()=>new Promise(resolve=>pending.push(resolve)),
 });
 async function open(root){
  doc.querySelector('#workspace-switch').click();
  const options=doc.querySelectorAll('#workspace-switch-list [role=option]');
  Array.from(options).find(node=>node.querySelector('small').textContent===root).click();
  await tick();await tick();
  assert.ok(editor.value.endsWith(root));
 }
 const result={items:[{name:'run',path:'main.go',kind:'function',start:5,end:8,line:1}]};
 try{
  window.localStorage.setItem('stroka.code-analysis:/other','true');
  editor.setSelectionRange(2,2);
  key('F12');pending.shift()(result);await tick();
  assert.equal(selected(),'run');
  key('F12');await open('/other');
  editor.setSelectionRange(1,1);
  pending.shift()(result);await tick();
  assert.equal(selected(),'');
  assert.equal(key('ArrowLeft',{altKey:true}),false);
  assert.equal(editor.selectionStart,1);
  assert.match(doc.querySelector('#status').textContent,/Нет переходов/);
  await open('/ws');
  key('ArrowLeft',{altKey:true});
  assert.equal(editor.selectionStart,2);assert.equal(editor.selectionEnd,2);
 }finally{window.close();}
});

test('навигация по коду — структура ищет за пределами первой страницы и не передаёт другие вкладки',async()=>{
 const pending=[];
 const {window,doc,editor,dialog,filter,key,type,selected}=await navigationTest({
  CodeNavigate:(root,r)=>new Promise(resolve=>pending.push({r,resolve})),
 },[{path:'/ws/file.go',text:'func run() {}'},{path:'/ws/other.go',text:'package p'}]);
 try{
  doc.querySelectorAll('#tabs [role=tab]')[1].click();await tick();
  type(editor,'package p\nfunc changed() {}');
  doc.querySelector('#tabs [role=tab]').click();await tick();
  key('F12',{ctrlKey:true});
  assert.equal(pending[0].r.overlays.length,0);
  type(filter,'run');
  pending[0].resolve({truncated:true,items:[{name:'first',path:'file.go',line:1}]});
  await new Promise(resolve=>setTimeout(resolve,240));
  assert.equal(pending[1].r.kind,'outline');assert.equal(pending[1].r.query,'run');
  pending[1].resolve({items:[{name:'run',path:'file.go',line:1,start:5,end:8}]});await tick();
  assert.match(dialog.textContent,/run/);
  key('Enter',{},filter);
  assert.equal(selected(),'run');
 }finally{window.close();}
});

test('анализ кода выключен по умолчанию, ход работы относится только к текущему корню',async()=>{
 const calls=[];let render,resolve;
 const {window,doc,click}=setup({
  WorkspaceLast:async()=>'/ws',WorkspaceOpen:async root=>({root,plain:true,nodes:[]}),
  RestoreWorkspaceSession:async()=>({documents:[]}),
  CodeAnalysis:async(...args)=>calls.push(args),CodeIndexStatus:()=>new Promise(r=>resolve=r),
 },{},window=>{
  const on=window.runtime.EventsOn;
  window.runtime.EventsOn=(name,cb)=>{if(name==='code-index-status')render=cb;else on(name,cb);};
 });
 try{
  await tick();await tick();
  const button=doc.querySelector('#code-analysis'),progress=doc.querySelector('#code-progress');
  assert.equal(button.nextElementSibling.id,'autosave');
  assert.ok(progress.nextElementSibling.classList.contains('text-zoom-tools'));
  assert.equal(button.getAttribute('aria-pressed'),'false');
  assert.ok(progress.hidden);assert.deepEqual(calls,[['/ws',false]]);
  click('codeAnalysis');await tick();
  assert.equal(window.localStorage.getItem('stroka.code-analysis:/ws'),'true');
  assert.equal(button.getAttribute('aria-pressed'),'true');
  render({root:'/ws',running:true,total:90,processed:21});
  resolve({root:'/ws',ready:false});await tick();
  assert.ok(!progress.hidden);assert.match(progress.textContent,/21\/90/);
  render({root:'/other',running:false});assert.ok(!progress.hidden);
  render({root:'/ws',running:false,error:'Тест'});assert.ok(progress.hidden);
  assert.match(button.dataset.hint,/Тест/);
  button.click();await tick();
  render({root:'/ws',running:true});assert.ok(progress.hidden);
  assert.deepEqual(calls,[['/ws',false],['/ws',true],['/ws',false]]);
  assert.equal(window.localStorage.getItem('stroka.code-analysis:/ws'),'false');
 }finally{window.close();}
});

test('единые настройки — разделы, поиск, черновики, отмена и применение',async()=>{
 const {window,doc,key,type}=await navigationTest({},undefined,false);
 const q=selector=>doc.querySelector(selector);
 try{
  assert.equal(key('s',{code:'KeyS',ctrlKey:true,altKey:true}),false);await tick();
  assert.ok(q('#preferences').open);
  type(q('#prefs-search'),'лимит');
  assert.equal(q('#preferences [aria-selected=true]').id,'prefs-tab-memory');
  type(q('#prefs-search'),'нет такого параметра');
  assert.equal(q('.prefs-empty').hidden,false);
  type(q('#prefs-search'),'');
  key('ArrowDown',{},q('#prefs-tab-ui'));
  assert.ok(!q('#prefs-editor').hidden);
  type(q('#prefs-autosave'),'autosave60');
  q('.prefs-cancel').click();
  assert.equal(window.localStorage.getItem('stroka.autosave'),null);
  await window.nativeCommand('preferences');
  type(q('#prefs-font'),'uiFont:system');
  type(q('#prefs-name'),'Пьер');
  type(q('#prefs-autosave'),'autosave60');
  q('#prefs-codeAnalysis').click();
  q('.prefs-apply').click();await tick();
  assert.ok(q('#preferences').open);assert.ok(q('.prefs-apply').disabled);
  assert.equal(q('.agent-brand').textContent,'Пьер');
  assert.equal(doc.documentElement.dataset.uiFont,'system');
  assert.equal(window.localStorage.getItem('stroka.autosave-seconds'),'60');
  assert.equal(window.localStorage.getItem('stroka.code-analysis:/ws'),'true');
  q('#prefs-agent button').click();
  q('.prefs-ok').click();await tick();
  assert.equal(q('#preferences'),null);
  assert.equal(window.localStorage.getItem('stroka.agent-name'),null);
 }finally{window.close();}
});

test('единые настройки — два лимита, ошибка записи, отмена перезапуска с правками и повторный запуск',async()=>{
 let failed=true;
 const events=[],limits={strokaMiB:512,indexMiB:256,initialStrokaMiB:512,initialIndexMiB:256};
 const {window,doc,editor,type}=await navigationTest({
  MemoryLimits:async()=>({...limits}),
  ConfigureMemory:async(strokaMiB,indexMiB)=>{
   if(failed)throw Error('ошибка профиля');
   Object.assign(limits,{strokaMiB,indexMiB});
   events.push([strokaMiB,indexMiB]);
  },
  Restart:async root=>events.push(root),
  RememberWorkspaceSession:async()=>events.push('remember'),
  Quit:async()=>events.push('quit'),
 });
 const q=selector=>doc.querySelector(selector);
 try{
  type(editor,'несохранённая правка');events.length=0;
  await window.nativeCommand('preferences');
  const restart=q('.prefs-restart');
  assert.ok(restart.hidden);
  q('#prefs-tab-memory').click();
  type(q('#prefs-indexMiB'),'4');
  restart.click();await tick();
  assert.equal(events.length,0);assert.ok(q('#preferences').open);
  type(q('#prefs-indexMiB'),'128');type(q('#prefs-strokaMiB'),'384');
  assert.ok(!restart.hidden);restart.click();await tick();
  assert.match(q('.prefs-actions span').textContent,/ошибка профиля/);
  assert.ok(q('#preferences').open);assert.equal(events.length,0);failed=false;
  q('.prefs-apply').click();await tick();
  assert.deepEqual(events,[[384,128]]);assert.ok(!restart.hidden);
  restart.click();await tick();assert.ok(q('#confirm').open);
  q('[data-answer=cancel]').click();await tick();
  assert.equal(editor.value,'несохранённая правка');assert.equal(events.length,1);
  await window.nativeCommand('preferences');
  assert.ok(!q('.prefs-restart').hidden);
  q('#prefs-memory button').click();assert.ok(q('.prefs-restart').hidden);
  type(q('#prefs-indexMiB'),'128');type(q('#prefs-strokaMiB'),'384');
  q('.prefs-restart').click();await tick();
  q('[data-answer=discard]').click();await tick();await tick();
  assert.deepEqual(events,[[384,128],'remember','/ws']);
 }finally{window.close();}
});

test('стрелки интерфейса — Rust trait, Swift protocol и C++ virtual, без запроса для обычного класса',async()=>{
 const documents=[
  {path:'/ws/store.rs',text:'pub trait Store {}'},{path:'/ws/store.swift',text:'protocol Store {}'},
  {path:'/ws/store.h',text:'struct Store { virtual void save() = 0; };'},{path:'/ws/store.cs',text:'class Store {}'},
 ];
 const requests=[];
 const {window,doc}=await navigationTest({
  CodeNavigate:async(root,r)=>{
   requests.push(r);
   const start=r.text.indexOf('Store');
   return {items:[{name:'Store',kind:'interface',start,end:start+5,line:1,path:r.path}]};
  },
 },documents);
 try{
  for(const [i,{path}] of documents.entries()){
   if(i)doc.querySelectorAll('#tabs [role=tab]')[i].click();
   await new Promise(resolve=>setTimeout(resolve,150));
   const button=doc.querySelector('#line-number-content .implementation-link');
   if(i===3){assert.equal(button,null);break;}
   assert.equal(requests[i].kind,'interfaces');assert.equal(requests[i].path,path.slice(4));
   assert.match(button.dataset.hint,/Store/);
  }
  assert.equal(requests.length,3);
 }finally{window.close();}
});

test('стрелки интерфейса — один переход, несколько реализаций, выбор и возврат',async()=>{
 const contract='package data;\ninterface Store {\n  void save();\n}';
 const path='Store.java';
 const offer=(kind,name,text,line,file=path,owner='')=>{
  const start=text.indexOf(name);
  return {kind,name,line,start,end:start+name.length,path:file,owner,signature:name};
 };
 const declarations=[offer('interface','Store',contract,2),offer('method','save',contract,3,path,'Store')];
 const files={};
 for(const cls of ['Local','Remote'])files[cls+'.java']='class '+cls+' implements Store {\n public void save() {}\n}';
 const requests=[];
 const {window,doc,editor,key,dialog}=await navigationTest({
  CodeNavigate:async(root,r)=>{
   requests.push(r);
   if(r.kind==='interfaces')return {items:declarations};
   if(r.offset===declarations[0].start)return {items:[offer('class','Local',files['Local.java'],1,'Local.java')]};
   return {items:['Local','Remote'].map(cls=>offer('method','save',files[cls+'.java'],2,cls+'.java',cls))};
  },
  WorkspaceOpenFile:async file=>({path:'/ws/'+file,text:files[file]}),
 },[{path:'/ws/'+path,text:contract}]);
 const link=line=>doc.querySelector('#line-number-content [data-line="'+line+'"] .implementation-link');
 try{
  await new Promise(resolve=>setTimeout(resolve,150));
  assert.equal(requests.length,1);assert.equal(requests[0].kind,'interfaces');
  assert.equal(requests[0].path,path);assert.equal(requests[0].text,contract);
  assert.equal(requests[0].overlays.length,0);
  assert.ok(!link(1));assert.ok(!link(4));
  assert.match(link(2).dataset.hint,/Store/);
  assert.match(link(3).dataset.hint,/Store.save/);
  editor.setSelectionRange(1,1);
  link(3).querySelector('path').dispatchEvent(new window.MouseEvent('click',{bubbles:true}));await tick();
  assert.equal(requests.at(-1).kind,'implementation');
  assert.equal(requests.at(-1).offset,declarations[1].start);
  assert.ok(dialog.open);assert.equal(doc.querySelectorAll('#code-results [role=option]').length,2);
  assert.match(doc.querySelector('#code-heading').textContent,/Store\.save/);
  assert.match(dialog.textContent,/Local.java:2/);assert.match(dialog.textContent,/Remote.java:2/);
  const input=doc.querySelector('#code-filter');
  key('ArrowDown',{},input);key('Enter',{},input);await tick();
  assert.equal(editor.value,files['Remote.java']);
  assert.equal(editor.value.slice(editor.selectionStart,editor.selectionEnd),'save');
  assert.ok(!link(2)&&!link(3));
  key('ArrowLeft',{altKey:true});await tick();assert.equal(editor.value,contract);
  assert.equal(editor.selectionStart,1);
  link(2).click();await tick();
  assert.equal(requests.at(-1).offset,declarations[0].start);assert.ok(!dialog.open);
  assert.equal(editor.value,files['Local.java']);
  assert.equal(editor.value.slice(editor.selectionStart,editor.selectionEnd),'Local');
  assert.equal(requests.filter(r=>r.kind==='interfaces').length,1);
 }finally{window.close();}
});

test('стрелки интерфейса — абстрактный класс, два направления, выбор предка и возврат',async()=>{
 const documents=[
  {path:'/ws/Layer.java',text:'// 🙂\nabstract class Layer extends Base implements Task {\n abstract void run();\n}'},
  {path:'/ws/Task.java',text:'interface Task {}'},
 ];
 const text=documents[0].text,updated='interface Task { void run(); }';
 const item=(path,src,name,kind,line,direction)=>{
  const start=src.indexOf(name);
  return {path,name,kind,line,direction,start,end:start+name.length};
 };
 const base='abstract class Base {}',child='class Local extends Layer {}';
 const requests=[];
 const {window,doc,editor,dialog,key,filter,selected,type}=await navigationTest({
  CodeNavigate:async(root,r)=>{
   requests.push(r);
   if(r.kind==='interfaces')return {items:r.path==='Layer.java'?[
    item(r.path,text,'Layer','class',2,'both'),
    {...item(r.path,text,'run','method',3,'both'),owner:'Layer'},
    item(r.path,text,'Base','class',2,'wrong'),
   ]:[]};
   if(r.kind==='implementation')return {items:[item('Local.java',child,'Local','class',1)]};
   if(r.offset===text.indexOf('run'))return {items:[item('Task.java',updated,'run','method',1)]};
   return {items:[item('Base.java',base,'Base','class',1),item('Task.java',updated,'Task','interface',1)]};
  },
  WorkspaceOpenFile:async file=>({path:'/ws/'+file,text:file==='Local.java'?child:base}),
 },documents);
 const arrow=(line,dir)=>doc.querySelector('#line-number-content [data-line="'+line+'"] [data-direction="'+dir+'"]');
 try{
  const tabs=doc.querySelectorAll('#tabs [role=tab]');
  tabs[1].click();await tick();type(editor,updated);
  doc.querySelectorAll('#tabs [role=tab]')[0].click();await tick();
  await new Promise(resolve=>setTimeout(resolve,150));
  assert.equal(doc.querySelectorAll('#line-number-content .implementation-link').length,4);
  assert.match(arrow(2,'up').getAttribute('aria-label'),/базовому объявлению · Layer/);
  assert.match(arrow(3,'down').dataset.hint,/реализации · Layer.run/);
  const previous=requests.length;
  for(let i=0;i<5;i++)editor.dispatchEvent(new window.Event('scroll'));
  await tick();assert.equal(requests.length,previous);
  arrow(2,'up').click();await tick();
  assert.equal(requests.at(-1).kind,'parent');assert.equal(requests.at(-1).offset,text.indexOf('Layer'));
  assert.equal(requests.at(-1).overlays[0].text,updated);
  assert.equal(doc.querySelector('#code-heading').textContent,'Базовые объявления · Layer');
  assert.ok(dialog.open);key('ArrowDown',{},filter);key('Enter',{},filter);await tick();
  assert.equal(editor.value,updated);assert.equal(selected(),'Task');
  key('ArrowLeft',{altKey:true});await tick();assert.equal(editor.value,text);
  arrow(3,'up').click();await tick();
  assert.equal(requests.at(-1).offset,text.indexOf('run'));assert.equal(selected(),'run');
  key('ArrowLeft',{altKey:true});await tick();
  arrow(2,'down').click();await tick();
  assert.equal(requests.at(-1).kind,'implementation');assert.equal(selected(),'Local');
 }finally{window.close();}
});

test('стрелки интерфейса — Java-лямбда и обратный переход на токен ->',async()=>{
 const text='// 🙂\nclass Holder { Task a = x -> x, b = y -> y; }';
 const base='interface Task { int run(int value); }',requests=[];
 const lambdas=['x','y'].map(param=>{
  const start=text.indexOf(param+' ->')+2;
  return {path:'Holder.java',line:2,kind:'lambda',direction:'up',name:'->',start,end:start+2,
   owner:'Task',signature:'Task ('+param+') ->'};
 });
 const start=base.indexOf('run');
 const method={path:'Task.java',line:1,kind:'method',direction:'down',name:'run',start,end:start+3,owner:'Task'};
 const {window,doc,editor,dialog,selected}=await navigationTest({
  CodeNavigate:async(root,r)=>{
   requests.push(r);
   if(r.kind==='interfaces')return {items:r.path==='Holder.java'?lambdas:[method]};
   return {items:r.kind==='parent'?[method]:lambdas};
  },
  WorkspaceOpenFile:async file=>({path:'/ws/'+file,text:base}),
 },[{path:'/ws/Holder.java',text}]);
 const link=()=>doc.querySelector('#line-number-content .implementation-link');
 try{
  await new Promise(resolve=>setTimeout(resolve,150));
  assert.equal(link().dataset.direction,'up');
  link().click();await tick();
  const options=doc.querySelectorAll('.workspace-context [role=menuitem]');
  assert.deepEqual([...options].map(item=>item.textContent),['Task (x) ->','Task (y) ->']);
  options[1].click();await tick();
  assert.equal(requests.at(-1).kind,'parent');assert.equal(requests.at(-1).offset,lambdas[1].start);
  assert.equal(selected(),'run');
  await new Promise(resolve=>setTimeout(resolve,150));
  assert.equal(link().dataset.direction,'down');
  link().click();await tick();
  assert.ok(dialog.open);assert.equal(requests.at(-1).kind,'implementation');
  const first=doc.querySelector('#code-results [role=option]');
  assert.equal(first.querySelector('span').textContent,'λ');
  assert.equal(first.querySelector('strong').textContent,'Task (x) ->');
  first.click();await tick();
  assert.equal(editor.value,text);assert.equal(editor.selectionStart,lambdas[0].start);assert.equal(selected(),'->');
 }finally{window.close();}
});

test('стрелки интерфейса — ввод, устаревшие ответы, одна строка, выключение анализа',async()=>{
 const text='package demo\ntype Client interface { Ping() error }';
 const requests=[];
 const {window,doc,editor,type,click}=await navigationTest({
  CodeNavigate:(root,r)=>new Promise(resolve=>requests.push({r,resolve})),
 },[{path:'/ws/types.go',text}]);
 const symbols=(value,line)=>({items:['Client','Ping'].map((name,i)=>{
  const start=value.indexOf(name);
  return {name,kind:i?'method':'interface',path:'types.go',start,end:start+name.length,line};
 })});
 const arrows=()=>doc.querySelectorAll('#line-numbers .implementation-link');
 const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 try{
  await wait(140);
  assert.equal(requests.length,1);
  type(editor,'//\n'+text);type(editor,'// 🙂\n'+text);
  requests[0].resolve(symbols(text,2));await tick();
  assert.equal(arrows().length,0);
  await wait(530);
  assert.equal(requests.length,2);
  assert.equal(requests[1].r.text,editor.value);
  requests[1].resolve(symbols(editor.value,3));await tick();
  assert.equal(arrows().length,1);assert.equal(arrows()[0].parentNode.dataset.line,'3');
  arrows()[0].click();await tick();
  const options=doc.querySelectorAll('.workspace-context [role=menuitem]');
  assert.deepEqual([...options].map(item=>item.textContent),['Client','Ping']);
  options[1].click();await tick();
  assert.equal(requests.length,3);assert.equal(requests[2].r.kind,'implementation');
  assert.equal(requests[2].r.offset,editor.value.indexOf('Ping'));
  click('codeAnalysis');
  assert.equal(arrows().length,0);
  requests[2].resolve({items:[]});await tick();
  type(editor,text);await wait(550);
  assert.ok(doc.querySelector('[data-command=codeImplementation]').disabled);
  assert.equal(requests.length,3);
  assert.equal(arrows().length,0);
 }finally{window.close();}
});

test('Дерево — Ctrl, ⌘, Shift и правый щелчок не открывают вкладку и не теряют группу',async()=>{
 for(const [platform,modifier] of [['Linux x86_64','ctrlKey'],['MacIntel','metaKey']]){
  const calls=[],opened=[];
  const file=path=>({name:path.split('/').pop(),path});
  const state={root:'/ws',nodes:[file('a'),{...file('fold'),directory:true,children:[file('fold/hidden')]},
   {...file('link'),blocked:true},file('b'),file('c'),file('d'),{...file('Корзина'),directory:true,children:[file('Корзина/1')]}]};
  const {dom,doc,window}=setup({
   WorkspaceLast:async()=>state.root,WorkspaceOpen:async()=>state,
   WorkspaceTreeFile:async(root,path)=>{opened.push(path);return {path:root+'/'+path,text:'ok'};},
   WorkspaceBatch:async(root,action,paths,parent)=>{calls.push([root,action,[...paths],parent]);return {state,done:paths.length};},
  },{'stroka.active-panel':'space','stroka.workspace-closed:/ws':'["fold"]'},w=>Object.defineProperty(w.navigator,'platform',{value:platform}));
  try{
   await tick();await tick();
   const row=path=>doc.querySelector('#space [data-path="'+path+'"]');
   const click=(path,keys={},type='click')=>{
    const el=row(path);
    el.dispatchEvent(new window.MouseEvent('mousedown',{bubbles:true,...keys}));
    el.focus();
    el.dispatchEvent(new window.MouseEvent(type,{bubbles:true,cancelable:true,...keys}));
   };
   const selected=()=>Array.from(doc.querySelectorAll('#space .tree-file.selected'),r=>r.dataset.path);
   const one={[modifier]:true};
   click('c',one);click('a',{shiftKey:true});
   assert.deepEqual(selected(),['a','b','c']);
   click('b',one);click('d',one);
   assert.deepEqual(selected(),['a','c','d']);
   click('d',one);click('d',one);
   click('a',{button:2},'contextmenu');
   assert.deepEqual(selected(),['a','c','d']);
   const menu=()=>Array.from(doc.querySelectorAll('.workspace-context button'));
   assert.deepEqual(menu().map(b=>b.textContent),['Переместить','Удалить']);
   menu()[1].click();await tick();
   assert.match(doc.querySelector('dialog[open]').textContent,/в корзину.*3/);
   doc.querySelector('dialog[open] button').click();await tick();
   assert.equal(calls.length,0);
   click('c',{button:2},'contextmenu');menu()[1].click();await tick();
   doc.querySelector('dialog[open] .primary').click();await tick();await tick();
   assert.deepEqual(calls,[['/ws','trash',['a','c','d'],'']]);
   assert.deepEqual(opened,[]);
   click('Корзина/1',one);
   assert.deepEqual(selected(),['Корзина/1']);
   click('b');await tick();await tick();
   assert.deepEqual(selected(),['b']);
   assert.deepEqual(opened,['b']);
  }finally{dom.window.close();}
 }
});

test('Дерево — Shift охватывает немонтированные строки и переносит все URI, включая при прокрутке',async()=>{
 const nodes=Array.from({length:600},(_,i)=>({name:'f'+i,path:'f'+i}));
 const state={root:'/ws',plain:true,nodes:[...nodes,{path:'dst',name:'dst',directory:true}]};
 const calls=[];
 const {dom,doc,window}=setup({
  WorkspaceLast:async()=>state.root,WorkspaceOpen:async()=>state,
  WorkspaceBatch:async(root,action,paths,parent)=>{calls.push([action,[...paths],parent]);return {state,done:paths.length};},
 },{'stroka.active-panel':'space'});
 try{
  await tick();await tick();
  const tree=doc.querySelector('#workspace-tree'),row=path=>tree.querySelector('[data-path="'+path+'"]');
  row('f1').dispatchEvent(new window.MouseEvent('click',{ctrlKey:true}));
  tree.scrollTop=580*23;tree.onscroll();
  row('f598').dispatchEvent(new window.MouseEvent('click',{shiftKey:true}));
  assert.ok(tree.querySelectorAll('.selected').length<70);
  assert.ok(row('f591').classList.contains('selected'));
  const items={},dataTransfer={setData:(k,v)=>items[k]=v};
  const source=row('f591'),dest=row('dst');
  source.ondragstart({dataTransfer});
  const uris=items['text/uri-list'].split('\r\n');
  assert.equal(uris.length,598);assert.equal(uris[0],'file:///ws/f1');assert.equal(uris.at(-1),'file:///ws/f598');
  const event={dataTransfer,preventDefault(){},stopPropagation(){}};
  dest.ondragover(event);dest.ondrop(event);await tick();await tick();
  assert.deepEqual(calls,[['move',nodes.slice(1,599).map(n=>n.path),'dst']]);
 }finally{dom.window.close();}
});

test('Дерево — внешний drop из ОС проходит до Wails, выбирает каталог при 144 DPI и не перезаписывает конфликт',async()=>{
 const state={root:'/ws',plain:true,nodes:[{name:'dst',path:'dst',directory:true,expanded:true,
  children:[{path:'dst/a',name:'a'}]},{name:'link',path:'link',blocked:true}]};
 let receive,target,bubbled=0;
 const calls=[];
 const {dom,doc,window}=setup({
  WorkspaceLast:async()=>state.root,WorkspaceOpen:async()=>state,
  WorkspaceBatch:async(root,action,paths,parent)=>{
   calls.push([root,action,[...paths],parent]);
   return paths.length===2?{state,done:1,error:'CONFLICT: имя уже занято'}:{state,done:paths.length};
  },
  WorkspaceImport:async(...args)=>{calls.push(args);return state;},
 },{'stroka.active-panel':'space'},w=>{
  Object.defineProperty(w.navigator,'platform',{value:'Linux x86_64',configurable:true});
  Object.assign(w,{innerWidth:1000,outerWidth:1500});
  w.runtime.OnFileDrop=(cb,useTarget)=>{
   assert.equal(receive,undefined);assert.equal(useTarget,false);receive=cb;
   w.addEventListener('drop',()=>bubbled++);
  };
 });
 try{
  await tick();await tick();
  doc.elementFromPoint=(x,y)=>x===20&&y===60?target:null;
  target=doc.querySelector('#space summary');
  for(const name of ['dragenter','dragover','drop']){
   const e=new window.Event(name,{bubbles:true,cancelable:true});
   e.dataTransfer={types:['Files']};target.dispatchEvent(e);
   assert.ok(e.defaultPrevented);
   if(name!=='drop')assert.equal(e.dataTransfer.dropEffect,'copy');
  }
  assert.equal(bubbled,1);
  assert.equal(calls.length,0);
  target=doc.querySelector('#space [data-path="dst/a"]');
  receive(30,90,['/tmp/А #1.md','/tmp/a']);await tick();
  assert.deepEqual(calls,[['/ws','import',['/tmp/А #1.md','/tmp/a'],'dst']]);
  const input=doc.querySelector('dialog[open] input');
  assert.equal(input.value,'a');
  input.value='новое имя';input.form.dispatchEvent(new window.Event('submit',{cancelable:true}));
  await tick();await tick();
  assert.deepEqual(calls[1],['/tmp/a','dst','новое имя',false]);
  target=doc.querySelector('#space [data-path="link"]');receive(30,90,['/tmp/b']);
  target=doc.querySelector('#workspace-tree');receive(30,90,['/ws/dst/a']);
  receive(99,55,['/tmp/b']);
  assert.equal(calls.length,2);
  receive(30,90,['/tmp/b']);await tick();
  assert.deepEqual(calls[2],['/ws','import',['/tmp/b'],'']);
 }finally{dom.window.close();}
});

async function treeDropFixture(t,{external=false,folders=false,padding=0}={}){
 const sub={name:'sub',path:'p/sub',directory:true,expanded:true,children:[
  ...Array.from({length:padding},(_,i)=>({name:String(i),path:'p/sub/'+i})),
  {name:'a',path:'p/sub/a'},{name:'b',path:'p/sub/b'},
 ]};
 const siblings=['c','d'].map(name=>({name,path:'p/'+name,directory:folders}));
 const state={root:'/ws',plain:true,nodes:[{name:'p',path:'p',directory:true,expanded:true,
  children:[sub,...siblings]}]};
 const calls=[],zoom=external?0.8:1;
 let receive;
 const {dom,doc,window}=setup({
  WorkspaceLast:async()=>state.root,WorkspaceOpen:async()=>state,
  WorkspaceChange:async(...args)=>{calls.push(args);return state;},
  WorkspaceBatch:async(root,action,paths,parent)=>{
   calls.push([root,action,[...paths],parent]);
   return action==='import'?{state,done:1,error:'CONFLICT: имя уже занято'}:{state,done:paths.length};
  },
  WorkspaceImport:async(...args)=>{calls.push(args);return state;},
 },{'stroka.active-panel':'space','stroka.ide-zoom':String(zoom*100)},w=>{
  Object.defineProperty(w.navigator,'platform',{value:'Linux x86_64',configurable:true});
  Object.assign(w,{innerWidth:1000,outerWidth:1500});
  // WebKitGTK отдаёт размеры до zoom, а координаты события — в пикселях WebView.
  w.document.body.getBoundingClientRect=()=>({width:w.innerWidth/zoom});
  w.runtime.OnFileDrop=(callback,useTarget)=>{assert.equal(useTarget,false);receive=callback;};
 });
 t.after(()=>dom.window.close());
 await tick();await tick();
 const tree=doc.querySelector('#workspace-tree');
 if(padding){tree.scrollTop=padding*23;tree.onscroll();}
 const row=path=>tree.querySelector('[data-path="'+path+'"]');
 const rect=(top,height)=>()=>new window.DOMRect(0,top/zoom,240/zoom,height/zoom);
 const paths=['p','p/sub','p/sub/a','p/sub/b','p/c','p/d'];
 paths.forEach((path,i)=>{const el=row(path);if(el)el.getBoundingClientRect=rect(20+i*20,20);});
 for(const selector of ['#space','.workspace-tree-pane','#workspace-tree']){
  doc.querySelector(selector).getBoundingClientRect=rect(0,220);
 }
 doc.elementFromPoint=(x,y)=>x===60&&y>=20&&y<140?row(paths[Math.floor(y/20)-1]):null;
 const dataTransfer={types:external?['Files']:[],setData(type){this.types.push(type);}};
 const drag=(path,type,y,options={})=>{
  const event=new window.MouseEvent(type,{bubbles:true,cancelable:true,clientX:60,clientY:y,...options});
  event.dataTransfer=dataTransfer;row(path).dispatchEvent(event);return event;
 };
 const lines=()=>[...doc.querySelectorAll('#space .workspace-drop-line:not([hidden])')].map(line=>line.dataset.parent);
 return {doc,window,row,drag,lines,calls,receive};
}

test('Дерево — между строками: обе стороны границы вложенной папки ведут в родительскую',async t=>{
 const {doc,row,drag,lines,calls}=await treeDropFixture(t);
 drag('p/sub/a','dragstart',70);
 drag('p/c','dragover',102);
 assert.deepEqual(lines(),['p']);
 drag('p/c','dragleave',102,{relatedTarget:doc.body});
 assert.deepEqual(lines(),[]);
 drag('p/c','dragover',118);
 assert.deepEqual(lines(),['p']);
 drag('p','dragover',30);
 assert.deepEqual(lines(),[]);
 assert.ok(row('p').classList.contains('workspace-drop'));
 drag('p/sub/b','dragover',98);
 assert.deepEqual(lines(),['p']);
 assert.ok(!row('p').classList.contains('workspace-drop'));
 drag('p/sub/b','drop',98);
 assert.deepEqual(lines(),[]);
 await tick();await tick();
 assert.deepEqual(calls,[['move','p/sub/a','p']]);
});

test('Дерево — между строками: до первой папки, между свёрнутыми папками и после последней',async t=>{
 const {row,drag,lines,calls}=await treeDropFixture(t,{folders:true});
 drag('p/sub/a','dragstart',70);
 drag('p','dragover',22);
 assert.deepEqual(lines(),['']);
 for(const [path,y] of [['p/c',102],['p/c',118],['p/d',122],['p/d',138]]){
  drag(path,'dragover',y);
  assert.deepEqual(lines(),['p'],path+' y='+y);
  assert.ok(!row(path).classList.contains('workspace-drop'));
 }
 drag('p/c','dragover',110);
 assert.deepEqual(lines(),[]);
 assert.ok(row('p/c').classList.contains('workspace-drop'));
 drag('p/d','dragover',122);
 assert.deepEqual(lines(),['p']);
 drag('p/d','drop',122);
 assert.deepEqual(lines(),[]);
 await tick();await tick();
 assert.deepEqual(calls,[['move','p/sub/a','p']]);
});

test('Дерево — между строками: при прокрутке родитель и подпапка за пределами DOM',async t=>{
 const {row,drag,lines,calls}=await treeDropFixture(t,{padding:320});
 assert.equal(row('p'),null);assert.equal(row('p/sub'),null);
 drag('p/sub/a','dragstart',70);
 drag('p/sub/b','dragover',98);
 assert.deepEqual(lines(),['p']);
 drag('p/sub/b','drop',98);
 assert.deepEqual(lines(),[]);
 await tick();await tick();
 assert.deepEqual(calls,[['move','p/sub/a','p']]);
});

test('Дерево — между строками: отмена убирает линию, Ctrl в начале переноса копирует группу',async t=>{
 const {window,row,drag,lines,calls}=await treeDropFixture(t);
 for(const path of ['p/sub/a','p/sub/b'])row(path).dispatchEvent(new window.MouseEvent('click',{ctrlKey:true}));
 drag('p/sub/a','dragstart',70);
 drag('p/c','dragover',118);
 assert.deepEqual(lines(),['p']);
 drag('p/sub/a','dragend',118);
 assert.deepEqual(lines(),[]);
 assert.deepEqual(calls,[]);
 drag('p/sub/a','dragstart',70,{ctrlKey:true});
 drag('p/c','dragover',118);
 assert.deepEqual(lines(),['p']);
 drag('p/c','drop',118);
 assert.deepEqual(lines(),[]);
 await tick();await tick();
 assert.deepEqual(calls,[['/ws','copy',['p/sub/a','p/sub/b'],'p']]);
});

test('Дерево — между строками: Wails при 144 DPI и масштабе IDE 80% импортирует по линии без перезаписи',async t=>{
 const {doc,drag,lines,calls,receive}=await treeDropFixture(t,{external:true});
 const over=drag('p/sub/b','dragover',98);
 assert.ok(over.defaultPrevented);assert.equal(over.dataTransfer.dropEffect,'copy');
 assert.deepEqual(lines(),['p']);
 drag('p/sub/b','drop',98);
 assert.deepEqual(lines(),[]);
 assert.deepEqual(calls,[]);
 // Координаты GTK (90, 147) соответствуют точке (60, 98) у нижнего края b.
 const files=['/tmp/new.md','/tmp/c'];
 receive(90,147,files);await tick();await tick();
 assert.deepEqual(calls,[['/ws','import',files,'p']]);
 const dialog=doc.querySelector('.workspace-dialog[open]');
 assert.equal(dialog.querySelector('input').value,'c');
 dialog.querySelector('button[type=button]').click();await tick();
 assert.equal(calls.length,1);
 assert.deepEqual(lines(),[]);
});

test('Дерево — частичное удаление не удаляет оставшиеся без явного согласия',async()=>{
 const nodes=['a','b','c'].map(path=>({name:path,path}));
 const state={root:'/ws',plain:true,nodes},calls=[];
 const {dom,doc,window}=setup({
  WorkspaceLast:async()=>state.root,WorkspaceOpen:async()=>state,
  WorkspaceBatch:async(root,action,paths)=>{
   calls.push([action,[...paths]]);
   if(action==='trash')return {state:{...state,nodes:nodes.slice(1)},done:1,error:'TRASH_UNAVAILABLE: корзина недоступна'};
   return {state:{...state,nodes:[]},done:2};
  },
 },{'stroka.active-panel':'space'});
 try{
  await tick();await tick();
  const row=path=>doc.querySelector('#space [data-path="'+path+'"]');
  row('a').dispatchEvent(new window.MouseEvent('click',{ctrlKey:true}));
  row('c').dispatchEvent(new window.MouseEvent('click',{shiftKey:true}));
  row('c').dispatchEvent(new window.KeyboardEvent('keydown',{key:'Delete',bubbles:true,cancelable:true}));
  await tick();
  doc.querySelector('dialog[open] .primary').click();await tick();await tick();
  assert.deepEqual(calls,[['trash',['a','b','c']]]);
  assert.match(doc.querySelector('dialog[open]').textContent,/окончательно.*2.*b, c/);
  doc.querySelector('dialog[open] .primary').click();await tick();
  assert.deepEqual(calls[1],['delete',['b','c']]);
 }finally{dom.window.close();}
});

test('Диагностика — все процессы окна и итого совпадают с графиками выбранного замера',async()=>{
 const mib=1048576;
 const point={time:100000,pid:201,status:0,rows:[
  {group:'stroka',pid:201,name:'Stroka',cpu:5,rss:10*mib},
  {group:'agent',agent:'codex',name:'java',pid:204,cpu:75.5,gpu:73.25,rss:230*mib},
  {group:'agent',agent:'new',name:'docker',pid:207,cpu:5,gpu:30,rss:13*mib},
  {group:'git',name:'git',pid:210,cpu:8,rss:null,exited:true},
  {group:'other',name:'sh',pid:210,cpu:null,rss:mib},
  {group:'future',name:'index',pid:222,cpu:0,rss:11*mib},
 ]};
 const recent={...point,time:105000,rows:point.rows.slice(0,1)};
 const {dom,doc,window}=setup({Diagnostics:async(_,visible)=>visible?[point,recent]:null});
 try{
  await tick();doc.querySelector('[data-panel=diagnostics]').click();await tick();
  const panel=doc.querySelector('#diagnostics'),q=sel=>panel.querySelector(sel);
  const names=()=>Array.from(panel.querySelectorAll('.diagnostic-process .diagnostic-name'),el=>el.textContent);
  const check=()=>{
   const cells=Array.from(q('.diagnostic-total').children,el=>el.textContent);
   assert.deepEqual(cells,['Итого',q('.cpu strong').textContent,q('.gpu strong').textContent,q('.rss strong').textContent]);
   return cells;
  };
  assert.deepEqual(check(),['Итого','5%','—','10']);
  q('.diagnostic-graphs').dispatchEvent(new window.KeyboardEvent('keydown',{key:'Home'}));
  assert.deepEqual(check(),['Итого','93,5%','103,25%','265']);
  assert.equal(names().length,6);
  assert.match(q('[data-id=other]').textContent,/sh.*index/);
  assert.match(q('[data-id=agent]').textContent,/java.*docker/);
  q('.diagnostic-all').click();
  assert.deepEqual(names(),['java · 204','git · 210 ✓','docker · 207','Stroka · 201','index · 222','sh · 210']);
  check();
  q('.diagnostic-selection button').click();
  assert.deepEqual(names(),['Stroka · 201']);assert.deepEqual(check(),['Итого','5%','—','10']);
  q('.diagnostic-all').click();assert.ok(q('[data-id=agent]'));
 }finally{dom.window.close();}
});

test('Дерево — частичный перенос меняет путь только успешной вкладки, сохраняет правки и отмену',async()=>{
 const files=['a.md','b.md'].map(path=>({path,name:path}));
 const dest={name:'dst',path:'dst',directory:true,expanded:true};
 const state={root:'/ws',plain:true,nodes:[...files,dest]};
 const next={...state,nodes:[files[1],{...dest,children:[{path:'dst/a.md',name:'a.md'}]}]};
 const calls=[];
 const {dom,doc,window,editor,click}=setup({
  WorkspaceLast:async()=>state.root,WorkspaceOpen:async()=>state,
  RestoreWorkspaceSession:async()=>({documents:files.map(f=>({path:'/ws/'+f.path,text:'было'})),activePath:'/ws/a.md'}),
  WorkspaceBatch:async(root,action,paths,parent)=>{
   calls.push([action,[...paths],parent]);
   return {state:next,done:1,error:'нет места'};
  },
 },{'stroka.active-panel':'space'});
 try{
  await tick();await tick();
  const row=path=>doc.querySelector('#space [data-path="'+path+'"]');
  editor.value='несохранённое';editor.dispatchEvent(new window.Event('input'));
  for(const file of files)row(file.path).dispatchEvent(new window.MouseEvent('click',{ctrlKey:true}));
  row('b.md').ondragstart({dataTransfer:{setData(){}}});
  const event={preventDefault(){},stopPropagation(){}};
  row('dst').ondragover(event);row('dst').ondrop(event);
  await tick();await tick();
  assert.deepEqual(calls,[['move',['a.md','b.md'],'dst']]);
  assert.deepEqual(Array.from(doc.querySelectorAll('.tab [role=tab]'),t=>t.dataset.hint),['/ws/dst/a.md','/ws/b.md']);
  assert.equal(editor.value,'несохранённое');
  assert.match(doc.body.textContent,/Обработано файлов: 1 из 2/);
  click('undo');assert.equal(editor.value,'было');
 }finally{dom.window.close();}
});

test('Дерево — Option копирует группу на Mac, ⌘⌫ запрашивает подтверждение',async()=>{
 const state={root:'/ws',nodes:[{name:'a',path:'a'},{name:'b',path:'b'},{name:'dst',path:'dst',directory:true}]};
 const calls=[];
 const {dom,doc,window}=setup({
  WorkspaceLast:async()=>state.root,WorkspaceOpen:async()=>state,
  WorkspaceBatch:async(root,action,paths,parent)=>{calls.push([action,[...paths],parent]);return {state,done:paths.length};},
 },{'stroka.active-panel':'space'},w=>Object.defineProperty(w.navigator,'platform',{value:'MacIntel'}));
 try{
  await tick();await tick();
  const row=path=>doc.querySelector('#space [data-path="'+path+'"]');
  for(const path of ['a','b'])row(path).dispatchEvent(new window.MouseEvent('click',{metaKey:true}));
  row('a').ondragstart({altKey:true,dataTransfer:{setData(){}}});
  const event={preventDefault(){},stopPropagation(){}};
  row('dst').ondragover(event);row('dst').ondrop(event);
  await tick();await tick();
  assert.deepEqual(calls,[['copy',['a','b'],'dst']]);
  row('a').dispatchEvent(new window.KeyboardEvent('keydown',{metaKey:true,key:'Backspace',bubbles:true,cancelable:true}));
  await tick();
  assert.match(doc.querySelector('dialog[open]').textContent,/в корзину.*2/);
  doc.querySelector('dialog[open] button').click();
  assert.equal(calls.length,1);
 }finally{dom.window.close();}
});

test('заставка — до Esc сеанс загружается, после Esc вводный ролик живёт отдельно',async()=>{
 for(const hide of [false,true]){
  let opened=0;
  const {window,doc,editor}=setup({
   RestoreSession:async()=>({documents:[{text:'мой сеанс',path:'/example/work.md'}]}),
   Open:async()=>{opened++;},
  },{'stroka.hide-startup-tour':String(hide)},w=>{
   w.eval(readFileSync(new URL('../dist/startup.js',import.meta.url),'utf8'));
  },true);
  try{
   await tick();
   assert.equal(editor.value,'мой сеанс');
   assert.ok(doc.querySelector('#startup-splash'));
   assert.equal(doc.querySelector('#startup-tour'),null);
   await window.nativeCommand('open');
   assert.equal(opened,0);
   editor.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
   assert.equal(doc.querySelector('#startup-splash'),null);
   assert.equal(!!doc.querySelector('#startup-tour[open]'),!hide);
   assert.equal(window.localStorage.getItem('stroka.hide-startup-tour'),String(hide));
  }finally{window.close();}
 }
});

test('навигация по коду — правый щелчок берёт имя под указателем, поиск даже одного вызова открывает список',async()=>{
 const source='package p\nfunc Say() {}',use='package p\nfunc run() { Say() }',calls=[];
 const start=use.indexOf('Say');
 const {window,doc,editor,dialog,selected,key,filter,type}=await navigationTest({
  CodeNavigate:async(root,r)=>{
   if(r.kind==='interfaces')return {items:[]};
   calls.push([root,r.kind,r.offset]);
   return {items:[{name:'Say',kind:'usage',path:'sub/use.go',line:2,signature:'run() { Say() }',start,end:start+3}]};
  },
  WorkspaceOpenFile:async path=>({path:'/ws/'+path,text:use}),
 },[{path:'/ws/main.go',text:source}]);
 try{
  editor.setSelectionRange(0,7);
  const name=[...doc.querySelectorAll('#highlight-content span')].find(el=>el.textContent==='Say');
  doc.caretPositionFromPoint=()=>({offsetNode:name.firstChild,offset:2});
  const ev=new window.MouseEvent('contextmenu',{clientX:130,clientY:100,bubbles:true,cancelable:true});
  editor.dispatchEvent(ev);
  assert.equal(ev.defaultPrevented,true);
  assert.equal(selected(),'package');
  const menu=doc.querySelector('.workspace-context');
  assert.equal(menu.firstChild.textContent,'Найти использования');
  menu.firstChild.click();
  await tick();
  assert.deepEqual(calls,[['/ws','usages',source.indexOf('Say')]]);
  assert.ok(dialog.open);
  assert.match(dialog.textContent,/Найти использования · Say/);
  assert.match(dialog.textContent,/sub\/use\.go:2/);
  type(filter,'missing');assert.equal(doc.querySelectorAll('#code-results [role=option]').length,0);
  type(filter,'sub/');key('Enter',{},filter);await tick();
  assert.equal(dialog.open,false);
  assert.equal(editor.value,use);
  assert.equal(selected(),'Say');
  assert.equal(doc.querySelectorAll('#tabs [role=tab]').length,2);
  key('ArrowLeft',{altKey:true});await tick();
  assert.equal(editor.value,source);
  assert.equal(selected(),'package');
 }finally{window.close();}
});
