import {t, tError, locale} from './i18n.js';
import {chatIcon} from './agent-cards.js';

const states={created:t('Запуск'),running:t('В работе'),completed:t('Завершено'),failed:t('Ошибка'),interrupted:t('Прервано'),unknown:t('Ждём статус'),offline:t('Связь с OpenCode потеряна')};
const stages={answer:t('Пишет ответ'),thinking:t('Обрабатывает запрос'),tool:t('Вызов инструмента'),toolDone:t('Инструмент завершён'),toolFailed:t('Ошибка инструмента'),resumed:t('Повтор запроса')};
export const continuationWait=90000;
const live=p=>p?.state==='created'||p?.state==='running';
const reused=p=>p?.state==='unknown'&&p.stage==='reused';
const observations={question:t('Задание в истории'),tool:t('Инструмент без результата'),toolDone:t('Инструмент завершён'),toolFailed:t('Ошибка инструмента'),answer:t('Ответ в истории')};
const checks=[5000,10000,25000,50000,85000];
export const runningChildren=chat=>[...chat.childStates?.values()||[]].filter(live);

// Список, чтение истории и поток ACP могут обгонять друг друга.
export function saveChildProgress(chat,id,p){
 if(!p||!Object.hasOwn(states,p.state)||!Number.isSafeInteger(p.seq)||p.seq<1)return false;
 chat.childStates??=new Map();
 if(chat.childStates.get(id)?.seq>=p.seq)return false;
 chat.childStates.set(id,p);
 chat.hasChildren=true;
 return true;
}

function activity(p){
 if(p?.state==='unknown'){
  if(reused(p))return observations[p.observation]||t('Старый чат без событий');
  if(p.historyAnswer)return t('В истории есть ответ');
  const time=new Date(p.updated).toLocaleTimeString(locale);
  return Date.now()-p.updated<continuationWait?t('Ждём статус с {0}',time):t('Нет статуса с {0}',time);
 }
 if(!live(p))return states[p?.state]||'';
 const minutes=Math.floor((Date.now()-p.updated)/60000);
 const silence=minutes>0?t('Нет событий {0} мин',minutes.toLocaleString(locale)):'';
 if(p.stage==='retry'){
  const code=p.http?'HTTP '+p.http+' · ':'';
  const when=p.retryAt?new Date(p.retryAt).toLocaleTimeString(locale):'';
  if(p.retryAt>Date.now())return code+t('Повтор в {0}',when);
  return code+(silence||t('Ожидаем ответ'));
 }
 return silence||stages[p.stage]||states[p.state];
}

// Для старого ID после перезапуска OpenCode может не прислать ни одного
// события. Сверяем только это поручение, пока панель открыта и клиент свободен.
export function setupChildren(panel,api,active,requestID,status,openChat){
 const group=panel.querySelector('.agent-children');
 const list=group.querySelector('.agent-children-list');
 const header=group.querySelector('summary'),log=panel.querySelector('.agent-log');
 const cards=new Map(),refresh=new Set();
 let owner,chat,timer,waiting=false;
 function sync(s,checkHistory=false){
  clearTimeout(timer);
  const parent=s?.chat||s?.startedChat;
  const visible=!!parent&&(s.hasChildren||s.turnChildren)&&['opencode','deepseek'].includes(s.agent)&&!!api()?.AgentChildren;
  if(owner!==s||chat!==parent||!visible&&!group.hidden){
   group.open=false;list.replaceChildren();cards.clear();refresh.clear();
   owner=s;chat=parent;waiting=false;
  }
  group.hidden=!visible;
  if(!visible)return;
  const atBottom=group.open&&group.scrollHeight-group.scrollTop-group.clientHeight<8;
  const values=[...s.childStates?.values()||[]];
  const running=runningChildren(s);
  const problem=values.filter(p=>!p.historyAnswer&&['failed','interrupted','unknown','offline'].includes(p.state)).sort((a,b)=>b.seq-a.seq)[0];
  const pending=running.find(p=>p.stage==='retry'||Date.now()-p.updated>=60000);
  const latest=values.reduce((a,b)=>a?.seq>b.seq?a:b,null);
  const label=running.length&&s.permission?.chat===parent?t('Нужно разрешение'):
   running.length?(pending?activity(pending):t('В работе · {0}',running.length.toLocaleString(locale))):activity(problem||latest);
  header.textContent=t('Субагенты')+(label?' · '+label:'');
  if(running.length||values.some(p=>p.state==='unknown'&&!p.historyAnswer&&Date.now()-p.updated<continuationWait)){
   timer=setTimeout(()=>{
    if(panel.hidden||active()!==s||chat!==parent)return;
    sync(s);
    if(s.id||s.pending||s.permission||s.answering||s.draft||s.queue.length||s.chat!==parent)return;
    for(const [id,p] of s.childStates){
     const elapsed=Date.now()-p.updated;
     if(!reused(p)||p.historyAnswer||elapsed>=continuationWait||!checks.some(ms=>ms>(p.checked||0)&&ms<=elapsed))continue;
     const card=cards.get(id);
     load(group.open&&card?.node.open?card.body:null,id,parent,true);
     break;
    }
   },5000);
  }
  if(!group.open)return;
  for(const [id,card] of cards){
   const progress=s.childStates?.get(id),state=progress?.state;
   const description=progress?.stage==='retry'&&progress.retryAt>Date.now()&&progress.attempt?t('Попытка {0}',progress.attempt.toLocaleString(locale)):activity(progress);
   card.badge.textContent=description?' · '+description:'';
   const unknown=state==='unknown';
   if(checkHistory&&unknown&&!progress.historyAnswer&&card.node.open)refresh.add(card);
   card.dots.hidden=(!live(progress)&&!unknown)||s.permission?.chat===parent;
   card.dots.classList.toggle('uncertain',unknown);
   card.dots.setAttribute('aria-label',unknown?t('Статус не подтверждён'):t('Субагент работает'));
   card.reload.hidden=!unknown;
   card.reload.textContent=unknown?t('Обновить'):'';
   card.reload.disabled=!!s.id||!!s.pending;
   for(const dot of card.dots.querySelectorAll('i'))dot.hidden=unknown&&(progress.historyAnswer||Date.now()-progress.updated>=continuationWait);
   if(!card.dots.hidden){
    const stamp=unknown&&card.updated?card.updated:progress.updated;
    const time=new Date(stamp).toLocaleTimeString(locale);
    card.time.textContent=unknown?(card.updated?t('Чат обновлён в {0}',time):t('Передано в {0}',time)):t('Последнее событие в {0}',time);
   }
   if(card.state===state&&(!unknown||card.seq===progress.seq))continue;
   card.state=state;card.seq=progress?.seq;
   if(card.node.open&&state!=='created'&&state!=='offline')refresh.add(card);
  }
  if(atBottom)group.scrollTop=group.scrollHeight;
  // Дожидаемся освобождения клиента, в том числе при уведомлении
  // во время чтения предыдущего снимка.
  if(s.id||s.pending||(!waiting&&!refresh.size))return;
  queueMicrotask(()=>{
   if(!group.open||s!==owner||chat!==parent||s.id||s.pending)return;
   if(waiting){waiting=false;load(list);return;}
   for(const card of refresh){
    refresh.delete(card);
    if(card.node.open&&card.node.isConnected){
     load(card.body,card.id,card.parent,true);return;
    }
   }
  });
 }
 async function load(target,child='',parentID,updating=false){
  const s=owner,parent=chat;
  if(!s||active()!==s||!parent||group.hidden||target&&!target.isConnected)return;
  if(s.id||s.pending){
   if(child&&cards.has(child))refresh.add(cards.get(child));
   else waiting=true;
   if(target)target.textContent=t('Загрузим после завершения запроса.');
   return;
  }
  const previous=s.childStates?.get(child);
  if(reused(previous))previous.checked=Date.now()-previous.updated;
  if(!child){cards.clear();refresh.clear();}
  s.pending=s.loadingChildren=true;status();
  if(!updating)target.textContent=t('Загружаем…');
  try{
   const records=await api().AgentChildren(requestID(),s.agent,s.root,parent,child);
   if(active()!==s||owner!==s||s.chat!==parent||target&&!target.isConnected)return;
   const follow=log.scrollHeight-log.scrollTop-log.clientHeight<45;
   const followChild=group.scrollHeight-group.scrollTop-group.clientHeight<45;
   for(const row of records||[]){
    if(!child||row.id===child&&row.parent===parentID)saveChildProgress(s,row.id,row.progress);
   }
   if(child){
    const record=records?.find(row=>row.id===child&&row.parent===parentID);
    const lines=record?.lines;
    const progress=s.childStates?.get(child);
    // Старый ответ и поздний снимок предыдущего поручения не подходят.
    if(progress?.state==='unknown'&&progress===previous){
     if(reused(progress)){
      if(record?.progress?.seq===progress.seq){
       progress.observation=record.observation;
       progress.historyAnswer=record.observation==='answer';
      }
     }else progress.historyAnswer=lines?.at(-1)?.kind==='answer';
    }
    if(!target||updating&&progress!==previous)return;
    target.replaceChildren();
    if(record?.updated)cards.get(child).updated=record.updated;
    if(!lines?.length)target.textContent=t('Пока нет сохранённых сообщений.');
    for(const line of lines||[]){
     const message=document.createElement('div');
     message.className=line.kind==='question'?'agent-question':'agent-child-answer';
     message.textContent=line.text;
     if(line.kind==='question'){
      const badge=chatIcon('prompt',t('Запрос'));
      badge.tabIndex=0;
      message.prepend(badge);
     }
     target.append(message);
    }
    if(reused(progress)){
     const note=document.createElement('div');
     note.className='agent-child-note';
     note.textContent=progress.historyAnswer?t('Ответ сохранён. OpenCode не сообщил о завершении.'):
      progress.observation==='tool'?t('У вызова нет результата. Возможно, OpenCode ждёт разрешения, которое не пришло в окно.'):
      progress.observation?t('Старый чат. Видна только история, события и запросы прав могут не прийти.'):
      t('Последнее поручение пока не удалось сверить с историей.');
     if(progress.historyAnswer&&record?.canReload){
      const reload=document.createElement('button');
      reload.textContent=t('Обновить основной чат');
      reload.onclick=()=>openChat(s,{id:parent,title:s.title});
      note.append(reload);
     }else if(!progress.historyAnswer)note.textContent+=' '+t('Для следующего задания попросите создать нового субагента без прежнего sessionID.');
     target.append(note);
    }else if(progress?.state==='unknown'&&lines?.at(-1)?.kind==='question'){
     const note=document.createElement('div');
     note.textContent=t('В истории пока нет ответа. OpenCode не передал текущий статус. После переподключения запрос разрешения тоже может не прийти.');
     target.append(note);
    }
   }else{
    target.replaceChildren();
    // Адаптер возвращает родителей раньше вложенных заданий.
    for(const row of records||[]){
     const container=row.parent===parent?list:cards.get(row.parent)?.node;
     if(!container||row.id===parent||cards.has(row.id))continue;
     const node=document.createElement('details'),label=document.createElement('summary');
     const body=document.createElement('div'),badge=document.createElement('span');
     const name=document.createElement('span');
     name.className='agent-child-title';
     name.textContent=name.title=row.title||row.id;
     label.append(chatIcon('subagent',t('Субагент')),name,badge);
     const dots=document.createElement('div'),time=document.createElement('span');
     dots.className='agent-child-typing';
     dots.setAttribute('role','status');
     dots.setAttribute('aria-live','off');
     const reload=document.createElement('button');
     reload.onclick=()=>load(body,row.id,row.parent,true);
     dots.append(document.createElement('i'),document.createElement('i'),document.createElement('i'),time,reload);
     // Индикатор не входит в историю. При обновлении сообщений он остаётся на месте.
     node.append(label,body,dots);
     node.ontoggle=()=>{if(node.open)load(body,row.id,row.parent);};
     container.append(node);
     cards.set(row.id,{node,body,badge,dots,time,reload,updated:row.updated,id:row.id,parent:row.parent});
    }
    if(!list.children.length){
     if(runningChildren(s).length)list.textContent=t('OpenCode ещё не вернул список заданий. Сверните и снова раскройте раздел.');
     else s.hasChildren=false;
    }
   }
   if(followChild&&child)group.scrollTop=group.scrollHeight;
   if(follow)log.scrollTop=log.scrollHeight;
  }catch(error){if(target)target.textContent=tError(error);}
  finally{
   s.pending=s.loadingChildren=false;
   if(active()===s)status();
  }
 }
 group.ontoggle=()=>{if(group.open)load(list);else{waiting=false;refresh.clear();}};
 return sync;
}
