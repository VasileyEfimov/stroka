import {t} from '../i18n.js';
import {setupClient} from '../clients/index.js';
import {clusterSettings} from '../clients/cluster-settings.js';

const config={
 name:'Kubernetes',folder:'.stroka/.k8s/',
 hint:t('Откройте пространства имён, выберите под и контейнер, чтобы прочитать журнал.'),
 kinds:['namespaces','pods','containers','logs'],
 label:item=>'K8s · '+item.host+':'+item.port,
 actions:()=>[{kind:'namespaces',label:t('Пространства имён')}],
 title({kind,schema,table,text}){
  if(kind==='namespaces')return t('Пространства имён');
  if(kind==='pods')return t('Поды · ')+schema;
  if(kind==='containers')return t('Контейнеры · ')+schema+'/'+table;
  return t('Журнал · ')+schema+'/'+table+'/'+text;
 },
 form:options=>clusterSettings(options,'k8s'),
 run(api,workspace,id,operation,{kind,text,schema,table,login}){
  return api.KubernetesRun(workspace,id,operation,{kind,text,schema,table,...(login?{login}:{})});
 },
 drill({kind,schema,table}){
  if(kind==='namespaces')return ([name])=>({kind:'pods',schema:name});
  if(kind==='pods')return ([name])=>({kind:'containers',schema,table:name});
  if(kind==='containers')return ([name])=>({kind:'logs',schema,table,text:name});
 },
};

export function setupKubernetes(options){
 return setupClient({...options,kind:'k8s',config});
}
