import {test} from 'node:test';
import assert from 'node:assert/strict';
import {exportDestination,diagramPNG} from './diagram-export.js';

test('PNG: имя и начальный каталог пространства либо внешнего файла',()=>{
 assert.deepEqual(exportDestination('/work/Общее/database.puml','/work'),{name:'database.png',directory:'/work/Общее'});
 assert.deepEqual(exportDestination('/external/diagram.puml','/work'),{name:'diagram.png',directory:'/work'});
 assert.deepEqual(exportDestination('/external/diagram.puml',''),{name:'diagram.png',directory:'/external'});
 assert.deepEqual(exportDestination('',''),{name:'Диаграмма.png',directory:''});
 assert.deepEqual(exportDestination('C:\\space\\Работа\\schema.puml','C:\\space'),{name:'schema.png',directory:'C:/space/Работа'});
});
test('PNG: внешние изображения и иные MIME не загружаются',async()=>{
 for(const src of ['https://example.org/schema.svg','data:image/png;base64,AAAA',''])await assert.rejects(diagramPNG(src),/локальной схемы/);
});
