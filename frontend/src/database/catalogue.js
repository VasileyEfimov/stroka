import {t,locale} from '../i18n.js';
import {button,el} from '../git-widgets.js';

const units=[t('Б'),t('КиБ'),t('МиБ'),t('ГиБ'),t('ТиБ'),t('ПиБ')];
const compact=new Intl.NumberFormat(locale,{maximumFractionDigits:1});

function metric(value){
 if(value==null||!/^\d+$/.test(value))return null;
 const n=Number(value);
 return Number.isFinite(n)?n:null;
}

function size(bytes){
 if(bytes===null)return '—';
 let index=0;
 while(bytes>=1024&&index<units.length-1){bytes/=1024;index++;}
 return compact.format(bytes)+' '+units[index];
}

function entry(client,item,[schema,table,bytes,estimate]){
 const open=()=>client.open(item.id,'table',{schema,table},true);
 const row=button('',open,'db-catalogue-entry');
 const length=metric(bytes),count=metric(estimate);
 const full=schema?schema+'.'+table:table;
 const label=size(length);
 const rows=count===null?t('Число строк неизвестно'):t('Строк примерно ')+compact.format(count);
 row.dataset.hint=full+' · '+rows;
 row.setAttribute('aria-label',row.dataset.hint);
 row.setAttribute('aria-description',length===null?t('Размер неизвестен'):t('Размер около ')+label);
 row.append(el('span','',table),el('small','',label));
 return row;
}

// Используем результат уже открытой вкладки. Раскрытие схемы не запрашивает
// сведения у сервера, изменение состояния других вкладок не сбрасывает дерево.
export function catalogueTree({client,card,item}){
 if(!['postgres','clickhouse','scylla','mongo'].includes(item.engine))return ()=>{};
 const tree=el('div','db-catalogue');
 let previous;
 return state=>{
  const tab=state.tabs.findLast(t=>t.connectionID===item.id&&t.kind==='tables');
  const rows=tab?.result?.rows;
  if(rows===previous)return;
  previous=rows;
  tree.replaceChildren();
  if(!rows?.length){tree.remove();return;}

  const groups=new Map();
  for(const row of rows){
   const [schema,table]=row;
   if(typeof schema!=='string'||typeof table!=='string'||!table)continue;
   if(!groups.has(schema))groups.set(schema,[]);
   groups.get(schema).push(row);
  }
  for(const [schema,tables] of groups){
   const group=el('details');
   group.open=groups.size===1;
   const name=schema||t('Без схемы');
   const summary=el('summary');
   summary.dataset.hint=name;
   summary.append(el('span','',name),el('small','',tables.length));
   group.append(summary);
   for(const table of tables)group.append(entry(client,item,table));
   tree.append(group);
  }
  if(tree.childElementCount)card.append(tree);
  else tree.remove();
 };
}
