import {t,tError,locale} from './i18n.js';
import {ui} from './ide-zoom.js';
import {contextRows,inlineChanges} from './git-context.js';
import {gitSyntax} from './git-preview.js';
import {gitIcon} from './git-icons.js';
import {originalLine,preceding} from './git-lines.js';
import {changeRail} from './change-rail.js';
import {contextMenu} from './tree-appearance.js';
import './git-gutter.css';

const date=new Intl.DateTimeFormat(locale,{day:'2-digit',month:'2-digit',year:'numeric'});
const plural=new Intl.PluralRules(locale);
function authorAt(ranges,number){
 const item=preceding(ranges,number,'start');
 return item&&number<item.start+item.count?item:null;
}
function authorCell(item){
 const cell=document.createElement('span');
 cell.className='git-author';
 if(!item)return cell;
 const day=document.createElement('span'),login=document.createElement('span');
 day.textContent=item.day??=date.format(item.time*1000);
 login.textContent=item.login||item.author;
 cell.append(day,login);
 cell.dataset.hint=day.textContent+' · '+item.author+' · '+item.hash.slice(0,8)+'\n'+item.subject;
 cell.dataset.tone=String(parseInt(item.hash.slice(0,2),16)%5);
 return cell;
}

// Разметка синтаксиса остаётся целой. Раскладываем выделение по её
// текстовым узлам, в том числе когда фраза пересекает границы токенов.
function markChanges(code,parts){
 const walk=document.createTreeWalker(code,NodeFilter.SHOW_TEXT);
 let node=walk.nextNode();
 for(const {text,kind} of parts){
  let rest=text.length;
  while(rest&&node){
   if(node.length>rest)node.splitText(rest);
   rest-=node.length;
   const next=walk.nextNode();
   if(kind){
    const mark=document.createElement('span');
    mark.className='git-fragment '+kind;
    node.replaceWith(mark);mark.append(node);
   }
   node=next;
  }
 }
}

// Оба вида редактора передают сюда один и тот же результат сравнения.
// В DOM попадают только номера из текущего окна отрисовки.
export function setupGitGutter({pane,api,tab,refresh,jump,history,context,currentLine,sourceText,revert,notice}){
 const enabled=new WeakSet(),cache=new WeakMap();
 let base=null,head='',tracked=false,request=0,authors=null,changes=[],sequence=0,timer,preview,menu,hover;
 const strip=changeRail(t('Изменения строк'),(entry,y)=>{
  const offset=Math.floor((y-entry.y)*entry.length/entry.size);
  jump(entry.line+Math.max(0,Math.min(entry.length-1,offset)));
 });
 function dismiss(){
  clearTimeout(timer);hover=null;
  preview?.remove();preview=null;
 }
 function resize(count){
  const digits=String(count).length+'ch';
  if(pane.style.getPropertyValue('--line-digits')!==digits)pane.style.setProperty('--line-digits',digits);
 }
 function row(node,number,kind){
  const i=number-1;
  const original=authors&&kind!=='modified'&&kind!=='added'?originalLine(changes,i):null;
  const author=original==null?null:authorAt(authors,original+1);
  if(node.dataset.line===String(number)&&node.dataset.gitStatus===(kind||undefined)&&
   node.author===author&&node.annotated===!!authors)return;
  node.dataset.line=String(number);
  if(kind)node.dataset.gitStatus=kind;else delete node.dataset.gitStatus;
  node.author=author;node.annotated=!!authors;
  const label=document.createElement('span');
  label.className='git-number';label.textContent=String(number);
  if(kind&&tracked){
   const slot=document.createElement('span'),button=document.createElement('button');
   slot.className='git-revert-slot';
   button.className='git-revert';button.type='button';button.tabIndex=-1;
   button.dataset.hint=t('Отменить изменения');button.setAttribute('aria-label',button.dataset.hint);
   button.append(gitIcon('Rollback'));slot.append(button);label.prepend(slot);
  }
  if(authors)node.replaceChildren(authorCell(author),label);
  else node.replaceChildren(label);
 }
 function diff(result,count){
  dismiss();
  changes=result.changes;
  const entries=[];
  const add=(start,length,kind)=>{
   if(length)entries.push({line:start+1,y:start/count,size:length/count,length,kind});
  };
  for(const {at,removed,added,gap} of changes){
   if(!added)add(at,1,'deleted');
   else{
    const extra=Math.max(0,added-removed);
    add(at,gap,'modified');
    add(at+gap,extra,'added');
    add(at+gap+extra,added-gap-extra,'modified');
   }
  }
  const map=pane.querySelector('.se-map')||document.getElementById('minimap');
  if(map.previousElementSibling!==strip.rail)map.before(strip.rail);
  strip.render(entries);
 }
 function setAuthors(value){
  authors=value;pane.classList.toggle('has-authors',!!authors);refresh();
 }
 async function loadAuthors(){
  const key=++request,current=tab();
  let stored=cache.get(current);
  try{
   if(!stored||stored.path!==current.path||stored.head!==head){
    stored={path:current.path,head,promise:api().GitBlame(current.path,head)};
    cache.set(current,stored);
   }
   const ranges=await stored.promise;
   if(key===request&&tab()===current)setAuthors(ranges||[]);
  }catch(error){
   if(cache.get(current)===stored)cache.delete(current);
   if(key!==request)return;
   enabled.delete(current);notice(tError(error));
  }
 }
 function source(text,revision,inHead){
  request++;dismiss();menu?.remove();strip.render([]);
  base=text;head=revision;tracked=!!(head&&inHead);changes=[];
  authors=null;pane.classList.remove('has-authors');
  if(head&&enabled.has(tab()))void loadAuthors();
 }
 function toggle(){
  const current=tab();
  if(enabled.has(current)){
   request++;enabled.delete(current);setAuthors(null);
  }else{
   enabled.add(current);void loadAuthors();
  }
 }
 function revertRow(cell){
  if(tracked&&cell.isConnected&&cell.dataset.gitStatus)revert(Number(cell.dataset.line)-1,changes);
 }
 pane.addEventListener('mousedown',event=>{
  if(event.target.closest('.git-revert'))event.preventDefault();
 });
 pane.addEventListener('click',event=>{
  const button=event.target.closest('.git-revert');
  if(button)revertRow(button.closest('[data-line]'));
 });
 pane.addEventListener('contextmenu',event=>{
  const cell=event.target.closest('[data-line]');
  if(!cell)return;
  event.preventDefault();dismiss();
  if(!tracked)return;
  const current=tab(),text=sourceText();
  const actions=[
   [t('История файла…'),history],
   [enabled.has(current)?t('Скрыть авторов строк'):t('Показать авторов строк'),toggle,null,enabled.has(current)],
  ];
  if(cell.dataset.gitStatus)actions.push([t('Отменить изменения'),()=>{
   if(tab()===current&&sourceText()===text)revertRow(cell);
  }]);
  menu=contextMenu(event,actions);
  menu.setAttribute('aria-label','Git');menu.firstChild.focus();
 });
 function show(label){
  if(!label.isConnected||!base||menu?.isConnected)return;
  const index=Number(label.parentElement.dataset.line)-1;
  const rows=contextRows(changes,index);
  const from=rows.find(row=>row.old!==null)?.old;
  // В середине большой вставки всё окно занято пустыми местами новых строк.
  if(from===undefined)return;
  hover={label,rows,id:++sequence};
  context(hover.id,from);
 }
 function showContext({context:id,from,lines}){
  if(hover?.id!==id||!hover.label.isConnected||preview)return;
  const {label,rows}=hover;
  // У конца файла часть расчётных позиций может выходить за пределы HEAD.
  // Пустые и пробельные строки сами по себе не дают полезной подсказки.
  if(!rows.some(({old})=>old!==null&&lines[old-from]?.slice(0,2048).trim()))return;
  preview=document.createElement('div');preview.className='git-original settings-panel';
  preview.setAttribute('role','tooltip');
  for(const {old,current,kind,focus} of rows){
   const before=old===null?'':lines[old-from]?.slice(0,2048);
   if(before===undefined)continue;
   const line=document.createElement('div'),num=document.createElement('span'),code=document.createElement('code');
   line.className='git-original-line';
   if(kind)line.dataset.kind=kind;
   if(focus)line.classList.add('previous');
   if(old===null)line.setAttribute('aria-label',t('Новая строка'));
   else num.textContent=String(old+1);
   const parts=current===null?null:inlineChanges(before,currentLine(current)?.slice(0,2048)??before);
   const text=parts?parts.map(part=>part.text).join(''):before;
   const html=text?gitSyntax(text,tab().path):null;
   if(html==null)code.textContent=text;else code.innerHTML=html;
   if(parts)markChanges(code,parts);
   if(authors)line.append(authorCell(old===null?null:authorAt(authors,old+1)));
   line.append(num,code);preview.append(line);
  }
  const count=rows.at(-1)?.moreDeleted;
  if(count){
   const more=document.createElement('div');
   more.className='git-original-more';
   const words={one:t('удалённая строка'),few:t('удалённые строки'),many:t('удалённых строк'),other:t('удалённые строки')};
   more.textContent=t('… Ещё ')+count+' '+words[plural.select(count)];
   preview.append(more);
  }
  document.body.append(preview);
  const rect=ui.rect(label),area=ui.rect(pane);
  const width=Math.min(ui.width-24,Math.max(440,area.right-rect.right-12));
  preview.style.width=width+'px';
  preview.style.left=Math.max(8,Math.min(ui.width-width-8,rect.right+9))+'px';
  preview.style.top=Math.max(8,Math.min(ui.height-preview.offsetHeight-8,rect.top+rect.height/2-preview.offsetHeight/2))+'px';
 }
 pane.addEventListener('mouseover',event=>{
  if(event.target.closest('.git-revert'))return;
  const label=event.target.closest('[data-git-status]>.git-number');
  if(label){dismiss();timer=setTimeout(()=>show(label),300);}
 });
 pane.addEventListener('mouseout',event=>{if(event.target.closest('.git-number'))dismiss();});
 pane.addEventListener('scroll',dismiss,true);
 document.addEventListener('pointerdown',dismiss,true);
 document.addEventListener('keydown',e=>{dismiss();if(e.key==='Escape')menu?.remove();});
 window.addEventListener('blur',dismiss);
 window.addEventListener('resize',dismiss);
 return {source,diff,row,resize,context:showContext};
}
