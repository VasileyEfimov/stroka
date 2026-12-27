import {ui} from './ide-zoom.js';
import { gitLines, lineDiff } from './git-lines.js';
import { revertLine } from './git-context.js';

// Читаем геометрию строк только после изменения текста или области набора.
// На прокрутке перемещаем полосу с запасом строк над и под экраном.
export function setupLineNumbers(editor,pane,git){
 const gutter=document.createElement('div');gutter.id='line-numbers';gutter.setAttribute('aria-hidden','true');gutter.hidden=true;
 const content=document.createElement('div');content.id='line-number-content';gutter.append(content);
 const measure=document.createElement('div');measure.className='line-measure';measure.setAttribute('aria-hidden','true');
 pane.append(measure,gutter);
 gutter.onwheel=e=>{
  if(e.ctrlKey||e.metaKey)return;
  e.preventDefault();
  editor.scrollTop+=e.deltaY*(e.deltaMode===1?parseFloat(gutter.style.lineHeight)||24:e.deltaMode===2?editor.clientHeight:1);
 };
 let previous=null,base=null,original=null,compared=null,marks=[],first=0,last=0;
 function scroll(refresh=false){
  if(gutter.hidden||!previous)return;
  const {offsets,count}=previous,top=editor.scrollTop,bottom=top+editor.clientHeight;
  if(refresh||first>0&&offsets[first]>top||last<count&&offsets[last]<bottom){
   first=0;last=count;
   if(count>500){
    let lo=0,hi=count;
    while(lo<hi){
     const mid=(lo+hi)>>1;
     if(offsets[mid]<top)lo=mid+1;else hi=mid;
    }
    first=Math.max(0,lo-24);last=lo;
    while(last<count&&offsets[last]<bottom)last++;
    last=Math.min(count,last+24);
   }
   const numbers=document.createDocumentFragment();
   for(let i=first;i<last;i++){
    const row=document.createElement('div');git.row(row,i+1,marks[i]);
    row.style.height=(offsets[i+1]-offsets[i])+'px';
    numbers.append(row);
   }
   content.replaceChildren(numbers);
  }
  content.style.transform='translateY('+(offsets[first]-top)+'px)';
 }
 return {
  setBase(text){base=text;original=null;compared=null;},
  context(from){return original?.slice(from,from+9)||[];},
  line(index){return previous?.lines[index];},
  revert(index,changes){
   if(compared===editor.value)return revertLine(base,compared,original,changes,index);
  },
  jump(number){
   if(!previous)return;
   const {offsets,count,text}=previous,i=Math.min(count,number)-1;
   let from=0;
   for(let j=0;j<i;j++)from=text.indexOf('\n',from)+1;
   editor.focus({preventScroll:true});editor.setSelectionRange(from,from);
   const height=Math.min(offsets[i+1]-offsets[i],parseFloat(gutter.style.lineHeight)||27);
   editor.scrollTop=Math.max(0,offsets[i]+height/2-editor.clientHeight/2);
   scroll();
  },
  hasBase(){return base!==null;},
  invalidate(){previous=null;},
  scroll,
  sync(enabled){
   gutter.hidden=!enabled;pane.classList.toggle('has-line-numbers',enabled);
   if(!enabled){previous=null;compared=null;marks=[];content.replaceChildren();return;}
   const text=editor.value;
   const lines=previous?.text===text?null:text.split('\n');
   const count=lines?lines.length:previous.count;
   git.resize(count);
   const style=getComputedStyle(editor),width=Math.max(0,editor.clientWidth-parseFloat(style.paddingLeft||0)-parseFloat(style.paddingRight||0));
   const fontKeys=['fontFamily','fontSize','fontWeight','fontStyle','fontStretch','fontVariant','lineHeight','letterSpacing','tabSize'];
   const key=[width,...fontKeys.map(key=>style[key]),style.paddingTop].join('|');
   const layout=!!lines||previous.key!==key;
   if(layout){
    measure.style.width=width+'px';
    for(const key of fontKeys){measure.style[key]=style[key];gutter.style[key]=style[key];}
    // Заведомо короткие строки моноширинного текста помещаются в один ряд.
    // Длинные, с табуляцией или иным шрифтом измеряем с переносами textarea.
    const short=width/parseFloat(style.fontSize);
    const rows=document.createDocumentFragment(),measured=new Map();
    const sample=document.createElement('div');sample.textContent='0';rows.append(sample);
    const source=lines||previous.lines;
    source.forEach((line,i)=>{
     if(!line||line.length<short&&/^[ -~\u0400-\u04ff]+$/.test(line))return;
     const row=document.createElement('div');row.textContent=line;rows.append(row);measured.set(i,row);
    });
    measure.replaceChildren(rows);
    const height=ui.rectPx(sample.getBoundingClientRect().height)||parseFloat(style.lineHeight)||27;
    const offsets=new Float64Array(count+1);
    offsets[0]=parseFloat(style.paddingTop)||0;
    for(let i=0;i<count;i++)offsets[i+1]=offsets[i]+(ui.rectPx(measured.get(i)?.getBoundingClientRect().height)||height);
    measure.replaceChildren();
    previous={text,key,count,offsets,lines:source};
   }
   const changed=compared!==text;
   if(changed){
    if(base!=null&&base!==text)original??=gitLines(base);
    const diff=lineDiff(base,text,original);
    marks=diff.marks;compared=text;
    git.diff(diff,count);
   }
   scroll(layout||changed);
  }
 };
}
