import {t} from './i18n.js';
import {contextMenu} from './tree-appearance.js';

// Правый щелчок не обязан сдвигать каретку. Считаем смещение UTF-16
// от начала видимой строки, в простом редакторе — от начала подсветки.
function atPointer(pane,event){
 const {clientX:x,clientY:y}=event;
 const probe=event.target.id==='editor';
 if(probe)pane.classList.add('code-hover-probe');
 try{
  const caret=document.caretPositionFromPoint?.(x,y)||document.caretRangeFromPoint?.(x,y);
  const node=caret?.offsetNode||caret?.startContainer;
  const row=node?.parentElement?.closest('.se-row,#highlight-content');
  if(!row||!pane.contains(row)||node.parentElement.closest('.tok-string,.tok-comment,.tok-keyword'))return;
  const range=document.createRange();
  range.setStart(row,0);
  range.setEnd(node,caret.offset??caret.startOffset);
  return (row.line?.from??0)+range.toString().length;
 }finally{
  if(probe)pane.classList.remove('code-hover-probe');
 }
}

export function setupCodeContext({pane,enabled,active,position,navigate,editActions}){
 pane.addEventListener('contextmenu',event=>{
  if(event.defaultPrevented||!enabled(event))return;
  const tab=active(),source=tab.text;
  const offset=event.clientX||event.clientY?atPointer(pane,event):position().start;
  if(offset==null)return;
  const start=Math.max(0,offset-256);
  const text=source.slice(start,offset+256);
  for(const match of text.matchAll(/#?[$_\p{ID_Start}][$\u200c\u200d\p{ID_Continue}]*/gu)){
   const from=start+match.index;
   if(from>offset)break;
   if(from+match[0].length<offset)continue;
   const go=name=>()=>{
    if(active()===tab&&tab.text===source)navigate(name,from,match[0]);
   };
   const menu=contextMenu(event,[
    [t('Найти использования'),go('codeUsages')],
    [t('Перейти к объявлению'),go('codeDefinition')],
    [t('Найти реализации'),go('codeImplementation')],
    ...editActions(),
   ]);
   menu.firstChild.focus({preventScroll:true});
   return;
  }
 });
}
