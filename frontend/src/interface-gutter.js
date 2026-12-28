import {t} from './i18n.js';
import {ui} from './ide-zoom.js';
import {analysisLanguage} from './code-languages.js';
import {contextMenu} from './tree-appearance.js';
import './interface-gutter.css';

const icon='<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.15" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2.5v11m-4.5-4.6L8 13.5l4.5-4.6"/></svg>';

const kinds=new Set(['interface','method','class','struct','enum','record','type','lambda']);
const action=direction=>direction==='up'?t('Перейти к базовому объявлению'):t('Найти реализации');
const subject=entry=>entry.kind==='lambda'?'λ '+(entry.signature||entry.name):
 [entry.owner,entry.name].filter(Boolean).join('.');

// В строке могут быть несколько имён, а у каждого — одно или оба направления.
// Индекс нужен только при переходе. Прокрутка использует готовую карту строк.
export function setupInterfaceGutter({pane,root,active,filename,read,navigate}){
 let cache=new WeakMap(),current=null,timer,menu;

 function append(node,links,direction){
  const entries=links[direction];
  if(!entries.length)return;
  const button=document.createElement('button');
  button.type='button';
  button.tabIndex=-1;
  button.className='implementation-link';
  if(links.up.length&&links.down.length)button.classList.add('paired');
  button.dataset.direction=direction;
  button.links=links;
  const label=entries.length>1?action(direction):action(direction)+' · '+subject(entries[0]);
  button.setAttribute('aria-label',label);
  button.dataset.hint=label;
  button.innerHTML=icon;
  node.append(button);
 }

 function mark(node,number){
  const links=current?.lines?.get(number);
  while(node.lastElementChild?.classList.contains('implementation-link')){
   if(node.lastElementChild.links===links)return;
   node.lastElementChild.remove();
  }
  if(!links)return;
  append(node,links,'up');
  append(node,links,'down');
 }

 function repaint(){
  const rows=pane.querySelectorAll('.se-gutter>[data-line],#line-number-content>[data-line]');
  for(const node of rows)mark(node,Number(node.dataset.line));
 }

 function valid(doc){
  return doc&&doc===current&&active()===doc.tab&&root()===doc.root&&
   doc.tab.path===doc.path&&doc.tab.text===doc.text;
 }

 async function load(doc){
  if(!valid(doc)||!doc.marker.test(doc.text))return;
  try{
   const {items}=await read(doc);
   if(!valid(doc))return;
   const lines=new Map();
   for(const {path,line,kind,name,owner,start,end,signature,direction} of items){
    if(path!==doc.file||!kinds.has(kind)||!name||
       !Number.isInteger(line)||line<1||!Number.isInteger(start)||start<0||end!==start+name.length||
       doc.text.slice(start,end)!==name)continue;
    const dir=direction||'down';
    if(!['up','down','both'].includes(dir))continue;
    if(!lines.has(line))lines.set(line,{up:[],down:[]});
    const links=lines.get(line),entry={kind,name,owner,start,signature};
    if(dir!=='down')links.up.push(entry);
    if(dir!=='up')links.down.push(entry);
   }
   doc.lines=lines;
   cache.set(doc.tab,doc);
   if(lines.size)repaint();
  }catch{
   // Вспомогательный запрос не прерывает работу с текстом. Ошибка
   // моста уже попадает в системный журнал приложения.
  }
 }

 function sync(){
  const tab=active(),file=tab?.format==='text'&&filename(tab.path);
  const marker=file&&analysisLanguage(file)?.marker;
  if(marker&&valid(current))return;
  if(!marker&&!current)return;
  clearTimeout(timer);
  menu?.remove();menu=null;
  const previous=current;
  current=null;
  pane.classList.toggle('has-interface-links',!!marker);
  if(marker){
   const saved=cache.get(tab);
   if(saved?.text===tab.text&&saved.path===tab.path&&saved.root===root()){
    current=saved;
   }else{
    cache.delete(tab);
    const doc={root:root(),tab,path:tab.path,file,marker,text:tab.text,kind:'interfaces',offset:0};
    current=doc;
    // Не сериализуем исходник во время набора. Прокрутка и смена
    // масштаба могут обновлять номера строк без запуска парсера.
    timer=setTimeout(()=>load(doc),previous?.tab===tab?450:80);
   }
  }
  if(previous?.lines?.size||current?.lines?.size)repaint();
 }

 pane.addEventListener('mousedown',event=>{
  if(event.target.closest('.implementation-link'))event.preventDefault();
 });
 pane.addEventListener('click',event=>{
  const button=event.target.closest('.implementation-link');
  const doc=current;
  if(!button||!valid(doc))return;
  const links=doc.lines?.get(Number(button.parentElement.dataset.line));
  if(!links||button.links!==links)return;
  const direction=button.dataset.direction,entries=links[direction];
  const go=entry=>{if(valid(doc))navigate(direction,entry.start,subject(entry));};
  if(entries.length===1){go(entries[0]);return;}
  menu=contextMenu(event,entries.map(entry=>[entry.signature||entry.name,()=>go(entry)]),ui.rect(button));
  menu.setAttribute('aria-label',action(direction));
  menu.firstChild.focus();
 });
 document.addEventListener('code-analysis-change',()=>{
  cache=new WeakMap();
  sync();
 });
 return {sync,mark};
}
