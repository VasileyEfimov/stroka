// До загрузки модулей IDE. Проигрыватель и восстановление сеанса
// работают независимо, а обучение ждёт и готовности IDE, и конца ролика.
(()=>{
 function play(manual){
  if(document.getElementById('startup-splash'))return;
  const splash=document.createElement(manual?'dialog':'div');
  const frame=document.createElement('div');
  const reduced=!manual&&window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  splash.id='startup-splash';
  splash.append(frame);
  let ready=manual,finished=false,timer,video,url,request;

  function release(){
   request?.abort();
   request=null;
   if(video){
    video.onended=video.onerror=video.ontimeupdate=null;
    video.pause();
    video.removeAttribute('src');
    video.load();
    video=null;
   }
   if(url)URL.revokeObjectURL(url);
   url=null;
  }
  function close(){
   if(!splash.isConnected)return;
   clearTimeout(timer);
   release();
   window.removeEventListener('keydown',key,true);
   if(manual)splash.close();
   splash.remove();
   splash.dispatchEvent(new Event('finished'));
  }
  function skip(){
   finished=true;
   clearTimeout(timer);
   // Даже при раннем пропуске сразу останавливаем звук. Тёмная подложка
   // остаётся до готовности интерфейса, чтобы не мелькало пустое окно.
   release();
   if(ready)close();
  }
  function end(){
   if(finished)return;
   finished=true;
   clearTimeout(timer);
   if(!ready)return;
   splash.classList.add('leaving');
   timer=setTimeout(close,280);
  }
  function key(event){
   event.preventDefault();
   event.stopImmediatePropagation();
   if(event.key==='Escape'||event.key==='Enter'||event.key===' ')skip();
  }
  function still(){
   if(finished)return;
   clearTimeout(timer);
   release();
   const image=new Image();
   image.alt='Stroka';
   image.draggable=false;
   image.onerror=skip;
   frame.replaceChildren(image);
   image.src='/startup/still.webp';
   if(!reduced)timer=setTimeout(end,1500);
  }
  // Это страховка от зависания декодера. Нормальный конец определяет
  // событие ended, включая всю звуковую дорожку и финальный титр.
  function watch(){
   clearTimeout(timer);
   timer=setTimeout(still,5000);
  }
  function sourceFor(bytes){
   // Через MediaSource WebKitGTK получает весь WebM до начала декодирования.
   // У систем без поддержки этого сочетания контейнера и кодеков остаётся
   // штатный файловый проигрыватель WebView.
   const type='video/webm; codecs="vp9,opus"';
   if(!window.MediaSource?.isTypeSupported(type))return new Blob([bytes],{type:'video/webm'});
   const source=new MediaSource();
   source.addEventListener('sourceopen',()=>{
    if(!video||finished)return;
    try{
     const buffer=source.addSourceBuffer(type);
     buffer.addEventListener('error',still,{once:true});
     buffer.addEventListener('updateend',()=>{
      if(video&&source.readyState==='open')source.endOfStream();
     },{once:true});
     buffer.appendBuffer(bytes);
    }catch{still();}
   },{once:true});
   return source;
  }
  async function movie(){
   request=new AbortController();
   watch();
   try{
    // Медиаплеер WebKit не умеет запрашивать диапазоны через wails://.
    // Отдаём ему локальный файл целиком с известным типом.
    const response=await fetch('/startup/stroka.webm',{signal:request.signal});
    if(!request)return;
    if(!response.ok)return still();
    const bytes=await response.arrayBuffer();
    if(finished||!request)return;
    video=document.createElement('video');
    video.playsInline=true;
    video.disablePictureInPicture=true;
    video.setAttribute('aria-label','Stroka');
    video.onended=end;
    video.onerror=still;
    video.ontimeupdate=watch;
    url=URL.createObjectURL(sourceFor(bytes));
    video.src=url;
    frame.append(video);
    try{
     await video.play();
    }catch(error){
     if(!video||finished)return;
     if(error.name!=='NotAllowedError')throw error;
     video.muted=true;
     await video.play();
    }
   }catch{
    if(request)still();
   }
  }
  splash.addEventListener('ready',()=>{
   ready=true;
   if(finished||reduced)close();
  },{once:true});
  splash.onclick=skip;
  splash.oncancel=event=>{event.preventDefault();skip();};
  window.addEventListener('keydown',key,true);
  document.body.append(splash);
  if(manual)splash.showModal();
  else window.runtime?.EventsEmit?.('startup:splash');
  if(reduced)still();
  else void movie();
 }
 window.addEventListener('stroka:preview-startup',()=>play(true));
 try{
  if(localStorage.getItem('stroka.disable-startup-preview')==='true')return;
 }catch{/* При недоступном хранилище действует настройка по умолчанию. */}
 play(false);
})();
