import {t} from '../i18n.js';
import {button,el} from '../git-widgets.js';

function confirmSort(item,text,signal){
 return new Promise(resolve=>{
  const dialog=el('dialog','client-dialog db-sort-warning');
  const message=el('p','',t('Чтобы выполнить ORDER BY, сервер может прочитать и отсортировать всю таблицу даже при LIMIT. Это может надолго загрузить базу. Выполнить запрос?'));
  const preview=el('pre','',text);
  const actions=el('div','client-dialog-actions');
  const no=button(t('Нет'),()=>dialog.close());
  const yes=button(t('Да'),()=>{resolve(true);dialog.close();},'primary');
  actions.append(no,yes);
  dialog.append(el('h2','',t('Сортировка · ')+item.name),message,preview,actions);
  const cancel=()=>dialog.close();
  signal.addEventListener('abort',cancel,{once:true});
  dialog.onclose=()=>{
   signal.removeEventListener('abort',cancel);
   dialog.remove();
   resolve(false);
  };
  document.body.append(dialog);
  dialog.showModal();
  no.focus();
 });
}

export function prepare(api,item,tab,text,signal){
 if(!['postgres','clickhouse','scylla'].includes(item.engine)||!['query','table'].includes(tab.kind))return;
 // Драйвер ограничивает выборку повторно. Здесь получаем точный текст
 // заранее, чтобы пользователь видел добавленный или уменьшенный LIMIT.
 return api.DatabasePrepare(item.engine,text).then(async plan=>{
  if(signal.aborted)return null;
  if(plan.sort&&!await confirmSort(item,plan.text,signal))return null;
  return plan.text;
 });
}
