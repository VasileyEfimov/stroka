import {t,htmlT,locale} from './i18n.js';
import {clientBreakdown} from './diagnostic-clients.js';
import {ui} from './ide-zoom.js';
const halfHour=1800000;
const gap=7500;
const groups=[['stroka','Stroka'],['webview','WebView'],['terminal',t('Терминалы')],['agent',t('Агенты')],['git','Git']];
const number=new Intl.NumberFormat(locale,{maximumFractionDigits:2});
const time=new Intl.DateTimeFormat(locale,{hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
const cpu=n=>n==null?'—':(n>0&&n<.01?'<0,01':number.format(n))+'%';
const memory=n=>n==null?'—':number.format(Math.round(n/104857.6)/10);
const stamp=t=>time.format(t);
const node=(tag,cls,text)=>{
 const n=document.createElement(tag);n.className=cls;
 if(text!=null)n.textContent=text;
 return n;
};

// Завершённые команды дают CPU за интервал, но уже не занимают память.
// Недоступные счётчики не превращаем в фиктивные нулевые значения.
function aggregate(rows,empty=false){
 const result={cpu:null,rss:null};
 for(const row of rows){
  if(row.cpu!=null)result.cpu+=row.cpu;
  if(row.rss!=null)result.rss+=row.rss;
 }
 if(empty&&!rows.length)return {cpu:0,rss:0};
 if(rows.length&&rows.every(row=>row.exited))result.rss=0;
 return result;
}
export function summarize(point){
 const rows=point.rows||[];
 const totals=aggregate(rows);
 return {...point,...totals,rows};
}

// Оба графика используют один абсолютный интервал времени. Пропуски
// отделяем новым сегментом, не соединяя линии через сон компьютера.
export function graph(points,key,ceiling){
 const end=points.at(-1).time,paths=[];
 let segment=[],previous;
 for(const p of points){
  if(p[key]==null||previous&&p.time-previous>gap){segment=[];previous=null;}
  if(p[key]==null)continue;
  if(!segment.length)paths.push(segment);
  const x=1+298*(1-(end-p.time)/halfHour),y=61-56*p[key]/ceiling;
  segment.push([x.toFixed(2),y.toFixed(2)]);previous=p.time;
 }
 return paths;
}
function chart(key,label){
 const el=node('div','diagnostic-chart '+key);
 // Строки разметки постоянны, имена процессов ниже задаются только textContent.
 el.innerHTML='<div class="diagnostic-metric"><span></span><strong>—</strong></div>'+
  '<div class="diagnostic-plot"><svg viewBox="0 0 300 64" preserveAspectRatio="none" aria-hidden="true">'+
  '<path class="diagnostic-grid" d="M0 5H300 M0 33H300 M0 61H300 M75 5V61 M150 5V61 M225 5V61"/>'+
  '<path class="diagnostic-fill"/><path class="diagnostic-stroke" vector-effect="non-scaling-stroke"/></svg>'+
  '<small></small><i class="pin" hidden></i><i class="hover" hidden></i></div>';
 el.querySelector('span').textContent=label;
 const plot=el.querySelector('.diagnostic-plot');
 const format=key==='cpu'?cpu:memory;
 return {el,plot,
  value(point){el.querySelector('strong').textContent=format(point?.[key]);},
  draw(points){
   const high=Math.max(...points.map(p=>p[key]||0));
   const step=key==='cpu'?(high>100?50:high>10?10:1):64*1048576;
   const ceiling=Math.max(step,Math.ceil(high/step)*step);
   el.querySelector('small').textContent=format(ceiling);
   const lines=graph(points,key,ceiling);
   const path=line=>'M'+line.map(pair=>pair.join(' ')).join('L');
   el.querySelector('.diagnostic-stroke').setAttribute('d',lines.map(line=>path(line)+(line.length===1?'h-0.1':'')).join(''));
   el.querySelector('.diagnostic-fill').setAttribute('d',lines.map(line=>path(line)+'V61H'+line[0][0]+'Z').join(''));
  },
  cursor(name,t,end){
   const marker=el.querySelector('.'+name);
   marker.hidden=t==null;
   if(t!=null)marker.style.left=Math.min(99.7,100*(1-(end-t)/halfHour))+'%';
  },
 };
}

function breakdown(container,point){
 const open=new Set([...container.querySelectorAll('details[open]')].map(el=>el.dataset.id));
 const focused=container.contains(document.activeElement)?document.activeElement.parentNode.dataset.id:null;
 const top=container.scrollTop;
 const fragment=document.createDocumentFragment();
 function row(parent,name,usage,id){
  const line=node(id?'summary':'div','diagnostic-row');
  const label=node('span','diagnostic-name',name);label.dataset.hint=name;
  line.append(label,node('span','',cpu(usage.cpu)),node('span','',memory(usage.rss)));
  if(!id){parent.append(line);return;}
  const details=node('details','');details.dataset.id=id;details.open=open.has(id);
  details.append(line);parent.append(details);
  return details;
 }
 function processes(parent,rows){
  for(const p of rows){
   const name=(p.name||'—')+' · '+p.pid+(p.exited?' ✓':'');
   row(parent,name,p);
  }
 }
 const labels=node('div','diagnostic-row diagnostic-columns');
 labels.append(node('span','',t('Процесс · PID')),node('span','','CPU'),node('span','',t('МиБ')));
 fragment.append(clientBreakdown(point,open),labels);
 for(const [id,title] of groups){
  const rows=point.rows.filter(p=>p.group===id);
  const group=row(fragment,title,aggregate(rows,id==='git'||id==='terminal'||id==='agent'),id);
  if(id==='terminal'){
   const ids=[...new Set(rows.map(p=>p.tab))].sort((a,b)=>a-b);
   for(const tab of ids){
    const members=rows.filter(p=>p.tab===tab);
    const child=row(group,t('Вкладка ')+tab,aggregate(members),'tab-'+tab);
    processes(child,members);
   }
  }else if(id==='agent'){
   for(const [key,name] of Object.entries({codex:'Codex',qwen:'Qwen Code',opencode:'OpenCode',deepseek:'DeepSeek'})){
    const members=rows.filter(p=>p.agent===key);
    if(members.length)processes(row(group,name,aggregate(members),'agent-'+key),members);
   }
  }else processes(group,rows);
  if(!rows.length)group.append(node('div','diagnostic-note',id==='webview'||id==='stroka'?t('Данные недоступны'):t('Нет процессов')));
 }
 fragment.append(node('div','diagnostic-note',t('git status за интервал · ')+point.status));
 container.replaceChildren(fragment);
 if(focused)container.querySelector('details[data-id="'+focused+'"] > summary')?.focus({preventScroll:true});
 container.scrollTop=top;
}

export function setupDiagnostics(panel,api,events){
 panel.innerHTML=`<div class="diagnostic-title"><b>${htmlT('Диагностика')}</b><span></span></div>`+
  `<div class="diagnostic-graphs" role="slider" aria-label="${htmlT('Время замера')}" aria-valuemin="0" tabindex="0"></div>`+
  `<div class="diagnostic-scale"><span>${htmlT('−30 мин')}</span><span>−15</span><span>0</span></div>`+
  `<div class="diagnostic-selection"><time>—</time><button type="button">${htmlT('Сейчас')}</button></div>`+
  `<div class="diagnostic-tip" hidden></div><div class="diagnostic-partial" hidden>${htmlT('Неполные данные')}</div>`+
  `<div class="diagnostic-list"></div><div class="diagnostic-note">${htmlT('100% CPU — одно ядро. Сумма RSS приблизительна, общие страницы могут учитываться несколько раз.')}</div>`;
 const find=selector=>panel.querySelector(selector);
 const graphs=find('.diagnostic-graphs'),list=find('.diagnostic-list'),tip=find('.diagnostic-tip');
 const charts=[chart('cpu','CPU'),chart('rss',t('Память · МиБ'))];
 graphs.append(...charts.map(c=>c.el));
 const current=find('button'),partial=find('.diagnostic-partial');
 let enabled,visible,displayed,version=0,points=[],pinned=null,hover=null,chain=Promise.resolve();
 function overlay(p){
  hover=p?.time??null;
  for(const c of charts)c.cursor('hover',hover,points.at(-1)?.time);
  tip.hidden=!p;
  if(p)tip.textContent=stamp(p.time)+' · '+cpu(p.cpu)+' · '+memory(p.rss)+t(' МиБ');
 }
 function show(){
  const last=points.at(-1);
  const selected=points.find(p=>p.time===pinned)||last;
  if(last&&selected===last&&pinned!==last.time)pinned=null;
  current.disabled=pinned==null;
  find('.diagnostic-title span').textContent=last?'PID '+last.pid:'';
  find('time').textContent=selected?stamp(selected.time):'—';
  graphs.setAttribute('aria-valuemax',String(Math.max(0,points.length-1)));
  graphs.setAttribute('aria-valuenow',String(Math.max(0,points.indexOf(selected))));
  graphs.setAttribute('aria-valuetext',selected?stamp(selected.time)+' · '+cpu(selected.cpu)+' · '+memory(selected.rss)+t(' МиБ'):'—');
  partial.hidden=!selected?.partial;
  for(const c of charts){c.value(selected);c.cursor('pin',pinned,last?.time);}
  if(!selected)list.textContent=t('Ожидание замера…');
  else if(displayed!==selected)breakdown(list,selected);
  displayed=selected;
 }
 function draw(){
  if(!visible)return;
  if(points.length)for(const c of charts)c.draw(points);
  overlay(points.find(p=>p.time===hover));
  show();
 }
 function nearest(event){
  const last=points.at(-1);
  if(!last)return;
  const r=ui.rect(event.currentTarget);
  const instant=last.time-halfHour*(1-(ui.px(event.clientX)-r.left)/r.width);
  let best,dist=Math.max(gap,halfHour/r.width*1.5);
  for(const p of points){
   const d=Math.abs(instant-p.time);
   if(d<=dist){best=p;dist=d;}
  }
  return best;
 }
 for(const {plot} of charts){
  plot.onpointermove=e=>overlay(nearest(e));
  plot.onpointerleave=()=>overlay(null);
  plot.onclick=e=>{const p=nearest(e);if(p){pinned=p.time;show();}};
 }
 current.onclick=()=>{pinned=null;overlay(null);show();};
 graphs.onkeydown=e=>{
  if(!points.length)return;
  const i=pinned==null?points.length-1:points.findIndex(p=>p.time===pinned);
  const index={ArrowLeft:i-1,ArrowRight:i+1,Home:0,End:points.length-1}[e.key];
  if(index==null)return;
  e.preventDefault();pinned=points[Math.max(0,Math.min(index,points.length-1))].time;show();
 };
 const off=events?.EventsOn?.('diagnostic-point',(token,p)=>{
  if(token!==version||!visible)return;
  if(points.at(-1)?.time>p.time)points=[];
  points=points.filter(item=>item.time<p.time&&p.time-item.time<halfHour).slice(-359);
  points.push(summarize(p));draw();
 });
 window.addEventListener('beforeunload',()=>{version++;off?.();},{once:true});
 return {
  set(on,open){
   if(on===enabled&&open===visible)return;
   enabled=on;visible=on&&open;panel.hidden=!visible;
   const token=++version;
   if(!enabled)pinned=null;
   if(!visible){
    points=[];displayed=null;overlay(null);tip.textContent='';list.replaceChildren();
    if(!enabled)show();
    for(const path of graphs.querySelectorAll('.diagnostic-stroke,.diagnostic-fill'))path.removeAttribute('d');
   }else show();
   const bridge=api();
   if(!bridge?.Diagnostics){list.textContent=t('Диагностика доступна в приложении Stroka.');return;}
   // Один ответ с историей при подписке. Если первый сигнал пришёл раньше
   // ответа, объединяем их по времени. Старая подписка не может вернуть данные.
   chain=chain.then(async()=>{
    const history=await bridge.Diagnostics(on,on&&open,token);
    if(token!==version||!visible)return;
    const merged=new Map((history||[]).map(p=>[p.time,summarize(p)]));
    for(const p of points)merged.set(p.time,p);
    points=[...merged.values()].sort((a,b)=>a.time-b.time).slice(-360);
    draw();
   }).catch(()=>{if(token===version&&visible)list.textContent=t('Не удалось получить данные.');});
  },
 };
}
