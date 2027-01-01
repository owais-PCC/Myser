import { useEffect, useRef } from 'react';
import { cn } from '@/lib/cn';
import { shine } from '@/lib/light';

/** Slow, drifting light to put behind white text. It has no meaning, so it is hidden from screen readers. */
export function Light({ className }: { className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => shine(canvas.current!), []);
  return (
    <div aria-hidden className={cn('absolute inset-0 -z-10 overflow-hidden bg-[radial-gradient(120%_120%_at_90%_0%,#35c088_0%,#0c6b4d_45%,#052a22_100%)]', className)}>
      <canvas ref={canvas} className="size-full opacity-0 transition-opacity duration-500" />
    </div>
  );
}
