import {t} from './i18n.js';
import {ui} from './ide-zoom.js';
import {fileIcon} from './file-icons.js';
// Оформление обоих деревьев использует абсолютный путь, независимо от выбранного пространства.
const key='stroka.directory-colors';
let fallback=null;
function colors(){if(fallback)return fallback;try{const value=JSON.parse(localStorage.getItem(key)||'{}');return value&&typeof value==='object'&&!Array.isArray(value)?value:{};}catch{return {};}}
const normalized=path=>path.replaceAll('\\','/');
export function decorateDirectory(row,path,{root=false,trash=false,workspace=false,general=false}={}){
 row.classList.add('directory-label');row.dataset.colorPath=normalized(path);
 row.dataset.defaultColor=trash?'#58b9e8':workspace&&!general?'var(--directory-gray)':root?'#e99436':'';
 const color=colors()[row.dataset.colorPath];
 row.style.color=/^#[\da-f]{6}$/i.test(color)?color:row.dataset.defaultColor;
 if(trash){const icon=document.createElement('span');icon.className='tree-icon trash-icon';icon.setAttribute('aria-hidden','true');row.prepend(icon);}
}
export function chooseDirectoryColor(row){
 const dialog=document.createElement('dialog');dialog.className='directory-color-dialog';
 const title=document.createElement('h2');title.textContent=t('Цвет названия каталога');
 const input=document.createElement('input');input.type='color';input.setAttribute('aria-label',title.textContent);input.value=toHex(getComputedStyle(row).color);
 const close=()=>{dialog.close();dialog.remove();row.focus();};
 const save=color=>{const value=colors(),path=row.dataset.colorPath;if(color)value[path]=color;else delete value[path];fallback=value;try{localStorage.setItem(key,JSON.stringify(value));}catch{/* Цвет сохраняется в текущем окне при недоступном хранилище. */}
  document.querySelectorAll('.directory-label').forEach(label=>{if(label.dataset.colorPath===path)label.style.color=color||label.dataset.defaultColor;});close();};
 const button=(text,action)=>{const b=document.createElement('button');b.textContent=text;b.onclick=action;return b;};
 dialog.append(title,input,button(t('Отмена'),close),button(t('По умолчанию'),()=>save('')),button(t('Применить'),()=>save(input.value)));
 dialog.lastChild.className="primary";dialog.oncancel=e=>{e.preventDefault();close();};document.body.append(dialog);dialog.showModal();input.focus();
}
function toHex(color){if(color.startsWith('#'))return color;const rgb=color.match(/\d+/g);return rgb?'#'+rgb.slice(0,3).map(n=>Number(n).toString(16).padStart(2,'0')).join(''):'#e99436';}
export function directoryMenu(event,row,actions=[]){
 const menu=contextMenu(event,[...actions,[t('Цвет названия…'),()=>chooseDirectoryColor(row)]]);
 menu.addEventListener('focusout',e=>{if(e.relatedTarget&&!menu.contains(e.relatedTarget))menu.remove();});
 menu.firstChild.focus();
}
export function contextMenu(event,actions,rect){
 event.preventDefault();event.stopPropagation();document.querySelector('.workspace-context[role=menu]')?.remove();
 const menu=document.createElement('div');menu.className='workspace-context';menu.setAttribute('role','menu');
 for(const [label,action,disabledReason,checked] of actions){
  const item=document.createElement('button');item.textContent=label;item.setAttribute('role','menuitem');
  if(typeof checked==='boolean'){item.setAttribute('role','menuitemcheckbox');item.setAttribute('aria-checked',String(checked));}
  if(disabledReason){item.disabled=true;item.dataset.hint=disabledReason;}
  item.onclick=()=>{menu.remove();action();};menu.append(item);
 }
 menu.onkeydown=e=>{
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){
   e.preventDefault();e.stopPropagation();
   const items=[...menu.querySelectorAll('button:enabled')],step=e.key==='ArrowDown'?1:-1;
   items[(items.indexOf(e.target)+step+items.length)%items.length].focus();
  }
 };
 document.body.append(menu);
 // У списка оставляем видимыми имена и пути. В узком окне ставим
 // меню под строкой или над ней, если снизу не хватает места.
 const maxX=ui.width-menu.offsetWidth-8,maxY=ui.height-menu.offsetHeight-8;
 let x=ui.px(event.clientX)||0,y=ui.px(event.clientY)||0;
 if(rect){
  if(rect.right+8<=maxX){x=rect.right+8;y=rect.top;}
  else{x=x||rect.left;y=rect.bottom<=maxY?rect.bottom:rect.top-menu.offsetHeight;}
 }
 menu.style.left=Math.max(0,Math.min(x,maxX))+'px';
 menu.style.top=Math.max(0,Math.min(y,maxY))+'px';
 return menu;
}
// Иконки встроены в приложение; имя файла никогда не попадает в SVG-разметку.
export function decorateFile(row,name,format=''){
 const extension=(name.match(/\.([^.]+)$/)?.[1]||'').toLowerCase();
 const custom=fileIcon(name);
 const imageType=extension==='jpg'?'jpeg':['png','jpeg','gif','webp','bmp','ico','svg'].includes(extension)?extension:'';
 const kind=custom?.kind||imageType||(['md','markdown'].includes(extension)?'md':extension==='stroka'||format==='mindmap'?'mindmap':extension==='puml'?'puml':format==='text'||['txt','text','log'].includes(extension)?'txt':'file');
 const icon=document.createElement('span');icon.className='tree-icon file-icon icon-'+kind;icon.dataset.kind=kind;icon.setAttribute('aria-hidden','true');
 const symbol=custom?custom.svg:imageType?'<path d="M4 1h8l4 4v14H4Z M12 1v5h4" fill="none" stroke="currentColor"/><circle cx="7" cy="8" r="1" fill="currentColor"/><path d="m5 13 3-3 2 2 2-2 3 3" fill="none" stroke="currentColor"/><text x="10" y="17.4" text-anchor="middle" font-family="sans-serif" font-size="4" font-weight="700" fill="currentColor">'+({png:'PNG',jpeg:'JPG',gif:'GIF',webp:'WEBP',bmp:'BMP',ico:'ICO',svg:'SVG'}[imageType])+'</text>':
  '<path d="M4 1h8l4 4v14H4Z M12 1v5h4" fill="none" stroke="currentColor"/>'+({md:'<path d="M6 13V8l2 3 2-3v5m2-3v5m-2-2 2 2 2-2" fill="none" stroke="currentColor"/>',puml:'<path d="m10 8 3 3-3 3-3-3Zm0 6v3" fill="none" stroke="currentColor"/>',mindmap:'<path d="M7 6h6v4H7Zm-3 8h4v4H4Zm8 0h4v4h-4ZM10 10v2m-4 2v-2h8v2" fill="none" stroke="currentColor"/>',txt:'<path d="M6 9h8M6 12h8M6 15h6" stroke="currentColor"/>',file:''}[kind]);
 icon.innerHTML='<svg viewBox="0 0 20 20" width="18" height="18">'+symbol+'</svg>';row.prepend(icon);
}
