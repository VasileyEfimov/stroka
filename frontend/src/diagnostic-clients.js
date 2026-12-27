import {t,locale} from './i18n.js';
// Драйверы работают внутри Stroka. Показываем реальные операции отдельно,
// не подмешивая их в сумму CPU и памяти процессов.
const clients=[['db',t('БД')],['kafka','Kafka'],['k8s','Kubernetes']];
const engines=[['postgres','PostgreSQL'],['clickhouse','ClickHouse'],['scylla','ScyllaDB'],['redis','Redis'],['mongo','MongoDB']];
const units=new Intl.NumberFormat(locale,{maximumFractionDigits:2});
const duration=value=>value<1000?(value?units.format(value):'<1')+t(' мс'):units.format(value/1000)+t(' с');

function line(tag,label,a,b){
 const row=document.createElement(tag);
 row.className='diagnostic-client-row';
 for(const value of [label,a,b]){
  const cell=document.createElement('span');
  cell.textContent=value;
  row.append(cell);
 }
 row.firstChild.className='diagnostic-name';
 return row;
}

function details(id,title,stats,open){
 const {active=0,completed=0,failed=0,cancelled=0,maxMs=0,activeMs=0,rows=0}=stats||{};
 const total=completed+failed+cancelled;
 const group=document.createElement('details');
 group.className='diagnostic-client';
 group.dataset.id=id;
 group.open=open.has(id);
 const header=line('summary',title,active,total);
 if(active)header.children[1].className='in-progress';
 if(failed)header.lastChild.className='with-errors';
 header.dataset.hint=title+t(' · в работе ')+active+t(' · завершено ')+total+t(' · ошибок ')+failed;
 const statsList=document.createElement('dl');
 const entry=(name,value)=>{
  const label=document.createElement('dt'),data=document.createElement('dd');
  label.textContent=name;data.textContent=value;
  statsList.append(label,data);
 };
 if(active)entry(t('Дольше всего в работе'),duration(activeMs));
 entry(t('Успешно'),completed);
 entry(t('Ошибки'),failed);
 entry(t('Отменено'),cancelled);
 if(total)entry(t('Самая долгая'),duration(maxMs));
 entry(t('Получено строк'),units.format(rows));
 group.append(header,statsList);
 return group;
}

export function clientBreakdown(point,open){
 const section=document.createElement('section');
 section.className='diagnostic-clients';
 section.setAttribute('aria-label',t('Операции клиентов'));
 const labels=line('div',t('Клиенты'),t('В работе'),t('За замер'));
 labels.classList.add('diagnostic-columns');
 labels.dataset.hint=t('В работе на момент замера и завершено за интервал, включая ошибки и отмены');
 section.append(labels);
 for(const [id,title] of clients){
  const group=details(id,title,point.clients?.[id],open);
  if(id==='db')for(const [key,name] of engines){
   group.append(details('db-'+key,name,point.engines?.[key],open));
  }
  section.append(group);
 }
 return section;
}
