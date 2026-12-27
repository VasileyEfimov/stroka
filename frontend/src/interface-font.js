import {htmlT} from './i18n.js';
import './interface-font.css';

const key='stroka.ui-font';
export const interfaceFontMenu=`<details class="interface-font">
 <summary>${htmlT('Шрифт интерфейса')}</summary>
 <div>
  <button data-command="uiFont:system" aria-pressed="false">${htmlT('Системный')}</button>
  <button data-command="uiFont:openmono" aria-pressed="false">OpenMono Regular</button>
 </div>
</details>`;

// Одни и те же отметки управляют меню WebView и нативным меню.
// Переключаем оформление без пересоздания панелей и открытых документов.
export function setupInterfaceFont(readPreference,writePreference,syncTabs){
 const buttons=document.querySelectorAll('nav .interface-font button');
 const root=document.documentElement;
 function apply(value){
  const selected=value==='system'?'system':'openmono';
  for(const button of buttons)button.setAttribute('aria-pressed',String(button.dataset.command==='uiFont:'+selected));
  if(root.dataset.uiFont===selected)return;
  root.dataset.uiFont=selected;
  syncTabs();
  // Смена метрик может сдвинуть крайние вкладки даже при прежней ширине окна.
  if(selected==='openmono'&&document.fonts){
   document.fonts.load('400 13px OpenMono').then(syncTabs,()=>{});
  }
 }
 const restore=()=>apply(readPreference(key));
 restore();
 window.addEventListener('storage',event=>{
  if(event.key===key||event.key===null)restore();
 });
 return name=>{
  if(name!=='uiFont:system'&&name!=='uiFont:openmono')return;
  const value=name.slice('uiFont:'.length);
  apply(value);
  writePreference(key,value);
 };
}
