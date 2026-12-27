// Стрелки остаются вне прокручиваемой области и не перекрывают крестики.
export function setupTabScroll(bar){
 const left=bar.previousElementSibling,right=bar.nextElementSibling;
 let frame=null,destination=null;
 function stop(){
  if(frame!==null)cancelAnimationFrame(frame);
  frame=destination=null;
 }
 function edges(){
  left.disabled=bar.scrollLeft<=1;
  right.disabled=bar.scrollLeft+bar.clientWidth>=bar.scrollWidth-1;
 }
 function sync(){
  stop();
  // Проверяем, влезут ли вкладки при снятых стрелках, иначе при расширении
  // окна кнопки продолжат сами создавать переполнение.
  const fits=bar.scrollWidth<=bar.clientWidth+left.offsetWidth+right.offsetWidth+1;
  left.hidden=right.hidden=fits;
  if(!fits)edges();
 }
 function move(direction){
  // Быстрые повторные нажатия отсчитываем от цели предыдущего движения.
  const start=bar.scrollLeft,from=destination??start;
  const items=[...bar.querySelectorAll('.tab')];
  if(!items.length)return;
  const origin=items[0].offsetLeft,max=bar.scrollWidth-bar.clientWidth;
  const stops=items.map(item=>item.offsetLeft-origin).filter(x=>(x-from)*direction>1);
  if(direction<0)stops.reverse();
  stop();
  const end=Math.min(max,stops[1]??(direction<0?0:max));
  if(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches){
   bar.scrollLeft=end;return;
  }
  destination=end;
  const began=performance.now();
  function step(now){
   const t=Math.max(0,Math.min(1,(now-began)/160));
   bar.scrollLeft=start+(end-start)*(1-(1-t)**3);
   if(t<1)frame=requestAnimationFrame(step);
   else stop();
  }
  frame=requestAnimationFrame(step);
 }
 left.onclick=()=>move(-1);
 right.onclick=()=>move(1);
 bar.addEventListener('scroll',edges);
 bar.addEventListener('pointerdown',stop);
 bar.addEventListener('wheel',stop,{passive:true});
 const resize=new ResizeObserver(sync);
 resize.observe(bar.parentElement);
 resize.observe(document.querySelector('#state'));
 return sync;
}
