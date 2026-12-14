'use client';

import { useSyncExternalStore, type ReactNode } from 'react';
import { createTextStream } from '../../lib/guide-buffer';

export { createTextStream };
export type TextStream = ReturnType<typeof createTextStream>;

// Each request owns its clock. Views can subscribe or leave mid-stream
// without replaying the text or blocking the request's completion.
export function StreamingText({ stream, className, fallback = null }: {
  stream: TextStream;
  className?: string;
  fallback?: ReactNode;
}) {
  const text = useSyncExternalStore(stream.subscribe, stream.getSnapshot, stream.getSnapshot);
  if (!text) return fallback;
  return (
    <div className={className}>
      {text.split(/(\s+)/).map((part, i) =>
        i % 2 ? part : <span className="guide-word" key={i}>{part}</span>
      )}
    </div>
  );
}
