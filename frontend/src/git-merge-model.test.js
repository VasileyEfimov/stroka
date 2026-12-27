import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mergeModel} from './git-merge-model.js';

const example={
 base:'one\nanchor\nold\nanchor2\nfive\n',
 left:'left\nmore\nanchor\nmine\nanchor2\nfive\n',
 right:'one\nanchor\ntheirs\nanchor2\n',
};

test('Массовый выбор сохраняет конфликт в центре и правки пользователя между блоками',()=>{
 const m=mergeModel(example);
 assert.deepEqual(m.blocks.map(b=>b.side),['left','conflict','right']);
 assert.equal(m.state.text,example.base);
 m.edit(example.base.replace('anchor','anchor!'),11);
 m.apply('left');
 assert.equal(m.state.text,'left\nmore\nanchor!\nold\nanchor2\nfive\n');
 m.apply('right');
 assert.equal(m.state.text,'left\nmore\nanchor!\nold\nanchor2\n');
 assert.equal(m.state.ranges[1].choice,'');
 m.apply('both');
 m.apply('right',1);
 assert.equal(m.state.text,'left\nmore\nanchor!\ntheirs\nanchor2\n');
 m.undo();m.apply('both',1);
 assert.equal(m.state.text,'left\nmore\nanchor!\nmine\ntheirs\nanchor2\n');
 assert.equal(m.canRedo,false);
});

test('Конфликт и независимая замена вручную, история и смещение последующих блоков',()=>{
 const m=mergeModel(example);
 m.edit(m.state.text.replace('one','my\nversion').replace('old','changed'));
 m.apply('both');
 assert.equal(m.state.text,'my\nversion\nanchor\nchanged\nanchor2\n');
 assert.deepEqual(m.state.ranges.map(r=>!!r.edited),[true,true,false]);
 m.apply('keep',0);m.apply('keep',1);
 assert.equal(m.state.text,'my\nversion\nanchor\nchanged\nanchor2\n');
 for(let i=0;i<4;i++)m.undo();
 assert.equal(m.state.text,example.base);assert.equal(m.dirty,false);
 m.redo();assert.equal(m.state.text,'my\nversion\nanchor\nchanged\nanchor2\nfive\n');
});

test('Совпавшие изменения включаются один раз, соседние правки и вставки в одну позицию требуют выбора',()=>{
 const m=mergeModel({base:'0\n1\n2\n3\n',left:'c\n1\nL\n3\n',right:'c\n1\n2\nR\n'});
 assert.deepEqual(m.blocks.map(b=>b.side),['conflict']);
 m.apply('both');assert.equal(m.state.text,'c\n1\n2\n3\n');
 m.apply('left',0);assert.equal(m.state.text,'c\n1\nL\n3\n');
 const insert=mergeModel({base:'a\nb',left:'a\nleft\nb',right:'a\nright\nb'});
 insert.apply('both');assert.equal(insert.state.text,'a\nb');
 insert.apply('right',0);assert.equal(insert.state.text,'a\nright\nb');
});

test('CRLF, пустой результат и удаление пути отличаются',()=>{
 const m=mergeModel({base:null,left:'a\r\n',right:'b'});
 m.apply('left',0);assert.deepEqual(m.result,{result:'a\r\n'});
 m.undo();m.apply('right',0);assert.deepEqual(m.result,{result:'b'});
 const missing=mergeModel({base:'a\n',left:null,right:'changed\n'});
 assert.equal(missing.blocks[0].side,'conflict');
 missing.apply('left',0);assert.deepEqual(missing.result,{remove:true});
 missing.undo();missing.edit('');missing.apply('keep',0);assert.deepEqual(missing.result,{result:''});
});

test('Переход к рабочей копии можно отменить, массовые кнопки её не меняют',()=>{
 const m=mergeModel({...example,disk:'моё решение'});
 m.useDisk();m.apply('both');
 assert.equal(m.state.text,'моё решение');assert.equal(m.state.ranges.length,0);
 m.undo();assert.equal(m.state.text,example.base);
});

test('До открытия могли исправить часть файла, в том числе рядом с маркерами diff3',()=>{
 const disk='left\nmore\nanchor\n<<<<<<< HEAD\nmine\n||||||| parent\nold\n=======\ntheirs\n>>>>>>> other\nanchor2\n';
 assert.equal(mergeModel({...example,disk}).diskEdited,false);
 assert.equal(mergeModel({...example,disk:disk.replace('anchor','моё')}).diskEdited,true);
 assert.equal(mergeModel({...example,disk:disk.replace('mine','исправление')}).diskEdited,true);
});
