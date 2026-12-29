import {t,htmlT,tError} from './i18n.js';
import {ui} from './ide-zoom.js';
import {commandKey} from './command-key.js';
import {projectSync} from './git-projects.js';
import { workspacePicker } from './workspace-picker.js';
import {fileSelection} from './workspace-selection.js';
import {workspaceBatch} from './workspace-batch.js';
import {dropIndicator,dropZone,edgeRow} from './workspace-drop.js';
import {selectionGitMenu} from './workspace-git.js';
import { windowTree } from './workspace-list.js';
import { workspaceMinimap } from './workspace-minimap.js';
import { transientFolders } from './workspace-transient.js';
import { gitColor } from './git-status.js';
import { contextMenu, decorateDirectory, decorateFile, chooseDirectoryColor } from './tree-appearance.js';

// Узлы приходят с относительными путями через «/». Для вкладок используем разделитель ОС.
const windowsPath=path=>/^(?:[A-Za-z]:\\|\\\\)/.test(path);
const normal=path=>windowsPath(path)?path.replaceAll('\\','/'):path;
const parentOf=path=>path.slice(0,Math.max(0,path.lastIndexOf('/')));
const inside=(path,parent)=>path===parent||path.startsWith(parent+'/');
export function belongs(root,path) {
 return !!root&&!!path&&normal(path).startsWith(normal(root).replace(/\/$/,'')+'/');
}
export function joinWorkspace(root,path) {
 const sep=windowsPath(root)?'\\':'/';
 return (root.endsWith(sep)?root:root+sep)+path.replaceAll('/',sep);
}
// Имена кодируем по частям. В Linux обратная косая черта входит в имя,
// а в Windows разделяет каталоги. У UNC адрес начинается с имени сервера.
function fileURI(path){
 const local=normal(path);
 const drive=/^[a-z]:\//i.test(local);
 const prefix=drive?'file:///'+local.slice(0,2):local.startsWith('//')?'file:':'file://';
 return prefix+local.slice(drive?2:0).split('/').map(encodeURIComponent).join('/');
}
const element=(tag,cls,text)=>{
 const el=document.createElement(tag);if(cls)el.className=cls;if(text)el.textContent=text;return el;
};
const icons={
 folder:'M2 7V4h7l2 3h11v13H2Z M12 10v7m-3.5-3.5h7',
 file:'M14 2H5v20h14V7Z M14 2v5h5 M12 10v8m-4-4h8',
 refresh:'M20 5v6h-6 M20 11a8 8 0 1 0-1.6 6',
 add:'M12 4v16M4 12h16',
 more:'M5 12h.2M12 12h.2M19 12h.2',
};

function chooseFolderWindow(path){
 return new Promise(resolve=>{
  const dialog=element('dialog','workspace-dialog workspace-folder-window');
  const title=element('h2','',t('Где открыть папку?')),folder=element('p','',path);
  title.id='folder-window-title';folder.id='folder-window-path';
  dialog.setAttribute('aria-labelledby',title.id);dialog.setAttribute('aria-describedby',folder.id);
  const actions=element('div','workspace-actions');
  const cancel=element('button','',t('Отмена')),current=element('button','primary',t('В этом окне')),other=element('button','',t('В новом окне'));
  const done=choice=>{dialog.close();dialog.remove();resolve(choice);};
  cancel.onclick=()=>done(null);
  dialog.oncancel=e=>{e.preventDefault();done(null);};
  current.onclick=()=>done({path,separate:false});
  other.onclick=()=>done({path,separate:true});
  actions.append(cancel,current,other);dialog.append(title,folder,actions);
  document.body.append(dialog);dialog.showModal();current.focus();
 });
}

function chooseWorkspace(defaultPath,chooseDirectory){
 return new Promise(resolve=>{
  const dialog=element('dialog','workspace-dialog workspace-create');
  dialog.setAttribute('aria-labelledby','workspace-create-title');
  dialog.innerHTML=`
   <h2 id="workspace-create-title">${htmlT('Создать пространство')}</h2>
   <p class="workspace-description" id="workspace-description">${htmlT('В новом каталоге Stroka создаст папки «Общее», «Личное», «Работа», «Корзина» и файл настроек config.stroka.json. Существующую папку можно подключить без изменений.')}</p>
   <form>
    <label for="workspace-name">${htmlT('Название пространства')}</label>
    <input id="workspace-name" required autocomplete="off" spellcheck="false">
    <label for="workspace-path">${htmlT('Путь нового пространства')}</label>
    <div class="workspace-path-row">
     <input id="workspace-path" required aria-describedby="workspace-description" autocomplete="off" spellcheck="false">
     <button type="button" class="workspace-browse workspace-tool" aria-label="${htmlT('Выбрать каталог')}" data-hint="${htmlT('Выбрать родительский каталог')}">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 7V4h7l3 3h10v13H2Z M2 10h20"/></svg>
     </button>
    </div>
    <div class="workspace-window" role="radiogroup" aria-label="${htmlT('Где открыть пространство')}">
     <label><input type="radio" name="targetWindow" value="current" checked>${htmlT('В этом окне')}</label>
     <label><input type="radio" name="targetWindow" value="new">${htmlT('В новом окне')}</label>
    </div>
    <div role="alert" hidden></div>
    <div class="workspace-actions"><button type="button" class="workspace-cancel">${htmlT('Отмена')}</button><button type="submit">${htmlT('Создать')}</button></div>
   </form>`;
  const form=dialog.querySelector('form'),name=form.querySelector('#workspace-name'),path=form.querySelector('#workspace-path');
  const browse=form.querySelector('.workspace-browse'),error=form.querySelector('[role=alert]');
  // Родитель включает разделитель, в том числе для корней / и C:\.
  let parent='';
  function readPath(){
   const end=Math.max(path.value.lastIndexOf('/'),path.value.lastIndexOf('\\'))+1;
   parent=path.value.slice(0,end);name.value=path.value.slice(end);error.hidden=true;
  }
  function updatePath(){path.value=parent+name.value;error.hidden=true;}
  function showError(text){error.textContent=text;error.hidden=false;}
  path.value=defaultPath;readPath();
  path.oninput=readPath;name.oninput=updatePath;
  browse.onclick=async()=>{
   browse.disabled=true;
   try{
    const dir=await chooseDirectory();
    if(dir&&dialog.isConnected){parent=joinWorkspace(dir,'');updatePath();}
   }catch(e){showError(tError(e));}
   finally{browse.disabled=false;}
  };
  const done=value=>{dialog.close();dialog.remove();resolve(value);};
  form.querySelector('.workspace-cancel').onclick=()=>done(null);
  dialog.oncancel=e=>{e.preventDefault();done(null);};
  form.onsubmit=e=>{
   e.preventDefault();
   if(browse.disabled)return;
   if(!name.value.trim()||['.','..'].includes(name.value)||/[\\/]/.test(name.value)){
    showError(t('Укажите название одного каталога без разделителей пути.'));name.focus();return;
   }
   done({path:path.value,separate:form.querySelector('[value=new]').checked});
  };
  document.body.append(dialog);dialog.showModal();name.focus();name.select();
 });
}

// Статус файла важнее признака исключённого каталога. Вложенный
// репозиторий ограничивает поиск своими правилами.
function fileStatus(changes,path){
 if(changes.has(path))return changes.get(path);
 for(let dir=parentOf(path);dir;dir=parentOf(dir)){
  if(changes.has(dir+'/'))return changes.get(dir+'/');
 }
 return changes.get('./');
}

export function setupWorkspace({panel,api,run,open,gitChanged,branch,read,notify,workspaceGit,rollbackFile,switchWorkspace,hasLooseTabs,transfer,deleted,moved,checkDestination,prepareFileChanges,changed,message,dirtyPaths=()=>[]}) {
 let state=null,roots=[],working=false,refreshing=false,timer=null,stopped=false;
 const transient=transientFolders(()=>controller.refresh());
 let dragged=null,draggedNodes=[],copyAtStart=false,clipboard=null,selected='',rows=new Map();
 const selection=fileSelection();
 const mac=/^Mac/.test(navigator.platform);
 const modified=e=>e.shiftKey||(mac?e.metaKey:e.ctrlKey);
 const copyKey=e=>mac?e.altKey:e.ctrlKey;
 let pointerFocus=null,restoringFocus=false;
 // WebKitGTK может повторить Ctrl предыдущего переноса в dragover и drop
 // даже после keyup. На Linux достоверное состояние есть в dragstart.
 const dragCopy=e=>/^Linux/.test(navigator.platform)?copyAtStart:copyKey(e)||mac&&copyAtStart;
 // В пространстве Stroka дерево уже загружено полностью и изначально
 // раскрыто. Храним только свёрнутые пути, включая строки за краем экрана.
 const folds=new Map();
 const foldKey=root=>'stroka.workspace-closed:'+root;
 let closed=new Set();
 function loadClosed(root){
  if(folds.has(root))return folds.get(root);
  const paths=new Set();
  try{
   const saved=JSON.parse(localStorage.getItem(foldKey(root)));
   if(Array.isArray(saved))for(const path of saved)if(typeof path==='string'&&path)paths.add(path);
  }catch{/* При первом открытии или ошибке настроек все каталоги раскрыты. */}
  folds.set(root,paths);
  return paths;
 }
 function saveClosed(root=state.root){
  const paths=folds.get(root);
  try{
   if(paths?.size)localStorage.setItem(foldKey(root),JSON.stringify([...paths]));
   else localStorage.removeItem(foldKey(root));
  }catch{/* Набор остаётся доступен при переключении в текущем окне. */}
 }
 const managed=()=>state&&!state.plain;
 const inTrash=node=>managed()&&node?.path.startsWith('Корзина/');
 const trash=node=>managed()&&node?.path==='Корзина';
 const protectedNode=node=>!node||node.blocked||trash(node)||managed()&&node.path==='Общее';
 const target=node=>node?.directory?node.path:parentOf(node?.path||'');
 const absolute=node=>joinWorkspace(state.root,node.path);
 const closeMenu=()=>{
  document.querySelector('.workspace-picker[aria-expanded=true]:focus,.workspace-context [role=menuitem]:focus')?.blur();
  document.querySelector('.workspace-context[role=menu]')?.remove();
 };
 const indicator=dropIndicator();
 const showDrop=(row,zone)=>indicator.show(row,zone,rows.get('').row.textContent,
  zone.parent?rows.get(zone.parent).depth+1:0);
 let dirty=new Set(),statuses=new Map(),list=null,gitRoots=[],rootMarker=false;
 let minimap=null,mapVisible=true;
 const unsaved=path=>dirty.size>0&&dirty.has(normal(joinWorkspace(state.root,path)));
 const fileTone=path=>unsaved(path)?'unsaved':statuses.size?gitColor(fileStatus(statuses,path)):'';
 // Отдельные отметки получаем по индексу путей. Только для исключённого
 // целиком каталога Git не присылает имена вложенных файлов.
 function coloredIndices(items){
  const indices=new Set();
  for(const [path,status] of statuses){
   if(path.endsWith('/')){
    if(status)return null;
    continue;
   }
   const index=list.indexOf(path);
   if(index!==undefined)indices.add(index);
  }
  for(const path of dirty){
   if(!belongs(state.root,path))continue;
   const index=list.indexOf(path.slice(normal(state.root).replace(/\/$/,'').length+1));
   if(index!==undefined)indices.add(index);
  }
  if(indices.size>items.length/4)return null;
  return [...indices].sort((a,b)=>a-b);
 }
 function paintFile(row){
  const path=row.dataset.deletedPath||row.dataset.path;
  row.classList.toggle('unsaved',unsaved(path));
  const status=fileStatus(statuses,path);
  if(!status){
   delete row.dataset.gitStatus;row.dataset.hint=rows.get(path)?.node.warning||path;return;
  }
  const color=gitColor(status);
  row.dataset.gitStatus=color;
  row.dataset.hint=path+' · Git — '+(color==='ignored'?t('игнорируется'):color==='deleted'?t('удалён'):
   color==='untracked'?t('не отслеживается'):color==='added'?t('добавлен в индекс'):t('изменён'));
 }
 const refreshDirty=()=>{
  const next=new Set(dirtyPaths().map(normal));
  if(next.size===dirty.size&&[...next].every(path=>dirty.has(path)))return;
  dirty=next;
  panel.querySelectorAll('.tree-file').forEach(paintFile);
  minimap?.colorsChanged();
 };
 // Удалённые строки не входят в rows — файловые операции к ним неприменимы.
 function missingFiles(){
  const groups=new Map();
  for(const [path,status] of statuses){
   if(!status.includes('D')||rows.has(path))continue;
   let parent=parentOf(path);
   while(parent&&!rows.has(parent))parent=parentOf(parent);
   const folder=rows.get(parent)?.node;
   if(parent&&(!folder?.directory||folder.blocked||state.plain&&!folder.expanded))continue;
   if(!groups.has(parent))groups.set(parent,[]);
   groups.get(parent).push({path,name:parent?path.slice(parent.length+1):path});
  }
  return groups;
 }
 let statusRequest=null;
 function paintStatuses(changes){
  let redraw=false,changed=changes.size!==statuses.size;
  for(const [path,status] of changes){
   if(statuses.get(path)===status)continue;
   changed=true;
   if(!rows.has(path)&&status.includes('D'))redraw=true;
  }
  if(!changed)return;
  for(const [path,status] of statuses){
   if(status.includes('D')&&!rows.has(path)&&!changes.get(path)?.includes('D'))redraw=true;
  }
  statuses=changes;gitChanged();
  if(redraw)render(false);
  else{
   panel.querySelectorAll('.tree-file').forEach(paintFile);
   minimap?.colorsChanged();
  }
 }
 // Вкладки пространства используют статусы дерева, в том числе за
 // границами видимого списка. Внешние файлы группируем по каталогу.
 let outside=new Map(),dirs=new Set(),revision=0;
 function gitStatus(filename){
  if(!filename)return '';
  const path=normal(filename);
  if(!belongs(state?.root,path))return gitColor(fileStatus(outside,path));
  return gitColor(fileStatus(statuses,path.slice(normal(state.root).replace(/\/$/,'').length+1)));
 }
 async function refreshOutside(){
  const request=++revision,changes=new Map();
  if(api()?.GitWorkspaceStatus)for(const dir of dirs){
   try{
    const list=await api().GitWorkspaceStatus(dir);
    if(request!==revision)return;
    for(const entry of list||[])changes.set(normal(joinWorkspace(dir,entry.path==='./'?'':entry.path)),entry.status);
   }catch{/* Вне репозитория статус у файла отсутствует. */}
  }
  if(request===revision){outside=changes;gitChanged();}
 }
 // В старом мосте остаётся только явное обновление, без фоновых таймеров.
 const projects=api()?.GitObserve&&api()?.GitSnapshot?projectSync({
  api:api(),listen:(event,fn)=>window.runtime?.EventsOn(event,fn),
  paint:(changes,external)=>{outside=external;paintStatuses(changes);gitChanged();},
  branch,read,notify,tree:scheduleTree,failed:error=>message(tError(error)),
 }):null;
 function inspect(...relative){
  if(projects&&state)projects.request(relative.map(path=>path?joinWorkspace(state.root,path):state.root));
 }
 function trackTabs(tabs){
  if(projects){
   projects.track(state?.root||'',tabs.map(t=>t.path).filter(Boolean),gitRoots.filter(path=>path||rootMarker).map(path=>path?joinWorkspace(state.root,path):state.root));
   return;
  }
  const next=new Set();
  for(const tab of tabs)if(tab.path&&!belongs(state?.root,tab.path)){
   const end=normal(tab.path).lastIndexOf('/');
   if(end>=0)next.add(tab.path.slice(0,end===0||end===2&&windowsPath(tab.path)?end+1:end));
  }
  if(dirs.size===next.size&&[...next].every(dir=>dirs.has(dir)))return;
  dirs=next;
  void refreshOutside();
 }
 async function refreshGit(...paths){
  if(projects){projects.request(paths.length?paths:[null]);return;}
  if(dirs.size)void refreshOutside();
  if(!state||!api()?.GitWorkspaceStatus)return;
  const snapshot=state,request={};
  if(statusRequest?.snapshot===snapshot){statusRequest.repeat=true;return;}
  request.snapshot=snapshot;statusRequest=request;
  const changes=new Map();
  try{
   for(const rel of gitRoots){
    if(statusRequest!==request||state!==snapshot)return;
    const dir=rel?joinWorkspace(snapshot.root,rel):snapshot.root;
    try{
     const list=await api().GitWorkspaceStatus(dir);
     if(rel)changes.set(rel+'/','');
     for(const change of list||[]){
      const path=rel?rel+'/'+(change.path==='./'?'':change.path):change.path;
      changes.set(path,change.status);
     }
    }catch{/* Недоступный репозиторий не мешает остальным деревьям. */}
   }
   if(statusRequest===request&&state===snapshot)paintStatuses(changes);
  }finally{
   if(statusRequest===request){
    statusRequest=null;
    if(request.repeat&&state===snapshot)void refreshGit();
   }
  }
 }
 function paintSelection(row){
  const active=selection.paths.has(row.dataset.path);
  row.classList.toggle('selected',active);
  if(row.classList.contains('tree-file'))row.setAttribute('aria-selected',String(active));
 }
 function paintSelected(path){
  selected=path;
  // Перекрашиваем только смонтированные строки, даже при Shift на тысячи файлов.
  panel.querySelectorAll('.workspace-tree [data-path]').forEach(paintSelection);
  minimap?.select(path);
 }
 function select(path){
  selection.single(path);
  paintSelected(path);
 }
 function available(path){
  const entry=rows.get(path);
  if(!entry?.node||entry.node.directory||entry.node.blocked)return false;
  return list?entry.visible:!!entry.row&&!entry.row.closest('details:not([open])');
 }
 function selectFiles(event,node){
  const path=node.path;
  const eligible=key=>available(key)&&inTrash(rows.get(key).node)===inTrash(node);
  const old=selection.paths.values().next().value;
  if(old&&!eligible(old))selection.single('');
  selection.change(path,event.shiftKey,!event.shiftKey||commandKey(event),eligible,rows.keys());
  paintSelected(selection.paths.has(path)?path:[...selection.paths].at(-1)||'');
 }
 function group(node){
  if(!node||!selection.paths.has(node.path)||selection.paths.size<2)return [node];
  return Array.from(selection.paths,path=>rows.get(path).node);
 }
 function endDrag(){
  dragged=null;draggedNodes=[];indicator.clear();
 }
 function clearClipboard(){
  rows.get(clipboard?.node.path)?.row?.classList.remove('workspace-cut');
  clipboard=null;
 }
 document.addEventListener('pointerdown',e=>{if(!e.target.closest('.workspace-context,.workspace-picker'))closeMenu();});
 document.addEventListener('keydown',e=>{
  if(e.key==='Escape'){
   closeMenu();endDrag();
   if(!document.querySelector('dialog[open]')){
    clearClipboard();
    if(selection.paths.size>1&&panel.contains(document.activeElement))select('');
   }
  }
 });
 const choose=(title,value='',file=false)=>new Promise(resolve=>{
  const dialog=document.createElement('dialog');dialog.className='workspace-dialog';
  const heading=document.createElement('h2');heading.textContent=title;
  const form=document.createElement('form'),input=document.createElement('input');input.value=value;input.required=true;
  if(file)input.placeholder=t('Например, Dockerfile или main.go');
  input.setAttribute('aria-label',title);
  const cancel=document.createElement('button');cancel.type='button';cancel.textContent=t('Отмена');
  const submit=document.createElement('button');submit.textContent=t('Продолжить');submit.type='submit';
  const done=value=>{dialog.close();dialog.remove();resolve(value);};
  cancel.onclick=()=>done(null);dialog.oncancel=e=>{e.preventDefault();done(null);};form.onsubmit=e=>{e.preventDefault();done(input.value);};
  form.append(input,cancel,submit);dialog.append(heading,form);document.body.append(dialog);dialog.showModal();input.focus();input.select();
 });
 const confirm=title=>new Promise(resolve=>{
  const dialog=document.createElement('dialog');const text=document.createElement('p');text.textContent=title;
  const yes=document.createElement('button');yes.textContent=t('Продолжить');yes.className='primary';const no=document.createElement('button');no.textContent=t('Отмена');
  const done=value=>{dialog.close();dialog.remove();resolve(value);};yes.onclick=()=>done(true);no.onclick=()=>done(false);dialog.oncancel=e=>{e.preventDefault();done(false);};
  dialog.append(text,no,yes);document.body.append(dialog);dialog.showModal();no.focus();
 });
 function rememberRoot({root,plain}){
  const known=roots.find(entry=>entry.root===root);
  if(known)known.plain=plain;
  else roots.push({root,plain});
 }
 // Обычное обновление дерева не переключает вкладки. Смена корня проходит через enter.
 function apply(value,from,to,{started,background}={}){
  if(stopped)return;
  const reset=value.root!==state?.root;
  value=transient.filter(value,reset,started);
  // Сравниваем только видимые снимки, чтобы короткое появление
  // каталога не пересоздавало строки, миникарту и выделение.
  if(background&&JSON.stringify(value)===JSON.stringify(state))return;
  closeMenu();
  if(reset){
   clearTimeout(timer);
   statuses=new Map();clearClipboard();selected='';selection.single('');endDrag();
   closed=value.plain?new Set():loadClosed(value.root);
   rememberRoot(value);
  }
  // Переносим настройки только после успешного ответа файловой операции.
  let dirtyFolds=false;
  if(!reset&&from&&!value.plain){
   for(const path of [...closed])if(inside(path,from)){
    closed.delete(path);closed.add(to+path.slice(from.length));dirtyFolds=true;
   }
  }
  state=value;render(true,reset);changed(state);
  if(!value.plain&&!value.warning){
   for(const path of closed)if(!rows.get(path)?.node?.directory){closed.delete(path);dirtyFolds=true;}
  }
  if(dirtyFolds)saveClosed();
  if(state.warning)message(state.warning);
 }
 async function enter(value){
  if(value.root!==state?.root)await switchWorkspace(value.root);
  apply(value);
 }
 async function operation(task){
  if(working)return;
  closeMenu();working=true;
  try{await run(task);}finally{working=false;}
 }
 async function load(path){
  try{await enter(await api().WorkspaceOpen(path,false,false));}
  catch(error){
   if(String(error).includes('RECOVER:')){
    if(await confirm(t('Восстановить config.stroka.json по каталогу и открыть пространство? Повреждённый JSON будет сохранён резервной копией.')))await enter(await api().WorkspaceOpen(path,false,true));
   }else throw error;
  }
 }
 function requireDesktop(){
  if(!api()?.WorkspaceOpen)throw Error(t('Пространства доступны в настольном приложении Stroka.'));
 }
 async function attach(){
  requireDesktop();
  const path=await api().ChooseDirectory();
  if(!path)return;
  const choice=await chooseFolderWindow(path);
  if(choice)await openWorkspace(choice,false);
 }
 async function createWorkspace(){
  requireDesktop();
  const choice=await chooseWorkspace(await api().WorkspaceDefault(),()=>api().ChooseDirectory());
  if(choice)await openWorkspace(choice,true);
 }
 async function openWorkspace({path,separate},create){
  const desktop=api();
  if(separate&&(!desktop.WorkspacePrepareWindow||!desktop.WorkspaceOpenWindow))throw Error(t('Новое окно доступно в настольном приложении Stroka.'));
  const prepare=createNew=>{
   if(separate)return desktop.WorkspacePrepareWindow(path,createNew);
   return createNew?desktop.WorkspaceOpen(path,true,false):desktop.WorkspaceAttach(path);
  };
  let value;
  try{
   value=await prepare(create);
  }catch(error){
   if(!create||!String(error).includes('EXISTS:'))throw error;
   if(!await confirm(t('Каталог уже существует. Открыть его как папку без создания служебных каталогов?')))return;
   value=await prepare(false);
  }
  if(!separate)return enter(value);
  rememberRoot(value);render(false);
  try{await desktop.WorkspaceOpenWindow(value.root);}
  catch(error){throw Error(t('Каталог добавлен в список пространств. ')+tError(error));}
 }
 async function loadManaged(){
  requireDesktop();
  const path=await api().ChooseDirectory();
  if(path)await load(path);
 }
 function chooseFrom(title,select,action){
  return new Promise(resolve=>{
   const dialog=element('dialog','workspace-dialog'),heading=element('h2','',title);
   const done=value=>{dialog.close();dialog.remove();resolve(value);};
   const cancel=element('button','',t('Отмена')),ok=element('button','',action);
   cancel.onclick=()=>done(null);ok.className='primary';ok.onclick=()=>done(select.value);ok.disabled=select.disabled;
   dialog.oncancel=e=>{e.preventDefault();done(null);};
   dialog.append(heading,select,cancel,ok);document.body.append(dialog);dialog.showModal();select.focus();
  });
 }
 async function forget(path){
  if(!path){
   const choices=roots.filter(entry=>entry.root!==state?.root);
   if(!choices.length)return;
   path=await chooseFrom(t('Убрать из списка, сохранив файлы на диске'),workspacePicker(choices,choices[0].root),t('Убрать'));
  }
  if(path){
   const kept=new Set(await api().WorkspaceForget(path));
   roots=roots.filter(entry=>kept.has(entry.root));
   folds.delete(path);saveClosed(path);render();
  }
 }
 async function reveal(parent){
  if(!parent)return;
  const entry=rows.get(parent);
  if(!entry)return;
  if(state.plain){
   if(!entry.node.expanded)apply(await api().WorkspaceExpand(parent,true));
  }else{
   if(closed.delete(parent))saveClosed();
   if(list)render(false);else entry.row.parentElement.open=true;
  }
 }
 async function create(parent,kind){
  const suffix={md:'md',puml:'puml',stroka:'stroka'}[kind];
  const name=await choose({directory:t('Создать каталог'),file:t('Создать файл'),md:t('Создать Markdown'),puml:t('Создать PlantUML'),stroka:t('Создать майнд-карту')}[kind],'',kind==='file');
  if(!name)return;
  const rel=[parent,suffix&&!name.toLowerCase().endsWith('.'+suffix)?name+'.'+suffix:name].filter(Boolean).join('/');
  checkDestination(joinWorkspace(state.root,rel));
  apply(await api().WorkspaceChange(kind,parent,name));
  await reveal(parent);
  select(rel);inspect(rel);
  if(kind!=='directory')await open(joinWorkspace(state.root,rel),rel,/\.svg$/i.test(rel));
 }
 async function rename(node){
  const name=await choose(t('Новое имя'),node.name);if(!name||name===node.name)return;
  const dest=[parentOf(node.path),name].filter(Boolean).join('/');
  const finish=await moved(absolute(node),joinWorkspace(state.root,dest));if(finish===false)return;
  apply(await api().WorkspaceChange('rename',node.path,name),node.path,dest);
  inspect(node.path,dest);clearClipboard();select(dest);await finish(joinWorkspace(state.root,dest));
 }
 async function relocate(node,parent,copy=false){
  if(inside(parent,node.path))throw Error(t('Нельзя поместить каталог внутрь себя.'));
  if(!copy&&parentOf(node.path)===parent&&!inTrash(node))return;
  const rel=[parent,node.name].filter(Boolean).join('/');
  const dest=joinWorkspace(state.root,rel);
  if(copy&&parentOf(node.path)!==parent)checkDestination(dest);
  const finish=copy?null:await moved(absolute(node),dest);if(finish===false)return;
  apply(await api().WorkspaceChange(copy?'copy':'move',node.path,parent),copy?null:node.path,rel);
  inspect(node.path,rel);if(!copy){clearClipboard();await finish(dest);}
  await reveal(parent);
 }
 const batch=workspaceBatch({api,root:()=>state.root,apply,inspect,reveal,absolute,checkDestination,prepareFileChanges,clearClipboard,choose,confirm});
 function clearExternalDrop(){
  // Внутренний URI тоже проходит через захват на window до ondrop строки.
  if(!dragged)indicator.clear();
 }
 function externalDrop(el,paths,clientY){
  if(!state||working||dragged||stopped||!el||!panel.contains(el)||panel.hidden||
     !el.closest('.workspace-tree,.workspace-root')||el.closest('.git-missing')){
   clearExternalDrop();return false;
  }
  const row=el.closest('[data-path]')||edgeRow(el.closest('.workspace-tree'),clientY)||rows.get('').row;
  const entry=rows.get(row.dataset.path),node=entry?.node;
  if(node?.blocked||inTrash(node)){clearExternalDrop();return false;}
  const zone=dropZone(row,entry,clientY);
  const parent=zone.parent;
  if(trash(rows.get(parent)?.node)){clearExternalDrop();return false;}
  if(paths){
   // GTK также может сообщить URI исходника при внутреннем жесте.
   // Сам перенос дерева обрабатывает dragstart/drop по относительным путям.
   const sources=[...new Set(paths.filter(path=>path&&!belongs(state.root,path)))];
   if(sources.length)operation(()=>batch.importFiles(sources,parent));
  }else showDrop(row,zone);
  return true;
 }
 panel.addEventListener('dragleave',event=>{
  if(!panel.contains(event.relatedTarget))indicator.clear();
 });
 async function selectDestination(node,files=[node]){
  const choices=[['',t('Корень пространства')]];
  for(const {node:n} of rows.values()){
   if(n?.directory&&!n.blocked&&!trash(n)&&!inTrash(n)&&!inside(n.path,node.path))choices.push([n.path,n.path]);
  }
  const title=files.length>1?t('Переместить')+' ('+files.length+')':t('Куда переместить «{0}»',node.name);
  const select=element('select');select.setAttribute('aria-label',title);
  for(const [path,label] of choices){
   if(files.length===1&&path===parentOf(node.path))continue;
   const option=element('option','',label);option.value=path;select.append(option);
  }
  select.disabled=!select.options.length;
  const dest=await chooseFrom(title,select,t('Переместить'));
  if(dest===null)return;
  if(files.length>1)await batch.relocate(files,dest,false);else await relocate(node,dest);
 }
 function copyToClipboard(node,cut){
  clearClipboard();clipboard={node,cut};
  if(cut)rows.get(node.path)?.row?.classList.add('workspace-cut');
  message(t('«{0}» — выберите место и нажмите Ctrl+V.',node.name));
  // Вырезание остаётся локальной операцией. Для копии публикуем файл
  // в ОС, сохраняя внутреннюю вставку даже при отказе системного буфера.
  if(!cut&&api()?.WorkspaceCopyToClipboard){
   const record=clipboard;
   void api().WorkspaceCopyToClipboard(state.root,node.path,!!node.directory).catch(error=>{
    if(clipboard===record)message(t('Доступна только вставка в Stroka. ')+tError(error));
   });
  }
 }
 async function remove(node,files=group(node)){
  if(files.length>1)return batch.remove(files,inTrash(node),state.plain);
  const purge=inTrash(node);
  const nonempty=node.directory&&node.children?.length;
  if(state.plain||purge||nonempty){
   const question=purge?t('Удалить «{0}» окончательно?',node.name)
    :nonempty?t('Переместить непустой каталог «{0}» в корзину?',node.name)
    :node.directory?t('Переместить каталог «{0}» в корзину?',node.name)
    :t('Переместить «{0}» в корзину?',node.name);
   if(!await confirm(question))return;
  }
  const finish=await deleted(absolute(node));if(!finish)return;
  try{apply(await api().WorkspaceChange(purge?'purge':'trash',node.path,''));}
  catch(error){
   if(!state.plain||!String(error).includes('TRASH_UNAVAILABLE:'))throw error;
   if(!await confirm(t('Корзина недоступна. Удалить «{0}» окончательно? Восстановить удалённые данные из корзины будет нельзя.',node.path)))return;
   apply(await api().WorkspaceChange('delete',node.path,''));
  }
  inspect(node.path);clearClipboard();await finish();
 }
 async function runGit(action,targets,selected){
  const {done,changed,error}=await workspaceGit(state.root,action,targets);
  if(changed.size&&(action==='init'||action==='ignore'))await reloadTree();
  if(projects&&selected)projects.request([...changed]);
  else if(projects)inspect(targets[0].rel);
  else void refreshGit();
  if(error)throw Error(error);
  if(selected){message(t('Обработано файлов: {0} из {1}.',done,selected));return;}
  const result={init:t('Создан локальный репозиторий Git'),add:t('Индекс Git обновлён'),
   ignore:t('Правило добавлено в .gitignore'),unstageNew:t('Новые файлы убраны из индекса Git')};
  message(result[action]+' · '+(targets[0].rel||state.root));
 }
 function context(event,node,onlySpaces=false){
  event.preventDefault();event.stopPropagation();closeMenu();
  if(working||dragged)return;
  const owner=state;
  if(node?.blocked){message(node.warning||t('Ссылки и специальные файлы недоступны.'));return;}
  if(!onlySpaces){
   if(!selection.paths.has(node?.path))select(node?.path||'');
   inspect(node?.path);
  }
  const popup=element('div','workspace-context');popup.setAttribute('role','menu');document.body.append(popup);
  const add=(label,task,shortcut='',group=popup)=>{
   const button=element('button','',label);button.setAttribute('role','menuitem');
   if(shortcut)button.dataset.shortcut=shortcut;
   button.onclick=()=>{closeMenu();if(state===owner)operation(task);};group.append(button);
  };
  const rect=event.currentTarget&&ui.rect(event.currentTarget);
  const position=()=>{
   popup.style.left=Math.max(4,Math.min(ui.px(event.clientX)||rect?.left||0,ui.width-popup.offsetWidth-8))+'px';
   popup.style.top=Math.max(4,Math.min(ui.px(event.clientY)||rect?.bottom||0,ui.height-popup.offsetHeight-8))+'px';
  };
  const divide=()=>{if(popup.childElementCount)popup.append(element('hr'));};
  // Пока Git проверяет выбранный узел, остальные команды уже доступны.
  // Ответ от закрытого меню не должен попасть в меню другого пути.
  async function gitGroup(directory,paths){
   const bridge=api();
   if(!(paths?bridge?.GitWorkspaceFiles:bridge?.GitWorkspaceMenu))return;
   const rel=node?.path||'',group=element('div','workspace-git');
   group.setAttribute('role','group');group.setAttribute('aria-label','Git');popup.append(group);
   try{
    const info=paths?await bridge.GitWorkspaceFiles(owner.root,paths)
     :await bridge.GitWorkspaceMenu(owner.root,rel,directory);
    if(!popup.isConnected||state!==owner)return;
    const item=(label,action)=>add(label,()=>runGit(action,[{root:info.root,rel,directory}]),'',group);
    if(paths){
     selectionGitMenu(info||[],paths,(label,task)=>add(label,task,'',group),
      (action,targets)=>runGit(action,targets,paths.length),
      (repo,selected)=>rollbackFile(selected.map(path=>joinWorkspace(owner.root,path)),repo));
    }else if(directory&&info.init)item(t('Создать Git репозиторий'),'init');
    else if(info.root){
     if(directory)item(t('Добавить файлы в Git'),'add');
     else if(info.untracked)item(t('Добавить в Git'),'add');
     if(!directory)item(t('Добавить в .gitignore'),'ignore');
     if(info.added)item(directory?t('Удалить все новые из Git'):t('Удалить из Git'),'unstageNew');
     else if(!directory&&/^(?:[MT][ MT]| [MT])$/.test(statuses.get(rel))){
      add(t('Отменить изменения'),()=>rollbackFile(absolute(node)),'',group);
     }
    }
    if(!group.childElementCount)return;
    if(directory)group.append(element('hr'));else group.prepend(element('hr'));
    position();
   }catch(error){if(popup.isConnected&&state===owner)message(tError(error));}
  }
  const files=group(node);
  const removeKey=mac?'⌘⌫':'Del';
  if(files.length>1){
   add(t('Переместить'),()=>selectDestination(node,files));
   add(t('Удалить'),()=>remove(node,files),removeKey);
   if(!inTrash(node))void gitGroup(false,files.map(file=>file.path));
  }else if(!onlySpaces&&state){
   if(!node||node.directory&&!trash(node)&&!inTrash(node)){
    const parent=node?.path||'';
    add(t('Создать файл'),()=>create(parent,'file'));
    add(t('Создать каталог'),()=>create(parent,'directory'));
    add(t('Создать Markdown'),()=>create(parent,'md'));
    add(t('Создать PlantUML'),()=>create(parent,'puml'));
    add(t('Создать майнд-карту'),()=>create(parent,'stroka'));
    divide();
    void gitGroup(true);
    add(t('Копировать вкладку сюда'),()=>transfer({state,parent,move:false,choose,apply}));
    add(t('Перенести вкладку сюда'),()=>transfer({state,parent,move:true,choose,apply}));
   }
   if(node&&!node.directory&&!inTrash(node)){
    add(t('Открыть как текст'),()=>open(absolute(node),node.path,true));
    void gitGroup(false);
   }
   if(!protectedNode(node)&&!inTrash(node)){
    divide();
    add(t('Вырезать'),()=>copyToClipboard(node,true),'Ctrl+X');
    add(t('Копировать'),()=>copyToClipboard(node,false),'Ctrl+C');
   }
   if(clipboard&&!inTrash(node)&&!trash(node))add(t('Вставить'),()=>relocate(clipboard.node,target(node),!clipboard.cut),'Ctrl+V');
   if(!protectedNode(node)){
    divide();
    if(!inTrash(node))add(t('Переименовать'),()=>rename(node),'F2');
    if(node.path.includes('/')||state.plain||!node.directory)add(t('Переместить'),()=>selectDestination(node));
    add(t('Удалить'),()=>remove(node),removeKey);
    const item=inTrash(node)&&state.trash?.find(item=>inside(node.path,'Корзина/'+item.id));
    if(item)add(t('Восстановить'),async()=>{apply(await api().WorkspaceChange('restore-node',node.path,''));inspect(node.path);});
   }
   if(node?.directory){const row=rows.get(node.path).row;add(t('Цвет названия…'),()=>chooseDirectoryColor(row));}
  }
  if(!node){
   divide();
   add(t('Открыть папку…'),attach);add(t('Создать пространство'),createWorkspace);add(t('Открыть пространство'),loadManaged);
   if(roots.some(entry=>entry.root!==state?.root))add(t('Убрать из списка…'),forget);
  }
  position();
  popup.querySelector('button')?.focus();
 }
 function bindRow(row,node){
  const path=node?.path||'';
  if(node)rows.get(path).row=row;else rows.set('',{row,node});
  row.dataset.path=path;
  paintSelection(row);
  if(clipboard?.cut&&clipboard.node.path===path)row.classList.add('workspace-cut');
  row.oncontextmenu=e=>context(e,node);
  // Фокус от нажатия кнопки мыши приходит раньше click, contextmenu
  // и dragstart. Не сбрасываем им диапазон и точку отсчёта Shift.
  row.onmousedown=()=>{
   pointerFocus=row;
   setTimeout(()=>{if(pointerFocus===row)pointerFocus=null;},0);
  };
  row.onfocus=()=>{
   if(!restoringFocus&&pointerFocus!==row)select(path);
  };
  row.onkeyup=e=>{if(e.key==='Tab')inspect(path);};
  row.onkeydown=e=>{
   if(e.key==='ContextMenu'||e.shiftKey&&e.key==='F10'){context(e,node);return;}
   const ctrl=commandKey(e);
   if(working||node?.blocked||e.altKey||e.isComposing||e.shiftKey||!ctrl&&(e.metaKey||e.ctrlKey))return;
   const key=e.code?.startsWith('Key')?e.code.slice(3).toLowerCase():e.key.toLowerCase();
   let task;
   const multi=selection.paths.size>1;
   if(multi&&(ctrl&&['c','x','v'].includes(key)||e.key==='F2')){
    e.preventDefault();e.stopPropagation();return;
   }
   if(ctrl&&['c','x'].includes(key)&&!protectedNode(node)&&!inTrash(node)){
    e.preventDefault();e.stopPropagation();copyToClipboard(node,key==='x');return;
   }
   if(ctrl&&key==='v'&&clipboard&&!trash(node)&&!inTrash(node))task=()=>relocate(clipboard.node,target(node),!clipboard.cut);
   if(!ctrl&&e.key==='F2'&&!protectedNode(node)&&!inTrash(node))task=()=>rename(node);
   if((!ctrl&&e.key==='Delete'||mac&&e.metaKey&&e.key==='Backspace')&&!protectedNode(node)){
    // После Ctrl по уже выбранному файлу фокус остаётся на снятой строке.
    const current=selection.paths.has(path)?node:rows.get(selected)?.node;
    if(!protectedNode(current))task=()=>remove(current);
   }
   if(!ctrl&&e.key.startsWith('Arrow'))queueMicrotask(()=>inspect(selected));
   if(!ctrl&&['ArrowUp','ArrowDown'].includes(e.key)){
    e.preventDefault();
    if(list){list.move(path,e.key==='ArrowDown'?1:-1);return;}
    const visible=[...rows.values()].map(item=>item.row).filter(row=>!row.parentElement.parentElement?.closest('details:not([open])'));
    visible[visible.indexOf(row)+(e.key==='ArrowDown'?1:-1)]?.focus();return;
   }
   if(!ctrl&&node?.directory&&['ArrowLeft','ArrowRight'].includes(e.key)){
    e.preventDefault();
    if(row.parentElement.open!==(e.key==='ArrowRight'))row.click();
    else if(e.key==='ArrowLeft'&&!list?.focus(parentOf(path)))rows.get(parentOf(path))?.row?.focus();
    return;
   }
   if(task){e.preventDefault();e.stopPropagation();if(!e.repeat)operation(task);}
  };
  if(node?.blocked)return;
  row.draggable=!protectedNode(node);
  row.ondragstart=e=>{
   if(working||!row.draggable){e.preventDefault?.();return;}
   if(!selection.paths.has(path))select(path);
   draggedNodes=group(node);
   if(!node.directory&&!inTrash(node)){
    e.dataTransfer.effectAllowed='copy';
    e.dataTransfer.setData('text/uri-list',draggedNodes.map(file=>fileURI(absolute(file))).join('\r\n'));
   }else{
    e.dataTransfer.effectAllowed='copyMove';
    e.dataTransfer.setData('text/plain',path);
   }
   copyAtStart=!!copyKey(e);
   dragged=node;
  };
  row.ondragend=endDrag;
  row.ondragover=e=>{
   if(!dragged)return;
   e.stopPropagation();
   const copy=dragCopy(e);
   const reorder=managed()&&node&&dragged.directory&&!copy&&!dragged.path.includes('/')&&!path.includes('/')&&path!=='Общее';
   const zone=reorder?{parent:path,reorder:true}:dropZone(row,rows.get(path),e.clientY);
   const toTrash=!reorder&&trash(rows.get(zone.parent)?.node);
   if(inside(zone.parent,dragged.path)||inTrash(node)||copy&&inTrash(dragged)||
      toTrash&&(zone.top!==undefined||copy||inTrash(dragged))){
    indicator.clear();return;
   }
   e.preventDefault();showDrop(row,zone);
   // Системе разрешено только копирование файла. Внутреннюю операцию
   // выбирает само дерево по состоянию Ctrl/Option.
   if(e.dataTransfer)e.dataTransfer.dropEffect=copy||e.dataTransfer.effectAllowed==='copy'?'copy':'move';
  };
  row.ondragleave=e=>{if(!row.contains(e?.relatedTarget||null))indicator.clear(row);};
  row.ondrop=e=>{
   // В WebView2 Wails получает внешние File на этапе всплытия до window.
   if(!dragged)return;
   e.preventDefault();e.stopPropagation();
   const source=dragged,files=draggedNodes,copy=dragCopy(e);
   const zone=indicator.at(row);
   endDrag();if(!zone)return;
   operation(async()=>{
    if(zone.reorder)apply(await api().WorkspaceChange('reorder',source.path,path));
    else if(trash(rows.get(zone.parent)?.node))await remove(source,files);
    else if(files.length>1)await batch.relocate(files,zone.parent,copy);
    else await relocate(source,zone.parent,copy);
   });
  };
 }
 function createAtSelection(kind){
  const n=rows.get(selected)?.node;
  return operation(()=>create(!n||n.blocked||trash(n)||inTrash(n)?'':target(n),kind));
 }
 function tool(parent,icon,label,action){
  const b=element('button','workspace-tool');b.dataset.icon=icon;b.dataset.hint=label;b.setAttribute('aria-label',label);
  b.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+icons[icon]+'"/></svg>';
  b.onclick=action;parent.append(b);
 }
 function renderControls(){
  // Статус удалённого файла может прийти, пока открыт выбор пространства.
  // Обновляем дерево ниже списка, сохраняя фокус и прокрутку самого списка.
  const picker=panel.querySelector('#workspace-switch[aria-expanded=true]');
  if(picker&&picker.value===(state?.root||'')){
   const controls=picker.parentElement;
   while(controls.nextElementSibling)controls.nextElementSibling.remove();
   return;
  }
  panel.replaceChildren();
  const header=element('div','panel-title',t('Пространство'));panel.append(header);
  tool(header,'add',t('Открыть папку…'),()=>operation(attach));
  tool(header,'more',t('Управление пространствами'),e=>context(e,null,true));
  const controls=element('div','workspace-controls');
  if(roots.length){
   const choices=roots.slice();
   if(!state||hasLooseTabs())choices.unshift({root:'',label:hasLooseTabs()?t('Без пространства'):t('Выберите пространство')});
   const picker=workspacePicker(choices,state?.root||'',path=>{
    if(path)operation(()=>load(path));
    else if(state)operation(async()=>{
     await switchWorkspace('');
     clearTimeout(timer);transient.reset();
     clearClipboard();closed=new Set();selected='';selection.single('');endDrag();state=null;render();changed(null);
    });
   },path=>operation(async()=>{
    if(!api()?.WorkspaceOpenWindow)throw Error(t('Новое окно доступно в настольном приложении Stroka.'));
    await api().WorkspaceOpenWindow(path);
   }),path=>operation(()=>forget(path)));
   controls.append(picker);panel.append(controls);
  }
 }
 function render(refresh=true,reset=false){
  indicator.clear();
  const mapFocused=!reset&&minimap?.focused();
  minimap?.dispose();minimap=null;
  list?.dispose();list=null;
  const old=!reset&&panel.querySelector('.workspace-tree');
  const focus=!reset&&panel.contains(document.activeElement)?document.activeElement.dataset.path:undefined;
  const scroll=[old?.scrollTop||0,old?.scrollLeft||0];
  rows=new Map();renderControls();
  if(!state){
   const hint=element('div','workspace-root',t('Пространство не выбрано.'));hint.tabIndex=0;panel.append(hint);
   for(const [label,action] of [[t('Открыть папку…'),attach],[t('Создать пространство'),createWorkspace]]){
    const button=element('button','',label);button.onclick=()=>operation(action);panel.append(button);
   }
   panel.oncontextmenu=e=>context(e,null,true);
   return;
  }
  panel.oncontextmenu=e=>context(e,null);
  const title=element('div','workspace-current');
  const name=normal(state.root).split('/').filter(Boolean).pop()||state.root;
  const root=element('div','workspace-root workspace-path',name);root.dataset.hint=state.root;root.tabIndex=0;
  title.append(root);bindRow(root,null);root.onclick=()=>{select('');inspect('');};
  for(const [icon,label,kind] of [['file',t('Создать файл'),'file'],['folder',t('Создать каталог'),'directory']]){
   tool(title,icon,label,()=>createAtSelection(kind));
  }
  tool(title,'refresh',t('Обновить дерево'),()=>operation(async()=>{
   await reloadTree();
   projects?.manual();
  }));
  panel.append(title);
  const body=element('div','workspace-tree-pane');panel.append(body);
  const tree=element('div','workspace-tree');tree.id='workspace-tree';tree.setAttribute('role','tree');tree.setAttribute('aria-multiselectable','true');body.append(tree);
  tree.oncontextmenu=e=>context(e,null);
  const blank=e=>e.target===tree||e.target.classList.contains('workspace-list');
  tree.onclick=e=>{if(blank(e))select('');};
  const blankTarget=e=>edgeRow(tree,e.clientY)||root;
  tree.ondragover=e=>{if(blank(e)&&dragged)blankTarget(e).ondragover?.(e);};
  tree.ondragleave=e=>{if(blank(e))indicator.clear();};
  tree.ondrop=e=>{if(blank(e)&&dragged)blankTarget(e).ondrop?.(e);};
  gitRoots=[''];rootMarker=false;
  const expanded=node=>state.plain?!!node.expanded:!closed.has(node.path);
  function index(nodes,depth,visible){
   for(const node of nodes||[]){
    rows.set(node.path,{node,depth,visible,row:null});
    if(node.name==='.git'&&!node.blocked){
     if(parentOf(node.path))gitRoots.push(parentOf(node.path));else rootMarker=true;
    }
    if(node.children)index(node.children,depth+1,visible&&expanded(node));
   }
  }
  index(state.nodes,0,true);
  selection.trim(path=>rows.get(path)?.visible&&!rows.get(path).node.blocked);
  if(!selection.paths.has(selected))selected=selection.paths.values().next().value||'';
  dirty=new Set(dirtyPaths().map(normal));
  const missing=missingFiles();
  function createRow({node,deleted}){
   if(deleted){
    const row=element('button','tree-file git-missing',node.name);
    row.dataset.deletedPath=node.path;decorateFile(row,node.name);paintFile(row);
    // Виртуальная строка не участвует в файловых командах дерева.
    const owner=state;
    row.oncontextmenu=e=>{
     e.preventDefault();e.stopPropagation();closeMenu();
     inspect(node.path);
     const status=statuses.get(node.path);
     if(working||dragged||!status?.includes('D')||/[AU]/.test(status)||status==='DD')return;
     const menu=contextMenu(e,[[t('Отменить изменения'),()=>{
      if(state===owner)operation(()=>rollbackFile(absolute(node)));
     }]]);
     menu.setAttribute('aria-label','Git');menu.firstChild.focus();
    };
    row.onkeydown=e=>{if(e.key==='ContextMenu'||e.shiftKey&&e.key==='F10')row.oncontextmenu(e);};
    return row;
   }
   const row=element(node.directory?'summary':'button',node.directory?'':'tree-file',node.name);
   bindRow(row,node);row.dataset.hint=node.warning||node.path;
   if(node.blocked)row.setAttribute('aria-disabled','true');
   if(node.directory){
    const details=element('details');details.open=expanded(node);details.append(row);
    decorateDirectory(row,absolute(node),{root:!node.path.includes('/'),trash:trash(node),workspace:true,general:managed()&&node.path==='Общее'});
    row.onclick=e=>{
     select(node.path);inspect(node.path);
     if(node.blocked){e.preventDefault();message(node.warning||t('Каталог недоступен.'));return;}
     if(state.plain){
      e.preventDefault();
      operation(async()=>apply(await api().WorkspaceExpand(node.path,!node.expanded)));
     }else{
      if(details.open)closed.add(node.path);else closed.delete(node.path);
      saveClosed();
      if(list){e.preventDefault();render(false);}
     }
    };
    return details;
   }
   decorateFile(row,node.name);paintFile(row);
   const root=state.root;
   let firstClick;
   row.onclick=event=>{
    if(root!==state?.root)return;
    if(modified(event)){
     event.preventDefault();
     firstClick=null;
     if(!node.blocked){
      selectFiles(event,node);inspect(node.path);
      pointerFocus=row;row.focus({preventScroll:true});pointerFocus=null;
     }
     return;
    }
    if(event.detail>1)return;
    select(node.path);
    if(node.blocked){message(node.warning||t('Ссылки и специальные файлы недоступны.'));return;}
    if(inTrash(node)){inspect(node.path);return;}
    // Системный dblclick приходит после двух click. Обычный текст открываем
    // сразу, при медленном чтении второй щелчок дождётся первого.
    const request={external:false};
    firstClick=request;
    request.done=operation(async()=>{
     request.external=await open(absolute(node),node.path,false,root)===false;
     inspect(node.path);if(selected===node.path)row.focus();
    });
   };
   row.ondblclick=async event=>{
    if(event.button!==0||modified(event)||node.blocked||inTrash(node)||!api()?.WorkspaceTreeFile)return;
    const request=firstClick;
    if(request){
     await request.done;
     if(request!==firstClick||!request.external||selected!==node.path)return;
     request.external=false;
    }
    if(root!==state?.root||!row.isConnected)return;
    try{await api().WorkspaceTreeFile(root,node.path,true);}
    catch(error){if(root===state?.root)message(t('Не удалось открыть файл. ')+tError(error));}
   };
   return row;
  }
  // Небольшие деревья используют нативные details. В больших собираем
  // порядок только раскрытых узлов, не создавая SVG и обработчики за экраном.
  const items=rows.size+statuses.size>300?[]:null;
  function append(nodes,parent,path,depth,afterParent){
   for(const node of nodes||[]){
    const entry=rows.get(node.path);
    // У нижней границы последнего потомка уровень задаёт следующий
    // сосед предка. Прокрутка может убрать обоих предков из DOM.
    const after=node===nodes.at(-1)&&!missing.has(path)?afterParent:path;
    if(after!==path)entry.afterParent=after;
    if(items){
     items.push(entry);
     if(node.directory&&expanded(node))append(node.children,null,node.path,depth+1,after);
    }else{
     const el=createRow(entry);parent.append(el);
     if(node.directory){
      const group=element('div');el.append(group);
      append(node.children,group,node.path,depth+1,after);
     }
    }
   }
   for(const node of missing.get(path)||[]){
    const entry={node,depth,deleted:true};
    if(items)items.push(entry);else parent.append(createRow(entry));
   }
  }
  append(state.nodes,tree,'',0);
  if(items)list=windowTree(tree,items,createRow,node=>node===dragged,scroll[0]);
  if(items?items.length:tree.childElementCount){
   minimap=workspaceMinimap(tree,{items,list,rows,expanded,fileTone,coloredIndices,selected,visible:mapVisible});
   if(mapFocused)minimap.focus();
  }
  tree.scrollTop=scroll[0];tree.scrollLeft=scroll[1];
  restoringFocus=true;
  if(focus!==undefined&&!list?.focus(focus))(rows.get(focus)?.row||root).focus({preventScroll:true});
  restoringFocus=false;
  if(refresh&&!projects)void refreshGit();
 }
 render();
 function scheduleTree(removed){
  if(!state||stopped)return;
  for(const path of removed||[])transient.forget(path);
  clearTimeout(timer);
  timer=setTimeout(()=>controller.refresh(),30);
 }
 async function reloadTree(background=false){
  if(!state||stopped||!api()?.WorkspaceRefresh)return;
  const owner=state,started=performance.now(),next=await api().WorkspaceRefresh();
  if(stopped||next.root!==owner.root||state?.root!==owner.root)return;
  // Пока читали дерево, пользователь мог раскрыть папку или начать
  // перенос. Повторяем фоновую сверку уже на его новом снимке.
  if(background&&(owner!==state||working||dragged||document.querySelector('.workspace-context'))){
   scheduleTree();
   return;
  }
  if(owner===state)apply(next,null,null,{started,background});
 }
 const onFocus=()=>projects?projects.focus():void refreshGit();
 const controller={
  projects,
  root:()=>state?.root||'',
  draggedFiles:()=>dragged&&!dragged.directory&&!inTrash(dragged)?draggedNodes.map(absolute):[],
  externalDrop,clearExternalDrop,
  refreshDirty,refreshGit,trackTabs,gitStatus,
  reloadTree,
  setMinimapVisible(visible){mapVisible=visible;minimap?.visible(visible);},
  createFile:()=>createAtSelection('file'),
  attach:()=>operation(attach),
  attachPath:async path=>enter(await api().WorkspaceAttach(path)),
  async restore(){
   if(!api()?.WorkspaceLast)return;
   if(api().WorkspaceEntries)roots=await api().WorkspaceEntries()||[];
   else if(api().WorkspaceList)roots=(await api().WorkspaceList()||[]).map(root=>({root,plain:true}));
   if(roots.length)render();
   const path=await api().WorkspaceLast();if(path)await load(path);
  },
  async refresh(){
   if(!state||stopped)return;
   if(working||refreshing||dragged||document.querySelector('.workspace-context')){
    clearTimeout(timer);timer=setTimeout(scheduleTree,200);return;
   }
   const previous=state;
   refreshing=true;
   try{
    await reloadTree(true);
   }catch(error){if(!stopped&&!working&&state===previous)message(t('Не удалось обновить пространство: ')+tError(error));}
   finally{refreshing=false;}
  },
  start(){window.addEventListener('focus',onFocus);},
  stop(){
   stopped=true;clearTimeout(timer);transient.reset();window.removeEventListener('focus',onFocus);projects?.stop();
   revision++;statusRequest=null;list?.dispose();minimap?.dispose();
  },
 };
 return controller;
}
