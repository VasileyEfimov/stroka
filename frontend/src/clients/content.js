import {t,language} from '../i18n.js';
import {button,el} from '../git-widgets.js';
import {grid} from './grid.js';

export function content({client,config,tab,connection}){
 const node=el('div','client-content');
 const tools=el('div','client-bar client-query-bar');
 const dirty=()=>node.classList.toggle('modified',tab.text!==tab.executed);
 const editor=config.editor?.({client,tab,connection,dirty});
 const run=button(editor?'':t('Обновить'),()=>{
  if(editor)editor.run();
  else client.run(tab);
 },editor?'client-play':'client-primary');
 const stop=button('',()=>client.cancel(tab),'client-stop');
 stop.dataset.hint=t('Остановить запрос');
 stop.setAttribute('aria-label',t('Остановить запрос'));
 if(editor){
  run.setAttribute('aria-label',t('Выполнить'));
  run.dataset.hint=editor.compact?t('Выполнить запрос таблицы (Ctrl+Enter)'):t('Выполнить выделение или весь запрос (Ctrl+Enter)');
 }
 const caption=el('span','client-query-source',connection.name+' · '+config.label(connection));
 caption.dataset.hint=caption.textContent;
 tools.append(run,stop);
 config.tools?.({tools,client,tab});
 let result,view;
 const drill=config.drill(tab);
 const filter=el('input');
 if(drill){
  filter.type='search';filter.placeholder=t('Фильтр');
  filter.setAttribute('aria-label',t('Фильтр списка'));
  filter.oninput=()=>view?.search(filter.value);
  tools.append(filter);
 }
 if(editor?.compact){
  tools.classList.add('db-table-bar');
  tools.append(editor.node);
 }else tools.append(caption);
 const status=el('div','client-status');
 status.setAttribute('role','status');
 const info=el('span');
 status.append(info);
 node.append(tools);
 if(editor&&!editor.compact)node.append(editor.node);
 const activity=el('details','client-activity');
 const summary=el('summary'),state=el('span'),command=el('code'),commands=el('pre');
 summary.append(state,command);
 activity.append(summary,commands);
 node.append(status,activity);
 const open=drill&&(row=>{
  const {kind,...params}=drill(row);
  client.open(connection.id,kind,params,true);
 });
 function update(){
  const busy=!!tab.busy;
  activity.hidden=!tab.started||tab.planning;
  if(tab.started){
   const lines=(tab.kind==='table'||tab.generated)&&tab.executed?[tab.executed]:tab.commands||[];
   const phase=busy?t('В работе'):tab.error?t('Ошибка'):tab.status?t('Остановлено'):t('Готово');
   state.textContent=phase+(tab.elapsed!=null?' · '+tab.elapsed+t(' мс'):'');
   command.textContent=lines.at(-1)||(tab.kind==='query'?t('Запрос из консоли'):t('Подключение к серверу'));
   commands.textContent=lines.length?lines.join('\n'):command.textContent;
   activity.classList.toggle('running',busy);
   if(!lines.length)activity.open=false;
  }
  editor?.sync();
  dirty();
  run.disabled=!!tab.preparing||busy;
  stop.disabled=!busy;
  status.classList.toggle('failed',!!tab.error);
  status.classList.toggle('busy',busy);
  if(tab.result!==result){
   result=tab.result;
   view?.node.remove();
   view?.tools.remove();
   view=null;
   if(result?.columns?.length){
    const headers=editor&&config.columnActions?.({connection,tab,client,result});
    // Заголовки выборок SQL и CQL задаёт пользователь. Переводим только
    // известные заголовки, которые сформировала сама Stroka.
    const system=language!=='ru'&&(!['query','table'].includes(tab.kind)||['redis','mongo'].includes(connection.engine));
    const columns=system?result.columns.map(name=>name==='Заголовки'?t('Заголовки Kafka'):t(name)):result.columns;
    view=grid({headers,columns,rows:result.rows,open,filter:filter.value});
    activity.before(view.node);
    status.append(view.tools);
   }
  }
  if(result){
   info.textContent=[view&&(t('Строк: ')+(result.rows?.length||0)),result.truncated&&t('Показана часть данных'),result.message&&t(result.message)].filter(Boolean).join(' · ')||t('Готово');
  }else{
   const hint=editor?.compact?t('Ctrl+Enter — выполнить запрос таблицы'):editor?t('Ctrl+Enter — выполнить выделение или весь запрос'):t('Нажмите «Обновить», чтобы загрузить данные');
   info.textContent=busy?t('Выполнение…'):tab.error||tab.status||hint;
  }
 }
 return {node,update,visible:()=>view?.visible()};
}
