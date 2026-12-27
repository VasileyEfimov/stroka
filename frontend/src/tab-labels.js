import {parentPath} from './navigation.js';
import {belongs} from './workspace.js';

// Держим в видимой части первое различие. Если граница среза скрыла
// различия других имён, расширяем фрагмент до уникальности всех подписей.
function shortFolders(folders){
 if(!folders.length)return [];
 const letters=folders.map(name=>Array.from(name));
 let difference=0,suffix=0;
 if(letters.length>1){
  while(letters[0][difference]&&letters.every(name=>name[difference]===letters[0][difference]))difference++;
  while(letters.every(name=>name.length>difference+suffix&&name.at(-1-suffix)===letters[0].at(-1-suffix)))suffix++;
 }
 for(let width=12;;width+=4){
  const labels=letters.map(name=>{
   if(name.length<=width+2)return name.join('');
   // Убираем общие края, чтобы не разрезать различающийся фрагмент.
   const middle=name.slice(difference,name.length-suffix);
   if(middle.length&&middle.length<=width-2){
    return (difference?'..':'')+middle.join('')+(suffix?'..':'');
   }
   if(difference>=name.length-width)return '..'+name.slice(-width).join('');
   if(difference<width-2)return name.slice(0,width).join('')+'..';
   return '..'+name.slice(difference,difference+width-2).join('')+'..';
  });
  if(new Set(labels).size===folders.length)return labels;
 }
}

// Сравниваем только одноимённые открытые вкладки. Общие промежуточные
// каталоги пропускаем. У трёх и более путей может совпасть и первый
// различающийся уровень, тогда уточняем только оставшуюся группу.
function distinguish(group,depth){
 if(group.length<2)return;
 while(group[0].folders[depth]&&group.every(item=>item.folders[depth]===group[0].folders[depth]))depth++;
 const branches=new Map();
 for(const item of group){
  const folder=item.folders[depth];
  if(!folder)continue;
  if(!branches.has(folder))branches.set(folder,[]);
  branches.get(folder).push(item);
 }
 const labels=shortFolders([...branches.keys()]);
 let i=0;
 for(const items of branches.values()){
  const label=labels[i++];
  for(const item of items)item.prefix+=label+'/';
  distinguish(items,depth+1);
 }
}

export function tabLabels(root,tabs){
 const groups=new Map();
 const labels=tabs.map(({path})=>{
  const name=path.split(/[\\/]/).pop();
  const item={path,name,inSpace:belongs(root,path),prefix:''};
  if(name){
   if(!groups.has(name))groups.set(name,[]);
   groups.get(name).push(item);
  }
  return item;
 });
 const offset=root.replace(/[\\/]$/,'').length+1;
 for(const group of groups.values()){
  if(group.length<2)continue;
  const byTop=new Map();
  for(const item of group){
   const parent=parentPath(item.path);
   item.folders=item.inSpace?parent.slice(offset).split('/'):[parent.split('/').pop()];
   const first=item.folders[0]||'.';
   item.prefix=first+'/';
   if(!byTop.has(first))byTop.set(first,[]);
   byTop.get(first).push(item);
  }
  for(const items of byTop.values())distinguish(items,1);
 }
 return labels;
}
