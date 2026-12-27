import {t} from '../i18n.js';
// В журнал попадают только подписи из словарей и числа. Нельзя писать туда
// текст ошибки драйвера даже после маскирования — он может содержать SQL,
// параметры подключения или содержимое сообщения.
const operations=new Map([
 ['DatabaseRun',t('БД')],['KafkaRun','Kafka'],['KubernetesRun','Kubernetes'],
]);
const names=new Map([['db',t('БД')],['kafka','Kafka'],['k8s','Kubernetes']]);
const actions=new Map([
 ['query',t('Запрос')],['tables',t('Список объектов')],['table',t('Просмотр данных')],
 ['topics',t('Топики')],['partitions',t('Разделы')],['messages',t('Сообщения')],
 ['namespaces',t('Пространства имён')],['pods',t('Поды')],['containers',t('Контейнеры')],['logs',t('Журнал контейнера')],
]);
const settings=new Map([
 ['ClientList',t('Список подключений')],['ClientSave',t('Сохранение подключения')],
 ['ClientDelete',t('Удаление подключения')],['ClientCancel',t('Запрос отмены')],
 ['ClientTransfer',t('Перенос подключения')],['ClientCredentials',t('Получение реквизитов')],
 ['DatabaseTableSQL',t('Подготовка таблицы')],['DatabasePrepare',t('Проверка запроса')],
]);
const transfers=new Map([
 ['copy',t('Копирование подключения')],['paste',t('Вставка подключения')],
 ['import',t('Импорт подключения')],['export',t('Экспорт подключения')],
]);

// Номера нужны только для сопоставления начала и конца параллельных вызовов
// в этом окне. Не используем идентификаторы профиля, вкладки или запроса.
let sequence=0;
export function beginClientCall(key,args,append){
 const client=operations.get(key);
 if(client){
  const prefix='№'+(++sequence)+' · '+(actions.get(args[3]?.kind)||t('Операция'))+' · ';
  const started=performance.now();
  append(client,prefix+t('начало'));
  return (ok,result)=>{
   const elapsed=Math.round(performance.now()-started)+t(' мс');
   let status,failed=false;
   if(ok){
    if(result?.login)status=t('требуется ввод пароля');
    else status=t('выполнено · строк ')+(Array.isArray(result?.rows)?result.rows.length:0)+(result?.truncated?t(' · выборка ограничена'):'');
   }else{
    const message=result?.message??result;
    if(message==='context canceled')status=t('отменено');
    else if(message==='context deadline exceeded')status=t('истекло время ожидания');
    else{status=t('ошибка');failed=true;}
   }
   append(client,prefix+status+' · '+elapsed,failed);
  };
 }
 if(!settings.has(key))return;
 const source=key.startsWith('Database')?t('БД'):names.get(args[1])||t('Подключения');
 const action=(key==='ClientTransfer'&&transfers.get(args[2]))||settings.get(key);
 const dialog=key==='ClientTransfer'&&(args[2]==='import'||args[2]==='export');
 return (ok,result)=>{
  if(!ok)append(source,action+t(' · ошибка'),true);
  else if(key==='ClientList'){
   if(result?.warning)append(source,action+t(' · есть ошибки чтения'),true);
  }else if(key==='ClientCancel')append(source,t('Запрошена отмена'));
  else if(key!=='DatabaseTableSQL'&&key!=='DatabasePrepare'){
   append(source,action+(dialog&&!result?t(' · отменено'):t(' · выполнено')));
  }
 };
}
