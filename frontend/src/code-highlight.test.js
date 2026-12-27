import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {codeLanguage,detect,highlightCode} from './code-highlight.js';

const document=new JSDOM('').window.document;
function render(path,text){
 const html=highlightCode(text,path);
 assert.equal(typeof html,'string',path);
 const code=document.createElement('code');
 code.innerHTML=html;
 assert.equal(code.textContent,text,path);
 for(const child of code.querySelectorAll('*')){
  assert.equal(child.tagName,'SPAN',path);
  assert.deepEqual(child.getAttributeNames(),['class'],path);
  assert.match(child.className,/^tok-[\w -]+$/,path);
 }
 return code;
}

test('исходники и конфигурации получают токены своей грамматики',()=>{
 const languages=new Set();
 for(const [path,label,source,kind] of [
  ['main.go','Go','package main\nfunc main() {}','keyword'],
  ['src/lib.rs','Rust','pub fn main() {}','keyword'],
  ['папка/Файл.PY','Python','def f(x): return x','keyword'],
  ['main.JS','JavaScript','const x = 1','keyword'],
  ['app.jsx','JSX','const X = <div>Hello</div>','typeName'],
  ['src/main.ts','TypeScript','export interface A { title: string }','keyword'],
  ['main.TSX','TSX','const X = <span>{name}</span>','typeName'],
  ['A.java','Java','public class A {}','keyword'],
  ['A.kt','Kotlin','fun main() {}','keyword'],
  ['x.c','C','int main() { return 7; }','keyword'],
  ['x.hpp','C++','class A {};','keyword'],
  ['x.cs','C#','public class A {}','keyword'],
  ['x.swift','Swift','let name = "Строка"','keyword'],
  ['x.rb','Ruby','def foo; end','keyword'],
  ['app.php','PHP','<?php echo 42; ?>','keyword'],
  ['list.sql','SQL','select * from users;','keyword'],
  ['page.html','HTML','<script>const x = 1;</script>','typeName'],
  ['screen.css','CSS','.item { color: red }','propertyName'],
  ['script.bsl','1С','Если Условие Тогда КонецЕсли;','keyword'],
  ['deploy.ps1','PowerShell','Write-Host "Строка"','variableName2'],
  ['src\\Dockerfile.local','Dockerfile','FROM alpine\nRUN echo ok','keyword'],
  ['docker-compose.prod.yml','Docker Compose','services:\n  app:\n    image: test','propertyName'],
  ['compose.yaml','Docker Compose','services: {}','propertyName'],
  ['settings.YML','YAML','enabled: true','propertyName'],
  ['package.json','JSON','{"scripts":{}}','propertyName'],
  ['code.jsonc','JSONC','{// комментарий\n "value":1}','comment'],
  ['pom.xml','XML','<project name="проект"/>','propertyName'],
  ['config.toml','TOML','[app]\nkey = "value"','heading'],
  ['config.ini','INI','[Main]\nport = 80','propertyName'],
  ['settings.conf','INI','threads=4','number'],
  ['.env.prod','.env','API_KEY=example','propertyName'],
  ['.npmrc','INI','registry=https://example.test/','propertyName'],
  ['nginx.conf','Nginx','server { listen 80; }','propertyName'],
  ['/etc/nginx/sites-enabled/test','Nginx','location / {}','heading'],
  ['.bashrc','Bash','echo "$HOME"','variableName2'],
  ['Makefile','Makefile','build:\n\techo ok\n','heading'],
  ['go.mod','go.mod','module example.com\ngo 1.25','keyword'],
  ['.gitignore','Ignore','*.log\n!ok.log','operator'],
  ['lib.scala','Scala','object Demo { val x = 1 }','keyword'],
  ['Jenkinsfile','Groovy','def build() {}','keyword'],
  ['build.gradle','Gradle','dependencies { implementation "a:b" }','keyword'],
  ['demo.clj','Clojure','(defn answer [] 42)','keyword'],
  ['app.fs','F#','let f x = x + 1','keyword'],
  ['app.vb','Visual Basic .NET','Public Sub Main()','keyword'],
  ['app.m','Objective-C','@interface Item : NSObject','keyword'],
  ['app.dart','Dart','void main() {}','keyword'],
  ['app.pas','Pascal','PROGRAM demo; begin end.','keyword'],
  ['app.asm','x86 Assembly','MOV eax, 42','keyword'],
  ['app.wat','WebAssembly','(module (func))','keyword'],
  ['app.phtml','PHP','<div><?php echo 42; ?></div>','keyword'],
  ['app.pl','Perl','my $name = "ok";','keyword'],
  ['app.lua','Lua','local a = true','keyword'],
  ['app.ex','Elixir','defmodule Hello do\nend','keyword'],
  ['app.erl','Erlang','-module(hello).','meta'],
  ['app.hs','Haskell','module Main where','keyword'],
  ['app.ml','OCaml','let rec f a = a','keyword'],
  ['app.R','R','x <- function(a) a','keyword'],
  ['app.jl','Julia','function answer()\nend','keyword'],
  ['run.cmd','Batch','@ECHO OFF','keyword'],
  ['app.awk','AWK','BEGIN { print $1 }','keyword'],
  ['.vimrc','Vim Script','set number','keyword'],
  ['schema.psql','PostgreSQL','create extension if not exists hstore;','keyword'],
  ['screen.less','Less','@tone: #00f;','variableName2'],
  ['screen.scss','SCSS','.item { color: $tone; }','propertyName'],
  ['app.graphql','GraphQL','query User { name }','keyword'],
  ['message.proto','Protocol Buffers','message User { string name = 1; }','keyword'],
  ['app.properties','Properties','app.host=localhost','propertyName'],
  ['httpd.conf','Apache','Listen 443','propertyName'],
  ['CMakeLists.txt','CMake','add_executable(demo main.cpp)','keyword'],
  ['shell.nix','Nix','let a = 1; in a','keyword'],
  ['fix.diff','Diff','@@ -1 +1 @@\n-old\n+new','inserted'],
  ['paper.tex','LaTeX','\\section{Введение}','keyword'],
  ['page.vue','Vue','<script lang="ts">interface User {}</script>','keyword'],
  ['page.svelte','Svelte','<style>.row { color: red }</style>','propertyName'],
  ['main.tf','HCL','resource "test" "id" { enabled = true }','propertyName'],
 ]){
  assert.equal(codeLanguage(path,source),label,path);
  languages.add(detect(path,source).language);
  assert.ok(render(path,source).querySelector('.tok-'+kind),path);
 }
 assert.equal(languages.size,67);
});

test('выбор по имени и явному интерпретатору без угадывания по тексту',()=>{
 for(const [path,source,label] of [
  ['tool','#!/usr/bin/env python3.12\nprint(42)','Python'],
  ['tool','#!/usr/bin/env -S node --flag\nconst a=1','JavaScript'],
  ['run','#!/bin/bash -e\necho yes','Bash'],
  ['run','#!/usr/bin/env sh\necho yes','Bash'],
  ['run.lua','#!/usr/bin/env python3','Lua'],
  ['C:\\work\\nginx\\conf.d\\Main.CONF','','Nginx'],
  ['CMakeLists.txt','','CMake'],['Jenkinsfile','','Groovy'],['.zshrc','','Bash'],
  ['image.svg','<svg/>','XML'],['tmp.stroka','{}','JSON'],['go.work','','go.work'],['.github/workflows/build.yml','','YAML'],
 ]){
  assert.equal(codeLanguage(path,source),label,path);
  render(path,source);
 }
 for(const path of ['notes.txt','README','test.js.bak','dir.py/file','file.constructor','file.__proto__','notes.md','file.puml']){
  const text='const s = "<img>";\n#!/bin/bash';
  assert.equal(codeLanguage(path,text),'',path);
  assert.equal(highlightCode(text,path),null,path);
 }
 assert.equal(codeLanguage('test','#!/usr/bin/env python-not-an-interpreter'),'');
});

test('текст и переносы сохраняются, разметка и вложенные языки остаются текстом',()=>{
 for(const source of [
  '', '\tПривет 👋 e\u0301\r\n\t\r\n', 'x\ry\nz', 'const a = "незавершённый ввод',
  '<script>alert(1)</script><img src="https://example.test/" onerror="f()"><style>a{color:red}</style>',
  '<span class="tok-string">(&lt; &amp; &#13;)</span>\n\'"></code>',
 ])for(const path of ['index.html','x.js','x.py','.env','input.yml','input.jsonc','main.go'])render(path,source);
});

test('дорогая подсветка отключается, тип файла и следующие запросы сохраняются',()=>{
 const path='file.js';
 for(const text of ['a\0b','x\n'.repeat(4096),'x '.repeat(1025),'x'.repeat(513),
  ('x '.repeat(32)+'\n').repeat(1024),('1, '.repeat(200)+'\n').repeat(80)]){
  assert.equal(codeLanguage(path,text),'JavaScript');
  assert.equal(highlightCode(text,path),null);
 }
 assert.ok(render(path,'const ok = true').querySelector('.tok-keyword'));
});

test('Java сохраняет цвет после длинного литерала, большой шапки и множества строк',()=>{
 for(const data of ['A'.repeat(513),'A'.repeat(2200),'/*'+'строка\n'.repeat(12000)+'*/']){
  const src='package demo;\r\n@Service\npublic class Example { String s = "<img onerror=x>&";\n'+
   (data.startsWith('/')?data:'String value = "'+data+'";')+'\n// метод\npublic int get() { return 42; } }';
  const code=render('Example.JAVA',src);
  for(const name of ['keyword','meta','string','comment','number','typeName'])assert.ok(code.querySelector('.tok-'+name),name);
  assert.equal(code.querySelector('.tok-number').textContent,'42');
 }
 assert.equal(highlightCode('a\0b','A.java'),null);
});

test('YAML сохраняет ключи и значения при длинных секретах, кириллице и больших файлах',()=>{
 for(const [path,value] of [['app.yaml','x'.repeat(513)],['compose.prod.yml','x'.repeat(90000)],['.gitlab-ci.YML','тест'],['.env.dev.yaml','срочно']]){
  const source='---\r\nсервис:\n  - name: "web #1" # заголовок\n    password: '+value+
   '\n    port: 8080\n    enabled: true\n    command: |\n      echo "<img src=x>"\n    url: https://example.com/a#b\n';
  const code=render(path,source);
  assert.deepEqual([...code.querySelectorAll('.tok-propertyName')].map(e=>e.textContent),
   ['сервис','name','password','port','enabled','command','url']);
  for(const name of ['string','meta','bool','number','comment','punctuation'])assert.ok(code.querySelector('.tok-'+name),name);
  assert.equal(code.querySelector('.tok-comment').textContent,'# заголовок');
 }
 for(const source of ['secret: '+'A'.repeat(600)+'\nready: true','secret: |\n'+'  x\n'.repeat(4100)+'color: red']){
  const code=render('app.yaml',source);
  assert.equal(code.querySelectorAll('.tok-propertyName').length,2);
 }
 assert.equal(highlightCode('a\0b','app.yml'),null);
});

test('JSON, JSONC и JSON Lines раскрашиваются после длинных значений и до окончания ввода',()=>{
 for(const [path,start] of [['app.json',''],['.env.dev.JSON',''],['app.jsonc','// test\r\n'],['logs.jsonl','{"x":0}\n']]){
  const source=start+'{"value":"'+('x'.repeat(70000))+'","привет":"<b>\\"","n":-2.1e+3,"go":true,"x":null,"nested":{"a":[42,"unfinished';
  const code=render(path,source);
  assert.equal(code.querySelectorAll('.tok-propertyName').length,path==='logs.jsonl'?8:7);
  for(const name of ['string','number','bool'])assert.ok(code.querySelector('.tok-'+name),name);
  if(path.endsWith('jsonc'))assert.equal(code.querySelector('.tok-comment').textContent,'// test');
  assert.match(code.lastElementChild.textContent,/unfinished/);
 }
 assert.equal(highlightCode('a\0b','input.json'),null);
});
