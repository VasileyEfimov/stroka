import {t,tError} from './i18n.js';

// У каждой команды свой поднабор. Позиции относятся к снимку выделения
// при открытии меню, даже если вкладка принадлежит другому репозиторию.
export function selectionGitMenu(groups,paths,add,run,rollback){
 const targets=key=>groups.filter(group=>group[key]?.length).map(group=>({
  root:group.root,paths:group[key].map(i=>paths[i]),
 }));
 for(const [key,action,label] of [
  ['untracked','add',t('Добавить в Git')],
  ['ignore','ignore',t('Добавить в .gitignore')],
  ['added','unstageNew',t('Удалить из Git')],
 ]){
  const files=targets(key);
  if(files.length)add(label,()=>run(action,files));
 }
 // У каждого HEAD свой снимок отката. До подтверждения ничего не меняем.
 const modified=targets('modified');
 for(const {root,paths} of modified){
  const label=t('Отменить изменения')+(modified.length>1?' · '+root:'');
  add(label,()=>rollback(root,paths));
 }
}

// Запись по репозиториям последовательная. Сохраняем сведения об уже
// завершённых группах, даже если следующий репозиторий стал недоступен.
export async function writeWorkspaceGit(api,workspace,action,targets){
 const changed=new Set();
 let done=0;
 for(const {root,paths,rel,directory} of targets){
  try{
   if(paths){
    const count=await api.GitWorkspaceFilesRun(workspace,paths,root,action);
    if(!count)continue;
    done+=count;
   }else{
    await api.GitWorkspaceRun(workspace,rel,directory,root,action);
    done++;
   }
   changed.add(root);
  }catch(error){
   if(!done)throw error;
   const total=targets.reduce((sum,target)=>sum+target.paths.length,0);
   return {done,changed,error:t('Обработано файлов: {0} из {1}.',done,total)+' '+tError(error)};
  }
 }
 return {done,changed};
}
