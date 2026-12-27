// Один документ может быть открыт в двух пространствах. Текст и история у
// него общие, а положение хранится в наборе вкладок каждого пространства.
// В памяти ключом служит сама вкладка, поэтому переименование не сбрасывает вид.
export function createTabViews(root,readPreference,writePreference){
 const key='stroka.tab-views:'+root;
 const views=new WeakMap();
 let previous;
 function get(tab){
  if(!views.has(tab))views.set(tab,{});
  return views.get(tab);
 }
 function restore(tabs){
  previous=readPreference(key);
  let entries;
  try{entries=JSON.parse(previous);}catch{return;}
  if(!entries||typeof entries!=='object')return;
  for(const tab of tabs){
   const saved=entries[tab.path];
   if(!tab.path||!saved)continue;
   const view=get(tab);
   // Пустая подпись означает закрепление со стандартным именем файла.
   if(root&&typeof saved.pin==='string')view.pin=saved.pin;
   if(['edit','split','preview'].includes(saved.mode))view.mode=saved.mode;
   for(const name of ['top','left','previewTop','previewLeft','start','end','mapTop','mapLeft']){
    if(Number.isFinite(saved[name])&&saved[name]>=0)view[name]=saved[name];
   }
   if(Number.isFinite(saved.mapZoom)&&saved.mapZoom>=.3&&saved.mapZoom<=2)view.mapZoom=saved.mapZoom;
  }
 }
 function save(tabs){
  // Сохраняем только открытые пути, параметры вида и закрепления, без текста документов.
  const entries=Object.create(null);
  for(const tab of tabs)if(tab.path&&!tab.virtual&&views.has(tab))entries[tab.path]=get(tab);
  const next=JSON.stringify(entries);
  if(previous===next)return;
  writePreference(key,next);previous=next;
 }
 return {get,restore,save};
}
