import {t} from './i18n.js';
import {backgroundNumber} from './agent-permission.js';

// Доверие живёт только в этом окне, вне настроек и кэша старых чатов.
// При сворачивании панели current() пуст, но владелец остаётся прежним.
export function setupAgentTrust(button,current){
 let owner;
 function render(s,disabled){
  const enabled=owner===s;
  button.disabled=!!disabled;
  button.setAttribute('aria-pressed',String(enabled));
  button.dataset.hint=enabled?t('Доверять. Нажмите, чтобы снова спрашивать разрешение.'):
   t('Не доверять. Нажмите, чтобы автоматически разрешать разовые действия.');
 }
 button.onclick=()=>{
  const s=current();
  if(!s||button.disabled)return;
  owner=owner===s?null:s;
  render(s,false);
 };
 button.onkeydown=e=>{
  if(e.repeat&&(e.key==='Enter'||e.key===' '))e.preventDefault();
 };
 function reset(s){
  if(!owner||owner!==s)return;
  owner=null;
  if(current()===s)render(s,button.disabled);
 }
 return {
  render,reset,
  sync(agent,root,changed){
   if(changed||owner?.agent!==agent||owner?.root!==root)reset(owner);
  },
  allows(s,event){
   if(owner!==s||s.readOnly||s.stopping||s.login||s.permission)return false;
   // Фоновый вызов может относиться к другой переписке того же клиента.
   // До возврата AgentSend ID нового чата приходит в событии session.
   if(event.agent||event.root||event.chat){
    if(event.agent!==s.agent||event.root!==s.root||!backgroundNumber(event.id)||!event.chat||
       event.chat!==(s.chat||s.startedChat)||event.ticket!==1)return false;
   }else if(!s.sending||event.id!==s.id||!Number.isSafeInteger(event.ticket)||event.ticket<1)return false;
   // Право на автоматический выбор подтверждает адаптер протокола.
   // Один и тот же ключ once бывает и у запросов с дополнительными правами.
   const once=event.choices.filter(c=>c.autoApprove||/^once(?:-|$)/.test(c.value));
   return once.length===1&&once[0].value==='once'&&once[0].autoApprove===true;
  },
 };
}
