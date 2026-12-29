import {htmlT,t,tError,languages,preference} from './i18n.js';
import {memorySettings} from './memory-settings.js';
import {analysisLanguages} from './code-languages.js';
import './preferences.css';

const pages=[
 ['ui',t('Интерфейс'),'M3 4h18v13H3z M9 21h6m-3-4v4'],
 ['editor',t('Редактор'),'M4 5h16M4 10h10M4 15h7m3 5 6-6-2-2-6 6-1 3z'],
 ['analysis',t('Анализ кода'),'m7 6-5 6 5 6m10-12 5 6-5 6m-3-15-4 18'],
 ['agent',t('Агент'),'M3 4h18v13H9l-5 4v-4H3z M7 10h2m2 0h2m2 0h2'],
 ['terminal',t('Терминал'),'M2 4h20v16H2z M6 9l3 3-3 3m6 0h5'],
 ['preview',t('Превью'),'M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z M10 8l6 4-6 4z'],
 ['memory',t('Память'),'M5 5h14v14H5z M9 9h6v6H9z M9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3'],
];
const pressed=name=>document.querySelector(`nav [data-command="${name}"]`)?.getAttribute('aria-pressed')==='true';
const selected=prefix=>document.querySelector(`nav [data-command^="${prefix}"][aria-pressed=true]`)?.dataset.command;

// Ранний скрипт запуска читает этот ключ до загрузки модулей IDE.
// У вводного ролика отдельная настройка, общая для всех пространств.
export function setupStartupPreview(readPreference,writePreference){
 const key='stroka.disable-startup-preview';
 const item=document.querySelector('nav [data-command=disableStartupPreview]');
 const restore=()=>item.setAttribute('aria-pressed',String(readPreference(key)==='true'));
 restore();
 window.addEventListener('storage',event=>{
  if(event.key===key||event.key===null)restore();
 });
 return ()=>{
  writePreference(key,pressed('disableStartupPreview')?null:'true');
  restore();
 };
}

// Вкладки живут только пока открыто окно. Поиск работает по названиям,
// подписям и пояснениям. Переключение вкладок сохраняет черновики.
function navigation(dialog){
 const search=dialog.querySelector('#prefs-search');
 const buttons=[...dialog.querySelectorAll('[role=tab]')];
 const panel=button=>dialog.querySelector('#'+button.getAttribute('aria-controls'));
 const current=()=>buttons.find(b=>b.getAttribute('aria-selected')==='true');
 function select(next){
  for(const button of buttons){
   button.setAttribute('aria-selected',String(button===next));
   button.tabIndex=button===next?0:-1;
   panel(button).hidden=button!==next;
  }
  dialog.querySelector('.prefs-empty').hidden=!!next;
 }
 search.oninput=()=>{
  const words=search.value.toLowerCase().trim().split(/\s+/);
  for(const b of buttons){
   const text=panel(b).textContent.toLowerCase();
   b.hidden=!words.every(word=>text.includes(word));
  }
  if(!current()||current().hidden)select(buttons.find(b=>!b.hidden));
 };
 search.onkeydown=e=>{
  if(e.key==='Enter'||e.key==='ArrowDown'){
   e.preventDefault();current()?.focus();
  }
 };
 for(const button of buttons){
  button.onclick=()=>select(button);
  button.onkeydown=e=>{
   const visible=buttons.filter(b=>!b.hidden),index=visible.indexOf(button);
   const target={Home:0,End:visible.length-1,ArrowDown:(index+1)%visible.length,ArrowUp:(index+visible.length-1)%visible.length}[e.key];
   if(target===undefined)return;
   e.preventDefault();
   select(visible[target]);visible[target].focus();
  };
 }
 select(buttons[0]);
 return id=>{search.value='';search.oninput();select(dialog.querySelector('#prefs-tab-'+id));};
}

export async function openPreferences({api,applySetting,readPreference,writePreference,restart,workspace,agent,themes,ideZoom,notice}){
 const dialog=document.createElement('dialog');
 dialog.id='preferences';
 dialog.setAttribute('aria-label',t('Настройки'));
 dialog.innerHTML=`
 <div class="prefs-sidebar">
  <input id="prefs-search" type="search" aria-label="${htmlT('Поиск настроек')}" placeholder="${htmlT('Поиск настроек')}" autofocus>
  <div role="tablist" aria-label="${htmlT('Настройки')}" aria-orientation="vertical">
   ${pages.map(([id,label,icon])=>`<button role="tab" id="prefs-tab-${id}" aria-controls="prefs-${id}">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="${icon}"/></svg>${label}</button>`).join('')}
  </div>
 </div>
 <div class="prefs-content">
  ${pages.map(([id,label])=>`<section role="tabpanel" aria-labelledby="prefs-tab-${id}" id="prefs-${id}" hidden><h2>${label}</h2></section>`).join('')}
  <p class="prefs-empty" hidden>${htmlT('Ничего не найдено')}</p>
 </div>
 <div class="prefs-actions">
  <span role="status"></span>
  <button class="prefs-restart" hidden>${htmlT('Перезапустить')}</button>
  <button class="primary prefs-ok">OK</button>
  <button class="prefs-cancel">${htmlT('Отмена')}</button>
  <button class="prefs-apply" disabled>${htmlT('Применить')}</button>
 </div>`;
 const q=selector=>dialog.querySelector(selector);
 const root=workspace(),fields=[];
 function hint(page,text){
  const p=document.createElement('p');p.textContent=text;q('#prefs-'+page).append(p);
 }
 function field(page,title,id,type,value,save,items=[]){
  const label=document.createElement('label');
  label.className=type==='checkbox'?'prefs-check':'prefs-field';
  const input=document.createElement(type==='select'?'select':'input');
  if(type==='select')for(const [key,name] of items)input.add(new Option(name,key));
  else input.type=type;
  input.id='prefs-'+id;
  if(type==='checkbox'){
   input.checked=value;label.append(input,title);
  }else{
   input.value=value;label.append(title,input);
  }
  q('#prefs-'+page).append(label);
  const read=()=>type==='checkbox'?input.checked:input.value;
  let previous=read();
  fields.push({dirty:()=>read()!==previous,async commit(){
   if(read()!==previous){await save(read());previous=read();}
  }});
  return input;
 }
 field('ui',t('Язык'),'language','select',preference,async code=>{
  await applySetting('language:'+code);
  if(preference!==code)throw Error(t('Не удалось сохранить язык интерфейса'));
 },[['auto',t('Автоматически')],...Object.entries(languages)]);
 hint('ui',t('Язык интерфейса изменится при следующем запуске Stroka.'));
 field('ui',t('Шрифт интерфейса'),'font','select',selected('uiFont:'),applySetting,[['uiFont:openmono','OpenMono Regular'],['uiFont:system',t('Системный')]]);
 field('ui',t('Цветовая схема'),'theme','select',selected('theme:'),applySetting,themes.map(([key,title])=>['theme:'+key,title]));
 const choices=prefix=>[...document.querySelectorAll(`nav [data-command^="${prefix}"]`)].map(b=>[b.dataset.command,b.textContent]);
 field('ui',t('Масштаб IDE'),'zoom','select',selected('ideZoom:'),ideZoom,choices('ideZoom:'));
 field('editor',t('Автосохранение'),'autosave','select',selected('autosave'),applySetting,choices('autosave'));
 const toggle=(page,title,id)=>field(page,title,id,'checkbox',pressed(id),checked=>{
  if(checked!==pressed(id))return applySetting(id);
 });
 const disabled=toggle('preview',t('Отключить превью'),'disableStartupPreview');
 hint('preview',t('Скрывает только заставку с овцой при запуске Stroka.'));
 const motionKey='stroka.allow-startup-motion';
 const motion=field('preview',t('Воспроизводить видео даже при ограничении движения в системе'),
  'allowStartupMotion','checkbox',readPreference(motionKey)==='true',value=>writePreference(motionKey,value?'true':null));
 motion.disabled=disabled.checked;
 disabled.onchange=()=>{motion.disabled=disabled.checked;};
 const play=document.createElement('button');
 play.type='button';
 play.id='prefs-play-preview';
 play.innerHTML=`<span>${htmlT('Просмотреть')}</span>`;
 play.onclick=()=>window.dispatchEvent(new CustomEvent('stroka:preview-startup',{detail:t('Включить звук')}));
 q('#prefs-preview').append(play);
 toggle('terminal',t('Поддержка экранного диктора в терминале'),'terminalReader');
 toggle('terminal',t('Системные логи'),'systemLog');
 toggle('analysis',t('Анализ кода'),'codeAnalysis').disabled=!root;
 hint('analysis',root?t('Только для пространства {0}',root):t('Откройте пространство для анализа кода'));
 hint('analysis',t('Поддерживаются {0}. Индекс сохраняется в .stroka/index внутри пространства.',analysisLanguages));
 let restoreName=false;
 const name=field('agent',t('Имя агента'),'name','text',agent.value??agent.initial,value=>{if(!restoreName)agent.save(value.trim());});
 name.maxLength=64;
 hint('agent',t('Оставьте поле пустым, чтобы показывать «Агент».'));
 const reset=document.createElement('button');
 reset.textContent=t('По умолчанию');
 q('#prefs-agent').append(reset);
 reset.onclick=()=>{name.value=agent.initial;restoreName=true;refresh();};
 name.oninput=()=>{restoreName=false;};
 const pick=navigation(dialog);
 const message=q('[role=status]'),apply=q('.prefs-apply'),relaunch=q('.prefs-restart');
 let memory,saving=false;
 function refresh(){
  apply.disabled=saving||!(restoreName||fields.some(f=>f.dirty())||memory?.changed());
  relaunch.hidden=!memory?.restart();
 }
 function close(){
  if(!saving){dialog.close();dialog.remove();}
 }
 async function save(button){
  if(saving)return;
  const invalid=memory?.invalid();
  if(invalid){pick('memory');invalid.focus();invalid.reportValidity();return;}
  saving=true;
  message.textContent='';
  dialog.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled)').forEach(item=>{
   item.dataset.saving='';item.disabled=true;
  });
  let success=false;
  try{
   if(root!==workspace())throw Error(t('пространство изменилось'));
   await memory?.save();
   for(const f of fields)await f.commit();
   if(restoreName){agent.save(null);restoreName=false;}
   success=true;
  }catch(error){message.textContent=tError(error);}
  finally{
   saving=false;
   for(const el of dialog.querySelectorAll('[data-saving]')){el.disabled=false;delete el.dataset.saving;}
   refresh();
  }
  if(success&&button!==apply){
   close();
   if(button===relaunch)await restart();
  }
 }
 q('.prefs-cancel').onclick=close;
 dialog.oncancel=e=>{
  e.preventDefault();
  if(!document.getElementById('startup-splash'))close();
 };
 dialog.oninput=dialog.onchange=refresh;
 for(const button of [apply,relaunch,q('.prefs-ok')])button.onclick=()=>save(button);
 document.body.append(dialog);
 dialog.showModal();
 try{
  memory=await memorySettings(api,q('#prefs-memory'));
  refresh();
 }catch(error){
  hint('memory',tError(error));
  notice(tError(error));
 }
}
