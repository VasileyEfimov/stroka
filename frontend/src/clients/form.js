import {t,tError} from '../i18n.js';
import {button,el} from '../git-widgets.js';

function control(form,key,label,type,value,wide=false){
 const box=el('label',wide?'client-wide':'');
 const field=el(type==='select'||type==='textarea'?type:'input');
 field.name=key;
 if(field.tagName==='INPUT')field.type=type;
 if(type==='checkbox'){
  field.checked=!!value;
  box.classList.add('client-checkbox');
  box.append(field,label);
 }else{
  field.value=value??'';
  box.append(el('span','',label),field);
 }
 form.append(box);
 return field;
}

export function option(select,value,title){
 const item=el('option','',title);
 item.value=value;
 select.append(item);
}

export function connectionDialog({item={},client,api,config}){
 const dialog=el('dialog','client-dialog'),form=el('form');
 const title=el('h2','',item.id?t('Изменить подключение'):t('Новое подключение'));
 dialog.setAttribute('aria-label',title.textContent);
 form.autocomplete='off';
 const fields=el('fieldset','client-fields');
 const field=(key,label,type='text',value=item[key],wide=false)=>control(fields,key,label,type,value,wide);
 const name=field('name',t('Название'),'text',item.name,true);
 name.required=true;
 const settings=config.form({fields,field,item,api});
 const password=field('password',settings.secret||t('Пароль'),'password','',true);
 password.autocomplete='new-password';
 if(item.savePassword)password.placeholder=t('Оставьте пустым, чтобы сохранить прежний');
 const keep=field('savePassword',t('Сохранить пароль'),'checkbox',item.savePassword,true);
 const risk=el('small','client-wide',t('Сохранять пароль небезопасно. Он будет записан открытым текстом в ')+config.folder+t('. Лучше вводить пароль при каждом подключении.'));
 keep.onchange=()=>{risk.hidden=!keep.checked;};
 keep.onchange();
 fields.append(risk);
 settings.credentials?.({password,keep,risk});
 const allow=field('allowAgents',t('Разрешить агентам и Пете доступ к данным входа'),'checkbox',item.allowAgents,true);
 const access=el('small','client-wide',t('Разрешает добавить пароль или токен при передаче контекста. Проверьте получателя. Уже переданные данные отозвать нельзя.'));
 allow.onchange=()=>{access.hidden=!allow.checked;};
 allow.onchange();
 fields.append(access);

 const error=el('div','client-form-error');
 error.setAttribute('role','alert');
 const actions=el('div','client-dialog-actions');
 const cancel=button(t('Отмена'),()=>dialog.close());
 const submit=button(t('Сохранить'));submit.type='submit';
 const remove=button(t('Удалить…'),()=>confirm(true),'danger');
 remove.hidden=!item.id;
 const warning=el('p','',t('Удалить подключение «')+item.name+t('» из пространства и закрыть его вкладки вместе с черновиками?'));
 warning.hidden=true;
 function confirm(on){
  warning.hidden=!on;
  fields.disabled=fields.hidden=remove.hidden=on;
  error.textContent='';
  submit.textContent=on?t('Удалить'):t('Сохранить');
  submit.classList.toggle('danger',on);
  cancel.onclick=on?()=>confirm(false):()=>dialog.close();
  if(on)cancel.focus();
 }
 actions.append(remove,cancel,submit);
 form.append(title,fields,warning,error,actions);
 form.onsubmit=async event=>{
  event.preventDefault();
  if(submit.disabled)return;
  error.textContent='';
  fields.disabled=submit.disabled=remove.disabled=cancel.disabled=true;
  try{
   if(warning.hidden){
    await client.save({id:item.id||'',name:name.value.trim(),password:password.value,
     savePassword:keep.checked,allowAgents:allow.checked,...settings.value()});
   }else await client.remove(item);
   dialog.close();
  }catch(cause){error.textContent=tError(cause);}
  finally{fields.disabled=!warning.hidden;submit.disabled=remove.disabled=cancel.disabled=false;}
 };
 dialog.onclose=()=>{password.value='';dialog.remove();};
 dialog.append(form);
 document.body.append(dialog);
 dialog.showModal();
 name.focus();name.select();
 return dialog;
}

export function passwordDialog(profile,resolve){
 const dialog=el('dialog','client-dialog'),form=el('form');
 const token=profile.engine==='k8s'&&!profile.user;
 const title=el('h2','',profile.name);
 const info=el('p','',[profile.user,profile.host+':'+profile.port,profile.tls?'TLS':t('Без TLS')].filter(Boolean).join(' · '));
 const input=control(form,'password',token?t('Токен Bearer'):t('Пароль на одно подключение'),'password','');
 input.autocomplete='off';
 const actions=el('div','client-dialog-actions');
 const cancel=button(t('Отмена'),()=>dialog.close());
 const ok=button(t('Подключиться'));
 ok.type='submit';
 actions.append(cancel,ok);
 form.append(actions);
 form.onsubmit=event=>{
  event.preventDefault();
  resolve(input.value);
  input.value='';
  dialog.close();
 };
 dialog.onclose=()=>{input.value='';dialog.remove();resolve(null);};
 dialog.append(title,info,form);
 document.body.append(dialog);
 dialog.showModal();
 input.focus();
 return dialog;
}
