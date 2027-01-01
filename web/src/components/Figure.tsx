import { useEffect, useRef, useState } from 'react';
import { money } from '@/lib/money';

const TIME = 900;

/** An amount that counts to its value. Screen readers only get the value itself. */
export function Figure({ minor, currency }: { minor: number; currency: string }) {
  const [shown, setShown] = useState(minor);
  const from = useRef(0);
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || document.hidden) {
      from.current = minor;
      setShown(minor);
      return;
    }
    const [first, start] = [from.current, performance.now()];
    let frame = requestAnimationFrame(function step(now: number) {
      const part = Math.min(Math.max(now - start, 0) / TIME, 1);
      // Whole units on the way, so that decimals don't come and go.
      const value = part === 1 ? minor : Math.round((first + (minor - first) * (1 - (1 - part) ** 4)) / 100) * 100;
      from.current = value;
      setShown(value);
      if (part < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [minor]);
  return <><span className="sr-only">{money(minor, currency)}</span><span aria-hidden className="tabular-nums">{money(shown, currency)}</span></>;
}
