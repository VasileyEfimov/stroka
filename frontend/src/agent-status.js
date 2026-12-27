import {t} from './i18n.js';
import './agent-status.css';

// Песчинки лежат внутри силуэта знака. В нижнем положении они образуют
// небольшую горку. Координаты постоянны, обновления чата не меняют рисунок.
function settingsMark(){
 let grains='';
 for(let row=0;row<14;row++){
  if(row===9)continue;
  const count=row===0||row===10||row===13?3:4;
  for(let col=0;col<count;col++){
   const x=10+(col-(count-1)/2)*1.1,y=2+row*1.25;
   const lane=(row*7+col*11)%15-7;
   const height=18.8-(row%4)*(1-Math.abs(lane)/9);
   const delay=((row*13+col*7)%17)*10;
   grains+=`<circle cx="${x}" cy="${y}" r=".68" style="--dx:${(10+lane-x).toFixed(2)}px;--dy:${(height-y).toFixed(2)}px;--lag:${delay}ms"/>`;
  }
 }
 return `<svg class="agent-settings-mark" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path d="M7.4 3a2.6 2.6 0 0 1 5.2 0l-.75 8a1.86 1.86 0 0 1-3.7 0zM12.5 16.7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0"/>${grains}</svg>`;
}

// Смена статуса сохраняет один живой регион для диктора. Анимация идёт
// только пока именно это сообщение видно в панели.
export function setupAgentStatus(node){
 const label=document.createElement('span');
 node.append(label);
 return (s,missing)=>{
  let message=s.status;
  if(!s.root)message=t('Откройте пространство или файл на диске.');
  else if(missing)message=t('Не найден клиент {0}. Установите его и проверьте PATH.',s.agent==='deepseek'?'opencode':s.agent);
  else if(s.permission?.error)message=s.permission.error;
  else if(!message&&s.readOnly)message=t('Codex не возобновил сеанс. Доступен просмотр истории. Откройте чат повторно после завершения работы в другом клиенте.');
  else if(!message&&s.pending&&!s.loadingChildren)message=t('Загружаем параметры…');
  const deferred=!message&&!!s.nextSettings?.size;
  if(deferred){
   message=t('Новые параметры агента вступят в силу со следующего запроса');
   if(node.firstChild===label)node.insertAdjacentHTML('afterbegin',settingsMark());
  }else if(node.firstChild!==label)node.firstChild.remove();
  if(label.textContent!==message)label.textContent=message||'';
 };
}
