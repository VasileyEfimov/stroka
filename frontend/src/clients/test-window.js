import {JSDOM} from 'jsdom';
import assert from 'node:assert/strict';

export const tick=()=>new Promise(resolve=>setImmediate(resolve));

export function testWindow(t){
 const dom=new JSDOM('<div id="root"></div>',{url:'https://stroka.test/'});
 const {window}=dom,{document}=window;
 globalThis.document=document;
 // В Node у localStorage есть собственный getter. По завершении теста
 // восстанавливаем дескриптор, чтобы не менять окружение остальных тестов.
 const original=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:window.localStorage});
 window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
 window.HTMLDialogElement.prototype.close=function(){this.open=false;this.onclose?.();};
 t.after(()=>{
  window.close();
  delete globalThis.document;
  if(original)Object.defineProperty(globalThis,'localStorage',original);
  else delete globalThis.localStorage;
 });
 const one=selector=>document.querySelector(selector);
 const input=(key,value)=>{
  const field=one('[name="'+key+'"]');
  assert.ok(field,'Нет поля '+key);
  if(field.type==='checkbox')field.checked=value;
  else field.value=value;
  for(const name of ['input','change'])field.dispatchEvent(new window.Event(name));
 };
 const click=label=>{
  const button=[...document.querySelectorAll('button')].find(item=>
   item.getAttribute('aria-label')===label||item.textContent===label);
  assert.ok(button,'Не найдена кнопка «'+label+'»');
  assert.ok(!button.disabled,'Заблокирована кнопка «'+label+'»');
  button.click();
 };
 return {root:one('#root'),click,one,input,window};
}
