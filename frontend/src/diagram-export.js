import {t,tError} from './i18n.js';
import {ui} from './ide-zoom.js';
import {logError} from './system-log.js';
// PNG создается из локального SVG в его собственном разрешении, без CSS-масштаба.
export async function diagramPNG(src){
 if(!/^data:image\/svg\+xml;base64,[A-Za-z0-9+/=]+$/.test(src))throw Error(t('Экспорт доступен только для локальной схемы.'));
 const image=new Image();await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=()=>reject(Error(t('Не удалось загрузить схему для экспорта.')));image.src=src;});
 const width=image.naturalWidth,height=image.naturalHeight;
 if(!width||!height||width>32768||height>32768||width*height>16_000_000)throw Error(t('Размер схемы превышает 32768 px или 16 млн пикселей.'));
 const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
 try{const context=canvas.getContext('2d');if(!context)throw Error(t('Не удалось создать изображение PNG.'));context.drawImage(image,0,0,width,height);const png=canvas.toDataURL('image/png');if(!png.startsWith('data:image/png;base64,'))throw Error(t('Не удалось создать PNG.'));return png;}
 finally{canvas.width=0;canvas.height=0;}
}
export function exportDestination(path,root){
 const clean=value=>value.replaceAll('\\','/');path=clean(path||'');root=clean(root||'').replace(/\/$/,'');
 const parent=path.slice(0,path.lastIndexOf('/'))|| (path.startsWith('/')?'/':'');
 return {name:(path.split('/').pop()?.replace(/\.[^.]*$/,'')||t('Диаграмма'))+'.png',directory:root?(path.startsWith(root+'/')?parent:root):parent};
}
export function setupDiagramExport({pane,enabled,api,context,message,saved=()=>{}}){
 let exporting=false;
 const close=()=>document.querySelector('.diagram-context')?.remove();
 document.addEventListener('pointerdown',e=>{if(!e.target.closest('.diagram-context'))close();});
 document.addEventListener('keydown',e=>{if(e.key==='Escape')close();});
 pane.addEventListener('contextmenu',event=>{
  const image=event.target.closest('.plantuml-diagram');if(!image||!enabled()||!image.naturalWidth)return;
  event.preventDefault();document.querySelector('.workspace-context')?.remove();
  const menu=document.createElement('div');menu.className='workspace-context diagram-context';menu.setAttribute('role','menu');
  const button=document.createElement('button');button.textContent=t('Экспорт в PNG');button.setAttribute('role','menuitem');button.disabled=exporting;
  const snapshot=context();
  button.onclick=async()=>{close();if(exporting)return;if(!image.isConnected||!enabled()){message(t('Схема обновилась. Повторите экспорт.'));return;}
   exporting=true;
   try{if(!api()?.ExportPNG)throw Error(t('Экспорт доступен в десктопном приложении Wails.'));const png=await diagramPNG(image.src);const destination=exportDestination(snapshot.path,snapshot.root);const path=await api().ExportPNG(png,destination.name,destination.directory);if(path){message(t('PNG сохранён: ')+path);await saved();}}
   catch(error){logError(t("Экспорт"),error);message(t('Не удалось экспортировать PNG: ')+tError(error));}finally{exporting=false;}
  };
  menu.append(button);document.body.append(menu);menu.style.left=Math.max(0,Math.min(ui.px(event.clientX),ui.width-menu.offsetWidth-8))+'px';menu.style.top=Math.max(0,Math.min(ui.px(event.clientY),ui.height-menu.offsetHeight-8))+'px';button.focus();
 });
}
