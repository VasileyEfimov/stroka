import { renderMermaid } from './mermaid-render.js';

self.onmessage=async({data:{source,dark}})=>{
 try{
  const {svg,width,height}=await renderMermaid(source,dark);
  // SVG остаётся изолированным изображением, не вставляем разметку в документ.
  const reader=new FileReaderSync();
  const url=reader.readAsDataURL(new Blob([svg],{type:'image/svg+xml'}));
  self.postMessage({url,width,height});
 }catch(error){
  self.postMessage({error:String(error.message||error).slice(0,600)});
 }
};
