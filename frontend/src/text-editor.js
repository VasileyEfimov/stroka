import {t} from './i18n.js';
import {ui} from './ide-zoom.js';
import {Session} from '@stroka/editor';
import {mountEditor} from '@stroka/editor/view';
import '@stroka/editor/style.css';
import './text-editor.css';
import {detect} from './code-highlight.js';
import SyntaxWorker from '@stroka/editor/worker?worker&inline';
import GitWorker from './text-git-worker.js?worker&inline';

// Вкладка принадлежит всему приложению, а её положение — пространству.
// В памяти остаётся только модель. Вид и обработчики живут до переключения.
export function setupTextEditor({pane,readOnly,changed,scheduleView,gutter,applyEdit}){
 const supported=typeof Worker==='function'&&typeof CanvasRenderingContext2D==='function'&&
  typeof window.getSelection()?.setBaseAndExtent==='function';
 const sessions=new WeakMap();
 const host=document.createElement('div');
 host.className='text-editor';
 pane.append(host);
 let current,view,session,filename,base=null,marks=[],gitWorker,timer,request=0;
 const lineHeight=zoom=>Math.round(13.5*zoom/100*1.8);
 host.addEventListener('scroll',scheduleView,true);
 host.addEventListener('pointerdown',()=>view?.highlight(null));
 host.addEventListener('keydown',event=>{if(!event.ctrlKey&&!event.metaKey)view?.highlight(null);});

 function compare(revert){
  if(!view||base==null)return;
  const job={id:++request,text:current.text,revert};
  if(!gitWorker){
   gitWorker=new GitWorker();
   gitWorker.onmessage=({data})=>{
    if(data.id!==request||!view)return;
    if(data.context!==undefined){gutter.context(data);return;}
    if(data.edit){applyEdit(data.edit);return;}
    marks=data.marks;
    gutter.diff(data,session.doc.lines);
    view.marks();
   };
   job.base=base;
  }
  gitWorker.postMessage(job);
 }
 function resetMarks(){
  clearTimeout(timer);
  request++;
  gitWorker?.terminate();
  gitWorker=null;marks=[];
 }
 function setBase(value){
  resetMarks();base=value;
  view?.marks();
  compare();
 }
 function record(change){
  gutter.resize(session.doc.lines);
  const wasDirty=current.text!==current.saved;
  current.text=session.doc.read();
  const entry=sessions.get(current);
  entry.text=current.text;
  if(base!=null){
   request++;
   const line=session.doc.lineAt(change.from)-1;
   if(!marks[line])marks[line]=base===''?'added':'modified';
   clearTimeout(timer);
   timer=setTimeout(compare,160);
  }
  changed(wasDirty!==(current.text!==current.saved));
 }
 function close(){
  if(!view)return;
  resetMarks();
  session.breakGroup();
  view.close();
  view=session=current=filename=null;
  pane.classList.remove('text-active');
 }
 function open(tab,path,position,zoom,showMap){
  let entry=sessions.get(tab);
  if(!entry||entry.history!==tab.history){
   entry={session:new Session(tab.text),text:tab.text,history:tab.history};
   sessions.set(tab,entry);
  }
  // Массовая замена изменяет в том числе неактивные вкладки. Добавляем
  // внешнюю правку в ту же историю, которую используют Ctrl+Z и меню.
  const external=entry.text!==tab.text;
  if(external){
   const {start,end}=tab.history.entries[tab.history.index];
   entry.session.replace(0,entry.session.doc.length,tab.text);
   entry.session.select(start,end);
   entry.text=tab.text;
  }
  if(view&&current===tab&&filename===path&&session===entry.session&&!external)return;
  const language=detect(path,tab.text)?.language;
  const worker=language?new SyntaxWorker():null;
  close();
  current=tab;filename=path;session=entry.session;
  if(!external){
   const end=Math.min(position.end||0,session.doc.length);
   session.select(Math.min(position.start||0,end),end);
  }
  gutter.resize(session.doc.lines);
  pane.classList.add('text-active');
  view=mountEditor(host,session,{geometry:ui,worker,language,readOnly,lineHeight:lineHeight(zoom),
   gutter:gutter.row,groupTyping:true,onChange:record,onUpdate:scheduleView,marker:line=>marks[line.number-1]||''});
  host.querySelector('.se-document').setAttribute('aria-label',t('Текст документа'));
  host.querySelector('.se-map').setAttribute('aria-label',t('Миникарта документа'));
  view.minimap(showMap);
  view.restore(position,false);
  compare();
 }
 return {
  supported,open,close,setBase,
  revert(index){clearTimeout(timer);compare(index);},
  context(context,from){gitWorker?.postMessage({context,from,id:request});},
  line(index){
   const doc=session.doc;
   if(index>=doc.lines)return;
   const start=doc.start(index+1),end=index+1===doc.lines?doc.length:doc.start(index+2)-1;
   return doc.read(start,Math.min(end,start+2048)).replace(/\r$/,'');
  },
  refreshGutter(){view?.marks();},
  jump(number){view?.jump(Math.min(number,session.doc.lines));},
  get active(){return !!view;},
  get start(){return Math.min(session.selection.anchor,session.selection.head);},
  get end(){return Math.max(session.selection.anchor,session.selection.head);},
  get lines(){return session.doc.lines;},
  breakGroup(){session?.breakGroup();},
  focus(){view.focus();},
  capture(position){Object.assign(position,view.scroll(),{start:this.start,end:this.end});},
  restore(position){view.restore(position,false);},
  restoreSelection(position){
   session.breakGroup();
   session.select(Math.min(position.start,session.doc.length),Math.min(position.end,session.doc.length));
   view.restore(position);
  },
  zoom(value){view?.zoom(lineHeight(value));},
  minimap(show){
   if(!show&&document.activeElement?.classList.contains('se-map'))view?.focus();
   view?.minimap(show);
  },
  highlight(from,to){view?.highlight(from,to);},
  selectAll(){session.select(0,session.doc.length);view.focus();},
  undo(redo){view.focus();view.commit(redo?session.redo():session.undo());},
  edit({start,end,text,selectionStart,selectionEnd}){
   const change=session.replace(start,end,text);
   session.select(Math.min(selectionStart,session.doc.length),Math.min(selectionEnd,session.doc.length));
   view.commit(change);
   view.focus();
  }
 };
}
