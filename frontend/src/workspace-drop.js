import {ui} from './ide-zoom.js';
import {treeIndent} from './workspace-list.js';

// Несколько пикселей свободного места над первой и под последней строкой
// тоже относятся к границе. Дальше остаётся привычный сброс в корень.
export function edgeRow(tree,clientY){
 if(!Number.isFinite(clientY)||!tree?.clientWidth)return null;
 // Берём точку внутри строки с запасом на отступ дерева и округление zoom.
 const x=(ui.rect(tree).left+tree.clientWidth-10)*ui.scale;
 for(const dy of [-6,6]){
  const row=document.elementFromPoint?.(x,clientY+dy*ui.scale)?.closest('[data-path]');
  if(row&&tree.contains(row))return row;
 }
 return null;
}

// Место сброса определяет папку, порядок файлов по-прежнему задаёт дерево.
// Вся строка файла делится пополам. У папки оставляем середину для входа.
export function dropZone(row,entry,clientY){
 const node=entry?.node;
 if(!node)return {parent:''};
 const rect=ui.rect(row);
 const y=ui.px(clientY)-rect.top;
 const parent=node.path.slice(0,Math.max(0,node.path.lastIndexOf('/')));
 if(!Number.isFinite(y)||!rect.height)return {parent:node.directory?node.path:parent};
 const edge=Math.min(6,rect.height/4);
 if(node.directory&&y>edge&&y<rect.height-edge)return {parent:node.path};
 // Середина последнего файла всё ещё относится к его собственной папке.
 const threshold=entry.afterParent===undefined?rect.height/2:rect.height-edge;
 if(y<threshold)return {parent,top:rect.top};
 // Сразу под заголовком раскрытой папки начинается её содержимое.
 // В конце поддерева берём уровень следующей строки, даже за краем DOM.
 const open=node.directory&&row.parentElement.open&&node.children?.length;
 return {parent:open?node.path:entry.afterParent??parent,top:rect.bottom};
}

// Подсказка живёт поверх списка и не участвует ни в раскладке строк,
// ни в elementFromPoint при получении нативного события Wails.
export function dropIndicator(){
 let current;
 const line=document.createElement('div');
 line.className='workspace-drop-line';line.setAttribute('aria-hidden','true');
 const label=document.createElement('span');line.append(label);
 function clear(row){
  if(!current||row&&current.row!==row)return;
  current.row.classList.remove('workspace-drop','workspace-insert');
  line.remove();current=null;
 }
 function show(row,zone,rootName,depth){
  if(current?.row!==row||current.zone.top!==zone.top||current.zone.parent!==zone.parent||current.zone.reorder!==zone.reorder)clear();
  current={row,zone};
  if(zone.top===undefined){
   row.classList.add(zone.reorder?'workspace-insert':'workspace-drop');
   return;
  }
  const tree=row.closest('.workspace-tree');
  const top=zone.top-ui.rect(tree).top;
  const left=Math.max(6,Math.min(6+depth*treeIndent-tree.scrollLeft,tree.clientWidth-48));
  line.style.top=tree.scrollTop+top+'px';
  line.style.left=tree.scrollLeft+left+'px';
  line.style.width=Math.max(0,tree.clientWidth-left-5)+'px';
  line.classList.toggle('label-below',top<24);
  line.dataset.parent=zone.parent;
  const text=zone.parent||rootName;
  if(label.textContent!==text)label.textContent=text;
  if(line.parentNode!==tree)tree.append(line);
 }
 return {show,clear,at:row=>current?.row===row?current.zone:null};
}
