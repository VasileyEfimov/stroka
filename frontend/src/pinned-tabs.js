import {t} from './i18n.js';
import {ui} from './ide-zoom.js';
import {pinIcon} from './pin-icon.js';
import {contextMenu} from './tree-appearance.js';

const pinned=view=>typeof view.pin==='string';

// Порядок уже записан в сеансе. Стабильная сортировка сохраняет его внутри
// групп, даже если у данных сеанса и настроек вида разное время записи.
export function groupPins(tabs,views){
 for(const tab of tabs)if(!tab.path)delete views.get(tab).pin;
 tabs.sort((a,b)=>Number(pinned(views.get(b)))-Number(pinned(views.get(a))));
}

function boundary(tabs,views){
 const first=tabs.findIndex(tab=>!pinned(views.get(tab)));
 return first<0?tabs.length:first;
}

export function tabDropSlot(tabs,views,id,slot){
 const edge=boundary(tabs,views);
 return tabs.findIndex(tab=>tab.id===id)<edge?Math.min(slot,edge):Math.max(slot,edge);
}

// Не заменяем закреплённую кнопку при активации. Второй щелчок должен
// попасть на тот же узел, а обновление статуса не должно прерывать ввод.
export function pinnedButton(previous,tab,view,label){
 if(!pinned(view))return;
 let button=previous?.classList.contains('pinned')?previous.firstElementChild:null;
 if(!button||button.dataset.tab!==String(tab.id)){
  const group=document.createElement('div');
  group.className='tab pinned';
  button=document.createElement('button');
  button.innerHTML=pinIcon;
  button.append(document.createElement('span'));
  group.append(button);
 }
 const title=view.pin||label;
 button.lastElementChild.textContent=title;
 button.setAttribute('aria-label',t('Закреплено · ')+title);
 return button;
}

export function syncTabGroups(bar,groups){
 for(const [index,group] of groups.entries()){
  const previous=bar.children[index];
  if(!previous)bar.append(group);
  else if(previous!==group)previous.replaceWith(group);
 }
 while(bar.children.length>groups.length)bar.lastElementChild.remove();
}

function edit(button,apply){
 const group=button.parentElement;
 const input=document.createElement('input');
 input.className='tab-caption';
 input.setAttribute('aria-label',t('Подпись закреплённой вкладки'));
 input.autocomplete='off';
 input.value=button.lastElementChild.textContent;
 function finish(commit){
  input.onblur=null;
  input.remove();
  button.hidden=false;
  if(commit)apply(input.value.trim());
 }
 input.onblur=()=>finish(false);
 input.onkeydown=event=>{
  event.stopPropagation();
  if(event.isComposing||!['Escape','Enter'].includes(event.key))return;
  event.preventDefault();
  finish(event.key==='Enter');
  button.focus();
 };
 button.hidden=true;
 group.append(input);
 input.focus();
 input.select();
}

export function setupPinnedTabs(bar,{state,changed,close}){
 function handle(event,rename){
  const button=event.target.closest('[role=tab]');
  if(!button)return;
  const {root,tabs,views,blocked}=state();
  if(!root||blocked)return;
  const tab=tabs.find(t=>t.id===Number(button.dataset.tab));
  if(!tab?.path||tab.virtual)return;
  const view=views.get(tab);
  const valid=()=>{
   const current=state();
   return button.isConnected&&tabs===current.tabs&&views===current.views&&!current.blocked;
  };
  function toggle(){
   if(!valid())return;
   tabs.splice(tabs.indexOf(tab),1);
   if(pinned(view))delete view.pin;
   else view.pin='';
   // Последняя в левой группе или первая в правой.
   tabs.splice(boundary(tabs,views),0,tab);
   changed(tab);
  }
  function changeLabel(){
   if(!valid())return;
   edit(button,title=>{
    if(!valid())return;
    view.pin=title;
    changed(tab);
   });
  }
  if(rename){
   if(pinned(view))changeLabel();
   return;
  }
  const actions=[[pinned(view)?t('Открепить'):t('Закрепить'),toggle]];
  if(pinned(view))actions.push([t('Изменить подпись…'),changeLabel]);
  actions.push([t('Закрыть вкладку'),()=>{if(valid())close(tab.id);}]);
  const menu=contextMenu(event,actions,event.type==='keydown'?ui.rect(button):null);
  menu.onfocusout=e=>{if(e.relatedTarget&&!menu.contains(e.relatedTarget))menu.remove();};
  menu.addEventListener('keydown',e=>{if(e.key==='Escape'){menu.remove();button.focus();}});
  menu.firstChild.focus();
 }
 bar.addEventListener('contextmenu',event=>handle(event,false));
 bar.addEventListener('dblclick',event=>{if(!event.button)handle(event,true);});
 bar.addEventListener('keydown',event=>{
  if(event.key==='ContextMenu'||event.shiftKey&&event.key==='F10')handle(event,false);
 });
}
