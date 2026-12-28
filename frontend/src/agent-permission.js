import {t} from './i18n.js';

export function backgroundNumber(id){
 const number=Number(/^permission-([1-9]\d*)$/.exec(id)?.[1]);
 return Number.isSafeInteger(number)?number:0;
}

// В одном процессе клиента формы поступают последовательно. Для обычного
// хода растёт ticket, для фоновой очереди менеджер нумерует сами события.
// Повтор не открывает форму заново, даже если пользователь уже сменил режим.
export function registerPermission(s,event){
 const {id,ticket}=event;
 if(event.agent&&event.root){
  const number=backgroundNumber(id);
  if(number){
   if(number<=(s.lastBackgroundPermission||0))return false;
   s.lastBackgroundPermission=number;
   return true;
  }
 }else if(Number.isSafeInteger(ticket)&&ticket>0){
  if(s.lastPermission?.id===id&&s.lastPermission.ticket>=ticket)return false;
  s.lastPermission={id,ticket};
  return true;
 }
 return ![s.permission,s.answering].some(p=>p&&p.id===id&&p.ticket===ticket);
}

// Подписи этих кнопок задаёт адаптер Stroka. Код решения, команда, пути
// и пояснения внешнего клиента от языка интерфейса не зависят.
const labels={
 once:t('Разрешить один раз'),always:t('Разрешить всегда'),
 deny:t('Отклонить'),never:t('Всегда отклонять'),
 turn:t('Разрешить на текущий ход'),session:t('Разрешить на сеанс'),
 cancel:t('Остановить ход'),
};
// Варианты и область разрешения приходят вместе с одноразовым номером
// запроса. Обновления статуса не должны пересоздавать кнопки под фокусом.
export function setupPermission(panel,answer){
 const form=panel.querySelector('.agent-permission');
 const text=form.querySelector('pre'),list=form.querySelector('.agent-decisions');
 const skip=form.querySelector('.agent-skip');
 let shown;
 function focus(){
  (list.querySelector('.agent-allow')||list.firstElementChild||skip).focus();
 }
 function render(request){
  if(shown===request)return;
  shown=request;
  form.hidden=!request;
  text.textContent=request?.text||'';
  list.replaceChildren();
  if(!request){skip.onclick=null;return;}
  for(const {value,name,description} of request.choices){
   const button=document.createElement('button');
   button.type='button';
   button.className=/^(once|turn|session|always)(-|$)/.test(value)?'agent-allow':'agent-deny';
   button.value=value;
   const decision=value.split('-')[0];
   button.textContent=Object.hasOwn(labels,decision)?labels[decision]:name;
   if(description&&description!==name){
    const detail=document.createElement('small');
    detail.textContent=description;
    button.append(detail);
   }
   button.onclick=()=>answer(request,value);
   list.append(button);
  }
  skip.onclick=()=>answer(request,'skip');
  text.scrollTop=0;
  form.parentElement.scrollTop=0;
 }
 function keydown(e){
  if(!shown||!form.contains(e.target))return false;
  // После переноса фокуса пробел из черновика не должен нажать кнопку.
  if(e.key===' ')return true;
  if(e.key==='Escape'){
   if(!e.repeat)skip.click();
  }else if(e.key==='Enter'){
   if(!e.repeat&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey)e.target.closest('button')?.click();
  }else{
   const step={ArrowLeft:-1,ArrowRight:1,ArrowUp:-1,ArrowDown:1}[e.key];
   if(!step||!list.contains(e.target))return false;
   const buttons=[...list.children],index=buttons.indexOf(e.target);
   buttons[(index+step+buttons.length)%buttons.length].focus();
  }
  return true;
 }
 return {focus,render,keydown};
}

// Уведомление общее для окна, в том числе для запросов из скрытых чатов.
// Текст команды и пути из запроса остаются в самой форме.
export function permissionNotice(api){
 const notice=document.createElement('div');
 notice.className='agent-notice';
 notice.hidden=true;
 notice.setAttribute('role','alert');
 notice.setAttribute('aria-atomic','true');
 notice.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 10a7 7 0 0 1 14 0c0 4 2 5 2 7H3c0-2 2-3 2-7ZM10 20a2.5 2.5 0 0 0 4 0M3 4 1 7m20-3 2 3"/></svg><div><b></b><span></span></div>';
 const title=notice.querySelector('b');
 const source=notice.querySelector('span');
 document.body.append(notice);
 let owner;
 function hide(){
  owner=null;
  notice.hidden=true;
  source.textContent='';
 }
 // Клик вне плашки продолжает обычное действие. Сама плашка не
 // переводит фокус и не пропускает нажатие к кнопкам под ней.
 notice.onpointerdown=e=>e.preventDefault();
 document.addEventListener('pointerdown',e=>{if(owner&&!notice.contains(e.target))hide();},true);
 document.addEventListener('click',()=>{if(owner)hide();},true);
 // В Linux используем системный звонок GTK. Открытый AudioContext
 // оставлял в KDE индикатор воспроизведения на всё время жизни окна.
 async function ring(){
  let audio;
  try{
   if(api()?.AgentBell&&await api().AgentBell())return;
   const Audio=window.AudioContext||window.webkitAudioContext;
   if(!Audio)return;
   audio=new Audio();
   // Если WebView запретил воспроизведение, событие ended не придёт.
   // Таймер в любом случае освобождает устройство.
   const timer=setTimeout(close,1000);
   function close(){
    clearTimeout(timer);
    if(audio.state!=='closed')audio.close().catch(()=>{});
   }
   if(audio.state==='suspended')await audio.resume();
   if(audio.state!=='running')return;
   const start=audio.currentTime;
   for(const [offset,hz] of [[0,660],[.11,880]]){
    const tone=audio.createOscillator(),gain=audio.createGain(),at=start+offset;
    tone.frequency.value=hz;
    gain.gain.setValueAtTime(0,at);
    gain.gain.linearRampToValueAtTime(.085,at+.012);
    gain.gain.exponentialRampToValueAtTime(.0001,at+.24);
    tone.connect(gain);gain.connect(audio.destination);
    if(offset)tone.onended=close;
    tone.start(at);tone.stop(at+.25);
   }
  }catch{audio?.close().catch(()=>{});}
 }
 return {
  setName(name){title.textContent=t('{0} ждёт подтверждения',name);},
  show(id,label){
   owner=id;
   source.textContent=label;
   notice.hidden=false;
   ring();
  },
  clear(id){if(id===owner)hide();},
 };
}
