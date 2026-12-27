import { marked } from 'marked';

// Все строки источника экранируются до помещения в слой подсветки.
// Из Markdown создаются только span с фиксированными классами, без ссылок и ресурсов.
const escape = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r/g, '&#13;');
const paint = (kind, html) => `<span class="syntax-${kind}">${html}</span>`;
function plain(text, table) {
 if (!table) return escape(text);
 return text.split(/(\|)/).map(part => part === '|' ? paint('marker', part) : escape(part)).join('');
}
function inline(text, links, table = false) {
 const lexer = new marked.Lexer({ gfm: true });
 lexer.tokens.links = links;
 const tokens = lexer.inlineTokens(text);
 // Не применяем преобразованный текст токенов: raw сохраняет пробелы и разделители.
 if (tokens.map(token => token.raw).join('') !== text) return escape(text);
 return tokens.map(token => {
  const raw = token.raw;
  if (['strong', 'em', 'del'].includes(token.type)) {
   const size = token.type === 'del' ? raw.match(/^~+/)[0].length : token.type === 'strong' ? 2 : 1;
   return paint(token.type, paint('marker', escape(raw.slice(0, size))) + inline(raw.slice(size, -size), links, table) + paint('marker', escape(raw.slice(-size))));
  }
  if (token.type === 'codespan') {
   const size = raw.match(/^`+/)[0].length;
   return paint('code', paint('marker', escape(raw.slice(0, size))) + escape(raw.slice(size, -size)) + paint('marker', escape(raw.slice(-size))));
  }
  if (token.type === 'link' || token.type === 'image') return paint('link', escape(raw));
  if (token.type === 'html') return paint('html', escape(raw));
  if (token.type === 'escape') return paint('marker', escape(raw[0])) + escape(raw.slice(1));
  return plain(raw, table);
 }).join('');
}
function heading(raw, links) {
 const prefix = raw.match(/^ {0,3}#{1,6}(?:[ \t]+|$)/);
 if (prefix) return paint('heading', paint('marker', escape(prefix[0])) + inline(raw.slice(prefix[0].length), links));
 // Setext-заголовок сохраняет и строку текста, и нижнее подчеркивание.
 const match = raw.match(/\n( {0,3}(?:=+|-+)[ \t]*)(\n?)$/);
 if (match) return paint('heading', inline(raw.slice(0, match.index), links) + '\n' + paint('marker', escape(match[1])) + match[2]);
 return paint('heading', inline(raw, links));
}
function code(raw) {
 const lines = raw.split(/(?<=\n)/);
 const first = lines[0].match(/^( {0,3})(`{3,}|~{3,})([^\n]*)(\n?)$/);
 if (!first) return paint('code', escape(raw));
 return lines.map((line, index) => {
  if (index === 0) return paint('marker', escape(first[1] + first[2])) + paint('language', escape(first[3])) + first[4];
  const close = line.trim();
  if (index === lines.length - 1 && close.length >= first[2].length && [...close].every(char => char === first[2][0])) return paint('marker', escape(line));
  return paint('code', escape(line));
 }).join('');
}
function container(raw, links, kind) {
 let fence = null;
 return raw.split(/(?<=\n)/).map(line => {
  let prefix = '', body = line;
  // Маркеры вложенных цитат/списков отделяем от содержимого, не убирая отступы.
  const quote = body.match(/^(?:[ \t]*>[ \t]?)+/);
  if (quote) { prefix += paint('marker', escape(quote[0])); body = body.slice(quote[0].length); }
  const list = body.match(/^[ \t]*(?:[-+*]|\d+[.)])[ \t]+(?:\[[ xX]\][ \t]+)?/);
  if (!fence && list) { prefix += paint('marker', escape(list[0])); body = body.slice(list[0].length); }
  const marker = body.match(/^[ \t]*(`{3,}|~{3,})([^\n]*)(\n?)$/);
  if (fence) {
   const closing = body.trim();
   if (closing.length >= fence.length && [...closing].every(char => char === fence[0])) { fence = null; return prefix + paint('marker', escape(body)); }
   return prefix + paint('code', escape(body));
  }
  if (marker && !(marker[1][0] === '`' && marker[2].includes('`'))) { fence = marker[1]; return prefix + paint('marker', escape(marker[0])); }
  if (/^ {0,3}#{1,6}(?:[ \t]|$)/.test(body)) return prefix + heading(body, links);
  const html = inline(body, links, kind === 'table');
  return prefix + (kind === 'blockquote' ? paint('quote', html) : html);
 }).join('');
}
export function highlightMarkdown(text) {
 try {
  const tokens = marked.lexer(text, { gfm: true });
  // Лексер нормализует CRLF; при любом расхождении показываем безопасный исходник.
  // В textarea переносы уже нормализованы браузером, содержимое документа не меняем.
  if (tokens.map(token => token.raw).join('') !== text) return escape(text);
  return tokens.map(token => {
   if (token.type === 'heading') return heading(token.raw, tokens.links);
   if (token.type === 'code') return code(token.raw);
   if (token.type === 'hr') return paint('marker', escape(token.raw));
   if (token.type === 'html') return paint('html', escape(token.raw));
   if (token.type === 'def') return paint('link', escape(token.raw));
   if (['list', 'blockquote', 'table'].includes(token.type)) return container(token.raw, tokens.links, token.type);
   return inline(token.raw, tokens.links);
  }).join('');
 } catch {
  // Ошибка разбора влияет только на цвета, ввод и сохранение остаются доступны.
  return escape(text);
 }
}
