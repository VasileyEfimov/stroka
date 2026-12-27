import {matches,preceding} from './git-lines.js';

// В окне HEAD вставка занимает пустую строку, удаление сохраняет свой
// номер. Соседние блоки попадают в те же девять позиций, даже если между
// ними удалены или вставлены тысячи строк.
export function contextRows(changes,index){
 const block=preceding(changes,index,'at');
 if(!block||index>=block.at+Math.max(block.added,1))return [];
 const offset=index-block.at;
 const shift=block.added&&offset>=block.gap?Math.max(0,block.removed-block.added):0;
 const center=block.row+offset+shift,rows=[];
 for(let pos=Math.max(0,center-4);pos<=center+4;pos++){
  const h=preceding(changes,pos,'row');
  let old=pos,current=null,kind='';
  if(h){
   const offset=pos-h.row,length=Math.max(h.added,h.removed);
   if(offset>=length)old=h.x+h.removed+offset-length;
   else{
    const extra=h.added-h.removed;
    old=h.x+offset;
    if(offset>=h.gap&&offset<h.gap+Math.abs(extra)){
     if(extra>0){old=null;kind='added';}
     else kind='deleted';
    }else{
     current=h.y+offset;kind='modified';
     if(offset>=h.gap){
      old-=Math.max(0,extra);current-=Math.max(0,-extra);
     }
    }
   }
  }
  const row={old,current,kind,focus:pos===center};
  // Считаем хвост именно этого удаления, не разворачивая его в DOM
  // и не захватывая замены ниже разрыва в смешанном блоке.
  if(pos===center+4&&kind==='deleted'){
   row.moreDeleted=h.row+h.gap+h.removed-h.added-pos-1;
  }
  rows.push(row);
 }
 return rows;
}

// Сначала сопоставляем слова. Иначе случайная общая буква разобьёт
// заменённую фразу на множество ложных вставок и удалений.
const tokens=text=>text.match(/[\p{L}\p{M}\p{N}_]+|\s+|./gu)||[];
const segmenter=typeof Intl.Segmenter==='function'?new Intl.Segmenter(undefined,{granularity:'grapheme'}):null;
const symbols=text=>segmenter?Array.from(segmenter.segment(text),part=>part.segment):Array.from(text);
function compare(a,b,emit){
 let x=0,y=0,endA=a.length,endB=b.length;
 while(x<endA&&y<endB&&a[x]===b[y]){x++;y++;}
 while(x<endA&&y<endB&&a[endA-1]===b[endB-1]){endA--;endB--;}
 emit(a.slice(0,x).join(''),'');
 // Время подбора совпадений ограничено даже у полностью разных строк.
 const spans=matches(a,b,x,endA,endB,64);
 spans.push({x:endA,y:endB,count:a.length-endA});
 for(const span of spans){
  const before=a.slice(x,span.x).join(''),after=b.slice(y,span.y).join('');
  if(before||after)emit(before||after,before?after?'modified':'deleted':'added',after);
  x=span.x+span.count;y=span.y+span.count;
  emit(a.slice(span.x,x).join(''),'');
 }
}

export function inlineChanges(before,after){
 const parts=[];
 function append(text,kind){
  if(!text)return;
  const last=parts.at(-1);
  if(kind==='modified'&&last?.kind===''&&/^\s+$/.test(last.text)&&parts.at(-2)?.kind===kind){
   parts.pop();parts.at(-1).text+=last.text+text;return;
  }
  if(last?.kind===kind)last.text+=text;
  else parts.push({text,kind});
 }
 compare(tokens(before),tokens(after),(text,kind,next)=>{
  if(kind!=='modified'){append(text,kind);return;}
  // При чистой вставке или удалении внутри идентификатора выделяем
  // только изменённые символы. Замену показываем по прежнему тексту.
  const chars=[];
  compare(symbols(text),symbols(next),(s,k)=>{if(s)chars.push({text:s,kind:k});});
  if(chars.some(p=>p.kind==='modified')||
   chars.some(p=>p.kind==='deleted')&&chars.some(p=>p.kind==='added'))append(text,'modified');
  else for(const part of chars)append(part.text,part.kind);
 });
 return parts;
}

// Возвращаем одну обычную правку редактора. Исходная строка берётся
// полностью, в том числе за пределами обрезанной подсказки. В буфере
// редактора переводы строк нормализованы в LF.
export function revertLine(base,text,original,changes,index){
 const row=contextRows(changes,index).find(r=>r.focus);
 if(!row||!original)return null;
 const block=preceding(changes,index,'at');
 const deleted=row.kind==='deleted',final=/[\r\n]$/.test(base);
 const tail=deleted&&block.x+block.removed===original.length;
 let start=0;
 if(tail)start=text.length;
 else for(let i=0;i<index;i++){
  const next=text.indexOf('\n',start);
  if(next<0)return null;
  start=next+1;
 }
 let end=start,value='';
 if(deleted){
  // При удалении в конце метка висит на предыдущей строке. Её текст
  // оставляем целиком и возвращаем недостающий разделитель, если нужно.
  if(tail&&text&&!text.endsWith('\n'))value+='\n';
  value+=original.slice(row.old,row.old+block.removed).join('\n');
  if(!tail||final)value+='\n';
 }else{
  const next=text.indexOf('\n',start);
  end=next===-1?text.length:next+1;
  if(row.kind==='added'){
   // Убираем разделитель перед единственной вставкой в конец файла
   // без завершающего LF. У соседних вставок сохраняем их собственный LF.
   if(end===text.length&&start>0&&!final&&original.length&&index===block.y+block.gap)start--;
  }else{
   value=original[row.old];
   const last=end===text.length&&row.old===original.length-1;
   if(last?final:next!==-1)value+='\n';
  }
 }
 return {start,end,text:value,selectionStart:start,selectionEnd:start};
}
