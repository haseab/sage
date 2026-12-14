// The stream sends cumulative snapshots. Keep one clock per request so a
// busy exploration can't advance another one's text.
export function createTextStream() {
  const listeners = new Set<() => void>();
  const segments = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  let target = '', visible = '';
  let frame: number | undefined;
  let last = 0, deadline = 0;
  let finish: (() => void) | undefined;
  let completion: Promise<void> | undefined;

  function paint(text: string) {
    if (visible === text) return;
    visible = text;
    listeners.forEach(notify => notify());
  }

  function flush() {
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
    document.removeEventListener('visibilitychange', flush);
    paint(target);
    finish?.();
    finish = undefined;
    completion = undefined;
  }

  function tick(now: number) {
    if (now >= deadline || document.hidden) return flush();
    // Aim for 10 ms per character, speeding up to clear a burst in 350 ms.
    const delay = Math.min(10, (deadline - last) / (target.length - visible.length));
    const count = Math.floor((now - last) / delay);
    if (count > 0) {
      last += count * delay;
      const rest = segments.segment(target.slice(visible.length));
      const end = rest.containing(count - 1);
      if (!end) return flush();
      paint(target.slice(0, visible.length + end.index + end.segment.length));
    }
    if (target === visible) return flush();
    frame = requestAnimationFrame(tick);
  }

  return {
    getSnapshot: () => visible,
    subscribe(notify: () => void) {
      listeners.add(notify);
      return () => { listeners.delete(notify); };
    },
    push(text: string) {
      target = text;
      if (document.hidden || window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
          !target.startsWith(visible)) return flush();
      if (visible === target) return flush();
      deadline = performance.now() + 350;
      if (frame !== undefined) return;
      last = performance.now();
      if (!visible) paint(segments.segment(text).containing(0)!.segment);
      if (visible === target) return;
      document.addEventListener('visibilitychange', flush);
      frame = requestAnimationFrame(tick);
    },
    drain() {
      if (frame === undefined) return Promise.resolve();
      return completion ??= new Promise<void>(resolve => { finish = resolve; });
    },
    flush,
  };
}
