import {htmlT,t} from './i18n.js';

const defaults={strokaMiB:512,indexMiB:256};
const fields=[
 ['strokaMiB','Stroka',128,16384,htmlT('Мягкий лимит памяти Go. Память WebView и внешних процессов считается отдельно.')],
 ['indexMiB',htmlT('Анализатор кода'),64,4096,htmlT('Жёсткий лимит на процесс анализа в Linux. При превышении сохранится предыдущий индекс.')],
];

// На диске значения общие для всех окон. Сравниваем со стартовыми лимитами
// этого процесса, чтобы после «Применить» перезапуск оставался доступным.
export async function memorySettings(api,container){
 const bridge=api();
 const limits=await bridge?.MemoryLimits?.()??defaults;
 const initial={strokaMiB:limits.initialStrokaMiB??limits.strokaMiB,indexMiB:limits.initialIndexMiB??limits.indexMiB};
 const controls=[];
 for(const [name,title,min,max,help] of fields){
  const block=document.createElement('div');
  block.innerHTML=`<label class="prefs-field"><span>${title}</span>
   <span><input id="prefs-${name}" type="number" step="1" min="${min}" max="${max}" required> ${htmlT('МиБ')}</span></label>
   <p>${help} ${min}–${max} ${htmlT('МиБ')}.</p>`;
  container.append(block);
  const input=block.querySelector('input');
  input.value=limits[name];
  input.disabled=!bridge?.ConfigureMemory;
  controls.push({name,input});
 }
 const reset=document.createElement('button');
 reset.type='button';
 reset.textContent=t('По умолчанию');
 reset.disabled=!bridge?.ConfigureMemory;
 reset.onclick=()=>{
  for(const {input,name} of controls)input.value=defaults[name];
  container.dispatchEvent(new Event('input',{bubbles:true}));
 };
 container.append(reset);
 const differs=source=>controls.some(({input,name})=>input.valueAsNumber!==source[name]);
 return {
  restart:()=>!!bridge?.Restart&&differs(initial),
  changed:()=>differs(limits),
  invalid:()=>controls.find(({input})=>!input.validity.valid)?.input,
  async save(){
   if(!differs(limits))return;
   const [stroka,index]=controls.map(({input})=>input.valueAsNumber);
   await bridge.ConfigureMemory(stroka,index);
   limits.strokaMiB=stroka;
   limits.indexMiB=index;
  },
 };
}
