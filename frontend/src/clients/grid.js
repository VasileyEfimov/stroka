import {t} from '../i18n.js';
import {button,el} from '../git-widgets.js';

function inspect(node,title,value){
 const dialog=el('dialog','client-value');
 dialog.setAttribute('aria-label',t('Значение ячейки'));
 const field=el('textarea');
 field.readOnly=true;
 field.spellcheck=false;
 field.value=value;
 field.setAttribute('aria-label',title);
 const close=button(t('Закрыть'),()=>dialog.close());
 dialog.append(el('h2','',title),field,close);
 dialog.onclose=()=>dialog.remove();
 node.append(dialog);
 dialog.showModal();
 dialog.onkeydown=event=>event.stopPropagation();
 field.focus();
}

// Таблица ограничивает число ячеек в DOM даже у широкой выборки.
// Листание работает по уже полученному ответу без повторных запросов.
export function grid({columns=[],rows,open,headers,filter=''}){
 const data=rows||[];
 const count=Math.max(1,Math.min(100,Math.floor(2400/Math.max(1,columns.length))));
 const node=el('div','client-grid');
 const tools=el('div','client-page');
 const previous=button('←',()=>move(-1)),next=button('→',()=>move(1));
 previous.setAttribute('aria-label',t('Предыдущая страница'));
 next.setAttribute('aria-label',t('Следующая страница'));
 const range=el('span');
 tools.append(previous,range,next);
 const table=el('table'),head=table.createTHead().insertRow(),body=table.createTBody();
 const cell=(row,tag,value,cls)=>{
  const td=el(tag,cls,value);
  row.append(td);
  return td;
 };
 cell(head,'th','#','client-row-number');
 columns.forEach((column,index)=>{
  const th=cell(head,'th',column);
  headers?.(th,column,index);
 });
 node.tabIndex=0;
 node.append(table);
 let offset=0,visible=data;
 function move(delta){
  offset+=delta*count;
  render();
  node.scrollTop=0;
 }
 function render(){
  const fragment=document.createDocumentFragment();
  for(let i=offset;i<Math.min(offset+count,visible.length);i++){
   const row=visible[i];
   const tr=el('tr');
   cell(tr,'th',i+1,'client-row-number');
   if(open){
    tr.className='client-link';
    tr.onclick=()=>open(row);
   }
   for(let j=0;j<columns.length;j++){
    const value=String(row[j]??'NULL');
    const preview=(value.length>256?value.slice(0,255)+'…':value).replace(/[\r\n\t]/g,' ');
    const td=cell(tr,'td',preview);
    if(open){
     if(j===0)td.replaceChildren(button(preview));
     if(value.length>32)td.dataset.hint=preview;
    }else if(value.length>32||/[\r\n\t]/.test(value)){
     const expand=button(preview,()=>inspect(node,columns[j],value),'client-expand');
     expand.dataset.hint=t('Открыть значение целиком');
     td.replaceChildren(expand);
    }
   }
   fragment.append(tr);
  }
  body.replaceChildren(fragment);
  table.hidden=!visible.length&&!headers;
  tools.hidden=visible.length<=count;
  previous.disabled=!offset;
  next.disabled=offset+count>=visible.length;
  range.textContent=(offset+1)+'–'+Math.min(offset+count,visible.length)+t(' из ')+visible.length;
  empty.hidden=!!visible.length;
  empty.textContent=filter?t('Совпадений нет'):t('Нет строк');
 }
 function search(text){
  filter=text;
  const needle=text.trim().toLowerCase();
  visible=needle?data.filter(row=>row.some(value=>String(value).toLowerCase().includes(needle))):data;
  offset=0;
  render();
  node.scrollTop=0;
 }
 const empty=el('div','client-empty');
 node.append(empty);
 search(filter);
 return {node,tools,search,visible:()=>({columns,rows:visible.slice(offset,offset+count),offset,filter,total:visible.length})};
}
