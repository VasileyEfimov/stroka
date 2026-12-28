import {htmlT,t,tError} from './i18n.js';
import './code-analysis.css';

const key=root=>'stroka.code-analysis:'+root;
let enabled=false;
export const analysisEnabled=()=>enabled;

export const analysisButton=`<button id="code-analysis" aria-label="${htmlT('Анализ кода')}" aria-pressed="false">
 <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <circle cx="10" cy="10" r="8"/>
  <path d="m15.7 15.7 6 6M8.2 7.3 5.5 10l2.7 2.7m3.6-5.4 2.7 2.7-2.7 2.7"/>
 </svg></button>`;

export const analysisProgress=`<span id="code-progress" hidden>
 <span></span><progress aria-label="${htmlT('Индексируется пространство…')}"></progress><b></b>
</span>`;

// Выбор сохраняется отдельно для каждого корня. Запоздалый ответ
// от предыдущего пространства не меняет ход обработки в новом.
export function setupCodeAnalysis({api,readPreference,writePreference,workspace,status}){
 const toggle=document.querySelector('#code-analysis');
 const menu=document.querySelector('[data-command=codeAnalysis]');
 const commands=document.querySelectorAll('nav [data-command^=code]:not([data-command=codeAnalysis])');
 const box=document.querySelector('#code-progress');
 const progress=box.querySelector('progress'),label=box.querySelector('span'),count=box.querySelector('b');
 let version=0,revision=0,pending=Promise.resolve();
 function render(state,fromEvent=false){
  if(!enabled||!state||state.root!==workspace())return;
  revision++;
  // В Wails одна подписка на окно. Диалог получает только живые события
  // своего пространства, без повторной рассылки начального снимка.
  if(fromEvent)document.dispatchEvent(new CustomEvent('code-index-status',{detail:state}));
  box.hidden=!state.running;
  toggle.dataset.hint=t('Выключить анализ кода');
  if(state.error){
   const message=tError(state.error);
   toggle.dataset.hint+='\n'+message;
   status.textContent=message;
  }
  if(!state.running){
   if(state.ready&&!state.error)toggle.dataset.hint+='\n'+t('Файлов: {0} · Символов: {1} · Пропущено: {2}',state.files,state.symbols,state.skipped);
   return;
  }
  label.textContent=t('Индексация');
  if(state.total>0){
   progress.max=state.total;
   progress.value=state.processed;
   count.textContent=state.processed+'/'+state.total;
  }else{
   progress.removeAttribute('value');
   count.textContent='';
  }
 }
 function apply(root,value){
  enabled=value;
  const id=++version;
  box.hidden=true;
  for(const node of [toggle,menu])node.setAttribute('aria-pressed',String(enabled));
  for(const button of commands)button.disabled=!enabled;
  toggle.dataset.hint=!root?t('Откройте пространство для анализа кода'):
   enabled?t('Выключить анализ кода'):t('Включить анализ кода');
  document.dispatchEvent(new Event('code-analysis-change'));
  if(!root)return;
  // Мост асинхронный. Обрабатываем клики по порядку, пропуская устаревшие
  // команды и не позволяя начальному снимку затереть более свежее событие.
  pending=pending.then(async()=>{
   if(id!==version)return;
   await api()?.CodeAnalysis?.(root,value);
   if(id!==version||!value||!api()?.CodeIndexStatus)return;
   const before=revision;
   const state=await api().CodeIndexStatus(root,false);
   if(id===version&&before===revision)render(state);
  }).catch(error=>{
   if(id!==version)return;
   status.textContent=tError(error);
   if(value)apply(root,false);
  });
 }
 function restore(){
  const root=workspace();
  apply(root,!!root&&readPreference(key(root))==='true');
 }
 function change(){
  const root=workspace();
  if(!root){status.textContent=t('Откройте пространство для анализа кода');return;}
  writePreference(key(root),String(!enabled));
  apply(root,!enabled);
 }
 toggle.onclick=change;
 window.runtime?.EventsOn('code-index-status',state=>render(state,true));
 window.addEventListener('storage',event=>{
  if(event.key===key(workspace())||event.key===null)restore();
 });
 restore();
 return {change,restore};
}
