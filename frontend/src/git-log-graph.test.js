import {test} from 'node:test';
import assert from 'node:assert/strict';
import {graphRows} from './git-log-graph.js';

test('граф коммитов разветвляется на merge и сходится у общего предка',()=>{
 const list=[{hash:'m',parents:['a','b']},{hash:'b',parents:['c']},{hash:'a',parents:['c']},{hash:'c'}];
 const rows=graphRows(list);
 assert.deepEqual(rows.map(row=>row.column),[0,1,0,1]);
 assert.deepEqual(rows.map(row=>row.links),[[0,1],[1],[1],[]]);
 assert.deepEqual(rows[1].lines,[true,true]);
 assert.ok(graphRows(list,true).every(row=>row.links.length===0&&row.column===0));
});
