export function isMapUndo(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing || event.repeat || event.altKey || event.shiftKey ||
      !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'z') return false;
  const target = event.target;
  if (target instanceof HTMLElement &&
      (target.isContentEditable || target.closest('input,textarea,select,[role="textbox"]'))) return false;
  return !document.querySelector('dialog:modal');
}

// Count only the time the toast is available and not being interacted with.
export function startUndoTimer(element: HTMLElement, dismiss: () => void) {
  let remaining = 5000;
  let started = 0;
  let timer: number | undefined;
  function update() {
    if (timer !== undefined) {
      window.clearTimeout(timer);
      remaining -= performance.now() - started;
      timer = undefined;
    }
    if (element.matches(':hover, :focus-within')) return;
    started = performance.now();
    timer = window.setTimeout(dismiss, remaining);
  }
  const events = ['mouseenter', 'mouseleave', 'focusin', 'focusout'];
  events.forEach(name => element.addEventListener(name, update));
  update();
  return () => {
    window.clearTimeout(timer);
    events.forEach(name => element.removeEventListener(name, update));
  };
}
