import {t, htmlT, locale} from './i18n.js';
import {withContext} from './clients/context.js';
import {ui} from './ide-zoom.js';
import {agentError,loginRequired} from './agent-auth.js';
import {pinIcon} from './pin-icon.js';
import {setupReplies} from './agent-replies.js';
import {setupAgentVoice} from './agent-voice.js';
import {setupTransfer} from './agent-transfer.js';
import {setupPermission,permissionNotice,registerPermission} from './agent-permission.js';
import {setupAgentTrust} from './agent-trust.js';
import {recordOperation,renderResponse,chatIcon} from './agent-cards.js';
import {setupAgentDiagrams} from './agent-diagrams.js';
import {setupAgentStatus} from './agent-status.js';
import {setupAgentName} from './agent-name.js';
import {agentAside} from './agent-aside.js';
import {setupAgentIndicators} from './agent-indicators.js';
import {attachmentLabel,controlsMarkup,setupAgentControls,messageWithFiles} from './agent-controls.js';
import {panelLayout} from './agent-layout.js';
import {setupChildren,runningChildren,saveChildProgress,continuationWait} from './agent-children.js';
import {chatMenu} from './agent-chat-menu.js';
import {agentHistory} from './agent-history.js';
import {commandKey} from './command-key.js';
import './agents.css';
import './agent-voice.css';

const mark=`<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M9 10h17a4 4 0 0 1 4 4v9a3 3 0 0 1-3 3v4l-6-4h-9a3 3 0 0 1-3-3Z" fill="#738cff"/><path d="M6 3.6h14a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4h-8L5.2 27v-5.5a4 4 0 0 1-3.2-4v-10a4 4 0 0 1 4-4Z" fill="var(--c)" stroke="var(--toolbar)" stroke-width="1.2" stroke-linejoin="round"/><g fill="none" stroke="var(--editor)" stroke-linejoin="round" stroke-linecap="round" stroke-width="2.25"><path d="m9.5 9.5-3 3.1 3 3m7-6.1 3 3.1-3 3m-2.3-7.4-2.5 8.8"/></g></svg>`;
const names={codex:'Codex',qwen:'Qwen Code',opencode:'OpenCode',deepseek:'DeepSeek'};
const last=path=>path.split(/[\\/]/).filter(Boolean).pop()||path;
const symbol=`<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M10 3H4Q2 3 2 5v10q0 2 2 2h6l6-7zM7 7l3 3-3 3m9-7 3 4-3 4"/></svg>`;
const send=`<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M10 17V3M4 9l6-6 6 6"/></svg>`;

// Внешние сообщения не попадают в HTML, в том числе ссылки и вывод инструментов.
function bubble(item,agent){
 const node=document.createElement('div');
 node.className='agent-'+item.kind;
 if(item.kind==='answer'){
  node.innerHTML='<b>'+symbol+names[agent]+'</b>';
 }
 const body=document.createElement('div');
 if(item.kind==='answer')renderResponse(body,item,bubble);
 else{
  const badge=item.steered?chatIcon('steer',t('Уточнение')):chatIcon('prompt',t('Запрос'));
  badge.tabIndex=0;
  body.append(badge,item.text);
 }
 node.append(body);
 if(item.files?.length||item.snapshots?.length){
  const files=document.createElement('div');
  files.className='agent-sent-files';
  for(const path of item.files||[])files.append(attachmentLabel(path));
  for(const title of item.snapshots||[]){
   const label=document.createElement('span');
   label.className='agent-chip';label.textContent=title;
   files.append(label);
  }
  node.append(files);
 }
 return node;
}

export function setupAgents({api,clients,workspace,directory,file,draggedFiles,readPreference,writePreference,focusDocument,openFile}){
 const toggle=document.createElement('button');
 toggle.id='agents-toggle';
 toggle.setAttribute('aria-expanded','false');
 toggle.innerHTML=mark;
 document.querySelector('.mode-tools').append(toggle);
 const picker=document.createElement('div');
 picker.className='menu agents-menu';
 picker.hidden=true;
 document.body.append(picker);
 const panel=document.createElement('section');
 panel.id='agents';
 panel.tabIndex=-1;
 panel.hidden=true;
 panel.dataset.attachHint=t('Добавить файлы к сообщению');
 panel.innerHTML=`
  <div class="agent-drag" role="separator" aria-label="${htmlT('Ширина панели агента')}" aria-orientation="vertical" tabindex="0"></div>
  <div class="agent-top">${mark}<span class="agent-brand"></span><span class="agent-grip" tabindex="0" role="group" data-hint="${htmlT('Перетащите панель или используйте стрелки. Shift и стрелки меняют размер')}" aria-label="${htmlT('Перемещение панели')}" hidden></span><button class="agent-chats" aria-label="${htmlT('История чатов')}" aria-expanded="false"><b>${htmlT('Новый чат')}</b>⌄</button><button class="agent-login" data-hint="${htmlT('Авторизация клиента')}">${htmlT('Войти')}</button>
   <button class="agent-new" data-hint="${htmlT('Новый чат')}" aria-label="${htmlT('Новый диалог')}">＋</button>
   <button class="agent-pin">${pinIcon}</button>
   <button class="agent-hide" data-hint="${htmlT('Свернуть (Esc)')}" aria-label="${htmlT('Свернуть панель агента')}">×</button></div>
  <div class="agent-history menu" hidden><div class="agent-list"></div>
   <button class="agent-more" hidden>${htmlT('Показать ещё')}</button>
   <button class="agent-disconnect">${htmlT('Отключить клиент')}</button>
  </div>
  <div class="agent-heading"><button class="agent-select" data-hint aria-label="${htmlT('Выбрать агента')}">${symbol}<b></b>⌄</button>
   <span class="agent-project"></span></div>
  <div class="agent-history-note" role="status"></div>
  <div class="agent-log"></div>
  <details class="agent-children" hidden><summary>${htmlT('Субагенты')}</summary><div class="agent-children-list"></div></details>
  <div class="agent-actions">
   <div class="agent-auth" hidden>
    <p></p><button class="agent-browser">${htmlT('Получить ссылку')}</button>
    <div class="agent-key"><p>${htmlT('API-ключ Alibaba Cloud Model Studio (Сингапур), qwen3-coder-plus')}</p>
     <input type="password" placeholder="${htmlT('API-ключ')}" aria-label="${htmlT('API-ключ Qwen')}" maxlength="4096" autocomplete="off" spellcheck="false">
     <button>${htmlT('Использовать ключ')}</button></div>
   </div>
   <div class="agent-link" hidden>${htmlT('Откройте ссылку в браузере на этом компьютере.')}
    <input readonly aria-label="${htmlT('Ссылка для входа')}"><button>${htmlT('Копировать')}</button></div>
   <div class="agent-permission" role="group" aria-labelledby="agent-request" hidden>
    <b>${htmlT('Разрешить действие?')}</b><pre id="agent-request"></pre>
    <div class="agent-decisions"></div>
    <button class="agent-skip" aria-keyshortcuts="Escape" data-hint="${htmlT('Пропустить (Esc)')}">${htmlT('Пропустить')}</button></div>
   <div class="agent-aside" aria-live="off">
    <div class="agent-joke"></div>
    <span class="agent-indicator" aria-hidden="true"><canvas></canvas></span>
   </div>
   <div class="agent-status" role="status"></div>
  </div>
  <div class="agent-queue" hidden></div>
  <div class="agent-composer">${controlsMarkup}</div>`;
 document.querySelector('.document-area').append(panel);
 const q=selector=>panel.querySelector(selector);
 const input=q('textarea'),log=q('.agent-log'),submit=q('.agent-send');
 const timeline=agentHistory(log,bubble);
 setupAgentDiagrams(log,api,timeline.compensate);
 const login=q('.agent-login'),auth=q('.agent-auth'),secret=q('.agent-key input'),link=q('.agent-link'),permission=setupPermission(panel,decide);
 const chats=q('.agent-chats'),history=q('.agent-history'),list=q('.agent-list'),more=q('.agent-more');
 const notice=permissionNotice(api);
 const showStatus=setupAgentStatus(q('.agent-status'));
 const remark=agentAside(q('.agent-joke'));
 const indicators=setupAgentIndicators(q('.agent-indicator canvas'));
 // Иконка и реплики принадлежат переписке. Окончание первого RPC
 // освобождает поле ввода, но работа с субагентом ещё может продолжаться.
 function backgroundBusy(chat){
  return !!chat&&(chat.work?.until>Date.now()||runningChildren(chat).length>0);
 }
 function aside(s){
  const show=s&&!s.login&&!s.status&&!s.permission&&!s.stopping&&
   (requests.has(s.id)||backgroundBusy(s));
  if(show)s.work??={id:requestID(),indicator:indicators.pick()};
  remark(show?s.work.id:null);
  indicators.show(show?s.work.indicator:null);
 }
 // Для автоматического продолжения OpenCode не передаёт второй end_turn.
 // Ждём итог после задания и гасим только индикацию после паузы в тексте.
 function pulse(chat,ms,checkHistory=false){
  if(!chat.work&&!ms)return;
  const work=chat.work??={id:requestID(),indicator:indicators.pick()};
  const wasActive=work.until>Date.now();
  work.until=ms?Date.now()+ms:0;
  clearTimeout(work.timer);
  if(ms)work.timer=setTimeout(()=>{
   work.until=0;
   indicate();
   if(current?.work===work){
    aside(current);
    if(checkHistory)children(current,true);
   }
  },ms);
  if(!wasActive||!ms){
   indicate();
   if(current?.work===work)aside(current);
  }
 }
 const sessions=new Map(),requests=new Map();
 let agentLabel;
 const agentName=setupAgentName(panel,readPreference,writePreference,(name,label)=>{
  agentLabel=label;
  toggle.setAttribute('aria-label',label);
  panel.setAttribute('aria-label',label);
  notice.setName(name);
  indicate();
 });
 let agent=readPreference('stroka.agent'),current,space='',available={},seq=0;
 const trust=setupAgentTrust(q('.agent-trust'),()=>current);
 const chatKey=(name,root)=>'stroka.agent-chat:'+name+':'+root;
 function rememberChat(s,id){
  if(s.root&&id)writePreference(chatKey(s.agent,s.root),id);
 }
 const replies=setupReplies({input,log,active(){
  const s=current,item=s?.history.at(-1);
  if(!s||panel.hidden||voice.active||s.readOnly||s.login||s.stopping||s.permission||s.answering||
     s.pending||s.queue.length||!s.root||available[agent]===false||s.id&&!s.sending)return;
  if(item?.kind==='answer'&&!['failed','interrupted'].includes(item.outcome))return item;
 },send(label){
  // Выбор — отдельное сообщение. Черновик и вложения относятся к другому вводу.
  const job={draft:label,files:[],contexts:[]};
  if(current.id)enqueue(current,job);
  else void run(false,'',current,job);
 }});
 const requestID=()=>'agent-'+Date.now()+'-'+(++seq);
 const voice=setupAgentVoice({panel,api,requestID,current:()=>current,dismiss,changed:status,
  send:()=>{if(!submit.disabled)void run(false);},
 });
 const children=setupChildren(panel,api,()=>current,requestID,status,openChat);
 const controls=setupAgentControls({panel,api,clients,active:()=>current,file,status,requestID});
 const transfer=setupTransfer({panel,input,api,active:()=>voice.finishing?null:current,attach:controls.attach,draggedFiles,status,dismiss,openFile});
 if(!Object.hasOwn(names,agent))agent='codex';
 // Новый session/prompt в том же чате отменяет запрос прав OpenCode.
 // Черновик остаётся доступен, пока пользователь выбирает ответ.
 function waitingPermission(s){
  const form=s.permission||s.answering;
  return !!form?.chat&&form.chat===(s.chat||s.startedChat)&&['opencode','deepseek'].includes(s.agent);
 }
 function indicate(){
  const pending=[...sessions.values()].find(s=>s.permission||s.url);
  const working=[...sessions.values()].some(s=>backgroundBusy(s)||[...s.saved].some(([id,chat])=>id!==s.chat&&backgroundBusy(chat)));
  toggle.dataset.activity=pending?'waiting':requests.size||working?'working':'';
  const info=pending?t('{0} · {1} ожидает подтверждения',names[pending.agent],last(pending.root)):requests.size?t('Выполняется запрос'):working?t('Ожидаем продолжение ответа'):'';
  toggle.dataset.hint=t('{0} (Ctrl+Shift+A) · Правая кнопка — выбрать агента',agentLabel)+(info?'\n'+info:'');
 }
 function updateSend(){
  const s=current;
  const blocked=s.stopping||s.queue[0]?.steering||waitingPermission(s)||s.pending||!s.root||available[agent]===false||s.readOnly;
  voice.update(!!blocked||!!s.id);
  submit.disabled=!!s.stopping||!s.id&&(!!blocked||(voice.active?!voice.canSend:!input.value.trim()));
 }
 function status(){
  const s=current;
  if(panel.hidden||!s)return;
  children(s);
  const missing=available[agent]===false;
  trust.render(s,!s.root||missing||s.restoring||s.stopping||s.readOnly||s.disconnecting||s.id&&!s.sending);
  const waiting=!!s.queue[0]?.steering;
  aside(s);
  showStatus(s,missing);
  login.hidden=!['qwen','codex'].includes(agent)||!s.needsLogin;
  const locked=voice.active||s.pending||(s.id&&!s.sending)||s.stopping||!s.root||missing||s.readOnly;
  for(const button of panel.querySelectorAll('.agent-options button'))button.disabled=!!locked;
  q('.agent-add').disabled=voice.finishing||!!s.login||!!s.readOnly;
  q('.agent-options').classList.toggle('busy',!!s.pending);
  login.disabled=voice.active||waiting||!!s.id||!!s.pending||!s.root||missing;
  q('.agent-new').disabled=waiting||!!s.id||!!s.pending;
  chats.disabled=waiting||!!s.id||!!s.pending||!s.root||missing;
  chats.dataset.hint=history.hidden?s.title||t('История чатов этого каталога'):'';
  chats.firstElementChild.textContent=s.restoring?t('Открываем чат…'):s.title||t('Новый чат');
  updateSend();
  submit.innerHTML=s.id?'■':send;
  submit.dataset.hint=s.id?t('Остановить запрос'):waitingPermission(s)?t('Сначала ответьте на запрос разрешения'):
   voice.active?t('Распознать и отправить (Enter)'):t('Отправить (Enter)');
  input.placeholder=s.id&&!s.login?t('Дополнить запрос · Ctrl+Enter'):t('Спросить агента…');
  submit.setAttribute('aria-label',submit.dataset.hint);
  permission.render(s.permission);
  replies.update();
  link.hidden=!s.url;
  q('.agent-link input').value=s.url||'';
  input.disabled=!!s.login||!!s.readOnly;
  if(s.readOnly){
   submit.disabled=true;
   input.placeholder=t('Чат открыт для просмотра');
  }
 }
 function hideHistory(){
  document.querySelector('.agent-chat-menu')?.remove();
  history.hidden=true;
  chats.setAttribute('aria-expanded','false');
 }
 function dismiss(){
  controls.dismiss();hideHistory();
  auth.hidden=true;
  secret.value='';
  picker.hidden=true;
 }
 function sync(startup=false){
  const project=workspace(),root=directory();
  trust.sync(agent,root,project!==space);
  if(project!==space){
   voice.cancel();
   space=project;
   const selected=space&&readPreference('stroka.agent:'+space);
   if(Object.hasOwn(names,selected)&&!(startup&&current?.draft)){
    agent=selected;
    for(const button of picker.children)button.setAttribute('aria-pressed',String(button.dataset.agent===agent));
   }
   if(panel.hidden&&space&&readPreference('stroka.agent-visible:'+space)==='true'&&readPreference(chatKey(agent,space))){
    display(true,false);
    return;
   }
  }
  if(panel.hidden)return;
  if(current?.agent===agent&&current.root===root)return;
  voice.cancel();
  dismiss();
  if(space){
   writePreference('stroka.agent:'+space,agent);
   writePreference('stroka.agent-visible:'+space,'true');
  }
  const key=agent+'\n'+root;
  if(!sessions.has(key)){
   const id=root&&readPreference(chatKey(agent,root));
   // При первом открытии пространства после обновления точного ID ещё нет.
   const restore=!!id||!!space&&id===null;
   sessions.set(key,{agent,root,draft:'',history:[],status:'',chat:'',files:[],queue:[],saved:new Map(),restore});
  }
  const next=sessions.get(key);
  // При раннем открытии каталог ещё неизвестен. Переносим только
  // набранный текст при первом восстановлении, без отправки агенту.
  if(startup&&root&&current?.agent===agent&&!current.root&&current.draft&&!next.draft&&!next.chat){
   next.draft=current.draft;current.draft='';
  }
  current=next;
  restoreLayout(root);
  renderChat();
  if(current.restore&&api()?.AgentChats&&api()?.AgentLoad){
   if(!current.pending)restoreChat(current);
   return;
  }
  if(!current.id&&!current.readOnly&&!current.queue[0]?.steering)controls.refresh(current);
 }
 // AgentSettings без ID создаёт сеанс ACP. Сначала ищем основной чат
 // в проверенной выдаче клиента, включая страницы без чатов этого проекта.
 async function restoreChat(s){
  const key=chatKey(s.agent,s.root),id=readPreference(key);
  s.pending=s.restoring=true;
  s.status=t('Открываем последний чат…');status();
  try{
   const seen=new Set();
   let cursor='',chat;
   do{
    if(seen.has(cursor))throw Error(t('Клиент повторил страницу истории'));
    seen.add(cursor);
    const page=await api().AgentChats(requestID(),s.agent,s.root,cursor);
    if(s!==current)return;
    const rows=page.chats||[];
    chat=id?rows.find(row=>row.id===id):rows.reduce((last,row)=>!last||row.updated>last.updated?row:last,null);
    cursor=page.cursor;
   }while(!chat&&cursor);
   if(chat){
    const lines=await api().AgentLoad(requestID(),s.agent,s.root,chat.id);
    switchChat(s,chat.id,chat.title,lines);
   }else{
    s.restore=false;
    s.status=id?t('Последний чат отсутствует в истории этого пространства.'):'';
    if(id)writePreference(key,'');
   }
  }catch(error){
   s.needsLogin=loginRequired(error);
   s.status=t('Не удалось открыть последний чат. {0}',agentError(error));
  }finally{
   s.pending=s.restoring=false;
   if(current===s){
    status();
    if(!s.restore&&!s.readOnly)controls.refresh(s);
   }
  }
 }
 // Пока открыт чат, в конце ленты есть только один поток основного ответа.
 // После замены ленты она уже содержит весь текст, включая отложенную часть.
 let pendingDraw;
 function renderChat(){
  pendingDraw=null;
  const root=current.root;
  q('.agent-select b').textContent=names[agent];
  const project=q('.agent-project');
  project.textContent=last(root)||t('Нет проекта');
  project.dataset.hint=root;
  // Пометка остаётся над лентой при прокрутке и не участвует в нумерации страниц.
  q('.agent-history-note').textContent=agent==='codex'&&current.history[0]?.historyTruncated?
   t('Показана последняя часть чата. Полная история осталась в Codex.'):'';
  input.value=current.draft;
  replies.clear();
  timeline.replace(current.history,agent);
  if(!current.history.length){
   const note=document.createElement('div');
   note.className='agent-intro';
   note.textContent=t('Клиент может читать и менять файлы проекта, выполнять команды и отправлять данные провайдеру в рамках своих настроек. Работайте с доверенным проектом.')+
    (agent==='deepseek'?' '+t('Для DeepSeek подключите провайдера через /connect в OpenCode.'):'');
   log.append(note);
   log.scrollTop=log.scrollHeight;
  }
  controls.files(current);controls.renderOptions(current);renderQueue(current);status();
 }
 function display(open,focus=true){
  voice.cancel();
  dismiss();
  transfer.clear();
  panel.hidden=!open;
  toggle.setAttribute('aria-expanded',String(open));
  current=null;
  if(!open){
   pendingDraw=null;
   if(space)writePreference('stroka.agent-visible:'+space,'false');
   aside(null);children(null);
   q('.agent-link input').value='';
   replies.clear();
   timeline.replace();
   focusDocument();return;
  }
  sync();
  if(focus){if(current.permission)permission.focus();else input.focus();}
  api()?.AgentAvailability?.().then(result=>{available=result;status();}).catch(()=>{});
 }
 function menu(anchor){
  dismiss();
  const rect=ui.rect(anchor);
  picker.style.top=(rect.bottom+5)+'px';
  picker.style.right=Math.max(6,ui.width-rect.right)+'px';
  picker.hidden=false;
  picker.querySelector('[aria-pressed=true]')?.focus();
 }
 for(const [name,label] of Object.entries(names)){
  const option=document.createElement('button');
  option.dataset.agent=name;
  option.textContent=label;
  option.setAttribute('aria-pressed',String(agent===name));
  option.onclick=()=>{
   agent=name;writePreference('stroka.agent',name);
   for(const button of picker.children)button.setAttribute('aria-pressed',String(button===option));
   display(true);
  };
  picker.append(option);
 }
 toggle.onclick=()=>display(panel.hidden);
 toggle.oncontextmenu=e=>{e.preventDefault();menu(toggle);};
 q('.agent-select').onclick=e=>menu(e.currentTarget);
 document.addEventListener('pointerdown',e=>{if(!picker.contains(e.target))picker.hidden=true;if(!history.contains(e.target)&&!chats.contains(e.target)&&!e.target.closest?.('.agent-chat-menu,.agent-chat-dialog'))hideHistory();});
 q('.agent-hide').onclick=()=>display(false);
 document.addEventListener('keydown',e=>{
  if(e.isComposing||e.defaultPrevented||document.querySelector('dialog[open]'))return;
  if(e.key==='Escape'&&voice.active){
   e.preventDefault();e.stopPropagation();voice.cancel();input.focus();return;
  }
  if(e.target.closest?.('#terminal-panel'))return;
  if(replies.keydown(e)){e.preventDefault();e.stopPropagation();return;}
  if(e.altKey)return;
  if(permission.keydown(e)){e.preventDefault();e.stopPropagation();return;}
  if(e.shiftKey&&commandKey(e)&&(e.code==='KeyA'||e.key.toLowerCase()==='a')){
   if(!e.repeat)display(panel.hidden);
  }else if(e.key==='Escape'&&!picker.hidden){picker.hidden=true;(panel.hidden?toggle:input).focus();}
  else if(e.key==='Escape'&&panel.contains(e.target)){
   if(e.repeat)return;
   if(controls.dismiss()||!auth.hidden||!history.hidden){dismiss();input.focus();}else display(false);
  }else return;
  e.preventDefault();e.stopPropagation();
 },true);
 panel.onkeydown=e=>e.stopPropagation();
 // Вокруг textarea есть отступы и свободное место между кнопками.
 // Выделение и позиционирование внутри самого текста оставляем WebView.
 q('.agent-composer').onclick=e=>{
  if(e.target.matches('.agent-composer,.agent-tools,.agent-options,textarea')&&!input.disabled&&document.activeElement!==input)input.focus();
 };
 input.oninput=()=>{current.draft=input.value;updateSend();};
 input.onkeydown=e=>{
  if(e.isComposing||e.key!=='Enter'||e.shiftKey||e.altKey||e.metaKey&&!commandKey(e))return;
  e.preventDefault();
  if(e.repeat||current.stopping||!voice.active&&!current.draft.trim())return;
  if(!current.id)submit.click();
  else if(commandKey(e)&&requests.has(current.id)&&!current.login)enqueue(current);
 };
 function takeMessage(s){
  const job={draft:s.draft,files:s.files,contexts:s.contexts};
  s.draft='';s.files=[];s.contexts=[];
  if(current===s){input.value='';controls.files(s);}
  return job;
 }
 function renderQueue(s){
  if(current!==s)return;
  const list=q('.agent-queue');
  list.hidden=!s.queue.length;
  list.replaceChildren();
  for(const item of s.queue){
   const row=document.createElement('button');
   row.textContent=(item.steering?t('Отправляем'):s.paused?t('Отложено'):t('В очереди'))+' · '+item.draft.trim()+' ×';
   row.dataset.hint=t('Вернуть в поле ввода · {0}',item.draft);
   row.disabled=!!item.steering;
   row.onclick=()=>{
    s.queue.splice(s.queue.indexOf(item),1);
    s.draft=[item.draft,s.draft].filter(Boolean).join('\n');
    s.files=[...new Set([...item.files,...s.files])];
    s.contexts=[...item.contexts||[],...s.contexts||[]];
    input.value=s.draft;controls.files(s);renderQueue(s);status();input.focus();
   };
   list.append(row);
  }
 }
 function enqueue(s,job=takeMessage(s)){
  if(s===current)replies.clear();
  const answer=s.history.at(-1);
  job.steered=true;
  // Запоминаем место отправки до ожидания ответа turn/steer.
  if(s.agent==='codex'&&answer?.kind==='answer'){
   job.position={at:answer.text.length,after:answer.ops?.size||0};
  }
  s.queue.push(job);
  renderQueue(s);drain(s);
 }
 function drain(s){
  const item=s.queue[0];
  if(!item||item.steering||s.paused||s.stopping||s.pending||waitingPermission(s))return;
  if(!s.id){
   s.queue.shift();renderQueue(s);void run(false,'',s,item);return;
  }
  if(s.agent!=='codex'||!api().AgentSteer||s.permission||item.wait)return;
  item.steering=true;
  const id=s.id,ready=s.ready,part=s.history.at(-1);
  const position=item.position||{at:part.text.length,after:part.ops?.size||0};
  renderQueue(s);
  const text=messageWithFiles(item.draft.trim(),item.files);
  const steer=item.contexts?.length?withContext(api(),text,item.contexts).then(value=>{
   if(s.stopping||s.id!==id)return false;
   return api().AgentSteer(id,value);
  }):api().AgentSteer(id,text);
  steer.then(accepted=>{
   if(accepted){
    s.queue.splice(s.queue.indexOf(item),1);
    part.notes??=[];
    part.notes.push({kind:'question',steered:true,text:item.draft.trim(),files:item.files,snapshots:item.contexts?.map(c=>c.label),...position});
    draw(s,part);
   }else item.wait=ready===s.ready;
  }).catch(error=>{s.paused=true;s.status=agentError(error);}).finally(()=>{
   item.steering=false;
   renderQueue(s);
   if(s===current)status();
   drain(s);
  });
 }
 function append(s,kind,text,files,steered,contexts){
  const item={kind,text,files,steered,snapshots:contexts?.map(c=>c.label)};
  s.history.push(item);
  if(current===s){
   q('.agent-intro')?.remove();
   timeline.append(item);
  }
  return item;
 }
 function draw(s,item,from){
  if(current!==s||s.history.at(-1)!==item)return;
  pendingDraw=null;
  const scroll=log.scrollHeight-log.scrollTop-log.clientHeight<45;
  const body=log.lastElementChild.lastElementChild;
  if(from===undefined){
   clearTimeout(item.replyTimer);
   renderResponse(body,item,bubble);
   replies.update();
  }else{
   body.lastElementChild.append(item.text.slice(from));
   // При паузе в потоке запрос может ещё ждать уточнения. Не ждём
   // завершения хода и не запускаем Markdown-парсер на каждый токен.
   if(/[?？]/.test(item.text.slice(-4200))){
    item.replyTimer=setTimeout(()=>{
     if(!item.finished&&s===current)draw(s,item);
    },220);
   }
  }
  if(scroll)log.scrollTop=log.scrollHeight;
 }
 function scheduleDraw(s,item,from){
  if(s!==current)return;
  // Текст уже записан в историю. За кадр дописываем хвост одним узлом
  // и один раз проверяем прокрутку. Операция требует разметки всего ответа.
  if(pendingDraw){
   if(from===undefined)pendingDraw.from=undefined;
   return;
  }
  const frame=pendingDraw={from};
  requestAnimationFrame(()=>{
   if(pendingDraw===frame)draw(s,item,frame.from);
  });
 }
 function operation(s,event){
  const item=s.history.at(-1);
  if(!item||item.kind!=='answer')return;
  recordOperation(item,event);
  scheduleDraw(s,item);
 }
 function answer(s,text,outcome){
  const item=s.history.at(-1);
  clearTimeout(item.replyTimer);
  const from=item.text.length;
  item.text=outcome?text:item.text+text;
  if(outcome){item.outcome=outcome;item.finished=true;draw(s,item);return;}
  // Первый фрагмент показываем сразу, пока нет ожидающих операций.
  if(!from&&!pendingDraw)draw(s,item,from);
  else scheduleDraw(s,item,from);
 }
 function backgroundUpdate(s,event){
  const active=s.chat===event.chat;
  const chat=active?s:s.saved.get(event.chat);
  if(!chat)return;
  if(event.kind==='childStatus'||event.kind==='childOffline'){
   try{if(!saveChildProgress(chat,event.id,JSON.parse(event.text)))return;}catch{return;}
   const state=chat.childStates.get(event.id).state;
   if(state==='completed'||state==='unknown')pulse(chat,continuationWait);
   else if(state!=='running'||chat.work?.until)pulse(chat,0);
   indicate();
   if(active&&current===s){children(s);aside(s);}
   return;
  }
  if(event.kind==='backgroundActivity'){pulse(chat,continuationWait);return;}
  const history=chat.history;
  const chunk=event.kind==='backgroundChunk',tool=event.kind==='backgroundOperation';
  if(!chunk&&!tool&&history.some(item=>item.backgroundTurn===event.id))return;
  // У OpenCode после end_turn нет второго RPC с полным текстом.
  // Склеиваем только соседние фрагменты одного сообщения родителя.
  const last=history.at(-1);
  const same=tool?last?.backgroundTools:chunk&&!last?.backgroundTools&&last?.backgroundTurn===event.id;
  const item=same?last:{kind:'answer',text:'',finished:true,backgroundTurn:event.id,backgroundTools:tool};
  if(tool){
   try{recordOperation(item,JSON.parse(event.text));}catch{return;}
   item.changes=null;
  }else item.text+=event.text;
  if(tool)pulse(chat,continuationWait);
  if(chunk){
   // Первое сообщение после новой передачи может лишь объявлять запуск.
   // Следующий ответ обновит открытую историю, если нет живой подписки.
   if(!same&&last?.backgroundTools&&[...last.ops?.values()||[]].some(op=>op.state==='dispatched')){
    item.announcement=true;
   }
   const waiting=item.announcement&&[...chat.childStates?.values()||[]].some(p=>p.state==='unknown'&&!p.historyAnswer);
   pulse(chat,waiting?continuationWait:2000,!waiting);
  }
  if(!same)history.push(item);
  if(!active||current!==s)return;
  if(!same){
   timeline.append(item);
   replies.update();
  }else if(!item.frame){
   // Отрисовываем накопленные фрагменты раз в кадр. До следующего
   // кадра в ленту уже может добавиться другое сообщение.
   const body=log.lastElementChild.lastElementChild;
   item.frame=requestAnimationFrame(()=>{
    item.frame=null;
    if(current!==s||!body.isConnected)return;
    const follow=log.scrollHeight-log.scrollTop-log.clientHeight<45;
    renderResponse(body,item,bubble);
    replies.update();
    if(follow)log.scrollTop=log.scrollHeight;
   });
  }
 }
 window.runtime?.EventsOn?.('agent-update',event=>{
  const background=event.agent&&event.root;
  const s=background?sessions.get(event.agent+'\n'+event.root):requests.get(event.id);
  if(!s)return;
  if(background&&['backgroundAnswer','childStatus','childOffline','backgroundActivity','backgroundChunk','backgroundOperation'].includes(event.kind)){
   // Событие может обогнать возврат AgentSend. До него последний элемент
   // ленты нужен для записи основного ответа и ещё неизвестен ID нового чата.
   if(s.sending&&!((event.kind==='childStatus'||event.kind==='childOffline')&&s.chat)&&(s.chat===event.chat||!s.chat&&!s.saved.has(event.chat))){
    (s.pendingAnswers??=[]).push(event);
   }else backgroundUpdate(s,event);
   return;
  }
  if(event.kind==='permissionClosed'){
   if(background)registerPermission(s,event);
   notice.clear(event.id);
   if(s.answering?.id===event.id)s.answering=null;
   if(s.permission?.id===event.id)s.permission=null;
   indicate();if(current===s)status();
   if(event.chat===s.chat&&['opencode','deepseek'].includes(s.agent))drain(s);
   return;
  }
  if(event.kind==='session'&&s.sending){
   checkChat(s,event.text);
   s.startedChat=event.text;
   rememberChat(s,s.startedChat);
   return;
  }
  if(event.kind==='permission'&&!registerPermission(s,event))return;
  if(s.stopping)return;
  if((event.kind==='children'||event.kind==='childrenFailed')&&s.sending&&event.text===(s.chat||s.startedChat)){
   s.turnChildren=event.kind==='children';
   if(s===current)children(s);
   return;
  }
  if(event.kind==='usage'){
   try{s.usage=JSON.parse(event.text);controls.usage(s);}catch{}
   return;
  }
  if(event.kind==='text'&&!s.login){answer(s,event.text);return;}
  if(event.kind==='auth'&&s.login){s.url=event.text;s.status=t('Ожидаем подтверждения входа…');}
  if(event.kind==='permission'&&!s.login){
   if(!Array.isArray(event.choices)||event.choices.some(c=>typeof c?.value!=='string'||!c.value)){
    event={...event,choices:[]};
   }
   if(background){
    const name=event.chat===s.chat?s.title:s.saved.get(event.chat)?.title;
    event={...event,text:t('Чат · {0}',name||event.chat)+'\n'+event.text};
   }
   const automatic=trust.allows(s,event);
   s.permission=event;
   if(automatic)void decide(event,'once',s);
   else showPermission(s);
   return;
  }
  if(event.kind==='ready'){
   s.ready=true;
   if(s.queue.length){s.queue[0].wait=false;drain(s);}
   return;
  }
  if(event.kind==='operation'&&!s.login){
   try{operation(s,JSON.parse(event.text));}catch{}
   return;
  }
  indicate();
  if(s===current)status();
 });
 function checkChat(s,id){
  const chat=s.chat||s.startedChat;
  if(chat&&chat!==id)trust.reset(s);
 }
 async function run(isLogin,key='',s=current,queued=null){
  if(!s.root||s.id||s.pending||!isLogin&&(s.readOnly||waitingPermission(s)))return;
  const id=requestID();
  if(!isLogin&&!queued&&!s.draft.trim())return;
  s.restore=false;
  const job=isLogin?null:queued||takeMessage(s);
  const textBefore=job?.draft||'';
  const text=messageWithFiles(textBefore.trim(),job?.files||[]);
  if(isLogin)trust.reset(s);
  if(s===current)dismiss();
  let success=false;
  if(!queued)s.paused=false;
  s.status=isLogin?t('Запрашиваем авторизацию…'):'';
  s.ready=false;
  s.id=id;s.login=isLogin;s.sending=!isLogin;s.stopping=false;
  requests.set(id,s);
  indicate();
  if(!isLogin){
   // Выбираем один раз при запуске, в том числе для сообщения из очереди.
   clearTimeout(s.work?.timer);
   s.work={id,indicator:indicators.pick()};
   append(s,'question',textBefore.trim(),job.files,job.steered,job.contexts);
   append(s,'answer','');
   if(current===s&&!queued)input.focus();
  }
  if(current===s)status();
  try{
   if(isLogin){
    const withKey=!!key;
    const pending=api().AgentLogin(id,s.agent,s.root,key);
    key='';
    await pending;
    writePreference(chatKey(s.agent,s.root),'');
    switchChat(s,'','',[]);
    s.saved.clear();s.needsLogin=false;
    s.status=withKey?t('Ключ передан клиенту. Проверка при первом запросе.'):t('Вход выполнен');
   }else{
    const prompt=job.contexts?.length?await withContext(api(),text,job.contexts):text;
    if(s.stopping)throw Error(t('Остановлено.'));
    const result=await api().AgentSend(id,s.agent,s.root,prompt,s.chat);
    checkChat(s,result.chat);
    s.chat=result.chat;s.needsLogin=false;
    rememberChat(s,s.chat);
    // Уведомление об отказе может прийти уже после ответа Wails.
    s.hasChildren||=!!result.hasChildren;
    s.newDraft=null;
    s.title||=textBefore.trim().split('\n')[0].slice(0,120);
    const dispatched=[...s.history.at(-1).ops?.values()||[]].some(op=>op.state==='dispatched');
    answer(s,result.text||(dispatched?t('Задание передано'):t('Готово')),dispatched?'dispatched':'completed');
    if(!s.paused)s.status='';
    success=true;
   }
  }catch(error){
   s.paused=true;
   if(loginRequired(error))s.needsLogin=true;
   s.status=s.stopping?t('Остановлено.'):agentError(error);
   if(s.stopping&&s.startedChat&&!s.chat){
    s.chat=s.startedChat;s.newDraft=null;
    s.title=textBefore.trim().split('\n')[0].slice(0,120);
   }
   const partial=s.history.at(-1);
   if(!isLogin&&(partial.notes?.length||partial.ops?.size||partial.text||s.stopping&&(s.startedChat||s.queue.length))){
    // Уже начатый вопрос остаётся в ленте, иначе он склеится с замечанием из очереди.
    answer(s,partial.text||(s.stopping?t('Остановлено.'):''),s.stopping?'interrupted':'failed');
   }else if(!isLogin){
    s.history.splice(-2);
    if(!s.draft&&!s.files.length&&!s.contexts?.length){s.draft=textBefore;s.files=job.files;s.contexts=job.contexts;}
    else s.queue.unshift(job);
    if(s===current){log.lastElementChild.remove();log.lastElementChild.remove();input.value=s.draft;}
   }
  }finally{
   notice.clear(id);
   requests.delete(id);
   indicate();
   if(s.permission?.id===id)s.permission=null;
   // При ошибке первого хода следующий запрос может создать другой чат.
   if(!s.chat)trust.reset(s);
   s.id=s.url=s.startedChat=null;s.login=false;s.stopping=false;s.sending=false;
   s.turnChildren=false;
   if(!s.chat)s.hasChildren=false;
   for(const event of s.pendingAnswers||[])backgroundUpdate(s,event);
   s.pendingAnswers=null;
   const changes=s.nextSettings;
   s.nextSettings=null;
   if(changes?.size){
    if(success){
     // Смена модели меняет доступные варианты скорости и рассуждения.
     const ordered=[...changes].sort(([a],[b])=>Number(b==='model')-Number(a==='model'));
     if(!await controls.refresh(s,ordered))s.paused=true;
    }else{
     s.status+=' '+t('Новые параметры не применены.');
     controls.renderOptions(s);
    }
   }
   if(s===current){controls.files(s);renderQueue(s);status();if(isLogin&&panel.contains(document.activeElement))input.focus();}
   if(success)drain(s);
  }
 }
 submit.onclick=event=>{
  // Второй щелчок не останавливает запрос, если распознавание уже завершилось.
  if(event?.detail>1)return;
  if(voice.active)return voice.finish();
  if(!current.id)return run(false);
  const s=current;
  trust.reset(s);
  s.stopping=true;s.paused=true;s.status=t('Останавливаем…');status();
  api().AgentStop(s.id).catch(()=>{s.stopping=false;s.status=t('Не удалось остановить запрос');status();});
 };
 function switchChat(s,id,title,lines){
  trust.reset(s);
  if(s===current)voice.cancel();
  const previous={title:s.title,history:s.history,work:s.work,childStates:s.childStates,hasChildren:s.hasChildren,draft:s.draft,files:s.files,contexts:s.contexts,usage:s.usage,queue:s.queue,updated:Date.now()/1000};
  if(s.chat)s.saved.set(s.chat,previous);
  else if(!s.restoring)s.newDraft=previous;
  // Набранный во время восстановления текст и вложения остаются в поле.
  const cached=s.restoring?previous:id?s.saved.get(id):s.newDraft;
  s.restore=false;
  s.chat=id;
  rememberChat(s,id);
  s.title=title;
  s.history=lines??cached?.history??[];
  s.work=id&&!lines?cached?.work:null;
  s.childStates=id&&!lines?cached?.childStates:null;
  s.hasChildren=!!id&&!!(lines?lines[0]?.hasChildren:cached?.hasChildren);
  s.readOnly=!!s.history[0]?.readOnly;
  s.draft=cached?.draft||'';
  s.files=cached?.files||[];s.contexts=cached?.contexts||[];s.queue=cached?.queue||[];s.paused=!!s.queue.length;
  s.usage=cached?.usage;s.controls=[];s.configError='';
  s.status='';
  if(s===current){
   dismiss();renderChat();
   if(s.restoring)return;
   if(!s.disconnecting&&!s.readOnly)controls.refresh(s);
   input.focus();
  }
 }
 q('.agent-new').onclick=()=>{
  if(!current.id)switchChat(current,'','',[]);
 };
 // OpenCode и DeepSeek видят одну историю CLI, хотя черновики у них
 // раздельные. Меняем только указанный ID в том же каталоге после успеха.
 async function changeChat(s,chat,action,title){
  const peer={opencode:'deepseek',deepseek:'opencode'}[s.agent];
  const related=[s];
  const other=peer&&sessions.get(peer+'\n'+s.root);
  if(other)related.push(other);
  if(current!==s||history.hidden||s.choices.get(chat.id)!==chat)throw Error(t('Обновите список чатов'));
  if(related.some(item=>item.id||item.pending||item.permission||item.queue[0]?.steering))throw Error(t('Дождитесь окончания запроса клиента'));
  s.pending=true;status();
  try{
   await api().AgentChangeChat(requestID(),s.agent,s.root,chat.id,action,title);
   if(action==='delete'){
    for(const name of [s.agent,peer]){
     if(name&&readPreference(chatKey(name,s.root))===chat.id)writePreference(chatKey(name,s.root),'');
    }
   }
  }finally{s.pending=false;if(s===current)status();}
  for(const item of related){
   if(action==='rename'){
    const saved=item.saved.get(chat.id);
    if(saved)saved.title=title;
    if(item.chat===chat.id)item.title=title;
    const choice=item.choices?.get(chat.id);
    if(choice)choice.title=title;
   }else{
    item.choices?.delete(chat.id);
    if(item.chat===chat.id)switchChat(item,'','',[]);
    item.saved.delete(chat.id);
   }
  }
  if(related.includes(current))status();
 }
 function addChat(s,chat){
  const button=document.createElement('button');
  const label=document.createElement('span');
  label.textContent=button.dataset.hint=chat.title;
  button.append(label);
  if(chat.updated>0){
   const date=document.createElement('small');
   date.textContent=new Date(chat.updated*1000).toLocaleDateString(locale);
   button.append(date);
  }
  button.setAttribute('aria-pressed',String(s.chat===chat.id));
  button.oncontextmenu=e=>{
   if(s!==current||s.id||s.pending||!api()?.AgentChangeChat){e.preventDefault();return;}
   chatMenu(e,button,chat,s,async(action,title)=>{
    await changeChat(s,chat,action,title);
    if(s!==current||!button.isConnected)return;
    if(action==='rename'){label.textContent=button.dataset.hint=title;return button;}
    const next=button.nextElementSibling||button.previousElementSibling;
    button.remove();
    if(!list.children.length)list.textContent=t('Чатов на этой странице нет');
    return history.hidden?input:next||(!more.hidden?more:chats);
   });
  };
  button.onclick=()=>openChat(s,chat);
  list.append(button);
 }
 async function openChat(s,chat){
  if(s.id||s.pending||s!==current)return;
  trust.reset(s);
  voice.cancel();
  dismiss();
  s.id=requestID();s.status=t('Открываем чат…');status();
  try{
   const lines=await api().AgentLoad(s.id,s.agent,s.root,chat.id);
   switchChat(s,chat.id,chat.title,lines);
  }catch(error){if(loginRequired(error))s.needsLogin=true;s.status=agentError(error);}
  finally{s.id=null;s.stopping=false;if(current===s)status();}
 }
 async function fetchChats(cursor=''){
  const s=current;
  if(s.id)return;
  voice.cancel();
  if(!cursor){
   dismiss();
   list.textContent=t('Загружаем чаты…');
   history.hidden=false;
   chats.setAttribute('aria-expanded','true');
   s.choices=new Map();
  }
  more.hidden=true;
  s.id=requestID();status();
  try{
   const page=await api().AgentChats(s.id,s.agent,s.root,cursor);
   if(current!==s||history.hidden)return;
   s.canRename=page.canRename;s.canDelete=page.canDelete;
   for(const chat of page.chats||[])s.choices.set(chat.id,chat);
   for(const [id,item] of s.saved){
    if(!s.choices.has(id))s.choices.set(id,{id,title:item.title,updated:item.updated});
   }
   if(s.chat&&!s.choices.has(s.chat))s.choices.set(s.chat,{id:s.chat,title:s.title,updated:Date.now()/1000});
   const offset=cursor?history.scrollTop:0;
   list.replaceChildren();
   for(const chat of [...s.choices.values()].sort((a,b)=>b.updated-a.updated))addChat(s,chat);
   if(!list.children.length)list.textContent=t('Чатов в этом каталоге пока нет');
   more.hidden=!page.cursor;
   more.onclick=()=>fetchChats(page.cursor);
   history.scrollTop=offset;
   if(!cursor)list.querySelector('button')?.focus();
  }catch(error){
   if(loginRequired(error))s.needsLogin=true;
   if(s===current)list.textContent=agentError(error);
  }finally{s.id=null;s.stopping=false;if(current===s)status();}
 }
 chats.onclick=()=>history.hidden?fetchChats():hideHistory();
 q('.agent-disconnect').onclick=async()=>{
  const s=current;
  if(s.id)return;
  trust.reset(s);
  s.disconnecting=true;status();
  dismiss();
  try{
   await api().AgentReset(s.agent,s.root);
   writePreference(chatKey(s.agent,s.root),'');
   switchChat(s,'','',[]);
   s.saved.clear();indicate();s.usage=null;s.needsLogin=false;controls.usage(s);
  }catch(error){s.status=agentError(error);}
  finally{s.disconnecting=false;if(current===s)status();}
 };
 login.onclick=()=>{
  const show=auth.hidden;
  dismiss();
  auth.hidden=!show;
  q('.agent-key').hidden=agent!=='qwen';
  q('.agent-auth p').textContent=t('Вход начнёт новый сеанс.')+' '+(agent==='qwen'?t('При запросе ссылки Qwen Code может сбросить прежнюю авторизацию CLI.'):t('Подтвердите вход в Codex через браузер.'));
  if(show)q('.agent-browser').focus();
 };
 q('.agent-browser').onclick=()=>run(true);
 q('.agent-key button').onclick=()=>{if(secret.value.trim())run(true,secret.value.trim());else secret.focus();};
 q('.agent-link button').onclick=async()=>{
  const s=current;
  try{
   if(window.runtime?.ClipboardSetText){
    if(await window.runtime.ClipboardSetText(s.url)===false)throw Error();
   }else await navigator.clipboard.writeText(s.url);
   if(s.url)s.status=t('Ссылка скопирована. Ожидаем входа…');
  }catch{
   if(s===current&&s.url){q('.agent-link input').select();s.status=t('Скопируйте ссылку вручную');}
  }
  status();
 };
 function showPermission(s,notify=true){
  const focused=s===current&&document.hasFocus()&&!panel.hidden&&
   (panel.contains(document.activeElement)||picker.contains(document.activeElement));
  if(notify&&!focused)notice.show(s.permission.id,names[s.agent]+' · '+last(s.root));
  indicate();
  if(s===current){
   status();
   if(focused&&(notify||document.activeElement===input)){dismiss();permission.focus();}
  }
 }
 async function decide(request,choice,automaticFor){
  const s=automaticFor||current;
  if(!s||s.permission!==request||s.stopping)return;
  notice.clear(request.id);
  s.permission=null;s.answering=request;
  if(!automaticFor){indicate();status();input.focus();}
  else if(s===current)updateSend();
  try{
   if(!await api().AgentAnswer(request.id,request.ticket,choice))throw Error();
   drain(s);
  }catch{
   if(s.answering!==request||(!request.agent&&s.id!==request.id)||s.permission||s.stopping)return;
   s.permission=request;
   request.error=t('Не удалось передать решение. Повторите выбор.');
   showPermission(s,!!automaticFor);
  }finally{
   if(s.answering===request&&!waitingPermission(s)){
    s.answering=null;
    if(s===current)replies.update();
   }
  }
 }
 const restoreLayout=panelLayout(panel,readPreference,writePreference,dismiss);
 return {sync,agentName,editName:agentName.editName,externalDrop:transfer.externalDrop,tabDrop:transfer.tabDrop,clearDrop:transfer.clear};
}
