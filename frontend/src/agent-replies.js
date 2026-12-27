import {t} from './i18n.js';
// В истории и текстовых событиях CLI вопрос приходит как Markdown.
// Рассматриваем только абзац и простой список в тексте самого ответа.
// Карточки инструментов, код, вложенные списки и формы доступа исключены.
function options(body){
 for(let part=body?.lastElementChild;part;part=part.previousElementSibling){
  if(part.classList.contains('agent-question'))return;
  if(!part.classList.contains('ac-text')||!part.textContent.trim())continue;
  const list=part.lastElementChild,question=list?.previousElementSibling;
  if(!list?.matches('ul,ol')||!question?.matches('p,h1,h2,h3,h4,h5,h6'))return;
  if(!/[?？]$/.test(question.textContent.trim()))return;
  const entries=[...list.children];
  if(entries.length<2||entries.length>9||entries.some(li=>
   li.classList.contains('ac-task')||li.querySelector('input,button,a,ol,ul,pre,table,br')||
   !li.textContent.trim()||li.textContent.length>400))return;
  return list;
 }
}

// При смене чата прежний DOM может остаться в кэше истории. Снимаем
// кнопки вместе с обработчиками, возвращая исходное оформление списка.
export function setupReplies({input,log,active,send}){
 let shown;
 function clear(){
  if(!shown)return;
  const {list,buttons}=shown;
  shown=null;
  list.classList.remove('agent-replies');
  for(const button of buttons){
   button.onclick=null;
   button.replaceWith(...button.firstElementChild.childNodes);
  }
 }
 function update(){
  const item=active();
  const body=log.lastElementChild?.lastElementChild;
  if(item&&shown?.item===item&&body?.contains(shown.list))return;
  clear();
  if(!item||!body)return;
  const list=options(body);
  if(!list)return;
  const follow=log.scrollHeight-log.scrollTop-log.clientHeight<45;
  list.classList.add('agent-replies');
  const buttons=[...list.children].map((li,index)=>{
   const label=li.textContent.trim();
   const button=document.createElement('button');
   button.type='button';
   button.className='agent-reply';
   button.dataset.index=String(index+1);
   button.dataset.hint=t('Ответить · Alt+{0} · ↑ ↓ и Enter',index+1);
   button.setAttribute('aria-keyshortcuts','Alt+'+(index+1));
   const text=document.createElement('span');
   text.append(...li.childNodes);
   button.append(text);
   li.append(button);
   button.onclick=()=>{
    if(!button.isConnected||active()!==item||shown?.list!==list)return;
    clear();
    input.focus();
    send(label);
   };
   return button;
  });
  shown={list,item,buttons};
  if(follow)log.scrollTop=log.scrollHeight;
 }
 function keydown(event){
  if(!shown||active()!==shown.item||event.metaKey||event.ctrlKey||event.shiftKey)return false;
  const {buttons}=shown;
  const index=buttons.indexOf(event.target);
  if(index<0&&event.target!==input)return false;
  const key=event.key;
  if(event.altKey){
   const digit=event.code?.match(/^Digit([1-9])$/)?.[1]||key;
   const button=buttons[Number(digit)-1];
   if(!button)return false;
   if(!event.repeat)button.click();
  }else if(index<0){
   if(key!=='ArrowUp'||input.value)return false;
   buttons[0].focus();
  }else if(key==='Escape')input.focus();
  else if(key==='Enter'||key===' '){
   if(!event.repeat)buttons[index].click();
  }else if(['ArrowDown','ArrowUp','ArrowLeft','ArrowRight'].includes(key)){
   const direction=key==='ArrowDown'||key==='ArrowRight'?1:-1;
   buttons[(index+buttons.length+direction)%buttons.length].focus();
  }else return false;
  return true;
 }
 return {clear,update,keydown};
}
