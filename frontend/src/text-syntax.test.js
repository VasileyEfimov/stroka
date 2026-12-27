import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createParser} from '@stroka/editor/parser';

test('Языки обработчика редактора возвращают диапазоны исходника вместо HTML',()=>{
 for(const [language,source] of [
  ['java','public class Demo {}'],['yaml','код: 123'],['json','{"a":1}'],['xml','<row a="1"/>'],
  ['go','package main\nfunc main() {}'],['sql','select * from docs'],['python','def show(): pass'],
 ]){
  const spans=createParser()({language,source,from:0,to:source.length});
  assert.ok(spans.length,language);
  for(const [from,to,classes] of spans){
   assert.ok(from>=0&&to<=source.length&&from<to,language);
   assert.match(classes,/^tok-/);
  }
 }
});

test('После вставки перед спецсимволами и эмодзи смещения грамматики совпадают с UTF-16',()=>{
 const parse=createParser(),source='const sample = "<&>🐑"; let value = 42;';
 const job={language:'javascript',source,from:0,to:source.length};
 const spans=parse(job);
 const last=spans.find(([, , cls])=>cls==='tok-number');
 assert.equal(source.slice(last[0],last[1]),'42');
 const edit={from:0,to:0,text:'// заголовок\n'};
 const next=edit.text+source;
 const changed=parse({language:job.language,edit,from:0,to:next.length});
 assert.deepEqual(changed,createParser()({...job,source:next,to:next.length}));
});
