import {t,tError} from '../i18n.js';
import {button,el} from '../git-widgets.js';
import {previewContext} from './context.js';

export function reviewContext(snapshot,{target,accept}){
 const dialog=el('dialog','client-context-dialog');
 const title=el('h2','',snapshot.label);
 dialog.setAttribute('aria-label',t('Контекст вкладки'));
 const note=el('p','',target?t('Вставка в терминал «')+target.label+t('» без Enter. Убедитесь, что там запущен агент.'):t('Снимок будет приложен к следующему сообщению агенту.'));
 const warning=el('p','',t('Проверьте текст и удалите секреты. Снимок содержит часть данных текущей страницы и может остаться в истории агента.'));
 const text=el('textarea');
 text.spellcheck=false;
 text.value=previewContext(snapshot,!!target);
 text.setAttribute('aria-label',t('Текст снимка'));
 const label=el('label'),access=el('input');
 access.type='checkbox';
 access.disabled=!snapshot.allowed;
 label.append(access,snapshot.allowed?t(' Передать также данные входа'):t(' Доступ к данным входа выключен в настройках подключения'));
 const alert=el('p','client-form-error',t('При передаче будут добавлены адрес сервера и данные авторизации, включая доступный пароль или токен. Они могут сохраниться у провайдера и в истории.'));
 alert.hidden=true;
 access.onchange=()=>{alert.hidden=!access.checked;};
 const error=el('p','client-form-error');
 error.setAttribute('role','alert');
 const actions=el('div','client-dialog-actions');
 const cancel=button(t('Отмена'),()=>dialog.close());
 const ok=button(target?t('Вставить в терминал'):t('Приложить к сообщению'),async()=>{
  if(!text.value.trim()){error.textContent=t('Снимок пуст.');return;}
  ok.disabled=true;
  try{
   const credentials=access.checked&&snapshot.allowed;
   await accept({scope:snapshot.scope,label:snapshot.label,text:text.value,credentials,agentVersion:credentials?snapshot.agentVersion:undefined},()=>dialog.open);
   dialog.close();
  }catch(e){error.textContent=tError(e);}
  finally{ok.disabled=false;}
 },'primary');
 actions.append(cancel,ok);
 dialog.append(title,note,warning,text,label,alert,error,actions);
 dialog.onclose=()=>{text.value='';dialog.remove();};
 document.body.append(dialog);
 dialog.showModal();
 return dialog;
}
