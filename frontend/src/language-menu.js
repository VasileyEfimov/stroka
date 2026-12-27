import {htmlT,languages,preference,saveLanguage,t,tError} from './i18n.js';

export function languageMenu(){
 const options={auto:htmlT('Автоматически'),...languages};
 const buttons=Object.entries(options).map(([code,name])=>
  `<button data-command="language:${code}" aria-pressed="${code===preference}">${name}</button>`
 ).join('');
 return `<details class="language-menu"><summary>${htmlT('Язык')}</summary><div>${buttons}</div></details>`;
}

// Вызовы могут идти и из системного меню. Сохраняем их в порядке нажатий,
// отметка меняется только после успешной записи в профиль.
let pending=Promise.resolve();
export function chooseLanguage(code,notice){
 pending=pending.then(async()=>{
  try{
   await saveLanguage(code);
   for(const button of document.querySelectorAll('.language-menu button')){
    button.setAttribute('aria-pressed',String(button.dataset.command==='language:'+preference));
   }
   notice(t('Язык интерфейса изменится при следующем запуске Stroka.'));
  }catch(error){notice(bridgeError(error));}
 });
 return pending;
}

function bridgeError(error){
 const message=t('Не удалось сохранить язык интерфейса');
 const reason=tError(error);
 return !reason||reason===message?message:message+' · '+reason;
}
