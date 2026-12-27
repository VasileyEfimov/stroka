// Дерево, вкладки и Commit используют общий набор статусов файла.
export function gitColor(status){
 if(!status)return '';
 if(status==='!!')return 'ignored';
 if(status==='??')return 'untracked';
 if(status.includes('D'))return 'deleted';
 return status.includes('A')?'added':'modified';
}
