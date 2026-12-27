import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {decorateFile} from './tree-appearance.js';

test('иконки форматов изображений и обычного текста безопасны и различимы',()=>{
 const dom=new JSDOM('<div></div>');globalThis.document=dom.window.document;
 try {
  for(const [extension,kind,badge] of [['PNG','png','PNG'],['jpg','jpeg','JPG'],['jpeg','jpeg','JPG'],['gif','gif','GIF'],['webp','webp','WEBP'],['bmp','bmp','BMP'],['ico','ico','ICO'],['svg','svg','SVG']]) {
   const row=document.createElement('button');decorateFile(row,'рисунок.'+extension);
   assert.equal(row.querySelector('.file-icon').dataset.kind,kind);assert.equal(row.querySelector('text').textContent,badge);
  }
  for(const [filename,format,kind] of [['note.txt','','txt'],['config.json','','json'],['log.LOG','','txt'],['без расширения','text','txt'],['a.md','','md'],['a.puml','','puml'],['a.bin','','file'],['<img onerror="alert(1)">.png','','png']]) {
   const row=document.createElement('button');decorateFile(row,filename,format);assert.equal(row.querySelector('.file-icon').dataset.kind,kind);assert.equal(row.querySelectorAll('img,script').length,0);
  }
 }finally{dom.window.close();delete globalThis.document;}
});

test('различимые цветные значки исходников, настроек и офисных документов',()=>{
 const dom=new JSDOM('<div></div>');globalThis.document=dom.window.document;
 try{
  const variants=new Set();
  for(const [name,kind] of Object.entries({'Demo.JAVA':'java','a.go':'go','pom.xml':'xml','a.json':'json','a.yml':'yaml',
   'run.sh':'sh','schema.sql':'sql','a.py':'python','a.js':'js','a.ts':'ts','.env.prod':'config',
   'Dockerfile':'docker','.gitignore':'git','note.docx':'word','data.xls':'excel','slides.odp':'powerpoint','docs.pdf':'pdf','схема.DRAWIO':'drawio'})){
   const row=document.createElement('button');decorateFile(row,name,'text');
   assert.equal(row.firstChild.dataset.kind,kind);
   assert.match(row.innerHTML,/#[a-f0-9]{6}/i);assert.ok(!variants.has(row.innerHTML));variants.add(row.innerHTML);
  }
 }finally{dom.window.close();delete globalThis.document;}
});
