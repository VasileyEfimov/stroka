import {t} from './i18n.js';
import {ui} from './ide-zoom.js';
import {changeRail} from './change-rail.js';
import {treeRowHeight} from './workspace-list.js';

const svgNS='http://www.w3.org/2000/svg';
const clamp=(value,max)=>Math.max(0,Math.min(value,max));

// Карта живёт столько же, сколько дерево. Масштабируем только координаты
// строк, имена не копируем в разметку и не создаём второе дерево кнопок.
export function workspaceMinimap(tree,{items,list,rows,expanded,fileTone,coloredIndices,selected,visible}){
 const map=document.createElement('div'),image=document.createElementNS(svgNS,'svg');
 const frame=document.createElement('span'),marker=document.createElement('span');
 map.className='workspace-minimap';map.tabIndex=0;map.hidden=!visible;
 map.setAttribute('role','scrollbar');map.setAttribute('aria-controls',tree.id);
 map.setAttribute('aria-label',t('Миникарта пространства'));
 map.setAttribute('aria-valuemin','0');map.setAttribute('aria-valuemax','100');
 image.setAttribute('aria-hidden','true');image.setAttribute('preserveAspectRatio','none');
 frame.className='workspace-map-frame';marker.className='workspace-map-selection';
 map.append(image,frame,marker);tree.after(map);
 const strip=changeRail(t('Подсвеченные файлы'),entry=>scroll(entry.center-tree.clientHeight/2));
 map.before(strip.rail);
 // Правый клик по навигационным полосам не относится к корню дерева.
 map.oncontextmenu=strip.rail.oncontextmenu=event=>{
  event.preventDefault();event.stopPropagation();
 };
 let tones=null;
 let pending=0,drag=null,scale=0,frameTop=0,frameHeight=0,points=[];
 let samples=[];
 const positions=new Map();
 function mark(){
  if(map.hidden)return;
  const index=list?.indexOf(selected);
  const y=items?(index===undefined?undefined:center(index)*scale):positions.get(selected);
  marker.hidden=y===undefined;
  if(!marker.hidden)marker.style.top=y+'px';
 }
 function move(){
  if(map.hidden)return;
  const total=tree.scrollHeight,view=tree.clientHeight,height=map.clientHeight;
  const max=total-view,ratio=max>0?clamp(tree.scrollTop/max,1):0;
  frame.hidden=max<=0;
  frameHeight=max>0?Math.min(height,Math.max(9,view/total*height)):height;
  frameTop=ratio*(height-frameHeight);
  frame.style.height=frameHeight+'px';
  frame.style.transform='translateY('+frameTop+'px)';
  map.setAttribute('aria-valuenow',String(Math.round(ratio*100)));
 }
 // Виртуальный список имеет отступ 4 px. В каждой плотной группе
 // отдаём приоритет каталогу, даже если его строка сейчас вне DOM.
 const center=i=>4+(i+.5)*treeRowHeight;
 function snapshot(height){
  const result=[];
  if(items){
   const count=Math.min(items.length,Math.max(1,Math.floor(height/2)));
   // Состав списка неизменен до следующего render. При смене цветов
   // и ширины панели не обходим заново всю структуру.
   if(samples.length!==count){
    samples=Array.from({length:count},(_,i)=>{
     const start=Math.floor(i*items.length/count),end=Math.floor((i+1)*items.length/count);
     for(let j=start;j<end;j++)if(items[j].node.directory)return j;
     return Math.floor((start+end-1)/2);
    });
   }
   for(const at of samples){
    const {node,depth}=items[at];
    result.push({path:node.path,name:node.name,depth,y:center(at)*scale,
     folder:node.directory?expanded(node)?'open':'closed':''});
   }
  }else{
   // Нативные details могут скрывать целые ветки, а длинные имена папок
   // переносятся. Берём реальные размеры только у небольших деревьев.
   const origin=ui.rect(tree).top-tree.scrollTop;
   for(const el of tree.querySelectorAll('summary,.tree-file')){
    // WebKit сохраняет размеры строк внутри уже свёрнутого details.
    // Скрывается группа под summary, сам заголовок остаётся на карте.
    if(el.closest('details:not([open]) > div'))continue;
    const path=el.dataset.path||el.dataset.deletedPath,entry=rows.get(path);
    if(map.hidden&&(el.tagName==='SUMMARY'||!fileTone(path)))continue;
    const rect=ui.rect(el);
    if(!rect.height)continue;
    const y=(rect.top-origin+rect.height/2)*scale;
    positions.set(path,y);
    result.push({path,name:entry?.node.name||el.textContent,depth:entry?.depth??path.split('/').length-1,y,
     folder:el.tagName==='SUMMARY'?el.parentElement.open?'open':'closed':''});
   }
  }
  return result;
 }
 function draw(){
  pending=0;
  // Высота панели не зависит от того, видна ли карта и есть ли метки.
  // При скрытой карте оставляем навигацию без отрисовки самого SVG.
  const height=tree.parentElement.clientHeight;
  if(!height||!tree.scrollHeight)return;
  // Короткое дерево не растягиваем на всю высоту панели.
  scale=tree.scrollHeight>tree.clientHeight?height/tree.scrollHeight:8/treeRowHeight;
  positions.clear();
  points=map.hidden&&items?[]:snapshot(height);
  // Для полосы нужны и те файлы, которые не попали в прореженный рисунок.
  // Виртуальный индекс меняется только при перестроении дерева. Повторный
  // обход нужен лишь при смене статусов или набора несохранённых путей.
  if(!items||!tones){
   tones=[];
   const source=items||points;
   const indices=items?coloredIndices(items):null;
   for(const i of indices||source.keys()){
    const entry=source[i];
    if(items?entry.node.directory:entry.folder)continue;
    const kind=fileTone(items?entry.node.path:entry.path);
    if(kind)tones.push({kind,center:items?center(i):entry.y/scale});
   }
  }
  strip.render(tones.map(entry=>({...entry,y:entry.center*scale/height})));
  if(map.hidden)return;
  const paths=new Map();
  for(const {path,name,depth,y,folder} of points){
   const kind=folder||fileTone(path)||'file';
   const x=2+Math.min(16,depth*3),top=clamp(Math.round(y),height-1);
   const length=Math.min(27-x,Math.max(4,Math.round(name.length*1.35)));
   const glyph=folder==='open'?'l4 0 -2 3z':folder==='closed'?'l0 4 3 -2z':'h2v1h-2z';
   const line=folder?1.6:.8;
   const shape='M'+x+' '+Math.max(0,top-(folder?1:0))+glyph+
    'M'+(x+5)+' '+top+'h'+length+'v'+line+'h-'+length+'z';
   paths.set(kind,(paths.get(kind)||'')+shape);
  }
  image.setAttribute('viewBox','0 0 34 '+height);
  image.replaceChildren();
  for(const [kind,d] of paths){
   const path=document.createElementNS(svgNS,'path');
   path.setAttribute('class','map-'+kind);path.setAttribute('d',d);image.append(path);
  }
  delete map.dataset.hintY;
  map.dataset.hint='';
  mark();move();
 }
 function schedule(){
  if(!pending)pending=requestAnimationFrame(draw);
 }
 function scroll(top){
  tree.scrollTop=clamp(top,Math.max(0,tree.scrollHeight-tree.clientHeight));
  move();
 }
 function dragTo(y){
  const ratio=(y-drag.offset)/Math.max(1,map.clientHeight-frameHeight);
  scroll(ratio*(tree.scrollHeight-tree.clientHeight));
 }
 function describe(y){
  const row=points.find((p,i)=>y<=(p.y+(points[i+1]?.y??p.y+8))/2);
  const title=row?row.path+(row.folder==='open'?t(' · раскрыт'):row.folder==='closed'?t(' · свёрнут'):''):'';
  if(map.dataset.hint===title)return;
  if(row)map.dataset.hintY=String(row.y);
  else delete map.dataset.hintY;
  map.dataset.hint=title;
 }
 map.onpointerdown=e=>{
  if(e.button!==0||drag||!scale)return;
  e.preventDefault();map.focus({preventScroll:true});
  if(frame.hidden)return;
  const y=ui.px(e.clientY)-ui.rect(map).top;
  map.setPointerCapture(e.pointerId);
  const inside=y>=frameTop&&y<=frameTop+frameHeight;
  if(!inside)scroll(y/scale-tree.clientHeight/2);
  drag={id:e.pointerId,offset:y-frameTop};
 };
 map.onpointermove=e=>{
  const y=ui.px(e.clientY)-ui.rect(map).top;
  if(!drag){describe(y);return;}
  if(e.pointerId!==drag.id)return;
  dragTo(y);
 };
 function finish(event){
  if(event&&event.pointerId!==drag?.id)return;
  const id=drag?.id;drag=null;
  if(id!==undefined&&map.hasPointerCapture(id))map.releasePointerCapture(id);
 }
 map.onpointerup=map.onpointercancel=map.onlostpointercapture=finish;
 map.onwheel=e=>{
  if(e.ctrlKey||e.metaKey||!e.deltaY)return;
  e.preventDefault();
  scroll(tree.scrollTop+e.deltaY*(e.deltaMode===1?treeRowHeight:e.deltaMode===2?tree.clientHeight:1));
 };
 map.onkeydown=e=>{
  const top=tree.scrollTop;
  const next={ArrowUp:top-treeRowHeight,ArrowDown:top+treeRowHeight,PageUp:top-tree.clientHeight,
   PageDown:top+tree.clientHeight,Home:0,End:tree.scrollHeight}[e.key];
  if(next===undefined)return;
  e.preventDefault();e.stopPropagation();scroll(next);
 };
 const observer=new ResizeObserver(schedule);
 observer.observe(tree);observer.observe(map);
 tree.addEventListener('scroll',move);
 if(!items)tree.addEventListener('toggle',schedule,true);
 schedule();
 return {
  colorsChanged(){tones=null;schedule();},
  select(path){selected=path;mark();},
  focused:()=>document.activeElement===map,
  focus:()=>map.focus({preventScroll:true}),
  visible(show){
   finish();
   if(!show&&document.activeElement===map)map.blur();
   map.hidden=!show;schedule();
  },
  dispose(){
   finish();strip.dispose();observer.disconnect();cancelAnimationFrame(pending);
   tree.removeEventListener('scroll',move);tree.removeEventListener('toggle',schedule,true);
  },
 };
}
