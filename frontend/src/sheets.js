import {t,tError} from './i18n.js';
import {ui} from './ide-zoom.js';
import {hideHint} from './hints.js';
import {logError} from './system-log.js';
import './sheets.css';
import {validCommand} from './terminal.js';
import k8s from './assets/sheets/k8s.svg';
import redis from './assets/sheets/redis.svg';
import ssh from './assets/sheets/ssh.svg';

import bash from './assets/sheets/bash.svg';
import postgres from './assets/sheets/postgres.svg';
import scylla from './assets/sheets/scylla.svg';
import clickhouse from './assets/sheets/clickhouse.svg';

const icons={K8s:k8s,Redis:redis,SSH:ssh,Bash:bash,PostgreSQL:postgres,ScyllaDB:scylla,ClickHouse:clickhouse};
const paths={
 add:'M12 5v14M5 12h14',more:'M5 12h.2M12 12h.2M19 12h.2',
 copy:'M9 9h11v12H9z M15 6V3H4v12h2',
 paste:'M19 5v7a3 3 0 0 1-3 3H4m5-5-5 5 5 5',
 edit:'m4 16-1 5 5-1L21 7l-4-4z M14 6l4 4',
 delete:'M4 6h16M9 6V3h6v3m-9 0 1 15h10l1-15M10 10v7m4-7v7',
 close:'m6 6 12 12M6 18 18 6',
};

function node(tag,cls,text){
 const item=document.createElement(tag);
 if(cls)item.className=cls;
 if(text!=null)item.textContent=text;
 return item;
}

function action(label,fn,cls){
 const b=node('button',cls,label);
 b.type='button';b.onclick=fn;
 return b;
}

export function setupSheets({api,terminal,readPreference,writePreference,notice}){
 const nav=document.querySelector('#main-menu');
 let defaults;
 function descriptionOf(entry){
  // Совпасть должны и команда, и исходная подпись. Пользователь мог
  // изменить любой из этих двух текстов или импортировать свою запись.
  const source=defaults?.[section]?.find(item=>item.command===entry.command);
  return source?.description===entry.description?t(entry.description):entry.description;
 }
 const buttons=node('div','sheet-launchers');
 buttons.setAttribute('role','group');buttons.setAttribute('aria-label',t('Шпаргалки команд'));
 const popup=node('dialog');popup.id='command-sheet';
 popup.setAttribute('aria-labelledby','sheet-title');
 const title=node('h2');title.id='sheet-title';
 const logo=node('img');logo.alt='';
 const top=node('div','sheet-head'),message=node('div','sheet-message');
 message.setAttribute('role','status');
 const search=node('input');search.type='search';search.placeholder=t('Поиск по команде или описанию');
 search.setAttribute('aria-label',search.placeholder);
 const list=node('div','sheet-list'),view=node('div','sheet-view');
 let section='',data=null,busy=false,revision=0,mode='list';
 const close=()=>{if(!popup.open)return;revision++;busy=false;popup.close();data=null;hideHint();};
 const info=(text='',error=false)=>{if(error)logError(t('Шпаргалки'),text);message.textContent=text;message.classList.toggle('error',error);};
 function icon(key,label,fn){
  const button=action('',fn,'sheet-icon');
  button.dataset.action=key;
  button.setAttribute('aria-label',label);
  button.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+paths[key]+'"/></svg>';
  button.dataset.hint='';
  return button;
 }

 function activate(name){
  hideHint();
  if(!visible||!Object.hasOwn(icons,name)||(busy&&mode!=='list')||document.querySelector('dialog[open]:not(#command-sheet)'))return;
  if(popup.open&&section===name){close();return;}
  document.querySelectorAll('header details[open]').forEach(item=>item.open=false);
  busy=false;section=name;title.textContent=name;logo.src=icons[name];data=null;
  search.value='';showList();
  const bottom=nav.hidden?0:ui.rect(nav).bottom;
  popup.style.setProperty('--sheet-top',(bottom+5)+'px');
  if(!popup.open)popup.showModal();
  search.focus();
  void load();
 }

 // GTK размещает кнопки в системной строке меню. В других WebView
 // используем ту же строку, что и у встроенного меню «Файл».
 for(const [name,src] of Object.entries(icons)){
  const b=action('',()=>activate(name),'sheet-launch');
  b.setAttribute('aria-label',name);b.setAttribute('aria-haspopup','dialog');
  const img=node('img');img.src=src;img.alt='';
  b.dataset.hint='';b.append(img);buttons.append(b);
 }
 nav.classList.add('sheet-nav');nav.append(buttons);
 const unsubscribe=window.runtime?.EventsOn?.('command-sheet',activate);
 window.addEventListener('pagehide',()=>unsubscribe?.(),{once:true});
 const key='stroka.sheets-visible';
 const command=nav.querySelector('[data-command=toggleSheets]');
 let visible=readPreference(key)==='true';
 let pending=Promise.resolve();
 function renderButtons(){
  buttons.hidden=!visible;
  command.setAttribute('aria-pressed',String(visible));
  if(!api()?.InstallSheetButtons)return;
  // GTK меняет видимость уже установленных кнопок. Сохраняем порядок
  // при быстром переключении до завершения предыдущего вызова Wails.
  const show=visible;
  pending=pending.then(()=>api().InstallSheetButtons(show))
   .then(installed=>{nav.hidden=!!installed;},()=>{nav.hidden=false;});
 }
 function toggle(){
  hideHint();
  visible=!visible;
  writePreference(key,String(visible));
  renderButtons();
 }
 nav.hidden=!!api()?.InstallSheetButtons;
 renderButtons();

 const add=icon('add',t('Добавить команду'),()=>edit());
 const more=icon('more',t('Импорт и экспорт YAML'),()=>mode==='transfer'?showList():transfer());
 top.append(logo,title,add,more,icon('close',t('Закрыть'),close));
 popup.append(top,search,message,list,view);document.body.append(popup);
 popup.oncancel=event=>{event.preventDefault();close();};
 popup.onkeydown=event=>{
  if(event.key==='Escape'){event.preventDefault();close();}
  event.stopPropagation();
 };
 popup.onclick=event=>{
  if(event.target!==popup)return;
  const {x,y}=ui.point(event);
  const r=ui.rect(popup);
  if(x>=r.left&&x<=r.right&&y>=r.top&&y<=r.bottom)return;
  // Встроенную строку меню перекрывает прозрачный фон dialog.
  if(!nav.hidden)for(const button of buttons.children){
   const b=ui.rect(button);
   if(x>=b.left&&x<b.right&&y>=b.top&&y<b.bottom){
    button.click();return;
   }
  }
  close();
 };
 function screen(next){
  mode=next;info();hideHint();
  view.replaceChildren();view.hidden=next==='list';
  list.hidden=search.hidden=!view.hidden;
  more.setAttribute('aria-expanded',String(next==='transfer'));
  add.hidden=next!=='list';
  more.hidden=!['list','transfer'].includes(next);
 }
 function showList(){
  screen('list');render();search.focus();
 }
 function enable(){
  add.disabled=more.disabled=busy||!data;
  for(const item of popup.querySelectorAll('.sheet-row button,.sheet-view button,.sheet-view textarea'))item.disabled=busy;
  updateTarget();
 }
 // Запоздалый результат предыдущего меню не должен менять активный раздел.
 async function task(run,done){
  if(busy)return;
  const key=++revision;
  busy=true;info();hideHint();enable();
  try{
   const result=await run();
   if(key===revision)done(result);
  }catch(err){
   if(key===revision)info(tError(err),true);
  }finally{if(key===revision){busy=false;enable();}}
 }
 function load(){
  return task(async()=>{
   if(!defaults&&api().DefaultCommandSheets)defaults=await api().DefaultCommandSheets();
   return api().CommandSheets();
  },result=>{data=result;render();});
 }
 window.addEventListener('focus',()=>{
  if(popup.open&&mode==='list'&&!busy)void load();
 });
 function saved(result){
  data=result;search.value='';showList();
 }
 function updateTarget(){
  const target=terminal.target();
  for(const b of list.querySelectorAll('[data-action=paste]')){
   b.disabled=busy||!target;
   b.setAttribute('aria-label',target?t('Вставить в терминал · ')+target.label:t('Нет активного сеанса терминала'));
   b.dataset.target=target?.id??'';
  }
 }
 terminal.onTarget(updateTarget);
 function render(){
  hideHint();
  const query=search.value.trim().toLowerCase();
  const items=(data?.[section]||[]).filter(entry=>
   !query||entry.command.toLowerCase().includes(query)||descriptionOf(entry).toLowerCase().includes(query));
  const content=document.createDocumentFragment();
  for(const entry of items){
   const row=node('div','sheet-row'),body=node('div','sheet-body');
   body.append(node('code','',entry.command),node('span','',descriptionOf(entry)));
   const copy=icon('copy',t('Скопировать команду'),async()=>{
    const key=revision;
    try{
     if(window.runtime?.ClipboardSetText){
      if(await window.runtime.ClipboardSetText(entry.command)===false)throw Error(t('Буфер обмена недоступен'));
     }else await navigator.clipboard.writeText(entry.command);
     if(key===revision)info(t('Команда скопирована'));
    }catch(err){if(key===revision)info(tError(err),true);}
   });
   const paste=icon('paste',t('Вставить в терминал'),()=>{
    const id=Number(paste.dataset.target);
    if(!id||terminal.target()?.id!==id){updateTarget();return;}
    close();
    try{terminal.pasteCommand(id,entry.command);}catch(error){notice(error.message);}
   });
   row.append(body,copy,paste,icon('edit',t('Изменить команду'),()=>edit(entry)),icon('delete',t('Удалить команду'),()=>remove(entry)));
   content.append(row);
  }
  if(!items.length&&data)content.append(node('p','',query?t('Ничего не найдено'):t('Здесь пока нет команд. Добавьте первую кнопкой «+».')));
  list.replaceChildren(content);list.scrollTop=0;updateTarget();
 }
 search.oninput=()=>{info();render();};
 function actions(label,fn,cls='primary'){
  const group=node('div','sheet-actions');
  const cancel=action(t('Отмена'),showList);
  group.append(cancel,action(label,fn,cls));view.append(group);
  return cancel;
 }
 function edit(before){
  screen('edit');
  function field(label,value){
   const host=node('label','',label),input=node('textarea');
   input.spellcheck=false;input.rows=2;input.value=value||'';
   host.append(input);view.append(host);return input;
  }
  const command=field(t('Команда'),before?.command),description=field(t('Описание'),before&&descriptionOf(before));
  function save(){
   for(const input of [command,description]){
    if(!validCommand(input.value)){
     info(input.parentElement.firstChild.data+t(' — нужна одна непустая строка без управляющих символов, до 8192 байт.'),true);
     input.focus();return;
    }
   }
   const unchanged=before&&description.value===descriptionOf(before)&&command.value===before.command;
   const entry={command:command.value,description:unchanged?before.description:description.value};
   void task(()=>api().ChangeSheet(section,before?'edit':'add',before||{},entry),saved);
  }
  actions(t('Сохранить'),save);command.focus();
 }
 function remove(entry){
  screen('delete');
  view.append(node('p','',t('Удалить команду из раздела ')+section+'?'),node('code','',entry.command));
  actions(t('Удалить'),()=>task(()=>api().ChangeSheet(section,'delete',entry,{}),saved),'danger').focus();
 }
 function transfer(){
  screen('transfer');
  for(const scope of [section,'']){
   const label=scope||t('все разделы');
   view.append(action(t('Импортировать · ')+label,()=>task(()=>api().PreviewSheetImport(scope),preview)),
    action(t('Экспортировать · ')+label,()=>task(()=>api().ExportSheets(scope),ok=>{if(ok)info(t('Шпаргалки сохранены'));})));
  }
  view.append(node('p','', t('YAML содержит полный текст команд. Перед отправкой проверьте файл. Используйте переменные окружения вместо паролей и токенов.')));
  view.prepend(node('h3','',t('Обмен через YAML')));
  view.querySelector('button').focus();
 }
 function preview(incoming){
  if(!incoming)return;
  screen('import');
  view.append(node('h3','',t('Импорт из YAML')));
  let count=0;
  for(const name of Object.keys(icons)){
   if(!incoming[name])continue;
   count+=incoming[name].length;
   view.append(node('p','',name+t(' · новых команд: ')+incoming[name].length));
  }
  view.append(node('p','',t('Совпадения пропущены. Сохранённые описания останутся без изменений.')));
  if(!count){const back=action(t('Вернуться'),showList);view.append(back);back.focus();return;}
  actions(t('Импортировать'),()=>task(()=>api().ImportSheets(incoming),saved)).focus();
 }
 return {close,toggle};
}
