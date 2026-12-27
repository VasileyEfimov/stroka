import {t,htmlT,tError,locale} from './i18n.js';
import {ui} from './ide-zoom.js';
import './calendar.css';

const shortDay=new Intl.DateTimeFormat(locale,{weekday:'short'});
const weekdays=Array.from({length:7},(_,i)=>{
 const label=shortDay.format(new Date(2024,0,1+i));
 return label[0].toLocaleUpperCase(locale)+label.slice(1);
});
const seasons=[t('Зима'),t('Весна'),t('Лето'),t('Осень')];
const monthName=new Intl.DateTimeFormat(locale,{month:'long'});
const dayName=new Intl.DateTimeFormat(locale,{day:'numeric',month:'long',year:'numeric'});
const time=new Intl.DateTimeFormat(locale,{hour:'2-digit',minute:'2-digit'});
const key=date=>[date.getFullYear(),date.getMonth()+1,date.getDate()].join('-');

// Зима начинается в декабре предыдущего года для января и февраля.
// Календарные вычисления и группировка дат Git используют местное время.
function seasonOf(date){
 const month=date.getMonth();
 return new Date(date.getFullYear(),month-(month+1)%3,1);
}

function byDay(entries){
 const days=new Map();
 for(const entry of entries||[]){
  const day=key(new Date(entry.time*1000));
  if(!days.has(day))days.set(day,[]);
  days.get(day).push(entry);
 }
 for(const commits of days.values())if(commits.length>1)commits.sort((a,b)=>b.time-a.time);
 return days;
}

function monthTable(date,today,days,show){
 const year=date.getFullYear(),month=date.getMonth();
 const table=document.createElement('table');
 table.createCaption().textContent=monthName.format(date)+' '+year;
 const head=table.createTHead().insertRow();
 for(const name of weekdays){
  const cell=document.createElement('th');cell.scope='col';cell.textContent=name;head.append(cell);
 }
 const body=table.createTBody(),offset=(date.getDay()+6)%7;
 const end=offset+new Date(year,month+1,0).getDate();
 for(let i=0;i<Math.ceil(end/7)*7;i++){
  if(i%7===0)body.insertRow();
  const cell=body.rows[body.rows.length-1].insertCell();
  if(i<offset||i>=end)continue;
  const day=i-offset+1,value=new Date(year,month,day),id=key(value);
  cell.dataset.date=id;
  if(i%7>=5)cell.classList.add('weekend');
  if(id===today){cell.classList.add('today');cell.setAttribute('aria-current','date');}
  const commits=days?.get(id);
  if(!commits){cell.textContent=String(day);continue;}
  const button=document.createElement('button');
  button.type='button';button.textContent=String(day);button.className='calendar-commits';
  button.dataset.count=String(commits.length);
  button.setAttribute('aria-label',dayName.format(value)+t(' · коммитов ')+commits.length);
  button.onmouseenter=button.onfocus=button.onclick=()=>show(button,value,commits);
  cell.append(button);
 }
 return table;
}

function commitPopup(){
 let popup,anchor,delay,width=390,drag;
 function close(){
  clearTimeout(delay);popup?.remove();anchor?.removeAttribute('aria-describedby');
  popup=anchor=drag=null;
 }
 function leave(){
  clearTimeout(delay);delay=setTimeout(()=>{if(!drag&&!popup?.matches(':hover'))close();},220);
 }
 function position(){
  const rect=ui.rect(anchor);
  const left=Math.max(6,Math.min(rect.right+5,ui.width-246));
  popup.style.left=left+'px';
  popup.style.width=Math.min(width,ui.width-left-8)+'px';
  popup.style.top=Math.max(8,Math.min(rect.top-8,ui.height-popup.offsetHeight-8))+'px';
 }
 function show(button,day,commits){
  clearTimeout(delay);
  if(anchor===button||drag)return;
  close();
  anchor=button;
  popup=document.createElement('div');popup.className='calendar-popup settings-panel';
  popup.id='calendar-popup';popup.setAttribute('role','tooltip');
  anchor.setAttribute('aria-describedby',popup.id);
  const title=document.createElement('div'),list=document.createElement('div');
  title.className='calendar-date';title.textContent=dayName.format(day)+t(' · коммитов ')+commits.length;
  list.className='calendar-log';
  for(const entry of commits){
   const item=document.createElement('div'),meta=document.createElement('div');
   const hash=document.createElement('code'),author=document.createElement('strong');
   hash.textContent=entry.hash.slice(0,8);hash.dataset.hint=entry.hash;
   author.textContent=entry.author;
   meta.append(time.format(entry.time*1000),author,hash);
   item.append(meta,entry.subject);list.append(item);
  }
  // Окно не входит в прокручиваемую панель. При перетягивании правого
  // края сохраняем левую границу и ограничиваем ширину окном приложения.
  const grip=document.createElement('div');
  grip.className='calendar-grip';grip.dataset.hint=t('Изменить ширину');
  grip.onpointerdown=e=>{
   if(e.button!==0)return;
   e.preventDefault();clearTimeout(delay);
   drag={id:e.pointerId,x:ui.px(e.clientX),width:popup.offsetWidth};
   grip.setPointerCapture(e.pointerId);
  };
  grip.onpointermove=e=>{
   if(drag?.id!==e.pointerId)return;
   width=Math.max(230,Math.min(ui.width-popup.offsetLeft-8,drag.width+ui.px(e.clientX)-drag.x));
   position();
  };
  grip.onlostpointercapture=()=>{drag=null;if(!popup?.matches(':hover'))leave();};
  popup.append(title,list,grip);
  popup.onmouseenter=()=>clearTimeout(delay);popup.onmouseleave=leave;
  button.onmouseleave=button.onblur=leave;
  document.body.append(popup);position();
 }
 window.addEventListener('resize',close);
 window.addEventListener('blur',close);
 document.addEventListener('keydown',e=>{if(e.key==='Escape')close();});
 document.addEventListener('pointerdown',e=>{
  if(popup&&!popup.contains(e.target)&&!anchor.contains(e.target))close();
 },true);
 return {show,close};
}

export function setupCalendar(panel,api,tab){
 panel.innerHTML=`<div class="panel-title">${htmlT('Календарь')}</div>`+
  `<div class="calendar-controls"><button id="calendar-previous" aria-label="${htmlT('Предыдущий сезон')}">‹</button>`+
  `<span id="calendar-month" aria-live="polite"></span><button id="calendar-next" aria-label="${htmlT('Следующий сезон')}">›</button></div>`+
  '<div id="calendar-grid"></div><div class="calendar-note" role="status" hidden></div>'+
  `<button id="calendar-today">${htmlT('Сегодня')}</button>`;
 const grid=panel.querySelector('#calendar-grid'),note=panel.querySelector('.calendar-note');
 const popup=commitPopup(),cache=new WeakMap();
 let season=seasonOf(new Date()),target=null;
 function render(){
  popup.close();
  if(panel.hidden)return;
  const today=key(new Date()),month=season.getMonth(),year=season.getFullYear();
  panel.querySelector('#calendar-month').textContent=seasons[(month+1)%12/3];
  const months=[];
  for(let i=0;i<3;i++)months.push(monthTable(new Date(year,month+i,1),today,target?.days,popup.show));
  grid.replaceChildren(...months);
  note.hidden=!target?.error;
  note.textContent=target?.error?t('История Git недоступна'):'';
  note.dataset.hint=target?.error||'';
 }
 function navigate(next){
  season=next;render();grid.scrollTop=0;
 }
 panel.querySelector('#calendar-previous').onclick=()=>navigate(new Date(season.getFullYear(),season.getMonth()-3,1));
 panel.querySelector('#calendar-next').onclick=()=>navigate(new Date(season.getFullYear(),season.getMonth()+3,1));
 panel.querySelector('#calendar-today').onclick=()=>navigate(seasonOf(new Date()));
 grid.addEventListener('scroll',popup.close);

 // Одна загрузка на вкладку и HEAD, без вызовов Git при листании сезонов.
 // Старый ответ остаётся у своей вкладки и не меняет чужую сетку.
 async function load(entry){
  if(panel.hidden||!entry||entry.loading||entry.days||!api()?.GitFileTimeline)return;
  entry.loading=true;
  try{
   entry.days=byDay(await api().GitFileTimeline(entry.file,entry.head));
   entry.error='';
  }catch(error){entry.error=tError(error);}
  finally{entry.loading=false;}
  if(entry===target&&!panel.hidden)render();
 }
 return {
  visible(show){
   if(show===!panel.hidden)return;
   panel.hidden=!show;render();
   if(show)void load(target);
  },
  revision(file,head){
   const current=tab();
   let entry=null;
   if(file&&head&&current){
    entry=cache.get(current);
    if(entry?.file!==file||entry.head!==head){
     entry={file,head};
     cache.set(current,entry);
    }
   }
   if(target===entry)return;
   target=entry;render();void load(entry);
  },
 };
}
