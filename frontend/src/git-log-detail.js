import {t,tError,locale} from './i18n.js';
import {ui} from './ide-zoom.js';
import {button,el} from './git-widgets.js';
import {gitIcon} from './git-icons.js';
import {fileIcon} from './file-icons.js';

const date=new Intl.DateTimeFormat(locale,{dateStyle:'short',timeStyle:'medium'});
const names={M:t('Изменён'),A:t('Добавлен'),R:t('Переименован'),C:t('Скопирован'),D:t('Удалён'),T:t('Изменён тип')};

function directoryTree(files){
 const root={dirs:new Map(),items:[],count:0};
 for(const file of files){
  let node=root;
  node.count++;
  const parts=file.path.split('/'),name=parts.pop();
  for(const part of parts){
   if(!node.dirs.has(part))node.dirs.set(part,{dirs:new Map(),items:[],count:0});
   node=node.dirs.get(part);node.count++;
  }
  node.items.push({name,file});
 }
 return root;
}

function treeView(files,open){
 const root=directoryTree(files);
 function dir(name,node){
  // Цепочки каталогов без соседей укладываем в одну строку.
  while(!node.items.length&&node.dirs.size===1){
   const [label,child]=node.dirs.entries().next().value;
   name+='/'+label;node=child;
  }
  const group=el('details','log-folder'),head=el('summary','');
  head.append(gitIcon('folder'),name+' ',el('span','log-count',node.count));
  group.append(head);group.open=true;
  for(const [label,child] of node.dirs)group.append(dir(label,child));
  for(const {name,file} of node.items){
   const kind=file.status[0],item=button('',()=>open(file),'log-file');
   item.dataset.kind=kind;
   const icon=fileIcon(name);
   if(icon){
    const type=el('span','log-file-icon');
    type.innerHTML='<svg viewBox="0 0 20 20" aria-hidden="true">'+icon.svg+'</svg>';
    item.append(type);
   }
   const badge=el('b','',kind);
   badge.dataset.hint=names[kind]||file.status;
   item.append(badge,el('span','',name));
   if(file.old)item.append(el('span','log-count',' ← '+file.old));
   item.dataset.hint=badge.dataset.hint+' · '+(file.old?file.old+' → ':'')+file.path+t(' · Показать изменения');
   group.append(item);
  }
  return group;
 }
 return dir(t('Файлы'),root);
}

export function logDetails(view,api,open){
 const files=el('div','log-files'),message=el('div','log-message'),tools=el('div','log-detail-tools');
 const title=el('span','',t('Изменения'));
 function fold(value){
  for(const d of files.querySelectorAll('details'))d.open=value;
 }
 const expand=button('⊞',()=>fold(true)),collapse=button('⊟',()=>fold(false));
 expand.dataset.hint=t('Развернуть всё');collapse.dataset.hint=t('Свернуть всё');
 const copy=button('',async()=>{
  if(!selected)return;
  try{
   if(window.runtime?.ClipboardSetText)await window.runtime.ClipboardSetText(selected.hash);
   else await navigator.clipboard.writeText(selected.hash);
   copy.dataset.hint=t('Хеш скопирован');
  }catch{copy.dataset.hint=t('Выделите хеш под списком файлов');}
 },'','copy');
 copy.dataset.hint=t('Скопировать хеш');
 for(const b of [copy,expand,collapse])b.setAttribute('aria-label',b.dataset.hint);
 tools.append(title,copy,expand,collapse);
 const grip=el('div','log-detail-grip');
 grip.onpointerdown=e=>{
  if(e.button!==0||!e.isPrimary)return;
  e.preventDefault();grip.setPointerCapture(e.pointerId);
  grip.onpointermove=move=>{
   const rect=ui.rect(view);
   const percent=100*(rect.bottom-ui.px(move.clientY))/rect.height;
   view.style.setProperty('--commit-info',Math.min(68,Math.max(14,percent))+'%');
  };
 };
 grip.onlostpointercapture=()=>{grip.onpointermove=null;};
 grip.ondblclick=()=>view.style.removeProperty('--commit-info');
 view.append(tools,files,grip,message);
 let version=0,selected;
 function clear(){
  version++;selected=null;files.replaceChildren();message.replaceChildren();
  copy.disabled=true;title.textContent=t('Изменения');
 }
 async function show(source,root,entry){
  clear();selected=entry;
  const id=version;
  copy.disabled=false;copy.dataset.hint=t('Скопировать хеш');
  files.textContent=t('Чтение изменений…');
  const subject=el('strong','',entry.subject);
  const author=el('div','log-author');
  const hash=el('span','log-hash',entry.hash.slice(0,10));
  hash.dataset.hint=entry.hash;
  author.append(hash,'  '+entry.author+(entry.email?' <'+entry.email+'>':'')+' · '+date.format(entry.time*1000));
  message.append(subject,author);
  try{
   const data=await api().GitLogCommit(source,root,entry.hash);
   if(id!==version)return;
   const list=data.files||[];
   title.textContent=t('Файлов · ')+list.length;
   files.replaceChildren(list.length?treeView(list,change=>open(source,root,entry,change)):el('p','log-hint',t('Нет изменений файлов.')));
   subject.textContent=data.message||entry.subject;
   if(data.branches?.length)message.append(el('div','log-contains',t('Ветки · ')+data.branches.join(', ')));
   if(entry.parents?.length>1)message.append(el('div','log-contains',t('Сравнение с первым родителем ')+entry.parents[0].slice(0,10)));
  }catch(e){if(id===version)files.textContent=tError(e);}
 }
 return {show,clear};
}
