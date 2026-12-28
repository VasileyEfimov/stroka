import {commandKey} from './command-key.js';
import './code-hover.css';

// Берём границы у того же синтаксического анализатора, который раскрасил
// строку. В том числе не принимаем за имена слова внутри строк и комментариев.
const names='.tok-variableName,.tok-variableName2,.tok-propertyName,.tok-typeName,.tok-className,.tok-namespace,.tok-labelName';
const identifier=/^#?[$_\p{ID_Start}][$\u200c\u200d\p{ID_Continue}]*$/u;

export function setupCodeHover({pane,enabled}){
 let point,token,row;
 const observer=new MutationObserver(()=>update());
 function clear(){
  if(row){observer.disconnect();row=null;}
  if(!token)return;
  token.classList.remove('code-hover-link');
  pane.classList.remove('code-hover-pointer');
  token=null;
 }
 function reset(){point=null;clear();}

 function hit(){
  const underMouse=()=>document.elementFromPoint?.(point.x,point.y);
  const target=underMouse()||point.target;
  if(!pane.contains(target))return;
  if(target.id!=='editor')return target;
  // В резервном режиме видимый текст лежит под прозрачным textarea.
  // Меняем только порядок попадания на время синхронного измерения.
  pane.classList.add('code-hover-probe');
  try{return underMouse();}
  finally{pane.classList.remove('code-hover-probe');}
 }
 function update(){
  if(!point||!enabled()){clear();return;}
  const target=hit();
  const nextRow=target?.closest('.se-document .se-row');
  const name=nextRow||target?.closest('#highlight-content')?target.closest(names):null;
  if(row===nextRow&&token===name)return;
  clear();
  if(nextRow){
   // Worker может заменить текстовые узлы уже после остановки мыши.
   // Следим только за видимой строкой под указателем, пока зажат Ctrl.
   row=nextRow;
   observer.observe(row,{childList:true});
  }
  if(!name||!identifier.test(name.textContent))return;
  token=name;
  // Класс охватывает всё имя, в том числе вложенные метки поиска.
  // Не меняем текст, выделение и положение каретки.
  token.classList.add('code-hover-link');
  pane.classList.add('code-hover-pointer');
 }
 function modified(event){return !event.shiftKey&&commandKey(event);}
 pane.addEventListener('pointermove',event=>{
  if(event.buttons||!event.target.closest('.se-document,#editor')){reset();return;}
  point={x:event.clientX,y:event.clientY,target:event.target};
  if(modified(event))update();else clear();
 });
 function key(event){
  if(!point||event.repeat||!['Control','Meta','Alt','Shift'].includes(event.key))return;
  // При отпускании сбрасываем ссылку независимо от состояния остальных клавиш.
  if(event.type==='keyup'&&(event.key==='Control'||event.key==='Meta')){clear();return;}
  if(modified(event))update();else clear();
 }
 document.addEventListener('keydown',key,true);
 document.addEventListener('keyup',key,true);
 for(const event of ['pointerleave','pointercancel','beforeinput','focusout'])pane.addEventListener(event,reset);
 pane.addEventListener('scroll',reset,true);
 window.addEventListener('blur',reset);
 window.addEventListener('resize',reset);
 return {reset};
}
