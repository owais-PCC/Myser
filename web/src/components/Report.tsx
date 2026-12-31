import { Download, Printer } from 'lucide-react';
import type { ReactNode } from 'react';
import { useBooks } from '@/api/queries';
import { download, toCsv } from '@/lib/csv';
import { Button } from './ui/button';
import { Card, LoadError, Skeleton } from './ui/misc';

type Loaded<T> = { data?: T; error: Error | null; refetch: () => unknown; isFetching: boolean };

export function Report<T>({ title, subtitle, result, csv, children }:
  { title: string; subtitle: ReactNode; result: Loaded<T>; csv: (data: T) => { name: string; rows: Parameters<typeof toCsv>[0] }; children: (data: T) => ReactNode }) {
  const { entity } = useBooks();
  const { data } = result;
  if (!data) return <Card>{result.error ? <LoadError error={result.error} retry={() => void result.refetch()} /> : <div className="p-5"><Skeleton className="h-80" /></div>}</Card>;
  return (
    <Card aria-busy={result.isFetching} className="min-w-0 overflow-hidden print:overflow-visible print:border-0">
      <div className="flex flex-wrap items-start justify-between gap-3 p-5">
        <div>
          <h2 className="font-semibold">{title}<span className="hidden print:inline">: {entity.name}</span></h2>
          <p className="text-sm text-muted-foreground">{subtitle}</p>
        </div>
        <div className="flex gap-2 print:hidden">
          <Button variant="outline" size="sm" onClick={() => { const { name, rows } = csv(data); download(`${entity.name} ${name}`, toCsv(rows)); }}><Download /> CSV</Button>
          <Button variant="outline" size="sm" onClick={() => window.print()}><Printer /> Print or PDF</Button>
        </div>
      </div>
      {children(data)}
    </Card>
  );
}

/** A wide table scrolls sideways under a first column that stays in place. */
export const Scroll = ({ label, children }: { label: string; children: ReactNode }) => (
  <div tabIndex={0} role="region" aria-label={label} className="isolate overflow-x-auto border-t print:overflow-visible">
    <table className="w-full text-sm print:text-[0.625rem]">{children}</table>
  </div>
);
export const first = 'sticky left-0 z-[1] max-w-44 truncate bg-card py-2 pr-3 pl-5 text-left print:static print:max-w-none print:pl-0';
export const number = 'py-2 pr-5 text-right whitespace-nowrap tabular-nums print:pr-2';
