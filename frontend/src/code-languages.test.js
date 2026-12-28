import {test} from 'node:test';
import assert from 'node:assert/strict';
import {analysisLanguage,analysisLanguages} from './code-languages.js';
import {detect} from './code-highlight.js';

test('навигация по коду — все расширения индексатора распознаются редактором',()=>{
 const names='go java js cjs mjs jsx ts mts cts tsx py pyi pyw rs c h cpp cxx cc hpp hxx hh cs kt kts php rb html htm css sql sh bash lua swift dart';
 for(const ext of names.split(' ')){
  const file='app.dir/test.'+ext.toUpperCase();
  assert.ok(analysisLanguage(file),file);
  assert.ok(analysisLanguages.includes(detect(file,'').label),file);
 }
 for(const file of ['notes.md','foo.pyc','a.ts.map','app.py/foo','a.csx','lib.json','go','']){
  assert.equal(analysisLanguage(file),undefined,file);
 }
 for(const names of ['js cjs mjs jsx ts mts cts tsx','html htm css','c h cpp cxx cc hpp hxx hh','py pyi pyw']){
  assert.equal(new Set(names.split(' ').map(ext=>analysisLanguage('test.'+ext).group)).size,1,names);
 }
});

test('стрелки интерфейса — учитываются маркеры конкретного языка',()=>{
 for(const [suffixes,marker] of [
  ['go java ts mts cts tsx cs kt kts','interface'],['php','INTERFACE'],['swift','protocol'],
  ['ts mts cts tsx cs kt kts php dart','abstract class'],['rs','trait'],['cc cpp cxx h hpp hh hxx','virtual'],
 ]){
  for(const ext of suffixes.split(' ')){
   const pattern=analysisLanguage('app.'+ext).marker;
   assert.ok(pattern.test(marker),ext);
   assert.ok(!pattern.test('protocols interfaces virtualized traits abstracted'),ext);
  }
 }
 for(const ext of ['c','js','jsx','py','rb','sql','sh','lua','html','css']){
  assert.ok(!analysisLanguage('test.'+ext).marker,ext);
 }
});
