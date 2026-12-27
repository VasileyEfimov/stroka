import {language} from './i18n.js';
import {agentPhrases} from './agent-phrases.js';

// Реплики живут только в интерфейсе. При скрытии или запросе подтверждения
// освобождаем таймер, не добавляя сообщения в историю и контекст модели.
export function petyaAside(node,lang=language){
 // Перемешиваем один раз на окно. За полный круг реплики не повторяются.
 const phrases=agentPhrases(lang);
 let id,timer,index=0;
 function next(){
  node.textContent=phrases[index++%phrases.length];
  timer=setTimeout(next,12500);
 }
 return request=>{
  if(id===request)return;
  clearTimeout(timer);
  id=request;
  node.textContent='';
  if(id)next();
 };
}
