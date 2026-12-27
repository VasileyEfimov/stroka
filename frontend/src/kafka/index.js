import {t} from '../i18n.js';
import {el} from '../git-widgets.js';
import {setupClient} from '../clients/index.js';
import {clusterSettings} from '../clients/cluster-settings.js';

const config={
 name:'Kafka',folder:'.stroka/.kafka/',
 hint:t('Откройте топики, выберите топик и его раздел для чтения сообщений.'),
 kinds:['topics','partitions','messages'],
 label:item=>'Kafka · '+item.host+':'+item.port,
 actions:()=>[{kind:'topics',label:t('Топики')}],
 title({kind,schema,table}){
  if(kind==='topics')return t('Топики');
  if(kind==='partitions')return t('Разделы · ')+schema;
  return t('Сообщения · ')+schema+' ['+table+']';
 },
 form:options=>clusterSettings(options,'kafka'),
 run(api,workspace,id,operation,{kind,text,schema,table,login}){
  return api.KafkaRun(workspace,id,operation,{kind,text,schema,table,...(login?{login}:{})});
 },
 drill({kind,schema}){
  if(kind==='topics')return ([topic])=>({kind:'partitions',schema:topic});
  if(kind==='partitions')return ([partition])=>({kind:'messages',schema,table:partition});
 },
 tools({tools,client,tab}){
  if(tab.kind!=='messages')return;
  const label=el('label','',t('Смещение'));
  const input=el('input');
  // Номер смещения Kafka может превышать точность целого Number.
  input.inputMode='numeric';
  input.pattern='[0-9]+';
  input.value=tab.text;
  input.placeholder=t('Последние 100');
  input.oninput=()=>client.edit(tab,input.value.trim());
  input.onkeydown=event=>{
   if(event.key==='Enter'&&!event.isComposing&&!event.repeat){event.preventDefault();client.run(tab);}
  };
  label.append(input);
  tools.append(label);
 },
};

export function setupKafka(options){
 return setupClient({...options,kind:'kafka',config});
}
