import {t} from '../i18n.js';
import {el} from '../git-widgets.js';

// У подключения к кластеру может не быть авторизации. При выключенном
// TLS скрытые поля очищаются, чтобы случайно не передать секрет открыто.
export function clusterSettings({field,item,fields},engine){
 const kubernetes=engine==='k8s';
 const host=field('host',kubernetes?t('Сервер API'):t('Брокер'),'text',item.host||'localhost');
 host.required=true;
 const port=field('port',t('Порт'),'number',item.port||(kubernetes?6443:9092));
 port.required=true;port.min='1';port.max='65535';
 const tls=field('tls','TLS','checkbox',item.tls??kubernetes,true);
 const ca=field('ca',t('Корневой сертификат CA (PEM), если нужен'),'textarea',item.ca||'',true);
 ca.spellcheck=false;ca.rows=3;
 const user=field('user',kubernetes?t('Пользователь Basic (оставьте пустым для токена)'):t('Пользователь SASL PLAIN'),'text',item.user||'',true);
 const note=el('small','client-wide');
 fields.append(note);

 function credentials({password,keep,risk}){
  let token;
  function refresh(){
   const secure=tls.checked;
   const bearer=secure&&kubernetes&&!user.value.trim();
   const basic=secure&&!!user.value.trim();
   if(!secure)user.value=ca.value='';
   if((!basic&&!bearer)||token!==bearer){
    password.value='';
    // Меняя тип авторизации, не переносим токен в поле пароля.
    if(!basic||token!==undefined)keep.checked=false;
   }
   token=bearer;
   password.parentNode.firstChild.textContent=bearer?t('Токен Bearer'):t('Пароль');
   password.parentNode.hidden=!basic&&!bearer;
   keep.parentNode.hidden=!basic;
   risk.hidden=!basic||!keep.checked;
   ca.parentNode.hidden=user.parentNode.hidden=!secure;
   note.hidden=basic;
   note.textContent=!secure?t('Для авторизации включите TLS.'):bearer?
    t('Токен используется в памяти окна и не записывается в YAML.'):t('Без имени пользователя подключение будет анонимным.');
  }
  user.oninput=tls.onchange=refresh;
  refresh();
 }
 return {credentials,value:()=>({engine,driver:'',host:host.value.trim(),port:port.valueAsNumber,
  user:user.value.trim(),tls:tls.checked,ca:ca.value.trim()})};
}
