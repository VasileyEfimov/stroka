import {t,htmlT} from './i18n.js';
import {reviewContext} from './clients/context-dialog.js';
import {materialize,terminalLine} from './clients/context.js';
import {bottomResize} from './bottom-resize.js';
import {setupDatabase} from './database/index.js';
import {setupKafka} from './kafka/index.js';
import {setupKubernetes} from './kubernetes/index.js';
import './database/database.css';
import './client-panels.css';

const clients=[
 ['db',t('Базы данных'),setupDatabase,'<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14a8 3 0 0 0 16 0V5M4 12a8 3 0 0 0 16 0"/>'],
 ['kafka','Kafka',setupKafka,'<path d="M6 6v12m2-7 8-5M8 13l8 5"/><circle cx="6" cy="12" r="3"/><circle cx="6" cy="4" r="2"/><circle cx="6" cy="20" r="2"/><circle cx="18" cy="5" r="2.5"/><circle cx="18" cy="19" r="2.5"/>'],
 ['k8s','Kubernetes',setupKubernetes,'<path d="m12 2 8 4 2 9-5 7H7l-5-7 2-9Z"/><circle cx="12" cy="12.5" r="5"/><path d="M12 5v15M5 10l14 5M5 15l14-5"/>'],
];

// Полоса кнопок и изменение высоты общие. Скрытие панели сохраняет запрос
// в работе, смена пространства останавливает все старые контроллеры.
export function setupClientPanels({api,terminal,beforeShow,readPreference,writePreference}){
 const strip=document.querySelector('#panel-shortcuts');
 const panel=document.createElement('section');
 panel.id='client-tools';
 panel.hidden=true;
 panel.innerHTML=`<div class="git-height" role="separator" aria-label="${htmlT('Высота панели клиентов')}"
  aria-orientation="horizontal" aria-valuemin="25" aria-valuemax="85" tabindex="0"></div>
  <div class="client-caption"><b></b><span></span>
   <button type="button" class="client-send-terminal" data-hint="${htmlT('Вставить контекст вкладки в терминал с агентом')}">${htmlT('В терминал…')}</button>
   <button type="button" class="client-hide" aria-label="${htmlT('Скрыть панель')}" data-hint="${htmlT('Скрыть панель')}">−</button></div>`;
 const fit=bottomResize(panel,panel.firstChild,{
  key:'stroka.client-tools-height',minimum:.25,maximum:.85,
  readPreference:key=>readPreference(key)||'.55',writePreference,
 });
 const entries=new Map();
 let workspace='',active=null;
 function hide(){
  if(!active)return;
  active.button.setAttribute('aria-expanded','false');
  panel.hidden=true;
  active=null;
  terminal.cover(false);
 }
 function show(entry){
  if(entry===active){hide();return;}
  if(!active){beforeShow();terminal.cover(true);}
  active?.button.setAttribute('aria-expanded','false');
  active=entry;
  for(const other of entries.values())if(other.root)other.root.hidden=other!==entry;
  entry.button.setAttribute('aria-expanded','true');
  panel.querySelector('b').textContent=entry.title;
  const path=panel.querySelector('.client-caption span');
  path.textContent=workspace;
  path.title=workspace;
  panel.hidden=false;
  fit();
  if(!entry.root){
   entry.root=document.createElement('div');
   entry.root.className='client-mount';
   panel.append(entry.root);
   if(workspace)entry.client=entry.setup({root:entry.root,api,workspace});
   else entry.root.textContent=t('Откройте пространство или подключите папку для работы с подключениями.');
  }
 }
 for(const [id,title,setup,icon] of clients){
  const button=document.createElement('button');
  button.id=id+'-shortcut';
  button.dataset.hint=title;
  button.setAttribute('aria-label',title);
  button.setAttribute('aria-controls',panel.id);
  button.setAttribute('aria-expanded','false');
  button.innerHTML=`<svg viewBox="0 0 24 24" aria-hidden="true">`+icon+'</svg>';
  const entry={button,title,setup};
  button.onclick=()=>show(entry);
  strip.insertBefore(button,document.querySelector('#terminal-shortcut'));
  entries.set(id,entry);
 }
 window.runtime?.EventsOn?.('client-command',(kind,operation,text)=>{
  entries.get(kind)?.client?.report?.(operation,text);
 });
 const snapshot=()=>active?.client?.context?.();
 let dialog;
 function review(target,accept){
  const item=snapshot();
  if(!item)return;
  dialog=reviewContext(item,{target,accept});
 }
 panel.querySelector('.client-hide').onclick=hide;
 panel.querySelector('.client-send-terminal').onclick=()=>{
  const target=terminal.target();
  if(!snapshot()||!target){
   const note=document.createElement('dialog');
   note.className='client-dialog';
   note.textContent=snapshot()?t('Сначала откройте терминал, запустите в нём агента и вернитесь к этой вкладке.'):t('Сначала откройте вкладку подключения.');
   const close=document.createElement('button');
   close.textContent=t('Закрыть');
   close.onclick=()=>note.close();
   note.append(close);note.onclose=()=>note.remove();
   document.body.append(note);note.showModal();return;
  }
  review(target,async(item,live)=>{
   const data=await materialize(api(),item);
   if(live()&&workspace===item.scope[0])terminal.pasteCommand(target.id,terminalLine(data));
  });
 };
 panel.onkeydown=event=>{
  if(event.key==='Escape'&&!event.defaultPrevented)hide();
  event.stopPropagation();
 };
 document.querySelector('.work-content').append(panel);
 return {hide,snapshot,attach:accept=>review(null,accept),switchWorkspace(root){
  if(workspace===root)return;
  dialog?.close();dialog=null;
  workspace=root;
  for(const entry of entries.values()){
   entry.client?.destroy();
   entry.root?.remove();
   entry.client=entry.root=null;
  }
  if(active){
   const current=active;
   active=null;
   show(current);
  }
 }};
}
