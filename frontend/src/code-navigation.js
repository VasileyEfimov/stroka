import {t,tError} from './i18n.js';
import {analysisEnabled} from './code-analysis.js';
import {analysisLanguage} from './code-languages.js';
import {commandKey} from './command-key.js';
import {belongs,joinWorkspace} from './workspace.js';
import {symbolPicker} from './code-symbols.js';
import {setupCodeHover} from './code-hover.js';
import {setupCodeContext} from './code-context.js';
import {setupInterfaceGutter} from './interface-gutter.js';

const modes={
 codeOutline:'outline',codeSymbols:'search',codeDefinition:'definition',codeUsages:'usages',
 codeImplementation:'implementation',codeParent:'parent',codeBack:'back',codeForward:'forward',
};
const supported=path=>!!analysisLanguage(path)&&
 !/[:\\\0]/.test(path)&&!path.split('/').some(part=>!part||['.','..','.git','.stroka'].includes(part.toLowerCase()));
function relative(root,path){
 if(!belongs(root,path))return '';
 const part=path.slice(root.replace(/[\\/]$/,'').length+1);
 const file=/^(?:[A-Za-z]:\\|\\\\)/.test(root)?part.replaceAll('\\','/'):part;
 return supported(file)?file:'';
}

// Снимок для навигации живёт только до завершения запроса. Для неизменённых
// файлов достаточно дискового индекса, открытые редакторы синхронизированы в LF.
function request(source,tabs,query){
 const {root,kind,offset}=source;
 const path=relative(root,source.path),text=path?source.text:'';
 const limit=8*1024*1024;
 const size=value=>value.length>limit?value.length:new Blob([value]).size;
 const tooLarge=()=>Error(t('Для навигации доступно до 8 МиБ текста текущего файла и до 8 МиБ изменений в остальных вкладках.'));
 if(text.length>limit/3&&size(text)>limit)throw tooLarge();
 const overlays=[];
 let bytes=0;
 // Структура относится только к текущей вкладке. Для перехода нужны
 // только родственные языки, для поиска по пространству — все.
 const group=kind==='search'?null:analysisLanguage(path)?.group;
 for(const tab of kind==='outline'||kind==='interfaces'?[]:tabs){
  if(tab===source.tab||tab.text===tab.saved||tab.format!=='text')continue;
  const file=relative(root,tab.path);
  if(!file||group&&analysisLanguage(file).group!==group)continue;
  bytes+=size(tab.text);
  if(bytes>limit||overlays.length>=512)throw tooLarge();
  overlays.push({path:file,text:tab.text});
 }
 return {kind,path,text,offset:path?offset:0,query,overlays};
}

function shortcut(event){
 const {key,shiftKey,ctrlKey,metaKey,altKey}=event;
 if(altKey){
  if(shiftKey||event.getModifierState?.('AltGraph'))return;
  if(!ctrlKey&&!metaKey){
   if(key==='ArrowLeft')return 'codeBack';
   if(key==='ArrowRight')return 'codeForward';
  }
  if(event.code==='KeyB'&&((ctrlKey&&!metaKey)||(metaKey&&!ctrlKey&&/^Mac/.test(navigator.platform))))return 'codeImplementation';
 }else if(key==='F12'){
  if(commandKey(event))return shiftKey?'codeSymbols':'codeOutline';
  if(!ctrlKey&&!metaKey&&!shiftKey)return 'codeDefinition';
 }
}

export function setupCodeNavigation({api,pane,root,active,tabs,views,blocked,position,show,notify,editActions}){
 // Объект расположения вкладок свой для каждого пространства и окна.
 // В историю кладём только координаты, без ссылок на вкладки и их текст.
 const histories=new WeakMap();
 let source,pointer,timer,poll,sequence=0;
 const picker=symbolPicker({
  cancel:reset,choose:item=>visit(item),refresh:()=>checkIndex(true),
  search:()=>query(180),
 });
 const hover=setupCodeHover({pane,filename:()=>allowed()&&!picker.open&&relative(root(),active()?.path)});
 const gutter=setupInterfaceGutter({
  pane,root,active,filename:path=>analysisEnabled()&&relative(root(),path),
  read:doc=>api().CodeNavigate(doc.root,request(doc,[],'')),
  navigate:(direction,offset,subject)=>command(direction==='up'?'codeParent':'codeImplementation',offset,subject),
 });
 function reset(){
  hover.reset();
  sequence++;source=pointer=null;
  clearTimeout(timer);timer=null;clearTimeout(poll);
  picker.close();
 }
 function allowed(){
  return analysisEnabled()&&!!active()&&!blocked()&&!document.querySelector('dialog[open]:not(#code-navigation)');
 }
 function valid(id){
  if(!source||sequence!==id)return false;
  const tab=active(),view=position();
  if(!allowed()||root()!==source.root||tab!==source.tab||tab.path!==source.path||
     tab.text!==source.text||view.start!==source.view.start||view.end!==source.view.end){
   reset();return false;
  }
  return true;
 }
 function message(text){
  if(picker.open)picker.message(text);
  else{reset();notify(text);}
 }

 // События от индекса приходят через общую подписку окна. Повторный
 // запрос состояния нужен лишь при долгой паузе между событиями.
 function indexState(state,fromEvent){
  if(!picker.open||!source||state.root&&state.root!==source.root||!valid(sequence))return;
  clearTimeout(poll);
  if(fromEvent)source.check++;
  picker.index(state);
  const ready=state.ready&&!state.running&&!state.error;
  const reload=source.waiting||fromEvent&&source.waiting==null&&state.total>0;
  source.waiting=!ready&&!state.error;
  if(state.running)poll=setTimeout(checkIndex,1200);
  if(ready&&reload&&!timer&&source.kind!=='outline'&&source.visiting!==sequence)query(0);
 }
 document.addEventListener('code-index-status',event=>indexState(event.detail,true));

 async function checkIndex(refresh=false){
  if(!source||!picker.open||!analysisEnabled()||!api()?.CodeIndexStatus)return;
  const owner=source;
  clearTimeout(poll);
  if(refresh){owner.waiting=true;picker.index({running:true});}
  const current=++owner.check;
  let state;
  try{state=await api().CodeIndexStatus(owner.root,refresh);}
  catch(error){state={error:tError(error)};}
  if(owner!==source||current!==owner.check||!valid(sequence))return;
  // Принудительное обновление сперва только ставит задачу в очередь.
  // Возвращённый ready ещё может относиться к предыдущему снимку.
  if(refresh&&!state.running&&!state.error){
   poll=setTimeout(checkIndex,1200);
  }else indexState(state,false);
 }

 async function lookup(id){
  if(!valid(id))return;
  const {kind}=source;
  try{
   const filter=kind==='search'||kind==='outline'||kind==='usages'?picker.filter.trim():'';
   const result=await api().CodeNavigate(source.root,request(source,tabs(),filter));
   if(!valid(id))return;
   if(!picker.open){
    if(!result.items?.length){message(t('Совпадений нет'));return;}
    if(result.items.length===1&&!result.truncated){await visit(result.items[0]);return;}
    picker.show(kind,source.subject);void checkIndex();
   }
   picker.results(result);
  }catch(error){if(valid(id))message(tError(error));}
 }
 function query(delay){
  const id=++sequence;
  clearTimeout(timer);
  if(picker.open)picker.pending();
  if(delay)timer=setTimeout(()=>{timer=null;void lookup(id);},delay);
  else void lookup(id);
 }

 async function visit(symbol){
  if(!valid(sequence))return;
  const id=++sequence;
  source.visiting=id;
  const {root,kind,view,tab,path}=source;
  const history=histories.get(views())||{back:[],forward:[]};
  const dest=symbol?null:history[kind].at(-1);
  if(!symbol&&!dest){message(t('Нет переходов в этом направлении.'));return;}
  const changed=()=>Error(t('Файл изменился, повторите поиск.'));
  try{
   // При переименовании предпочитаем текущий путь той же открытой вкладки.
   const moved=dest&&tabs().find(t=>t.id===dest.id);
   const rel=symbol?symbol.path:relative(root,moved?moved.path:dest.path);
   if(!supported(rel))throw changed();
   const filename=joinWorkspace(root,rel);
   const existing=()=>tabs().find(t=>t.path===filename);
   let target=existing();
   if(!target){
    const doc=await api().WorkspaceOpenFile(rel,false);
    if(!valid(id))return;
    target=existing()||doc;
   }
   if(target?.path!==filename)throw changed();
   if(symbol){
    const {name,start,end}=symbol;
    const text=target.text.replace(/\r\n?/g,'\n');
    if(!name||!Number.isInteger(start)||start<0||end!==start+name.length||text.slice(start,end)!==name)throw changed();
   }
   reset();
   try{show(target,symbol,dest?.view);}
   catch(error){notify(tError(error));return;}
   if(dest)history[kind].pop();
   else history.forward.length=0;
   if(relative(root,path)){
    const stack=kind==='back'?history.forward:history.back;
    stack.push({path,id:tab.id,view});
    if(stack.length>64)stack.shift();
   }
   histories.set(views(),history);
  }catch(error){
   if(valid(id)){source.visiting=null;message(tError(error));}
  }
 }

 function command(name,offset,subject){
  if(!Object.hasOwn(modes,name))return false;
  if(!allowed()||picker.open)return true;
  reset();
  const kind=modes[name],tab=active(),space=root();
  if(!space){notify(t('Откройте каталог проекта'));return true;}
  if(kind!=='search'&&kind!=='back'&&kind!=='forward'&&!relative(space,tab?.path)){
   notify(t('Откройте в пространстве файл на поддерживаемом языке.'));return true;
  }
  if(!api()?.CodeNavigate){notify(t('Навигация по коду недоступна.'));return true;}
  const view=position();
  source={root:space,tab,path:tab.path,text:tab.text,view,offset:offset??view.start,kind,subject,check:0};
  if(kind==='back'||kind==='forward')void visit();
  else{
   if(kind==='search'||kind==='outline'||kind==='usages'){picker.show(kind,subject);void checkIndex();}
   query(0);
  }
  return true;
 }

 function inSource(event){return event.target.closest?.('#editor,.se-document')&&relative(root(),active()?.path);}
 setupCodeContext({pane,active,position,navigate:command,editActions,
  enabled:event=>allowed()&&!picker.open&&inSource(event)});
 document.addEventListener('keydown',event=>{
  const name=shortcut(event);
  if(!name||event.isComposing||event.defaultPrevented||!allowed()||picker.open)return;
  if(name==='codeSymbols'){
   if(event.target.closest?.('#agents,#terminal-panel,input,textarea,[contenteditable]')&&!pane.contains(event.target))return;
  }else if(!inSource(event))return;
  event.preventDefault();
  if(!event.repeat)command(name);
 });
 // К моменту click ядро уже перенесло каретку в позицию указателя.
 // Сохраняем исходную точку до pointerdown, чтобы отмена не сдвинула её.
 function modified(event){
  return event.button===0&&!event.shiftKey&&commandKey(event)&&allowed()&&inSource(event);
 }
 // Прямой переход не должен украсть фокус, если во время чтения файла
 // пользователь уже переключился в другую панель или продолжил правку.
 function interrupt(){
  if(source&&!picker.open)reset();
 }
 document.addEventListener('focusin',event=>{if(!pane.contains(event.target))interrupt();});
 document.addEventListener('pointerdown',interrupt,true);
 pane.addEventListener('beforeinput',interrupt,true);
 pane.addEventListener('pointerdown',event=>{
  pointer=modified(event)?{view:position(),tab:active(),x:event.clientX,y:event.clientY}:null;
 },true);
 pane.addEventListener('click',event=>{
  const before=pointer;pointer=null;
  if(!modified(event)||event.defaultPrevented)return;
  if(before&&(before.tab!==active()||Math.hypot(event.clientX-before.x,event.clientY-before.y)>5))return;
  const offset=position().start;
  event.preventDefault();
  if(before)show(before.tab,null,before.view);
  command('codeDefinition',offset);
 });
 document.addEventListener('code-analysis-change',reset);
 gutter.sync();
 return {command,reset,...gutter};
}
