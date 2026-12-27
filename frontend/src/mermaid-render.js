// Готовая локальная сборка Mermaid включает все встроенные типы диаграмм.
// Работает только в Worker, без доступа к DOM редактора и мосту Wails.
import 'mermaid/dist/mermaid.min.js';

const maxSource=50000;
export async function renderMermaid(source,dark){
 if(source.length>maxSource)throw Error('Схема длиннее 50 000 символов.');
 const mermaid=globalThis.mermaid;
 mermaid.initialize({startOnLoad:false,securityLevel:'strict',theme:dark?'dark':'default',
  // Старые WebView не понимают относительный color(from …). В тёмной теме
  // это даёт чёрный текст на почти чёрном фоне подписи ребра.
  themeVariables:{flowchartEdgeLabelColor:dark?'#f8faff':'#1b2438',flowchartEdgeLabelBackground:dark?'#212838':'#f3f6ff'},
  maxTextSize:maxSource,maxEdges:500});
 const render=text=>mermaid.render('diagram',text);
 let result;
 try{result=await render(source);}
 catch(error){
  // Встречаются подписи вида -->|POST /files (DF)|. Грамматике flowchart
  // нужны кавычки вокруг такой подписи. Валидные схемы и текст файла не трогаем.
  if(!/^\s*(?:flowchart|graph)\b/im.test(source))throw error;
  const quoted=source.replace(/((?:-->|-\.->|==>)[ \t]*\|)([^"\n|]*[()][^"\n|]*)\|/g,'$1"$2"|');
  if(quoted===source)throw error;
  result=await render(quoted);
 }
 const {svg,width,height}=result;
 if(!svg||svg.length>4_000_000||![width,height].every(n=>Number.isFinite(n)&&n>0&&n<=50000))
  throw Error('Размер схемы превышает допустимый.');
 return {svg,width,height};
}
