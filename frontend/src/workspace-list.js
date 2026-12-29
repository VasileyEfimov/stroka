// Высота совпадает с обычной строкой дерева (18 px текста и 5 px отступов).
// Индекс содержит все раскрытые пути, DOM — экран и запас с обеих сторон.
export const treeRowHeight=23;
export const treeIndent=19;
export function windowTree(tree,items,create,retain,scrollTop){
 const height=treeRowHeight,buffer=10;
 const canvas=document.createElement('div');
 canvas.className='workspace-list';canvas.style.height=items.length*height+'px';
 tree.append(canvas);tree.scrollTop=scrollTop;
 const positions=new Map(),mounted=new Map();
 items.forEach((entry,index)=>positions.set(entry.node.path,index));
 function paint(){
  const start=Math.max(0,Math.floor(tree.scrollTop/height)-buffer);
  const end=Math.min(items.length,Math.ceil((tree.scrollTop+(tree.clientHeight||640))/height)+buffer);
  for(const [index,el] of mounted){
   if(index>=start&&index<end||el.contains(document.activeElement)||retain(items[index].node))continue;
   el.remove();mounted.delete(index);items[index].row=null;
  }
  let next=canvas.lastElementChild;
  for(let i=end-1;i>=start;i--){
   while(next&&Number(next.dataset.index)>i)next=next.previousElementSibling;
   if(!mounted.has(i)){
    const entry=items[i],el=create(entry);
    el.dataset.index=i;el.style.top=i*height+'px';
    el.style.setProperty('--indent',entry.depth*treeIndent+'px');
    canvas.insertBefore(el,next?next.nextElementSibling:canvas.firstElementChild);
    mounted.set(i,el);
   }
  }
 }
 function focus(path){
  const index=positions.get(path);
  if(index===undefined||items[index].deleted)return false;
  const top=index*height;
  if(top<tree.scrollTop)tree.scrollTop=top;
  else if(top+height>tree.scrollTop+tree.clientHeight)tree.scrollTop=top+height-tree.clientHeight+8;
  paint();items[index].row.focus({preventScroll:true});
  return true;
 }
 const observer=new ResizeObserver(paint);
 observer.observe(tree);tree.onscroll=paint;paint();
 return {
  focus,indexOf:path=>positions.get(path),
  move(path,step){
   let i=(positions.get(path)??-1)+step;
   while(items[i]?.deleted)i+=step;
   if(i===-1)tree.closest('#space').querySelector('.workspace-path').focus();
   else if(items[i])focus(items[i].node.path);
  },
  dispose(){observer.disconnect();tree.onscroll=null;},
 };
}
