import {test} from 'node:test';
import assert from 'node:assert/strict';
import {gitLines,lineDiff} from './git-lines.js';
import {contextRows,inlineChanges,revertLine} from './git-context.js';
import {patchRows,gitSyntax} from './git-preview.js';

test('соседи в подсказке выравниваются по двум версиям, вставка не занимает номер HEAD',()=>{
 const {changes}=lineDiff('a\nb\nc\nd\ne\nf\ng','a\nB\nNEW\nc\ne\nF\ng');
 const rows=contextRows(changes,4);
 assert.deepEqual(rows.slice(0,8).map(r=>[r.old,r.current,r.kind]),[
  [0,null,''],[1,1,'modified'],[null,null,'added'],[2,null,''],
  [3,null,'deleted'],[4,null,''],[5,5,'modified'],[6,null,''],
 ]);
 assert.equal(rows.find(r=>r.focus).old,3);
 assert.equal(contextRows(changes,2).find(r=>r.focus).kind,'added');
 assert.deepEqual(contextRows(changes,0),[]);
});

test('пустой файл, удаление в конце и очень большая вставка ограничены окном подсказки',()=>{
 const rows=(a,b,index)=>contextRows(lineDiff(a,b).changes,index);
 assert.equal(rows('a\nb\nc','a',0).find(r=>r.focus).old,1);
 assert.equal(rows('a','',0)[0].kind,'deleted');
 const added=rows('','\n'.repeat(50000),44000);
 assert.equal(added.length,9);assert.ok(added.every(r=>r.old===null));
 assert.equal(added[4].focus,true);
 assert.equal(rows('old\n'.repeat(50000)+'end','end',0).at(-1).moreDeleted,49995);
 assert.equal(rows('old\n'.repeat(5)+'end','end',0).at(-1).moreDeleted,0);
 assert.equal(rows('old\n'.repeat(9)+'value: 1','value: 2',0).at(-1).moreDeleted,undefined);
 const pair=rows('A\nB\nC\nD','A\nX\nD',1);
 assert.deepEqual(pair.slice(0,4).map(r=>r.kind),['','modified','deleted','']);
});

test('отмена строки сохраняет соседние замены, восстанавливает блок удаления и перевод строки',()=>{
 const revert=(base,text,i)=>{
  const original=gitLines(base);
  const edit=revertLine(base,text,original,lineDiff(base,text,original).changes,i);
  return edit?text.slice(0,edit.start)+edit.text+text.slice(edit.end):null;
 };
 assert.equal(revert('a\r\nb\r\nc','A\nB\nc',1),'A\nb\nc');
 assert.equal(revert('a\nb\nc','a\nB\nc',0),null);
 assert.equal(revert('a\nb\nc\nd','a\nd',1),'a\nb\nc\nd');
 assert.equal(revert('a\nb\nc','a',0),'a\nb\nc');
 assert.equal(revert('a\nb\nc\n','a\n',0),'a\nb\nc\n');
 assert.equal(revert('abc\n','',0),'abc\n');
 assert.equal(revert('a\nb','extra\na\nb',0),'a\nb');
 assert.equal(revert('a','a\nnew',1),'a');
 assert.equal(revert('a\n','a\nnew\n',1),'a\n');
 assert.equal(revert('','added\nmore\n',1),'added\n');
 assert.equal(revert('','added',0),'');
 assert.equal(revert('a\n','a',0),'a\n');
 assert.equal(revert('a','a\n',0),'a');
 const long='л'.repeat(5000);
 assert.equal(revert(long+'\nxyz','y\nabc',0),long+'\nabc');
});

test('изменённые фразы выделяются целиком, символы отличают добавление от удаления',()=>{
 const changed=(a,b)=>inlineChanges(a,b).filter(p=>p.kind).map(p=>[p.kind,p.text]);
 assert.deepEqual(changed('return getName(userId, "старая фраза");','return getNames(user, "новое слово");'),
  [['added','s'],['deleted','Id'],['modified','старая фраза']]);
 assert.deepEqual(changed('abc','acb'),[['modified','abc']]);
 assert.deepEqual(changed('let x=1','  let x=1;'),[['added','  '],['added',';']]);
 assert.deepEqual(changed('a🐑b','a🦊b'),[['modified','🐑']]);
 assert.deepEqual(changed('a','a'),[]);
 assert.deepEqual(changed('x'.repeat(2048),'a'.repeat(2048)),[['modified','x'.repeat(2048)]]);
});

test('метаданные Git отделены от кода, включая удалённый файл и combined diff',()=>{
 const text='diff --git a/a b/a\nindex 123..456\n--- a/старый файл.java\t\n+++ /dev/null\n@@ -1 +0,0 @@\n--- код\n'+
  'diff --cc data.json\n--- a/data.json\n+++ b/data.json\n@@@ -1 -1 +1 @@@\n +123\n--null\n  }';
 const rows=patchRows(text);
 assert.deepEqual(rows.map(r=>r.kind),['file','meta','old-file','new-file','hunk','deleted','file','old-file','new-file','hunk','added','deleted','context']);
 assert.equal(rows[5].path,'старый файл.java');
 assert.equal(rows[10].path,'data.json');
 assert.equal(rows[10].prefix,' +');
 assert.equal(rows[12].prefix,'  ');
 assert.equal(rows.map(r=>r.line).join('\n'),text);
 const renamed=patchRows('--- a/main.py\n+++ b/main.go\n@@ -1 +1 @@\n-print(1)\n+println(1)');
 assert.equal(renamed[3].path,'main.py');assert.equal(renamed[4].path,'main.go');
});

test('исторический путь выбирает язык версии, HTML остаётся текстом',()=>{
 assert.match(gitSyntax('public class A {}','a.java'),/tok-keyword/);
 assert.match(gitSyntax('key: true','a.yml'),/tok-propertyName/);
 assert.match(gitSyntax('@startuml','a.puml'),/puml-keyword/);
 const md=gitSyntax('# Заголовок\r\n<img src=x>','README.md');
 assert.match(md,/syntax-heading/);assert.match(md,/&#13;\n/);assert.doesNotMatch(md,/<img/);
 assert.equal(gitSyntax('<b>','a.txt'),null);
});

test('удаление перед парой правок и вставка между ними сохраняют соответствие строк',()=>{
 const original='    var config = new MailConfig();\n    var users = directory.getNames(userId);\n    String message = "Delivery failed";';
 const current='    var users = directory.getName(userIds);\n    String message = "Service unavailable";';
 const rows=contextRows(lineDiff(original,current).changes,0);
 assert.equal(rows[0].kind,'deleted');
 assert.equal(rows[1].focus,true);
 assert.deepEqual(rows.slice(1,3).map(r=>[r.old,r.current]),[[1,0],[2,1]]);
 const mix=lineDiff(current,original.split('\n').slice(1).join('\n    debug();\n'));
 assert.deepEqual(mix.marks,['modified','added','modified']);
 assert.deepEqual(contextRows(mix.changes,2).slice(0,3).map(r=>[r.old,r.current]),[[0,0],[null,null],[1,2]]);
});

test('наведение на 251-ю строку YAML сохраняет обе соседние правки',()=>{
 const original=Array.from({length:270},(_,i)=>'item_'+i+': default');
 const current=original.slice();
 current.splice(249,3,'item_249: old','item_250: other','item_251: extra');
 const {changes}=lineDiff(original.join('\n'),current.join('\n'));
 const rows=contextRows(changes,250);
 assert.deepEqual(rows.map(r=>r.old+1),[247,248,249,250,251,252,253,254,255]);
 assert.deepEqual(rows.filter(r=>r.kind).map(r=>[r.current+1,r.focus]),[[250,false],[251,true],[252,false]]);
});
