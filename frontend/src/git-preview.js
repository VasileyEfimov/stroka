import {t,tError} from './i18n.js';
import {highlightCode} from './code-highlight.js';
import {highlightMarkdown} from './markdown-highlight.js';
import {highlightPlantUML} from './plantuml-highlight.js';

// Используем путь из выбранной версии или из самого патча. При смене
// файла в патче язык активной вкладки редактора не участвует.
export function gitSyntax(text,path){
 if(/\.puml$/i.test(path))return highlightPlantUML(text);
 if(/\.(md|markdown)$/i.test(path)){
  if(!text.includes('\r'))return highlightMarkdown(text);
  // marked нормализует CRLF. При копировании возвращаем исходные переводы.
  const endings=text.match(/\r\n?|\n/g);
  let i=0;
  return highlightMarkdown(text.replace(/\r\n?/g,'\n')).replace(/\n/g,()=>endings[i++].replace('\r','&#13;'));
 }
 return highlightCode(text,path);
}

function paint(node,text,path){
 // Только штатные лексеры формируют экранированный HTML из исходника.
 const html=path&&text.length<=65536?gitSyntax(text,path):null;
 if(html==null)node.textContent=text;
 else node.innerHTML=html;
}

function patchPath(value){
 const file=value.split('\t',1)[0].replace(/^"|"$/g,'');
 return file==='/dev/null'?'':file.replace(/^[ab]\//,'');
}

// В combined diff по одному знаку на родителя. Внутри блока даже
// «+++ » может быть кодом, поэтому заголовки разбираем только снаружи.
export function patchRows(text,file=''){
 let columns=0,old=file,path=file;
 return text.split('\n').map(line=>{
  if(/^diff --(git|cc|combined) /.test(line)){
   columns=0;old=path=file;
   return {line,kind:'file'};
  }
  const header=/^(@@+) /.exec(line);
  if(header){
   columns=header[1].length-1;
   return {line,kind:'hunk'};
  }
  if(!columns&&/^(---|\+\+\+) /.test(line)){
   if(line[0]==='-'){
    old=file||patchPath(line.slice(4));
    return {line,kind:'old-file'};
   }
   path=file||patchPath(line.slice(4))||old;
   return {line,kind:'new-file'};
  }
  if(columns&&/^[ +\-]/.test(line)){
   const prefix=line.slice(0,columns);
   const kind=prefix.includes('+')?'added':prefix.includes('-')?'deleted':'context';
   return {line,kind,prefix,path:kind==='deleted'?old:path};
  }
  return {line,kind:'meta'};
 });
}

export function paintPatch(node,rows){
 const fragment=document.createDocumentFragment();
 for(const {line,kind,prefix,path} of rows){
  const row=document.createElement('span');
  row.className='git-patch-line '+kind;
  if(prefix){
   const sign=document.createElement('span'),code=document.createElement('span');
   sign.className='git-sign';sign.textContent=prefix;
   paint(code,line.slice(prefix.length),path);
   row.append(sign,code);
  }else row.textContent=line;
  fragment.append(row,'\n');
 }
 fragment.lastChild.remove();
 node.replaceChildren(fragment);
}

// Отложенный разбор сохраняет текст целиком для поиска и копирования.
// Только видимая часть большой версии или патча получает узлы токенов.
function display(target,text,path,patch){
 const pending=new WeakMap();
 const observer=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
  for(const entry of entries){
   if(!entry.isIntersecting||!entry.target.isConnected)continue;
   observer.unobserve(entry.target);
   pending.get(entry.target)?.(entry.target);
   pending.delete(entry.target);
  }
 },{root:target,rootMargin:'320px 0px'}):null;
 const fragment=document.createDocumentFragment();
 function page(raw,render){
  const part=document.createElement('span');
  if(observer&&fragment.firstChild){
   part.textContent=raw;pending.set(part,render);observer.observe(part);
  }else render(part);
  fragment.append(part);
 }
 if(patch){
  const rows=patchRows(text,path);
  for(let i=0;i<rows.length;i+=60){
   if(i)fragment.append('\n');
   const group=rows.slice(i,i+60);
   page(group.map(row=>row.line).join('\n'),node=>paintPatch(node,group));
  }
 }else{
  for(let from=0;from<text.length;){
   const next=text.indexOf('\n',from+16384);
   const to=next<0?text.length:next+1,part=text.slice(from,to);
   page(part,node=>paint(node,part,path));
   from=to;
  }
 }
 target.replaceChildren(fragment);
 target.scrollTop=target.scrollLeft=0;
 return observer;
}

// У диалога Git одновременно только одна область кода. Смена строки,
// ветки или экрана отменяет ожидание старого ответа и разбор старых страниц.
export function gitPreview(){
 let sequence=0,observer;
 function clear(){sequence++;observer?.disconnect();observer=null;}
 async function show(target,load,{path='',patch=true,empty=t('Нет изменений.'),current=()=>true}={}){
  clear();
  const id=sequence,valid=()=>id===sequence&&target.isConnected&&current();
  target.textContent=patch?t('Чтение изменений…'):t('Чтение версии…');
  try{
   let text=await load();
   if(!valid())return;
   if(!text){target.textContent=empty;return;}
   if(patch&&text.length>200000)text=text.slice(0,200000)+'\n…';
   observer=display(target,text,path,patch);
  }catch(error){if(valid())target.textContent=tError(error);}
 }
 return {show,clear};
}
