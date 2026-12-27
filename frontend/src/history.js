// История принадлежит вкладке, а не DOM textarea: переключение документа
// и запасной setRangeText не должны терять операции отмены.
export class EditHistory {
 constructor(text) {
  this.entries = [{text,start:0,end:0}]; this.index = 0; this.group = ''; this.time = 0;
 }
 selection(start,end) { Object.assign(this.entries[this.index], {start,end}); }
 record(text,start,end,group='') {
  const current = this.entries[this.index];
  if(current.text === text) { this.selection(start,end); return; }
  const now = Date.now();
  const merge = group && group === this.group && now-this.time < 750 && this.index > 0 && this.index === this.entries.length-1;
  this.entries.splice(this.index+1);
  if(merge) this.entries[this.index] = {text,start,end};
  else { this.entries.push({text,start,end}); this.index++; }
  // Ограничиваем память длинных сессий; история никогда не пишется на диск.
  let size = this.entries.reduce((sum,item)=>sum+item.text.length*2,0);
  while(this.entries.length>1 && (this.entries.length>200 || size>16*1024*1024)) {
   size -= this.entries.shift().text.length*2; this.index--;
  }
  this.group = group; this.time = now;
 }
 breakGroup() { this.group = ''; }
 move(delta) {
  this.breakGroup();
  const next = this.index+delta;
  if(next < 0 || next >= this.entries.length) return null;
  this.index = next; return this.entries[next];
 }
}
