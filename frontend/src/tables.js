// TSV из текстового буфера Excel: кавычки позволяют переносы и табуляцию
// внутри ячейки, двойная кавычка означает одну буквальную кавычку.
export function parseTSV(text) {
 text = text.replace(/\r\n?/g,'\n');
 const rows=[]; let row=[], cell='', quoted=false, closed=false;
 for(let i=0;i<text.length;i++) {
  const char=text[i];
  if(quoted) {
   if(char==='"') { if(text[i+1]==='"') {cell+='"';i++;} else {quoted=false;closed=true;} }
   else cell+=char;
  } else if(char==='"' && !cell && !closed) quoted=true;
  else if(char==='\t' || char==='\n') {
   row.push(cell);cell='';closed=false;
   if(char==='\n') {rows.push(row);row=[];}
  } else { if(closed) return null;cell+=char; }
 }
 if(quoted) return null;
 if(cell || row.length || !text.endsWith('\n')) {row.push(cell);rows.push(row);}
 return rows;
}
function safeCell(cell) {
 // Экранируем Markdown и HTML: формулы Excel остаются видимым текстом.
 return cell.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
  .replace(/\\/g,'\\\\').replace(/[|`*_~\[\]]/g,'\\$&').replace(/[:.@]/g,char=>`&#${char.charCodeAt(0)};`).replace(/\n/g,'<br>').replace(/\t/g,'    ');
}
export function clipboardTable(text) {
 if(!text.includes('\t')) return null;
 const rows=parseTSV(text);
 if(!rows?.length) return null;
 const width=rows.reduce((max,row)=>Math.max(max,row.length),0);
 if(width<2) return null;
 const line=row=>'| '+Array.from({length:width},(_,i)=>safeCell(row[i]||'')).join(' | ')+' |';
 return [line(rows[0]),line(Array(width).fill('---')),...rows.slice(1).map(line)].join('\n');
}
export function pasteEdit(source,start,end,text) {
 const table=clipboardTable(text);
 if(table===null) return {start,end,text,selectionStart:start+text.length,selectionEnd:start+text.length};
 const prefix=start && source[start-1]!=='\n'?'\n\n':'';
 const suffix=end<source.length && source[end]!=='\n'?'\n\n':'\n';
 const replacement=prefix+table+suffix;
 return {start,end,text:replacement,selectionStart:start+replacement.length,selectionEnd:start+replacement.length};
}
function cells(line) {
 // Только неэкранированные вертикальные черты разделяют ячейки.
 const parts=[];let cell='',slashes=0;
 for(const char of line.trim()) {
  if(char==='|' && slashes%2===0) {parts.push(cell.trim());cell='';}
  else cell+=char;
  slashes=char==='\\'?slashes+1:0;
 }
 parts.push(cell.trim());
 if(line.trim().startsWith('|')) parts.shift();
 if(line.trim().endsWith('|') && parts.at(-1)==='') parts.pop();
 return parts;
}
export function tableRowEdit(source,cursor,below) {
 const lines=source.split('\n');
 const row=source.slice(0,cursor).split('\n').length-1;
 // Исключаем блоки кода: пример таблицы внутри fence не является таблицей.
 let fence=null;
 const inCode=lines.map(line=>{
  const marker=line.match(/^ {0,3}(`{3,}|~{3,})/);
  if(marker) {
   if(!fence) fence=marker[1];
   else if(marker[1][0]===fence[0] && marker[1].length>=fence.length && /^ {0,3}(`+|~+)\s*$/.test(line)) fence=null;
   return true;
  }
  return !!fence || /^( {4}|\t)/.test(line);
 });
 for(let separator=1;separator<lines.length;separator++) {
  if(inCode[separator] || inCode[separator-1]) continue;
  const divider=cells(lines[separator]),header=cells(lines[separator-1]);
  if(!lines[separator].includes('|') || !divider.length || divider.length!==header.length || !divider.every(cell=>/^:?-{3,}:?$/.test(cell))) continue;
  let last=separator;
  while(last+1<lines.length && !inCode[last+1] && lines[last+1].includes('|') && lines[last+1].trim()) last++;
  if(row<separator-1 || row>last) continue;
  // Заголовок единственный; выше/ниже него вставляем первую строку данных.
  const target=row<=separator?separator+1:row+(below?1:0);
  const newRow='| '+Array(header.length).fill(' ').join(' | ')+' |';
  const offset=lines.slice(0,target).reduce((sum,line)=>sum+line.length+1,0);
  const atEnd=target===lines.length;
  const start=atEnd?source.length:offset;
  const text=atEnd?'\n'+newRow:newRow+'\n';
  const selection=start+(atEnd?1:0)+2;
  return {start,end:start,text,selectionStart:selection,selectionEnd:selection};
 }
 return null;
}
