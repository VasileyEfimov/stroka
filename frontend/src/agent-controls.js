import {t, htmlT, tError, locale} from './i18n.js';
import {ui} from './ide-zoom.js';
import {fileIcon} from './file-icons.js';
import {belongs} from './workspace.js';
import {agentOptions} from './agent-options.js';

const last=path=>path.split(/[\\/]/).pop()||path;

// Имя остаётся текстом, а SVG выбирается из локального набора по расширению.
export function attachmentLabel(path,removable=false){
 const chip=document.createElement(removable?'button':'span');
 chip.className='agent-chip';
 chip.dataset.hint=removable?t('Убрать · {0}',path):path;
 const icon=fileIcon(path);
 if(icon)chip.innerHTML='<svg viewBox="0 0 20 20" fill="none" aria-hidden="true">'+icon.svg+'</svg>';
 const label=document.createElement('span');
 label.textContent=last(path);
 chip.append(label);
 if(removable)chip.append('×');
 return chip;
}

export const controlsMarkup=`
 <div class="agent-detail" hidden></div>
 <div class="agent-resize" role="separator" aria-label="${htmlT('Высота поля сообщения')}" aria-orientation="horizontal" tabindex="0" data-hint="${htmlT('Потяните вверх или вниз · Двойной щелчок — свернуть')}"></div>
 <button class="agent-collapse" hidden data-hint="${htmlT('Свернуть поле и показать конец')}" aria-label="${htmlT('Свернуть поле и показать конец')}">⌄</button>
 <div class="agent-add-menu" hidden>
  <button class="agent-current-file">${htmlT('Текущий файл')}</button>
  <button class="agent-client-context">${htmlT('Контекст вкладки…')}</button>
  <button class="agent-pick-files">${htmlT('Выбрать файлы…')}</button>
 </div>
 <div class="agent-attachments" hidden></div>
 <textarea rows="2" placeholder="${htmlT('Спросить агента…')}" aria-label="${htmlT('Сообщение агенту')}"></textarea>
 <div class="agent-tools">
  <button class="agent-add" data-hint="${htmlT('Добавить файл или контекст вкладки')}" aria-label="${htmlT('Добавить файл или контекст вкладки')}">＋</button>
  <div class="agent-options"></div>
  <button class="agent-usage" data-hint="${htmlT('Процент занятого контекста')}" hidden aria-expanded="false">
   <svg viewBox="0 0 24 24" fill="none" stroke-width="3"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="9" pathLength="100" stroke-dasharray="0 100"/></svg>
   <span>—</span>
  </button>
  <button type="button" class="agent-trust" aria-label="${htmlT('Доверять агенту')}" aria-pressed="false">
   <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">
    <path d="M12 2 3.5 5.5V11c0 5.1 3.4 8.5 8.5 11 5.1-2.5 8.5-5.9 8.5-11V5.5Z"/>
    <path class="agent-ask" d="M9.5 9a2.5 2.5 0 1 1 4 2c-1 .7-1.5 1-1.5 2m0 3v.1"/>
    <path class="agent-check" d="m8 12 2.7 2.7 5.6-6"/>
   </svg>
  </button>
  <button class="agent-send"></button>
 </div>`;

// Заголовок списка файлов входит в текст запроса CLI и не зависит от языка окна.
// Контекст сообщения фиксируется в момент отправки. Переключение вкладок
// не меняет уже приложенные пути или уточнения в очереди.
export function messageWithFiles(text,files){
 if(!files.length)return text;
 return text+'\n\nФайлы для этого сообщения:\n'+files.map(name=>JSON.stringify(name)).join('\n');
}

export function setupAgentControls({panel,api,active,file,clients,status,requestID}){
 const q=selector=>panel.querySelector(selector);
 const input=q('textarea'),popup=q('.agent-detail'),add=q('.agent-add-menu'),attachments=q('.agent-attachments'),meter=q('.agent-usage');
 const options=agentOptions(panel,dismiss,choose);
 function dismiss(){
  const open=options.close()||!popup.hidden||!add.hidden;
  popup.hidden=add.hidden=true;
  meter.setAttribute('aria-expanded','false');
  return open;
 }
 function usage(s){
  if(active()!==s)return;
  const {used,size}=s.usage||{};
  const known=Number.isFinite(used)&&used>=0&&Number.isFinite(size)&&size>0;
  meter.hidden=!known||used===0;
  if(meter.hidden&&meter.getAttribute('aria-expanded')==='true')dismiss();
  const percent=meter.hidden?0:Math.min(100,Math.round(used*100/size));
  const title=known?t('Контекст · {0} из {1} токенов',used.toLocaleString(locale),size.toLocaleString(locale)):t('Клиент пока не сообщил размер контекста');
  meter.setAttribute('aria-label',title);
  if(meter.getAttribute('aria-expanded')==='true')showUsage(s);
  meter.classList.toggle('near-limit',percent>=85);
  meter.querySelector('circle:last-child').setAttribute('stroke-dasharray',Math.max(1,percent)+' 100');
  meter.querySelector('span').textContent=meter.hidden?'':percent?percent+'%':'<1%';
 }
 function showUsage(s){
  const {used,size}=s.usage||{};
  popup.textContent=meter.getAttribute('aria-label');
  if(Number.isFinite(used)&&size>0){
   const rest=document.createElement('span');
   const left=Math.max(0,size-used),number=left.toLocaleString(locale);
   const plural=new Intl.PluralRules(locale).select(left);
   rest.textContent=plural==='one'?t('Остался {0} токен',number):plural==='few'?t('Осталось {0} токена',number):t('Осталось {0} токенов',number);
   popup.append(rest);
  }
  popup.hidden=false;
  meter.setAttribute('aria-expanded','true');
 }
 meter.onclick=()=>{
  const show=meter.getAttribute('aria-expanded')!=='true';
  dismiss();
  if(show)showUsage(active());
 };
 function select(s,item,value){
  if(s!==active()||s.pending||s.readOnly||s.stopping||!s.controls.includes(item))return;
  if(!s.id)return refresh(s,[[item.id,value]]);
  if(!s.sending)return;
  // Один читатель CLI обслуживает текущий ответ. Сохраняем последний
  // выбор каждого параметра до освобождения канала и получения chat.
  s.nextSettings??=new Map();
  // Смена модели может сбросить даже явно выбранное прежнее значение.
  if(item.id==='model'&&value===item.value)s.nextSettings.delete(item.id);
  else s.nextSettings.set(item.id,value);
  renderOptions(s);status();input.focus();
 }
 function choose(s,item,option){
  const value=option.value;
  if(item.id==='mode'&&['yolo','auto-edit','auto'].includes(value)&&!(s.agent==='qwen'&&value==='auto')){
   const confirm=document.createElement('button');
   confirm.textContent=t('Подтвердить режим · {0}',option.name||value);
   popup.textContent=option.description||t('В этом режиме возможны действия без подтверждения.');
   confirm.onclick=()=>{
    dismiss();
    select(s,item,value);
   };
   popup.append(confirm);popup.hidden=false;confirm.focus();
  }else select(s,item,value);
 }
 function renderOptions(s){
  if(active()!==s)return;
  options.render(s);
  usage(s);
 }
 async function refresh(s,changes=[['','']]){
  if(!s.root||!api()?.AgentSettings||s.pending)return;
  const chat=s.chat;
  s.pending=true;
  if(s===active())status();
  try{
   for(const [control,value] of changes){
    if(control){
     const item=s.controls.find(item=>item.id===control);
     if(!item?.options?.some(o=>o.value===value)){
      throw Error(t('Параметр {0} недоступен для выбранной модели. Проверьте настройки.',control));
     }
     if(item.value===value)continue;
    }
    const settings=await api().AgentSettings(requestID(),s.agent,s.root,chat,control,value);
    if(s.chat!==chat)return;
    s.needsLogin=settings.needsLogin;
    s.controls=settings.controls||[];
    s.usage=settings.usage||(control==='model'?null:s.usage);
    if(control&&!s.controls.some(item=>item.id===control&&item.value===value)){
     throw Error(t('Клиент не подтвердил параметр {0}',control));
    }
   }
   if(s.status===s.configError)s.status='';
   s.configError='';
   return true;
  }catch(error){
   if(s.chat!==chat)return;
   s.configError=tError(error);
   if(changes[0][0]||!s.needsLogin)s.status=s.configError;
   return false;
  }finally{
   s.pending=false;
   if(s===active()){renderOptions(s);status();}
  }
 }
 function files(s){
  if(active()!==s)return;
  attachments.replaceChildren();
  attachments.hidden=!s.files.length&&!s.contexts?.length;
  for(const item of s.contexts||[]){
   const chip=document.createElement('button');
   chip.className='agent-chip';
   chip.textContent=(item.credentials?t('{0} · с данными входа',item.label):item.label)+' ×';
   chip.dataset.hint=t('Убрать снимок вкладки');
   chip.onclick=()=>{s.contexts=s.contexts.filter(x=>x!==item);files(s);input.focus();};
   attachments.append(chip);
  }
  for(const path of s.files){
   const chip=attachmentLabel(path,true);
   chip.onclick=()=>{s.files=s.files.filter(name=>name!==path);files(s);input.focus();};
   attachments.append(chip);
  }
 }
 function attach(s,paths){
  for(const path of paths||[]){
   if(!path)continue;
   const name=belongs(s.root,path)?path.slice(s.root.replace(/[\\/]$/,'').length+1):path;
   if(!s.files.includes(name))s.files.push(name);
  }
  if(active()===s){files(s);input.focus();}
 }
 q('.agent-add').onclick=()=>{
  const show=add.hidden;
  dismiss();
  q('.agent-current-file').disabled=!file();
  q('.agent-current-file').dataset.hint=file()||t('Откройте сохранённый файл');
  const ctx=clients?.snapshot();
  const context=q('.agent-client-context');
  context.disabled=!ctx;
  context.dataset.hint=ctx?.label||t('Откройте вкладку БД, Kafka или Kubernetes');
  add.hidden=!show;
 };
 q('.agent-current-file').onclick=()=>{dismiss();attach(active(),[file()]);};
 q('.agent-client-context').onclick=()=>{
  dismiss();
  const s=active(),chat=s.chat;
  clients.attach(item=>{
   if(s!==active()||s.chat!==chat)throw Error(t('Выберите исходный чат агента.'));
   s.contexts??=[];
   s.contexts.push(item);
   files(s);input.focus();
  });
 };
 q('.agent-pick-files').onclick=async()=>{
  dismiss();
  const s=active(),chat=s.chat;
  try{
   const paths=await api().AgentChooseFiles();
   if(s.chat===chat)attach(s,paths);
  }catch(error){s.status=tError(error);status();}
 };
 const grip=q('.agent-resize'),collapseButton=q('.agent-collapse');
 const collapsedHeight=46;
 let drag,height;
 function size(value){
  const fixed=q('.agent-composer').offsetHeight-input.offsetHeight+q('.agent-top').offsetHeight+q('.agent-heading').offsetHeight+q('.agent-queue').offsetHeight;
  const max=Math.max(collapsedHeight,Math.min(Math.floor(panel.clientHeight*.55),panel.clientHeight-fixed-48));
  height=Math.max(36,Math.min(max,value));
  input.style.height=height+'px';
  collapseButton.hidden=height<=collapsedHeight;
  grip.setAttribute('aria-valuenow',String(height));
  grip.setAttribute('aria-valuemin','36');
  grip.setAttribute('aria-valuemax',String(max));
 }
 function collapse(){
  size(collapsedHeight);
  input.scrollTop=input.scrollHeight;
 }
 grip.onpointerdown=e=>{
  if(e.button!==0)return;
  e.preventDefault();
  drag={id:e.pointerId,y:ui.px(e.clientY),h:input.offsetHeight};
  grip.setPointerCapture(e.pointerId);
 };
 grip.onpointermove=e=>{if(drag?.id===e.pointerId)size(drag.h+drag.y-ui.px(e.clientY));};
 grip.onlostpointercapture=()=>{drag=null;};
 grip.onkeydown=e=>{
  const delta={ArrowUp:20,ArrowDown:-20}[e.key];
  if(delta)size(input.offsetHeight+delta);
  else if(e.key==='Home'||e.key==='Enter')collapse();
  else if(e.key==='End')size(panel.clientHeight);
  else return;
  e.preventDefault();
 };
 const observer=new ResizeObserver(()=>{if(height&&panel.clientHeight)size(height);});
 observer.observe(panel);
 observer.observe(q('.agent-tools'));
 observer.observe(attachments);
 window.addEventListener('pagehide',()=>observer.disconnect(),{once:true});
 grip.ondblclick=collapse;
 collapseButton.onclick=collapse;
 document.addEventListener('pointerdown',e=>{
  if(!e.target.closest?.('.agent-usage,.agent-add,.agent-detail,.agent-add-menu,.agent-options button,.agent-choice-menu'))dismiss();
 });
 return {dismiss,files,refresh,usage,renderOptions,attach};
}
