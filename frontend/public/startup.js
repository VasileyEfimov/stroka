// Скрипт выполняется при разборе HTML до модулей IDE. Обучение и
// восстановление сеанса не зависят от настройки заставки.
(()=>{
 function play(manual){
  if(document.getElementById('startup-splash'))return;
  const splash=document.createElement(manual?'dialog':'div'),image=new Image();
  const reduced=!manual&&window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  splash.id='startup-splash';
  image.alt='Stroka';
  image.draggable=false;
  splash.append(image);
  let ready=manual,finished=false;
  let timer=setTimeout(skip,5000);
  function close(){
   if(!splash.isConnected)return;
   clearTimeout(timer);
   window.removeEventListener('keydown',key,true);
   if(manual)splash.close();
   splash.remove();
   splash.dispatchEvent(new Event('finished'));
  }
  function skip(){
   finished=true;
   clearTimeout(timer);
   // Пропуск до готовности интерфейса не должен показать пустой редактор.
   if(ready)close();
  }
  function end(){
   finished=true;
   if(!ready)return;
   splash.classList.add('leaving');
   timer=setTimeout(close,280);
  }
  function key(event){
   event.preventDefault();
   event.stopImmediatePropagation();
   if(event.key==='Escape'||event.key==='Enter'||event.key===' ')skip();
  }
  splash.addEventListener('ready',()=>{
   ready=true;
   if(finished||reduced)close();
  },{once:true});
  splash.onclick=skip;
  splash.oncancel=event=>{event.preventDefault();skip();};
  window.addEventListener('keydown',key,true);
  image.onerror=skip;
  image.onload=()=>{
   if(!manual)window.runtime?.EventsEmit?.('startup:splash');
   if(finished||reduced)return;
   // В скрытом окне WebKit отсчёт кадров ещё не начался. Пока первый
   // кадр не нарисован, оставляем только страховочный таймер.
   requestAnimationFrame(()=>requestAnimationFrame(()=>{
    if(finished)return;
    // У медленного декодера отдельные кадры запаздывают. Заканчиваем
    // плавным переходом к полному названию даже на таком устройстве.
    const title=new Image();
    title.alt='';
    title.draggable=false;
    title.src='/startup/still.webp';
    splash.append(title);
    clearTimeout(timer);
    timer=setTimeout(end,4000);
   }));
  };
  document.body.append(splash);
  // Диалог в верхнем слое сохраняет настройки и возвращает фокус кнопке.
  if(manual)splash.showModal();
  image.src=reduced?'/startup/still.webp':'/startup/animated.webp';
 }
 window.addEventListener('stroka:preview-startup',()=>play(true));
 try{
  if(localStorage.getItem('stroka.disable-startup-preview')==='true')return;
 }catch{/* При недоступном хранилище действует настройка по умолчанию. */}
 play(false);
})();
