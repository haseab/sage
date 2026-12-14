import assert from 'node:assert/strict';
import { startUndoTimer, isMapUndo } from '../lib/map-undo.ts';

let now = 0, timer, dismissed = 0;
globalThis.performance = { now: () => now };
globalThis.window = {
  setTimeout(callback, delay) {
    assert.equal(timer, undefined);
    timer = { callback, due: now + delay };
    return 1;
  },
  clearTimeout() { timer = undefined; }
};
function advance(ms) {
  now += ms;
  if (timer && timer.due <= now) {
    const callback = timer.callback;
    timer = undefined;
    callback();
  }
}
const toast = new EventTarget();
let hovered = false, focused = false;
toast.matches = () => hovered || focused;
const start = () => startUndoTimer(toast, () => dismissed++);
let stop = start();
advance(4999);
assert.equal(dismissed, 0);
advance(1);
assert.equal(dismissed, 1);
stop();
stop = start();
advance(2000);
hovered = true;
toast.dispatchEvent(new Event('mouseenter'));
advance(10000);
focused = true;
toast.dispatchEvent(new Event('focusin'));
hovered = false;
toast.dispatchEvent(new Event('mouseleave'));
advance(10000);
focused = false;
toast.dispatchEvent(new Event('focusout'));
advance(2999);
assert.equal(dismissed, 1);
advance(1);
assert.equal(dismissed, 2);
stop();
stop = start();
advance(4000);
stop();
advance(2000);
assert.equal(dismissed, 2);

globalThis.HTMLElement = class { closest() { return this.editing; } };
globalThis.document = { querySelector: () => null };
const target = new HTMLElement();
const cmdZ = { metaKey: true, key: 'z', target };
assert.equal(isMapUndo(cmdZ),true);
assert.equal(isMapUndo({ctrlKey:true,key:'z',target}),true);
for (const flag of ['shiftKey','altKey','repeat','defaultPrevented','isComposing']) {
  assert.equal(isMapUndo({...cmdZ,[flag]:true}), false);
}
target.editing = true;
assert.equal(isMapUndo(cmdZ),false);
target.editing = false;
document.querySelector = () => ({});
assert.equal(isMapUndo(cmdZ),false);
console.log('Passed dismissal, hover/focus pause, cleanup, undo and editing guards.');
