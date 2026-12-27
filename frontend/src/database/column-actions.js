import {t} from '../i18n.js';
import {button,el} from '../git-widgets.js';
import {option} from '../clients/form.js';
import {scalarType,simpleSelect} from './select.js';

function filterDialog(column,type,current,apply){
 const dialog=el('dialog','client-dialog db-filter-dialog'),form=el('form');
 const field=el('input'),operator=el('select');
 operator.setAttribute('aria-label',t('Условие фильтра'));
 field.setAttribute('aria-label',t('Значение фильтра'));
 field.autocomplete='off';
 const choices=['=','<>','>','>=','<','<='];
 if(type==='text')choices.push('LIKE');
 choices.push('IS NULL','IS NOT NULL');
 for(const op of choices)option(operator,op,op);
 operator.value=current?.op==='!='?'<>':current?.op||'=';
 field.value=current?.value??'';
 operator.onchange=()=>{
  field.disabled=operator.value.startsWith('IS ');
  field.placeholder=operator.value==='LIKE'?t('Шаблон, например %текст%'):t('Значение');
 };
 operator.onchange();
 const actions=el('div','client-dialog-actions');
 const clear=button(t('Снять фильтр'),()=>{dialog.close();apply('','');});
 clear.disabled=!current;
 const cancel=button(t('Отмена'),()=>dialog.close());
 const ok=button(t('Применить'),null,'primary');
 ok.type='submit';
 actions.append(clear,cancel,ok);
 const error=el('div','client-form-error');
 form.append(el('h2','',t('Фильтр · ')+column),operator,field,error,actions);
 form.onsubmit=event=>{
  event.preventDefault();
  try{apply(operator.value,field.value);dialog.close();}
  catch(cause){error.textContent=cause.message;}
 };
 dialog.append(form);
 dialog.onclose=()=>dialog.remove();
 document.body.append(dialog);
 dialog.showModal();
 if(field.disabled)operator.focus();
 else{field.focus();field.select();}
}

export function columnActions({connection,tab,client,result}){
 const query=simpleSelect(connection.engine,tab.executed);
 if(!query)return;
 return (th,column,index)=>{
  const type=scalarType(connection.engine,result.columnTypes?.[index]);
  if(!type||!column||result.columns.indexOf(column)!==result.columns.lastIndexOf(column))return;
  const filters=query.filters.filter(f=>f.column===column);
  const direction=column===query.column?query.order:'';
  const send=sql=>{
   if(tab.executed===tab.text&&tab.result===result)client.run(tab,sql,true);
  };
  th.classList.add('db-header');
  th.replaceChildren(el('span','',column));
  const sort=button(direction==='ASC'?'↑':direction==='DESC'?'↓':'↕',()=>send(query.sort(column)),'db-sort');
  sort.dataset.hint=direction==='DESC'?t('Убрать сортировку'):direction?t('По убыванию'):t('По возрастанию');
  sort.setAttribute('aria-label',t('Сортировка · ')+column);
  if(direction){
   sort.classList.add('applied');
   th.setAttribute('aria-sort',direction==='ASC'?'ascending':'descending');
  }
  th.append(sort);
  if(filters.length>1)return;
  const filter=button('',()=>filterDialog(column,type,filters[0],
   (op,value)=>send(query.filter(column,op,value,type))),'db-filter');
  filter.dataset.hint=filters[0]?.sql||t('Фильтр по столбцу');
  filter.setAttribute('aria-label',t('Фильтр · ')+column);
  filter.classList.toggle('applied',!!filters.length);
  th.append(filter);
 };
}
