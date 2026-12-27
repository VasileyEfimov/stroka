import {t,tError} from '../i18n.js';
import {newTab,owns,restore,snapshot} from './model.js';

export function createClient({port,kinds,changed}){
 const state={connections:[],tabs:[],active:null,loading:true,message:'',closed:false};
 const notify=()=>{if(!state.closed)changed(state);};
 const connection=id=>state.connections.find(item=>item.id===id);
 function notice(value,error=false){
  state.message=error?tError(value):String(value||'');
  state.failed=error;
  notify();
 }
 const fail=error=>notice(error,true);
 // Сломанный YAML не должен уничтожить черновики вкладок. Держим
 // недоступные привязки вне интерфейса до повторного чтения профилей.
 let revision=0,unavailable=[];
 function remember(){
  try{
   const session=snapshot(state);
   session.tabs.push(...unavailable);
   port.remember(session);
  }
  catch{notice(t('Не удалось сохранить вкладки в этом окне.'),true);}
 }
 function persist(){remember();notify();}

 async function load(){
  const initial=state.loading,request=++revision;
  try{
   const items=await port.list();
   if(state.closed||revision!==request)return;
   const next=items?.items||items||[];
   const session=initial?port.restore():snapshot(state);
   const tabs=Array.isArray(session?.tabs)?session.tabs:[];
   const available=id=>next.some(c=>c.id===id);
   if(initial)Object.assign(state,restore(next,kinds,session));
   else{
    for(const tab of [...state.tabs]){
     if(!available(tab.connectionID)){
      state.tabs.splice(state.tabs.indexOf(tab),1);
      if(state.active===tab)state.active=state.tabs[0];
      cancel(tab);
     }
    }
    const restored=restore(next,kinds,{tabs:unavailable});
    state.tabs.push(...restored.tabs);
    state.active??=restored.active;
   }
   unavailable=items?.warning?[...tabs,...unavailable].filter(t=>t&&!available(t.connectionID)):[];
   state.connections=next;
   if(!connection(state.selected))state.selected=state.active?.connectionID||next[0]?.id;
   state.loading=false;
   notice(items?.warning||'',!!items?.warning);
  }catch(error){if(revision===request)fail(error);}
 }

 function select(id){
  if(state.selected!==id&&connection(id)){
   state.selected=id;
   notify();
  }
 }
 function activate(tab){
  state.active=tab;
  state.selected=tab.connectionID;
  persist();
 }
 function open(connectionID,kind,params,autoRun=false){
  if(state.closed||!connection(connectionID)||!kinds.includes(kind))return;
  const tab=newTab(port.id(),connectionID,kind,params);
  const initial=port.initialText?.(connection(connectionID),tab);
  tab.preparing=!!initial;
  state.tabs.push(tab);
  activate(tab);
  if(initial){
   Promise.resolve(initial).then(text=>{
    if(state.closed||!state.tabs.includes(tab))return;
    tab.preparing=false;
    edit(tab,text);
    if(autoRun)run(tab);
    else notify();
   },error=>{
    tab.preparing=false;
    tab.error=tError(error);
    notify();
   });
  }else if(autoRun)run(tab);
  return tab;
 }
 function edit(tab,text){
  tab.text=text;
  remember();
 }
 function report(operation,text){
  if(state.closed||!operation||!text)return;
  const tab=state.tabs.find(tab=>tab.busy===operation);
  if(!tab||tab.commands?.at(-1)===text)return;
  tab.commands=[...(tab.commands||[]),text].slice(-8);
  notify();
 }
 // Проверяем запрос до очистки грида. Отказ от сортировки сохраняет
 // предыдущую выборку, SQL и положение на странице.
 async function run(tab,selection,replace=false){
  if(state.closed||tab.preparing||tab.busy||!state.tabs.includes(tab))return;
  const operation=port.id(),controller=new AbortController();
  const draft=tab.text;
  let text=selection||draft;
  tab.busy=operation;
  tab.controller=controller;
  tab.planning=true;
  try{
   const prepared=port.prepare?.(connection(tab.connectionID),tab,text,controller.signal);
   if(prepared){
    notify();
    text=await prepared;
    if(!owns(state,tab,operation)||text==null||tab.text!==draft)return;
   }
   if((replace||selection===draft)&&text!==draft)edit(tab,text);
   tab.planning=false;
   tab.generated=replace;
   tab.commands=[];tab.started=Date.now();tab.elapsed=null;
   tab.error=tab.status='';
   tab.result=null;
   tab.executed=['table','query'].includes(tab.kind)?text:'';
   notify();
   const result=await port.run(tab.connectionID,operation,{...tab,text},controller.signal);
   if(owns(state,tab,operation)){
    tab.result=result;
    if(result?.commands?.length)tab.commands=result.commands;
   }
  }catch(error){
   if(owns(state,tab,operation)){
    tab.error=tError(error);
    if(tab.planning)tab.result=null;
   }
  }finally{
   if(owns(state,tab,operation)){
    if(!tab.planning)tab.elapsed=Date.now()-tab.started;
    tab.busy=tab.controller=null;tab.planning=false;
    notify();
   }
  }
 }
 async function cancel(tab){
  const operation=tab.busy;
  if(!operation)return;
  tab.busy=null;
  tab.controller.abort();
  tab.controller=null;
  if(tab.planning){tab.planning=false;notify();return;}
  tab.elapsed=Date.now()-tab.started;
  tab.status=t('Ожидание остановлено');
  notify();
  try{await port.cancel(operation);}
  catch(error){if(!state.closed)notice(t('Не удалось подтвердить отмену. ')+tError(error),true);}
 }
 function close(tab){
  const index=state.tabs.indexOf(tab);
  if(index<0)return;
  state.tabs.splice(index,1);
  if(state.active===tab){
   state.active=state.tabs[index]||state.tabs.at(-1);
   if(state.active)state.selected=state.active.connectionID;
  }
  cancel(tab);
  persist();
 }
 function destroy(){
  state.closed=true;
  for(const tab of state.tabs)cancel(tab);
 }

 function put(item){
  if(!item||state.closed)return;
  revision++;
  const index=state.connections.findIndex(c=>c.id===item.id);
  if(index===-1)state.connections=[...state.connections,item];
  else{
   const old=state.connections[index];
   state.connections=state.connections.map(c=>c.id===item.id?item:c);
   for(const tab of [...state.tabs]){
    if(tab.connectionID!==item.id)continue;
    if(tab.kind!=='query'&&!(tab.kind==='table'&&tab.text&&old.engine===item.engine))close(tab);
    else{
     cancel(tab);
     tab.result=null;tab.executed='';tab.commands=[];tab.started=null;
     tab.status=tab.error='';
    }
   }
  }
  state.selected=item.id;
  notice(t('Подключение «')+item.name+t('» сохранено'));
 }
 async function save(item){put(await port.save(item));}
 async function remove(item){
  await port.remove(item.id);
  if(state.closed)return;
  revision++;
  for(const tab of [...state.tabs])if(tab.connectionID===item.id)close(tab);
  state.connections=state.connections.filter(c=>c.id!==item.id);
  if(state.selected===item.id)state.selected=state.connections[0]?.id;
  notice(t('Подключение «')+item.name+t('» удалено'));
 }
 async function transfer(action,id=''){
  try{
   const item=await port.transfer(action,id);
   if(state.closed)return;
   if(action==='copy')notice(t('Подключение скопировано без пароля'));
   else if(action==='export'){if(item)notice(t('Подключение экспортировано без пароля'));}
   else put(item);
  }catch(error){fail(error);}
 }
 return {state,connection,load,report,select,activate,open,edit,run,cancel,close,save,remove,transfer,notice,destroy};
}
