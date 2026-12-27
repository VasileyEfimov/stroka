import {t,htmlT,tError} from './i18n.js';
import {logError} from './system-log.js';
import {commandKey} from './command-key.js';
import { setupDiagramPan } from './diagram-pan.js';
import workerURL from './mermaid-worker.js?worker&url';

// Схема wails:// в WebKit не везде поддерживает запуск Worker по URL.
// Загружаем только ресурс сборки, по требованию и без текста пользователя.
async function createWorker(){
 if(import.meta.env.DEV)return new Worker(workerURL,{type:'module'});
 const response=await fetch(workerURL);
 if(!response.ok)throw Error(t('Не удалось загрузить Mermaid.'));
 const url=URL.createObjectURL(new Blob([await response.arrayBuffer()],{type:'text/javascript'}));
 try{return new Worker(url);}finally{URL.revokeObjectURL(url);}
}

// Большая схема встраивается по ширине Markdown. Для чтения мелких подписей
// открываем её в исходном размере с независимым масштабом и прокруткой.
function enlarge(image){
 const dialog=document.createElement('dialog');
 dialog.className='mermaid-dialog';dialog.setAttribute('aria-label',image.alt);
 dialog.innerHTML=`<div class="mermaid-tools"><button data-hint aria-label="${htmlT('Уменьшить')}">−</button><button data-hint="${htmlT('Сбросить масштаб')}">100%</button><button data-hint aria-label="${htmlT('Увеличить')}">+</button><button>${htmlT('Вписать')}</button><button>${htmlT('Закрыть')}</button></div><div class="mermaid-canvas" tabindex="0"></div>`;
 const pane=dialog.lastElementChild,copy=image.cloneNode();
 const [minus,reset,plus,fit,close]=dialog.querySelectorAll('button');
 const width=Number(image.getAttribute('width')),height=Number(image.getAttribute('height'));
 copy.className='plantuml-diagram';pane.append(copy);
 const pan=setupDiagramPan(pane,{enabled:()=>dialog.open});
 let zoom=1;
 function scale(value){
  const next=Math.max(.02,Math.min(4,value));
  const x=(pane.scrollLeft+pane.clientWidth/2)/zoom,y=(pane.scrollTop+pane.clientHeight/2)/zoom;
  zoom=next;copy.style.width=width*zoom+'px';reset.textContent=Math.round(zoom*100)+'%';
  pane.scrollLeft=x*zoom-pane.clientWidth/2;pane.scrollTop=y*zoom-pane.clientHeight/2;
 }
 minus.onclick=()=>scale(zoom/1.2);plus.onclick=()=>scale(zoom*1.2);reset.onclick=()=>scale(1);
 fit.onclick=()=>scale(Math.min(1,pane.clientWidth/width,pane.clientHeight/height));
 close.onclick=()=>dialog.close();
 pane.addEventListener('wheel',event=>{
  if(!commandKey(event))return;
  event.preventDefault();scale(zoom*(event.deltaY<0?1.2:1/1.2));
 },{passive:false});
 dialog.onclose=()=>{pan.destroy();dialog.remove();};
 document.body.append(dialog);dialog.showModal();scale(1);
 pane.scrollLeft=(pane.scrollWidth-pane.clientWidth)/2;pane.focus();
}

// Схемы строятся локально. Даже готовый SVG из моста показываем только
// как изображение, без вставки его разметки в документ или чат.
async function plantDiagram(api,source){
 const bridge=api();
 if(!bridge?.RenderPlantUML)throw Error(t('Для просмотра нужно настольное приложение Stroka.'));
 const url=await bridge.RenderPlantUML(source);
 if(!/^data:image\/svg\+xml;base64,[A-Za-z0-9+/=]+$/.test(url))throw Error(t('Некорректный ответ PlantUML.'));
 const image=new Image();
 image.src=url;
 await image.decode();
 return {url,width:image.naturalWidth,height:image.naturalHeight};
}

function show(block,result,plant){
 const name=plant?'PlantUML':'Mermaid';
 if(result.error){
  logError(name,t('Не удалось построить схему.'));
  const message=document.createElement('div');
  const reason=plant?tError(result.error).replace(/^PlantUML:\s*/,''):tError(result.error);
  message.className='mermaid-error';message.textContent=name+' · '+reason;
  block.before(message);return;
 }
 block.replaceWith(diagramButton(result,name));
}

export function diagramButton(result,name){
 const button=document.createElement('button'),image=document.createElement('img');
 button.className='mermaid-preview';button.dataset.hint=t('Открыть схему в полном размере');
 image.alt=t('Схема ')+name;image.src=result.url;
 image.width=Math.ceil(result.width);image.height=Math.ceil(result.height);
 button.style.setProperty('--diagram-width',image.width+'px');
 button.append(image);button.onclick=()=>enlarge(image);
 return button;
}

export function setupMarkdownDiagrams(pane,api,changed){
 const update=diagramQueue(show,changed,api);
 return tab=>{
  const items=[];
  if(tab?.format==='md')for(const code of pane.querySelectorAll('pre > code[class]')){
   const language=code.className.toLowerCase();
   const plant=language==='language-plantuml'||language==='language-puml';
   if(plant||language==='language-mermaid')items.push({plant,source:code.textContent.replace(/\n$/,''),block:code.parentElement});
  }
  return update(tab,items);
 };
}

// У документа и чата независимые очереди. В каждой одинаковые блоки используют
// одну задачу, результаты устаревшей вкладки или переписки отбрасываются.
export function diagramQueue(display,changed,api){
 let owner,dark,worker,task,timer,deadline,blocks=new Map();
 function stop(){
  clearTimeout(timer);clearTimeout(deadline);
  worker?.terminate();worker=null;task=null;
 }
 function finish(job,result){
  if(task!==job)return;
  clearTimeout(deadline);task=null;
  job.result=result;
  for(const block of job.elements)display(block,result,job.plant);
  changed([...blocks.values()].every(item=>item.result));
  void next();
 }
 async function next(){
  if(task)return;
  const job=[...blocks.values()].find(item=>!item.result);
  if(!job)return;
  task=job;
  const fail=message=>{
   if(task!==job)return;
   worker?.terminate();worker=null;finish(job,{error:message});
  };
  deadline=setTimeout(()=>fail(t('Построение заняло больше 8 секунд.')),8000);
  try{
   if(job.plant){
    finish(job,await plantDiagram(api,job.source));
    return;
   }
   if(!worker){
    const created=await createWorker();
    if(task!==job){created.terminate();return;}
    worker=created;
   }
   worker.onmessage=event=>finish(job,event.data);
   worker.onerror=()=>fail(t('Не удалось запустить локальный обработчик схем.'));
   worker.postMessage({source:job.source,dark});
  }catch(error){fail(tError(error));}
 }
 return function update(tab,items){
  const night=items.length>0&&getComputedStyle(document.documentElement).colorScheme!=='light';
  if(owner!==tab||dark!==night){if(task)stop();blocks.clear();}
  owner=tab;dark=night;
  const current=new Map();
  for(const {source,block,plant=false} of items){
   const key=(plant?'p:':'m:')+source;
   if(current.size>=32&&!current.has(key)){display(block,{error:t('Лимит в 32 схемы.')},plant);continue;}
   const job=current.get(key)||blocks.get(key)||{source,key,plant};
   if(!current.has(key))job.elements=[];
   current.set(key,job);job.elements.push(block);
   if(job.result)display(block,job.result,plant);
  }
  blocks=current;
  if(!blocks.size||(task&&!blocks.has(task.key)))stop();
  clearTimeout(timer);
  const pending=[...blocks.values()].some(job=>!job.result);
  if(pending&&!task)timer=setTimeout(next,180);
  return pending;
 };
}
