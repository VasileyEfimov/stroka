// Wails принимает только один OnFileDrop на окно. Цель определяем по
// координатам ОС, а пути берём только из нативного события. Текст URI из
// произвольной страницы не должен разрешать чтение локального файла.
export function setupFileDrop(workspace,agents){
 function clear(){
  workspace.clearExternalDrop();
  agents.clearDrop();
 }
 function route(target,paths,clientY){
  const tree=workspace.externalDrop(target,paths,clientY);
  const agent=agents.externalDrop(target,paths);
  return tree||agent;
 }
 function guard(event){
  const data=event.dataTransfer;
  // В WebKitGTK Dolphin иногда передаёт только список URI. Гасим и
  // промахи мимо панелей, иначе WebView может перейти к документу.
  if(!data?.types?.includes('Files')&&!data?.types?.includes('text/uri-list')&&!data?.files?.length)return;
  event.preventDefault();
  if(event.type==='drop'){clear();return;}
  data.dropEffect=route(event.target,undefined,event.clientY)?'copy':'none';
 }
 for(const type of ['dragenter','dragover','drop'])window.addEventListener(type,guard,true);
 window.addEventListener('dragend',clear);
 window.runtime?.OnFileDrop?.((x,y,paths)=>{
  clear();
  if(!paths?.length)return;
  // У GTK обе координаты в единицах окна, у WebView2 и WKWebView в CSS.
  // Высота окна включает меню, поэтому берём отношение ширин.
  const scale=/^Linux/.test(navigator.platform)&&window.outerWidth>0?window.innerWidth/window.outerWidth:1;
  route(document.elementFromPoint?.(x*scale,y*scale),paths,y*scale);
 },false);
}
