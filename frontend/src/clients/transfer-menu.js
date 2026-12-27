import {t} from '../i18n.js';
import {button,el} from '../git-widgets.js';
import {ui} from '../ide-zoom.js';

// Клавиши обрабатываем только внутри навигатора. Выделение текста в сетке,
// консоль и диалоги продолжают работать через обычный буфер обмена.
export function bindTransfer(node,list,client){
 let popup;
 const row=target=>target.closest('.client-connection');
 const selected=target=>row(target)?.dataset.connection||client.state.selected;
 function close(){
  popup?.remove();
  popup=null;
 }
 function shortcut(event){
  if(event.defaultPrevented||event.isComposing||event.altKey||event.shiftKey||
     (!event.ctrlKey&&!event.metaKey)||event.target.closest('input,textarea,select,[contenteditable]'))return;
  if(document.getSelection()?.isCollapsed===false)return;
  const key=event.code?.startsWith('Key')?event.code.slice(3).toLowerCase():event.key.toLowerCase();
  const id=selected(event.target);
  if(client.state.loading||!(key==='v'||key==='c'&&id))return;
  event.preventDefault();event.stopPropagation();
  if(event.repeat)return;
  close();
  if(key==='c')client.transfer('copy',id);
  else client.transfer('paste');
 }

 function menu(event){
  event.preventDefault();event.stopPropagation();
  close();
  if(client.state.loading)return;
  const target=row(event.target)||list;
  target.focus({preventScroll:true});
  const id=selected(target);
  popup=el('div','workspace-context client-transfer');
  popup.setAttribute('role','menu');
  function add(text,action,hotkey){
   const item=button(text,()=>{
    close();
    target.focus({preventScroll:true});
    client.transfer(action,action==='copy'||action==='export'?id:'');
   });
   item.setAttribute('role','menuitem');
   if(hotkey)item.dataset.shortcut=hotkey;
   popup.append(item);
  }
  if(id)add(t('Копировать подключение'),'copy','Ctrl+C');
  add(t('Вставить подключение'),'paste','Ctrl+V');
  popup.append(el('hr'));
  if(id)add(t('Экспортировать YAML…'),'export');
  add(t('Импортировать YAML…'),'import');
  document.body.append(popup);
  const rect=ui.rect(target);
  popup.style.left=Math.max(4,Math.min(ui.px(event.clientX)||rect.left,ui.width-popup.offsetWidth-8))+'px';
  popup.style.top=Math.max(4,Math.min(ui.px(event.clientY)||rect.bottom,ui.height-popup.offsetHeight-8))+'px';
  popup.onmousedown=e=>e.preventDefault();
  popup.onfocusout=e=>{if(!popup?.contains(e.relatedTarget))close();};
  popup.onkeydown=e=>{
   if(e.key==='Escape'){e.preventDefault();close();target.focus();return;}
   if(e.key==='ArrowDown'||e.key==='ArrowUp'){
    e.preventDefault();
    const items=[...popup.querySelectorAll('button')],index=items.indexOf(e.target);
    items[(index+(e.key==='ArrowDown'?1:-1)+items.length)%items.length].focus();
   }else shortcut(e);
  };
  popup.firstChild.focus();
 }

 node.onkeydown=event=>{
  if(event.key==='ContextMenu'||event.shiftKey&&event.key==='F10')menu(event);
  else shortcut(event);
 };
 node.oncontextmenu=menu;
 node.addEventListener('focusin',event=>{
  const id=row(event.target)?.dataset.connection;
  if(id)client.select(id);
 });
 return close;
}
