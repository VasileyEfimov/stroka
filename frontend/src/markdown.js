import {t} from './i18n.js';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { parentPath } from './navigation.js';

// В HTML остаётся локальный путь. Не добавляем file: и имена дисков
// в общий список разрешённых протоколов DOMPurify.
function localLink(token){
 if(token.type!=='link')return;
 token.href=token.href.replace(/^file:\/\/(?:localhost)?(?=\/(?!\/))/i,'')
  .replace(/^([a-z]:)(?=\/|\\|%5c)/i,'/$1');
}

// Очищаем результат разбора и убираем внешние ресурсы: открытие документа
// не должно запускать скрипты или отправлять запросы к серверам изображений.
export function renderMarkdown(text) {
 return DOMPurify.sanitize(marked.parse(text, { gfm: true, breaks: false, walkTokens: localLink }), {
  USE_PROFILES: { html: true }, FORBID_TAGS: ['img', 'style', 'iframe', 'form'],
  FORBID_ATTR: ['style', 'src', 'srcset', 'id', 'name'],
 });
}

// Широкая таблица прокручивается с клавиатуры внутри документа или ответа.
export function wrapMarkdownTable(table){
 const scroll=document.createElement('div');
 scroll.className='table-scroll';
 scroll.tabIndex=0;
 scroll.setAttribute('role','region');
 scroll.setAttribute('aria-label',t('Таблица Markdown'));
 table.replaceWith(scroll);
 scroll.append(table);
 return scroll;
}

// href берём из атрибута, поскольку свойство anchor.href разрешает
// относительный адрес от сервера Wails вместо каталога документа.
export function markdownLink(href,source,root){
 const raw=href.trim();
 if(!raw||/[\x00-\x1f\x7f]/.test(raw))throw Error(t('Некорректная ссылка.'));
 if(/^(?:https?:)?\/\/[^/\\]/i.test(raw)){
  const url=new URL(raw.startsWith('//')?'https:'+raw:raw);
  return {url:url.href};
 }
 if(/^[a-z][a-z\d+.-]*:|^[/\\]{2}/i.test(raw))throw Error(t('Этот тип ссылки не поддерживается.'));
 const hash=raw.indexOf('#');
 const fragment=hash<0?'':decodeURIComponent(raw.slice(hash+1));
 if(raw.startsWith('#'))return {fragment};
 const target=decodeURIComponent(raw.split(/[?#]/,1)[0]).replaceAll('\\','/');
 if(!/\.(md|markdown)$/i.test(target)||/[\x00-\x1f\x7f]|^\/\//.test(target))throw Error(t('Локальная ссылка должна вести на файл Markdown.'));
 const base=source?parentPath(source):root.replaceAll('\\','/');
 if(!base&&!target.startsWith('/'))throw Error(t('Для относительной ссылки сохраните документ или откройте пространство.'));
 // URL нормализует уровни . и .. без повторного декодирования символов
 // %, # и ? из настоящих имён файлов.
 const url=new URL('file:///');
 const windows=/^[a-z]:|^\/\//i.test(base);
 const local=target.replace(/\/{2,}/g,'/');
 const absolute=local.startsWith('/')?local:base.replace(/\/$/,'')+'/'+local;
 url.pathname=absolute.replaceAll('%','%25');
 let path=decodeURIComponent(url.pathname);
 if(windows){
  if(/^\/[a-z]:\//i.test(path))path=path.slice(1);
  else if(/^[a-z]:/i.test(base))path=base.slice(0,2)+path;
  path=path.replaceAll('/','\\');
 }
 return {path,fragment};
}

export function markdownHeading(preview,fragment){
 const wanted=fragment.trim().toLowerCase().replace(/\s+/g,'-');
 const used=new Map();
 for(const heading of preview.querySelectorAll('h1,h2,h3,h4,h5,h6')){
  const base=heading.textContent.trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}_\s-]/gu,'').replace(/\s+/g,'-');
  let name=base,n=used.get(base)||0;
  while(used.has(name))name=base+'-'+(++n);
  if(name===wanted||heading.id===fragment)return heading;
  used.set(base,n);used.set(name,0);
 }
}
