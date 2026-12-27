import {test} from 'node:test';
import assert from 'node:assert/strict';
import {lineChanges,lineDiff,originalLine} from './git-lines.js';

test('сравнение с HEAD сохраняет номера за вставкой, заменой и удалением',()=>{
 const changes=(a,b)=>Object.fromEntries(Object.entries(lineChanges(a,b)));
 assert.deepEqual(changes('a\nb\nc\nd\ne\nf','a\nx\nb\nC\nd\nf'),{1:'added',3:'modified',5:'deleted'});
 assert.deepEqual(changes('a\nb','x\ny\nb'),{0:'modified',1:'added'});
 assert.deepEqual(changes('x\ny','y'),{0:'deleted'});
 assert.deepEqual(changes('a\nb','a'),{0:'deleted'});
 assert.deepEqual(changes('last',''),{0:'deleted'});
 assert.deepEqual(changes('','a\n\nb\n'),{0:'added',1:'added',2:'added'});
 assert.deepEqual(changes('a\r\nb\r\n','a\nb\n'),{});
 assert.deepEqual(changes('a\nb','a\nb\n'),{1:'modified'});
 assert.deepEqual(changes(null,'x'),{});
 assert.deepEqual(changes('a\nb\nb\nc','a\nb\nb\nb\nc'),{3:'added'});
});
test('массовая замена сохраняет совпадающие фрагменты',()=>{
 const a='a\n'.repeat(1000),b='b\n'.repeat(1000);
 const marks=lineChanges(a+'same\n'+a,b+'same\n'+b);
 assert.equal(marks[0],'modified');assert.equal(marks[1000],undefined);assert.equal(marks[2000],'modified');
});

test('авторы следуют за строками HEAD при вставках, заменах и удалениях',()=>{
 const {changes}=lineDiff('a\r\nb\r\nc\r\nd\r\ne\r\nf','a\nx\nb\nC\nd\nf');
 assert.deepEqual([0,1,2,3,4,5].map(i=>originalLine(changes,i)),[0,null,1,null,3,5]);
 assert.deepEqual(changes.at(-1),{x:4,y:5,removed:1,added:0,at:5,row:5,gap:0});
 const tail=lineDiff('a\nb\nc','a').changes;
 assert.equal(tail[0].at,0);assert.equal(tail[0].x,1);assert.equal(originalLine(tail,0),0);
 assert.equal(originalLine(lineDiff('a\n','a').changes,0),null);
 assert.equal(originalLine(lineDiff('','new').changes,0),null);
 assert.equal(originalLine(lineDiff('a\nb','a\nb').changes,1),1);
});
