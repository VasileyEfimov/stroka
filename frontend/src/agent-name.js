import {htmlT,t} from './i18n.js';

const key='stroka.agent-name';

// Отсутствие настройки и намеренно пустое имя — разные варианты.
// Меняется только представление, имя не участвует в выборе клиента и чата.
export function setupAgentName(panel,readPreference,writePreference,changed){
 const brand=panel.querySelector('.agent-brand');
 const joke=panel.querySelector('.agent-joke');
 const initial=t('Петя');
 let saved;
 function apply(value){
  saved=value;
  const custom=value===null?initial:value.trim();
  const name=custom||t('Агент');
  brand.textContent=name;
  brand.dataset.hint=name;
  joke.dataset.host=name;
  changed(name,custom&&name!==t('Агент')?t('Агент {0}',name):t('Агент'));
 }
 apply(readPreference(key));
 window.addEventListener('storage',event=>{
  if(event.key===key||event.key===null)apply(readPreference(key));
 });

 function save(value){
  writePreference(key,value);
  apply(value);
 }
 function editName(){
  const dialog=document.createElement('dialog');
  dialog.id='agent-name-dialog';
  dialog.setAttribute('aria-labelledby','agent-name-label');
  dialog.innerHTML=`
   <form>
    <h2><label id="agent-name-label" for="agent-name">${htmlT('Имя агента')}</label></h2>
    <input id="agent-name" maxlength="64" autocomplete="off" spellcheck="false"
      aria-describedby="agent-name-help" placeholder="${htmlT('Агент')}">
    <p id="agent-name-help">${htmlT('Оставьте поле пустым, чтобы показывать «Агент».')}</p>
    <div class="workspace-actions">
     <button type="button" class="agent-name-default">${htmlT('По умолчанию')}</button>
     <button type="button" class="agent-name-cancel">${htmlT('Отмена')}</button>
     <button type="submit">${htmlT('Сохранить')}</button>
    </div>
   </form>`;
  const input=dialog.querySelector('input');
  input.value=saved??initial;
  let useDefault=saved===null;
  input.oninput=()=>{useDefault=false;};
  const close=()=>{dialog.close();dialog.remove();};
  dialog.oncancel=event=>{event.preventDefault();close();};
  dialog.querySelector('.agent-name-cancel').onclick=close;
  dialog.querySelector('.agent-name-default').onclick=()=>{
   useDefault=true;input.value=initial;input.focus();input.select();
  };
  dialog.querySelector('form').onsubmit=event=>{
   event.preventDefault();
   const value=useDefault&&input.value===initial?null:input.value.trim();
   save(value);
   close();
  };
  document.body.append(dialog);
  dialog.showModal();
  input.focus();input.select();
 }
 return {editName,save,initial,get value(){return saved;}};
}
