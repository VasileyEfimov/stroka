import {t,tError} from './i18n.js';

// Одна команда и один снимок дерева для всей группы. Файловые операции
// не атомарны. done — число успешных путей до первой ошибки на диске.
export function workspaceBatch({api,root,apply,inspect,reveal,absolute,checkDestination,prepareFileChanges,clearClipboard,choose,confirm}){
 async function execute(action,paths,parent=''){
  let result;
  try{
   result=await api().WorkspaceBatch(root(),action,paths,parent);
  }catch(error){
   return {done:0,error};
  }
  if(result.done){
   apply(result.state);
   inspect(parent);
  }
  return result;
 }
 function check(result,paths){
  if(result.done===paths.length&&!result.error)return;
  const reason=tError(result.error);
  if(!result.done)throw Error(reason);
  throw Error(t('Обработано файлов: {0} из {1}.',result.done,paths.length)+' '+reason);
 }
 const destination=(parent,name)=>absolute({path:parent?parent+'/'+name:name});
 async function relocate(nodes,parent,copy){
  const files=copy?nodes:nodes.filter(node=>absolute(node)!==destination(parent,node.name));
  if(!files.length)return;
  const changes=files.map(node=>({filename:absolute(node),destination:destination(parent,node.name)}));
  if(copy)for(const item of changes)if(item.filename!==item.destination)checkDestination(item.destination);
  const finish=copy?null:prepareFileChanges(changes);
  const paths=files.map(node=>node.path);
  const result=await execute(copy?'copy':'move',paths,parent);
  if(result.done){
   clearClipboard();
   await finish?.(result.done);
   await reveal(parent);
  }
  check(result,paths);
 }
 async function remove(nodes,purge,plain){
  const question=purge?t('Удалить файлы окончательно? ({0})',nodes.length)
   :t('Переместить файлы в корзину? ({0})',nodes.length);
  const names=files=>files.slice(0,8).map(node=>node.name).join(', ')+(files.length>8?'…':'');
  if(!await confirm(question+' '+names(nodes)))return;
  const finish=prepareFileChanges(nodes.map(node=>({filename:absolute(node)})));
  const paths=nodes.map(node=>node.path);
  let result=await execute(purge?'purge':'trash',paths);
  if(result.done){clearClipboard();await finish(result.done);}
  if(plain&&String(result.error).includes('TRASH_UNAVAILABLE:')){
   // Не повторяем успешно выполненные операции. Для оставшихся требуется
   // отдельное согласие на удаление без возможности восстановления.
   const remaining=nodes.slice(result.done);
   if(!await confirm(t('Корзина недоступна. Удалить файлы окончательно? ({0})',remaining.length)+' '+names(remaining)))return;
   const second=await execute('delete',paths.slice(result.done));
   if(second.done){clearClipboard();await finish(result.done+second.done);}
   result={done:result.done+second.done,error:second.error};
  }
  check(result,paths);
 }
 async function importFiles(paths,parent){
  // При совпадении имён показываем тот же выбор, что при импорте вкладки.
  // Уже скопированные файлы повторно в запрос не попадают.
  const nameOf=path=>path.slice(Math.max(path.lastIndexOf('/'),/^(?:[a-z]:|\\\\)/i.test(path)?path.lastIndexOf('\\'):-1)+1);
  for(const path of paths)checkDestination(destination(parent,nameOf(path)));
  let offset=0;
  while(offset<paths.length){
   const result=await execute('import',paths.slice(offset),parent);
   offset+=result.done;
   if(!String(result.error).includes('CONFLICT:')){
    if(offset)await reveal(parent);
    check({...result,done:offset},paths);
    return;
   }
   const source=paths[offset];
   let name=nameOf(source);
   for(;;){
    name=await choose(t('Имя занято. Другое имя или отмена'),name,true);
    if(!name)return;
    checkDestination(destination(parent,name));
    try{
     apply(await api().WorkspaceImport(source,parent,name,false));
     inspect(parent);
     offset++;
     break;
    }catch(error){if(!String(error).includes('CONFLICT:'))throw error;}
   }
  }
  await reveal(parent);
 }
 return {relocate,remove,importFiles};
}
