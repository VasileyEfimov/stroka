import {t} from '../i18n.js';
import {option} from '../clients/form.js';

export const engines={
 postgres:{title:'PostgreSQL',port:5432,database:'postgres'},
 clickhouse:{title:'ClickHouse',port:8123,database:'default'},
 redis:{title:'Redis',port:6379,database:'0'},
 mongo:{title:'MongoDB',port:27017,database:'test'},
 scylla:{title:'ScyllaDB',port:9042,database:''},
};

export function databaseForm({field,item}){
 const engine=field('engine',t('СУБД'),'select');
 for(const [id,info] of Object.entries(engines))option(engine,id,info.title);
 engine.value=item.engine||'postgres';
 const host=field('host',t('Сервер'),'text',item.host||'localhost');
 host.required=true;
 const port=field('port',t('Порт'),'number');
 port.required=true;port.min='1';port.max='65535';
 const database=field('database',t('База данных'));
 const authSource=field('authSource',t('База аутентификации'), 'text',item.authSource||'admin');
 const user=field('user',t('Пользователь'));
 const tls=field('tls','TLS','checkbox',item.tls,true);
 function defaultPort(){
  return tls.checked&&engine.value==='clickhouse'?8443:engines[engine.value].port;
 }
 function chooseEngine(){
  const info=engines[engine.value];
  const same=engine.value===item.engine;
  port.value=(same&&item.port)||defaultPort();
  database.parentNode.firstChild.textContent=({scylla:'Keyspace',redis:t('Номер базы')})[engine.value]||t('База данных');
  authSource.parentNode.hidden=engine.value!=='mongo';
  database.placeholder=engine.value==='mongo'?t('Пусто — все доступные базы'):'';
  database.value=same?item.database||'':info.database;
 }
 engine.onchange=chooseEngine;
 tls.onchange=()=>{
  if(engine.value==='clickhouse'&&[8123,8443].includes(port.valueAsNumber))port.value=defaultPort();
 };
 chooseEngine();
 return {value:()=>({engine:engine.value,driver:'go',host:host.value.trim(),port:port.valueAsNumber,
  ...(engine.value==='mongo'?{authSource:authSource.value.trim()}:{}),
  database:database.value.trim(),user:user.value.trim(),tls:tls.checked})};
}
