import {t,htmlT} from './i18n.js';
export const diagramDefaults={horizontalSpacing:100,verticalSpacing:100,participantWidth:180,direction:'auto',numbering:'source',palette:'source',scale:100,hideTitle:false,hideNotes:false,hideLifelines:false,hideActivations:false,reverseParticipants:false,footerParticipants:false,hideDetails:false,transparentBackground:false};
const density=[[50,t('Очень плотно · 50%')],[75,t('Плотно · 75%')],[100,t('Обычно · 100%')],[125,t('Свободно · 125%')],[150,t('Широко · 150%')],[180,t('Очень широко · 180%')]];
const fields=[
 ['horizontalSpacing',t('Горизонтальные интервалы'),density],['verticalSpacing',t('Вертикальные интервалы'),density],
 ['participantWidth',t('Ширина участников'),[[120,t('Узкие · 120 px')],[180,t('Компактные · 180 px')],[240,t('Средние · 240 px')],[320,t('Широкие · 320 px')]],['sequence']],
 ['direction',t('Направление'), [['auto',t('Из исходника / обычное')],['right',t('Слева направо')],['down',t('Сверху вниз')]],['component','usecase','class','activity','entity']],
 ['numbering',t('Номера сообщений'),[['source',t('Из исходника')],['on',t('Нумеровать')],['off',t('Без номеров')]],['sequence']],
 ['palette',t('Палитра схемы'),[['source',t('Исходные цвета')],['dark',t('Тёмная')],['mono',t('Монохром')]]],
 ['scale',t('Разрешение SVG / PNG'),[[50,'50%'],[75,'75%'],[100,'100%'],[125,'125%'],[150,'150%'],[200,'200%']]],
 ['hideTitle',t('Скрыть заголовок')],['hideNotes',t('Скрыть заметки'),null,['sequence','state','component','entity']],
 ['hideLifelines',t('Скрыть линии жизни'),null,['sequence']],['hideActivations',t('Скрыть активации'),null,['sequence']],
 ['reverseParticipants',t('Обратный порядок участников'),null,['sequence']],['footerParticipants',t('Участники также снизу'),null,['sequence']],
 ['hideDetails',t('Скрыть поля и методы'),null,['class','entity']],['transparentBackground',t('Прозрачный фон SVG / PNG')],
];
export const diagramSettingsMarkup=`<details id="diagram-settings" class="appearance-menu"><summary data-hint aria-label="${htmlT('Параметры рендеринга диаграммы')}">${htmlT('Диаграмма')}</summary><div class="settings-panel diagram-settings-panel">
 <p id="diagram-settings-kind" class="settings-hint"></p><div class="diagram-presets"><button data-diagram-preset="compact">${htmlT('Компактно')}</button><button data-diagram-preset="normal">${htmlT('Обычно')}</button><button data-diagram-preset="spacious">${htmlT('Свободно')}</button></div>
 ${fields.map(([key,label,values])=>values?`<label>${label}<select data-diagram-option="${key}" aria-label="${label}">${values.map(([value,text])=>`<option value="${value}">${text}</option>`).join('')}</select></label>`:`<label class="settings-check"><input type="checkbox" data-diagram-option="${key}">${label}</label>`).join('')}
 <p class="settings-hint">${htmlT('Параметры не меняют исходник. Недоступные для типа пункты отключены. Интервалы ограничены размером подписей; время sequence всегда идёт вниз.')}</p><button id="diagram-settings-reset">${htmlT('Сбросить параметры')}</button></div></details>`;

// Та же очередность признаков, что у фасада Go. Текст заметок не определяет тип.
export function diagramKind(text){
 let note=false;const flags={};
 for(const raw of text.split(/\r?\n/)){
  const s=raw.trim();if(!s||s.startsWith("'"))continue;
  if(note){if(s==='end note')note=false;continue;}
  if(/^[\p{L}\p{N}_.]+\s*(?:--?>|--?x|<<?-)/u.test(s)){flags.sequence=true;continue;}
  // Перед стрелкой даже frame или usecase могут быть именем участника.
  if(/^[\p{L}\p{N}_]+\s+[-<.|}]/u.test(s))continue;
  if(/^note\s/.test(s)){
   note=!s.includes(':')||/^note\s+(?:left|right|top|bottom)\s+of\s+"[^"]+"$/.test(s);
   continue;
  }
  if(/^entity\s/.test(s)){
   flags.entity=true;
   if(s.endsWith('{'))flags.table=true;
   if(/^entity\s+[\p{L}\p{N}_.]+\s+as\s+/u.test(s))flags.sequence=true;
  }
  if(s==='autonumber'||/^(?:participant|actor|database|queue|collections|activate|deactivate|autonumber)\s/.test(s))flags.sequence=true;
  if(/^state\s|^\[\*\]|^hide\s+empty\s+description$/.test(s))flags.state=true;
  if(/^collections\s/.test(s))flags.collections=true;
  if(/^(class|enum)\s/.test(s))flags.class=true;if(s.startsWith('|')||s==='start'||s==='fork'||s.startsWith('if (')||s.startsWith(':'))flags.activity=true;
  if(/^usecase\s/.test(s))flags.usecase=true;
  if(/^rectangle\s/.test(s)||s==='rectangle{')flags.rectangle=true;
  if(/^(node|component|cloud|package|container|service|frame)\s|^\[(?!\*\])/.test(s))flags.component=true;
  if(/^interface\s/.test(s))flags.interface=true;if(s==='left to right direction'||s==='top to bottom direction')flags.direction=true;
 }
 if(flags.entity&&flags.sequence&&!flags.table)return 'sequence';
 const kind=['entity','state','class','activity','usecase','component'].find(key=>flags[key]);
 if(kind)return kind;
 if(flags.collections&&(flags.direction||flags.rectangle||flags.interface))return 'component';
 if(flags.rectangle)return 'usecase';
 return flags.interface?'class':flags.direction?'usecase':'sequence';
}
export function normalizeDiagramOptions(value){
 const result={...diagramDefaults};if(!value||typeof value!=='object'||Array.isArray(value))return result;
 for(const [key,,choices]of fields){if(choices){const match=choices.find(([id])=>String(id)===String(value[key]));if(match)result[key]=match[0];}else if(typeof value[key]==='boolean')result[key]=value[key];}
 return result;
}
export function setupDiagramSettings({readPreference,writePreference,changed}){
 let options;try{options=normalizeDiagramOptions(JSON.parse(readPreference('stroka.diagram-options')||'null'));}catch{options={...diagramDefaults};}
 const root=document.querySelector('#diagram-settings');const summary=root.querySelector('summary');let enabled=false;
 summary.addEventListener('click',event=>{if(!enabled)event.preventDefault();});
 function sync(){for(const [key]of fields){const input=root.querySelector(`[data-diagram-option="${key}"]`);if(input.type==='checkbox')input.checked=options[key];else input.value=options[key];}}
 function save(){sync();writePreference('stroka.diagram-options',JSON.stringify(options));changed();}
 root.querySelectorAll('[data-diagram-option]').forEach(input=>input.addEventListener('change',()=>{options=normalizeDiagramOptions({...options,[input.dataset.diagramOption]:input.type==='checkbox'?input.checked:input.value});save();}));
 root.querySelectorAll('[data-diagram-preset]').forEach(button=>button.onclick=()=>{const preset={compact:[75,75,120],normal:[100,100,180],spacious:[150,150,240]}[button.dataset.diagramPreset];[options.horizontalSpacing,options.verticalSpacing,options.participantWidth]=preset;save();});
 document.querySelector('#diagram-settings-reset').onclick=()=>{options={...diagramDefaults};save();};sync();
 return {get:()=>({...options}),open(){if(enabled){root.open=true;summary.focus();}},refresh(active,text){enabled=active;root.hidden=!active;const kind=diagramKind(text);summary.setAttribute('aria-disabled',String(!active));if(!active)root.open=false;
  document.querySelector('#diagram-settings-kind').textContent=active?({sequence:t('Последовательности'),component:t('Компоненты / развёртывание'),usecase:t('Варианты использования'),class:t('Классы'),activity:t('Активности'),entity:t('Сущности / ER'),state:t('Состояния')}[kind]):t('Доступно для PlantUML');
  for(const [key,,,kinds]of fields){const input=root.querySelector(`[data-diagram-option="${key}"]`);input.disabled=!active||!!kinds&&!kinds.includes(kind);input.closest('label').classList.toggle('unavailable',input.disabled);input.closest('label').dataset.hint=input.disabled?t('Не применяется к текущему типу диаграммы'):'';}
  root.querySelectorAll('button').forEach(button=>button.disabled=!active);
 }};
}
