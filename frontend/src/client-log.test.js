import test from 'node:test';
import assert from 'node:assert/strict';
import {beginClientCall} from './clients/system-log.js';

test('Журнал клиентов не сохраняет форму пароля, SQL, строки, произвольные поля или ошибки',()=>{
 const events=[];
 const note=(...parts)=>events.push(parts);
 const secret='private-marker';
 const args=[secret,secret,secret,{kind:secret,login:{password:secret},text:secret}];
 const end=beginClientCall('DatabaseRun',args,note);
 end(true,{login:{password:secret}});
 assert.match(events.at(-1)[1],/требуется ввод пароля/);
 assert.doesNotMatch(events.at(-1)[1],/выполнено/);
 beginClientCall('KafkaRun',args,note)(false,Error('context deadline exceeded'));
 assert.match(events.at(-1)[1],/истекло время ожидания/);
 beginClientCall('KubernetesRun',args,note)(false,'context canceled');
 assert.match(events.at(-1)[1],/отменено/);
 for(const key of ['DatabaseRun','KafkaRun','KubernetesRun','DatabaseTableSQL','DatabasePrepare',
  'ClientSave','ClientList','ClientDelete','ClientCancel','ClientTransfer','ClientCredentials']){
  beginClientCall(key,args,note)(false,new Error(secret));
  assert.equal(events.at(-1)[2],true);
  beginClientCall(key,args,note)(true,{rows:[[secret]],password:secret,commands:[secret],warning:secret});
 }
 assert.doesNotMatch(JSON.stringify(events),/private-marker/);
 assert.equal(beginClientCall('Open',args,note),undefined);
});

test('Журнал клиентов разделяет запрос отмены, отказ от диалога и копирование',()=>{
 const events=[];
 const note=(source,message)=>events.push(source+' · '+message);
 beginClientCall('ClientCancel',['','db'],note)(true);
 beginClientCall('ClientTransfer',['','k8s','import'],note)(true,null);
 beginClientCall('ClientTransfer',['','kafka','copy'],note)(true,null);
 beginClientCall('ClientList',['','db'],note)(true,{items:[]});
 assert.deepEqual(events,['БД · Запрошена отмена','Kubernetes · Импорт подключения · отменено','Kafka · Копирование подключения · выполнено']);
});
