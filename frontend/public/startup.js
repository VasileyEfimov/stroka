// До загрузки модулей IDE. Проигрыватель и восстановление сеанса
// работают независимо, а обучение ждёт и готовности IDE, и конца ролика.
(()=>{
 function play({manual=false,soundLabel,allowMotion=false}){
  if(document.getElementById('startup-splash'))return;
  const splash=document.createElement(manual?'dialog':'div');
  const frame=document.createElement('div');
  const reduced=!manual&&!allowMotion&&window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  splash.id='startup-splash';
  splash.append(frame);
  let ready=manual,finished=false,timer,video,url,request;
  let pending,paint,sound,visible=manual;

  function discardVideo(){
   sound?.remove();
   sound=null;
   if(video){
    video.onended=video.onerror=video.ontimeupdate=null;
    video.pause();
    video.removeAttribute('src');
    video.load();
    video.remove();
    video=null;
   }
   if(url)URL.revokeObjectURL(url);
   url=null;
  }
  function release(){
   document.removeEventListener('visibilitychange',visibility);
   if(paint!=null)cancelAnimationFrame(paint);
   pending=null;
   request?.abort();
   request=null;
   discardVideo();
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
   if(sound&&event.key==='Tab'){sound.focus();return;}
   if(sound&&event.target===sound&&(event.key==='Enter'||event.key===' ')){sound.click();return;}
   if(event.key==='Escape'||event.key==='Enter'||event.key===' ')skip();
  }
  function still(){
   if(finished||frame.querySelector('img'))return;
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
  function watch(timeout=still){
   clearTimeout(timer);
   timer=setTimeout(timeout,5000);
  }
  function offerSound(){
   sound=document.createElement('button');
   sound.type='button';
   sound.title=soundLabel||'Включить звук';
   sound.setAttribute('aria-label',sound.title);
   sound.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9h4l5-4v14l-5-4H3Z M16 9l6 6m0-6-6 6"/></svg>';
   sound.onclick=async event=>{
    event.stopPropagation();
    const player=video;
    if(!player||finished)return;
    try{
     player.muted=false;
     await player.play();
     if(video!==player)return;
     sound?.remove();
     sound=null;
    }catch{
     if(video===player)player.muted=true;
    }
   };
   splash.append(sound);
  }
  function mediaSource(bytes,player,failed){
   // Через MediaSource WebKitGTK получает весь WebM до начала декодирования.
   // У систем без поддержки этого сочетания контейнера и кодеков остаётся
   // штатный файловый проигрыватель WebView.
   const type='video/webm; codecs="vp9,opus"';
   if(!window.MediaSource?.isTypeSupported(type))return null;
   const source=new MediaSource();
   source.addEventListener('sourceopen',()=>{
    if(video!==player||finished)return;
    try{
     const buffer=source.addSourceBuffer(type);
     buffer.addEventListener('error',failed,{once:true});
     buffer.addEventListener('updateend',()=>{
      if(video!==player||source.readyState!=='open')return;
      try{source.endOfStream();}catch{failed();}
     },{once:true});
     buffer.appendBuffer(bytes);
    }catch{failed();}
   },{once:true});
   return source;
  }
  async function startVideo(direct=false){
   const player=document.createElement('video');
   video=player;
   let streaming=!direct;
   function failed(){
    if(video!==player||finished)return;
    // Поддержка MIME в Chromium не гарантирует, что SourceBuffer
    // примет конкретный WebM. До начала показа пробуем один раз
    // тот же буфер как файл. Поздние события старого плеера игнорируем.
    if(streaming&&pending&&!player.currentTime){
     discardVideo();
     void startVideo(true);
    }else still();
   }
   watch(failed);
   try{
    player.playsInline=true;
    player.disablePictureInPicture=true;
    player.setAttribute('aria-label','Stroka');
    player.onended=end;
    player.onerror=failed;
    // В WebKitGTK при программной отрисовке requestVideoFrameCallback
    // может молчать даже при плавном видео. Следим за временем проигрывателя.
    let position=0;
    player.ontimeupdate=()=>{
     if(video!==player||finished||player.currentTime<=position)return;
     position=player.currentTime;
     pending=null;
     watch();
    };
    const source=direct?null:mediaSource(pending,player,failed);
    streaming=!!source;
    url=URL.createObjectURL(source||new Blob([pending],{type:'video/webm'}));
    player.src=url;
    frame.append(player);
    try{
     await player.play();
    }catch(error){
     if(video!==player||finished)return;
     if(error.name!=='NotAllowedError')throw error;
     player.muted=true;
     await player.play();
     if(video===player&&!finished)offerSound();
    }
   }catch{failed();}
  }
  function startIfReady(){
   if(!visible||!request||video||finished)return;
   if(!pending){watch();return;}
   document.removeEventListener('visibilitychange',visibility);
   void startVideo();
  }
  // Wails показывает окно асинхронно. Пока WebView скрыт, не тратим
  // ни время ролика, ни запас на загрузку. Даём отрисоваться подложке.
  function visibility(){
   visible=false;
   clearTimeout(timer);
   if(paint!=null)cancelAnimationFrame(paint);
   if(!window.requestAnimationFrame){visible=true;startIfReady();return;}
   if(document.hidden)return;
   paint=requestAnimationFrame(()=>{
    paint=requestAnimationFrame(()=>{
     paint=null;
     if(document.hidden||finished)return;
     visible=true;
     startIfReady();
    });
   });
  }
  async function movie(){
   request=new AbortController();
   if(manual)watch();
   try{
    // Загрузка идёт параллельно запуску. WebKit не умеет запрашивать
    // диапазоны через wails://, поэтому забираем локальный файл целиком.
    const response=await fetch('/startup/stroka.webm',{signal:request.signal});
    if(!request)return;
    if(!response.ok)return still();
    const bytes=await response.arrayBuffer();
    if(finished||!request)return;
    clearTimeout(timer);
    pending=bytes;
    startIfReady();
   }catch{
    if(request)still();
   }
  }
  splash.addEventListener('ready',event=>{
   ready=true;
   soundLabel=event.detail;
   if(finished||reduced)close();
   else if(request){
    document.addEventListener('visibilitychange',visibility);
    visibility();
   }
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
 window.addEventListener('stroka:preview-startup',event=>play({manual:true,soundLabel:event.detail}));
 let allowMotion=false;
 try{
  if(localStorage.getItem('stroka.disable-startup-preview')==='true')return;
  allowMotion=localStorage.getItem('stroka.allow-startup-motion')==='true';
 }catch{/* При недоступном хранилище действует настройка по умолчанию. */}
 play({allowMotion});
})();
