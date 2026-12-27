import {ui} from './ide-zoom.js';
// Размер нижней панели задаётся долей окна и сохраняется отдельно для Git и терминала.
export function bottomResize(panel,splitter,{key,minimum,maximum,readPreference,writePreference,fit}){
 const defaultRatio=1/3;
 let pointer=null;
 const saved=Number(readPreference(key));
 let ratio=Number.isFinite(saved)&&saved>0?Math.max(minimum,Math.min(maximum,saved)):defaultRatio;
 function size(persist=false){
  panel.style.height=`${ui.height*ratio}px`;
  splitter.setAttribute('aria-valuenow',String(Math.round(ratio*100)));
  if(persist)writePreference(key,String(ratio));
  fit?.();
 }
 splitter.onpointerdown=event=>{if(event.button!==0)return;pointer=event.pointerId;splitter.setPointerCapture(pointer);event.preventDefault();};
 splitter.onpointermove=event=>{if(event.pointerId!==pointer)return;ratio=Math.max(minimum,Math.min(maximum,(ui.rect(panel).bottom-ui.px(event.clientY))/ui.height));size(true);};
 const finish=()=>{pointer=null;};for(const event of ['pointerup','pointercancel','lostpointercapture'])splitter.addEventListener(event,finish);
 splitter.onkeydown=event=>{const value={ArrowUp:ratio+.02,ArrowDown:ratio-.02,Home:minimum,End:maximum}[event.key];if(value!==undefined){event.preventDefault();ratio=Math.max(minimum,Math.min(maximum,value));size(true);}};
 splitter.ondblclick=()=>{ratio=defaultRatio;size(true);};
 window.addEventListener('resize',()=>size());
 size();
 return size;
}
