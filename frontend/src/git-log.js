import {t,tError,locale} from './i18n.js';
import {button,el,splitter} from './git-widgets.js';
import {gitIcon} from './git-icons.js';
import {graphRows,graphIcon} from './git-log-graph.js';
import {logDetails} from './git-log-detail.js';

function control(label,type='search'){
 const input=el('input','');
 input.type=type;input.placeholder=label;input.setAttribute('aria-label',label);
 input.spellcheck=false;input.autocomplete='off';
 return input;
}
function icon(name,label,action){
 const b=button('',action,'log-icon',name);
 b.dataset.hint=label;b.setAttribute('aria-label',label);
 return b;
}
function search(input){
 const wrap=el('label','log-search');
 wrap.append(gitIcon('search'),input);
 return wrap;
}
function group(name,open=true){
 const box=el('details','log-group');
 box.open=open;box.append(el('summary','',name));
 return box;
}
function unix(input,end=false){
 if(!input.value)return 0;
 const d=new Date(input.value+'T00:00:00');
 if(end)d.setDate(d.getDate()+1);
 return Math.floor(d.getTime()/1000)-(end?1:0);
}
const currentID=info=>'refs/heads/'+info.branch;
const rowHeight=24;

export function gitLog({api,age,showPatch}){
 const view=el('div','log-grid');
 const left=el('section','log-refs'),center=el('section','log-center'),right=el('section','log-detail');
 const details=logDetails(right,api,showPatch);
 view.append(left,splitter(view,left,'--refs-width'),center,splitter(view,right,'--detail-width',-1),right);
 const refSearch=control(t('Ветка или тег')),tree=el('div','log-branches');
 left.append(search(refSearch),tree);
 const tools=el('div','log-filters'),query=control(t('Текст или хеш')),text=search(query);
 const regex=button('.*',()=>option(regex)),matchCase=button('Aa',()=>option(matchCase));
 regex.dataset.hint=t('Регулярное выражение');matchCase.dataset.hint=t('Учитывать регистр');
 for(const b of [regex,matchCase])b.setAttribute('aria-pressed','false');
 text.append(regex,matchCase);
 const author=control(t('Автор или email')),since=control(t('С даты'),'date'),until=control(t('По дату'),'date'),path=control(t('Путь от корня репозитория'));
 const ref=el('select','');ref.setAttribute('aria-label',t('Фильтр по ветке'));
 const options=el('div','log-options');options.hidden=true;
 const filters=[];
 function filter(title,fields){
  const b=button(title+' ⌄',()=>{
   if(!options.hidden&&options.anchor===b){options.hidden=true;return;}
   options.anchor=b;
   const labels=fields.map(f=>{
    const label=el('label','',f.getAttribute('aria-label'));label.append(f);return label;
   });
   options.replaceChildren(...labels,button(t('Сбросить'),()=>{
    for(const f of fields)f.value='';
    options.hidden=true;changedFilters();
   }),button(t('Готово'),()=>{options.hidden=true;fields[0].blur();}));
   options.hidden=false;fields[0].focus();
  });
  filters.push({b,title,fields});return b;
 }
 const list=el('div','log-list'),rows=el('div','log-rows'),status=el('div','log-hint');
 list.tabIndex=0;list.setAttribute('role','listbox');list.setAttribute('aria-label',t('Коммиты'));
 const more=button(t('Показать ещё'),()=>load(true),'log-more');
 list.append(rows,more,status);
 center.append(tools,options,list);
 const reset=button('×',()=>{
  refSearch.value=query.value=author.value=path.value=since.value=until.value=ref.value='';
  for(const b of [regex,matchCase])b.setAttribute('aria-pressed','false');
  changedFilters();
 },'log-reset');
 reset.dataset.hint=t('Сбросить все фильтры');
 for(const b of [reset,regex,matchCase])b.setAttribute('aria-label',b.dataset.hint);
 tools.append(text,filter(t('Ветка'),[ref]),filter(t('Автор'),[author]),filter(t('Дата'),[since,until]),filter(t('Путь'),[path]),reset,
  icon('Fetch',t('Обновить журнал'),()=>load(false,true)));
 options.onkeydown=e=>{
  if(e.key==='Escape'||e.key==='Enter'){e.preventDefault();options.hidden=true;options.anchor.focus();}
 };
 view.onpointerdown=e=>{if(!options.contains(e.target)&&!tools.contains(e.target))options.hidden=true;};
 const pressed=b=>b.getAttribute('aria-pressed')==='true';
 function option(b){
  b.setAttribute('aria-pressed',String(!pressed(b)));changedFilters();
 }
 let active=false,source='',root='',state='',epoch=0,waiting=false,timer,selected='',currentPage;
 let entries=[],graph=[],labels=new Map(),painted=-1;
 function changedFilters(delay=0){
  for(const {b,fields,title} of filters){
   const value=fields.map(f=>f.value).filter(Boolean).join(' — ');
   b.dataset.hint=title+(value?' · '+value:'');b.classList.toggle('applied',!!value);
  }
  reset.hidden=!filters.some(({b})=>b.classList.contains('applied'))&&!query.value&&!pressed(regex)&&!pressed(matchCase);
  for(const b of tree.querySelectorAll('[data-ref]'))b.classList.toggle('chosen',b.dataset.ref===ref.value);
  epoch++;clearTimeout(timer);more.hidden=true;
  if(delay)timer=setTimeout(()=>load(),delay);else void load();
 }
 for(const field of [query,author,path]){
  field.oninput=()=>changedFilters(280);
  field.addEventListener('keydown',e=>{if(e.key==='Enter')changedFilters();});
 }
 for(const field of [ref,since,until])field.onchange=()=>{changedFilters();if(field===ref)options.hidden=true;};
 function branches(){
  if(!currentPage)return;
  const page=currentPage;
  const term=refSearch.value.toLowerCase(),refs=(page.refs||[]).filter(r=>r.name.toLowerCase().includes(term));
  const top=currentID(page);
  function node(id,name,glyph,tag=false){
   const b=button('',()=>{ref.value=id;changedFilters();},'log-ref');
   b.dataset.ref=id;b.append(gitIcon(glyph),el('span','',name));
   b.classList.toggle('chosen',id===ref.value);
   b.classList.toggle('tip',tag);b.dataset.hint=id||name;
   if(id===top){
    if(page.ahead)b.append(el('small','ahead','↑'+page.ahead));
    if(page.behind)b.append(el('small','behind','↓'+page.behind));
   }
   return b;
  }
  tree.replaceChildren(node('',t('Все ветки'),'Log'),node('HEAD',t('HEAD (текущая ветка)'),'branch'));
  const byName=(a,b)=>Number(b.id===top)-Number(a.id===top)||a.name.localeCompare(b.name);
  for(const [kind,title] of [['heads',t('Локальные')],['remotes',t('Удалённые')],['tags',t('Теги')]]){
   const items=refs.filter(r=>r.kind===kind).sort(byName);
   if(!items.length)continue;
   const box=group(title,kind!=='tags'||!!term||ref.value.startsWith('refs/tags/'));
   const remotes=new Map();
   for(const r of items){
    let target=box,name=r.name;
    if(r.remote){
     if(!remotes.has(r.remote)){
      const remote=group(r.remote);
      remote.firstChild.prepend(gitIcon('folder'));box.append(remote);remotes.set(r.remote,remote);
     }
     target=remotes.get(r.remote);name=name.slice(r.remote.length+1);
    }
    const tag=r.id===top||kind==='tags';
    target.append(node(r.id,name,tag?'tag':'Log',tag));
   }
   tree.append(box);
  }
 }
 refSearch.oninput=branches;
 function references(page){
  const selectedRef=ref.value;
  currentPage=page;
  ref.replaceChildren(new Option(t('Все ветки'),''),new Option('HEAD','HEAD'));
  labels=new Map();
  for(const r of page.refs||[]){
   ref.add(new Option(r.name+(r.kind==='tags'?t(' · тег'):''),r.id));
   if(!labels.has(r.hash))labels.set(r.hash,[]);
   labels.get(r.hash).push(r);
  }
  ref.value=selectedRef;branches();
 }
 function select(index){
  const entry=entries[index];
  if(!entry)return;
  selected=entry.hash;
  for(const row of rows.children)row.setAttribute('aria-selected',String(Number(row.dataset.index)===index));
  void details.show(source,root,entry);
 }
 function commit(entry,i){
  const row=el('div','log-entry');
  row.setAttribute('role','option');row.dataset.index=i;row.setAttribute('aria-selected',String(selected===entry.hash));
  row.onclick=()=>select(i);
  const title=el('span','log-subject',entry.subject||t('Без темы'));
  title.dataset.hint=entry.hash+' · '+entry.subject;
  row.append(graphIcon(graph[i],entry.hash===currentPage.head),title);
  const pointers=labels.get(entry.hash);
  if(pointers){
   const tag=el('span','log-tags',pointers[0].name+(pointers.length>1?' +'+(pointers.length-1):''));
   tag.prepend(gitIcon('tag'));tag.dataset.hint=pointers.map(r=>r.name).join(', ');
   tag.dataset.kind=pointers[0].kind;row.append(tag);
  }
  const who=el('span','log-who',entry.author),when=el('time','',age(entry.time));
  who.dataset.hint=entry.author+' <'+entry.email+'>';when.dataset.hint=new Date(entry.time*1000).toLocaleString(locale);
  row.append(who,when);
  return row;
 }
 // В DOM остаётся лишь видимая часть истории с небольшим запасом.
 // Колонки графа рассчитываются независимо от прокрутки.
 function paint(force=false){
  if(!active)return;
  const first=Math.max(0,Math.floor(list.scrollTop/rowHeight)-8);
  if(!force&&painted===first)return;
  painted=first;
  const fragment=document.createDocumentFragment();
  for(let i=first;i<Math.min(entries.length,first+Math.ceil(list.clientHeight/rowHeight)+18);i++){
   const row=commit(entries[i],i);
   row.style.top=i*rowHeight+'px';fragment.append(row);
  }
  rows.style.height=entries.length*rowHeight+'px';rows.replaceChildren(fragment);
 }
 list.onscroll=()=>paint();
 const size=new ResizeObserver(()=>paint(true));size.observe(list);
 window.addEventListener('pagehide',()=>{size.disconnect();clearTimeout(timer);},{once:true});
 list.onkeydown=e=>{
  const delta={ArrowDown:1,ArrowUp:-1,Home:-Infinity,End:Infinity}[e.key];
  if(!delta||!entries.length)return;
  e.preventDefault();
  const i=Math.max(0,Math.min(entries.length-1,entries.findIndex(e=>e.hash===selected)+delta));
  if(i*rowHeight<list.scrollTop)list.scrollTop=i*rowHeight;
  else if((i+1)*rowHeight>list.scrollTop+list.clientHeight)list.scrollTop=(i+1)*rowHeight-list.clientHeight;
  paint();select(i);
 };
 function empty(message){
  entries=[];selected='';currentPage=null;details.clear();tree.replaceChildren();
  rows.replaceChildren();rows.style.height='0px';
  status.hidden=false;status.textContent=message;more.hidden=true;
 }
 async function load(append=false,preserve=false){
  clearTimeout(timer);
  if(!active||!root||append&&waiting)return;
  const ticket=++epoch;
  waiting=true;more.hidden=true;status.hidden=false;status.textContent=t('Чтение журнала…');
  const params={file:source,root,ref:ref.value,text:query.value.trim(),matchCase:pressed(matchCase),regex:pressed(regex),
   author:author.value.trim(),since:unix(since),until:unix(until,true),path:path.value,offset:append?entries.length:0,version:append?currentPage.version:''};
  try{
   const page=await api().GitLog(params);
   if(epoch!==ticket)return;
   if(!append)references(page);
   entries=(append?entries:[]).concat(page.entries||[]);
   graph=graphRows(entries,!!(params.text||params.author||params.path||params.since||params.until));
   more.hidden=!page.more;
   status.hidden=!!entries.length;status.textContent=entries.length?'':t('Нет подходящих коммитов');
   if(!append){
    const index=preserve?entries.findIndex(e=>e.hash===selected):-1;
    if(index<0)list.scrollTop=0;
    if(entries.length)select(Math.max(0,index));else details.clear();
   }
   paint(true);
  }catch(error){
   if(epoch!==ticket)return;
   if(!append){entries=[];paint(true);details.clear();}
   status.hidden=false;status.textContent=tError(error);
  }finally{if(ticket===epoch)waiting=false;}
 }
 function sync(file,info){
  const next=info?.root||'',signature=JSON.stringify([next,info?.head,info?.branch]);
  source=file;
  if(state===signature)return;
  state=signature;epoch++;clearTimeout(timer);
  if(root!==next){
   root=next;empty(root?t('Чтение журнала…'):t('Откройте файл из репозитория Git.'));
   options.hidden=true;
   ref.replaceChildren();refSearch.value='';
   if(root){reset.click();return;}
  }
  if(root)void load(false,true);
 }
 return {view,sync,
  changed(repo){
   if(!active||root!==repo)return;
   clearTimeout(timer);timer=setTimeout(()=>load(false,true),300);
  },
  show(on,file,info){
   if(active===on)return;
   active=on;view.hidden=!on;
   if(!on){epoch++;clearTimeout(timer);state='';details.clear();options.hidden=true;}
   else sync(file,info);
  }};
}
