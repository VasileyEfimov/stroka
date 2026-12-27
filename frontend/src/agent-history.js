import {ui} from './ide-zoom.js';

// Старые сообщения разбиваем на страницы. Последние вопрос и ответ всегда
// остаются в конце ленты для потока текста, уточнения и отката отправки.
const size=8;
const limit=24;
export function agentHistory(log,bubble){
 const live=new Set(),interacted=new Map();
 let pages=[],items,agent;
 let offset=0,idle,checkedAt=0,reserve=0;
 // Запись scrollTop во время плавной прокрутки сбрасывает оставшийся
 // ход колеса в WebKit. Пока лента движется, компенсируем рост страниц
 // отступом за верхней границей экрана. После остановки возвращаем
 // обычные координаты одним сдвигом без изменения видимого сообщения.
 function settle(){
  clearTimeout(idle);idle=null;
  if(!offset)return;
  const y=log.scrollTop;
  pages[0].box.style.marginTop='';
  log.scrollTop=y?y+offset:0;
  offset=0;
 }
 function scrolling(){
  if(!pages.length)return;
  clearTimeout(idle);
  idle=setTimeout(settle,250);
 }
 function compensate(delta){
  if(!delta)return;
  const y=log.scrollTop;
  // Вблизи начала ленты нельзя прятать верх первой страницы или
  // оставлять пустой участок перед ней.
  if(idle&&y+Math.min(0,offset+delta)>Math.max(500,log.clientHeight)){
   offset+=delta;
   pages[0].box.style.marginTop=-offset+'px';
  }else log.scrollTop=y+delta;
 }
 function render(item){
  if(interacted.has(item))return interacted.get(item);
  const node=bubble(item,agent);
  // При возврате к ответу сохраняем раскрытые карточки, перенос строк
  // и выбранный вид схемы. Сбрасываем эти узлы вместе с открытым чатом.
  if(item.kind==='answer')node.addEventListener('click',()=>interacted.set(item,node),{once:true});
  return node;
 }
 function page(start){
  const box=document.createElement('div');
  box.className='agent-page';
  // До первого показа высота приблизительная. Дальше оставляем ровно
  // измеренное место, включая нижние отступы сообщений.
  box.style.height=size*100+'px';
  pages.push({box,start});
  return box;
 }
 function update(){
  if(!pages.length||!log.clientHeight)return;
  const rect=ui.rect(log),margin=Math.max(500,rect.height);
  // Не измеряем границы страниц на каждом шаге колеса. К следующей
  // проверке останется не меньше половины запаса с обеих сторон.
  checkedAt=log.scrollTop;
  reserve=margin/2;
  // Первый блок, который заканчивается ниже заданной координаты.
  function find(y){
   let lo=0,hi=pages.length;
   while(lo<hi){
    const mid=(lo+hi)>>1;
    if(ui.rect(pages[mid].box).bottom<=y)lo=mid+1;else hi=mid;
   }
   return lo;
  }
  const from=find(rect.top-margin),to=find(rect.bottom+margin);
  const selection=window.getSelection();
  const hide=[];
  for(const p of live){
   if(p.start/size>=from&&p.start/size<=to)continue;
   if(p.box.contains(document.activeElement)||(!selection.isCollapsed&&selection.containsNode(p.box,true)))continue;
   hide.push([p,ui.rect(p.box).height]);
  }
  const show=pages.slice(from,to+1).filter(p=>!live.has(p));
  if(!show.length&&!hide.length)return;
  // Пока уточняем высоты над читаемым местом, удерживаем его на экране.
  let index=find(rect.top);
  // При резком движении вверх верхний край может уже оказаться внутри
  // пустой страницы. Тогда удерживаем начало видимой страницы под ней.
  if(show.includes(pages[index])&&log.scrollTop>0&&ui.rect(pages[index].box).bottom<rect.bottom)index++;
  const anchor=log.children[index];
  const top=ui.rect(anchor).top;
  const atEnd=log.scrollHeight-log.scrollTop-log.clientHeight<2;
  for(const [p,height] of hide){
   p.box.style.height=height+'px';
   p.box.replaceChildren();
   live.delete(p);
  }
  for(const p of show){
   p.box.style.height='';
   p.box.append(...items.slice(p.start,p.start+size).map(render));
   live.add(p);
  }
  if(atEnd)log.scrollTop=log.scrollHeight;
  else compensate(ui.rect(anchor).top-top);
  // После скачка ползунком и переноса строк одна старая страница может
  // оказаться значительно короче оценки. Дозаполняем открывшийся участок.
  if(show.length&&to+1<pages.length&&ui.rect(pages[to+1].box).top<rect.bottom+reserve)update();
 }
 function end(){
  settle();
  log.scrollTop=log.scrollHeight;
  update();
 }
 function replace(history=[],client){
  clearTimeout(idle);idle=null;offset=0;
  items=history;agent=client;
  pages=[];live.clear();interacted.clear();
  const nodes=[];
  let start=0;
  if(items.length>limit){
   while(start+size+4<=items.length){nodes.push(page(start));start+=size;}
  }
  log.replaceChildren(...nodes,...items.slice(start).map(render));
  end();
 }
 function append(item){
  log.append(render(item));
  // Долгий разговор может вырасти без повторного открытия из истории.
  if(log.children.length-pages.length>limit){
   const first=pages.length;
   const box=page(first*size);
   const nodes=Array.from({length:size},(_,i)=>log.children[first+i]);
   nodes[0].before(box);
   box.style.height='';
   box.append(...nodes);
   live.add(pages[first]);
  }
  end();
 }
 log.addEventListener('wheel',scrolling,{passive:true});
 log.addEventListener('scroll',()=>{
  if(!pages.length)return;
  if(idle)scrolling();
  if(offset&&log.scrollTop+Math.min(0,offset)<Math.max(500,log.clientHeight))settle();
  if(Math.abs(log.scrollTop-checkedAt)<reserve)return;
  update();
 });
 new ResizeObserver(update).observe(log);
 return {replace,append,compensate};
}
