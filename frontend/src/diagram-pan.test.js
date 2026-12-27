import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {setupDiagramPan} from './diagram-pan.js';

function setup() {
 const dom=new JSDOM('<article><img class="plantuml-diagram"></article>');
 const pane=dom.window.document.querySelector('article');let enabled=true;
 Object.defineProperties(pane,{clientWidth:{value:400},clientHeight:{value:300}});
 pane.getBoundingClientRect=()=>({left:10,top:20,right:425,bottom:335});
 let captured=null;
 pane.setPointerCapture=id=>captured=id;
 pane.hasPointerCapture=id=>captured===id;
 pane.releasePointerCapture=()=>captured=null;
 const controller=setupDiagramPan(pane,{enabled:()=>enabled});
 const pointer=(type,props={})=>{
  const e=new dom.window.Event(type,{bubbles:true,cancelable:true});
  Object.assign(e,{pointerId:1,button:0,buttons:1,clientX:210,clientY:170,...props});pane.dispatchEvent(e);return e;
 };
 return {dom,pane,controller,pointer,setEnabled:value=>enabled=value,captured:()=>captured};
}

test('перемещение меняет обе оси, захватывает указатель и заканчивается при отпускании',()=>{
 const {dom,pane,pointer,captured}=setup();pane.scrollLeft=100;pane.scrollTop=200;
 assert.equal(pointer('pointerdown').defaultPrevented,true);assert.equal(captured(),1);
 pointer('pointermove',{clientX:160,clientY:130});assert.equal(pane.scrollLeft,150);assert.equal(pane.scrollTop,240);
 pointer('pointermove',{pointerId:2,clientX:10});assert.equal(pane.scrollLeft,150);
 pointer('pointerup');assert.equal(captured(),null);assert.equal(pane.classList.contains('diagram-panning'),false);
 pointer('pointermove',{clientX:50});assert.equal(pane.scrollLeft,150);dom.window.close();
});

test('правая кнопка, полосы прокрутки и Markdown не начинают перемещение',()=>{
 const {dom,pane,pointer,captured,setEnabled}=setup();
 for(const props of [{button:2},{clientX:415},{clientY:325},{isPrimary:false}]){assert.equal(pointer('pointerdown',props).defaultPrevented,false);assert.equal(captured(),null);}
 setEnabled(false);pointer('pointerdown');assert.equal(captured(),null);
 setEnabled(true);pane.replaceChildren();pointer('pointerdown');assert.equal(captured(),null);dom.window.close();
});

test('отмена, потеря захвата, blur, отпускание вне окна и смена контекста прекращают жест',()=>{
 for(const reason of ['pointercancel','lostpointercapture','blur','buttons','context']){
  const {dom,pane,pointer,captured,controller}=setup();pointer('pointerdown');
  if(reason==='blur')dom.window.dispatchEvent(new dom.window.Event('blur'));
  else if(reason==='buttons')pointer('pointermove',{buttons:0});
  else if(reason==='context')controller.cancel();
  else pointer(reason);
  assert.equal(captured(),null,reason);assert.equal(pane.classList.contains('diagram-panning'),false,reason);dom.window.close();
 }
});
