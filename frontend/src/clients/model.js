// Вкладка Redis может содержать несколько команд. Не восстанавливаем
// фрагменты такого черновика после удаления строки с авторизацией.
export function redisAuthorization(text){
 return /^[ \t]*["']?(?:auth["']?|hello["']?[ \t]+(?:["']?\d+["']?[ \t]+)?["']?auth["']?|acl[ \t]+setuser|config[ \t]+set[ \t]+(?:requirepass|masterauth))[ \t]+/im.test(text);
}

function draft(connection,text){
 return connection?.engine==='redis'&&redisAuthorization(text)?'':text;
}

// В сеанс попадают только привязки вкладок и черновики. Параметры входа,
// ответы, ошибки и текущие операции остаются за пределами снимка.
export function snapshot({tabs,active,connections=[]}){
 return {
  active:active?.id,
  tabs:tabs.map(({id,connectionID,kind,text,schema,table})=>({
   id,connectionID,kind,text:draft(connections.find(c=>c.id===connectionID),text),schema,table,
  })),
 };
}

export function restore(connections,kinds,session){
 const ids=new Set(),tabs=[];
 for(const item of Array.isArray(session?.tabs)?session.tabs:[]){
  const connection=connections.find(c=>c.id===item?.connectionID);
  if(!kinds.includes(item?.kind)||!connection)continue;
  const {id,connectionID,kind,text,schema,table}=item;
  if(!id||ids.has(id)||![id,text,schema,table].every(value=>typeof value==='string'))continue;
  ids.add(id);
  tabs.push({id,connectionID,kind,text:draft(connection,text),schema,table});
 }
 return {tabs,active:tabs.find(tab=>tab.id===session?.active)??tabs[0]};
}

export function newTab(id,connectionID,kind,{schema='',table='',text=''}={}){
 return {id,connectionID,kind,schema,table,text};
}

// Имя подключения не идентифицирует запрос. После повтора, закрытия
// вкладки или смены пространства результат старой операции уже не нужен.
export function owns(state,tab,operation){
 return !state.closed&&tab.busy===operation&&state.tabs.includes(tab);
}
