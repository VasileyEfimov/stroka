// Лексическая подсветка отделена от шаблонов и Go-движков. Она не исправляет текст
// и работает с незавершенным синтаксисом во время ввода. Вывод — только безопасные span.
const escape = text => text.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\r/g,'&#13;');
const types = new Set('actor participant database queue collections node component cloud package container service interface rectangle frame usecase class enum state entity'.split(' '));
const keywords = new Set('box title hide circle empty description as start stop end detach activate deactivate alt else opt loop group par ref note over left right of autonumber resume direction to top bottom if then endif fork again skinparam style strictuml defaultFontSize padding margin nodeSep rankSep componentStyle shadowing false include linetype ortho PK FK'.split(' '));
const tokens = /\/'[\s\S]*?(?:'\/|$)|'[^\r\n]*|"(?:\\.|[^"\\\r\n])*(?:"|(?=\r?\n)|$)|[@!][A-Za-z_][A-Za-z0-9_]*|#[A-Za-z0-9]+|(?:\|\||\|o|\}\||\}o)(?:--|\.\.)(?:\|\||o\||\|\{|o\{)|(?:<\|--|\*--|o--|\.\.\|>|<\.\.|-->>|->>|-->|->|--?x|<--?>|<<--|<<-|<--|<-|\.\.>|--)|==[^\r\n]*?==|\.\.\.(?:[^\r\n]*?\.\.\.)?|\[\*\]|\[[^\[\]\r\n]+\](?=[ \t]+as\b)|[\p{L}_][\p{L}\p{N}_]*|\d+|[{}();:]/gu;
export function highlightPlantUML(text) {
 let result='', position=0;
 // Новый экземпляр RegExp исключает общий lastIndex между вкладками/вызовами.
 for (const match of text.matchAll(new RegExp(tokens))) {
  const value=match[0]; let kind='';
  if(value.startsWith("/'") || value.startsWith("'"))kind='comment';
  else if(value.startsWith('"'))kind='string';
  else if(/^[@!]/.test(value))kind='keyword';
  else if(value.startsWith('#'))kind='color';
  else if(types.has(value))kind='type';
  else if(keywords.has(value))kind='keyword';
  else if(value.startsWith('==')||value.startsWith('...'))kind='section';
  else if(value.startsWith('[')&&value!=='[*]')kind='type';
  else if(/[<>-]/.test(value)||/^[|}].*\.\./.test(value))kind='arrow';
  else if(/^\d+$/.test(value))kind='number';
  else if(value==='[*]' || /^[{}();:]$/.test(value))kind='punctuation';
  result+=escape(text.slice(position,match.index));
  result+=kind?`<span class="puml-${kind}">${escape(value)}</span>`:escape(value);
  position=match.index+value.length;
 }
 return result+escape(text.slice(position));
}
