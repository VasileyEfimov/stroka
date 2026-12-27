// Список идёт от потомков к предкам. Дорожка хранит хеш следующего
// ожидаемого коммита. Первый родитель продолжает линию, остальные
// начинают ответвления. Две линии сходятся у общего предка.
export function graphRows(entries,filtered=false){
 const lanes=[];
 const free=()=>{
  const i=lanes.indexOf(null);
  return i<0?lanes.length:i;
 };
 return entries.map(entry=>{
  const before=lanes.slice();
  let column=lanes.indexOf(entry.hash);
  if(column<0)column=free();
  lanes[column]=null;
  const links=[];
  if(!filtered)for(const parent of entry.parents||[]){
   let dest=lanes.indexOf(parent);
   if(dest<0){
    dest=links.length?free():column;
    lanes[dest]=parent;
   }
   links.push(dest);
  }
  while(lanes.at(-1)===null)lanes.pop();
  return {column,links,lines:before.map(Boolean),width:Math.max(column+1,lanes.length,before.length)};
 });
}

export function graphIcon(row,head){
 const ns='http://www.w3.org/2000/svg';
 const make=(tag,attrs)=>{
  const e=document.createElementNS(ns,tag);
  for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);
  return e;
 };
 const x=i=>9+12*i,color=i=>'var(--lane-'+(i%6)+')';
 const svg=make('svg',{width:row.width*12+7,height:24,'aria-hidden':'true',class:'log-graph'});
 const line=(i,d)=>svg.append(make('path',{d,fill:'none',stroke:color(i),'stroke-width':1.5}));
 row.lines.forEach((on,i)=>{if(on)line(i,'M'+x(i)+' 0V'+(i===row.column?12:24));});
 for(const dest of row.links)line(dest,'M'+x(row.column)+' 12 C'+x(row.column)+' 19 '+x(dest)+' 17 '+x(dest)+' 24');
 const dot=(r,fill,stroke)=>svg.append(make('circle',{cx:x(row.column),cy:12,r,fill,stroke,'stroke-width':2}));
 if(head)dot(5.5,'var(--editor)','var(--accent)');
 dot(head?1.5:3,color(row.column),color(row.column));
 return svg;
}
