// Снимок общий для индикатора, дерева и вкладок. Запросы форм сюда не попадают.
const normalize=path=>path.replaceAll('\\','/').replace(/\/$/,'');
const contains=(root,path)=>!!root&&(normalize(path)===normalize(root)||normalize(path).startsWith(normalize(root)+'/'));
const parent=path=>path.slice(0,Math.max(1,path.lastIndexOf('/'),path.lastIndexOf('\\'),/^[a-z]:\\/i.test(path)?3:0));

export function projectSync({api,listen,paint,branch,read,tree,notify,failed}){
 let space='',files=new Set(),active='',generation=0,stopped=false;
 let scopes=[],roots=[],hints=[],pending=[],inbox=[],configuring=false,reconfigure=false,retry;
 const slots=new Map(),ready=new Set(),running=new Set();
 const owner=path=>roots.find(root=>contains(root,path));
 const relevant=root=>contains(root,space)||contains(space,root)||[...files].some(file=>contains(root,file));
 function project(){
  const statuses=new Map(),outside=new Map(),base=normalize(space);
  for(const root of [...roots].reverse()){
   const prefix=normalize(root);
   if(space&&contains(space,root)&&base!==prefix)statuses.set(prefix.slice(base.length+1)+'/','');
   outside.set(prefix+'/','');
   for(const {path,status} of slots.get(root)?.value?.changes||[]){
    const key=prefix+'/'+path;
    if(space&&key.startsWith(base+'/'))statuses.set(key.slice(base.length+1),status);
    else if(space&&status==='!!'&&key.endsWith('/')&&(base+'/').startsWith(key))statuses.set('./',status);
    else outside.set(key,status);
   }
  }
  paint(statuses,outside);
 }
 function display(fresh=false){
  const info=slots.get(owner(active))?.value?.info;
  branch(active,info,fresh);
 }
 function reconcile(){
  const next=[...new Set([...scopes.flatMap(scope=>scope.roots||[]),...hints])].filter(relevant).sort((a,b)=>b.length-a.length);
  const added=next.filter(root=>!roots.includes(root));
  const removed=roots.filter(root=>!next.includes(root));
  roots=next;
  for(const root of removed){
   clearTimeout(slots.get(root)?.timer);
   slots.delete(root);ready.delete(root);
  }
  if(removed.length||added.length){project();display();}
  for(const root of added)queue(root);
 }
 function queue(root,force=false){
  if(!root||stopped)return;
  let slot=slots.get(root);
  if(!slot){slot={};slots.set(root,slot);}
  if(slot.running){slot.repeat=true;return;}
  if((slot.timer||ready.has(root))&&!force)return;
  clearTimeout(slot.timer);
  const schedule=()=>{slot.timer=null;ready.add(root);pump();};
  if(force)schedule();
  else slot.timer=setTimeout(schedule,45);
 }
 // Ограничиваем число процессов и при первом открытии большого набора
 // репозиториев. Старая проверка того же корня может ещё завершаться.
 function pump(){
  if(stopped)return;
  const preferred=owner(active);
  for(const root of [preferred,...ready]){
   if(running.size>=3)return;
   if(!ready.has(root)||running.has(root))continue;
   ready.delete(root);running.add(root);
   void check(root,slots.get(root));
  }
 }
 async function check(root,slot){
  slot.timer=null;slot.running=true;
  try{
   const value=await api.GitSnapshot(root);
   if(slots.get(root)!==slot||slot.repeat||stopped)return;
   slot.value=value;
   project();
   if(owner(active)===root)display(true);
  }catch(error){
   if(slots.get(root)===slot&&!slot.repeat)failed(error);
  }finally{
   slot.running=false;running.delete(root);
   if(slot.repeat&&slots.get(root)===slot&&!stopped){
    slot.repeat=false;ready.add(root);
   }
   pump();
  }
 }
 function dispatch(paths,force=false){
  const selected=new Set();
  for(const path of paths){
   if(path===null){
    for(const root of roots)if(contains(root,space)||contains(space,root))selected.add(root);
   }else if(path)selected.add(owner(path));
  }
  for(const root of selected)queue(root,force);
 }
 function request(paths,force=false){
  if(configuring)pending.push({paths,force});
  else dispatch(paths,force);
 }
 function receive(event){
  if(stopped)return;
  if(configuring){inbox.push(event);return;}
  const index=scopes.findIndex(s=>s.id===event.scope.id);
  if(index<0)return;
  scopes[index]=event.scope;
  reconcile();
  const affected=event.full?event.scope.roots:event.changed;
  for(const root of affected||[])if(roots.includes(root)){
   queue(root);notify(root,event.full||event.refs?.includes(root));
  }
  for(const file of files)if(event.full?contains(event.scope.path,file):event.files?.includes(file))read(file);
  if(event.full)void configure();
  if(event.tree&&space&&contains(event.scope.path,space)&&(event.full||event.files?.some(file=>contains(space,file)))){
   const base=normalize(space)+'/';
   tree(event.removed?.map(normalize).filter(path=>path.startsWith(base)).map(path=>path.slice(base.length)));
  }
 }
 const unsubscribe=listen('project-changed',receive);
 async function configure(){
  if(configuring){reconfigure=true;return;}
  configuring=true;
  clearTimeout(retry);
  do{
   reconfigure=false;
   const epoch=generation;
   try{
    const dirs=[...new Set([...files].filter(path=>!contains(space,path)).map(parent))];
    const next=await api.GitObserve(space,dirs);
    if(epoch!==generation||stopped)continue;
    scopes=next||[];
    reconcile();
   }catch(error){
    failed(error);
    retry=setTimeout(()=>{if(!stopped){void configure();focus();}},5000);
   }
  }while(reconfigure&&!stopped);
  configuring=false;
  if(stopped)return;
  for(const e of inbox.splice(0))receive(e);
  for(const {paths,force} of pending.splice(0))dispatch(paths,force);
  display();
 }
 function track(root,paths,nested){
  const reset=space!==root;
  const opened=paths.filter(path=>reset||!files.has(path));
  const changed=reset||opened.length||paths.length!==files.size;
  if(reset){
   generation++;pending=[];inbox=[];scopes=[];roots=[];ready.clear();
   for(const slot of slots.values())clearTimeout(slot.timer);
   slots.clear();
  }
  space=root;files=new Set(paths);
  if(changed)void configure();
  if(reset||hints.join('\n')!==nested.join('\n')){
   hints=nested;
   if(!configuring)reconcile();
  }
  if(changed){
   if(reset)request([null]);
   request(opened);
   for(const file of opened)read(file);
  }
 }
 function focus(){
  if(stopped)return;
  request([null,...files]);
  for(const file of files)read(file);
  if(space)tree();
 }
 return {
  track,focus,request,
  activate(path){
   active=path;
   display();
   if(path){request([path]);read(path);}
  },
  manual(){
   request([null],true);
   for(const file of files)if(contains(space,file))read(file);
  },
  stop(){
   stopped=true;unsubscribe?.();clearTimeout(retry);
   for(const slot of slots.values())clearTimeout(slot.timer);
   slots.clear();ready.clear();
  }
 };
}
