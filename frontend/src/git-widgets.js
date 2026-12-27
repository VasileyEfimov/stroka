import {t} from './i18n.js';
import {ui} from './ide-zoom.js';
import {gitIcon as icon} from './git-icons.js';

export function el(tag,cls,text){
 const node=document.createElement(tag);
 if(cls)node.className=cls;
 if(text!=null)node.textContent=text;
 return node;
}
export function button(text,click,cls='',glyph){
 const node=el('button',cls,text);node.type='button';node.onclick=click;
 if(glyph)node.prepend(icon(glyph));return node;
}

export function splitter(grid,list,key='--git-left',direction=1){
 const grip=el('div','git-splitter');
 grip.setAttribute('role','separator');
 grip.setAttribute('aria-orientation','vertical');
 grip.dataset.hint=t('Изменить ширину панелей. Двойной щелчок — исходная ширина');
 grip.onpointerdown=e=>{
  if(e.button!==0||!e.isPrimary||!grid.clientWidth)return;
  e.preventDefault();
  grip.setPointerCapture(e.pointerId);
  const width=grid.clientWidth,start=ui.rect(list).width;
  grip.onpointermove=move=>{
   if(move.pointerId!==e.pointerId)return;
   const fraction=(start+direction*ui.px(move.clientX-e.clientX))/width;
   grid.style.setProperty(key,Math.max(0,Math.min(1,fraction))*100+'%');
  };
 };
 grip.onlostpointercapture=()=>{grip.onpointermove=null;};
 grip.ondblclick=()=>grid.style.removeProperty(key);
 return grip;
}
