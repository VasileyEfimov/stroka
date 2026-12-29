import {t, locale} from './i18n.js';
import {copyText,download,link} from './agent-transfer.js';
import {marked} from 'marked';
import {wrapMarkdownTable} from './markdown.js';
import {fileIcon} from './file-icons.js';
import {gitSyntax,paintPatch} from './git-preview.js';
import {changedFiles,editRows} from './agent-changes.js';
import './agent-cards.css';

function el(tag,cls='',text=''){
 const node=document.createElement(tag);
 node.className=cls;
 if(text)node.textContent=text;
 return node;
}

const icons={
 group:'m10 2 8 4-8 4-8-4z M2 10l8 4 8-4 M2 14l8 4 8-4',
 prompt:'m2 3 16 7-16 7 3-7z M5 10h13',
 steer:'M6 14H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-5l-5 4z M7 8.5h6M10 5.5v6',
 execute:'M2 4h16v12H2z M5 7l3 3-3 3m5 0h4',
 search:'M14 8a6 6 0 1 1-12 0 6 6 0 0 1 12 0Zm-2 5 5 5',
 edit:'M3 13 14 2l4 4L7 17l-5 1z M11 5l4 4',
 markdown:'M2 14V6l4 5 4-5v8m5-8v8m-3-3 3 3 3-3',
 read:'M4 2h8l4 4v12H4z M7 9h6m-6 4h4',
 subagent:'M3 3v8q0 3 3 3h4m-3-3 3 3-3 3 M16 6a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM11 13a3 3 0 0 1 6 0v2h-4',
 download:'M10 2v10m-4-4 4 4 4-4M3 12v5h14v-5',
 wrap:'M2 5h16M2 10h12a3 3 0 0 1 0 6h-4m2-2-2 2 2 2M2 15h4',
 copy:'M7 6h10v12H7z M13 3H3v11',
 check:'m3 10 5 5 9-10',
 tool:'M6 4 1 10l5 6m8-12 5 6-5 6M12 2 8 18'
};
function icon(kind,path){
 const node=el('span','ac-icon');
 const file=path&&fileIcon(path);
 const d=Object.hasOwn(icons,kind)?icons[kind]:icons.tool;
 // В SVG попадают только встроенные значки.
 node.innerHTML='<svg aria-hidden="true" viewBox="0 0 20 20" fill="none">'+(file?.svg||'<path d="'+d+'" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>')+'</svg>';
 return node;
}

export function chatIcon(kind,label){
 const node=icon(kind);
 node.classList.add('ac-'+kind+'-icon');
 node.dataset.hint=label;
 node.setAttribute('role','img');
 node.setAttribute('aria-label',label);
 return node;
}

function copyButton(text){
 const button=el('button','ac-copy');
 button.dataset.hint=t('Копировать');
 button.setAttribute('aria-label',button.dataset.hint);
 button.append(icon('copy'));
 button.onclick=async()=>{
  try{
   await copyText(text);
   button.replaceChildren(icon('check'));
   button.dataset.hint=t('Скопировано');
  }catch{button.dataset.hint=t('Не удалось скопировать');button.textContent='!';}
  setTimeout(()=>{button.replaceChildren(icon('copy'));button.dataset.hint=t('Копировать');},1500);
 };
 return button;
}

function saveButton(...args){
 const button=el('button','ac-copy ac-save');
 button.append(icon('download'));
 return download(button,...args);
}
function snippet(text,language='',title='',canWrap=false){
 const box=el('div','ac-snippet'),head=el('div','ac-bar'),pre=el('pre');
 const lang=language.split(/\s/)[0].toLowerCase();
 const suffix=new Map([['javascript','js'],['typescript','ts'],['python','py'],['shell','sh'],['rust','rs'],['kotlin','kt'],['csharp','cs'],['markdown','md'],['plantuml','puml'],['mermaid','mmd']]).get(lang)||lang;
 const path='snippet.'+suffix;
 head.append(icon('tool',path),el('span','ac-name',title||lang||t('Код')),copyButton(text));
 if(canWrap){
  const wrap=el('button','ac-copy');
  wrap.dataset.hint=t('Переносить строки');wrap.setAttribute('aria-label',wrap.dataset.hint);
  wrap.append(icon('wrap'));
  wrap.onclick=()=>wrap.setAttribute('aria-pressed',String(pre.classList.toggle('ac-wrap')));
  head.append(wrap);
 }
 if(!title)head.append(saveButton('',/^[a-z0-9]{1,14}$/i.test(suffix)?path:'snippet.txt','text',text));
 const html=lang&&text.length<=65536?gitSyntax(text,path):null;
 if(html==null)pre.textContent=text;else pre.innerHTML=html;
 box.append(head,pre);
 if(!title&&['mmd','puml'].includes(suffix))box.dataset.diagram=suffix;
 return box;
}

// Текст от CLI не исполняется как HTML. Для Markdown разрешаем только
// локальные элементы оформления. Даже ссылки и изображения не загружаются.
function renderTokens(parent,tokens){
 for(const token of tokens){
  if(token.type==='space'||token.type==='def')continue;
  if(token.type==='code')parent.append(snippet(token.text,token.lang));
  else if(token.type==='table')parent.append(markdownTable(token));
  else if(token.type==='hr')parent.append(el('hr'));
  else if(token.type==='list'){
   const list=el(token.ordered?'ol':'ul');
   if(token.ordered)list.start=token.start;
   for(const item of token.items){
    const li=el('li',item.task?'ac-task':'');
    renderTokens(li,item.tokens);list.append(li);
   }
   parent.append(list);
  }else if(token.type==='checkbox'){
   const check=el('input');
   check.type='checkbox';check.checked=token.checked;check.disabled=true;
   parent.append(check,' ');
  }else if(token.type==='link'||token.type==='image')parent.append(link(token.text,token.href));
  else if(token.type==='codespan')parent.append(el('code','',token.text));
  else if(['paragraph','heading','blockquote','em','strong','del'].includes(token.type)){
   const tag=token.type==='heading'?'h'+token.depth:token.type==='paragraph'?'p':token.type;
   const wrap=el(tag);renderTokens(wrap,token.tokens);parent.append(wrap);
  }else if(token.type==='br'||token.type==='html'&&/^<br\s*\/?>$/i.test(token.raw))parent.append(el('br'));
  else if(token.tokens)renderTokens(parent,token.tokens);
  else parent.append(token.text??token.raw);
 }
}
function markdownTable(token){
 const table=el('table');
 // marked уже разобрал экранированные разделители и выравнивание.
 // В ячейках используем те же безопасные ссылки и разметку, что в абзацах.
 function row(section,cells){
  const tr=section.insertRow();
  for(const cell of cells){
   const node=el(cell.header?'th':'td');
   if(cell.header)node.scope='col';
   if(cell.align)node.style.textAlign=cell.align;
   renderTokens(node,cell.tokens);
   tr.append(node);
  }
 }
 row(table.createTHead(),token.header);
 const body=table.createTBody();
 for(const cells of token.rows)row(body,cells);
 return wrapMarkdownTable(table);
}
function prose(text){
 const body=el('div','ac-text');
 if(!text)return body;
 if(text.length>128*1024){body.textContent=text;return body;}
 try{renderTokens(body,marked.lexer(text,{gfm:true}));}
 catch{body.textContent=text;}
 return body;
}

const labels={dispatched:t('Задание передано'),pending:t('Ожидание'),pendingInit:t('Запуск'),running:t('В работе'),in_progress:t('В работе'),started:t('В работе'),inProgress:t('В работе'),completed:t('Готово'),interrupted:t('Прервано'),declined:t('Отклонено'),failed:t('Ошибка'),errored:t('Ошибка'),notFound:t('Недоступен'),shutdown:t('Завершён'),limited:t('Лимит')};
const inProgress=op=>['pendingInit','pending','inProgress','in_progress','running','started'].includes(op.state)||!op.state;
const failedOperation=op=>['errored','failed','notFound','declined'].includes(op.state)||!!op.exitCode;
function state(op,finished){
 const running=inProgress(op);
 const failed=failedOperation(op);
 const title=finished&&running?t('Итог не передан'):labels[op.state]||t('В работе');
 const badge=el('span','ac-state '+(failed?'error':running&&!finished?'running':op.state==='completed'?'done':''));
 badge.dataset.hint=title;
 badge.setAttribute('aria-label',title);
 if(badge.classList.contains('done'))badge.append(icon('check'));
 else if(failed)badge.textContent='!';
 else if(!running||finished)badge.textContent='·';
 return badge;
}

function disclosure(op,key,build){
 const row=el('details','ac-detail'),summary=el('summary'),body=el('div','ac-body');
 row.append(summary,body);
 const load=()=>{if(!body.childNodes.length)build(body);};
 row.open=!!op.open?.has(key);
 if(row.open)load();
 row.ontoggle=()=>{
  op.open??=new Set();
  if(row.open){op.open.add(key);load();}else op.open.delete(key);
 };
 return row;
}

function patchPreview(rows,empty){
 const pre=el('pre');
 if(rows.length&&rows.length<=1200)paintPatch(pre,rows);
 else if(rows.length)pre.textContent=rows.map(r=>r.line).join('\n');
 else pre.textContent=empty;
 return pre;
}

function changeSummary(item,files){
 const box=el('section','ac-summary'),header=el('div','ac-summary-head');
 const dispatched=item.backgroundTools&&[...item.ops?.values()||[]].some(op=>op.state==='dispatched');
 const status=item.outcome||(dispatched?'dispatched':'completed');
 header.append(state({state:status},true),el('span','',labels[status]));
 const list=el('div','ac-summary-list');
 list.append(el('strong','',t('Изменённые файлы · {0}',files.length.toLocaleString(locale))));
 if(item.ops.get(null)||item.ops.has('stroka:limit'))list.append(el('div','ac-result',t('Показана часть операций')));
 const names=new Set(),duplicates=new Set();
 for(const {name} of files){
  if(names.has(name))duplicates.add(name);
  names.add(name);
 }
 const limit=5;
 function show(file){
  const entry=el('div','ac-body'),button=el('button','ac-change');
  entry.append(button);
  button.dataset.hint=file.path;
  button.append(el('span','ac-name',duplicates.has(file.name)?file.path:file.name));
  if(!file.rows.length){
   button.disabled=true;
   button.append(el('span','',file.missing?t('Нет патча'):t('Нет изменений строк')));
  }else{
   button.append(el('span','ac-added','+'+file.added),el('span','ac-removed','−'+file.deleted));
   if(file.missing)button.append(el('span','',t('Частично')));
   function expand(open){
    file.open=open;
    button.setAttribute('aria-expanded',String(open));
    if(open)entry.append(patchPreview(file.rows));
    else entry.querySelector('pre')?.remove();
   }
   button.onclick=()=>expand(!file.open);
   expand(!!file.open);
  }
  return entry;
 }
 for(const file of files.slice(0,limit))list.append(show(file));
 if(files.length>limit){
  const more=el('button','ac-more');
  const extra=el('div');list.append(extra);
  function expand(all){
   item.showAll=all;
   if(all)for(const file of files.slice(limit))extra.append(show(file));
   else extra.replaceChildren();
   more.textContent=all?t('Показать первые 5'):t('Показать ещё {0}',(files.length-limit).toLocaleString(locale));
   more.setAttribute('aria-expanded',String(all));
  }
  list.append(more);
  more.onclick=()=>expand(!item.showAll);
  expand(!!item.showAll);
 }
 const toggle=el('button','ac-fold');
 function fold(collapsed){
  item.collapsed=list.hidden=collapsed;
  toggle.setAttribute('aria-expanded',String(!collapsed));
  toggle.textContent=collapsed?t('Изменённые файлы · {0}',files.length.toLocaleString(locale))+' ⌄':t('Свернуть ⌃');
 }
 toggle.onclick=()=>fold(!list.hidden);
 fold(!!item.collapsed);
 box.append(header,list,toggle);
 return box;
}

function fileCard(op,file,finished){
 const rows=editRows(file);
 const row=disclosure(op,file.path,body=>{
  const bar=el('div','ac-bar');
  const path=el('button','ac-name ac-open-file',file.path);
  path.dataset.hint=t('Открыть файл · {0}',file.path);
  bar.append(path,copyButton(file.path));
  if(file.action!=='delete')bar.append(saveButton(file.path));
  body.append(bar);
  body.append(patchPreview(rows,file.action==='large'?t('Патч больше 128 КиБ'):file.action==='compare'?t('Изменённых строк нет'):t('Клиент не передал патч')));
 });
 row.classList.add('ac-file');
 const head=row.firstChild;
 head.dataset.hint=file.path;
 const kind=/\.(md|markdown)$/i.test(file.path)?'markdown':'edit';
 head.append(icon(kind,file.path),el('span','ac-name',file.path.split(/[\\/]/).pop()));
 const added=rows.filter(r=>r.kind==='added').length,deleted=rows.filter(r=>r.kind==='deleted').length;
 if(added||deleted)head.append(el('span','ac-added','+'+added),el('span','ac-removed','−'+deleted));
 head.append(state(op,finished));
 return row;
}
function preview(head,op,finished){
 if(finished||!head.querySelector('.ac-state.running'))return;
 // Вывод приходит порциями, при замене строки сохраняем фазу обоих индикаторов.
 head.style.setProperty('--ac-delay',-(performance.now()%1800)+'ms');
 if(op.kind!=='execute')return;
 // Ищем границу с конца, чтобы на каждом обновлении длинного вывода
 // не создавать массив всех строк ради двух последних.
 const output=(op.output||op.title||'').trimEnd();
 const last=output.lastIndexOf('\n');
 const start=last>0?output.lastIndexOf('\n',last-1)+1:0;
 const tail=output.slice(start).split(/\r?\n/);
 if(tail.length===1&&(!op.output||!tail[0]))return;
 const box=el('span','ac-tail');
 for(const line of tail)box.append(el('span','',line));
 head.append(box);
}
function toolCard(op,finished){
 const agent=op.kind==='subagent',command=op.kind==='execute';
 const title=agent?op.agent||t('Субагент'):op.title||t('Операция');
 const badge=state(op,finished);
 const row=disclosure(op,'body',body=>{
  if(!agent)body.append(snippet(title,command?'sh':'',command?t('Команда'):t('Действие'),command));
  else{
   body.append(el('div','ac-result',[title,op.model,badge.dataset.hint].filter(Boolean).join(' · ')));
   if(op.task||op.title)body.append(prose(op.task||op.title));
  }
  if(op.output)body.append(agent?prose(op.output):snippet(op.output,'',t('Вывод'),true));
  if(op.exitCode!=null)body.append(el('div','ac-result',t('Код завершения {0}',op.exitCode)));
 });
 const head=row.firstChild;
 const name=el('span','ac-name',title.replace(/^(\S*\/)?(ba|z)?sh\s+-[a-z]*c\s+['"]?/,'').replace(/\s+/g,' '));
 head.dataset.hint=title;
 head.append(icon(op.kind),name);
 if(agent){
  row.classList.add('ac-agent');
  head.append(el('span','ac-role',badge.dataset.hint));
  if(op.model||op.task||op.title)name.append(el('small','',[op.model,op.task||op.title].filter(Boolean).join(' · ')));
 }
 if(op.duration!=null)head.append(el('span','ac-duration',op.duration<1000?t('{0} мс',op.duration.toLocaleString(locale)):t('{0} с',(op.duration/1000).toLocaleString(locale,{minimumFractionDigits:1,maximumFractionDigits:1}))));
 head.append(badge);
 if(command)row.classList.add('ac-command');
 if(!agent)preview(head,op,finished);
 return row;
}

// ACP передаёт тип чтения либо имя инструмента. У команд оболочки
// используем только явный признак, полученный от Codex.
function completedRead(op){
 if(op.state!=='completed'||op.exitCode)return false;
 return op.kind==='read'||op.fileRead||
  ((!op.kind||op.kind==='tool'||op.kind==='other')&&/^read_?file(?:[:\s(]|$)/i.test(op.title));
}
function readSummary(reads){
 const row=disclosure(reads[0],'reads',body=>{
  const group=el('div','ac-group');
  for(const op of reads)group.append(toolCard(op,true));
  body.append(group);
 });
 row.classList.add('ac-reads');
 const head=row.firstChild;
 head.append(icon('read'),el('span','ac-name',t('Чтение файлов · {0}',reads.length.toLocaleString(locale))));
 // Параллельные чтения перекрываются. Измеряем общий интервал,
 // не складывая длительности и не придумывая время для готовой истории.
 if(reads.every(op=>op.startedAt!=null)){
  const elapsed=Math.max(...reads.map(op=>op.endedAt))-Math.min(...reads.map(op=>op.startedAt));
  head.append(el('span','ac-duration',elapsed<1000?t('< 1 с'):t('{0} с',Math.round(elapsed/1000).toLocaleString(locale))));
 }
 head.append(state(reads[0],true));
 return row;
}

function cards(ops,finished){
 const rows=[];
 for(const op of ops){
  if(completedRead(op)){
   const last=rows.at(-1);
   if(last?.reads)last.reads.push(op);
   else rows.push({op,reads:[op]});
  }else rows.push({op});
 }
 function contents(){
  const group=el('div','ac-group');
  for(const {op,reads} of rows){
   if(reads?.length>1)group.append(readSummary(reads));
   else if(op.attachment||op.kind==='link'){
    const bar=el('div','ac-bar');
    bar.append(icon('read',op.title));
    if(op.attachment){
     const {name,format,content}=op.attachment;
     bar.append(el('span','ac-name',name),saveButton('',name,format,content));
    }else bar.append(link(op.title,op.output));
    group.append(bar);
   }else if(op.files?.length){
    for(const file of op.files)group.append(fileCard(op,file,finished));
   }else group.append(toolCard(op,finished));
  }
  return group;
 }
 if(rows.length<=4||ops.some(o=>o.files?.length||o.kind==='subagent'))return contents();
 const row=disclosure(ops[0],'group',body=>body.append(contents()));
 const latest=ops.at(-1);
 const current=ops.find(failedOperation)||(!finished&&ops.findLast(inProgress))||latest;
 row.firstChild.append(chatIcon('group',t('Операции')),el('span','ac-count',String(ops.length)),el('span','ac-name',current.title),state(current,finished));
 preview(row.firstChild,current,finished);
 return row;
}

export function recordOperation(item,event){
 if(!event.id)return;
 item.ops??=new Map();
 const previous=item.ops.get(event.id);
 // Состояние и результат одного вызова могут прийти в разных уведомлениях.
 if(previous){
  if(event.delta)previous.output=(previous.output||'')+event.delta;
  if(previous.kind==='subagent')event.kind='subagent';
  Object.assign(previous,event);
  previous.revision=(previous.revision||0)+1;
 }
 else if(item.ops.size<300)item.ops.set(event.id,{at:item.text.length,...event});
 else{
  if(item.ops.size===300)item.ops.set(null,{at:item.text.length,kind:'notice',title:t('Показаны первые 300 операций'),state:'limited'});
  return;
 }
 const op=item.ops.get(event.id);
 if(op.id==='stroka:limit'&&op.kind==='notice')op.title=t('Достигнут лимит данных операций. Дальше показан только ответ.');
 if(inProgress(op))op.startedAt??=performance.now();
 else if(completedRead(op)){
  op.endedAt??=performance.now();
  if(op.duration!=null)op.startedAt=op.endedAt-op.duration;
 }
}

// Участки до следующего события уже не меняются. Переиспользуем их вместе
// с раскрытыми командами и выделением при обновлении соседних операций.
// Сам DOM в истории не храним. Закрытая панель освобождает узлы и лексеры.
const rendered=new WeakMap();
export function renderResponse(body,item,bubble){
 const old=rendered.get(body)||[],parts=[];
 let at=0,group=[];
 function place(key,build){
  const prev=old[parts.length];
  const node=prev?.key===key?prev.node:build();
  const nodeAt=body.children[parts.length];
  if(nodeAt!==node){
   if(nodeAt)nodeAt.replaceWith(node);else body.append(node);
  }
  parts.push({key,node});
 }
 function text(end){
  const value=item.text.slice(at,end);
  place('text:'+value,()=>prose(value));
  at=end;
 }
 function flush(){
  if(!group.length)return;
  const key=JSON.stringify([item.finished,...group.map(o=>[o.id,o.revision])]);
  place(key,()=>cards(group,item.finished));
  group=[];
 }
 // Уточнения разделяют только отображение текста и групп команд.
 // Ход остаётся единым, поздние части вывода попадают в исходную карточку.
 let shown=0,index=0;
 function notes(){
  while(item.notes?.[index]?.after<=shown){
   const note=item.notes[index++];
   flush();
   if(note.at>at)text(note.at);
   place(note,()=>bubble(note));
  }
 }
 for(const op of item.ops?.values()||[]){
  notes();
  shown++;
  if(op.at>at){flush();text(op.at);}
  const separate=op.attachment||op.kind==='link'||op.files?.length||op.kind==='subagent'||op.kind==='notice';
  if(separate)flush();
  group.push(op);
  if(separate)flush();
 }
 notes();
 flush();
 text(item.text.length);
 if(item.finished&&item.ops){
  const files=item.changes??=changedFiles(item);
  if(files.length)place(item.backgroundTools?files:'summary',()=>changeSummary(item,files));
 }
 while(body.children.length>parts.length)body.lastElementChild.remove();
 rendered.set(body,parts);
}
