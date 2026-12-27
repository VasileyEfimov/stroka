import {t, locale} from './i18n.js';
import {ui} from './ide-zoom.js';
import {hideHint} from './hints.js';
import {el} from './git-widgets.js';

const labels={model:t('Модель'),mode:t('Режим'),speed:t('Скорость'),effort:t('Глубина рассуждения'),workflow_mode:t('Рабочий процесс'),thought_level:t('Глубина рассуждения')};

// Подпись стандартного тарифа создаёт адаптер Codex. Остальные названия
// и значения приходят из конкретного клиента и нужны ему без изменений.
function optionName(session,item,option){
 if(session.agent==='codex'&&item.id==='speed'&&option?.value==='standard'&&option.name==='Обычная')return t('Обычная');
 return option?.name;
}

// В сокращённой подписи OpenCode убираем только провайдера. Остальные
// косые черты могут быть частью названия модели. Значение для CLI не меняем.
function modelCaption(agent,full){
 if(agent==='qwen')return full.replace(/^(?:\s*\[[^\]]+\]\s*)+/,'')||full;
 if(agent==='opencode')return full.replace(/^(?:\s*\[[^\]]+\]\s*\/?\s*|[^/]+\/\s*)/,'')||full;
 return full;
}

// Меню находится в WebView поверх обеих раскладок панели. Нативный select
// может перекрывать кнопку и выбирать пункт тем же отпусканием мыши.
export function agentOptions(panel,dismiss,choose){
 const host=panel.querySelector('.agent-options');
 const menu=el('div','agent-choice-menu');
 const heading=el('div','agent-choice-heading');
 const title=el('b'),count=el('span');
 const list=el('div','agent-choices');
 list.id='agent-choices';
 list.setAttribute('role','listbox');
 heading.innerHTML='<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M2 6h3m5 0h8M2 14h8m5 0h3"/><circle cx="7.5" cy="6" r="2.5"/><circle cx="12.5" cy="14" r="2.5"/></svg>';
 heading.append(title,count);
 menu.append(heading,list);
 let trigger,index;
 const observer=new ResizeObserver(position);

 function position(){
  if(!trigger)return;
  const anchor=ui.rect(trigger);
  const bounds=ui.rect(panel);
  // Нижняя граница всегда выше кнопки. Ограничиваем высоту свободным
  // местом до края окна, прокручиваются только варианты под заголовком.
  const bottom=Math.floor(anchor.top)-8;
  menu.style.bottom=ui.height-bottom+'px';
  menu.style.maxHeight=Math.max(0,bottom-10)+'px';
  const width=menu.offsetWidth;
  const left=Math.max(bounds.left+12,Math.min(anchor.left+anchor.width/2-width/2,bounds.right-12-width));
  menu.style.left=Math.max(10,Math.min(left,ui.width-width-10))+'px';
  if(index!==undefined)reveal(list.children[index]);
 }
 function close(){
  if(!trigger)return false;
  const button=trigger;
  trigger=null;
  index=undefined;
  observer.disconnect();
  window.removeEventListener('resize',position);
  window.removeEventListener('blur',close);
  document.removeEventListener('focusin',outside,true);
  document.removeEventListener('pointerdown',outside,true);
  document.removeEventListener('click',outside,true);
  button.setAttribute('aria-expanded','false');
  button.removeAttribute('aria-controls');
  button.removeAttribute('aria-activedescendant');
  menu.remove();
  list.replaceChildren();
  if(document.activeElement===button)button.blur();
  return true;
 }
 function outside(e){
  if(trigger&&!trigger.contains(e.target)&&!menu.contains(e.target))close();
 }
 function highlight(next,keyboard){
  const row=list.children[next];
  if(!row)return;
  list.children[index]?.classList.remove('navigating');
  index=next;
  row.classList.toggle('navigating',keyboard);
  trigger.setAttribute('aria-activedescendant',row.id);
  reveal(row);
 }
 function reveal(row){
  const top=row.offsetTop,bottom=top+row.offsetHeight;
  if(top<list.scrollTop||row.offsetHeight>list.clientHeight)list.scrollTop=top;
  else if(bottom>list.scrollTop+list.clientHeight)list.scrollTop=bottom-list.clientHeight;
 }
 function open(button,s,item,name){
  dismiss();
  hideHint();
  trigger=button;
  title.textContent=name;
  count.textContent=item.options.length.toLocaleString(locale);
  list.setAttribute('aria-label',name);
  const selected=item.options.findIndex(o=>o.value===button.value);
  const pick=i=>{
   if(trigger!==button||button.disabled||!button.isConnected)return;
   close();
   // Пока смена модели отложена, выделенный вариант относится к старой модели.
   if(i!==selected||(item.id!=='model'&&s.nextSettings?.has('model')))choose(s,item,item.options[i]);
  };
  for(const [i,option] of item.options.entries()){
   const row=el('div','agent-choice');
   row.id=list.id+'-'+i;
   row.setAttribute('role','option');
   row.setAttribute('aria-selected',String(i===selected));
   row.append(el('span','',optionName(s,item,option)||option.value));
   if(option.description)row.append(el('small','',option.description));
   row.onclick=()=>{if(row.parentNode===list)pick(i);};
   list.append(row);
  }
  document.body.append(menu);
  button.setAttribute('aria-expanded','true');
  button.setAttribute('aria-controls',list.id);
  button.focus({preventScroll:true});
  position();
  list.scrollTop=0;
  highlight(Math.max(0,selected),false);
  observer.observe(panel);
  observer.observe(host);
  window.addEventListener('resize',position);
  window.addEventListener('blur',close);
  document.addEventListener('focusin',outside,true);
  document.addEventListener('pointerdown',outside,true);
  document.addEventListener('click',outside,true);
 }
 // Фокус клавиатуры принадлежит кнопке. Щелчок по строке не должен
 // сначала перевести его на body и закрыть меню до события click.
 menu.onmousedown=e=>{if(e.button===0&&e.target!==list)e.preventDefault();};
 function keydown(e,button,show){
  if(e.isComposing||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey)return;
  if(trigger!==button){
   if(['ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();show();}
   return;
  }
  const last=list.children.length-1;
  const next={ArrowDown:index+1,ArrowUp:index-1,Home:0,End:last}[e.key];
  if(next!==undefined){
   e.preventDefault();
   highlight(Math.max(0,Math.min(next,last)),true);
  }else if(e.key==='Enter'||e.key===' '){
   e.preventDefault();
   if(!e.repeat)list.children[index].click();
  }
 }
 function render(s){
  close();
  host.replaceChildren();
  for(const item of s.controls||[]){
   if(!item.options?.length)continue;
   const name=labels[item.id]||item.name||item.id;
   const value=s.nextSettings?.get(item.id)??item.value;
   const current=item.options.find(o=>o.value===value);
   const full=optionName(s,item,current)||value||name;
   const caption=item.id==='model'?modelCaption(s.agent,full):full;
   const button=el('button');
   button.type='button';
   button.dataset.option=item.id;
   button.value=value;
   const label=name+' · '+full;
   button.dataset.hint=label;
   button.setAttribute('role','combobox');
   button.setAttribute('aria-label',label);
   if(current?.description)button.setAttribute('aria-description',current.description);
   button.setAttribute('aria-haspopup','listbox');
   button.setAttribute('aria-expanded','false');
   button.append(el('span','',caption));
   const show=()=>open(button,s,item,name);
   button.onclick=()=>trigger===button?close():show();
   button.onkeydown=e=>keydown(e,button,show);
   host.append(button);
  }
 }
 return {render,close};
}
