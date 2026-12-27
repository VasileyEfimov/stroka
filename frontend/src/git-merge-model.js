import {matches} from './git-lines.js';

// Перевод строки входит в сравнение. Так различаем пустой файл, пустую
// строку и последнюю строку без перевода. В textarea всегда используется LF.
const normalize=text=>(text??'').replace(/\r\n?/g,'\n');
const lines=text=>text.match(/[^\n]*\n|[^\n]+$/g)??[];

function changes(base,side,key){
 let start=0,x=base.length,y=side.length;
 while(start<x&&start<y&&base[start]===side[start])start++;
 while(x>start&&y>start&&base[x-1]===side[y-1]){x--;y--;}
 const spans=matches(base,side,start,x,y);
 spans.push({x,y,count:0});
 const result=[];
 let a=start,b=start;
 for(const span of spans){
  if(span.x!==a||span.y!==b)result.push({key,start:a,end:span.x,delta:span.y-b-(span.x-a)});
  a=span.x+span.count;b=span.y+span.count;
 }
 return result;
}

// Сводим две разницы в координатах предка. Если изменения соприкасаются,
// оставляем весь участок на ручной разбор, включая вставки в одну позицию.
function align(base,left,right){
 const edits=changes(base,left,'left').concat(changes(base,right,'right')).sort((a,b)=>a.start-b.start);
 const groups=[];
 for(const edit of edits){
  let group=groups.at(-1);
  if(!group||group.end<edit.start){
   group={start:edit.start,end:edit.end,left:0,right:0};groups.push(group);
  }
  group.end=Math.max(group.end,edit.end);
  group[edit.key]+=edit.delta;
 }
 const part=(rows,start,n)=>({row:start,count:n,text:rows.slice(start,start+n).join('')});
 let l=0,r=0;
 return groups.map(({start,end,left:dl,right:dr})=>{
  const n=end-start;
  const block={base:part(base,start,n),left:part(left,start+l,n+dl),right:part(right,start+r,n+dr)};
  l+=dl;r+=dr;
  return block;
 });
}

function initial(input){
 const base=lines(normalize(input.base)),left=lines(normalize(input.left)),right=lines(normalize(input.right));
 // При удалении файла решение относится ко всему пути, а не только
 // к строкам, которые случайно совпали с оставшейся версией.
 const missing=input.left==null||input.right==null;
 const whole=rows=>({row:0,count:rows.length,text:rows.join('')});
 const groups=missing?[{base:whole(base),left:whole(left),right:whole(right)}]:align(base,left,right);
 const blocks=[],ranges=[];
 let text='',at=0;
 for(const group of groups){
  const {base:old,left:l,right:r}=group;
  text+=base.slice(at,old.row).join('');
  at=old.row+old.count;
  if(!missing&&l.text===r.text){text+=l.text;continue;}
  const side=missing?'conflict':l.text===old.text?'right':r.text===old.text?'left':'conflict';
  blocks.push({...group,side});
  ranges.push({start:text.length,end:text.length+old.text.length,choice:''});
  text+=old.text;
 }
 text+=base.slice(at).join('');
 return {blocks,state:{text,ranges,remove:false}};
}

// Учитываем реальную позицию каретки при вставке одинаковых строк.
function editRange(before,after,caret){
 let a=before.length,b=after.length;
 while(a&&b>caret&&before[a-1]===after[b-1]){a--;b--;}
 let start=0;
 while(start<a&&start<b&&before[start]===after[start])start++;
 return {start,end:a,delta:b-a};
}

// Стандартные маркеры Git позволяют проверить, не правили ли рабочую
// копию до открытия окна. Неизвестный формат требует подтверждения.
function originalDisk(input,blocks,state){
 if(input.disk==null)return true;
 const disk=normalize(input.disk);
 if(input.left==null||input.right==null)return disk===normalize(input.left??input.right);
 const projected={left:'',right:''};
 let part='common';
 for(const line of lines(disk)){
  if(/^<{7,}(?: |\n|$)/.test(line)){part='left';continue;}
  if(part==='left'&&/^\|{7,}(?: |\n|$)/.test(line)){part='base';continue;}
  if((part==='left'||part==='base')&&/^={7,}\n?$/.test(line)){part='right';continue;}
  if(part==='right'&&/^>{7,}(?: |\n|$)/.test(line)){part='common';continue;}
  if(part==='common'||part==='left')projected.left+=line;
  if(part==='common'||part==='right')projected.right+=line;
 }
 return ['left','right'].every(key=>{
  let value='',pos=0;
  for(const [i,block] of blocks.entries()){
   const {start,end}=state.ranges[i];
   value+=state.text.slice(pos,start)+block[block.side==='conflict'?key:block.side].text;
   pos=end;
  }
  value+=state.text.slice(pos);
  return projected[key]===value||projected[key]===value+'\n';
 });
}

export function mergeModel(input){
 const {blocks,state:first}=initial(input);
 const disk=normalize(input.disk);
 let state=first;
 const past=[],future=[];
 const pending=(range,i,side)=>!range.choice&&!range.edited&&blocks[i].side!=='conflict'&&
  (side==='both'||blocks[i].side===side);
 function update(next){
  past.push(state);future.length=0;state=next;
  // Ограничиваем историю и для больших документов, и для частого ввода.
  let size=0;
  for(let i=past.length-1;i>=0;i--){
   size+=past[i].text.length*2+past[i].ranges.length*64;
   if(past.length-i>100||size>16*1024*1024&&i<past.length-1){past.splice(0,i+1);break;}
  }
 }
 // Изменяем только выбранные интервалы. Между ними остаётся именно текст
 // пользователя. Групповая команда создаёт одну запись истории.
 function apply(side,index){
  const {text,ranges}=state;
  let next='',pos=0,delta=0,remove=state.remove,changed=false;
  const result=ranges.map((range,i)=>{
   const {start,end}=range;
   if(index==null?!pending(range,i,side):i!==index)return {...range,start:start+delta,end:end+delta};
   changed=true;
   const block=blocks[i],choice=index==null?block.side:side;
   let value;
   if(choice==='keep')value=text.slice(start,end);
   else if(choice==='both'){
    const a=block.left.text,b=block.right.text;
    value=a+(a&&b&&!a.endsWith('\n')?'\n':'')+b;
   }else value=block[choice].text;
   remove=(choice==='left'||choice==='right')&&input[choice]==null;
   next+=text.slice(pos,start)+value;pos=end;
   delta=next.length-end;
   return {start:next.length-value.length,end:next.length,choice};
  });
  if(changed)update({text:next+text.slice(pos),ranges:result,remove});
 }
 function edit(text,caret=0){
  if(text===state.text)return;
  const {start,end,delta}=editRange(state.text,text,caret);
  const ranges=state.ranges.map(range=>{
   const a=range.start,b=range.end;
   if(b<start||b===start&&a!==b&&state.text[b-1]==='\n')return range;
   if(a>end||a===end&&(start!==end||a!==b&&text[start+delta-1]==='\n'))return {...range,start:a+delta,end:b+delta};
   const from=Math.min(a,start);
   return {...range,start:from,end:Math.max(from,b>=end?b+delta:start),edited:true};
  });
  update({...state,text,ranges,remove:false});
 }
 // Если вместо маркеров в рабочей копии уже есть готовый текст, можно
 // продолжить его правку, не пропуская его через алгоритм слияния.
 function useDisk(){
  update({text:disk,ranges:[],disk:true,remove:false});
 }
 return {
  blocks,diskEdited:!originalDisk(input,blocks,first),get state(){return state;},get dirty(){return state!==first;},
  get canUndo(){return !!past.length;},get canRedo(){return !!future.length;},
  undo(){if(past.length){future.push(state);state=past.pop();}},
  redo(){if(future.length){past.push(state);state=future.pop();}},
  available:side=>state.ranges.some((r,i)=>pending(r,i,side)),
  apply,edit,useDisk,
  get result(){
   if(state.remove)return {remove:true};
   const crlf=(input.disk??input.left??input.right??'').match(/\r?\n/)?.[0]==='\r\n';
   return {result:crlf?state.text.replace(/\n/g,'\r\n'):state.text};
  }
 };
}
