import {t} from '../i18n.js';
import {setupClient} from '../clients/index.js';
import {databaseForm,engines} from './settings.js';
import {catalogueTree} from './catalogue.js';
import {prepare} from './prepare.js';
import {columnActions} from './column-actions.js';
import {queryEditor} from './query-editor.js';

function catalogue(item){return ({redis:t('Ключи'),mongo:t('Коллекции')})[item.engine]||t('Таблицы');}
function language(item){return ({scylla:'CQL',redis:'Redis',mongo:'JSON'})[item.engine]||'SQL';}

function editable(item,tab){
 return tab.kind==='table'&&['postgres','clickhouse','scylla'].includes(item.engine);
}

const config={
 name:t('Базы данных'),folder:'.stroka/.db/',
 hint:t('Откройте консоль или список объектов у нужного подключения.'),
 kinds:['query','tables','table'],
 label:item=>(engines[item.engine]?.title||item.engine)+' · Go',
 actions:item=>[{kind:'query',label:t('Консоль')},{kind:'tables',label:catalogue(item)}],
 title(tab,item){
  if(tab.kind==='query')return language(item);
  if(tab.kind==='tables')return catalogue(item);
  return [tab.schema,tab.table].filter(Boolean).join('.');
 },
 form:databaseForm,
 initialText(api,item,tab){
  if(editable(item,tab))return api.DatabaseTableSQL(item.engine,tab.schema,tab.table);
 },
 editor(options){
  if(options.tab.kind==='query'||editable(options.connection,options.tab))return queryEditor(options);
 },
 columnActions,catalogueTree,prepare,
 run(api,workspace,id,operation,{kind,text,schema,table,login}){
  if(kind==='table'&&text)kind='query';
  return api.DatabaseRun(workspace,id,operation,{kind,text,schema,table,...(login?{login}:{})});
 },
 drill:tab=>tab.kind==='tables'?([schema,table])=>({kind:'table',schema,table}):null,
};
export function setupDatabase(options){
 return setupClient({...options,kind:'db',config});
}
