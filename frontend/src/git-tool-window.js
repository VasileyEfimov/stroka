import {t,locale} from './i18n.js';
import {logError} from './system-log.js';
import './git-tool-window.css';
import {bottomResize} from './bottom-resize.js';
import {button,el} from './git-widgets.js';
import {gitLog} from './git-log.js';

const clock=new Intl.DateTimeFormat(locale,{hour:'2-digit',minute:'2-digit',second:'2-digit',fractionalSecondDigits:3,hourCycle:'h23'});

// Консоль принадлежит окну. Между операциями ничего не опрашиваем.
// Повторные сообщения с тем же номером дополняют начальную строку.
function gitConsole(){
 const records=new Map();
 let last=0,cleared=0,visible=false;
 const view=el('div','git-console'),body=el('div','console-lines');
 body.tabIndex=0;
 const tools=el('div','console-controls');
 const clear=button(t('Очистить'),()=>{records.clear();cleared=last;render();});
 const end=button('↓',()=>{body.scrollTop=body.scrollHeight;});
 end.dataset.hint=t('К последней команде');
 end.setAttribute('aria-label',end.dataset.hint);
 tools.append(end,clear);view.append(body,tools);
 function output(text){
  return text.replace(/\r\n/g,'\n').split('\n').map(line=>line.split('\r').filter(Boolean).at(-1)||'').join('\n');
 }
 function block(e){
  const node=el('div','console-entry');
  const line=el('div','console-command');
  line.append(el('span','console-time',clock.format(e.time)+'  '),el('span','console-dir','['+e.directory+'] '),e.command);
  if(!e.done)line.append(el('span','console-time','  …'));
  node.append(line);
  if(e.output)node.append(el('div','',output(e.output)));
  if(e.error)node.append(el('div',e.exit?'console-error':'console-notice',output(e.error)));
  if(e.done&&e.exit)node.append(el('div','console-error',t('Код завершения ')+e.exit));
  return node;
 }
 function render(){
  const fragment=document.createDocumentFragment();
  for(const e of records.values())fragment.append(block(e));
  if(!records.size)fragment.append(el('p','log-hint',t('Здесь появятся команды Git, выполненные из Stroka.')));
  body.replaceChildren(fragment);body.scrollTop=body.scrollHeight;
  clear.disabled=!records.size;
 }
 const stop=window.runtime?.EventsOn?.('git-console',e=>{
  if(e.id<=cleared||records.get(e.id)?.done)return;
  if(e.done&&e.exit)logError('Git',t('Команда №')+e.id+t(' завершилась с кодом ')+e.exit+t('. Подробности в консоли Git.'));
  last=Math.max(last,e.id);
  const old=records.has(e.id);
  records.set(e.id,e);
  if(records.size>300){records.delete(records.keys().next().value);if(visible)body.firstChild?.remove();}
  if(!visible)return;
  const follow=body.scrollHeight-body.scrollTop-body.clientHeight<30;
  if(old){
   const i=[...records.keys()].indexOf(e.id);
   body.children[i]?.replaceWith(block(e));
  }else{
   if(records.size===1)body.replaceChildren();
   body.append(block(e));clear.disabled=false;
  }
  if(follow)body.scrollTop=body.scrollHeight;
 });
 window.addEventListener('pagehide',()=>stop?.(),{once:true});
 return {view,show(active){
  visible=active;view.hidden=!active;
  if(active)render();else body.replaceChildren();
 }};
}

export function gitToolWindow({api,terminal,beforeShow,logButton,readPreference,writePreference,age,showPatch}){
 const menuItem=document.querySelector('[data-command=gitLog]');
 menuItem.setAttribute('aria-pressed','false');
 const panel=el('section','git-tool-window');
 panel.id='git-panel';panel.hidden=true;panel.setAttribute('aria-label','Git');
 const handle=el('div','git-height');
 handle.tabIndex=0;handle.setAttribute('role','separator');handle.setAttribute('aria-label',t('Высота панели Git'));
 handle.setAttribute('aria-orientation','horizontal');handle.setAttribute('aria-valuemin','20');handle.setAttribute('aria-valuemax','70');
 const header=el('div','git-tool-tabs'),tabs=el('div','');
 tabs.setAttribute('role','tablist');tabs.setAttribute('aria-label','Git');
 const log=gitLog({api,age,showPatch}),consoleView=gitConsole();
 const close=button('−',hide,'log-hide');close.dataset.hint=t('Скрыть панель Git');close.setAttribute('aria-label',close.dataset.hint);
 const repo=el('span','log-repo');
 const views=[log,consoleView];
 let active=0,source='',snapshot;
 const buttons=['Log','Console'].map((name,i)=>{
  const b=button(name,()=>select(i));
  b.setAttribute('role','tab');b.id='git-tab-'+name;
  views[i].view.id='git-view-'+name;
  views[i].view.setAttribute('role','tabpanel');
  views[i].view.setAttribute('aria-labelledby',b.id);
  b.setAttribute('aria-controls',views[i].view.id);
  tabs.append(b);return b;
 });
 tabs.onkeydown=e=>{
  if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();select(1-active);buttons[active].focus();}
 };
 header.append(el('b','','Git'),tabs,repo,close);
 panel.append(handle,header,...views.map(v=>v.view));
 const size=bottomResize(panel,handle,{key:'stroka.git-panel-height',minimum:.2,maximum:.7,readPreference,writePreference});
 function select(index){
  active=index;
  views.forEach((v,i)=>{
   buttons[i].setAttribute('aria-selected',String(i===index));
   buttons[i].tabIndex=i===index?0:-1;
   v.show(index===i,source,snapshot);
  });
 }
 function hide(){
  if(panel.hidden)return;
  for(const v of views)v.show(false);
  panel.hidden=true;panel.remove();
  terminal.cover(false);
  logButton.setAttribute('aria-expanded','false');
  menuItem.setAttribute('aria-pressed','false');
 }
 function toggle(){
  if(!panel.hidden){hide();return;}
  if(!snapshot?.root)return;
  beforeShow?.();terminal.cover(true);
  document.querySelector('.work-content').append(panel);
  panel.hidden=false;size();logButton.setAttribute('aria-expanded','true');
  menuItem.setAttribute('aria-pressed','true');
  select(active);
 }
 panel.onkeydown=e=>{
  if(e.key==='Escape'&&!e.defaultPrevented){hide();logButton.focus();}
  e.stopPropagation();
 };
 return {toggle,hide,changed:log.changed,sync(file,info){
  source=file;snapshot=info;
  if(!panel.hidden&&active===0)log.sync(file,info);
  const label=info?.name||'';
  if(repo.textContent!==label){repo.textContent=label;repo.dataset.hint=info?.root||'';}
 }};
}
