import {ui} from './ide-zoom.js';
// Общая полоса для дерева и редактора. Интервалы упорядочены по положению
// на миникарте (0..1). Рисунок ограничен высотой экрана, навигация использует
// исходные координаты, даже если на один пиксель пришлось много строк.
export function changeRail(label,jump){
 const rail=document.createElement('div');
 rail.className='change-rail';rail.hidden=true;
 rail.setAttribute('role','group');rail.setAttribute('aria-label',label);
 let entries=[];
 function draw(){
  const height=rail.clientHeight;
  if(!height||!entries.length)return;
  const fragment=document.createDocumentFragment();
  let start=-1,last=-1,previous;
  for(const entry of entries){
   const pixel=Math.min(height-1,Math.floor(entry.y*height));
   const end=Math.min(height,Math.max(pixel+2,Math.ceil((entry.y+(entry.size||0))*height)));
   if(previous&&previous.dataset.kind===entry.kind&&pixel<=last+1){
    if(end<=last)continue;
   }else{
    if(pixel===start&&end<=last)continue;
    start=pixel;
    previous=document.createElement('span');
    previous.dataset.kind=entry.kind;
    previous.style.top=Math.max(0,start-2)+'px';
    fragment.append(previous);
   }
   last=end;
   previous.style.height=Math.max(4,last-start+2)+'px';
  }
  rail.replaceChildren(fragment);
 }
 const observer=new ResizeObserver(draw);
 observer.observe(rail);
 rail.onclick=event=>{
  const bounds=ui.rect(rail);
  if(!bounds.height)return;
  const y=(ui.px(event.clientY)-bounds.top)/bounds.height;
  let lo=0,hi=entries.length;
  while(lo<hi){
   const mid=(lo+hi)>>1;
   if(entries[mid].y<=y)lo=mid+1;else hi=mid;
  }
  const before=entries[lo-1],after=entries[lo];
  const up=before?Math.max(0,y-before.y-(before.size||0)):Infinity;
  const down=after?after.y-y:Infinity;
  if(Math.min(up,down)*bounds.height<=4)jump(up<=down?before:after,y);
 };
 return {
  rail,
  render(data){
   entries=data;rail.hidden=!entries.length;
   if(entries.length)draw();else rail.replaceChildren();
  },
  dispose(){observer.disconnect();rail.remove();entries=[];}
 };
}
