import {t} from './i18n.js';
import {agentBackground} from './agent-background.js';
import {ui} from './ide-zoom.js';
// Координаты отсчитываются от окна WebView. При временном уменьшении
// окна ограничиваем показ, сохраняя выбор пользователя для большого экрана.
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));

export function fitPanel(box,width,height){
 const w=clamp(box.w||370,Math.min(width,278),width);
 const h=clamp(box.h||540,Math.min(height,240),height);
 return {
  x:clamp(box.x??width-w-16,0,width-w),
  y:clamp(box.y??80,0,height-h),w,h,
 };
}

export function changePanel(start,edge,dx,dy,width,height){
 if(edge==='move')return fitPanel({...start,x:start.x+dx,y:start.y+dy},width,height);
 let {x,y,w,h}=start;
 const right=x+w,bottom=y+h;
 if(edge.includes('w')){x=clamp(x+dx,0,Math.max(0,right-278));w=right-x;}
 if(edge.includes('n')){y=clamp(y+dy,0,Math.max(0,bottom-240));h=bottom-y;}
 if(edge.includes('e'))w=clamp(w+dx,Math.min(278,width-x),width-x);
 if(edge.includes('s'))h=clamp(h+dy,Math.min(240,height-y),height-y);
 return {x,y,w,h};
}

export function panelLayout(panel,readPreference,writePreference,dismiss){
 agentBackground(panel);
 const handle=panel.querySelector('.agent-drag');
 const pin=panel.querySelector('.agent-pin');
 const head=panel.querySelector('.agent-top');
 const grip=panel.querySelector('.agent-grip');
 const layouts=new Map();
 let layout,root,drag;
 const pref=()=> 'stroka.agent-layout:'+root;
 function save(){
  if(root)writePreference(pref(),JSON.stringify(layout));
 }
 function render(){
  if(!layout||panel.hidden)return;
  const floating=layout.floating;
  panel.classList.toggle('agent-floating',floating);
  pin.dataset.hint=floating?t('Закрепить справа'):t('Открепить панель');
  pin.setAttribute('aria-label',pin.dataset.hint);
  pin.setAttribute('aria-pressed',String(!floating));
  handle.hidden=floating;
  grip.hidden=!floating;
  if(floating){
   const {x,y,w,h}=fitPanel(layout,ui.width,ui.height);
   Object.assign(panel.style,{left:x+'px',top:y+'px',width:w+'px',height:h+'px'});
  }else{
   const width=clamp(layout.width||370,260,ui.width*.65);
   Object.assign(panel.style,{left:'',top:'',height:'',width:width+'px'});
   handle.setAttribute('aria-valuenow',String(Math.round(width)));
  }
 }
 function restore(directory){
  drag=null;
  root=directory;
  if(!layouts.has(root)){
   let value;
   try{value=JSON.parse(readPreference(pref()));}catch{}
   const settings={floating:value?.floating===true};
   for(const key of ['x','y','w','h','width'])if(Number.isFinite(value?.[key]))settings[key]=value[key];
   layouts.set(root,settings);
  }
  layout=layouts.get(root);
  render();
 }
 pin.onclick=()=>{
  dismiss();
  layout.floating=!layout.floating;
  render();save();
 };
 function begin(event,edge){
  if(event.button!==0||drag||!edge)return;
  if(edge==='move'&&(!layout.floating||event.target.closest('button')))return;
  event.preventDefault();
  dismiss();
  drag={edge,id:event.pointerId,x:ui.px(event.clientX),y:ui.px(event.clientY),box:fitPanel(layout,ui.width,ui.height),width:panel.offsetWidth};
  panel.setPointerCapture(event.pointerId);
 }
 head.onpointerdown=e=>begin(e,'move');
 handle.onpointerdown=e=>begin(e,'dock');
 for(const edge of ['n','ne','e','se','s','sw','w','nw']){
  const target=document.createElement('span');
  target.className='agent-edge '+edge;
  target.style.cursor=edge+'-resize';
  target.onpointerdown=e=>begin(e,edge);
  panel.append(target);
 }
 panel.onpointermove=e=>{
  if(drag?.id!==e.pointerId)return;
  const dx=ui.px(e.clientX)-drag.x,dy=ui.px(e.clientY)-drag.y;
  if(drag.edge==='dock')layout.width=clamp(drag.width-dx,260,ui.width*.65);
  else Object.assign(layout,changePanel(drag.box,drag.edge,dx,dy,ui.width,ui.height));
  render();
 };
 panel.onlostpointercapture=e=>{
  if(drag?.id!==e.pointerId)return;
  drag=null;save();
 };
 handle.onkeydown=e=>{
  if(!['ArrowLeft','ArrowRight'].includes(e.key))return;
  e.preventDefault();
  layout.width=clamp(panel.offsetWidth+(e.key==='ArrowLeft'?20:-20),260,ui.width*.65);
  render();save();
 };
 grip.onkeydown=e=>{
  const delta={ArrowLeft:[-16,0],ArrowRight:[16,0],ArrowDown:[0,16],ArrowUp:[0,-16]}[e.key];
  if(!delta)return;
  e.preventDefault();
  Object.assign(layout,changePanel(fitPanel(layout,ui.width,ui.height),e.shiftKey?'se':'move',...delta,ui.width,ui.height));
  render();save();
 };
 window.addEventListener('resize',render);
 return restore;
}
