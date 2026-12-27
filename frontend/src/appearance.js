import {t,htmlT,tError} from './i18n.js';
const effects=[
 {command:'opacity',id:'window-transparency',label:t('Прозрачность окна'),unit:'%',method:'SetWindowTransparency'},
 {command:'blur',id:'window-blur',label:t('Размытие фона'),unit:'',method:'SetWindowBlur',
  hint:t('В KWin/X11 при 0 размытие только в меню. При прозрачности выше 0% шкала меняет матовость фона. Радиус задаёт система.')},
];
export const appearanceMarkup=`<details id="appearance" class="appearance-menu"><summary data-hint="${htmlT('Прозрачность и размытие окна')}">${htmlT('Эффекты окна')}</summary><div class="settings-panel">
 ${effects.map(({id,label})=>`<label for="${id}">${label} <span id="${id}-value"></span><input id="${id}" type="range" min="0" max="15" step="1" aria-label="${label}" aria-describedby="${id}-status"></label>
 <p id="${id}-status" class="settings-hint" role="status"></p>`).join('')}
 <button id="appearance-reset" type="button">${htmlT('Сбросить эффекты')}</button></div></details>`;

export function setupAppearance({api,readPreference,writePreference}){
 const root=document.querySelector('#appearance'),app=document.querySelector('#app');
 try{window.localStorage.removeItem('stroka.workspace-transparency');}catch{/* Хранилище может быть недоступно. */}
 const setters={};
 for(const {command,id,unit,method,hint=''} of effects){
  const slider=document.querySelector('#'+id),output=document.querySelector('#'+id+'-value'),status=document.querySelector('#'+id+'-status');
  const key='stroka.'+id;
  let stored=readPreference(key),requested=0,applied=null,applying=false;

  // У каждого эффекта свой запрос. При быстром перемещении ползунка после
  // ответа применяем только последнее значение, даже если прошлый запрос отклонён.
  async function apply(){
   if(applying)return;
   applying=true;
   try{
    while(applied!==requested){
     const value=requested;
     try{
      await api()[method](value);
      applied=value;
      if(value===requested&&status.textContent!==hint)status.textContent=hint;
     }catch(error){
      applied=null;
      if(value!==requested)continue;
      status.textContent=tError(error);
      return;
     }
    }
   }finally{applying=false;}
  }
  function set(raw){
   const value=Number(raw);
   requested=Number.isFinite(value)?Math.max(0,Math.min(Number(slider.max),Math.round(value))):0;
   slider.value=String(requested);
   output.textContent=requested+unit;
   slider.setAttribute('aria-valuetext',output.textContent);
   if(raw!==null&&stored!==slider.value){
    stored=slider.value;
    writePreference(key,stored);
   }
   const native=typeof api()?.[method]==='function';
   if(command==='opacity')app.style.opacity=native?'1':String((100-requested)/100);
   if(native)void apply();
   else status.textContent=command==='opacity'?t('В браузере прозрачность показана для содержимого страницы.'):t('Размытие фона окна доступно только в настольном приложении.');
  }
  slider.addEventListener('input',()=>set(slider.value));
  slider.addEventListener('change',()=>set(slider.value));
  setters[command]=set;
  set(stored);
 }
 function reset(){for(const set of Object.values(setters))set(0);}
 document.querySelector('#appearance-reset').onclick=reset;
 return {command(name){
  if(name==='appearance'){root.open=true;root.querySelector('input').focus();return true;}
  if(name==='opacity:reset'){reset();return true;}
  const match=/^(opacity|blur):window:(-?\d+)$/.exec(name);
  if(!match)return false;
  setters[match[1]](match[2]);
  return true;
 }};
}
