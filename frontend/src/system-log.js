import {t,tError,locale} from './i18n.js';
import {bottomResize} from './bottom-resize.js';
import {beginClientCall} from './clients/system-log.js';
import {button,el} from './git-widgets.js';

// Журнал существует только в памяти окна. События клиентов формируются
// отдельно, без аргументов вызова и исходных сообщений драйвера.
const entries=[];
const clock=new Intl.DateTimeFormat(locale,{hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
let display;
export function logError(source,error){
 const text=tError(error||t('Неизвестная ошибка'))
  .replace(/(?:https?|ssh):\/\/\S+/gi,t('[адрес скрыт]'))
  .replace(/(bearer\s+|(?:authorization|token|password|api[_-]?key|secret)["']?\s*[:=]\s*["']?(?:(?:bearer|basic)\s+)?)[^\s,"]+/gi,'$1***')
  .replace(/\b(?:sk-|gh[pousr]_)[\w-]{8,}/g,'***').slice(0,2000);
 const previous=entries.at(-1);
 if(previous?.failed&&previous.text===text&&Date.now()-previous.time<300&&previous.source!==source)return;
 append(source,text,true);
}
function append(source,text,failed=false){
 const item={time:Date.now(),source,text,failed};
 entries.push(item);
 if(entries.length>500)entries.shift();
 display?.(item);
}

// Сохраняем исходную ошибку для обычного обработчика конкретной команды.
export function loggedAPI(){
 const commands=window.go?.desktop?.Commands;
 if(!commands)return ()=>undefined;
 const proxy=new Proxy(commands,{get(target,key){
  const method=target[key];
  if(typeof method!=='function')return method;
  return (...args)=>{
   const client=beginClientCall(key,args,append);
   const failed=error=>{
    if(client)client(false,error);
    else logError(String(key),error);
    throw error;
   };
   try{
    const result=method.apply(target,args);
    if(client){
     const done=value=>{client(true,value);return value;};
     return result?.then?result.then(done,failed):done(result);
    }
    return result?.catch?result.catch(failed):result;
   }catch(error){return failed(error);}
  };
 }});
 return ()=>proxy;
}

export function systemLog({terminal,hideGit,readPreference,writePreference}){
 const menuItem=document.querySelector('[data-command=systemLog]');
 menuItem.setAttribute('aria-pressed','false');
 const panel=el('section','git-tool-window');
 panel.id='system-log';panel.hidden=true;panel.setAttribute('aria-label',t('Системные логи'));
 const grip=el('div','git-height');
 grip.tabIndex=0;
 for(const [key,value] of Object.entries({role:'separator','aria-orientation':'horizontal','aria-label':t('Высота системных логов'),'aria-valuemin':'20','aria-valuemax':'70'}))grip.setAttribute(key,value);
 const header=el('div','git-tool-tabs');
 const lines=el('div','console-lines');
 lines.tabIndex=0;
 const clear=button(t('Очистить'),()=>{entries.length=0;render();});
 const end=button('↓',()=>{lines.scrollTop=lines.scrollHeight;});
 end.dataset.hint=t('К последней записи');
 end.setAttribute('aria-label',end.dataset.hint);
 const close=button('−',hide,'log-hide');
 close.dataset.hint=t('Скрыть системные логи');close.setAttribute('aria-label',close.dataset.hint);
 header.append(el('b','',t('Системные логи')),end,clear,close);
 panel.append(grip,header,lines);
 const size=bottomResize(panel,grip,{key:'stroka.system-log-height',minimum:.2,maximum:.7,readPreference,writePreference});
 function line(item){
  const node=el('div','console-entry');
  node.append(el('span','console-time',clock.format(item.time)+'  '),el('span','console-dir','['+item.source+'] '),el('span',item.failed?'console-error':'',item.text));
  return node;
 }
 function render(){
  clear.disabled=end.disabled=!entries.length;
  lines.replaceChildren(...entries.map(line));
  if(!entries.length)lines.append(el('p','log-hint',t('Записей в этом окне пока нет.')));
  lines.scrollTop=lines.scrollHeight;
 }
 function hide(){
  if(panel.hidden)return;
  display=null;panel.hidden=true;panel.remove();lines.replaceChildren();
  menuItem.setAttribute('aria-pressed','false');
  terminal.cover(false);
 }
 function toggle(){
  if(!panel.hidden){hide();return;}
  hideGit();terminal.cover(true);
  document.querySelector('.work-content').append(panel);
  panel.hidden=false;size();render();lines.focus();
  menuItem.setAttribute('aria-pressed','true');
  display=item=>{
   if(entries.length===1){render();return;}
   const follow=lines.scrollHeight-lines.clientHeight-lines.scrollTop<30;
   if(lines.childElementCount===500)lines.firstChild.remove();
   lines.append(line(item));
   if(follow)lines.scrollTop=lines.scrollHeight;
  };
 }
 panel.onkeydown=e=>{
  if(e.key==='Escape')hide();
  e.stopPropagation();
 };
 window.addEventListener('error',e=>logError(t('Интерфейс'),e.error||e.message));
 window.addEventListener('unhandledrejection',e=>logError(t('Интерфейс'),e.reason));
 return {hide,toggle};
}
