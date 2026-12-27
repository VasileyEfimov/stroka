import {t,tError} from './i18n.js';
import {terminalPane,terminalControls,terminalDrag} from './terminal-panels.js';
import {ui} from './ide-zoom.js';
import {logError} from './system-log.js';
import {commandKey} from './command-key.js';
import {bottomResize} from './bottom-resize.js';
import {terminalDrain} from './terminal-drain.js';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';

// Все данные оболочки передаются xterm как байты: HTML и разрывы UTF-8 безопасны.
export function setupTerminal({api, onShow, directory, readPreference, writePreference}) {
 const shortcut=document.querySelector('#terminal-shortcut');
 const panel=document.querySelector('#terminal-panel');
 const splitter=document.querySelector('#terminal-splitter');
 const container=panel.querySelector('.terminal-panes');
 const message=panel.querySelector('.terminal-message');
 const left=terminalPane(t('Вкладки терминала слева')),right=terminalPane(t('Вкладки терминала справа'));
 const panes=[left,right];
 const controls=terminalControls(container,left,right,{toggle,split,save});
 const cancelDrag=terminalDrag(container,panes,move);
 let targetChanged=()=>{};
 // tabs хранит порядок запуска. В панелях меняются только ссылки на те же сеансы.
 const tabs=[];
 let current=left,busy=false,disposed=false,covered=false,requested=false;
 let screenReaderMode=readPreference('stroka.terminal-reader')==='true';
 const readerItem=document.querySelector('[data-command=terminalReader]');
 readerItem.setAttribute('aria-pressed',String(screenReaderMode));
 const layoutKey='stroka.terminal-layout',limit=16;
 function save(){
  if(disposed||busy||!tabs.length)return;
  // Индексы новых оболочек при восстановлении, без их системных идентификаторов.
  writePreference(layoutKey,JSON.stringify({
   visible:requested,count:tabs.length,order:panes.flatMap(p=>p.tabs.map(tab=>tabs.indexOf(tab))),
   split:right.tabs.length?left.tabs.length:0,ratio:controls.ratio,
   selected:panes.map(p=>p.tabs.indexOf(p.selected)),right:current===right,
  }));
 }
 function visibility(visible){
  requested=visible;
  panel.hidden=!visible||covered;
  shortcut.setAttribute('aria-expanded',String(!panel.hidden));
  if(!panel.hidden){size();revealSelected();}
  else cancelDrag();
 }
 function restore(){
  if(disposed||busy||tabs.length||!api()?.TerminalOpen)return;
  let layout;
  try{layout=JSON.parse(readPreference(layoutKey));}catch{return;}
  // Лимит совпадает с usecase.Terminals.Open. Повреждённая настройка
  // не должна запускать произвольное число локальных процессов.
  if(typeof layout?.visible!=='boolean'||!Number.isInteger(layout.count)||layout.count<1||layout.count>limit)return;
  visibility(layout.visible);
  void openTabs(left,layout);
 }
 function arrange({count,order,split,selected,ratio,right:focusRight}){
  // Старый формат хранит только count и visible. Если открылась лишь часть
  // оболочек, оставляем доступными только успешно запущенные.
  const valid=Array.isArray(order)&&order.length===count&&new Set(order).size===count&&
   order.every(i=>Number.isInteger(i)&&i>=0&&i<count);
  const items=valid?order.map(i=>tabs[i]):tabs;
  const boundary=Number.isInteger(split)&&split>0&&split<count?split:count;
  left.tabs=items.slice(0,boundary).filter(Boolean);
  right.tabs=items.slice(boundary).filter(Boolean);
  for(const [i,pane] of panes.entries()){
   const index=selected?.[i];
   pane.selected=(Number.isInteger(index)&&pane.tabs[index])||pane.tabs.at(-1);
  }
  current=focusRight===true&&right.selected?right:left;
  if(left.selected&&right.selected)controls.show(true,ratio);
  else collapse();
 }
 const showError=error=>{logError(t('Терминал'),error);message.textContent=tError(error);};
 // xterm сопоставляет координаты мыши с ячейками без учёта CSS zoom.
 // Его сетку оставляем в пикселях окна, масштаб задаём шрифтом терминала.
 const fontSize=()=>13*ui.scale;
 function resizeText(){
  for(const pane of panes)pane.views.style.zoom=String(1/ui.scale);
  for(const {term} of tabs)if(term.options.fontSize!==fontSize())term.options.fontSize=fontSize();
 }
 resizeText();
 window.addEventListener('resize',resizeText);
 const size=bottomResize(panel,splitter,{key:'stroka.terminal-height',minimum:1/7,maximum:1/2,readPreference,writePreference,fit});
 function fit(){
  if(!panel.hidden)for(const pane of panes)pane.selected?.fit.fit();
 }
 function updateButtons(){
  for(const pane of panes)pane.add.disabled=busy||tabs.length>=limit;
  controls.button.disabled=busy||!tabs.length||(!right.selected&&tabs.length>=limit);
 }
 function setBusy(value){
  busy=value;
  if(value)cancelDrag();
  updateButtons();
  targetChanged();
 }
 function focusPane(pane){
  current=pane;
  for(const p of panes)p.node.classList.toggle('current',p===pane);
  save();targetChanged();
 }
 function render(){
  cancelDrag();
  for(const pane of panes){
   pane.list.replaceChildren();
   for(const tab of pane.tabs){
    const item=document.createElement('div');item.className='terminal-tab';
    const button=document.createElement('button');
    button.setAttribute('role','tab');
    button.setAttribute('aria-selected',String(tab===pane.selected));
    button.textContent=tab.label;button.dataset.hint=tab.label;
    button.onclick=()=>activate(pane,tab);
    const close=document.createElement('button');
    close.textContent='×';close.setAttribute('aria-label',t('Закрыть ')+tab.label);
    close.dataset.hint='';close.disabled=tabs.length===1;
    close.onclick=()=>closeTab(pane,tab);
    item.append(button,close);pane.list.append(item);
    if(tab.host.parentElement!==pane.views)pane.views.append(tab.host);
    tab.host.hidden=tab!==pane.selected;
   }
  }
 }
 function revealSelected(){
  for(const pane of panes){
   pane.list.querySelector('[aria-selected=true]')?.parentElement.scrollIntoView?.({block:'nearest',inline:'nearest'});
  }
 }
 function activate(pane,tab,focus=true){
  pane.selected=tab;
  focusPane(pane);render();fit();
  if(!panel.hidden){
   revealSelected();
   if(focus)tab.term.focus();
  }
 }
 function collapse(){
  const selected=current.selected||left.selected||right.selected;
  left.tabs.push(...right.tabs);right.tabs=[];
  left.selected=selected;right.selected=null;current=left;
  controls.show(false);
  updateButtons();
 }
 function split(){
  if(busy||!tabs.length)return;
  if(!right.selected)return openTabs(right);
  collapse();activate(left,left.selected);
 }
 function remove(pane,tab){
  const index=pane.tabs.indexOf(tab);
  pane.tabs.splice(index,1);
  if(pane.selected===tab)pane.selected=pane.tabs[index]||pane.tabs.at(-1);
 }
 function move(tab,source,dest,slot){
  if(busy||!source.tabs.includes(tab))return;
  if(source===dest&&source.tabs.indexOf(tab)<slot)slot--;
  remove(source,tab);
  dest.tabs.splice(slot,0,tab);
  dest.selected=tab;current=dest;
  if(!source.tabs.length)collapse();
  activate(current,tab);
 }
 async function closeTab(pane,tab){
  if(tabs.length<=1||busy)return;
  setBusy(true);
  try{
   await api().TerminalClose(tab.id);
   if(disposed)return;
   remove(pane,tab);
   tabs.splice(tabs.indexOf(tab),1);tab.term.dispose();tab.host.remove();
   if(!pane.tabs.length)collapse();
   activate(current,current.selected);
  }catch(error){showError(error);}finally{setBusy(false);save();}
 }
 async function openTabs(pane,layout=null){
  if(busy||disposed||tabs.length>=limit)return;
  setBusy(true);message.textContent='';
  const before=tabs.length;
  try{
   if(!api()?.TerminalOpen)throw Error(t('Системный терминал доступен в приложении Stroka.'));
   const dir=directory();
   for(let i=0;i<(layout?.count??1)&&!disposed;i++){
    const info=await api().TerminalOpen(dir,80,24);
    if(disposed)return;
    attach(info);
   }
  }catch(error){showError(error);}
  finally{
   const opened=!disposed&&tabs.length>before;
   if(opened){
    if(layout)arrange(layout);
    else{
     if(pane===right&&!right.selected)controls.show(true);
     pane.tabs.push(tabs.at(-1));pane.selected=tabs.at(-1);current=pane;
    }
   }
   setBusy(false);
   if(opened)activate(current,current.selected,!layout);
  }
 }
 // В двух частях Tab может начать переход. До отпускания или следующей
 // клавиши не шлём его в PTY, иначе сработает и автодополнение оболочки.
 let tabState='idle',paneArrow=null;
 function resetPaneKeys(){tabState='idle';paneArrow=null;}
 panel.addEventListener('focusout',resetPaneKeys);
 panel.addEventListener('keyup',event=>{if(event.key===paneArrow)paneArrow=null;},true);
 window.addEventListener('blur',resetPaneKeys);
 function paneShortcut(term,event,plain){
  const isTab=event.key==='Tab'||event.code==='Tab';
  if(event.type==='keyup'&&isTab){
   if(tabState==='pending')term.input('\t');
   tabState='idle';
  }
  if(event.type!=='keydown')return false;
  // После смены фокуса WebKitGTK может не пометить первый повтор как repeat.
  // Не отдаём стрелку новой оболочке до keyup, даже если Tab или Shift уже отпущен.
  if(event.key===paneArrow)return true;
  if(right.selected&&plain&&!event.shiftKey){
   if(isTab){
    if(tabState==='idle'&&!event.repeat)tabState='pending';
    return true;
   }
   if(tabState!=='idle'&&(event.key==='ArrowLeft'||event.key==='ArrowRight')){
    const pane=event.key==='ArrowLeft'?left:right;
    pane.selected.term.focus();
    // Устанавливаем после focusout, чтобы можно было перейти обратно с тем же Tab.
    tabState='switching';
    paneArrow=event.key;
    return true;
   }
  }
  if(tabState==='pending'){
   tabState='idle';
   term.input('\t');
  }
  return false;
 }
 function attach(info){
   const host=document.createElement('div');host.className='terminal-view';left.views.append(host);
   const term=new Terminal({fontSize:fontSize(),fontFamily:'ui-monospace, "DejaVu Sans Mono", monospace',scrollback:3000,screenReaderMode,convertEol:false,allowProposedApi:false,theme:{background:'#141b23',foreground:'#e2e8f0'}});
   const fitAddon=new FitAddon();term.loadAddon(fitAddon);
   const tab={id:info.id,label:`${info.shell} · ${info.id}`,term,fit:fitAddon,host,exited:false,input:Promise.resolve()};
   try{term.open(host);}catch(error){term.dispose();host.remove();throw error;}
   tabs.push(tab);
   host.hidden=true;
   tab.ready=terminalDrain({
    interval:()=>panel.hidden||host.hidden?60:16,
    poll:()=>api().TerminalPoll(tab.id),
    write:(bytes,done)=>term.write(bytes,done),
    closed:()=>disposed||!tabs.includes(tab),
    exit:error=>{
     tab.exited=true;targetChanged();
     if(error){showError(error);return;}
     term.write(t('\r\n[Оболочка завершена. Новая вкладка: Ctrl+Shift+T]\r\n'));
     tab.label+=t(' — завершён');render();
    },
   });
   // Приглашение могло прийти до ответа TerminalOpen.
   tab.ready();
   term.attachCustomKeyEventHandler(event=>{
    const plain=!event.ctrlKey&&!event.metaKey&&!event.altKey;
    if(event.isComposing||event.getModifierState?.('AltGraph'))return true;
    if(paneShortcut(term,event,plain)){
     event.preventDefault();
     return false;
    }
    if(event.metaKey&&!commandKey(event))return false;
    const letter=/^Key[A-Z]$/.test(event.code)?event.code.charCodeAt(3):event.keyCode;
    if(commandKey(event)&&event.shiftKey){
     if(letter===84)return false;
     if(letter===67||letter===86){
      if(event.type==='keydown'){
       event.preventDefault();
       if(!event.repeat&&letter===86)tab.input=tab.input.then(()=>pasteText(tab)).catch(showError);
       if(!event.repeat&&letter===67&&term.hasSelection())void copySelection(term.getSelection());
      }
      return false;
     }
    }
    // Отменяем также стандартное действие WebView (Ctrl+V, Ctrl+P,
    // уход фокуса по Tab). В обеих раскладках отправляем ровно один код.
    if(plain&&(event.key==='Tab'||event.code==='Tab')||
       event.ctrlKey&&!event.metaKey&&!event.altKey&&!event.shiftKey&&letter>=65&&letter<=90){
     if(event.type==='keydown'){
      event.preventDefault();
      term.input(plain?(event.shiftKey?'\x1b[Z':'\t'):String.fromCharCode(letter-64));
     }
     return false;
    }
    return !(plain&&event.shiftKey&&['ArrowLeft','ArrowRight'].includes(event.key));
   });
   term.onData(data=>{
    if(tab.exited)return;
    tab.ready.input();
    if(tab.pasted)tab.pasted.push(data);
    else tab.input=tab.input.then(()=>writeInput(tab,data)).catch(showError);
   });
   term.onResize(({cols,rows})=>{if(!tab.exited)void api().TerminalResize(tab.id,cols,rows).catch(showError);});
 }
 const unsubscribe=window.runtime?.EventsOn('terminal-ready',id=>tabs.find(tab=>tab.id===id)?.ready());
 function toggle(){
  const show=panel.hidden;
  if(show)onShow?.();
  visibility(show);save();
  if(panel.hidden)document.querySelector('#editor').focus();
  else if(!tabs.length)void openTabs(current);
  else current.selected?.term.focus();
 }
 shortcut.onclick=toggle;
 for(const pane of panes){
  pane.add.onclick=()=>openTabs(pane);
  pane.views.addEventListener('focusin',()=>{if(current!==pane)focusPane(pane);});
 }
 updateButtons();
 panel.addEventListener('keydown',event=>{
  const pane=panes.find(p=>p.node.contains(event.target))||current;
  if(event.shiftKey&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&['ArrowLeft','ArrowRight'].includes(event.key)){
   event.preventDefault();
   if(!event.repeat&&event.key!==paneArrow){
    // Как при соединении панелей, идём по видимому порядку, а не по порядку запуска.
    const list=left.tabs.concat(right.tabs);
    const index=list.indexOf(pane.selected)+(event.key==='ArrowLeft'?-1:1);
    if(list[index])activate(index<left.tabs.length?left:right,list[index]);
    paneArrow=event.key;
   }
  }
  if(commandKey(event)&&event.shiftKey&&event.code==='KeyT'){event.preventDefault();if(!event.repeat)void openTabs(pane);}
  // Остальные сочетания принадлежат оболочке, а не редактору документов.
  event.stopPropagation();
 });
 const observer=new ResizeObserver(fit);for(const pane of panes)observer.observe(pane.views);
 window.addEventListener('pagehide',()=>{save();disposed=true;unsubscribe?.();observer.disconnect();for(const tab of tabs)tab.term.dispose();},{once:true});
 function target(){
  const active=current.selected;
  return !disposed&&!busy&&active&&!active.exited?{id:active.id,label:active.label}:null;
 }
 async function copySelection(text){
  try{
   if(window.runtime?.ClipboardSetText){
    if(await window.runtime.ClipboardSetText(text)===false)throw Error(t('Буфер обмена недоступен'));
   }else await navigator.clipboard.writeText(text);
  }catch(error){showError(error);}
 }
 async function writeInput(tab,data){
  for(let offset=0;offset<data.length;){
   if(disposed||tab.exited||!tabs.includes(tab))return;
   let end=Math.min(offset+8192,data.length);
   if(end<data.length&&data.charCodeAt(end-1)>=0xd800&&data.charCodeAt(end-1)<=0xdbff)end--;
   await api().TerminalWrite(tab.id,data.slice(offset,end));
   offset=end;
  }
 }
 async function pasteText(tab){
  const focused=()=>target()?.id===tab.id&&!panel.hidden&&tab.host.contains(document.activeElement);
  if(!focused())return;
  const text=await (window.runtime?.ClipboardGetText?.()??navigator.clipboard.readText());
  if(!text||!focused())return;
  // xterm синхронно отдаёт обрамлённый текст в onData. Пишем его в рамках
  // этого места очереди, иначе быстрый Enter обгонит чтение буфера.
  const chunks=tab.pasted=[];
  try{tab.term.paste(text);}finally{tab.pasted=null;}
  for(const data of chunks)await writeInput(tab,data);
 }
 function toggleReader(){
  screenReaderMode=!screenReaderMode;
  readerItem.setAttribute('aria-pressed',String(screenReaderMode));
  writePreference('stroka.terminal-reader',String(screenReaderMode));
  for(const tab of tabs)tab.term.options.screenReaderMode=screenReaderMode;
  return screenReaderMode;
 }
 function pasteCommand(id,text){
  const active=current.selected;
  if(!target()||active.id!==id)throw Error(t('Активная вкладка терминала недоступна.'));
  if(!validCommand(text))throw Error(t('Допустима только одна строка без управляющих символов.'));
  // xterm вставляет в позицию курсора и соблюдает режим bracketed paste.
  // onData направит текст в ту же очередь, что и обычный ввод, без Enter.
  onShow?.();visibility(true);save();fit();
  active.term.focus();active.term.paste(text);
 }
 return {restore,save,target,toggleReader,pasteCommand,onTarget(fn){targetChanged=fn;},cover(value){covered=value;visibility(requested);}};
}

export function validCommand(text){
 return typeof text==='string'&&!!text.trim()&&!/[\x00-\x1f\x7f-\x9f\u2028\u2029]/.test(text)&&new Blob([text]).size<=8192;
}
