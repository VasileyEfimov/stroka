import {gitLines,lineDiff} from './git-lines.js';
import {revertLine} from './git-context.js';

// Базовый текст HEAD приходит один раз на версию Git. После серии правок
// сопоставляем строки без блокировки курсора и интерфейса приложения.
let base=null,original;
self.onmessage=({data})=>{
 if(data.base!==undefined){base=data.base;original=null;}
 if(data.context!==undefined){
  if(!original)return;
  const {context,from,id}=data;
  self.postMessage({context,from,id,lines:original.slice(from,from+9).map(s=>s.slice(0,2048))});
  return;
 }
 // Один раз разбираем HEAD и используем те же строки для всплывающего окна.
 if(base!==data.text)original??=gitLines(base);
 const result=lineDiff(base,data.text,original);
 if(data.revert!==undefined){
  // Пересчитываем по снимку на момент команды. Метка на экране может
  // быть предварительной, пока после ввода ещё не сработал таймер.
  const edit=revertLine(base,data.text,original,result.changes,data.revert);
  if(edit){self.postMessage({id:data.id,edit});return;}
 }
 self.postMessage({id:data.id,...result});
};
