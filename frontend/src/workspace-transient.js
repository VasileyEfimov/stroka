// Только новые каталоги с этими путями в корне. Таймер запрашивает
// свежий снимок, сам по себе он не добавляет строку в дерево.
const names=['.agents','.aws'];
const delay=5*60*1000;

export function transientFolders(refresh){
 const visible=new Set(),pending=new Map();
 function forget(name){
  visible.delete(name);
  const entry=pending.get(name);
  if(entry){
   clearTimeout(entry.timer);
   pending.delete(name);
  }
 }
 function reset(){
  for(const name of names)forget(name);
 }
 function wait(name){
  const entry={deadline:performance.now()+delay};
  pending.set(name,entry);
  function check(){
   if(pending.get(name)!==entry)return;
   const left=entry.deadline-performance.now();
   if(left>0)entry.timer=setTimeout(check,Math.ceil(left));
   else refresh();
  }
  entry.timer=setTimeout(check,delay);
 }
 function filter(value,opening,readAt=-1){
  if(opening)reset();
  const present=new Set();
  const nodes=value.nodes?.filter(node=>{
   const name=node.path;
   if(!node.directory||!names.includes(name))return true;
   present.add(name);
   if(visible.has(name))return true;
   const entry=pending.get(name);
   // Ответ на запрос, начатый до срока, не подтверждает наличие
   // каталога спустя пять минут, даже если пришёл с задержкой.
   if(opening||entry&&readAt>=entry.deadline){
    forget(name);
    visible.add(name);
    return true;
   }
   if(!entry)wait(name);
   return false;
  });
  for(const name of names)if(!present.has(name))forget(name);
  return nodes?.length===value.nodes?.length?value:{...value,nodes};
 }
 return {filter,forget,reset};
}
