import {t} from './i18n.js';
import {ui} from './ide-zoom.js';
import {commandKey} from './command-key.js';
import './git-merge.css';
import {button,el,splitter} from './git-widgets.js';
import {gitSyntax} from './git-preview.js';
import {mergeModel} from './git-merge-model.js';

const pad=8;
const sideNames={left:t('слева'),right:t('справа'),both:t('с обеих сторон')};
const hasMarkers=text=>/^(?:<{7,}|>{7,}|\|{7,})(?: .*)?\r?$/m.test(text);
function icon(symbol,title,click){
 const node=button(symbol,click,'merge-icon');
 node.dataset.hint=title;node.setAttribute('aria-label',title);
 return node;
}

function pane(side,title,text,path){
 const box=el('section','merge-pane merge-'+side);
 const label=el('div','merge-title',title);label.dataset.hint=title;
 const body=el('div','merge-body'),numbers=el('pre','merge-numbers');
 const strip=el('div','merge-strip'),marks=el('div','merge-marks');
 const editable=side==='result',code=el(editable?'textarea':'pre','merge-text');
 code.setAttribute('aria-label',title);
 if(editable){code.wrap='off';code.spellcheck=false;code.value=text;}
 else{
  code.classList.add('git-preview');
  const html=text.length<=65536?gitSyntax(text,path):null;
  if(html==null)code.textContent=text;else code.innerHTML=html;
  code.tabIndex=0;
 }
 numbers.setAttribute('aria-hidden','true');
 body.append(strip,numbers,code,marks);box.append(label,body);
 let last=0;
 function number(count){
  if(count===last)return;
  numbers.textContent=Array.from({length:count},(_,i)=>i+1).join('\n');
  last=count;
 }
 number(text.split('\n').length);
 function scroll(){
  const transform='translateY('+(-code.scrollTop)+'px)';
  for(const node of [strip,numbers,marks])node.style.transform=transform;
 }
 return {box,code,side,strip,marks,number,scroll};
}

// Строки результата сдвигаются после каждой вставки. Один проход по
// диапазонам и тексту обновляет позиции подсветки и привязки прокрутки.
function layout({ranges,text},blocks){
 let row=0,offset=0;
 function advance(end){
  let newline;
  while(offset<end&&(newline=text.indexOf('\n',offset))!==-1&&newline<end){
   row++;offset=newline+1;
  }
  offset=end;
  return row;
 }
 const result=ranges.map(({start,end},i)=>{
  const at=advance(start),after=advance(end);
  const count=after-at+Number(end>start&&text[end-1]!=='\n');
  return {...blocks[i],result:{row:at,count}};
 });
 return {result,lines:advance(text.length)+1};
}

// Синхронизируем по строкам блоков, а не по проценту высоты документа.
// Для большой вставки другая сторона остаётся у соответствующего разрыва.
function corresponding(rows,source,target,position){
 let a=0,b=0;
 for(const block of rows){
  const from=block[source],to=block[target];
  if(position<from.row)return b+position-a;
  a=from.row+from.count;b=to.row+to.count;
  if(position<a)return to.row+(position-from.row)*to.count/from.count;
 }
 return b+position-a;
}

export function mergeView(popup,{path,input,left,right,save,cancel}){
 const model=mergeModel(input);
 const tools=el('div','merge-tools'),grid=el('div','merge-grid');
 const note=el('div','merge-status'),actions=el('div','git-actions merge-actions');
 const panes=[pane('left',t('Текущая · ')+left+(input.left==null?t(' · удалён'):''),input.left??'',path),
  pane('result',t('Результат'),model.state.text,path),
  pane('right',t('Входящая · ')+right+(input.right==null?t(' · удалён'):''),input.right??'',path)];
 const middle=panes[1],editor=middle.code;
 const first=splitter(grid,panes[0].box,'--merge-left'),last=splitter(grid,panes[2].box,'--merge-right',-1);
 first.setAttribute('aria-label',t('Ширина текущей версии'));last.setAttribute('aria-label',t('Ширина входящей версии'));
 grid.append(panes[0].box,first,middle.box,last,panes[2].box);
 // При дробном масштабе WebKit округляет каждую строку в физических
 // пикселях. Высоту берём из реальной раскладки, включая смену масштаба.
 const ruler=el('pre','merge-ruler','0');
 ruler.setAttribute('aria-hidden','true');
 middle.code.before(ruler);
 let height=21,rows=[],focus=-1;
 function measure(){
  const actual=ui.rect(ruler).height;
  if(!actual||actual===height)return;
  height=actual;
  for(const p of panes)draw(p);
 }
 const observer=new ResizeObserver(measure);
 const positions=new WeakMap();
 function remember(){
  positions.set(model.state,{focus,start:editor.selectionStart,end:editor.selectionEnd,
   panes:panes.map(({code})=>({x:code.scrollLeft,y:code.scrollTop}))});
 }
 function scroll(p,top){
  p.code.scrollTop=Math.max(0,top);p.expected=p.code.scrollTop;p.scroll();
 }
 for(const p of panes){
  p.code.onscroll=()=>{
   p.scroll();
   if(p.expected===p.code.scrollTop)return;
   p.expected=p.code.scrollTop;
   const offset=p.code.clientHeight/2;
   const center=(p.code.scrollTop+offset-pad)/height;
   for(const other of panes)if(other!==p){
    const row=corresponding(rows,p.side,other.side,center);
    scroll(other,p.code.scrollTop===0?0:row*height+pad-offset);
   }
  };
 }
 function jump(index){
  if(!rows[index])return;
  focus=index;
  for(const p of panes){
   const {row}=rows[index][p.side];
   const top=row*height+pad-p.code.clientHeight/3;
   scroll(p,top<height?0:Math.floor(top/height)*height+pad);
  }
  const {start,end}=model.state.ranges[index];
  editor.setSelectionRange(start,end);
 }
 function step(d){
  for(let n=1;n<=rows.length;n++){
   const i=(focus+d*n+rows.length)%rows.length;
   if(!model.state.ranges[i].choice){jump(i);return;}
  }
 }
 const bulk=Object.entries(sideNames).map(([side,name])=>{
  const btn=button(t('Применить все изменения ')+name,()=>apply(side));
  btn.dataset.side=side;btn.dataset.hint=t('Только непротиворечивые изменения ')+name;
  return btn;
 });
 const undo=icon('↶',t('Отменить действие'),()=>history(false)),redo=icon('↷',t('Повторить действие'),()=>history(true));
 const previous=icon('↑',t('Предыдущий нерешённый блок'),()=>step(-1)),next=icon('↓',t('Следующий нерешённый блок'),()=>step(1));
 tools.append(...bulk,undo,redo);
 const accept=button(t('Сохранить и добавить в Git'),()=>{
  if(accept.disabled)return;
  const result=model.result;
  if(model.state.remove)ask(t('Удалить файл и добавить удаление в индекс?'),()=>save(result),t('Удалить'));
  else if(model.diskEdited&&!model.state.disk)ask(t('На диске уже были правки. Заменить их результатом?'),()=>save(result),t('Заменить'));
  else save(result);
 },'git-primary');
 const askBox=el('div','git-actions merge-confirm');askBox.hidden=true;
 function ask(message,yes,label){
  askBox.hidden=false;
  const back=button(t('Продолжить редактирование'),()=>{askBox.hidden=true;editor.focus();});
  askBox.replaceChildren(el('span','',message),back,button(label,()=>{askBox.hidden=true;yes();},'git-danger'));
  back.focus();
 }
 function guard(proceed){
  if(!model.dirty){proceed();return;}
  ask(t('Отбросить несохранённый результат?'),proceed,t('Отбросить'));
 }
 // Рабочая копия может содержать результат предыдущей ручной правки.
 const disk=button(t('Версия с диска'),()=>{
  if(model.dirty)ask(t('Заменить результат текстом с диска?'),useDisk,t('Заменить'));
  else useDisk();
 });
 function useDisk(){remember();model.useDisk();render();editor.focus();}
 disk.dataset.hint=t('Перенести текст рабочей копии в центр для ручной правки. Отмена — Ctrl+Z');
 if(model.diskEdited)disk.textContent=t('Правки на диске');
 disk.hidden=input.disk==null;
 actions.append(previous,next,note,disk,button(t('Отмена'),cancel),accept);
 popup.append(tools,grid,askBox,actions);
 function history(forward){
  if(!(forward?model.canRedo:model.canUndo))return;
  remember();
  if(forward)model.redo();else model.undo();
  const saved=positions.get(model.state);
  render();
  // Присваивание value переносит каретку в конец. При возврате фокуса
  // с кнопки WebKit прокручивал туда все три панели после отмены.
  if(saved){
   focus=saved.focus;
   editor.setSelectionRange(saved.start,saved.end);
  }
  editor.focus({preventScroll:true});
  saved?.panes.forEach(({x,y},i)=>{
   scroll(panes[i],y);panes[i].code.scrollLeft=x;
  });
 }
 function apply(side,index){
  remember();model.apply(side,index);render();
  if(index!=null){focus=index;editor.setSelectionRange(model.state.ranges[index].start,model.state.ranges[index].end);}
 }
 function draw(p){
  const shades=document.createDocumentFragment(),buttons=document.createDocumentFragment();
  for(let i=0;i<rows.length;i++){
   const block=rows[i],range=model.state.ranges[i],side=p.side;
   if(side!=='result'&&block.side!=='conflict'&&block.side!==side)continue;
   const {row,count}=block[side];
   const band=el('div','merge-band');
   band.dataset.kind=range.choice?'done':block.side==='conflict'?'conflict':'change';
   band.style.top=pad+row*height+'px';band.style.height=(count?count*height:3)+'px';
   shades.append(band);
   if(range.choice)continue;
   const group=el('div','merge-buttons');group.style.top=band.style.top;
   group.dataset.block=i;group.dataset.kind=band.dataset.kind;
   const control=(symbol,title,which)=>{
    const b=icon(symbol,title+t(' · строка ')+(row+1),()=>apply(which,i));
    b.dataset.take=which;group.append(b);
   };
   if(side==='result'){
    control(range.edited?'✓':'×',range.edited?t('Принять ручную правку'):t('Оставить текущий результат'),'keep');
    if(block.side==='conflict'&&block.left.text&&block.right.text&&!range.edited)control('⇄',t('Взять обе версии, сначала левую'),'both');
   }else if(!range.edited){
    control(side==='left'?'»':'«',input[side]==null?t('Выбрать удаление файла'):t('Принять ')+sideNames[side],side);
   }
   if(group.childElementCount)buttons.append(group);
  }
  p.strip.replaceChildren(shades);p.marks.replaceChildren(buttons);
 }
 function render(){
  askBox.hidden=true;
  const state=model.state;
  if(editor.value!==state.text){
   const pos=editor.scrollTop,x=editor.scrollLeft;
   editor.value=state.text;scroll(middle,pos);editor.scrollLeft=x;
  }
  editor.readOnly=state.remove;
  const data=layout(state,model.blocks);rows=data.result;
  middle.number(data.lines);
  for(const p of panes)draw(p);
  for(const b of bulk)b.disabled=!model.available(b.dataset.side);
  undo.disabled=!model.canUndo;redo.disabled=!model.canRedo;
  const pending=rows.filter((_,i)=>!state.ranges[i].choice);
  const red=pending.filter(b=>b.side==='conflict').length;
  const markers=hasMarkers(state.text);
  previous.disabled=next.disabled=!pending.length;
  note.textContent=markers?t('Уберите маркеры конфликта'):state.remove?t('Файл будет удалён'):
   pending.length?t('Конфликтов — ')+red+t(' · осталось блоков — ')+pending.length:
   state.disk?t('Рабочая копия · ручная правка'):t('Все блоки разобраны');
  note.classList.toggle('git-conflict-note',!!red||markers||state.remove);
  accept.disabled=!!pending.length||markers;
  accept.textContent=state.remove?t('Удалить файл…'):t('Сохранить и добавить в Git');
  disk.disabled=!!state.disk;
 }
 editor.onbeforeinput=remember;
 editor.oninput=()=>{model.edit(editor.value,editor.selectionEnd);render();};
 tools.onkeydown=grid.onkeydown=e=>{
  if(commandKey(e)&&['KeyZ','KeyY'].includes(e.code)){
   e.preventDefault();history(e.shiftKey||e.code==='KeyY');
  }
 };
 function start(){
  measure();observer.observe(ruler);
  render();
  const conflict=rows.findIndex(b=>b.side==='conflict');
  editor.focus();jump(Math.max(0,conflict));
 }
 return {guard,start,dispose:()=>observer.disconnect()};
}
