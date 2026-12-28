import {t,htmlT,tError} from './i18n.js';
import './code-symbols.css';

const headings={
 outline:t('Структура файла'), search:t('Символы пространства'),usages:t('Найти использования'),
 definition:t('Объявления'), implementation:t('Реализации'), parent:t('Базовые объявления'),
};
const choices=kind=>kind==='implementation'||kind==='parent';
const kinds={usage:'↗',method:'M',class:'C',enum:'E',type:'T',struct:'S',record:'R',field:'F',
 function:'ƒ',constructor:'C',variable:'V',const:'K',interface:'I',trait:'I',module:'M',namespace:'N',
 table:'T',view:'V',index:'I',procedure:'P',column:'C',schema:'S',id:'#',selector:'#',tag:'<>',
 animation:'A',macro:'!',property:'P',alias:'A',lambda:'λ'};

// Данные приходят из исходников проекта. Сигнатуры, имена и пути
// вставляются только как текст, в том числе в подсказки.
function row(item,index){
 const option=document.createElement('div'),icon=document.createElement('span');
 const label=document.createElement('strong'),path=document.createElement('small');
 option.id='code-result-'+index;
 option.setAttribute('role','option');
 option.setAttribute('aria-selected','false');
 icon.setAttribute('aria-hidden','true');
 icon.textContent=kinds[item.kind]||'·';
 const name=item.signature?.includes(item.name)?item.signature:[item.name,item.signature].filter(Boolean).join(' · ');
 label.textContent=(item.owner&&item.kind!=='lambda'?item.owner+' · ':'')+name;
 path.textContent=item.path+':'+item.line;
 option.dataset.hint=label.textContent+'\n'+path.textContent;
 option.append(icon,label,path);
 return option;
}

export function symbolPicker({choose,cancel,search,refresh}){
 const dialog=document.createElement('dialog');
 dialog.id='code-navigation';
 dialog.setAttribute('aria-labelledby','code-heading');
 dialog.innerHTML=`
  <div class="code-controls">
   <h2 id="code-heading"></h2>
   <button id="code-refresh">${htmlT('Обновить индекс')}</button>
   <button class="code-close" aria-label="${htmlT('Закрыть')}" data-hint="${htmlT('Закрыть')} (Esc)">×</button>
  </div>
  <input id="code-filter" role="combobox" aria-controls="code-results" aria-expanded="false"
   aria-autocomplete="list" aria-label="${htmlT('Имя символа')}" placeholder="${htmlT('Имя символа')}"
   autocomplete="off" spellcheck="false" maxlength="256">
  <div id="code-results" role="listbox" aria-labelledby="code-heading"></div>
  <div class="code-info" role="status"><span id="code-index-state"></span><span id="code-message"></span></div>`;
 document.body.append(dialog);
 const input=dialog.querySelector('input'),list=dialog.querySelector('#code-results');
 const reload=dialog.querySelector('#code-refresh'),info=dialog.querySelector('#code-index-state');
 const message=dialog.querySelector('#code-message');
 let kind,items=[],page=[],selected=-1,truncated=false,remote=false;

 function select(index){
  if(index<0||index>=list.children.length)return;
  list.children[selected]?.setAttribute('aria-selected','false');
  selected=index;
  const option=list.children[index];
  option.setAttribute('aria-selected','true');
  input.setAttribute('aria-activedescendant',option.id);
  option.scrollIntoView?.({block:'nearest'});
 }
 function render(){
  const filter=remote?'':input.value.trim().toLowerCase();
  const visible=filter?items.filter(s=>
   [s.name,s.owner,s.signature,s.path].some(part=>part?.toLowerCase().includes(filter))
  ):items;
  // В DOM держим только первую страницу.
  page=visible.slice(0,200);
  list.replaceChildren(...page.map(row));
  list.scrollTop=0;selected=-1;
  input.setAttribute('aria-expanded',String(!!page.length));
  input.removeAttribute('aria-activedescendant');
  select(0);
  message.textContent=!page.length?t('Совпадений нет'):
   truncated||visible.length>page.length?t('Показаны первые совпадения. Уточните запрос.'):'';
 }
 function clear(text){
  items=[];truncated=false;render();message.textContent=text;
 }
 dialog.querySelector('.code-close').onclick=cancel;
 dialog.oncancel=event=>{event.preventDefault();cancel();};
 dialog.onkeydown=event=>{
  event.stopPropagation();
  if(event.key==='Escape'&&!event.isComposing){event.preventDefault();cancel();}
 };
 list.onmousedown=event=>event.preventDefault();
 list.onclick=event=>{
  const option=event.target.closest('[role=option]');
  const item=option&&page[Array.prototype.indexOf.call(list.children,option)];
  if(item)choose(item);
 };
 input.onkeydown=event=>{
  if(event.isComposing||!page.length)return;
  const movement={ArrowUp:-1,ArrowDown:1,PageUp:-8,PageDown:8};
  if(Object.hasOwn(movement,event.key)){
   event.preventDefault();
   select(Math.max(0,Math.min(page.length-1,selected+movement[event.key])));
  }else if(event.key==='Enter'){
   event.preventDefault();
   if(!event.repeat)choose(page[selected]);
  }
 };
 reload.onclick=()=>{input.focus();refresh();};
 input.oninput=()=>{
  if(remote)search();
  else render();
 };
 return {
  get open(){return dialog.open;},
  get filter(){return input.value;},
  show(mode,subject){
   kind=mode;remote=kind==='search';
   dialog.classList.toggle('code-choices',choices(kind));
   dialog.querySelector('h2').textContent=[headings[kind],subject].filter(Boolean).join(' · ');
   info.textContent='';reload.disabled=false;
   input.value='';clear(t('Поиск…'));
   dialog.showModal();input.focus();
  },
  close(){
   if(!dialog.open)return;
   dialog.close();clear('');
  },
  index(state){
   reload.disabled=!!state.running;
   info.textContent=state.error?tError(state.error):state.running?t('Индексируется пространство…'):
    state.ready?t('Файлов: {0} · Символов: {1} · Пропущено: {2}',state.files,state.symbols,state.skipped):t('Индекс не готов');
  },
  message(text){message.textContent=text;},
  pending(){clear(t('Поиск…'));},
  results(result){
   items=result.items||[];truncated=result.truncated;
   // Фильтрация не должна сдвигать окно и поле ввода под указателем.
   if(choices(kind))dialog.style.setProperty('--code-rows',String(Math.max(2,Math.min(8,items.length))));
   // Короткий список фильтруем локально. При обрезке списка
   // ищем по всем результатам, включая текст, введённый до первого ответа.
   if((kind==='outline'||kind==='usages')&&truncated&&!remote){
    remote=true;
    if(input.value.trim()){search();return;}
   }
   render();
  },
 };
}
