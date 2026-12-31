import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';

/** List filters that live in the address, with a search box (`q`) that waits for a pause instead of searching on every letter. */
export function useFilters<T extends string>(names: readonly (T | 'q')[]) {
  const [params, setParams] = useSearchParams();
  const value = (name: T | 'q') => params.get(name) ?? '';
  const set = (name: T | 'q', v: string) => setParams((old) => {
    const next = new URLSearchParams(old);
    if (v) next.set(name, v);
    else next.delete(name);
    return next;
  }, { replace: true });

  const q = value('q');
  const [typed, setTyped] = useState(q);
  useEffect(() => setTyped(q), [q]);
  useEffect(() => {
    if (typed.trim() === q) return;
    const timer = setTimeout(() => set('q', typed.trim()), 300);
    return () => clearTimeout(timer);
  }, [typed]);
  const clear = () => {
    setTyped('');
    setParams({}, { replace: true });
  };
  return { value, set, typed, setTyped, filtered: names.some((name) => value(name)), clear };
}
