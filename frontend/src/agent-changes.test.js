import {test} from 'node:test';
import assert from 'node:assert/strict';
import {changedFiles,editRows} from './agent-changes.js';

function summary(...edits){
 return changedFiles({ops:edits.map(edit=>({state:'completed',files:[{path:'a.md',...edit}]}))});
}

test('Сводка ACP сравнивает крайние версии, различает пути и пропуски',()=>{
 const files=summary({action:'compare',before:'A\r\n',after:'B\r\n'},
  {action:'large',path:'sub/a.md'},{action:'compare',before:'B\r\n',after:'A\r\nC\r\n'});
 assert.equal(files.length,2);
 assert.deepEqual(files[0].rows.map(r=>r.line),['+C']);
 assert.equal(files[0].added,1);
 assert.equal(files[0].deleted,0);
 assert.ok(files[1].missing);
 assert.ok(summary({action:'update'})[0].missing);
 const [created,removed]=summary({action:'add',patch:'new\n'},{action:'delete',path:'b',patch:'old'});
 assert.deepEqual(created.rows.map(r=>r.line),['+new']);
 assert.deepEqual(removed.rows.map(r=>r.line),['-old']);
});

test('Несколько патчей Codex — только изменённые строки, без заголовков и контекста',()=>{
 const [file]=summary({action:'update',patch:'--- a/a.md\n+++ b/a.md\n@@ -2,2 +2,3 @@\n a\n-b\n+B\n+c\n@@ -5 +6 @@\n-old\n+new\n'},
  {action:'update',patch:'@@ -3 +3 @@\n--- код\n+++ код\n\\ No newline at end of file\n'});
 assert.deepEqual(file.rows.map(r=>r.line),['-b','+B','+c','-old','+new','--- код','+++ код']);
 assert.equal(file.added,4);
 assert.equal(file.deleted,3);
 assert.deepEqual(editRows({action:'compare',before:'общая\n',after:'общая\n'}),[]);
});
