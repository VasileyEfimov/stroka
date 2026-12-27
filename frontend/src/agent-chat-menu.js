import {t, tError} from './i18n.js';
import {contextMenu} from './tree-appearance.js';
import {button,el} from './git-widgets.js';

// В меню работаем со строкой, по которой щёлкнули. Открывать её и
// переключать активную переписку ради получения ID не требуется.
export function chatMenu(event,row,chat,actions,change){
 const items=[];
 if(actions.canRename)items.push([t('Переименовать'),()=>edit(false)]);
 if(actions.canDelete)items.push([t('Удалить'),()=>edit(true)]);
 if(!items.length){event.preventDefault();return;}
 const menu=contextMenu(event,items);
 menu.classList.add('agent-chat-menu');
 menu.setAttribute('aria-label',t('Действия с чатом'));
 menu.addEventListener('keydown',e=>{
  if(e.key==='Escape'){
   e.preventDefault();e.stopPropagation();menu.remove();row.focus();
  }
 });
 menu.firstChild.focus();

 function edit(remove){
  const dialog=el('dialog','agent-chat-dialog');
  const form=el('form');
  const heading=el('h2','',remove?t('Удалить чат?'):t('Переименовать чат'));
  const input=el('input');
  const error=el('p','agent-chat-error');
  error.setAttribute('role','alert');
  const close=()=>{dialog.close();dialog.remove();};
  const cancel=button(t('Отмена'),()=>{close();row.focus();});
  const apply=button(remove?t('Удалить'):t('Сохранить'),null,remove?'danger':'primary');
  const buttons=el('div');
  buttons.append(cancel,apply);
  form.append(heading);
  if(remove){
   form.append(el('p','','«'+chat.title+'»'),el('p','',t('Клиент удалит переписку и может удалить дочерние чаты. Черновики и очередь этого чата будут потеряны. Отменить удаление нельзя.')));
   apply.onclick=submit;
  }else{
   input.value=chat.title;input.maxLength=160;input.required=true;
   input.setAttribute('aria-label',t('Название чата'));
   input.oninput=()=>{apply.disabled=!input.value.trim()||input.value.length>160;error.textContent='';};
   input.oninput();
   apply.type='submit';
   form.append(input);
  }
  async function submit(e){
   e.preventDefault();
   if(apply.disabled||remove&&e.type!=='click')return;
   const title=remove?'':input.value.trim();
   if(!remove&&title===chat.title){cancel.click();return;}
   apply.disabled=cancel.disabled=input.disabled=true;
   error.textContent=remove?t('Удаляем чат…'):t('Сохраняем название…');
   try{
    const target=await change(remove?'delete':'rename',title);
    close();
    if(target?.isConnected&&!target.closest('[hidden]'))target.focus({preventScroll:true});
   }catch(reason){
    error.textContent=tError(reason);
    apply.disabled=cancel.disabled=input.disabled=false;
    (remove?cancel:input).focus();
   }
  }
  form.onsubmit=submit;
  dialog.oncancel=e=>{e.preventDefault();cancel.click();};
  dialog.setAttribute('aria-label',heading.textContent);
  form.append(error,buttons);
  dialog.append(form);
  document.body.append(dialog);dialog.showModal();
  if(remove)cancel.focus();else{input.focus();input.select();}
 }
}
