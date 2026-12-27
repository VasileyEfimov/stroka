import {t} from './i18n.js';
import {ui} from './ide-zoom.js';
import {contextMenu} from './tree-appearance.js';

// В нативном списке WebKitGTK пункты select показывают только текст.
// Имя и путь всегда остаются текстом, SVG берём из интерфейса Stroka.
function describe(entry){
 if(!entry.root)return {name:entry.label,title:entry.label};
 const name=entry.root.replaceAll('\\','/').split('/').filter(Boolean).pop()||entry.root;
 const kind=entry.plain?t('Папка'):t('Пространство');
 return {name,title:kind+' — '+entry.root};
}
function icon(entry){
 let svg;
 if(entry.plain){
  svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 24 24');
  svg.innerHTML='<path d="M2 6a2 2 0 0 1 2-2h6l2 3h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2Z" fill="currentColor" fill-opacity=".23"/><path d="M2 10h20"/>';
 }else svg=document.querySelector('[data-panel=space] svg').cloneNode(true);
 svg.classList.add('workspace-kind',entry.plain?'kind-folder':'kind-space');
 svg.setAttribute('aria-hidden','true');
 return svg;
}

export function workspacePicker(entries,current,onChoose,onNewWindow,onForget){
 const button=document.createElement('button');
 button.type='button';button.className='workspace-picker';
 button.id=onChoose?'workspace-switch':'workspace-forget';
 button.setAttribute('role','combobox');button.setAttribute('aria-haspopup','listbox');
 button.setAttribute('aria-expanded','false');
 const label=onChoose?t('Выбор пространства'):t('Убрать из списка');
 let list=null,menu=null,index=0,prefix='',lastKey=0;
 function show(entry){
  const {name,title}=describe(entry);
  button.value=entry.root;button.dataset.hint=title;
  button.setAttribute('aria-label',label+'. '+title);
  const text=document.createElement('span');
  text.textContent=entry.root&&name!==entry.root?name+' — '+entry.root:name;
  button.replaceChildren(text);
  if(entry.root)button.prepend(icon(entry));
 }
 function closeActions(){
  const previous=menu;menu=null;previous?.remove();
 }
 function close(){
  closeActions();
  list?.remove();list=null;prefix='';
  button.setAttribute('aria-expanded','false');
  button.removeAttribute('aria-activedescendant');button.removeAttribute('aria-controls');
 }
 function highlight(i,scroll=true){
  list.children[index]?.classList.remove('focused');
  index=Math.max(0,Math.min(i,entries.length-1));
  const row=list.children[index];
  row.classList.add('focused');
  button.setAttribute('aria-activedescendant',row.id);
  if(scroll)row.scrollIntoView?.({block:'nearest'});
 }
 function choose(i){
  const entry=entries[i];
  close();
  if(entry.root===button.value)return;
  // Основной список меняет подпись только после успешного открытия.
  if(onChoose)onChoose(entry.root);else show(entry);
 }
 function showMenu(event,i){
  const entry=entries[i];
  if(!entry.root||!onNewWindow)return;
  closeActions();
  highlight(i,false);
  const rect=ui.rect(list.children[i]);
  menu=contextMenu(event,[
   [t('Открыть в этом окне'),()=>choose(i)],
   [t('Открыть в новом окне'),()=>{close();onNewWindow(entry.root);}],
   [t('Убрать из списка'),()=>{close();onForget(entry.root);},entry.root===current?t('Сначала переключитесь на другое пространство'):''],
  ],rect);
  // Список и меню строки образуют одну область фокуса. Escape возвращает
  // к выбранной строке без повторного открытия и сброса прокрутки.
  menu.onmousedown=e=>e.preventDefault();
  menu.addEventListener('focusout',e=>{
   if(menu!==e.currentTarget||menu.contains(e.relatedTarget))return;
   if(e.relatedTarget===button)closeActions();else close();
  });
  menu.addEventListener('keydown',e=>{
   if(e.key!=='Escape')return;
   e.preventDefault();e.stopPropagation();closeActions();button.focus({preventScroll:true});
  });
  menu.firstChild.focus({preventScroll:true});
 }
 function open(){
  button.focus();
  list=document.createElement('div');list.id=button.id+'-list';
  list.className='workspace-context workspace-options';
  list.setAttribute('role','listbox');list.setAttribute('aria-label',label);
  list.onmousedown=event=>event.preventDefault();
  list.oncontextmenu=event=>{event.preventDefault();event.stopPropagation();};
  entries.forEach((entry,i)=>{
   const {name,title}=describe(entry);
   const item=document.createElement('div');item.id=list.id+'-'+i;
   item.setAttribute('role','option');item.setAttribute('aria-label',title);
   item.setAttribute('aria-selected',String(entry.root===button.value));
   item.dataset.hint=title;item.dataset.root=entry.root;
   const text=document.createElement('span');text.textContent=name;
   if(entry.root){
    const path=document.createElement('small');path.textContent=entry.root;
    text.append(path);item.append(icon(entry));
   }
   item.append(text);list.append(item);item.onclick=()=>choose(i);
   if(entry.root&&onNewWindow)item.oncontextmenu=e=>showMenu(e,i);
  });
  button.after(list);
  button.setAttribute('aria-controls',list.id);button.setAttribute('aria-expanded','true');
  if(onChoose){
   const rect=ui.rect(button);
   list.style.left=Math.max(8,Math.min(rect.left,ui.width-list.offsetWidth-8))+'px';
   list.style.top=Math.max(8,Math.min(rect.bottom+4,ui.height-list.offsetHeight-8))+'px';
  }
  highlight(entries.findIndex(entry=>entry.root===button.value));
 }
 button.onclick=()=>list?close():open();
 button.onblur=e=>{if(!menu?.contains(e.relatedTarget))close();};
 button.onkeydown=event=>{
  if(event.ctrlKey||event.metaKey||event.altKey||event.isComposing)return;
  const key=event.key;
  if(list&&(key==='ContextMenu'||key==='F10'&&event.shiftKey)){showMenu(event,index);return;}
  if(key==='Tab'){close();return;}
  if(key==='Escape'&&!list)return;
  if(!['ArrowUp','ArrowDown','Home','End','Enter',' ','Escape'].includes(key)&&key.length!==1)return;
  event.preventDefault();event.stopPropagation();
  if(key==='Escape'){close();return;}
  if(key==='Enter'||key===' '){if(!event.repeat){if(list)choose(index);else open();}return;}
  if(!list)open();
  if(key==='Home'||key==='End')highlight(key==='Home'?0:entries.length-1);
  else if(key==='ArrowUp'||key==='ArrowDown')highlight(index+(key==='ArrowUp'?-1:1));
  else{
   const now=Date.now();
   prefix=(now-lastKey<800?prefix:'')+key.toLowerCase();lastKey=now;
   const match=entries.findIndex(entry=>describe(entry).name.toLowerCase().startsWith(prefix));
   if(match>=0)highlight(match);
  }
 };
 show(entries.find(entry=>entry.root===current)||entries[0]);
 return button;
}
