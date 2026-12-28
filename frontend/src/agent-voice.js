import {t, tError, locale} from './i18n.js';
const microphone='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v4M9 22h6"/></svg>';
const limit=120;
const duration=seconds=>[Math.floor(seconds/60),seconds%60].map(n=>String(n).padStart(2,'0')).join(':');
const unchanged=(before,after=[])=>before.length===after.length&&before.every((item,i)=>item===after[i]);

// Сообщения о загрузке ресурсов формирует адаптер речи. Расшифрованный
// текст проходит отдельно и в словарь никогда не передаётся.
function progressText(message){
 if(message==='Распознаю речь на компьютере…')return t('Распознаю речь на компьютере…');
 const loading=/^Загружаю (русскую модель|движок Vosk)(?:…| · (\d+) МиБ)$/.exec(message);
 if(!loading)return message;
 const model=loading[1]==='русскую модель';
 if(!loading[2])return model?t('Загружаю русскую модель…'):t('Загружаю движок Vosk…');
 const mib=Number(loading[2]).toLocaleString(locale);
 return model?t('Загружаю русскую модель · {0} МиБ',mib):t('Загружаю движок Vosk · {0} МиБ',mib);
}

// Один столбик на замер рекордера. Поступивший ноль сдвигает историю
// так же, как звук, без искусственных колебаний в тишине.
function levelMeter(input){
 const bars=64,levels=new Array(bars);
 const meter=document.createElement('div');
 meter.className='agent-voice-wave';
 meter.hidden=true;
 meter.setAttribute('role','meter');
 meter.setAttribute('aria-label',t('Уровень микрофона'));
 meter.setAttribute('aria-valuemin','0');
 meter.setAttribute('aria-valuemax','100');
 meter.innerHTML='<svg viewBox="0 0 320 32" preserveAspectRatio="none" aria-hidden="true"><path/></svg>';
 const line=meter.firstChild.firstChild;
 input.after(meter);
 function push(level){
  if(meter.hidden||!Number.isFinite(level))return;
  const value=Math.min(1,Math.max(0,level));
  levels.shift();
  levels.push(Math.round(14*value));
  meter.setAttribute('aria-valuenow',String(Math.round(value*100)));
  line.setAttribute('d',levels.map((h,i)=>'M'+(3+i*5)+' '+(16-h)+'V'+(16+h)).join(''));
 }
 return {
  push,
  show(recording){
   if(recording===!meter.hidden)return;
   meter.hidden=!recording;
   levels.fill(0);
   if(recording)push(0);
   else line.removeAttribute('d');
  },
 };
}

// Микрофон один на окно. Запись принадлежит конкретному чату, а не только
// объекту сеанса, который агент использует повторно при переходе по истории.
export function setupAgentVoice({panel,api,requestID,current,dismiss,changed,send}){
 const input=panel.querySelector('textarea');
 const button=document.createElement('button');
 button.type='button';
 button.className='agent-mic';
 const bridge=api();
 button.hidden=!bridge?.AgentVoiceStart||!bridge.AgentVoiceFinish||!bridge.AgentVoiceCancel;
 panel.querySelector('.agent-send').before(button);
 const info=document.createElement('div');
 info.className='agent-voice-info';
 info.setAttribute('role','status');
 input.after(info);
 const meter=levelMeter(input);
 let capture;
 const valid=job=>capture===job&&current()===job.session&&job.session.chat===job.chat;
 function paint(){
  const phase=capture?.phase||'idle';
  meter.show(phase==='recording');
  button.dataset.state=phase;
  button.setAttribute('aria-pressed',String(!!capture));
  const hint=phase==='finishing'?t('Отменить распознавание (Esc)'):capture?t('Отменить запись (Esc)'):
   t('Продиктовать запрос · Системный микрофон · До 2 минут');
  button.dataset.hint=hint;
  button.setAttribute('aria-label',hint);
  if(capture)button.removeAttribute('aria-description');
  else button.setAttribute('aria-description',t('При первой отправке Stroka загрузит модель для локального распознавания речи.'));
  if(!capture)button.innerHTML=microphone;
  else if(phase==='ready')button.textContent='02:00 ×';
  else if(phase!=='recording')button.textContent=t('Отмена');
  info.textContent=capture?.message||'';
  info.hidden=!info.textContent;
  input.readOnly=phase==='finishing';
  for(const node of panel.querySelectorAll('.agent-attachments,.agent-queue'))node.inert=input.readOnly;
 }
 function reset(message=''){
  clearTimeout(capture?.timer);
  capture=null;
  paint();
  if(message&&current())current().status=message;
  changed();
 }
 async function release(job){
  try{await api().AgentVoiceCancel(job.id);}
  catch(error){
   if(!capture&&current()===job.session&&current().chat===job.chat){
    current().status=t('Не удалось отменить запись. {0}',tError(error));
    changed();
   }
  }
 }
 function cancel(){
  if(!capture)return;
  const job=capture;
  reset();
  void release(job);
 }
 function ready(job){
  clearTimeout(job.timer);
  job.phase='ready';
  job.message=t('Достигнут лимит в 2 минуты. Отправьте запись или отмените её.');
  paint();changed();
 }
 function tick(job){
  if(!valid(job)||job.phase!=='recording')return;
  const elapsed=Math.floor((performance.now()-job.start)/1000);
  // Звук останавливает сам рекордер. Таймер не отправляет запрос и не
  // удаляет готовую запись, даже если уведомление из Wails ещё в пути.
  if(elapsed>=limit){ready(job);return;}
  button.textContent='● REC '+duration(elapsed);
  job.timer=setTimeout(()=>tick(job),1000);
 }
 async function start(){
  const s=current();
  if(!s||button.disabled||button.hidden)return;
  dismiss();
  const job={session:s,chat:s.chat,id:requestID(),phase:'starting',message:t('Включаем микрофон…')};
  capture=job;
  s.status='';
  paint();changed();
  input.focus();
  try{
   await api().AgentVoiceStart(job.id);
   // Отмена могла добраться до Go раньше самого запуска.
   if(!valid(job)){void release(job);return;}
   if(job.phase!=='starting')return;
   job.phase='recording';job.start=performance.now();job.message='';
   paint();tick(job);changed();
  }catch(error){if(valid(job))reset(error?tError(error):t('Не удалось начать запись.'));}
 }
 async function finish(){
  const job=capture;
  if(!job||!valid(job)||!['recording','ready'].includes(job.phase))return;
  const s=job.session,draft=s.draft,files=[...s.files],contexts=[...s.contexts||[]];
  clearTimeout(job.timer);
  job.phase='finishing';
  job.message=t('Распознаём речь на устройстве. При первом запуске потребуется загрузка модели.');
  dismiss();paint();changed();
  let text;
  try{text=(await api().AgentVoiceFinish(job.id))?.trim();}
  catch(error){if(valid(job))reset(error?tError(error):t('Не удалось распознать речь.'));return;}
  if(!valid(job))return;
  if(!text){reset(t('Речь не распознана. Попробуйте ещё раз.'));return;}
  // Выбор файлов мог завершиться уже после нажатия кнопки. Не отправляем
  // новый состав вложений без ведома пользователя.
  const modified=draft!==s.draft||!unchanged(files,s.files)||!unchanged(contexts,s.contexts);
  s.draft=[s.draft,text].filter(Boolean).join('\n');
  input.value=s.draft;
  reset(modified?t('Сообщение изменилось. Проверьте его и нажмите «Отправить».'):'');
  if(!modified)send();
 }
 const off=window.runtime?.EventsOn?.('agent-voice-state',(id,state,message)=>{
  const job=capture;
  if(!job||job.id!==id||!valid(job))return;
  if(state==='error')reset(message?tError(message):t('Запись прервана.'));
  else if(state==='ready'&&job.phase!=='finishing')ready(job);
  else if(state==='progress'&&job.phase!=='ready'&&message){
   job.message=progressText(message);info.hidden=false;info.textContent=job.message;
  }
 });
 const offLevel=window.runtime?.EventsOn?.('agent-voice-level',(id,level)=>{
  if(capture?.phase==='recording'&&capture.id===id)meter.push(level);
 });
 window.addEventListener('beforeunload',()=>{cancel();off?.();offLevel?.();},{once:true});
 button.onclick=()=>{if(capture){cancel();input.focus();}else void start();};
 paint();
 return {
  cancel,finish,
  get active(){return !!capture;},
  get finishing(){return capture?.phase==='finishing';},
  get canSend(){return capture?.phase==='recording'||capture?.phase==='ready';},
  update(blocked){button.disabled=!capture&&blocked;},
 };
}
