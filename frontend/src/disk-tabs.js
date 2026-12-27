import {t,tError} from './i18n.js';
// Сверка файла не зависит от Git. Сравниваем с сохранённой версией повторно
// после ответа моста — за время чтения пользователь мог начать печатать.
export function diskTabs({api,lookup,blocked,apply,warn}){
 const pending=new Set(),reading=new Map();
 let timer;
 function request(path){
  if(!path||!api()?.GitRead)return;
  pending.add(path);
  timer??=setTimeout(drain,20);
 }
 function drain(){
  timer=null;
  if(blocked()){
   if(pending.size)timer=setTimeout(drain,100);
   return;
  }
  for(const path of pending){
   if(reading.size>=4)break;
   if(reading.has(path))continue;
   pending.delete(path);
   const tab=lookup(path);
   if(!tab)continue;
   const task=load(tab,path);
   reading.set(path,task);
   task.finally(()=>{reading.delete(path);if(pending.size)drain();});
  }
 }
 async function load(tab,path){
  const before=tab.saved,format=tab.format;
  const stale=()=>lookup(path)!==tab||tab.saved!==before||format!==tab.format||pending.has(path);
  try{
   const doc=await api().GitRead(path,format==='text');
   if(stale())return;
   if(blocked()){request(path);return;}
   const raw=doc.text||'',text=raw.replace(/\r\n?/g,'\n');
   const newline=raw.match(/\r\n?|\n/)?.[0]||'\n';
   const imageURL=doc.imageURL||'';
   if(before===text&&tab.imageURL===imageURL){
    tab.newline=newline;warn(tab,'');return;
   }
   if(tab.text!==before&&tab.text!==text){
    warn(tab,t('Файл изменён на диске. Ваши правки сохранены во вкладке.'));
    return;
   }
   apply(tab,{text,imageURL,newline});
   warn(tab,'');
  }catch(error){
   if(!stale())warn(tab,t('Не удалось перечитать файл. ')+tError(error));
  }
 }
 return {request,stop(){clearTimeout(timer);pending.clear();}};
}
