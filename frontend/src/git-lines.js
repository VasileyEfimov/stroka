// Последний перевод строки принадлежит предыдущей строке. Пустая позиция
// каретки после него не считается новой строкой Git.
export function gitLines(text){
 if(!text)return [];
 const result=text.replace(/\r\n?/g,'\n').split('\n');
 if(result.at(-1)==='')result.pop();
 return result;
}

// Алгоритм Майерса. Для каждой диагонали храним дальнюю точку и цепочку
// совпавших отрезков. Вставка не должна окрашивать все строки после неё.
export function matches(a,b,start,endA,endB,limit=512){
 if(start===endA||start===endB)return [];
 const reach=new Map([[1,{x:start,match:null}]]);
 for(let d=0;d<=limit;d++){
  for(let k=-d;k<=d;k+=2){
   const left=reach.get(k-1),above=reach.get(k+1);
   const insert=k===-d||k!==d&&left.x<above.x;
   const prev=insert?above:left;
   let x=prev.x+(insert?0:1),y=x-k,match=prev.match;
   const from=x;
   while(x<endA&&y<endB&&a[x]===b[y]){x++;y++;}
   if(x>from)match={x:from,y:from-k,count:x-from,prev:match};
   if(x>=endA&&y>=endB){
    const result=[];
    for(;match;match=match.prev)result.push(match);
    return result.reverse();
   }
   reach.set(k,{x,match});
  }
 }
 // Для массовой замены ограничиваем расход памяти и время на вводе.
 // Сопоставляем оставшиеся одинаковые строки по порядку за линейное время.
 const positions=new Map(),result=[];
 for(let x=endA-1;x>=start;x--){
  if(!positions.has(a[x]))positions.set(a[x],[]);
  positions.get(a[x]).push(x);
 }
 let next=start;
 for(let y=start;y<endB;y++){
  const xs=positions.get(b[y]);
  while(xs?.length&&xs.at(-1)<next)xs.pop();
  if(!xs?.length)continue;
  const x=xs.pop();result.push({x,y,count:1});next=x+1;
 }
 return result;
}

export function lineChanges(base,text){return lineDiff(base,text).marks;}

// Если рядом с заменой есть вставка или удаление, ищем позицию разрыва
// по сходству краёв строк. При каждом сдвиге меняется только одна пара.
// При равенстве сохраняем прежний порядок. Для больших блоков ограничиваем
// объём работы. Детальный разбор фраз выполняется только при наведении.
function gapPosition(a,b,x,y,removed,added){
 const length=Math.min(removed,added),extra=Math.abs(removed-added);
 if(!extra||!length||length>64)return length;
 function similarity(left,right){
  const l=left.slice(0,96).trimStart(),r=right.slice(0,96).trimStart();
  const n=Math.min(l.length,r.length);
  let start=0,end=0;
  while(start<n&&l[start]===r[start])start++;
  while(end<n-start&&l.at(-1-end)===r.at(-1-end))end++;
  return (start+end)/(Math.max(l.length,r.length)||1);
 }
 let gain=0,best=0,gap=length;
 for(let i=length-1;i>=0;i--){
  const before=a[x+i],after=b[y+i];
  gain+=similarity(removed>added?a[x+i+extra]:before,added>removed?b[y+i+extra]:after)-similarity(before,after);
  if(gain>best){best=gain;gap=i;}
 }
 return gap;
}

// Координаты в обоих текстах нужны также для авторов и просмотра прежних строк.
// Храним только изменённые блоки, без дополнительной копии каждой строки.
export function lineDiff(base,text,original){
 const marks=[],changes=[];
 if(base==null||base===text)return {marks,changes};
 const a=original??gitLines(base),b=gitLines(text);
 let x=0,y=0,endA=a.length,endB=b.length;
 while(x<endA&&y<endB&&a[x]===b[y]){x++;y++;}
 while(x<endA&&y<endB&&a[endA-1]===b[endB-1]){endA--;endB--;}
 if(x===a.length&&y===b.length&&x&&/[\n\r]$/.test(base)!==/[\n\r]$/.test(text)){
  marks[x-1]='modified';
  changes.push({x:x-1,y:y-1,removed:1,added:1,at:x-1,row:x-1,gap:1});
 }
 const common=matches(a,b,x,endA,endB);
 common.push({x:endA,y:endB,count:0});
 let gaps=0;
 for(const span of common){
  const removed=span.x-x,added=span.y-y;
  const gap=gapPosition(a,b,x,y,removed,added);
  for(let i=0;i<added;i++)marks[y+i]=i>=gap&&i<gap+added-removed?'added':'modified';
  // У удалённого блока своего номера уже нет. Помечаем следующий,
  // а в конце файла — последний оставшийся номер.
  const at=added?y:Math.max(0,Math.min(y,b.length-1));
  if(removed&&!added)marks[at]='deleted';
  // В подсказке у каждой удалённой строки своя позиция. Индекс блока
  // в совмещённом виде позволяет найти соседей без развёртки всего файла.
  if(removed||added)changes.push({x,y,removed,added,at,row:y+gaps,gap});
  gaps+=Math.max(0,removed-added);
  x=span.x+span.count;y=span.y+span.count;
 }
 return {marks,changes};
}

// Двоичный поиск последнего отрезка, начавшегося до указанной строки.
export function preceding(list,number,key){
 let lo=0,hi=list.length;
 while(lo<hi){
  const mid=(lo+hi)>>1;
  if(list[mid][key]<=number)lo=mid+1;else hi=mid;
 }
 return list[lo-1];
}

export function originalLine(changes,i){
 const range=preceding(changes,i,'y');
 if(!range)return i;
 if(i<range.y+range.added)return null;
 return range.x+range.removed+i-range.y-range.added;
}
