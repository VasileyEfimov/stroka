import {t} from '../i18n.js';
import {snapshotContext} from './context.js';
import {button,el} from '../git-widgets.js';
import {createPort} from './adapter.js';
import {createClient} from './usecase.js';
import {connectionDialog,passwordDialog} from './form.js';
import {connections,tabStrip} from './navigation.js';
import {content} from './content.js';

export function setupClient({root,workspace,api,kind,config}){
 const panel=el('section','client-panel');
 const commands=typeof api==='function'?api():api;
 if(!commands?.ClientList){
  panel.textContent=t('Подключения доступны в настольном приложении Stroka.');
  root.append(panel);
  return {destroy:()=>panel.remove()};
 }
 let closed=false;
 const port=createPort({api:commands,workspace,kind,config,askPassword:(profile,signal)=>{
  if(closed)return null;
  return new Promise(resolve=>{
   const prompt=passwordDialog(profile,resolve);
   signal.addEventListener('abort',()=>prompt.close(),{once:true});
  });
 }});
 const client=createClient({port,kinds:config.kinds,changed:render});
 let dialog,current,source,page;
 const edit=item=>{
  dialog=connectionDialog({item,client,api:commands,config});
 };
 const sidebar=connections(client,config,edit,()=>page?.node.querySelector('textarea')?.focus());
 const work=el('div','client-work');
 const tabs=tabStrip(client,config);
 const welcome=el('div','client-welcome');
 const title=el('b'),description=el('span'),create=button(t('Добавить подключение'),()=>edit(),'client-primary','add');
 welcome.append(title,description,create);
 work.append(tabs.node,welcome);
 panel.append(sidebar.node,work);
 root.append(panel);

 function render(state){
  sidebar.update(state);
  tabs.update(state);
  const tab=state.active,connection=tab&&client.connection(tab.connectionID);
  const empty=!state.connections.length;
  welcome.hidden=Boolean(tab);
  if(!tab){
   title.textContent=state.loading?(state.failed?t('Ошибка загрузки'):t('Загрузка подключений…')):empty?t('Нет подключений'):config.name;
   description.textContent=state.loading?(state.failed?t('Проверьте конфигурации и обновите список.'):''):empty?t('Добавьте подключение или импортируйте YAML в это пространство.'):config.hint;
   create.hidden=state.loading||!empty;
  }
  if(current!==tab||source!==connection){
   page?.node.remove();
   current=tab;
   source=connection;
   page=tab&&content({client,config,tab,connection});
   if(page)work.append(page.node);
  }
  page?.update();
 }

 render(client.state);
 client.load();
 return {report:client.report,context(){
  if(!current||!source)return null;
  return snapshotContext({kind,workspace,connection:source,tab:current,title:config.title(current,source),visible:page?.visible()});
 },destroy(){
  closed=true;dialog?.close();
  sidebar.destroy();
  client.destroy();
  panel.remove();
 }};
}
