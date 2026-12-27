// Настройка относится к профилю, а не к текущему пространству. В приложении
// выбор делает Go до создания нативного меню. Браузерный режим автономен.
export const languages={
 ru:'Русский',en:'English',fr:'Français',de:'Deutsch',it:'Italiano',
 es:'Español',pt:'Português',zh:'中文',ja:'日本語',ko:'한국어',
};
const key='stroka.language';
const valid=code=>typeof code==='string'&&Object.hasOwn(languages,code);
export function resolveLanguage(choice,system){
 if(valid(choice))return choice;
 const base=String(system||'').trim().toLowerCase().split(/[-_.@:]/)[0];
 return valid(base)?base:'en';
}
const page=globalThis.window;
const bridge=page?.go?.desktop?.Commands;
function stored(){
 try{return page?.localStorage.getItem(key);}catch{return null;}
}
let choice=bridge?.Language?'auto':stored(),system=page?page.navigator.language:'ru';
if(bridge?.Language){
 try{
  [system,choice]=await Promise.all([bridge.Language(),bridge.LanguagePreference()]);
 }catch{system='en';choice='auto';}
}
export let preference=valid(choice)?choice:'auto';
// После сохранения язык действующего окна остаётся неизменным до перезапуска.
export const language=resolveLanguage(bridge?.Language?'auto':preference,system);
export const locale={ru:'ru-RU',en:'en-US',fr:'fr-FR',de:'de-DE',it:'it-IT',es:'es-ES',pt:'pt-BR',zh:'zh-CN',ja:'ja-JP',ko:'ko-KR'}[language];
if(page)page.document.documentElement.lang=language;

// Читаем только словари текущего языка и английского. Путь строится
// из закрытого списка кодов, а не из содержимого настроек или документа.
const load=async code=>(await import(`../../internal/i18n/${code}.json`,{with:{type:'json'}})).default;
const [english,selected]=language==='ru'?[{},{}]:await Promise.all([
 load('en').catch(()=>({})),language!=='en'?load(language).catch(()=>({})):null,
]);
function lookup(source){
 if(selected&&Object.hasOwn(selected,source))return selected[source];
 return Object.hasOwn(english,source)?english[source]:source;
}
export function t(source,...args){
 const translated=lookup(source);
 return args.length?translated.replace(/\{(\d+)\}/g,(_,n)=>String(args[n])):translated;
}
export function htmlT(source,...args){
 return t(source,...args).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
  .replaceAll('"','&quot;').replaceAll("'",'&#39;');
}
// Форматированные сообщения Go сверяем по целому шаблону. Вставки
// (пути, числа, текст системной ошибки) не проходят через переводчик.
let patterns;
function errorPatterns(){
 const escape=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
 const spec=/%(?:0\d+)?[dwsqx]/;
 return Object.keys(english).filter(key=>spec.test(key)).map(source=>{
  const pattern=source.split(/(%(?:0\d+)?[dwsqx])/g).map((part,i)=>{
   if(i%2===0)return escape(part.replaceAll('%%','%'));
   if(part.endsWith('d'))return '(-?\\d+)';
   if(part.endsWith('x'))return '([\\da-f]+)';
   return '(.+?)';
  }).join('');
  return {source,pattern:new RegExp('^'+pattern+'$','s')};
 });
}

export function tError(error){
 const text=String(error?.message??error).replace(/^AGENT_LOGIN_REQUIRED:\s*/,'');
 if(language==='ru'||!/[а-яё]/i.test(text))return text;
 if(Object.hasOwn(english,text))return lookup(text);
 if(text.length>4096)return text;
 patterns??=errorPatterns();
 for(const {source,pattern} of patterns){
  const match=pattern.exec(text);
  if(!match)continue;
  let index=1;
  return lookup(source).replace(/%(?:0\d+)?[dwsqx%]/g,token=>token==='%%'?'%':match[index++]);
 }
 return text;
}
export async function saveLanguage(code){
 if(code!=='auto'&&!valid(code))throw Error(t('Неизвестный язык'));
 if(bridge?.SetLanguage)await bridge.SetLanguage(code);
 else page.localStorage.setItem(key,code);
 preference=code;
}
