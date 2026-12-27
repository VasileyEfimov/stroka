import {ui} from './ide-zoom.js';

// Разметку собираем только из текста и вычисленных стилей подсветки.
// В снимок не попадают атрибуты документа, ссылки и произвольный HTML.
const escapeText=value=>value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');

function visibleCode(surface,box,scale){
 const colors=new Map();
 const style=getComputedStyle(surface);
 const rules=[`div{position:absolute;white-space:pre;tab-size:${style.tabSize};font:${style.fontSize}/${style.lineHeight} ${style.fontFamily};font-variant-ligatures:none;color:${style.color}}`];
 // Координаты отсчитываем от того же физического пикселя, что у canvas.
 const x=Math.round(box.left*scale)/scale,y=Math.round(box.top*scale)/scale;
 // Ограничиваем обход до сериализации. На минифицированном файле
 // или при активной подсветке поиска сохраняем обычный вид редактора.
 const lines=[];
 let remaining=12000,chars=128000;
 for(const row of surface.children){
  const r=ui.rect(row);
  if(r.bottom<=box.top||r.top>=box.bottom)continue;
  remaining-=row.childNodes.length;
  if(remaining<0||row.querySelector('mark'))return;
  const left=r.left-x+parseFloat(getComputedStyle(row).paddingLeft);
  let line='';
  for(const node of row.childNodes){
   const text=node.textContent;
   chars-=text.length;
   if(chars<0)return;
   if(node.nodeType===Node.TEXT_NODE){line+=escapeText(text);continue;}
   if(node.tagName==='BR')continue;
   if(node.tagName!=='SPAN')return;
   if(!colors.has(node.className)){
    const token=getComputedStyle(node),id=colors.size;
    rules.push(`.t${id}{color:${token.color};font-style:${token.fontStyle}}`);
    colors.set(node.className,id);
   }
   line+=`<span class="t${colors.get(node.className)}">${escapeText(text)}</span>`;
  }
  const top=r.top-y;
  lines.push({top,left,line});
 }
 if(lines.length)return {lines,css:'<style>'+escapeText(rules.join(''))+'</style>'};
}

// WebView один раз раскладывает видимые строки с родными шрифтами,
// табуляцией и подсветкой. Между жестами храним только готовые пиксели.
async function snapshot(surface,current){
 const viewport=surface.parentElement;
 const w=viewport.clientWidth,h=viewport.clientHeight;
 const dpr=window.devicePixelRatio,scale=dpr*ui.scale;
 const width=Math.round(w*scale),height=Math.round(h*scale);
 // До 64 МБ на растр, независимо от площади всего документа.
 if(!width||!height||width*height>16000000)return;
 const code=visibleCode(surface,ui.rect(viewport),scale);
 if(!code)return;
 const bg=getComputedStyle(viewport.parentElement).backgroundColor;
 const canvas=document.createElement('canvas');
 canvas.width=width;canvas.height=height;
 const ctx=canvas.getContext('2d',{willReadFrequently:true});
 if(!ctx)return;
 // По несколько строк за кадр. Пока готовим полосы, любая правка,
 // движение панели или начало прокрутки отменяет незавершённый снимок.
 const {lines,css}=code,step=8;
 let top=0;
 for(let i=0;i<lines.length;i+=step){
  await new Promise(requestAnimationFrame);
  if(!current())return;
  const next=lines[i+step];
  const bottom=next?Math.round(next.top*scale):height;
  const band=bottom-top;
  const rows=lines.slice(i,i+step).map(row=>
   `<div style="left:${row.left}px;top:${row.top-top/scale}px">${row.line}</div>`).join('');
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${band}" viewBox="0 0 ${width/dpr} ${band/dpr}">
   <foreignObject width="${width/dpr}" height="${band/dpr}"><section xmlns="http://www.w3.org/1999/xhtml" style="position:relative;zoom:${ui.scale};width:${w}px;height:${h}px;background:${bg}">${css}${rows}</section></foreignObject></svg>`;
  const image=new Image();
  image.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
  await image.decode();
  if(!current())return;
  ctx.drawImage(image,0,top);
  // Некоторые движки декодируют SVG без содержимого foreignObject.
  if(ctx.getImageData(0,top,1,1).data[3]!==255)return;
  top=bottom;
 }
 canvas.className='agent-snapshot';
 canvas.setAttribute('aria-hidden','true');
 canvas.style.width=w+'px';canvas.style.height=h+'px';
 return canvas;
}

export function agentBackground(panel){
 const log=panel.querySelector('.agent-log');
 const pane=document.querySelector('.editor-pane');
 const floating=()=>!panel.hidden&&panel.classList.contains('agent-floating');
 let canvas,surface,pending,stop,generation=0;
 const editorChanges=new MutationObserver(reset);
 const size=new ResizeObserver(reset);
 function freeze(){
  if(!canvas||document.activeElement===surface)return;
  const selection=window.getSelection();
  if(selection.isCollapsed||!selection.containsNode(surface,true))canvas.classList.add('agent-frozen');
 }
 function thaw(){
  clearTimeout(stop);stop=null;
  canvas?.classList.remove('agent-frozen');
 }
 function cancel(){
  generation++;
  clearTimeout(pending);
 }
 function reset(){
  thaw();
  cancel();
  if(canvas){
   canvas.remove();
   canvas.width=canvas.height=0;
   canvas=null;
  }
  if(surface)pending=setTimeout(prepare,300);
 }
 async function prepare(){
  if(!surface||!floating()||stop||document.activeElement===surface)return;
  const a=ui.rect(panel),b=ui.rect(surface.parentElement);
  if(a.right<=b.left||a.left>=b.right||a.bottom<=b.top||a.top>=b.bottom)return;
  const id=generation;
  try{
   const ready=await snapshot(surface,()=>id===generation);
   if(!ready||id!==generation)return;
   canvas=ready;
   // Первое переключение перерисовывает всю область кода. При чтении
   // открытого чата выполняем его в паузе, до первого события колеса.
   if(panel.contains(document.activeElement)&&log.scrollHeight>log.clientHeight)freeze();
   surface.parentElement.before(canvas);
  }catch{
   // Если растр недоступен, оставляем штатную отрисовку редактора.
  }
 }
 function watch(){
  editorChanges.disconnect();size.disconnect();
  surface=floating()?pane?.querySelector('.text-editor .se-document'):null;
  reset();
  if(!surface)return;
  editorChanges.observe(pane,{attributeFilter:['style']});
  editorChanges.observe(pane.parentElement,{attributeFilter:['style','data-mode']});
  editorChanges.observe(document.documentElement,{attributeFilter:['data-theme']});
  editorChanges.observe(surface,{subtree:true,attributes:true,childList:true,characterData:true});
  editorChanges.observe(surface.parentElement,{attributeFilter:['style']});
  size.observe(surface.parentElement);
 }
 const layout=new MutationObserver(watch);
 layout.observe(panel,{attributeFilter:['hidden','class','style']});
 if(pane)layout.observe(pane,{attributeFilter:['class']});
 log.addEventListener('scroll',()=>{
  if(!surface)return;
  if(!stop){cancel();freeze();}
  clearTimeout(stop);
  stop=setTimeout(()=>{
   if(canvas)thaw();
   else reset();
  },350);
 });
 document.addEventListener('scroll',event=>{
  if(surface&&event.target===surface.parentElement)reset();
 },true);
 document.addEventListener('focusout',event=>{if(event.target===surface)reset();},true);
 function leave(event){
  if(!panel.contains(event.target))thaw();
 }
 for(const name of ['pointerdown','keydown','focusin'])document.addEventListener(name,leave,true);
 window.addEventListener('resize',reset);
 watch();
}
