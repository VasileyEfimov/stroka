import {t} from '../i18n.js';
// Изменяем только простой SELECT с однозначным соответствием имён
// столбцам. Для JOIN, функций, комментариев и произвольных выражений
// оставляем пользователю полное управление текстом в редакторе.
export function simpleSelect(engine,sql){
 if(!['postgres','clickhouse'].includes(engine)||sql.length>65536)return;
 const ch=engine==='clickhouse';
 const lexer=ch?
  /\s+|"(?:[^"\\]|\\.|"")*"|'(?:[^'\\]|\\.|'')*'|[a-z_][\w$]*|-?\d+(?:\.\d+)?|<=|>=|<>|!=|[.=,;<>*]/iy:
  /\s+|"(?:[^"]|"")*"|E'(?:[^'\\]|\\.|'')*'|'(?:[^']|'')*'|[a-z_][\w$]*|-?\d+(?:\.\d+)?|<=|>=|<>|!=|[.=,;<>*]/iy;
 const tokens=[];
 let i=0;
 while(i<sql.length){
  const next=lexer.exec(sql);
  if(!next)return;
  i=lexer.lastIndex;
  if(next[0].trim())tokens.push({text:next[0],end:i});
 }
 i=0;
 const peek=()=>tokens[i]?.text||'';
 const take=word=>{
  if(peek().toUpperCase()!==word)return false;
  i++;
  return true;
 };
 function name(){
  const raw=peek();
  if(!/^[a-z_"]/i.test(raw))return;
  i++;
  if(!raw.startsWith('"'))return ch?raw:raw.toLowerCase();
  return raw.slice(1,-1).replace(ch?/""|\\./g:/""/g,s=>s[1]);
 }
 if(!take('SELECT'))return;
 if(!take('*')){
  do{if(!name())return;}while(take(','));
 }
 if(!take('FROM')||!name()||take('.')&&!name())return;
 const base=sql.slice(0,tokens[i-1].end);
 const filters=[];
 if(take('WHERE')){
  do{
   const begin=i,column=name();
   if(!column)return;
   let op=peek().toUpperCase(),value='';
   if(take('IS')){
    op=take('NOT')?'IS NOT NULL':'IS NULL';
    if(!take('NULL'))return;
   }else{
    if(!['=','!=','<>','<','>','<=','>=','LIKE'].includes(op))return;
    i++;
    const raw=peek();
    if(!/^(?:E?'|-?\d)|^(?:true|false)$/i.test(raw))return;
    const escape=ch||/^E'/i.test(raw);
    value=/^E?'/i.test(raw)?raw.slice(raw.indexOf("'")+1,-1).replace(escape?/''|\\./g:/''/g,s=>s[1]):raw;
    i++;
   }
   filters.push({column,op,value,sql:tokens.slice(begin,i).map(t=>t.text).join(' ')});
  }while(take('AND'));
 }
 let column,order;
 if(take('ORDER')){
  if(!take('BY')||!(column=name()))return;
  if(take('DESC'))order='DESC';
  else{take('ASC');order='ASC';}
 }
 const end=tokens[i-1].end;
 for(const op of ['LIMIT','OFFSET']){
  if(take(op)){
   if(!/^\d+$/.test(peek()))return;
   i++;
  }
 }
 take(';');
 if(i!==tokens.length)return;
 const suffix=sql.slice(end);
 const quote=s=>'"'+(ch?s.replaceAll('\\','\\\\'):s).replaceAll('"','""')+'"';
 function render(parts,by,direction){
  const where=parts.length?' WHERE '+parts.map(f=>f.sql).join(' AND '):'';
  const sort=direction?' ORDER BY '+quote(by)+' '+direction:'';
  return base+where+sort+suffix;
 }
 return {
  filters,column,order,
  sort(key){
   const direction=column!==key?'ASC':order==='ASC'?'DESC':'';
   return render(filters,key,direction);
  },
  filter(key,op,value,type){
   const parts=filters.filter(f=>f.column!==key);
   if(op){
    if(!['=','!=','<>','>','<','>=','<=','LIKE','IS NULL','IS NOT NULL'].includes(op))throw Error(t('Неизвестный оператор'));
    if(/[\0\r\n]/.test(value))throw Error(t('Введите значение в одну строку без нулевых байтов'));
    // Обратная косая черта в ClickHouse и E-литералах PostgreSQL
    // экранируется до удвоения кавычек, в том числе перед апострофом.
    const prefix=!ch&&value.includes('\\')?'E':'';
    const numeric=type==='number'&&!op.startsWith('IS ');
    if(numeric&&!/^-?\d+(?:\.\d+)?$/.test(value))throw Error(t('Введите число, используя точку для дробной части'));
    const literal=numeric?value:prefix+"'"+value.replaceAll('\\','\\\\').replaceAll("'","''")+"'";
    parts.push({sql:quote(key)+' '+op+(op.startsWith('IS ')?'':' '+literal)});
   }
   return render(parts,column,order);
  },
 };
}

// Сложные и неизвестные типы требуют разных правил сравнения.
export function scalarType(engine,type=''){
 if(engine==='postgres'){
  if(/^(?:char|text|varchar|bpchar|name)$/.test(type))return 'text';
  if(/^(?:int[248]|float[48]|numeric|oid)$/.test(type))return 'number';
  if(/^(?:date|time|timestamp|timestamptz|bool|uuid)$/.test(type))return 'scalar';
 }
 if(engine==='clickhouse'){
  while(/^(?:Nullable|LowCardinality)\(.+\)$/.test(type))type=type.slice(type.indexOf('(')+1,-1);
  if(/^(?:String|FixedString\(\d+\))$/.test(type))return 'text';
  if(/^(?:U?Int(?:8|16|32|64|128|256)|Float(?:32|64)|Decimal(?:\d+)?\(.+\))$/.test(type))return 'number';
  if(/^(?:Bool|UUID|Date(?:32)?|DateTime(?:64)?(?:\(.+\))?)$/.test(type))return 'scalar';
 }
}
