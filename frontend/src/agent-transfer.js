import {t, tError} from './i18n.js';
import {logError} from './system-log.js';
import {commandKey} from './command-key.js';
import {joinWorkspace} from './workspace.js';
import {contextMenu} from './tree-appearance.js';

export async function copyText(value){
 if(window.runtime?.ClipboardSetText){
  if(await window.runtime.ClipboardSetText(value)===false)throw Error();
 }else await navigator.clipboard.writeText(value);
}

function localPath(value){
 try{
  if(/^file:/i.test(value)){
   const url=new URL(value);
   if(url.hostname&&url.hostname!=='localhost')return '';
   return decodeURIComponent(url.pathname).replace(/^\/([A-Za-z]:\/)/,'$1');
  }
  if(/^[a-z]:[\\/]/i.test(value))return value;
  if(/^[a-z][\w+.-]*:/i.test(value)&&!value.startsWith('sandbox:/'))return '';
  return decodeURIComponent(value.replace(/^sandbox:/,'').split('#')[0]);
 }catch{return '';}
}

export function download(button,source,name='',format='file',content=''){
 button.dataset.hint=t('Сохранить как…')+(source?' · '+source:'');
 button.setAttribute('aria-label',button.dataset.hint);
 button.onclick=()=>button.dispatchEvent(new CustomEvent('agent-download',{bubbles:true,detail:{source,name,format,content}}));
 return button;
}

export function link(text,href){
 const button=document.createElement('button');
 button.className='ac-link';
 button.textContent=text||href;
 if(/^https?:\/\//i.test(href)){
  let url;
  try{url=new URL(href);}catch{return text;}
  if(url.username||url.password)return text;
  button.dataset.hint=href;
  button.onclick=()=>{
   if(window.runtime?.BrowserOpenURL)window.runtime.BrowserOpenURL(url.href);
   else window.open(url.href,'_blank','noopener,noreferrer');
  };
  button.oncontextmenu=e=>{
   const menu=contextMenu(e,[[t('Копировать'),async()=>{
    try{await copyText(href);}catch{button.dataset.hint=t('Не удалось скопировать ссылку');}
   }]]);
   menu.firstChild.focus();
  };
  return button;
 }
 const source=localPath(href);
 if(!source)return text;
 button.classList.add('ac-local');
 return download(button,source);
}

// Из браузерного File нельзя восстановить путь по имени. Внутренние
// перетаскивания берём из текущего дерева и вкладок, внешние — из Wails.
export function setupTransfer({panel,input,api,active,attach,draggedFile,status,dismiss,openFile}){
 const ready=()=>!panel.hidden&&active()?.root&&!active().login&&!active().readOnly;
 let hoverTarget,leaveTimer;
 function highlight(on,target=null){
  clearTimeout(leaveTimer);
  hoverTarget=on?target:null;
  panel.classList.toggle('agent-dropping',!!on);
 }
 function tabDrop(x,y,file,commit=false){
  const over=!!file&&ready()&&panel.contains(document.elementFromPoint?.(x,y));
  highlight(over&&!commit);
  if(over&&commit){dismiss();attach(active(),[file]);}
  return over;
 }
 function report(s,error){
  logError(t('Вложения'),error);
  s.status=tError(error);
  if(active()===s)status();
 }
 async function receive(paths,clipboard=false,image=null,plain=null){
  const s=active();
  if(!s||!ready())return;
  const chat=s.chat,start=input.selectionStart,end=input.selectionEnd,before=input.value;
  const same=()=>active()===s&&chat===s.chat&&ready();
  try{
   const files=api()?.AgentFiles?await api().AgentFiles(paths,clipboard):paths;
   if(!same())return;
   if(files?.length){dismiss();attach(s,files);return;}
   if(!clipboard)return;
   if(image&&api()?.AgentPasteImage){
    if(image.size>32*1024*1024)throw Error(t('Изображение превышает 32 МиБ'));
    const data=await new Promise((resolve,reject)=>{
     const reader=new FileReader();
     reader.onerror=()=>reject(Error(t('Не удалось прочитать изображение')));
     reader.onload=()=>resolve(reader.result.split(',')[1]);
     reader.readAsDataURL(image);
    });
    if(!same())return;
    const path=await api().AgentPasteImage(data);
    if(same()){dismiss();attach(s,[path]);}
    return;
   }
   const text=plain??await window.runtime.ClipboardGetText();
   // Некоторые приложения публикуют только URI либо абсолютное имя
   // снимка. Не заменяем произвольный текст и не отбрасываем битый путь.
   const value=text?.trim().replace(/^(['"])(.*)\1$/,'$2');
   if(value&&!/[\r\n]/.test(value)&&/^(?:file:|\/(?!\/)|[a-z]:[\\/])/i.test(value)){
    const path=/^file:/i.test(value)?localPath(value):value;
    if(/\.(?:png|jpe?g|gif|webp|bmp|ico|svg)$/i.test(path)){
     const found=await api().AgentFiles([path],false).catch(()=>[]);
     if(!same())return;
     if(found?.length){dismiss();attach(s,found);return;}
    }
   }
   if(!same()||!text||input.value!==before||document.activeElement!==input)return;
   input.setSelectionRange(start,end);
   if(!document.execCommand?.('insertText',false,text)){
    input.setRangeText(text,start,end,'end');
    input.dispatchEvent(new Event('input',{bubbles:true}));
   }
  }catch(error){if(same())report(s,error);}
 }
 // В WebKitGTK Dolphin отдаёт text/uri-list без Files. Без отмены dragover
 // WebKit может сразу заменить страницу редактора картинкой, минуя drop.
 // Перехватываем и промахи мимо панели, но даём Wails получить пути.
 function guardExternalDrop(event){
  const data=event.dataTransfer;
  const types=data?.types;
  if(!types?.includes('Files')&&!types?.includes('text/uri-list')&&!data?.files?.length)return;
  event.preventDefault();
  if(event.type==='drop'){highlight(false);return;}
  const over=event.composedPath().includes(panel)&&ready();
  data.dropEffect=over?'copy':'none';
  highlight(over,event.target);
 }
 for(const type of ['dragenter','dragover','drop'])window.addEventListener(type,guardExternalDrop,true);
 function treeDrag(event){
  if(!ready()||!draggedFile())return;
  event.preventDefault();
  event.dataTransfer.dropEffect='copy';
  highlight(true,event.target);
 }
 for(const type of ['dragenter','dragover'])panel.addEventListener(type,treeDrag);
 panel.addEventListener('dragleave',event=>{
  // WebKit может прислать уход с прежнего элемента до входа в соседний
  // или после него, причём relatedTarget часто отсутствует.
  if(event.target!==hoverTarget||panel.contains(event.relatedTarget))return;
  clearTimeout(leaveTimer);
  leaveTimer=setTimeout(()=>highlight(false),70);
 });
 window.addEventListener('dragend',()=>highlight(false));
 panel.addEventListener('drop',event=>{
  highlight(false);
  if(!ready())return;
  const path=draggedFile();
  if(path){
   event.preventDefault();event.stopPropagation();
   dismiss();attach(active(),[path]);
  }
 });
 // Wails проверяет цель по исходным координатам. При Xft.dpi=144
 // GTK отдаёт x=3550 для x=2366 в WebKit, даже когда devicePixelRatio=1.
 // Ширина WebView совпадает с шириной окна GTK, высота исключает меню.
 // Проверяем цель сами, применяя один коэффициент к обеим осям.
 window.runtime?.OnFileDrop?.((x,y,paths)=>{
  highlight(false);
  if(!ready())return;
  const scale=/^Linux/.test(navigator.platform)&&window.outerWidth>0?window.innerWidth/window.outerWidth:1;
  if(panel.contains(document.elementFromPoint(x*scale,y*scale)))void receive(paths);
 },false);
 let fallback;
 input.addEventListener('keydown',e=>{
  if(e.isComposing||e.altKey||!commandKey(e)||!(e.code==='KeyV'||e.key.toLowerCase()==='v'))return;
  if(!ready()||!api()?.AgentFiles||!window.runtime?.ClipboardGetText)return;
  if(e.repeat){e.preventDefault();return;}
  // Даём WebView прислать настоящее событие paste с изображением.
  // При файловом буфере без веб-форматов событие может не прийти.
  const owner=active(),chat=owner.chat;
  clearTimeout(fallback);
  fallback=setTimeout(()=>{
   if(active()===owner&&owner.chat===chat&&document.activeElement===input)void receive([],true);
  },0);
 });
 input.addEventListener('paste',e=>{
  clearTimeout(fallback);
  if(!ready()||!api()?.AgentFiles||!e.clipboardData)return;
  const image=Array.from(e.clipboardData.files||[]).find(file=>file.type.startsWith('image/'));
  const text=e.clipboardData.getData('text/plain')||e.clipboardData.getData('text/uri-list')||null;
  e.preventDefault();void receive([],true,image,text);
 });
 panel.addEventListener('click',async e=>{
  const button=e.target.closest('.ac-open-file'),s=active();
  if(!button||!s||button.disabled)return;
  button.disabled=true;
  try{
   // Относительный путь относится к каталогу чата. В обычном имени
   // символы # и % буквальны, декодируем только явный URI файла.
   const raw=button.textContent;
   let path=/^file:/i.test(raw)?localPath(raw):raw;
   if(!path||/[\x00-\x1f]/.test(path)||/^(?![a-z]:[\\/])[a-z][\w+.-]*:/i.test(path))throw Error(t('Некорректный путь к файлу.'));
   if(!/^(\/|[a-z]:[\\/]|\\\\)/i.test(path))path=joinWorkspace(s.root,path);
   if(/^[a-z]:[\\/]|^\\\\/i.test(path))path=path.replaceAll('/','\\');
   await openFile(path.replace(/([\\/])(?:\.[\\/])+/g,'$1'));
  }catch(error){if(s===active())report(s,error);}
  finally{button.disabled=false;}
 });
 panel.addEventListener('agent-download',async e=>{
  const s=active(),button=e.target;
  if(!s||button.disabled)return;
  const {source,name,format,content}=e.detail;
  const path=format==='file'&&!/^(\/|[a-z]:[\\/]|\\\\)/i.test(source)?joinWorkspace(s.root,source):source;
  button.disabled=true;
  try{
   if(await api().AgentSaveFile(path,name,format,content))button.dataset.hint=t('Сохранено');
  }catch(error){if(s===active())report(s,error);}
  finally{button.disabled=false;}
 });
 return {tabDrop,clear:()=>highlight(false)};
}
