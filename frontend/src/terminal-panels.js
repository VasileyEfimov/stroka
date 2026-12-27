import {t} from './i18n.js';
import {ui} from './ide-zoom.js';

function control(name,label,text=''){
 const button=document.createElement('button');
 button.className='terminal-'+name;
 button.setAttribute('aria-label',label);
 button.dataset.hint='';
 button.textContent=text;
 return button;
}

export function terminalPane(label){
 const node=document.createElement('div');
 node.className='terminal-pane';
 node.innerHTML='<div class="terminal-toolbar"><div role="tablist"></div></div><div class="terminal-views"></div>';
 const bar=node.querySelector('.terminal-toolbar'),list=bar.firstElementChild;
 list.setAttribute('aria-label',label);
 list.addEventListener('wheel',event=>{
  if(event.ctrlKey||event.metaKey||event.deltaX||list.scrollWidth<=list.clientWidth)return;
  event.preventDefault();
  list.scrollLeft+=event.deltaY*(event.deltaMode===0?1:24);
 },{passive:false});
 const add=control('add',t('Новый терминал'),'+');
 add.dataset.hint=t('Новый терминал (Ctrl+Shift+T)');
 bar.append(add);
 return {node,bar,list,add,views:node.lastElementChild,tabs:[],selected:null};
}

export function terminalControls(container,left,right,{toggle,split,save}){
 const separate='M1.5 1.5h10v10h-10zM6.5 1.5v10';
 const join='M1.5 2.5l3.5 4-3.5 4M11.5 2.5l-3.5 4 3.5 4';
 const button=control('split',t('Разделить панель'));
 button.innerHTML='<svg viewBox="0 0 13 13" aria-hidden="true"><path/></svg>';
 const hide=control('hide',t('Скрыть терминал'),'−');
 hide.onclick=toggle;
 button.onclick=split;
 const divider=document.createElement('div');
 divider.className='terminal-divider';
 divider.tabIndex=0;
 divider.setAttribute('role','separator');
 divider.setAttribute('aria-label',t('Ширина левой части терминала'));
 divider.setAttribute('aria-orientation','vertical');
 divider.setAttribute('aria-valuemin','20');
 divider.setAttribute('aria-valuemax','80');
 container.append(left.node);
 let pointer=null,ratio=.5;
 function width(value){
  ratio=Number.isFinite(value)?Math.min(.8,Math.max(.2,value)):.5;
  left.node.style.flexGrow=String(ratio*100);
  right.node.style.flexGrow=String((1-ratio)*100);
  divider.setAttribute('aria-valuenow',String(Math.round(ratio*100)));
 }
 divider.onpointerdown=event=>{
  if(event.button!==0)return;
  pointer=event.pointerId;divider.setPointerCapture(pointer);event.preventDefault();
 };
 divider.onpointermove=event=>{
  if(event.pointerId!==pointer)return;
  const bounds=ui.rect(container),gap=ui.rect(divider).width;
  width((ui.px(event.clientX)-bounds.left-gap/2)/(bounds.width-gap));
 };
 function finish(){
  if(pointer!==null){pointer=null;save();}
 }
 for(const name of ['pointerup','pointercancel','lostpointercapture'])divider.addEventListener(name,finish);
 divider.ondblclick=()=>{width(.5);save();};
 divider.onkeydown=event=>{
  const value={ArrowLeft:ratio-.02,ArrowRight:ratio+.02,Home:.2,End:.8}[event.key];
  if(value!==undefined){event.preventDefault();event.stopPropagation();width(value);save();}
 };
 function show(two,value=.5){
  pointer=null;
  width(value);
  if(two)container.append(divider,right.node);
  else{divider.remove();right.node.remove();}
  (two?right:left).bar.append(button,hide);
  button.setAttribute('aria-label',two?t('Соединить панели'):t('Разделить панель'));
  button.querySelector('path').setAttribute('d',two?join:separate);
 }
 show(false);
 return {show,button,get ratio(){return ratio;}};
}

// Захватываем указатель только после порога перетаскивания. Область вывода
// второй панели тоже принимает вкладку, в этом случае добавляем её в конец.
export function terminalDrag(container,panes,move){
 const marker=document.createElement('div');
 marker.className='terminal-drop-marker';
 let drag=null,frame=null;
 function position(){
  const {x,y}=drag;
  const pane=panes.find(({node})=>{
   if(!node.isConnected)return false;
   const r=ui.rect(node);
   return x>=r.left&&x<r.right&&y>=r.top&&y<r.bottom;
  });
  if(!pane){marker.remove();return null;}
  const list=pane.list,bounds=ui.rect(list);
  const items=[...list.querySelectorAll('.terminal-tab')];
  const inBar=y<=bounds.bottom;
  if(!items.length||(!inBar&&pane===drag.source)){marker.remove();return null;}
  const before=inBar&&items.find(item=>{const r=ui.rect(item);return x<r.left+r.width/2;});
  const edge=before?ui.rect(before).left:ui.rect(items.at(-1)).right;
  marker.style.left=(Math.max(bounds.left+2,Math.min(bounds.right-2,edge))-bounds.left+list.scrollLeft)+'px';
  if(marker.parentElement!==list)list.append(marker);
  return {pane,slot:before?items.indexOf(before):items.length};
 }
 function scroll(){
  const target=drag.target;
  if(target){
   const list=target.pane.list,r=ui.rect(list);
   const delta=drag.x<r.left+24?-8:drag.x>r.right-24?8:0;
   if(delta&&drag.y<=r.bottom){list.scrollLeft+=delta;drag.target=position();}
  }
  frame=requestAnimationFrame(scroll);
 }
 function cancel(){
  if(!drag)return;
  if(frame!==null)cancelAnimationFrame(frame);
  frame=null;
  drag.item.classList.remove('tab-dragging');
  container.classList.remove('dragging-tabs');
  marker.remove();
  const id=drag.id;drag=null;
  if(container.hasPointerCapture?.(id))container.releasePointerCapture(id);
 }
 container.addEventListener('pointerdown',event=>{
  if(event.button!==0||event.isPrimary===false)return;
  const item=event.target.closest('[role=tab]')?.parentElement;
  if(!item)return;
  const source=panes.find(p=>p.list===item.parentElement);
  const tab=source.tabs[[...source.list.children].indexOf(item)];
  drag={id:event.pointerId,startX:event.clientX,startY:event.clientY,item,source,tab};
 });
 window.addEventListener('pointermove',event=>{
  if(!drag||drag.id!==event.pointerId)return;
  if(frame===null){
   if(Math.hypot(event.clientX-drag.startX,event.clientY-drag.startY)<5)return;
   container.setPointerCapture?.(drag.id);
   container.classList.add('dragging-tabs');
   drag.item.classList.add('tab-dragging');
   frame=requestAnimationFrame(scroll);
  }
  event.preventDefault();
  Object.assign(drag,ui.point(event));
  drag.target=position();
 });
 window.addEventListener('pointerup',event=>{
  if(!drag||drag.id!==event.pointerId)return;
  const {tab,source}=drag;
  Object.assign(drag,ui.point(event));
  const target=frame!==null&&position();
  cancel();
  if(target)move(tab,source,target.pane,target.slot);
 });
 container.addEventListener('lostpointercapture',cancel);
 window.addEventListener('pointercancel',cancel);
 window.addEventListener('blur',cancel);
 window.addEventListener('keydown',event=>{if(event.key==='Escape')cancel();},true);
 return cancel;
}
