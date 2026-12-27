import {t,htmlT,tError} from './i18n.js';
import {ui} from './ide-zoom.js';
import {commandKey} from './command-key.js';
import { decorateFile } from './tree-appearance.js';
import { belongs, joinWorkspace } from './workspace.js';

export const workspaceSearchMarkup=`
<dialog id="workspace-search" aria-labelledby="workspace-search-title">
 <h2 id="workspace-search-title"></h2>
 <form>
  <input type="text" aria-label="${htmlT('Найти в пространстве')}" placeholder="${htmlT('Найти фразу')}" required autocomplete="off" spellcheck="false">
  <button type="submit">${htmlT('Найти')}</button>
  <button type="button" class="close">${htmlT('Закрыть')}</button>
  <input type="text" aria-label="${htmlT('Заменить на')}" placeholder="${htmlT('Заменить на')}" autocomplete="off" spellcheck="false">
  <button type="button" class="replace primary">${htmlT('Заменить всё')}</button>
 </form>
 <div class="summary"><label hidden><input type="checkbox"> ${htmlT('Все')}</label><p role="status"></p></div>
 <div class="confirmation" hidden><div></div><button class="back">${htmlT('Назад')}</button><button class="confirm danger">${htmlT('Подтвердить замену')}</button></div>
 <div class="results" aria-label="${htmlT('Найденные файлы')}"></div>
</dialog>`;

// Измеряем в открытом поле с его реальным шрифтом и отступами.
// При выделении всего файла достаточно проверить небольшой фрагмент начала.
export function fillSearchInput(input,selection){
 const [line]=selection.split(/[\r\n\u2028\u2029]/,1);
 if(!line||!input.clientWidth){input.value=line;return;}
 // В WebKit у короткой строки scrollWidth бывает на пиксель больше clientWidth.
 input.value='';
 const width=Math.max(input.clientWidth,input.scrollWidth);
 let size=Math.min(64,line.length);
 for(;;){
  input.value=line.slice(0,size);
  if(input.scrollWidth>width)break;
  if(size===line.length)return;
  size=Math.min(size*2,line.length);
 }
 // Ищем самую длинную помещающуюся часть по границам графем.
 const prefix=line.slice(0,size);
 const parts=typeof Intl.Segmenter==='function'
  ?new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(prefix):prefix;
 const ends=[0];
 for(const part of parts)ends.push(ends.at(-1)+(part.segment??part).length);
 let low=0,high=ends.length-1;
 while(high-low>1){
  const mid=Math.floor((low+high)/2);
  input.value=prefix.slice(0,ends[mid]);
  if(input.scrollWidth<=width)low=mid;
  else high=mid;
 }
 input.value=prefix.slice(0,ends[low]);
}

// Поиск и замена буквальные, в том числе для $&, $1 и обратной косой черты.
export function occurrences(text,phrase){
 if(!phrase)return 0;
 let count=0,pos=0;
 while((pos=text.indexOf(phrase,pos))!==-1){count++;pos+=phrase.length;}
 return count;
}

// Выводим только текст. Разметка и код из файлов никогда не становятся HTML.
function showContext(block,text,phrase,line){
 const index=text.indexOf(phrase);
 if(index<0)throw Error(t('Файл изменился, повторите поиск.'));
 const current=line||occurrences(text.slice(0,index),'\n')+1;
 const before=text.slice(Math.max(0,index-8192),index).split(/\r\n?|\n/);
 const end=index+phrase.length;
 const after=text.slice(end,end+8192).split(/\r\n?|\n/);
 const lines=before.slice(-3);
 lines[lines.length-1]+=phrase+after[0];
 const start=current-lines.length+1;
 lines.push(...after.slice(1,3));
 block.replaceChildren();
 lines.forEach((value,i)=>{
  const row=document.createElement('div'),number=document.createElement('span');
  number.textContent=start+i;row.append(number);
  const fragments=value.split(phrase);
  row.append(fragments[0]);
  for(let n=1;n<fragments.length;n++){
   const mark=document.createElement('mark');mark.textContent=phrase;
   row.append(mark,fragments[n]);
  }
  block.append(row);
 });
}

export function setupWorkspaceSearch({api,root,tabs,open,updated}){
 const dialog=document.querySelector('#workspace-search');
 const [input,replacement]=dialog.querySelectorAll('input');
 const form=dialog.querySelector('form'),submit=form.querySelector('[type=submit]');
 const status=dialog.querySelector('[role=status]'),list=dialog.querySelector('.results');
 const replace=form.querySelector('.replace'),confirmation=dialog.querySelector('.confirmation');
 const close=form.querySelector('.close'),all=dialog.querySelector('.summary input');
 let space='',replacing=false,searching=false,writing=false,version=0;
 let matches=[],buffers=new Map(),skipped=0,shown=0,limit=100,opening=false;
 const seen=new Set(),images=new Set();
 let chooseNew=true;

 function cancel(){
  version++;
  if(searching)void api().WorkspaceCancelSearch?.()?.catch(()=>{});
  searching=false;
 }
 function reset(){
  cancel();
  matches=[];buffers.clear();images.clear();seen.clear();skipped=shown=0;limit=100;chooseNew=true;
  list.replaceChildren();list.scrollTop=0;status.textContent='';
  confirmation.hidden=true;replace.disabled=true;all.parentElement.hidden=true;
 }
 function hide(){
  if(writing)return;
  if(searching||replacing)reset();
  buffers.clear();
  confirmation.hidden=true;
  dialog.close();
 }
 close.onclick=hide;
 dialog.oncancel=e=>{e.preventDefault();hide();};
 function summary(){
  let count=0,files=0,editable=0;
  for(const item of matches){
   if(item.selected){files++;count+=item.count;}
   if(item.editable)editable++;
  }
  all.parentElement.hidden=!replacing||!editable;
  all.checked=!!files&&files===editable;all.indeterminate=!!files&&files<editable;
  status.textContent=matches.length
   ? t('Найдено файлов: {0} · {1}Совпадений: {2}',matches.length,replacing?t('Выбрано: ')+files+' · ':'',count)
   : t('Совпадений нет');
  if(searching)status.textContent+=t(' · Поиск…');
  if(skipped)status.textContent+=t(' · Не удалось прочитать: ')+skipped;
  replace.disabled=searching||opening||!files||input.value===replacement.value;
  replace.textContent=files===matches.length?t('Заменить всё'):t('Заменить выбранные');
  return {count,files};
 }
 all.onchange=()=>{
  chooseNew=all.checked;
  for(const item of matches)item.selected=all.checked&&item.editable;
  list.querySelectorAll('input').forEach(box=>{box.checked=all.checked&&!box.disabled;});
  confirmation.hidden=true;summary();
 };
 // Длинная выдача не должна создавать десятки тысяч значков в одном кадре.
 function more(){
  list.querySelector('.more')?.remove();
  const end=Math.min(matches.length,limit),batch=document.createDocumentFragment();
  for(;shown<end;shown++){
   const item=matches[shown],name=item.path.split('/').pop();
   const row=document.createElement('div'),button=document.createElement('button');
   row.className='result-row';button.className='result-file';
   if(replacing){
    const box=document.createElement('input');
    box.type='checkbox';box.checked=item.selected;box.disabled=!item.editable;
    box.setAttribute('aria-label',t('Заменить в {0}',item.path));
    box.onchange=()=>{item.selected=box.checked;confirmation.hidden=true;summary();};
    row.append(box);
   }
   button.dataset.hint=item.path;
   const path=document.createElement('span'),count=document.createElement('small');
   path.textContent=item.path;count.textContent=item.count;
   if(replacing&&!item.editable)count.textContent+=t(' · Только поиск');
   else if(replacing&&!item.digest)count.textContent+=t(' · Вкладка');
   button.append(path,count);decorateFile(button,name);
   button.onclick=async()=>{
    if(space!==root()||writing||opening)return;
    const phrase=input.value,request=version;
    opening=true;replace.disabled=true;confirmation.hidden=true;
    try{
     if(!await open(item.path,phrase)||request!==version)return;
     list.querySelector('[aria-current]')?.removeAttribute('aria-current');
     button.setAttribute('aria-current','true');
     // Файл, открытый из выдачи, теперь меняется с отменой во вкладке.
     const filename=joinWorkspace(space,item.path);
     const tab=tabs().find(t=>t.path===filename);
     if(replacing&&tab&&item.digest&&item.editable){
      if(occurrences(tab.text,phrase)!==item.count){
       reset();status.textContent=t('Файл изменился, повторите поиск.');return;
      }
      buffers.set(filename,{tab,text:tab.text});
      item.digest='';count.textContent=item.count+t(' · Вкладка');
     }
    }finally{
     opening=false;
     if(matches.length)summary();
    }
   };
   const toggle=document.createElement('button'),context=document.createElement('pre');
   toggle.className='result-toggle';toggle.setAttribute('aria-expanded','false');
   toggle.setAttribute('aria-label',t('Контекст совпадения в {0}',item.path));
   toggle.dataset.hint=t('Показать контекст');
   toggle.innerHTML='<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3 5 5-5 5" fill="none" stroke="currentColor" stroke-width="1.7"/></svg>';
   context.hidden=true;context.className='result-context';
   toggle.onclick=async()=>{
    const expand=context.hidden;
    context.hidden=!expand;toggle.setAttribute('aria-expanded',String(expand));
    toggle.dataset.hint=expand?t('Скрыть контекст'):t('Показать контекст');
    if(!expand||context.childNodes.length)return;
    const phrase=input.value,filename=joinWorkspace(space,item.path);
    context.textContent=t('Загрузка…');
    try{
     const tab=tabs().find(t=>t.path===filename&&t.format!=='image');
     const text=tab?tab.text:await api().WorkspaceSearchContext(space,item.path,phrase,item.offset||0);
     if(context.isConnected){
      showContext(context,text,phrase,tab?0:item.line);
      const mark=context.querySelector('mark');
      if(mark)context.scrollLeft=Math.max(0,ui.rect(mark).left-ui.rect(context).left-context.clientWidth/2);
     }
    }catch(error){context.textContent=tError(error);}
   };
   row.append(button,toggle);batch.append(row,context);
  }
  list.append(batch);
  if(shown<matches.length){
   const next=document.createElement('button');next.className='more';next.textContent=t('Показать ещё');
   next.onclick=()=>{const last=next.previousElementSibling;limit+=100;more();last.nextElementSibling.querySelector('button').focus();};
   list.append(next);
  }
 }
 function receive(files){
  for(const file of files){
   if(seen.has(file.path))continue;
   seen.add(file.path);
   const editable=!images.has(joinWorkspace(space,file.path))&&!/\.(stroka|png|jpe?g|gif|webp|bmp|ico)$/i.test(file.path);
   matches.push({...file,editable,selected:!replacing||chooseNew&&editable});
  }
  if(shown<limit||!list.querySelector('.more')&&matches.length>shown)more();
  summary();
 }
 window.runtime?.EventsOn?.('workspace-search-results',(request,files)=>{
  if(searching&&request===version&&space===root())receive(files);
 });
 input.oninput=reset;
 replacement.oninput=()=>{confirmation.hidden=true;if(matches.length)summary();};
 form.onsubmit=async e=>{
  e.preventDefault();
  if(writing||!input.value||!space||space!==root())return;
  reset();
  const request=version,phrase=input.value;
  searching=true;status.textContent=t('Поиск…');
  // Тексты вкладок не передаются в Go. Для замены сохраняем ссылку на
  // исходную строку, чтобы не потерять более поздние изменения.
  const counts=Object.create(null);
  for(const tab of tabs()){
   if(!belongs(space,tab.path))continue;
   if(tab.format==='image'){images.add(tab.path);continue;}
   counts[tab.path]=occurrences(tab.text,phrase);
   buffers.set(tab.path,{tab,text:tab.text});
  }
  try{
   const result=await api().WorkspaceSearch(space,phrase,counts,request);
   if(request!==version||space!==root())return;
   searching=false;skipped=result.skipped||0;
   // Финальный ответ покрывает хвост и пропущенные события. Уже показанные
   // строки сохраняют фокус, отметки выбора и раскрытый контекст.
   receive(result.files);
  }catch(err){
   if(request===version){reset();status.textContent=t('Ошибка поиска: ')+tError(err);}
  }
 };
 replace.onclick=()=>{
  const {count,files}=summary();
  const question=replacement.value
   ? t('Заменить «{0}» на «{1}»?',input.value,replacement.value)
   : t('Заменить «{0}» на пустую строку?',input.value);
  confirmation.firstElementChild.textContent=question+' '+t('Совпадений: {0}, файлов: {1}. Закрытые файлы будут записаны на диск. Открытые вкладки останутся несохранёнными.',count,files);
  confirmation.hidden=false;confirmation.querySelector('.back').focus();
 };
 confirmation.querySelector('.back').onclick=()=>{confirmation.hidden=true;replace.focus();};
 confirmation.querySelector('.confirm').onclick=async()=>{
  if(writing||confirmation.hidden||replace.disabled||space!==root())return;
  const phrase=input.value,value=replacement.value,selected=matches.filter(item=>item.selected);
  writing=true;confirmation.hidden=true;all.parentElement.hidden=true;
  for(const el of form.elements)el.disabled=true;
  list.replaceChildren();
  let changed=0,edits=0;
  const errors=[];
  const opened=new Map(tabs().map(tab=>[tab.path,tab]));
  try{
   for(const {path,count,digest} of selected){
    status.textContent=t('Замена… {0} / {1}',changed+errors.length+1,selected.length);
    const filename=joinWorkspace(space,path),snapshot=buffers.get(filename);
    try{
     if(snapshot){
      const {tab,text}=snapshot;
      if(tab!==opened.get(filename)||tab.text!==text)throw Error(t('Вкладка изменилась после поиска'));
      const start=text.indexOf(phrase);
      tab.text=text.replaceAll(phrase,()=>value);
      tab.history.record(tab.text,start,start+value.length);
     }else{
      if(opened.has(filename))throw Error(t('Файл уже открыт, повторите поиск'));
      await api().WorkspaceReplace(space,{path,count,digest},phrase,value);
     }
     changed++;edits+=count;
    }catch(error){errors.push(path+' — '+tError(error));}
   }
   if(changed)updated();
  }finally{
   writing=false;for(const el of form.elements)el.disabled=false;
   reset();
   status.textContent=t('Заменено: {0} · Изменено файлов: {1} · Пропущено: {2}',edits,changed,errors.length);
   for(const error of errors){
    const row=document.createElement('p');row.textContent=error;list.append(row);
   }
   input.focus();
  }
 };
 dialog.addEventListener('keydown',event=>{
  if(!commandKey(event)||!event.shiftKey||event.altKey||event.isComposing)return;
  if(!['KeyF','KeyR'].includes(event.code))return;
  event.preventDefault();
  if(!writing&&!event.repeat)show(event.code==='KeyR');
 });
 function show(withReplacement,selection){
  const next=root(),previous=input.value;
  dialog.querySelector('h2').textContent=withReplacement?t('Замена в пространстве'):t('Поиск в пространстве');
  replacement.hidden=replace.hidden=!withReplacement;
  submit.disabled=input.disabled=replacement.disabled=!next;
  if(!dialog.open)dialog.showModal();
  if(selection)fillSearchInput(input,selection);
  else if(space!==next)input.value='';
  if(space!==next||withReplacement!==replacing||input.value!==previous)reset();
  if(space!==next)replacement.value='';
  space=next;replacing=withReplacement;
  if(!space)status.textContent=t('Сначала откройте папку или пространство.');
  if(space){input.focus();input.select();}
 }
 return show;
}
