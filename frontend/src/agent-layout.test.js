import test from 'node:test';
import assert from 'node:assert/strict';
import {fitPanel,changePanel} from './agent-layout.js';

test('Откреплённая панель использует всё окно и доступна после уменьшения',()=>{
 const box={x:850,y:570,w:340,h:460};
 assert.deepEqual(fitPanel(box,640,420),{x:300,y:0,w:340,h:420});
 assert.deepEqual(fitPanel(box,1920,1080),box);
 assert.deepEqual(changePanel(box,'move',-1200,-1300,1920,1080),{...box,x:0,y:0});
 assert.deepEqual(changePanel(box,'move',1800,1400,1920,1080),{...box,x:1580,y:620});
});

test('Границы и углы ограничены размерами окна и минимальной шириной и высотой',()=>{
 const box={x:125,y:94,w:450,h:400};
 for(const edge of ['n','ne','e','se','s','sw','w','nw']){
  for(const delta of [-2000,2000]){
   const {x,y,w,h}=changePanel(box,edge,delta,delta,960,760);
   assert.ok(x>=0&&y>=0&&w>=278&&h>=240&&x+w<=960&&y+h<=760);
   if(edge.includes('w'))assert.equal(x+w,575);
   if(edge.includes('n'))assert.equal(y+h,494);
  }
 }
});
