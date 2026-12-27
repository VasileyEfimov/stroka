// Независимый обработчик для каждого PTY. События во время RPC и разбора
// байтов в xterm сводятся к одному дополнительному чтению после записи.
export function terminalDrain({poll,write,closed,exit,interval=()=>0}){
 let pending=false,running=false,ended=false,next=0,timer;
 // Первый ответ и эхо ввода проходят сразу. Только для уже идущего потока
 // собираем частые сообщения в одну порцию до следующей отрисовки.
 function input(){
  next=0;
  if(timer){clearTimeout(timer);timer=null;void ready();}
 }
 async function ready(){
  if(ended||closed())return;
  pending=true;
  if(running||timer)return;
  const wait=next-performance.now();
  if(wait>1){timer=setTimeout(()=>{timer=null;void ready();},wait);return;}
  running=true;
  try{
   if(pending&&!closed()){
    pending=false;
    const out=await poll();
    if(closed())return;
    if(out.data){
     next=performance.now()+interval();
     if(out.more)pending=true;
     let bytes;
     if(Uint8Array.fromBase64)bytes=Uint8Array.fromBase64(out.data);
     else{
      const data=atob(out.data);
      bytes=new Uint8Array(data.length);
      for(let i=0;i<data.length;i++)bytes[i]=data.charCodeAt(i);
     }
     await new Promise(resolve=>write(bytes,resolve));
    }
    if(out.exited){
     ended=true;
     if(!closed())exit();
     return;
    }
   }
  }catch(error){ended=true;if(!closed())exit(error);}
  finally{running=false;if(pending&&!ended&&!closed())void ready();}
 }
 return Object.assign(ready,{input});
}
