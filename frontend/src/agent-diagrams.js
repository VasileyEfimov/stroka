import {t} from './i18n.js';
import {diagramButton,diagramQueue} from './mermaid-preview.js';
import {ui} from './ide-zoom.js';

export function setupAgentDiagrams(log,api,compensate){
 const shown=new WeakMap();
 function display(box,result){
  if(!log.contains(box)||shown.get(box)===result)return;
  shown.set(box,result);
  const atEnd=log.scrollHeight-log.scrollTop-log.clientHeight<45;
  const before=ui.rect(box);
  const above=before.bottom<=ui.rect(log).top;
  const head=box.firstElementChild,pre=box.querySelector('pre');
  const name=box.dataset.diagram==='puml'?'PlantUML':'Mermaid';
  const sourceVisible=box.querySelector('.ac-source')&&!pre.hidden;
  box.querySelector('.ac-source')?.remove();
  box.querySelector('.mermaid-preview,.mermaid-error')?.remove();
  if(result.error){
   pre.hidden=false;
   const error=document.createElement('div');
   error.className='mermaid-error';error.textContent=name+' · '+result.error;
   pre.before(error);
  }else{
   const preview=diagramButton(result,name),toggle=document.createElement('button');
   toggle.className='ac-source';
   function select(source){
    pre.hidden=!source;preview.hidden=source;
    toggle.textContent=source?t('Схема'):t('Код');
   }
   toggle.onclick=()=>select(pre.hidden);
   head.querySelector('.ac-copy').before(toggle);
   box.append(preview);select(!!sourceVisible);
  }
  if(atEnd)log.scrollTop=log.scrollHeight;
  // Схема со страницы выше может достроиться, пока читают следующий ответ.
  else if(above)compensate(ui.rect(box).height-before.height);
 }
 const update=diagramQueue(display,()=>{},api);
 const selector='.ac-snippet[data-diagram]';
 function sync(){
  // В длинной истории сначала обрабатываем последние ответы.
  const blocks=[...log.querySelectorAll(selector)].reverse();
  update(log.firstElementChild,blocks.map(block=>({
   block,plant:block.dataset.diagram==='puml',source:block.querySelector('pre').textContent,
  })));
 }
 // Карточки субагентов создаются при раскрытии. Обновляем очередь только
 // при добавлении или удалении схем, пропуская поток обычного текста.
 const contains=node=>node.nodeType===1&&(node.matches(selector)||node.querySelector(selector));
 new MutationObserver(records=>{
  if(records.some(r=>[...r.addedNodes,...r.removedNodes].some(contains)))sync();
 }).observe(log,{childList:true,subtree:true});
 new MutationObserver(sync).observe(document.documentElement,{attributeFilter:['data-theme']});
}
