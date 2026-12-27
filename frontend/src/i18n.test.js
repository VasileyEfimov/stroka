import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync,readFileSync} from 'node:fs';
import {parseAst} from 'vite';
import {agentPhrases} from './agent-phrases.js';
import {languages,resolveLanguage} from './i18n.js';

test('код региона и кодировка не влияют на язык, незнакомая локаль даёт английский',()=>{
 assert.equal(Object.keys(languages).length,10);
 assert.equal(resolveLanguage('de','ru_RU'),'de');
 for(const [system,code] of [['fr_CA.UTF-8','fr'],['pt-BR','pt'],['zh-Hans','zh'],['ES:en','es'],['C','en'],['constructor','en'],[undefined,'en']]){
  assert.equal(resolveLanguage('auto',system),code);
 }
 for(const code of Object.keys(languages)){
  assert.equal(new Set(agentPhrases(code)).size,500,code);
 }
});

test('выбор в браузере сохраняется до следующего запуска, разметка экранируется',async ctx=>{
 const storage=new Map();
 globalThis.window={navigator:{language:'sv-SE'},document:{documentElement:{}},
  localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)}};
 ctx.after(()=>{delete globalThis.window;});
 const en=await import('./i18n.js?first');
 assert.equal(en.language,'en');
 assert.equal(en.htmlT('Закрыть {0}','<i>&"'),'Close &lt;i&gt;&amp;&quot;');
 assert.equal(en.tError(Error('ClickHouse отклонил запрос (HTTP 413)')),'ClickHouse rejected the query (HTTP 413)');
 assert.equal(en.tError('/home/Пример/Сохранить.md'),'/home/Пример/Сохранить.md');
 assert.equal(en.t('Файл пользователя {0}'),'Файл пользователя {0}');
 await en.saveLanguage('ru');
 assert.equal(en.preference,'ru');
 assert.equal(en.language,'en');
 const saved=await import('./i18n.js?second');
 assert.equal(saved.language,'ru');
 assert.equal(saved.t('Язык'),'Язык');
 await saved.saveLanguage('auto');
 window.navigator.language='fr-CA';
 const auto=await import('./i18n.js?auto');
 assert.equal(auto.language,'fr');
 assert.equal(auto.t('Язык'),'Langue');
});

test('приоритет языка нативного окна, ошибка записи не меняет отметку',async ctx=>{
 const calls=[];
 globalThis.window={navigator:{language:'fr-FR'},document:{documentElement:{}},go:{desktop:{Commands:{
  Language:async()=>'ja',LanguagePreference:async()=>'de',
  async SetLanguage(code){calls.push(code);throw Error('readonly');},
 }}}};
 ctx.after(()=>{delete globalThis.window;});
 const app=await import('./i18n.js?bridge');
 assert.equal(app.language,'ja');
 assert.equal(window.document.documentElement.lang,'ja');
 assert.equal(app.t('Язык'),'言語');
 await assert.rejects(app.saveLanguage('ru'),/readonly/);
 await assert.rejects(app.saveLanguage('../ru'));
 assert.equal(app.preference,'de');
 assert.deepEqual(calls,['ru']);
});

test('у каждой подписи t и htmlT есть перевод в резервном словаре',()=>{
 // Остальные словари Go сверяет с английским, включая подстановки.
 const base=new URL('./',import.meta.url);
 const dictionary=JSON.parse(readFileSync(new URL('../../internal/i18n/en.json',base),'utf8'));
 const missing=new Set();
 function visit(node){
  if(node.type==='CallExpression'&&['t','htmlT'].includes(node.callee.name)){
   const key=node.arguments[0]?.value;
   if(typeof key==='string'&&/[а-яё]/i.test(key)&&!Object.hasOwn(dictionary,key))missing.add(key);
  }
  for(const child of Object.values(node).flat()){
   if(child&&typeof child.type==='string')visit(child);
  }
 }
 for(const file of readdirSync(base,{recursive:true})){
  if(file.endsWith('.js')&&!file.endsWith('.test.js'))visit(parseAst(readFileSync(new URL(file,base),'utf8')));
 }
 assert.deepEqual([...missing],[]);
});
