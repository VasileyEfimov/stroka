import {t} from '../i18n.js';
import {commandKey} from '../command-key.js';
import {highlightCode} from '../code-highlight.js';
import {el} from '../git-widgets.js';

export function queryEditor({client,tab,connection,dirty}){
 const compact=tab.kind==='table';
 const node=el('div',compact?'db-editor db-table-editor':'db-editor');
 const overlay=el('pre','db-source');
 const input=el('textarea');
 const language=({mongo:'JSON',scylla:'CQL',redis:'Redis'})[connection.engine]||'SQL';
 const path=({postgres:'query.pgsql',mongo:'query.json'})[connection.engine]||'query.sql';
 overlay.setAttribute('aria-hidden','true');
 input.setAttribute('aria-label',(compact?t('Запрос таблицы '):t('Консоль '))+language);
 input.placeholder=({Redis:t('Введите команду Redis'),JSON:t('Команда MongoDB, например {"find":"items","filter":{}}')})[language]||t('Введите запрос ')+language;
 input.wrap='off';
 input.spellcheck=false;
 input.autocapitalize='off';
 input.autocomplete='off';
 input.value=tab.text;
 node.append(overlay,input);

 // Только textarea принимает ввод. Разметку подсветки строит тот же
 // экранирующий обработчик, что и в резервном редакторе файлов.
 function align(){
  overlay.style.transform='translate('+(-input.scrollLeft)+'px,'+(-input.scrollTop)+'px)';
 }
 function highlight(){
  const html=language==='Redis'?null:highlightCode(input.value,path);
  if(html==null)overlay.textContent=input.value;
  else overlay.innerHTML=html;
  align();
 }
 function run(){
  const text=compact?input.value:input.value.slice(input.selectionStart,input.selectionEnd).trim()||input.value;
  if(!text.trim()){input.focus();return;}
  if(input.value!==tab.text)client.edit(tab,input.value);
  client.run(tab,text);
 }
 function sync(){
  input.disabled=!!tab.preparing;
  if(input.value!==tab.text){
   input.value=tab.text;
   input.setSelectionRange(0,0);
   input.scrollLeft=input.scrollTop=0;
   highlight();
  }
 }
 input.oninput=()=>{highlight();client.edit(tab,input.value);dirty();};
 input.onscroll=align;
 input.onkeydown=event=>{
  if(event.key!=='Enter'||event.isComposing||!commandKey(event))return;
  event.preventDefault();
  if(!event.repeat)run();
 };
 highlight();
 return {node,run,sync,compact};
}
