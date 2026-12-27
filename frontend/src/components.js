import {t} from './i18n.js';
// Преобразования возвращают один диапазон замены: редактор применяет его нативно,
// чтобы одна команда панели оставалась одной операцией отмены.
export const componentGroups = [
 [t('Заголовки'), [['h1',t('Заголовок 1')],['h2',t('Заголовок 2')],['h3',t('Заголовок 3')],['h4',t('Заголовок 4')],['h5',t('Заголовок 5')],['h6',t('Заголовок 6')]]],
 [t('Текст'), [['bold',t('Жирный')],['italic',t('Курсив')],['strike',t('Зачёркнутый')],['code',t('Код в строке')],['quote',t('Цитата')]]],
 [t('Списки'), [['bullet',t('Маркированный')],['ordered',t('Нумерованный')],['check',t('Список задач')]]],
 [t('Таблицы'), [['table',t('Таблица')],['rowAbove',t('Строка выше')],['rowBelow',t('Строка ниже')]]],
 [t('Вставки'), [['link',t('Ссылка')],['image',t('Изображение')],['fence',t('Блок кода')],['rule',t('Разделитель')]]],
];
export function componentEdit(source, start, end, kind) {
 const selected = source.slice(start,end);
 const result = (text, from=0, to=text.length, a=start, b=end) => ({start:a,end:b,text,selectionStart:a+from,selectionEnd:a+to});
 const wrappers = {bold:'**',italic:'*',strike:'~~',code:'`'};
 if (wrappers[kind]) {
  let mark=wrappers[kind];
  if(kind==='code') mark='`'.repeat(Math.max(0,...(selected.match(/`+/g)||[]).map(x=>x.length))+1);
  if(source.slice(start-mark.length,start)===mark && source.slice(end,end+mark.length)===mark) return result(selected,0,selected.length,start-mark.length,end+mark.length);
  if(selected.startsWith(mark)&&selected.endsWith(mark)&&selected.length>2*mark.length) return result(selected.slice(mark.length,-mark.length));
  const text=selected||t('текст');
  const padding=kind==='code'&&(text.startsWith('`')||text.endsWith('`'))?' ':'';
  return result(mark+padding+text+padding+mark,mark.length+padding.length,mark.length+padding.length+text.length);
 }
 if(kind==='link'||kind==='image') {
  const label=selected||(kind==='link'?t('текст ссылки'):t('описание'));
  const prefix=kind==='image'?'!':'';
  const text=`${prefix}[${label}](https://example.com)`;
  const offset=prefix.length+label.length+3;
  return result(text,offset,text.length-1);
 }
 const a=start===0?0:source.lastIndexOf('\n',start-1)+1;
 // Выделение до начала следующей строки не захватывает эту строку.
 const last=end>start&&source[end-1]==='\n'?end-1:end;
 const next=source.indexOf('\n',last);
 const b=next===-1?source.length:next;
 const lines=source.slice(a,b).split('\n');
 if(/^h[1-6]$/.test(kind)) {
  const prefix='#'.repeat(Number(kind[1]))+' ';
  const remove=lines.every(line=>line.startsWith(prefix));
  return result(lines.map(line=>remove?line.slice(prefix.length):prefix+line.replace(/^ {0,3}#{1,6}(?:\s+|$)/,'')).join('\n'),undefined,undefined,a,b);
 }
 if(['quote','bullet','ordered','check'].includes(kind)) {
  const pattern={quote:/^> ?/,bullet:/^[-+*] /,ordered:/^\d+[.)] /,check:/^[-+*] \[[ xX]\] /}[kind];
  const remove=lines.every(line=>pattern.test(line));
  const text=lines.map((line,i)=>remove?line.replace(pattern,''):({quote:'> ',bullet:'- ',ordered:`${i+1}. `,check:'- [ ] '}[kind])+line.replace(kind==='quote'?/^> ?/:/^([-+*] (\[[ xX]\] )?|\d+[.)] )/,'')).join('\n');
  return result(text,0,text.length,a,b);
 }
 if(kind==='fence') {
  const body=source.slice(a,b)||t('код');
  const fence='`'.repeat(Math.max(2,...(body.match(/`+/g)||[]).map(x=>x.length))+1);
  return result(`${fence}\n${body}\n${fence}`,fence.length+1,fence.length+1+body.length,a,b);
 }
 const templates={table:`| ${t('Заголовок')} | ${t('Заголовок')} |
| --- | --- |
| ${t('Ячейка')} | ${t('Ячейка')} |`,rule:'---'};
 if(templates[kind]) {
  const prefix=source.slice(a,b)?'\n\n':'';
  return result(source.slice(a,b)+prefix+templates[kind]+'\n',source.slice(a,b).length+prefix.length,source.slice(a,b).length+prefix.length+templates[kind].length,a,b);
 }
 return null;
}
