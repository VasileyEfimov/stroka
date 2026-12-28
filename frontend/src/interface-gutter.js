import {t} from './i18n.js';
import {ui} from './ide-zoom.js';
import {analysisLanguage} from './code-languages.js';
import {contextMenu} from './tree-appearance.js';
import './interface-gutter.css';

const icon='<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.15" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2.5v11m-4.5-4.6L8 13.5l4.5-4.6"/></svg>';

// Стрелки показывают объявления из текущей редакции файла. За реализациями
// идём в индекс только по щелчку, независимо от количества строк в окне.
export function setupInterfaceGutter({pane,root,active,filename,read,navigate}){
 let cache=new WeakMap(),current=null,timer,menu;

 function mark(node,number){
  const entries=current?.lines?.get(number);
  const old=node.lastElementChild;
  if(old?.classList.contains('implementation-link')){
   if(old.entries===entries)return;
   old.remove();
  }
  if(!entries)return;
  const button=document.createElement('button');
  button.type='button';
  button.tabIndex=-1;
  button.className='implementation-link';
  button.entries=entries;
  const first=entries[0];
  const label=entries.length>1?t('Найти реализации'):
   t('Найти реализации')+' · '+[first.owner,first.name].filter(Boolean).join('.');
  button.setAttribute('aria-label',label);
  button.dataset.hint=label;
  button.innerHTML=icon;
  node.append(button);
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
   for(const {path,line,kind,name,owner,start,end,signature} of items){
    if(path!==doc.file||!['interface','method'].includes(kind)||!name||
       !Number.isInteger(line)||line<1||start<0||end!==start+name.length||
       doc.text.slice(start,end)!==name)continue;
    if(!lines.has(line))lines.set(line,[]);
    const entries=lines.get(line);
    entries.push({name,owner,start,signature});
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
  const entries=doc.lines.get(Number(button.parentElement.dataset.line));
  if(!entries||button.entries!==entries)return;
  const go=entry=>{if(valid(doc))navigate(entry.start,[entry.owner,entry.name].filter(Boolean).join('.'));};
  if(entries.length===1){go(entries[0]);return;}
  // Однострочный интерфейс может содержать несколько объявлений.
  menu=contextMenu(event,entries.map(entry=>[entry.signature||entry.name,()=>go(entry)]),ui.rect(button));
  menu.setAttribute('aria-label',t('Найти реализации'));
  menu.firstChild.focus();
 });
 document.addEventListener('code-analysis-change',()=>{
  cache=new WeakMap();
  sync();
 });
 return {sync,mark};
}
