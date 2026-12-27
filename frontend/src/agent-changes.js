import {gitLines,lineDiff} from './git-lines.js';
import {patchRows} from './git-preview.js';

// Карточка и подытог показывают только изменённые строки. Тип строки
// определяем до фильтрации, чтобы не спутать заголовки --- и +++ с кодом.
export function editRows(file){
 if(file.rows)return file.rows;
 const {path,action,patch='',before='',after=''}=file;
 const rows=[];
 function push(text,prefix){
  rows.push({line:prefix+text,path,prefix,kind:prefix==='+'?'added':'deleted'});
 }
 if(action==='compare'){
  const a=gitLines(before),b=gitLines(after);
  for(const {x,y,removed,added} of lineDiff(before,after,a).changes){
   for(let i=0;i<removed;i++)push(a[x+i],'-');
   for(let i=0;i<added;i++)push(b[y+i],'+');
  }
 }else if(action==='add'||action==='delete'){
  for(const line of gitLines(patch))push(line,action==='add'?'+':'-');
 }else if(patch){
  for(const row of patchRows(patch.replace(/\r\n?/g,'\n'),path)){
   if(row.kind==='added'||row.kind==='deleted')rows.push(row);
  }
 }
 file.rows=rows;
 return rows;
}

// В Map уже лежит последняя редакция каждого вызова. Сводим успешные
// правки по полному пути в пределах ответа. Два уведомления об одном
// вызове не дают две копии строк. Не обращаемся к Git и рабочей копии.
export function changedFiles(item){
 const groups=new Map();
 for(const op of item.ops.values()){
  if(op.state!=='completed'||op.exitCode)continue;
  for(const file of op.files||[]){
   if(!file.path)continue;
   if(!groups.has(file.path))groups.set(file.path,[]);
   groups.get(file.path).push(file);
  }
 }
 const files=[];
 for(const [path,edits] of groups){
  // Для цепочки полных версий ACP исключаем промежуточный набор.
  // Если версии не стыкуются или есть только патчи, сохраняем порядок
  // отдельных правок. Счётчики относятся ровно к раскрываемым строкам.
  const chain=edits.length>1&&edits.every((edit,i)=>edit.action==='compare'&&
   (!i||(edit.before||'')===(edits[i-1].after||'')));
  const sources=chain?[{path,action:'compare',before:edits[0].before,after:edits.at(-1).after}]:edits;
  const rows=sources.flatMap(editRows);
  const added=rows.filter(row=>row.kind==='added').length;
  const missing=sources.some(edit=>edit.action==='large'||!edit.rows.length&&!['add','delete','compare'].includes(edit.action));
  files.push({path,name:path.split(/[\\/]/).pop()||path,rows,added,deleted:rows.length-added,missing});
 }
 return files;
}
