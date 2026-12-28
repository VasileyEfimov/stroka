import {t,htmlT,language} from './i18n.js';
import './startup-tour.css';

// Каждый GIF записан один раз без повтора. В нём нет живых элементов
// редактора, запросов к агенту или обращений к файлам текущего проекта.
const clips=[
 {file:'space',label:t('Пространство'),duration:20000,
  caption:t('Через «+» откройте две папки. Вернитесь в первую через список над деревом.')},
 {file:'agent',label:t('Агент'),duration:language==='ru'?13470:12400,
  caption:t('Откройте агента справа вверху. Попросите добавить команду запуска в README.md.')},
 {file:'git',label:'Git',duration:language==='ru'?13940:14070,
  caption:t('В Git → Commit проверьте правку, введите сообщение и создайте локальный коммит.')},
];

const hiddenKey='stroka.hide-startup-tour';
let playback=0;

export function showStartupTour({manual=false,readPreference,writePreference}){
 if(!manual&&readPreference(hiddenKey)==='true')return;
 const dialog=document.createElement('dialog');
 dialog.id='startup-tour';
 dialog.setAttribute('aria-labelledby','tour-title');
 dialog.setAttribute('aria-describedby','tour-caption');
 dialog.innerHTML=`
  <div class="tour-head">
   <h2 id="tour-title">${htmlT('Знакомство со Stroka')}</h2>
   <div class="tour-chapters"></div>
  </div>
  <div class="tour-screen"></div>
  <p aria-live="polite" id="tour-caption"></p>
  <div class="tour-bottom">
   ${manual?'':`<label><input type="checkbox">${htmlT('Больше не показывать')}</label>`}
   <button class="tour-skip primary" autofocus aria-keyshortcuts="Escape">${htmlT('Пропустить')}</button>
  </div>`;
 const screen=dialog.querySelector('.tour-screen');
 const caption=dialog.querySelector('#tour-caption');
 const skip=dialog.querySelector('.tour-skip');
 const chapters=dialog.querySelector('.tour-chapters');
 if(!manual){
  const hide=dialog.querySelector('input');
  hide.onchange=()=>writePreference(hiddenKey,hide.checked?'true':null);
 }
 let timer,revision=0;
 function close(){
  clearTimeout(timer);
  revision++;
  dialog.close();
  dialog.remove();
 }
 function play(index){
  clearTimeout(timer);
  const clip=clips[index];
  const current=++revision;
  buttons.forEach((button,i)=>button.setAttribute('aria-pressed',String(i===index)));
  caption.textContent=clip.caption;
  const image=document.createElement('img');
  image.alt='';image.draggable=false;
  image.onload=()=>{
   if(current!==revision)return;
   timer=setTimeout(()=>index+1<clips.length?play(index+1):close(),clip.duration+300);
  };
  image.onerror=()=>{if(current===revision)close();};
  screen.replaceChildren(image);
  // При повторном выборе главы WebView должен начать с первого кадра.
  image.src='/tour/'+(language==='ru'?'ru':'en')+'-'+clip.file+'.gif?play='+(++playback);
 }
 const buttons=clips.map((clip,i)=>{
  const button=document.createElement('button');
  button.textContent=(i+1)+' · '+clip.label;
  button.onclick=()=>play(i);
  chapters.append(button);
  return button;
 });
 skip.onclick=close;
 dialog.oncancel=event=>{event.preventDefault();close();};
 dialog.onkeydown=event=>{
  event.stopPropagation();
  if(event.key==='Escape'){event.preventDefault();close();}
 };
 document.body.append(dialog);
 dialog.showModal();
 skip.focus({preventScroll:true});
 if(!manual&&window.matchMedia?.('(prefers-reduced-motion: reduce)').matches){
  const start=document.createElement('button');
  start.textContent='▶ '+t('Знакомство со Stroka');
  start.onclick=()=>{skip.focus();play(0);};
  screen.append(start);
  caption.textContent=clips[0].caption;
 }else play(0);
}
