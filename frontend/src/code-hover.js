import {commandKey} from './command-key.js';
import {ui} from './ide-zoom.js';
import './code-hover.css';

// Берём границы у того же синтаксического анализатора, который раскрасил
// строку. В том числе не принимаем за имена слова внутри строк и комментариев.
const names='.tok-variableName,.tok-variableName2,.tok-propertyName,.tok-typeName,.tok-className,.tok-namespace,.tok-labelName,.tok-macroName';
const identifier=/^#?[$_\p{ID_Start}][$\u200c\u200d\p{ID_Continue}]*$/u;

function isName(token,file){
 const text=token.textContent;
 if(identifier.test(text))return true;
 if(/\.(?:html?|css)$/i.test(file))return /^#?[-_\p{ID_Start}][-\p{ID_Continue}]*$/u.test(text);
 return /\.sql$/i.test(file)&&/^(?:"[^"]+"|`[^`]+`)$/.test(text);
}

// Лексер SQL, Bash и ряда других языков оставляет обычные имена
// текстовыми узлами. Измеряем одно слово только под Ctrl, не размечая
// весь документ дополнительными span и не меняя выделение редактора.
function plainWord(target,file,{x,y}){
 const span=target.closest('span');
 const html=/\.html?$/i.test(file),java=/\.java$/i.test(file);
 if(html){
  if(!span?.matches('.tok-string'))return;
  const attr=span.previousElementSibling?.previousElementSibling;
  if(!attr?.matches('.tok-propertyName')||!/^(?:id|class|for|href)$/i.test(attr.textContent))return;
  if(/^href$/i.test(attr.textContent)&&!/^["']?#/.test(span.textContent))return;
 }else if(span||!java&&!/\.(?:cs|kts?|swift|dart|php|rb|lua|sql|sh|bash)$/i.test(file))return;
 const caret=document.caretPositionFromPoint?.(x,y)||document.caretRangeFromPoint?.(x,y);
 const node=caret?.offsetNode||caret?.startContainer,at=caret?.offset??caret?.startOffset;
 if(node?.nodeType!==Node.TEXT_NODE||!target.contains(node))return;
 const start=Math.max(0,at-256),text=node.data.slice(start,at+256);
 // В Java -> остаётся простым текстом. Отличаем параметры лямбды от case и default.
 if(java&&!node.previousSibling?.matches?.('.tok-definition')&&node.previousSibling?.textContent!==')')return;
 const words=java?/->/g:html?/[-_\p{ID_Start}][-\p{ID_Continue}]*/gu:/[_\p{ID_Start}][\p{ID_Continue}]*/gu;
 for(const match of text.matchAll(words)){
  const from=start+match.index,to=from+match[0].length;
  if(from>at)break;
  if(to<at)continue;
  const range=document.createRange();
  range.setStart(node,from);range.setEnd(node,to);
  for(const rect of range.getClientRects()){
   if(ui.px(x)>=ui.rectPx(rect.left)&&ui.px(x)<ui.rectPx(rect.right)&&
      ui.px(y)>=ui.rectPx(rect.top)&&ui.px(y)<ui.rectPx(rect.bottom))return rect;
  }
 }
}

export function setupCodeHover({pane,filename}){
 let point,token,row,word;
 const observer=new MutationObserver(()=>update());
 function clear(){
  if(row){observer.disconnect();row=null;}
  if(!token&&!word)return;
  token?.classList.remove('code-hover-link');
  pane.classList.remove('code-hover-pointer','code-hover-word');
  token=word=null;
 }
 function reset(){point=null;clear();}

 function hit(file){
  const locate=target=>{
   const nextRow=target?.closest('.se-document .se-row');
   if(!nextRow&&!target?.closest('#highlight-content'))return {};
   const name=target.closest(names);
   return {nextRow,name,rect:!name&&plainWord(target,file,point)};
  };
  const underMouse=()=>document.elementFromPoint?.(point.x,point.y);
  const target=underMouse()||point.target;
  if(!pane.contains(target))return {};
  if(target.id!=='editor')return locate(target);
  // В резервном режиме видимый текст лежит под прозрачным textarea.
  // Меняем только порядок попадания на время синхронного измерения.
  pane.classList.add('code-hover-probe');
  try{return locate(underMouse());}
  finally{pane.classList.remove('code-hover-probe');}
 }
 function update(){
  const file=point&&filename();
  if(!file){clear();return;}
  const {nextRow,name,rect}=hit(file);
  if(row===nextRow&&token&&token===name)return;
  if(row===nextRow&&word&&rect&&word.left===rect.left&&word.bottom===rect.bottom&&word.width===rect.width)return;
  clear();
  if(nextRow){
   // Worker может заменить текстовые узлы уже после остановки мыши.
   // Следим только за видимой строкой под указателем, пока зажат Ctrl.
   row=nextRow;
   observer.observe(row,{childList:true});
  }
  if(rect){
   word=rect;
   const area=ui.rect(pane);
   pane.style.setProperty('--word-left',(ui.rectPx(rect.left)-area.left)+'px');
   pane.style.setProperty('--word-top',(ui.rectPx(rect.bottom)-area.top-1)+'px');
   pane.style.setProperty('--word-width',ui.rectPx(rect.width)+'px');
   pane.classList.add('code-hover-pointer','code-hover-word');
   return;
  }
  if(!name||!isName(name,file))return;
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
