// Общие префиксы объединяются только внутри одного корня (Unix, диск или UNC).
// Текст путей вставляется через textContent, поэтому имя файла не становится HTML.
export function pathTree(tabs, directories=[]) {
 const roots=new Map();
 function add(path,tab) {
  const normalized=path.replace(/\\/g,'/');
  const match=normalized.match(/^(\/\/[^/]+\/[^/]+|[A-Za-z]:|\/)/);
  const root=match?.[0]||'.';
  const parts=normalized.slice(match?.[0].length||0).split('/').filter(Boolean);
  if(!roots.has(root)) roots.set(root,{name:root,path:root,children:new Map()});
  let node=roots.get(root), current=root==='/'?'':root;
  parts.forEach((part,index)=>{
   current+='/'+part;
   if(!node.children.has(part)) node.children.set(part,{name:part,path:current,children:new Map()});
   node=node.children.get(part);
   if(tab && index===parts.length-1) node.tab=tab;
  });
 }
 directories.forEach(path=>add(path));
 tabs.filter(tab=>tab.path).forEach(tab=>add(tab.path,tab));
 return [...roots.values()];
}
export function parentPath(path) {
 const normalized=path.replace(/\\/g,'/');
 const index=normalized.lastIndexOf('/');
 return index===0?'/':index<0?'':normalized.slice(0,index);
}
