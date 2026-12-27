import {t} from '../i18n.js';
import {button,el} from '../git-widgets.js';
import {bindTransfer} from './transfer-menu.js';

function tool(label,glyph,action){
 const node=button('',action,'client-tool',glyph);
 node.dataset.hint=label;
 node.setAttribute('aria-label',label);
 return node;
}

export function connections(client,config,edit,focusEditor){
 const node=el('div','client-connections');
 const bar=el('div','client-bar');
 const add=tool(t('Новое подключение'),'add',()=>edit());
 const paste=tool(t('Вставить подключение из буфера обмена'),'copy',()=>client.transfer('paste'));
 const load=tool(t('Импортировать YAML'),'Pull',()=>client.transfer('import'));
 const reload=tool(t('Обновить список подключений'),'Fetch',()=>client.load());
 bar.append(el('b','',t('Подключения')),reload,load,paste,add);
 const list=el('div','client-list');
 list.tabIndex=0;
 list.setAttribute('aria-label',t('Список подключений'));
 const destroy=bindTransfer(node,list,client);
 const message=el('div','client-notice');
 message.setAttribute('role','status');
 const info=el('span');
 message.append(info,tool(t('Закрыть сообщение'),'abort',()=>client.notice('')));
 node.append(bar,list,message);
 const items=new Map(),trees=[];
 function row(item){
  const card=el('div','client-connection');
  card.dataset.connection=item.id;
  card.tabIndex=0;
  card.setAttribute('aria-label',item.name);
  card.onclick=event=>{if(!event.target.closest('button'))card.focus();};
  const top=el('div','client-bar');
  const details=el('div','client-connection-name');
  details.append(el('b','',item.name),el('small','',config.label(item)));
  details.dataset.hint=item.name+' · '+config.label(item);
  top.append(details,
   tool(t('Скопировать подключение без пароля'),'copy',()=>client.transfer('copy',item.id)),
   tool(t('Экспортировать YAML без пароля'),'Push',()=>client.transfer('export',item.id)),
   button('•••',()=>edit(item),'client-tool'));
  top.lastChild.dataset.hint=t('Изменить или удалить подключение');
  top.lastChild.setAttribute('aria-label',t('Настроить ')+item.name);
  const actions=el('div','client-actions');
  for(const action of config.actions(item)){
   const open=()=>{
    client.open(item.id,action.kind,{},action.kind!=='query');
    if(action.kind==='query')focusEditor();
   };
   actions.append(button(action.label,open,'',action.kind==='query'?'add':undefined));
  }
  card.append(top,actions);
  if(config.catalogueTree)trees.push(config.catalogueTree({client,card,item}));
  items.set(item.id,card);
  return card;
 }
 let previous;
 function update(state){
  if(previous!==state.connections){
   previous=state.connections;
   items.clear();trees.length=0;
   list.replaceChildren(...state.connections.map(row));
  }
  for(const updateTree of trees)updateTree(state);
  for(const [id,item] of items)item.classList.toggle('selected',state.selected===id);
  add.disabled=paste.disabled=load.disabled=state.loading;
  message.hidden=!state.message;
  info.textContent=state.message;
  message.classList.toggle('failed',!!state.failed);
 }
 return {node,update,destroy};
}

export function tabStrip(client,config){
 const node=el('div','client-tabs');
 const tabs=new Map();
 let previous;
 function create(tab){
  const group=el('div','client-tab');
  const select=button('',()=>client.activate(tab));
  const close=tool(t('Закрыть вкладку'),'abort',()=>client.close(tab));
  group.append(select,close);
  tabs.set(tab,group);
  node.append(group);
  return group;
 }
 function update({tabs:panes,active}){
  node.hidden=!panes.length;
  for(const [tab,group] of tabs){
   if(!panes.includes(tab)){group.remove();tabs.delete(tab);}
  }
  const counters=new Map();
  for(const tab of panes){
   const group=tabs.get(tab)||create(tab);
   const item=client.connection(tab.connectionID);
   if(!item)continue;
   const label=config.title(tab,item);
   const id=tab.connectionID+':'+label,number=1+(counters.get(id)||0);
   counters.set(id,number);
   const select=group.firstChild,title=label+(number===1?'':' ('+number+')')+' · '+item.name;
   if(select.textContent!==title)select.textContent=title;
   select.dataset.hint=title;
   select.setAttribute('aria-pressed',String(tab===active));
   group.classList.toggle('active',tab===active);
   group.classList.toggle('busy',!!tab.busy);
  }
  if(active!==previous){
   previous=active;
   tabs.get(active)?.scrollIntoView?.({behavior:'instant',block:'nearest',inline:'nearest'});
  }
 }
 return {node,update};
}
