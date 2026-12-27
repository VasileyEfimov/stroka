import {t} from '../i18n.js';
// Команды и ключ хранилища привязаны к исходному пространству, даже
// если пользователь уже перешёл в другое окно или изменил проект.
export function createPort({api,workspace,kind,config,askPassword}){
 const key='stroka.client-tabs.'+kind+':'+workspace;
 const command=(name,...args)=>api[name](workspace,kind,...args);
 return {
  id:()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join(''),
  list:()=>command('ClientList'),
  save:item=>command('ClientSave',item),
  remove:id=>command('ClientDelete',id),
  transfer:(action,id)=>command('ClientTransfer',action,id),
  initialText:(item,tab)=>config.initialText?.(api,item,tab),
  prepare:(item,tab,text,signal)=>config.prepare?.(api,item,tab,text,signal),
  async run(id,operation,tab,signal){
   const response=await config.run(api,workspace,id,operation,tab);
   if(!response?.login||signal?.aborted)return response;
   const password=await askPassword(response.login,signal);
   if(signal?.aborted)return;
   if(password===null)throw Error(t('Подключение отменено'));
   const login={...response.login,password};
   try{return await config.run(api,workspace,id,operation,{...tab,login});}
   finally{login.password='';}
  },
  cancel:operation=>command('ClientCancel',operation),
  restore(){
   try{return JSON.parse(localStorage.getItem(key));}
   catch{return null;}
  },
  remember:session=>localStorage.setItem(key,JSON.stringify(session)),
 };
}
