// Храним пути, а не элементы DOM. Виртуальное дерево монтирует только
// несколько десятков строк. Полный порядок нужен лишь при выборе диапазона.
export function fileSelection(){
 let anchor='',paths=new Set();
 return {
  get paths(){return paths;},
  single(path){
   anchor=path;
   paths=new Set(path?[path]:[]);
  },
  trim(available){
   for(const path of paths)if(!available(path))paths.delete(path);
   if(!available(anchor))anchor='';
  },
  change(path,range,add,visible,order){
   if(range&&anchor&&visible(anchor)){
    const next=add?new Set(paths):new Set();
    let started=false;
    for(const entry of order){
     const edge=entry===anchor||entry===path;
     if((started||edge)&&visible(entry))next.add(entry);
     if(edge&&(started||anchor===path))break;
     if(edge)started=true;
    }
    paths=next;
   }else{
    anchor=path;
    if(!add)paths.clear();
    if(!range&&paths.has(path))paths.delete(path);
    else paths.add(path);
   }
  },
 };
}
