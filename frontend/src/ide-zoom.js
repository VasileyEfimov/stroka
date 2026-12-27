import {htmlT} from './i18n.js';
const key='stroka.ide-zoom';
const levels=[100,95,90,85,80,75];
let scale=1,rectScale=1;

export const ideZoomMenu=`<details class="ide-zoom">
 <summary>${htmlT('Масштаб IDE')}</summary>
 <div>${levels.map(value=>`<button data-command="ideZoom:${value}" aria-pressed="false">${value}%</button>`).join('')}</div>
</details>`;

// clientX/Y и размеры окна приходят в пикселях WebView. Для CSS, scrollTop
// и clientWidth переводим их в координаты разметки до масштабирования.
// elementFromPoint, напротив, принимает исходные координаты указателя.
export const ui={
 get scale(){return scale;},
 get width(){return window.innerWidth/scale;},
 get height(){return window.innerHeight/scale;},
 px(value){return value/scale;},
 point(event){return {x:event.clientX/scale,y:event.clientY/scale};},
 rectPx(value){return value/rectScale;},
 rect(node){
  const r=node.getBoundingClientRect();
  if(rectScale===1)return r;
  return {left:r.left/rectScale,right:r.right/rectScale,top:r.top/rectScale,
   bottom:r.bottom/rectScale,width:r.width/rectScale,height:r.height/rectScale};
 },
};

export function setupIdeZoom(readPreference,writePreference){
 const menu=document.querySelector('nav .ide-zoom');
 const buttons=menu.querySelectorAll('button');
 function apply(value){
  const next=value/100;
  const changed=next!==scale;
  if(changed){
   scale=next;
   document.body.style.zoom=String(scale);
   // WebKitGTK 2.50 возвращает прямоугольники до применения zoom,
   // Chromium — после. Сверяем известную ширину только при смене масштаба.
   const width=document.body.getBoundingClientRect().width;
   rectScale=Math.abs(width-ui.width)<Math.abs(width-window.innerWidth)?1:scale;
   document.body.style.setProperty('--ide-width',`calc(100vw / ${rectScale})`);
   document.body.style.setProperty('--ide-height',`calc(100vh / ${rectScale})`);
  }
  menu.querySelector('summary').dataset.value=value+'%';
  for(const button of buttons)button.setAttribute('aria-pressed',String(button.dataset.command==='ideZoom:'+value));
  if(changed)window.dispatchEvent(new Event('resize'));
 }
 function restore(){
  const value=Number(readPreference(key));
  apply(levels.includes(value)?value:100);
 }
 restore();
 window.addEventListener('storage',event=>{
  if(event.key===key||event.key===null)restore();
 });
 return name=>{
  if(!name.startsWith('ideZoom:'))return false;
  const value=levels.find(level=>'ideZoom:'+level===name);
  if(value!==undefined){
   apply(value);
   writePreference(key,String(value));
  }
  return true;
 };
}
