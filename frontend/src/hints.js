import {ui} from './ide-zoom.js';
// Один слой над WebView. Текст может прийти из CLI или содержать имя файла.
let tip,owner,timer,changes,size;
export function hideHint(){
 clearTimeout(timer);
 changes?.disconnect();
 size?.disconnect();
 owner=null;
 tip?.remove();
}

export function setupHints(){
 tip=document.createElement('div');
 tip.className='stroka-hint';
 tip.setAttribute('role','tooltip');
 const nativeSheet={};
 // Следим только за видимой подсказкой. Текст может обновиться без
 // смены элемента, например при движении по миникарте пространства.
 size=new ResizeObserver(()=>{
  if(owner&&owner!==nativeSheet&&!owner.getClientRects().length)hideHint();
 });
 function show(text,rect,side,description,dialog,offsetY){
  if(!text){tip.remove();return;}
  tip.textContent=text;
  if(description){
   const note=document.createElement('div');
   note.textContent=description;
   tip.append(note);
  }
  // Диалог с размытием ограничивает координаты дочерних элементов.
  // Подсказка поверх него не забирает фокус и не закрывает другие окна.
  const floating=dialog&&typeof tip.showPopover==='function';
  if(!tip.isConnected){
   if(floating)tip.setAttribute('popover','manual');
   else tip.removeAttribute('popover');
   (dialog||document.body).append(tip);
   if(floating)tip.showPopover();
  }
  const w=tip.offsetWidth,h=tip.offsetHeight,gap=7;
  let left=rect.left+(rect.width-w)/2,top=rect.top-h-gap;
  if(side==='right'){
   left=rect.right+gap;
   top=rect.top+(offsetY===undefined?rect.height/2:Number(offsetY))-h/2;
  }else if(side==='below'||top<gap)top=rect.bottom+gap;
  let x=0,y=0,right=ui.width,bottom=ui.height;
  if(dialog&&!floating){
   const bounds=ui.rect(dialog);
   x=bounds.left;y=bounds.top;right=bounds.right;bottom=bounds.bottom;
   if(top<y+gap)top=rect.bottom+gap;
  }
  tip.style.left=Math.max(gap,Math.min(left,right-w-gap)-x)+'px';
  tip.style.top=Math.max(gap,Math.min(top,bottom-h-gap)-y)+(dialog&&!floating?dialog.scrollTop:0)+'px';
 }
 function schedule(node,delay){
  if(node===owner)return;
  hideHint();
  if(!node)return;
  owner=node;
  const reveal=()=>{
   if(!node.isConnected||node.closest('[hidden]')||node.matches('.agent-usage[aria-expanded=true],.appearance-menu[open]>summary,.theme-picker[open]>summary'))return;
   if(node.closest('.agent-composer')&&document.querySelector('.agent-choice-menu'))return;
   const side=node.closest('#panel-shortcuts,.workspace-minimap')?'right':node.closest('header,.agent-top,.agent-heading,.tabs-bar')?'below':'above';
   const label=node.dataset.hint||node.getAttribute('aria-label');
   show(label,ui.rect(node),side,node.getAttribute('aria-description'),node.closest('dialog[open]'),node.dataset.hintY);
  };
  const start=()=>{
   if(!node.isConnected)return;
   size.observe(node);
   changes=new MutationObserver(reveal);
   changes.observe(node,{attributes:true,attributeFilter:['data-hint','aria-label','aria-description']});
   reveal();
  };
  if(delay)timer=setTimeout(start,delay);else start();
 }
 document.addEventListener('pointerover',e=>{
  if(e.pointerType==='touch'||e.buttons)return;
  const node=e.target.closest?.('[data-hint]');
  schedule(node,node?.matches('.git-bar .git-icon')?0:350);
 },true);
 document.addEventListener('pointerout',e=>{
  if(owner&&owner!==nativeSheet&&(!e.relatedTarget?.nodeType||!owner.contains(e.relatedTarget)))hideHint();
 },true);
 document.addEventListener('focusin',e=>{
  if(e.target.matches('[data-hint]:focus-visible,.sheet-icon[data-hint]'))schedule(e.target,0);
 },true);
 document.addEventListener('focusout',e=>{if(owner===e.target)hideHint();},true);
 for(const event of ['pointerdown','keydown','close'])document.addEventListener(event,hideHint,true);
 document.addEventListener('scroll',e=>{
  if(owner&&owner!==nativeSheet&&e.target.contains?.(owner))hideHint();
 },true);
 window.addEventListener('blur',hideHint);
 window.addEventListener('resize',hideHint);

 // В GTK кнопки находятся над WebView. Доля ширины строки не зависит от
 // масштаба монитора. Позднее событие не должно вернуть старую подсказку.
 let latest=0;
 const stop=window.runtime?.EventsOn?.('command-sheet-hint',(name,center,seq)=>{
  if(seq<=latest)return;
  latest=seq;
  if(!name){if(owner===nativeSheet)hideHint();return;}
  hideHint();
  owner=nativeSheet;
  timer=setTimeout(()=>{
   if(document.querySelector('dialog[open]'))return;
   show(name,{left:ui.width*center,width:0,bottom:0},'below');
  },350);
 });
 window.addEventListener('pagehide',()=>{hideHint();stop?.();},{once:true});
}
