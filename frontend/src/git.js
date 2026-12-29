import {t,tError,locale} from './i18n.js';
import {ui} from './ide-zoom.js';
import {logError} from './system-log.js';
import './git.css';
import {gitToolWindow} from './git-tool-window.js';
import {el,button,splitter} from './git-widgets.js';
import {mergeView} from './git-merge-view.js';
import {gitIcon as icon} from './git-icons.js';
import { gitColor } from './git-status.js';
import {gitPreview} from './git-preview.js';

const operations=['Fetch','Log','Clone','Merge','Rollback','Pull','Commit','Push'];
export const gitMenu=[[t('Ветки и теги…'),'gitBranches',''],...operations.map(name=>[name==='Log'?t('Log и Console'):name+'…','git'+name,''])];
const commands=new Map([['gitBranches','branches'],...operations.map(name=>['git'+name,name])]);

function tool(name,click,glyph=name){
 const b=button('',click,'git-icon',glyph);b.dataset.hint=name;b.setAttribute('aria-label',name);return b;
}
function input(label,value='',placeholder=''){
 const e=el('input');e.value=value;e.placeholder=placeholder;e.autocomplete='off';e.spellcheck=false;e.setAttribute('aria-label',label);return e;
}
function field(name,control){
 const label=el('label','git-field',name);label.append(control);return label;
}
function choice(label,items,value){
 const select=el('select');select.setAttribute('aria-label',label);
 for(const [key,text] of items)select.add(new Option(text,key));
 if(value!=null)select.value=value;
 return select;
}
function check(text,checked){
 const box=input(text);box.type='checkbox';box.checked=checked;
 const label=el('label','git-check',text);label.prepend(box);return {box,label};
}
const changeNames={modified:t('Изменён'),added:t('Создан'),untracked:t('Не в Git'),deleted:t('Удалён'),ignored:t('Исключён'),conflict:t('Конфликт')};
const unmerged=status=>/U/.test(status)||status==='AA'||status==='DD';
const conflictFiles=info=>info.merge?(info.merge.changes||[]).filter(c=>unmerged(c.status)).map(c=>c.path):info.conflicts||[];
function commitBadge(line,status){
 const kind=unmerged(status)?'conflict':gitColor(status);
 line.dataset.gitStatus=kind;
 const badge=el('span','git-badge',changeNames[kind]);
 badge.dataset.hint=badge.textContent+' · Git: '+status;
 return badge;
}

// Долю списка запоминаем только на время жизни окна. Пределы в CSS
// пересчитываются и при изменении размеров самого диалога.
function splitGrid(grid,list,preview){
 grid.append(list,splitter(grid,list),preview);
}

// Края остаются на месте при прокрутке содержимого. Захват указателя
// позволяет довести движение до конца, даже если мышь вышла за окно.
function resizeGitDialog(popup){
 popup.classList.add('git-resizable');
 const body=el('div','git-resize-body');
 body.append(...popup.childNodes);popup.append(body);
 const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
 for(const side of ['n','s','e','w','ne','nw','se','sw']){
  const grip=el('div','git-resize');
  grip.dataset.side=side;grip.setAttribute('aria-hidden','true');
  grip.onpointerdown=e=>{
   if(e.button!==0||!e.isPrimary)return;
   e.preventDefault();
   grip.setPointerCapture(e.pointerId);
   const r=ui.rect(popup);
   const minWidth=Math.min(popup.classList.contains('git-merge')?720:440,r.width),minHeight=Math.min(340,r.height);
   grip.onpointermove=move=>{
    if(move.pointerId!==e.pointerId)return;
    const dx=ui.px(move.clientX-e.clientX),dy=ui.px(move.clientY-e.clientY);
    const left=side.includes('w')?clamp(r.left+dx,8,r.right-minWidth):r.left;
    const right=side.includes('e')?clamp(r.right+dx,r.left+minWidth,ui.width-8):r.right;
    const top=side.includes('n')?clamp(r.top+dy,8,r.bottom-minHeight):r.top;
    const bottom=side.includes('s')?clamp(r.bottom+dy,r.top+minHeight,ui.height-8):r.bottom;
    popup.style.setProperty('--git-dialog-x',left+'px');
    popup.style.setProperty('--git-dialog-y',top+'px');
    popup.style.setProperty('--git-dialog-width',right-left+'px');
    popup.style.setProperty('--git-dialog-height',bottom-top+'px');
    popup.classList.add('git-sized');
   };
  };
  grip.onlostpointercapture=()=>{grip.onpointermove=null;};
  popup.append(grip);
 }
}
const short=hash=>hash?.slice(0,7)||'';
const head=info=>info.branch||'HEAD '+short(info.head);
const age=time=>{
 if(!time)return '';
 const seconds=Math.max(0,Date.now()/1000-time);
 for(const [n,unit] of [[31536000,'year'],[2592000,'month'],[604800,'week'],[86400,'day'],[3600,'hour'],[60,'minute']]){
  if(seconds>=n)return new Intl.RelativeTimeFormat(locale).format(-Math.floor(seconds/n),unit);
 }
 return t('только что');
};
const groups=[['heads','branches','branch'],['remotes','remote branches','cloud'],['tags','tags','tag']];
const refData=ref=>ref?{ref:ref.id,hash:ref.hash}:{};
const recentCount=5;

export function setupGit({api,terminal,beforeShow,projects,busy,execute,dirty,notice,onLineBase,onRevision,readPreference,writePreference}){
 const lastMessages=new Map();
 const messageKey=root=>'stroka.git-commit-message:'+root;
 const bar=el('div','git-bar');bar.hidden=true;bar.setAttribute('role','group');bar.setAttribute('aria-label','Git');
 document.querySelector('footer').prepend(bar);
 const popup=el('dialog','git-dialog');popup.id='git-dialog';document.body.append(popup);
 const code=gitPreview();
 const repo=el('span','git-repo'),branch=el('span','git-branch');
 const toggle=button('',()=>open('branches'),'git-toggle');
 toggle.setAttribute('aria-haspopup','dialog');
 toggle.append(icon('repo'),repo,icon('branch'),branch);
 bar.append(toggle);
 const logButton=tool(t('Log и Console'),()=>panel.toggle(),'Log');
 logButton.setAttribute('aria-controls','git-panel');logButton.setAttribute('aria-expanded','false');
 for(const name of operations)bar.append(name==='Log'?logButton:tool(name,()=>open(name)));
 const abort=tool('Abort Merge',()=>open('Abort Merge'),'abort');
 abort.classList.add('git-abort');
 const panel=gitToolWindow({api,terminal,beforeShow,readPreference,writePreference,logButton,age,showPatch});
 let file='',snapshot,revision=0,view=0,working=false,queued=false,resolver;
 let trackLines=false,baseHead=null,baseInHead=false;
 function clearBase(){
  if(baseHead!==null)onLineBase(null);
  baseHead=null;baseInHead=false;
 }
 const menuItems=[...document.querySelectorAll('nav [data-command]')].filter(item=>commands.has(item.dataset.command));
 let menuEnabled,menuWrite=Promise.resolve();
 function updateMenu(enabled){
  if(menuEnabled===enabled)return;
  menuEnabled=enabled;
  for(const item of menuItems)item.disabled=!enabled&&item.dataset.command!=='gitClone';
  if(!api()?.SetGitMenuEnabled)return;
  // Не даём запоздалому вызову моста активировать Git для чужой вкладки.
  menuWrite=menuWrite.then(()=>{
   if(menuEnabled===enabled)return api().SetGitMenuEnabled(enabled);
  }).catch(error=>{menuEnabled=undefined;notice(tError(error));});
 }
 function paint(){
  bar.hidden=!snapshot?.root;
  panel.sync(file,snapshot);
  if(snapshot?.canAbortMerge||snapshot?.merge&&conflictFiles(snapshot).length){
   if(!abort.isConnected)bar.append(abort);
  }else if(abort.isConnected)abort.remove();
  onRevision(file,bar.hidden?'':snapshot.head||'');
  updateMenu(!bar.hidden);
  if(bar.hidden)return;
  repo.textContent=snapshot.name;
  branch.textContent=head(snapshot)+(snapshot.dirty||dirty(snapshot.root)?'*':'');
  toggle.dataset.hint=snapshot.root+' · '+head(snapshot);
 }
 // Ответ со старой вкладки не должен показывать ветку другого репозитория.
 function accept(path,info,fresh){
  if(file!==path)return;
  if(fresh){void refresh(info);return;}
  if(!info&&snapshot){revision++;clearBase();}
  snapshot=info;paint();
 }
 async function refresh(value){
  if(!value&&projects()){projects().request([file]);return;}
  const key=++revision;
  if(!file||!api()?.GitInfo)return;
  try{
   const next=value||await api().GitInfo(file,false);
   if(revision!==key)return;
   snapshot=next;paint();
   if(!next?.root||!trackLines||!api().GitLineBase){clearBase();return;}
   const head=next.head||'';
   // Добавление и снятие с индекса меняют наличие базы без смены HEAD.
   // Только у файла из коммита база остаётся неизменной до следующей версии.
   if(baseHead===head&&baseInHead)return;
   if(baseHead!==head)clearBase();
   try{
    const value=await api().GitLineBase(file);
    if(revision!==key)return;
    // У прежнего моста и автономных стендов база была строкой.
    const base=typeof value==='string'?{text:value,inHead:!!value}:value;
    if(typeof base?.text!=='string'){clearBase();return;}
    if(baseHead===head&&!base.inHead)return;
    baseHead=head;baseInHead=base.inHead;
    onLineBase(base.text,head,base.inHead);
   }catch{/* Ошибка чтения базы не скрывает ветку и кнопки Git. */}
  }catch(error){if(revision===key){snapshot=null;paint();clearBase();notice(tError(error));}}
 }
 function sync(path,lines){
  if(path===file&&trackLines===lines){paint();return;}
  file=path;trackLines=lines;snapshot=null;revision++;paint();clearBase();
  if(projects())return;
  // Восстановление сессии активирует несколько вкладок подряд.
  if(!queued){queued=true;queueMicrotask(()=>{queued=false;void refresh();});}
 }
 window.addEventListener('focus',()=>{if(!projects()&&!popup.open&&!busy())void refresh();});
 let onExternal;
 function notify(root,refs){if(refs)panel.changed(root);if(!working&&popup.open)onExternal?.(root);}
 function showPatch(file,root,entry,change){
  if(popup.open||working)return;
  screen(short(entry.hash)+' · '+change.path);
  popup.classList.add('git-log-patch');
  const target=el('pre','git-preview');
  popup.append(target,button(t('Закрыть'),close));
  resizeGitDialog(popup);
  void code.show(target,()=>api().GitLogPatch(file,root,entry.hash,change),{path:change.path});
 }
 function releaseResolver(){
  resolver?.dispose();resolver=null;
 }
 function clearScreen(){
  onExternal=null;
  releaseResolver();
  code.clear();
  popup.replaceChildren();
  popup.classList.remove('git-resizable','git-sized','git-merge','git-log-patch');
  for(const key of ['x','y','width','height'])popup.style.removeProperty('--git-dialog-'+key);
 }
 function close(){
  if(working)return;
  if(resolver){resolver.guard(()=>{releaseResolver();close();});return;}
  view++;popup.close();clearScreen();
 }
 popup.oncancel=event=>{event.preventDefault();close();};
 popup.onclick=event=>{
  if(event.target!==popup)return;
  const {x,y}=ui.point(event);
  const r=ui.rect(popup);
  if(x<r.left||x>r.right||y<r.top||y>r.bottom)close();
 };
 function screen(title,picker=false){
  view++;popup.classList.toggle('git-picker',picker);popup.setAttribute('aria-label',title);
  clearScreen();
  if(!picker)popup.append(el('h2','',title));
  if(!popup.open)popup.showModal();
 }
 const hint=text=>el('div','git-hint',text);
 function error(message){
  logError('Git',message);
  let box=popup.querySelector('.git-error');
  if(!box){box=el('div','git-error');box.setAttribute('role','alert');popup.append(box);}
  box.textContent=String(message);box.scrollIntoView?.({block:'nearest'});
 }
 function actions(label,submit,{cancel=close,danger=false,disabled=false}={}){
  const row=el('div','git-actions'),ok=button(label,submit,danger?'git-danger':'git-primary');
  ok.disabled=disabled;
  row.append(button(t('Отмена'),cancel),ok);popup.append(row);
  return ok;
 }
 function pending(on){
  working=on;popup.setAttribute('aria-busy',String(on));
  if(on){
   popup.querySelector('.git-error')?.remove();
   const label=el('div','git-progress',t('Git · Выполняется…'));label.setAttribute('role','status');popup.append(label);
  }else popup.querySelector('.git-progress')?.remove();
 }
 function request(info,action,values={}){
  return {file,root:info?.root||'',head:info?.head||'',branch:info?.branch||'',action,...values};
 }
 async function run(info,action,params={},options={}){
  if(working)return;
  pending(true);
  try{
   const result=await execute(request(info,action,params),options);
   pending(false);
   if(result?.pullChoice){choosePull(info,params,result.pullChoice);return;}
   if(action==='commit'){
    // Сохраняем именно отправленное сообщение после успеха Commit.
    // Отказ или отмена следующего Push локальный коммит не меняют.
    lastMessages.set(info.root,params.message);
    writePreference(messageKey(info.root),params.message);
   }
   close();void refresh();
   if(action==='commit'&&options.push){
    notice(t('Коммит создан локально'));
    // Окно Push должно получить новый HEAD и список исходящих после Commit.
    return open('Push',info);
   }
   notice(result||t('Операция Git выполнена'));
  }catch(e){
   if(action==='merge'||action==='pull'&&params.strategy){
    // Проверяем фактический индекс, текст ошибки Git зависит от языка.
    const key=view,source=file;
    let latest;
    try{latest=await api().GitInfo(source,true);}catch{/* Сохраняем исходную ошибку Git. */}
    pending(false);
    if(view!==key||source!==file)return;
    if(latest?.root===info.root&&conflictFiles(latest).length){
     const name=action==='pull'?params.remote+'/'+params.name:info.refs.find(r=>r.id===params.ref)?.name;
     void refresh();
     return resolveFile(latest,conflictFiles(latest)[0],params.strategy==='rebase'?'':name);
    }
   }else pending(false);
   if(action==='pull'&&params.strategy){
    // После конфликта или смены HEAD нельзя повторно применять старое решение.
    screen(params.strategy==='merge'?'Pull · Merge':'Pull · Rebase');
    error(e);
    const done=button(t('Закрыть'),close);
    popup.append(done);done.focus();
   }else error(e);
   void refresh();
  }
 }
 async function open(kind,beforeCommit=null){
  if(busy()||working||document.querySelector('dialog[open]'))return;
  if(kind==='Log'){if(file&&snapshot?.root)panel.toggle();return;}
  if(!api()?.GitRun){notice(t('Git доступен в настольном приложении.'));return;}
  if(kind==='Clone'){clone();return;}
  if(!file||!snapshot?.root)return;
  const source=file;
  screen('Git');popup.append(hint(t('Чтение репозитория…')));
  const key=view;
  try{
   const info=await api().GitInfo(file,true);
   if(view!==key||file!==source)return;
   if(!info?.root)throw Error(t('Репозиторий не найден.'));
   if(beforeCommit&&(info.root!==beforeCommit.root||info.branch!==beforeCommit.branch||!info.head||info.head===beforeCommit.head)){
    throw Error(t('Проверьте текущую ветку и откройте Push заново.'));
   }
   info.refs??=[];info.remotes??=[];
   if(kind==='Abort Merge'){
    if(!info.merge||!conflictFiles(info).length)throw Error(t('Нет неразрешённых конфликтов слияния.'));
    const token=await api().GitRun(request(info,'abortPreview',{token:info.merge.token}));
    if(key!==view||file!==source)return;
    if(!token)throw Error(t('Не удалось проверить состояние слияния.'));
    screen('Abort Merge · '+info.name);
    popup.append(hint(t('Прервать слияние в ветке ')+head(info)+t('? Git попытается восстановить состояние до слияния. Правки, внесённые при разрешении конфликтов, могут быть потеряны.')));
    actions('Abort Merge',()=>run(info,'abortMerge',{file:source,confirm:true,token}),{danger:true});
    return;
   }
   if(kind==='branches')picker(info);
   if(kind==='Pull'||kind==='Push')network(info,kind,!!beforeCommit);
   if(kind==='Merge'){
    const paths=conflictFiles(info);
    if(paths.length)return resolveFile(info,paths[0]);
    if(info.merge)return files(info,'Commit');
    target(info,'Merge');
   }
   if(kind==='Commit'||kind==='Rollback')await files(info,kind);
   if(kind==='Fetch'){
    screen('Fetch');popup.append(hint(t('Получить изменения всех серверов и убрать устаревшие ссылки в ')+info.name+'?'),el('p','git-path',info.remotes.join(', ')||t('Нет настроенных серверов.')));
    actions('Fetch',()=>run(info,'fetch'),{disabled:!info.remotes.length});
   }
  }catch(e){if(popup.open){screen(beforeCommit?t('Коммит создан локально, Push не выполнен'):'Git');error(e);popup.append(button(t('Закрыть'),close));}}
 }
 function history(){
  if(!baseHead||!file||busy()||working||popup.open)return;
  const source=file,head=baseHead;
  screen(t('История файла · ')+source.split(/[\\/]/).pop());
  const key=view,grid=el('div','git-grid git-history'),list=el('div','git-files');
  const content=el('pre','git-preview'),more=button(t('Показать ещё'),load,'git-more');
  const details=hint('');
  let total=0;
  splitGrid(grid,list,content);popup.append(grid,details,button(t('Закрыть'),close,'git-history-close'));
  resizeGitDialog(popup);
  // Ответ на выбор предыдущей версии может прийти позже текущего.
  const current=()=>view===key&&source===file&&head===baseHead;
  function select(entry,item,index){
   list.querySelector('.selected')?.classList.remove('selected');item.classList.add('selected');
   details.textContent=entry.path+' · '+entry.hash;
   void code.show(content,()=>api().GitFileVersion(source,head,index),
    {path:entry.path,patch:false,current,empty:t('Пустой файл')});
  }
  async function load(){
   more.disabled=true;more.textContent=t('Загрузка…');list.append(more);
   try{
    const page=await api().GitFileHistory(source,head,total);
    if(!current())return;
    more.remove();
    for(const entry of page.entries||[]){
     const index=total++,item=button('',()=>select(entry,item,index),'git-revision');
     const when=new Date(entry.time*1000).toLocaleString(locale,{dateStyle:'short',timeStyle:'short'});
     item.append(el('span','git-subject',entry.subject||short(entry.hash)),
      el('small','',when+' · '+entry.author+' · '+short(entry.hash)));
     list.append(item);
     if(!index)void select(entry,item,index);
    }
    if(!total)content.textContent=t('В истории пока нет версий этого файла.');
    if(page.more){more.textContent=t('Показать ещё');more.disabled=false;list.append(more);}
   }catch(e){if(current()){more.remove();error(e);}}
  }
  void load();
 }
 function picker(info,query='',expanded=false){
  screen(t('Ветки и теги · ')+info.name,true);
  const search=input(t('Поиск ветки или тега'),query,'Select a branch or tag to checkout');
  search.type='search';search.id='git-search';
  const list=el('div','git-refs'),more=button(t('Показать все'),()=>{expanded=true;render();search.focus();},'git-more');
  const top=el('div','git-quick');
  popup.append(search,top,list,more);
  const back=()=>picker(info,search.value,expanded);
  let rows=[],index=0;
  const select=(i,scroll)=>{
   rows[index]?.classList.remove('selected');index=i;
   rows[index]?.classList.add('selected');
   if(scroll)rows[index]?.scrollIntoView?.({block:'nearest'});
  };
  function add(row,parent){
   const n=rows.length;rows.push(row);
   row.onmouseenter=()=>select(n,false);row.onfocus=()=>select(n,true);parent.append(row);
  }
  function render(){
   const term=search.value.trim().toLowerCase();
   top.replaceChildren();list.replaceChildren();rows=[];index=0;list.scrollTop=0;more.hidden=true;
   if(!term){
    add(button('Create new branch…',()=>target(info,'Create new branch',null,back),'git-row','add'),top);
    add(button('Create new branch from…',()=>target(info,'Create new branch from',null,back),'git-row','add'),top);
    add(button('Checkout detached…',()=>target(info,'Checkout detached',null,back),'git-row','detach'),top);
   }
   for(const [kind,title,glyph] of groups){
    let refs=info.refs.filter(r=>r.kind===kind&&r.name.toLowerCase().includes(term));
    if(!refs.length)continue;
    if(kind==='remotes'&&!term&&!expanded&&refs.length>recentCount){
     more.hidden=false;more.textContent=t('Показать все (')+refs.length+')';refs=refs.slice(0,recentCount);
    }
    const group=el('div','git-section');group.setAttribute('role','group');group.setAttribute('aria-label',title);
    list.append(group);
    for(const [i,r] of refs.entries()){
     const current=kind==='heads'&&info.branch===r.name;
     const item=el('div','git-item');
     const row=button('',()=>{
      if(current){close();return;}
      if(kind==='tags'){target(info,'Checkout detached',r,back);return;}
      run(info,'switch',refData(r));
     },'git-row git-ref');
     row.dataset.hint=r.name;row.dataset.ref=r.id;
     if(current)row.setAttribute('aria-current','true');
     const line=el('span','git-line');
     line.append(icon(glyph),el('span','git-name',r.name),el('span','git-age',current?short(r.hash):age(r.time)));
     if(i===0)line.append(el('span','git-section-title',title));
     row.append(line);
     if(!current){
      const detail=el('span','git-detail',[r.author,short(r.hash),r.subject].filter(Boolean).join('  •  '));
      detail.dataset.hint=detail.textContent;row.append(detail);
     }
     add(row,item);
     if(!current&&kind!=='tags'){
      const remove=tool(t('Удалить ')+r.name,()=>removeBranch(info,r,back),'trash');
      remove.classList.add('git-remove');item.append(remove);
     }
     group.append(item);
    }
   }
   if(!rows.length)list.append(hint(t('Ничего не найдено')));
   select(0,false);
  }
  search.oninput=render;
  search.onkeydown=e=>{
   if(!rows.length||e.isComposing)return;
   if(['ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();select((index+rows.length+(e.key==='ArrowDown'?1:-1))%rows.length,true);}
   if(e.key==='Enter'){e.preventDefault();rows[index].click();}
  };
  render();search.focus();
 }
 function removeBranch(info,ref,back){
  const remote=ref.kind==='remotes';
  screen(remote?t('Удалить ветку на сервере?'):t('Удалить локальную ветку?'));
  popup.append(el('p','git-path',info.name+'  /  '+ref.name+'  ·  '+short(ref.hash)),
   hint(remote?t('Ветка будет удалена из общего репозитория ')+ref.remote+t('. Это действие затронет других пользователей.'):t('Git проверит, что изменения ветки уже объединены. Принудительное удаление отключено.')));
  actions(remote?t('Удалить на сервере'):t('Удалить'),()=>run(info,'delete',{...refData(ref),confirm:true}),{cancel:back,danger:true});
 }
 function target(info,title,selected=null,back=close){
  screen(title);
  const merging=title==='Merge',detached=title==='Checkout detached',plain=title==='Create new branch';
  popup.append(hint(info.name+'  /  '+head(info)));
  const refs=info.refs.filter(r=>!merging||r.kind!=='tags'&&r.id!=='refs/heads/'+info.branch);
  const options=refs.map(r=>[r.id,r.name+'   ·   '+short(r.hash)+'   '+r.subject]);
  if(detached)options.unshift(['',t('Указать хеш коммита')]);
  const source=choice(t('Ветка или тег'),options,selected?.id);
  if(!plain)popup.append(field(merging?t('Влить изменения из ветки в ')+head(info):t('Ветка или тег'),source));
  const name=input(detached?t('Хеш коммита'):t('Имя новой ветки'));
  if(!merging){
   const label=field(name.getAttribute('aria-label'),name);
   popup.append(label);
   source.onchange=()=>{label.hidden=detached&&!!source.value;};source.onchange();
  }
  if(detached)popup.append(hint(t('HEAD будет указывать на коммит. Для сохранения новых коммитов в отдельной ветке создайте её перед следующей сменой ветки.')));
  if(merging)popup.append(hint(t('При конфликте откроется редактор с текущей и входящей версиями. После разрешения завершите слияние через Commit.')));
  if(merging&&refs.length){
   const patch=el('pre','git-preview');
   popup.append(hint(t('Изменения выбранной ветки с момента расхождения')),patch);
   source.onchange=()=>{
    const ref=refs.find(r=>r.id===source.value);
    if(ref)void code.show(patch,()=>api().GitRun(request(info,'mergePreview',refData(ref))));
   };
   source.onchange();
  }
  if(!refs.length&&!plain&&!detached)popup.append(hint(t('Нет доступных веток.')));
  const ok=actions(merging?'Merge':detached?'Checkout':t('Создать и переключиться'),()=>{
   const ref=!plain&&refs.find(r=>r.id===source.value);
   run(info,merging?'merge':detached?'detach':'create',{...refData(ref),name:name.value.trim()});
  },{cancel:back,disabled:!plain&&!detached&&!refs.length});
  name.onkeydown=e=>{if(e.key==='Enter')ok.click();};
  if(merging||detached&&source.value)source.focus();else name.focus();
 }
 function clone(){
  screen('Clone');
  const src=input(t('Адрес репозитория'),'',t('https://…  ·  git@…  ·  локальный путь'));
  const parent=input(t('Родительский каталог')),name=input(t('Имя каталога'));
  const dir=el('div','git-dir');dir.append(parent,button(t('Обзор…'),async()=>{
   try{const dir=await api().ChooseDirectory();if(dir)parent.value=dir;}catch(e){error(e);}
  }));
  let suggested='';
  src.oninput=()=>{
   if(name.value!==suggested)return;
   suggested=src.value.trim().replace(/[\\/]+$/,'').split(/[\\/:]/).pop().replace(/\.git$/i,'');
   name.value=suggested;
  };
  const show=check(t('Подключить копию как пространство'),false);
  popup.append(field(t('Адрес репозитория'),src),hint(t('Используйте настроенные в Git ключи или менеджер учётных данных. Не вставляйте пароль в адрес.')),field(t('Родительский каталог'),dir),field(t('Имя новой папки'),name),show.label);
  actions('Clone',()=>run(null,'clone',{source:src.value.trim(),parent:parent.value,name:name.value},{attach:show.box.checked}));
  src.focus();
 }
 function choosePull(info,params,{hash,token,ahead,behind}){
  screen(t('Pull · ветки разошлись'));
  const remote=params.remote+'/'+params.name;
  popup.append(
   el('div','git-path',info.name+'  ·  '+remote+' → '+info.branch),
   hint(t('Коммитов только в ')+info.branch+' ('+short(info.head)+') — '+ahead+t('\nКоммитов только в ')+remote+' ('+short(hash)+') — '+behind),
   el('div','git-path',t('Merge сохранит обе истории и создаст коммит слияния.')),
   el('div','git-path',t('Rebase перенесёт локальные коммиты поверх ')+remote+t(' и изменит их хеши. Если коммиты уже опубликованы, лучше выбрать Merge.'))
  );
  const apply=strategy=>run(info,'pull',{...params,hash,token,strategy,confirm:true});
  const row=el('div','git-actions'),cancel=button(t('Отмена'),close);
  row.append(cancel,button('Merge',()=>apply('merge'),'git-primary'),button('Rebase',()=>apply('rebase'),'git-primary'));
  popup.append(row);cancel.focus();
 }
 function network(info,kind,committed){
  screen(kind);
  const push=kind==='Push',current=info.refs.find(r=>r.id==='refs/heads/'+info.branch);
  const upstream=info.refs.find(r=>r.id===current?.upstream);
  popup.append(hint(info.name+'  /  '+head(info)));
  if(committed)popup.append(hint(t('Коммит создан локально. Проверьте ветку и исходящие коммиты перед отправкой.')));
  if(!info.remotes.length||!info.branch){
   popup.append(el('p','',info.branch?t('В репозитории нет настроенных серверов.'):t('Сначала переключитесь на локальную ветку.')),button(t('Закрыть'),close));return;
  }
  const remote=choice(t('Сервер'),info.remotes.map(r=>[r,r]),upstream?.remote||(info.remotes.includes('origin')?'origin':info.remotes[0]));
  const name=input(t('Удалённая ветка'),upstream?upstream.name.slice(remote.value.length+1):info.branch);
  const suggestions=el('datalist');suggestions.id='git-remote-names';name.setAttribute('list',suggestions.id);
  const track=check(t('Отслеживать эту удалённую ветку'),!upstream);
  const grid=el('div','git-grid git-outgoing'),preview=el('div','git-preview'),patch=el('pre','git-preview');
  splitGrid(grid,preview,patch);
  let sequence=0;
  const args=()=>({remote:remote.value,name:name.value.trim(),track:push&&track.box.checked});
  function reset(){
   sequence++;code.clear();preview.replaceChildren();patch.replaceChildren();patch.hidden=true;
   grid.classList.remove('with-patch');
  }
  const update=async()=>{
   if(!push)return;
   reset();
   const id=sequence,params=args();
   preview.textContent=t('Чтение коммитов…');
   try{
    const out=await api().GitRun(request(info,'outgoing',params));
    if(id!==sequence||!grid.isConnected)return;
    preview.textContent=out?'':t('Нет новых коммитов по локальным данным.');
    for(const line of (out||'').split('\n')){
     const match=/^([\da-f]+)(\s+.*)$/.exec(line);
     if(!match)continue;
     const [,hash,subject]=match;
     const item=button('',()=>{
      preview.querySelector('.selected')?.classList.remove('selected');item.classList.add('selected');
      grid.classList.add('with-patch');patch.hidden=false;
      void code.show(patch,()=>api().GitRun(request(info,'outgoing',{...params,hash})));
     },'git-outgoing-item');
     item.dataset.hint=line;item.append(el('span','git-hash',short(hash)),subject);
     preview.append(item);
    }
   }catch(e){if(id===sequence)preview.textContent=tError(e);}
  };
  remote.onchange=()=>{
   suggestions.replaceChildren();
   for(const r of info.refs)if(r.remote===remote.value)suggestions.append(new Option('',r.name.slice(remote.value.length+1)));
   update();
  };
  if(push)name.oninput=reset;
  name.onchange=update;
  popup.append(field(t('Сервер'),remote),field(push?t('Отправить ')+info.branch+t(' в ветку'):t('Получить в ')+info.branch+t(' изменения из ветки'),name),suggestions);
  if(push)popup.append(track.label,hint(t('До 50 исходящих коммитов по локальным данным. Нажмите коммит для просмотра изменений. Для обновления используйте Fetch.')),grid);
  else popup.append(hint(t('Если ветки разошлись, после получения коммитов можно выбрать Merge, Rebase или отмену.')));
  actions(kind,()=>run(info,kind.toLowerCase(),args()));remote.onchange();
 }
 // Содержимое исключённых папок может занимать тысячи строк. Запрашиваем
 // его один раз при раскрытии и не создаём сразу все элементы в WebView.
 function ignoredFiles(group,ignored,info){
  const container=el('div','git-ignored');
  group.append(container);
  const query=request(info,'ignored');
  group.ontoggle=async()=>{
   if(!group.open)return;
   group.ontoggle=null;
   let paths=ignored.map(c=>c.path);
   if(paths.some(path=>path.endsWith('/'))){
    container.textContent=t('Чтение игнорируемых файлов…');
    try{
     const data=await api().GitRun(query);
     if(!group.isConnected)return;
     paths=data.split('\0').filter(Boolean);
    }catch(e){container.replaceChildren(el('div','git-error',tError(e)));return;}
   }
   container.replaceChildren(hint(t('Игнорируются Git · ')+paths.length));
   let offset=0;
   function more(){
    const end=Math.min(paths.length,offset+200);
    for(;offset<end;offset++){
     const path=paths[offset],line=el('div','git-file');
     const box=input(path);box.type='checkbox';box.disabled=true;
     line.dataset.hint=path+t(' · Git игнорирует этот файл');
     line.append(box,commitBadge(line,'!!'),el('span','git-filename',path));
     container.append(line);
    }
    if(offset<paths.length){
     const next=button(t('Показать ещё'),()=>{next.remove();more();},'git-more');
     container.append(next);
    }
   }
   more();
  };
 }
 // Источник у команды дерева может не совпадать с активной вкладкой.
 // Обе точки входа получают и проверяют один и тот же снимок отката.
 async function confirmRollback(info,paths,source=file,label='Rollback',versions){
  const key=view;
  try{
   const token=await api().GitRun(request(info,'rollbackPreview',{file:source,paths,versions}));
   if(key!==view)return;
   screen(t('Отменить изменения?'));
   popup.append(hint(t('Несохранённые в коммите изменения выбранных файлов на диске и в индексе будут потеряны. Восстановится версия ')+short(info.head)+'.'),el('pre','git-preview',paths.join('\n')));
   actions(label,()=>run(info,'rollback',{file:source,paths,token,confirm:true}),{danger:true});
  }catch(e){if(key===view)error(e);}
 }
 async function rollbackFile(files,repo){
  if(working||popup.open)return;
  const sources=Array.isArray(files)?files:[files],source=sources[0];
  screen('Git');popup.append(hint(t('Проверка файла…')));
  const key=view;
  try{
   const info=await api().GitInfo(source,false);
   if(key!==view)return;
   if(!info?.root||!info.head)throw Error(t('Для файла нет версии в HEAD.'));
   const windows=/^(?:[A-Za-z]:\\|\\\\)/.test(info.root);
   const normalize=path=>windows?path.replaceAll('\\','/'):path;
   const prefix=normalize(info.root).replace(/\/$/,'')+'/';
   if(repo&&info.root!==repo||sources.some(path=>!normalize(path).startsWith(prefix))){
    throw Error(t('Репозиторий изменился. Откройте окно заново.'));
   }
   const paths=sources.map(path=>normalize(path).slice(prefix.length));
   popup.replaceChildren();
   await confirmRollback(info,paths,source,t('Отменить изменения'));
  }catch(e){if(key===view){screen('Git');error(e);}}
  if(key===view)popup.append(button(t('Закрыть'),close));
 }
 async function resolveFile(info,path,incoming='',draft,source=file){
  const paths=conflictFiles(info);
  screen(t('Разрешение конфликтов · ')+info.name);
  const key=view;
  const header=el('div','merge-file');
  const select=choice(t('Конфликтующий файл'),paths.map(name=>[name,name]),path);
  header.append(el('span','',t('Файлы с конфликтами · ')+paths.length),select);
  const loading=hint(t('Чтение версий из индекса Git…'));
  popup.append(header,loading);
  select.onchange=()=>{
   const next=select.value;select.value=path;
   const go=()=>resolveFile(info,next,incoming,draft,source);
   if(resolver)resolver.guard(go);else go();
  };
  // При принятии удаления последняя вкладка может закрыться. Сохраняем
  // привязку к исходному репозиторию до завершения всей серии конфликтов.
  const query=request(info,'conflict',{file:source,paths:[path]});
  const active=()=>view===key;
  const save=async result=>{
   if(!active()||working)return;
   pending(true);
   try{
    await execute({...query,action:'resolve',token:input.token,confirm:true,...result},{});
   }catch(e){pending(false);error(e);return;}
   releaseResolver();
   void refresh();
   try{
    const latest=await api().GitInfo(source,true);
    pending(false);
    if(latest?.root!==info.root)throw Error(t('Проверьте состояние репозитория.'));
    const remaining=conflictFiles(latest);
    if(remaining.length)return resolveFile(latest,remaining[0],incoming,draft,source);
    if(latest.merge)return files(latest,'Commit',draft,source);
    screen(t('Конфликты разрешены'));
    popup.append(hint(t('Результат добавлен в индекс. Проверьте git status. Для продолжения Rebase выполните git rebase --continue.')),button(t('Закрыть'),close));
   }catch(e){
    pending(false);screen(t('Результат добавлен в индекс'));error(e);popup.append(button(t('Закрыть'),close));
   }
  };
  let input;
  try{
   input=JSON.parse(await api().GitRun(query));
   if(!active())return;
   loading.remove();
   const ref=info.refs?.find(r=>r.hash===input.incoming&&r.kind!=='tags');
   const right=incoming||ref?.name||short(input.incoming)||t('Их версия');
   popup.classList.add('git-merge');
   resolver=mergeView(popup,{path,input,left:head(info),right,save,cancel:close});
   resizeGitDialog(popup);
   resolver.start();
  }catch(e){
   if(!active())return;
   loading.remove();error(e);popup.append(button(t('Закрыть'),close));
  }
 }
 async function files(info,kind,draft,source=file,keep=null){
  const key=view,rollback=kind==='Rollback';
  const merge=rollback?null:info.merge;
  const changes=merge?merge.changes||[]:await api().GitChanges(source)||[];
  if(view!==key)return;
  screen((merge?t('Commit · Слияние'):kind)+' · '+info.name);
  const ignored=[],untracked=[],allowed=[];
  for(const c of changes){
   if(merge)allowed.push(c);
   else if(c.status==='!!'){if(!rollback)ignored.push(c);}
   else if(c.status==='??'){if(!rollback)untracked.push(c);}
   else if(!rollback||info.head&&!/[?AU]/.test(c.status)&&c.status!=='DD')allowed.push(c);
  }
  const grouped=untracked.length||ignored.length;
  const conflicts=!rollback&&allowed.some(c=>unmerged(c.status));
  if(!allowed.length&&!merge&&!grouped){
   popup.append(el('p','',rollback?t('Нет изменений для отката. Новые файлы сохраняются.'):t('Нет сохранённых изменений для коммита.')),button(t('Закрыть'),close));
   if(!rollback)resizeGitDialog(popup);
   return;
  }
  if(merge){
   popup.append(hint(head(info)+t('  ·  В коммит слияния войдёт весь индекс. Неподготовленные правки останутся на диске.')));
   if(!allowed.length)popup.append(hint(t('Индекс совпадает с HEAD. Коммит завершит слияние и сохранит обе истории.')));
  }else{
   popup.append(hint(head(info)+'  ·  '+(rollback?t('Будут восстановлены выбранные файлы и их индекс из HEAD. Новые файлы сохраняются.'):t('В коммит войдут версии выбранных файлов с диска целиком, включая изменения сверх индекса.'))));
  }
  if(conflicts){
   allowed.sort((a,b)=>Number(unmerged(b.status))-Number(unmerged(a.status)));
   popup.append(el('div','git-conflict-note',t('Есть конфликты. Нажмите «Разрешить» у файла или подготовьте результат через git add.')));
   if(!merge)info.conflicts=allowed.filter(c=>unmerged(c.status)).map(c=>c.path);
  }
  const all=check(grouped?t('Все отслеживаемые'):t('Все файлы'),false),grid=el('div','git-grid'),list=el('div','git-files'),diff=el('pre','git-preview',t('Выберите файл для просмотра изменений'));
  const selected=new Set();
  let selectedPreview;
  const preview=(node,c,background=false)=>{
   selectedPreview=()=>preview(node,c,true);
   list.querySelector('.selected')?.classList.remove('selected');node.classList.add('selected');
   void code.show(diff,()=>api().GitRun(request(info,'diff',{file:source,paths:[c.path],token:merge?.token,background})),
    {path:c.path,empty:t('Нет отличий от HEAD.')});
  };
  const count=el('span','git-age');
  all.label.append(count);
  const boxes=[],extra=el('details','git-untracked'),summary=el('summary');
  function addFile(c,parent){
   const line=el('div','git-file');
   if(merge){
    // Порядок и состав путей сверяются с индексом перед коммитом.
    selected.add(c.path);
   }else{
    const box=input(c.path);box.type='checkbox';
    box.checked=keep?keep.has(c.path):!rollback&&c.status!=='??';
    if(box.checked)selected.add(c.path);
    box.onchange=()=>{if(box.checked)selected.add(c.path);else selected.delete(c.path);update();};
    if(parent===list)boxes.push(box);
    line.append(box);
   }
   const item=button(c.path,()=>preview(line,c),'git-filename');item.dataset.hint=c.path;
   line.append(rollback?el('code','',c.status):commitBadge(line,c.status),item);parent.append(line);
   if(!rollback&&unmerged(c.status)){
    line.classList.add('git-conflict');
    line.append(button(t('Разрешить'),()=>resolveFile(info,c.path,'',message.value),'git-resolve'));
   }
  }
  for(const c of allowed)addFile(c,list);
  if(grouped){
   extra.append(summary);
   for(const c of untracked)addFile(c,extra);
   if(ignored.length)ignoredFiles(extra,ignored,info);
   list.append(extra);
  }
  if(!merge&&allowed.length)popup.append(all.label);
  if(allowed.length||grouped){splitGrid(grid,list,diff);popup.append(grid);}
  const message=el('textarea','git-message');message.placeholder=t('Сообщение коммита');message.setAttribute('aria-label',message.placeholder);
  if(!rollback){
   message.value=draft??lastMessages.get(info.root)??readPreference(messageKey(info.root))??'';
   popup.append(message);
  }
  const versions=new Map(changes.filter(c=>c.version).map(c=>[c.path,c.version]));
  const selectedVersions=()=>versions.size?Object.fromEntries([...selected].map(path=>[path,versions.get(path)])):undefined;
  const commit=push=>run(info,'commit',{
   ...(versions.size?{versions:selectedVersions()}:{}),
   file:source,paths:[...selected],message:message.value,...(merge?{token:merge.token,confirm:true}:{})
  },{push});
  const ok=actions(kind,()=>rollback?confirmRollback(info,[...selected],source,'Rollback',selectedVersions()):commit(false),{danger:rollback});
  const both=rollback?null:button('Commit and Push',()=>commit(true),'git-primary');
  if(both){
   ok.after(both);
   if(!info.branch||!info.remotes?.length)both.dataset.hint=t('Для Push нужны локальная ветка и настроенный сервер.');
  }
  const updateActions=()=>{
   ok.disabled=conflicts||!merge&&!selected.size||!rollback&&!message.value.trim();
   if(both)both.disabled=ok.disabled||!info.branch||!info.remotes?.length;
  };
  const update=()=>{
   updateActions();
   const checked=boxes.filter(box=>box.checked).length;
   count.textContent=checked+' / '+allowed.length;
   if(grouped){
    const added=selected.size-checked;
    summary.textContent=t('Неотслеживаемые файлы')+(added?t(' · выбрано ')+added:'');
   }
   all.box.checked=checked===allowed.length;all.box.indeterminate=checked>0&&!all.box.checked;
  };
  all.box.onchange=()=>{
   boxes.forEach((box,i)=>{
    box.checked=all.box.checked;
    if(box.checked)selected.add(allowed[i].path);else selected.delete(allowed[i].path);
   });update();
  };
  message.oninput=updateActions;update();
  const refreshList=button(t('Обновить список'),async()=>{
   const before=view;
   try{
    const next=await api().GitInfo(source,true);
    if(before!==view)return;
    if(next.root!==info.root)throw Error(t('Репозиторий изменился. Откройте окно заново.'));
    await files(next,kind,message.value,source,selected);
   }catch(e){if(before===view)error(e);}
  });
  const warning=hint(t('На диске есть изменения. Проверьте список перед продолжением. '));
  warning.append(refreshList);warning.hidden=true;
  popup.insertBefore(warning,popup.querySelector('.git-actions'));
  onExternal=root=>{
   if(root!==info.root)return;
   warning.hidden=false;
   selectedPreview?.();
  };
  if(!rollback){resizeGitDialog(popup);message.focus();message.select();}
 }
 popup.addEventListener('click',e=>{if(working){e.stopImmediatePropagation();e.preventDefault();}},true);
 popup.addEventListener('keydown',e=>{
  if(working){e.preventDefault();e.stopPropagation();return;}
  if(e.key==='Escape'){e.preventDefault();close();}
 },true);
 return {sync,refresh,accept,notify,history,hidePanel:panel.hide,rollbackFile,isCommand:name=>commands.has(name),command:name=>open(commands.get(name)),visible:()=>popup.open};
}
