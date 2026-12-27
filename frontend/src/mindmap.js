import {t,tError} from './i18n.js';
import {ui} from './ide-zoom.js';
import {commandKey} from './command-key.js';
// Формат не зависит от временного пользовательского названия «Майнд-карта».
export const emptyMindmap=()=>({type:'stroka-mindmap',version:1,nodes:[],edges:[]});
const bytes=text=>new TextEncoder().encode(text).length;
export function parseMindmap(text){
 if(text==='')return emptyMindmap();
 const fail=()=>{throw Error(t('Повреждена майнд-карта или версия формата не поддерживается.'));};
 if(bytes(text)>4*1024*1024)fail();
 let value;try{value=JSON.parse(text);}catch{fail();}
 const keys=(v,names)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===names.length&&names.every(k=>Object.hasOwn(v,k));
 if(!keys(value,['type','version','nodes','edges'])||value.type!=='stroka-mindmap'||value.version!==1||!Array.isArray(value.nodes)||!Array.isArray(value.edges)||value.nodes.length>1000||value.edges.length>4000)fail();
 const ids=new Set(),nodes=new Set(),pairs=new Set();let childrenCount=0;
 const id=s=>typeof s==='string'&&bytes(s)>0&&bytes(s)<=100;
 const coordinate=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=20000;
 const string=s=>typeof s==='string'&&bytes(s)<=100000;
 for(const n of value.nodes){
  if(!keys(n,['id','x','y','text','children'])||!id(n.id)||ids.has(n.id)||!coordinate(n.x)||!coordinate(n.y)||!string(n.text)||!Array.isArray(n.children)||n.children.length>100||!n.children.every(string))fail();
  childrenCount+=n.children.length;if(childrenCount>4000)fail();
  ids.add(n.id);nodes.add(n.id);
 }
 for(const e of value.edges){
  const pair=JSON.stringify([e.from,e.to]);
  if(!keys(e,['id','from','to'])||!id(e.id)||ids.has(e.id)||!nodes.has(e.from)||!nodes.has(e.to)||e.from===e.to||pairs.has(pair))fail();
  ids.add(e.id);pairs.add(pair);
 }
 return value;
}
const clamp=v=>Math.max(0,Math.min(20000,Math.round(v/20)*20));
export function removeMindmapNode(model,id){model.nodes=model.nodes.filter(n=>n.id!==id);model.edges=model.edges.filter(e=>e.from!==id&&e.to!==id);}

export function setupMindmap(host,{changed,undo,message,enabled=()=>true}){
 let model=emptyMindmap(),source=null,owner=null,selected=null,linkFrom=null,drag=null,zoom=1;
 let view=null,textTarget=null,layoutFrame=null;
 host.className='mindmap-editor';host.hidden=true;
 const toolbar=document.createElement('div');toolbar.className='mindmap-toolbar';toolbar.setAttribute('aria-label',t('Инструменты майнд-карты'));
 const scroller=document.createElement('div');scroller.className='mindmap-scroll';scroller.tabIndex=0;scroller.setAttribute('aria-label',t('Холст майнд-карты'));
 const extent=document.createElement('div');extent.className='mindmap-extent';
 const surface=document.createElement('div');surface.className='mindmap-surface';
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');svg.classList.add('mindmap-links');
 const cards=document.createElement('div');cards.className='mindmap-cards';
 const cardFor=id=>[...cards.children].find(card=>card.dataset.node===id);
 surface.append(svg,cards);extent.append(surface);scroller.append(extent);host.append(toolbar,scroller);
 const hint=document.createElement('span');hint.className='mindmap-hint';
 const button=(label,action,parent=toolbar)=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=()=>{if(enabled())action();};parent.append(b);return b;};
 const unique=()=>{let id;do{id='m'+Math.random().toString(36).slice(2)+Date.now().toString(36);}while(model.nodes.some(n=>n.id===id)||model.edges.some(e=>e.id===id));return id;};
 const error=e=>message(tError(e));
 const commit=(group='')=>{
  if(!enabled())return;
  try{const next=JSON.stringify(model,null,2);parseMindmap(next);source=next;changed(next,group);}
  catch(e){model=parseMindmap(source||'');render();error(e);}
 };
 function add(x,y){
  if(model.nodes.length>=1000){message(t('Допускается не более 1000 блоков.'));return;}
  const n={id:unique(),x:clamp(x),y:clamp(y),text:'',children:[]};model.nodes.push(n);selected=n.id;linkFrom=null;render();commit();cardFor(n.id)?.querySelector('textarea')?.focus();
 }
 button(t('+ Блок'),()=>add((scroller.scrollLeft+80)/zoom,(scroller.scrollTop+80)/zoom));
 const linkButton=button(t('Связать'),()=>{if(!model.nodes.some(n=>n.id===selected)){message(t('Сначала выберите блок за его заголовок.'));return;}linkFrom=linkFrom===selected?null:selected;refreshSelection();});
 const deleteButton=button(t('Удалить'),()=>{if(model.nodes.some(n=>n.id===selected))removeMindmapNode(model,selected);else model.edges=model.edges.filter(e=>e.id!==selected);selected=null;linkFrom=null;render();commit();});
 button(t('Отменить'),()=>undo(false));button(t('Повторить'),()=>undo(true));
 const zoomOut=button('−',()=>setZoom(zoom-.1));zoomOut.setAttribute('aria-label',t('Уменьшить холст'));
 const zoomButton=button('100%',()=>setZoom(1));zoomButton.setAttribute('aria-label',t('Сбросить масштаб холста'));
 const zoomIn=button('+',()=>setZoom(zoom+.1));zoomIn.setAttribute('aria-label',t('Увеличить холст'));
 for(const b of [zoomOut,zoomButton,zoomIn])b.dataset.hint='';
 toolbar.append(hint);
 function setZoom(value){zoom=Math.max(.3,Math.min(2,Math.round(value*10)/10));layout();saveView();}
 function saveView(){
  if(view&&!host.hidden)Object.assign(view,{mapZoom:zoom,mapLeft:scroller.scrollLeft,mapTop:scroller.scrollTop});
 }
 function refreshSelection(){
  cards.querySelectorAll('.mindmap-node').forEach(card=>card.classList.toggle('selected',card.dataset.node===selected));
  svg.querySelectorAll('[data-edge]').forEach(path=>path.classList.toggle('selected',path.dataset.edge===selected));
  linkButton.setAttribute('aria-pressed',String(!!linkFrom));deleteButton.disabled=!selected;
  hint.textContent=linkFrom?t('Выберите другой блок для стрелки. Esc — отмена.'):model.nodes.length?t('Тяните за заголовок · Двойной щелчок — блок'):t('Двойной щелчок по сетке или «+ Блок»');
 }
 function select(id){
  if(linkFrom&&model.nodes.some(n=>n.id===id)){
   if(linkFrom!==id&&!model.edges.some(e=>e.from===linkFrom&&e.to===id)){
    if(model.edges.length>=4000){message(t('Допускается не более 4000 связей.'));return;}
    model.edges.push({id:unique(),from:linkFrom,to:id});linkFrom=null;selected=id;layout();commit();
   }else linkFrom=null;
  }else selected=id;
  refreshSelection();
 }
 function layout(){
  // Высота берется из реальных полей: связи остаются на границе блока при переносах текста.
  const sizes=new Map(),nodeByID=new Map(model.nodes.map(n=>[n.id,n]));let width=1600,height=1000;
  cards.querySelectorAll('.mindmap-node').forEach(card=>{const n=nodeByID.get(card.dataset.node);if(!n)return;card.style.left=n.x+'px';card.style.top=n.y+'px';sizes.set(n.id,{x:n.x,y:n.y,w:260,h:card.offsetHeight||160});width=Math.max(width,n.x+600);height=Math.max(height,n.y+(card.offsetHeight||160)+400);});
  surface.style.width=width+'px';surface.style.height=height+'px';surface.style.transform=`scale(${zoom})`;extent.style.width=width*zoom+'px';extent.style.height=height*zoom+'px';zoomButton.textContent=Math.round(zoom*100)+'%';
  svg.setAttribute('width',width);svg.setAttribute('height',height);svg.replaceChildren();
  const defs=document.createElementNS(ns,'defs'),marker=document.createElementNS(ns,'marker');marker.id='mindmap-arrow';marker.setAttribute('viewBox','0 0 10 10');marker.setAttribute('refX','9');marker.setAttribute('refY','5');marker.setAttribute('markerWidth','8');marker.setAttribute('markerHeight','8');marker.setAttribute('orient','auto');const triangle=document.createElementNS(ns,'path');triangle.setAttribute('d','M 0 0 L 10 5 L 0 10 z');triangle.setAttribute('fill','var(--muted)');marker.append(triangle);defs.append(marker);svg.append(defs);
  for(const edge of model.edges){
   const a=sizes.get(edge.from),b=sizes.get(edge.to);if(!a||!b)continue;
   const ac={x:a.x+a.w/2,y:a.y+a.h/2},bc={x:b.x+b.w/2,y:b.y+b.h/2};let dx=bc.x-ac.x,dy=bc.y-ac.y;if(!dx&&!dy)dx=1;
   const ta=1/Math.max(Math.abs(dx)/(a.w/2),Math.abs(dy)/(a.h/2)),tb=1/Math.max(Math.abs(dx)/(b.w/2),Math.abs(dy)/(b.h/2));
   const path=document.createElementNS(ns,'path');path.dataset.edge=edge.id;path.dataset.hint='';path.setAttribute('d',`M ${ac.x+dx*ta} ${ac.y+dy*ta} L ${bc.x-dx*tb} ${bc.y-dy*tb}`);path.setAttribute('marker-end','url(#mindmap-arrow)');path.setAttribute('tabindex','0');path.setAttribute('role','button');path.setAttribute('aria-label',t('Связь: ')+(nodeByID.get(edge.from).text.slice(0,40)||t('блок'))+' → '+(nodeByID.get(edge.to).text.slice(0,40)||t('блок')));path.onclick=()=>{selected=edge.id;linkFrom=null;refreshSelection();};path.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();path.onclick();}if(e.key==='Delete'){e.preventDefault();selected=edge.id;deleteButton.click();}};svg.append(path);
  }
  refreshSelection();
 }
 function render(){
  cards.replaceChildren();
  for(const node of model.nodes){
   const card=document.createElement('section');card.className='mindmap-node';card.dataset.node=node.id;
   const header=document.createElement('div');header.className='mindmap-node-header';header.tabIndex=0;header.dataset.hint='';header.setAttribute('role','button');header.setAttribute('aria-label',t('Переместить или выбрать блок'));header.textContent=t('⠿ Блок');
   header.onclick=()=>select(node.id);
   header.onkeydown=e=>{
    if(e.key==='Enter'){e.preventDefault();select(node.id);return;}
    if(e.key==='Delete'||e.key==='Backspace'){e.preventDefault();selected=node.id;deleteButton.click();return;}
    const delta={ArrowLeft:[-20,0],ArrowRight:[20,0],ArrowUp:[0,-20],ArrowDown:[0,20]}[e.key];
    if(delta){e.preventDefault();if(!enabled())return;node.x=clamp(node.x+delta[0]);node.y=clamp(node.y+delta[1]);layout();commit();}
   };
   header.onpointerdown=e=>{
    if(e.button!==0||!enabled()||linkFrom)return;e.preventDefault();header.focus();selected=node.id;refreshSelection();
    drag={pointer:e.pointerId,node,x:ui.px(e.clientX),y:ui.px(e.clientY),oldX:node.x,oldY:node.y,capture:header};header.setPointerCapture?.(e.pointerId);
   };
   const field=(text,index)=>{
    const area=document.createElement('textarea');area.value=text;area.setAttribute('aria-label',index===null?t('Основной текст блока'):t('Текст подблока ')+(index+1));area.placeholder=index===null?t('Напишите мысль…'):t('Текст подблока…');area.maxLength=25000;area.rows=2;
    const fit=()=>{area.style.height='auto';area.style.height=Math.max(64,area.scrollHeight)+'px';};
    area.addEventListener('focus',()=>{textTarget=area;selected=node.id;refreshSelection();});
    area.addEventListener('beforeinput',e=>{if(!enabled())e.preventDefault();});
    const input=()=>{if(!enabled()){area.value=index===null?node.text:node.children[index];return;}if(index===null)node.text=area.value;else node.children[index]=area.value;fit();layout();commit(node.id+':'+index);};
    area.addEventListener('input',input);area.addEventListener('compositionend',input);
    area.addEventListener('keydown',e=>{const key=e.code||e.key;if(commandKey(e)&&['KeyZ','KeyY','z','y'].includes(key)&&!e.isComposing){e.preventDefault();e.stopPropagation();undo(key==='KeyY'||key==='y'||e.shiftKey);}});
    return area;
   };
   card.append(header,field(node.text,null));
   node.children.forEach((text,index)=>{const child=document.createElement('div');child.className='mindmap-child';child.append(field(text,index));const remove=button('×',()=>{node.children.splice(index,1);render();commit();},child);remove.dataset.hint='';remove.setAttribute('aria-label',t('Удалить подблок ')+(index+1));card.append(child);});
   const addChild=button(t('+ Подблок'),()=>{if(node.children.length>=100||model.nodes.reduce((sum,n)=>sum+n.children.length,0)>=4000){message(t('Допускается до 100 подблоков на блок и до 4000 на карту.'));return;}node.children.push('');render();commit();cardFor(node.id)?.querySelector('.mindmap-child:last-of-type textarea')?.focus();},card);addChild.className='mindmap-add-child';
   cards.append(card);
  }
  layout();
  // Один пересчет на весь набор полей вместо отдельного кадра для каждого подблока.
  if(layoutFrame!==null)cancelAnimationFrame(layoutFrame);
  layoutFrame=requestAnimationFrame(()=>{layoutFrame=null;if(host.hidden)return;cards.querySelectorAll('textarea').forEach(area=>{area.style.height='auto';area.style.height=Math.max(64,area.scrollHeight)+'px';});layout();});
 }
 function finish(cancel=false){
  if(!drag)return;const d=drag;drag=null;
  if(cancel&&d.node){d.node.x=d.oldX;d.node.y=d.oldY;layout();}
  else if(d.node&&(d.oldX!==d.node.x||d.oldY!==d.node.y))commit();
  if(d.capture.hasPointerCapture?.(d.pointer))d.capture.releasePointerCapture(d.pointer);
 }
 host.addEventListener('pointermove',e=>{if(!drag||drag.pointer!==e.pointerId)return;if(drag.node){drag.node.x=clamp(drag.oldX+(ui.px(e.clientX)-drag.x)/zoom);drag.node.y=clamp(drag.oldY+(ui.px(e.clientY)-drag.y)/zoom);layout();}else{scroller.scrollLeft=drag.left+drag.x-ui.px(e.clientX);scroller.scrollTop=drag.top+drag.y-ui.px(e.clientY);}});
 host.addEventListener('pointerup',()=>finish());host.addEventListener('pointercancel',()=>finish(true));host.addEventListener('lostpointercapture',()=>finish(true));window.addEventListener('blur',()=>finish(true));
 host.addEventListener('keydown',e=>{if(e.key==='Escape'){finish(true);linkFrom=null;refreshSelection();}if(commandKey(e)&&['Equal','Minus','Digit0','NumpadAdd','NumpadSubtract','Numpad0'].includes(e.code)){e.preventDefault();e.stopPropagation();setZoom(['Digit0','Numpad0'].includes(e.code)?1:zoom+(['Minus','NumpadSubtract'].includes(e.code)?-.1:.1));}});
 const background=e=>!e.target.closest('.mindmap-node,[data-edge]');
 scroller.addEventListener('dblclick',e=>{if(!background(e)||!enabled())return;const r=ui.rect(scroller);add((ui.px(e.clientX)-r.left+scroller.scrollLeft)/zoom,(ui.px(e.clientY)-r.top+scroller.scrollTop)/zoom);});
 scroller.addEventListener('pointerdown',e=>{if(e.button!==0||!background(e)||!enabled())return;e.preventDefault();scroller.focus();selected=null;linkFrom=null;refreshSelection();drag={pointer:e.pointerId,x:ui.px(e.clientX),y:ui.px(e.clientY),left:scroller.scrollLeft,top:scroller.scrollTop,capture:scroller};scroller.setPointerCapture?.(e.pointerId);});
 scroller.addEventListener('wheel',e=>{if(!commandKey(e))return;e.preventDefault();setZoom(zoom+(e.deltaY<0?.1:-.1));},{passive:false});
 scroller.addEventListener('scroll',saveView);
 return {
  saveView,
  load(text,tab,state){
   if(source===text&&view===state)return;
   finish(true);
   if(view!==state){saveView();owner=tab;view=state;selected=null;linkFrom=null;}
   model=parseMindmap(text);source=text;zoom=view.mapZoom||1;render();
   scroller.scrollLeft=view.mapLeft||0;scroller.scrollTop=view.mapTop||0;
  },
  hide(){finish(true);saveView();view=null;owner=null;host.hidden=true;if(layoutFrame!==null){cancelAnimationFrame(layoutFrame);layoutFrame=null;}},
  focus(){scroller.focus();},
  async editCommand(name){
   const area=textTarget;if(!area?.isConnected||!enabled()){message(t('Сначала установите курсор в тексте блока.'));return;}
   area.focus();
   if(name==='selectAll'){area.select();return;}
   if(name==='paste'){
    const tab=owner,start=area.selectionStart,end=area.selectionEnd,previous=area.value;
    try{const text=await navigator.clipboard.readText();if(owner!==tab||!area.isConnected||!enabled()||previous!==area.value)return;area.setRangeText(text,start,end,'end');area.dispatchEvent(new Event('input',{bubbles:true}));}
    catch{message(t('Для вставки используйте Ctrl+V.'));}
   }else document.execCommand?.(name);
  },
 };
}
