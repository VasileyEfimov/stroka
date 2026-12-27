import {ui} from './ide-zoom.js';
// Перемещение меняет только прокрутку просмотра: текст и масштаб не затрагиваются.
export function setupDiagramPan(pane, {enabled, onScroll = () => {}}) {
 let drag = null;
 const finish = () => {
  const previous = drag; drag = null;
  pane.classList.remove('diagram-panning');
  if (previous && pane.hasPointerCapture?.(previous.pointer)) pane.releasePointerCapture(previous.pointer);
 };
 pane.addEventListener('pointerdown', event => {
  if (drag || event.button !== 0 || event.isPrimary === false || !enabled() || !pane.querySelector('.plantuml-diagram')) return;
  // Нативные полосы прокрутки остаются доступными, включая стрелки и ползунки.
  const {x,y}=ui.point(event);
  const bounds = ui.rect(pane);
  if (x < bounds.left + pane.clientLeft || x >= bounds.left + pane.clientLeft + pane.clientWidth ||
      y < bounds.top + pane.clientTop || y >= bounds.top + pane.clientTop + pane.clientHeight) return;
  event.preventDefault();
  drag = {pointer:event.pointerId, x, y, left:pane.scrollLeft, top:pane.scrollTop};
  pane.setPointerCapture?.(event.pointerId);
  pane.classList.add('diagram-panning');
 });
 pane.addEventListener('pointermove', event => {
  if (!drag || event.pointerId !== drag.pointer) return;
  if (!enabled() || !(event.buttons & 1)) { finish(); return; }
  event.preventDefault();
  pane.scrollLeft = drag.left + drag.x - ui.px(event.clientX);
  pane.scrollTop = drag.top + drag.y - ui.px(event.clientY);
  onScroll();
 });
 for (const type of ['pointerup','pointercancel','lostpointercapture']) pane.addEventListener(type, event => {
  if (drag && event.pointerId === drag.pointer) finish();
 });
 pane.ownerDocument.defaultView.addEventListener('blur', finish);
 pane.addEventListener('dragstart', event => { if (event.target.closest('.plantuml-diagram')) event.preventDefault(); });
 return {cancel:finish,destroy(){finish();pane.ownerDocument.defaultView.removeEventListener('blur',finish);}};
}
