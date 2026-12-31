import type { DocumentSummary } from '@/api/client';
import { cn } from '@/lib/cn';
import { STATES } from '@/lib/documents';

const COLORS: Record<DocumentSummary['state'], string> = {
  draft: 'bg-muted text-muted-foreground', open: 'bg-accent text-accent-foreground', overdue: 'bg-destructive/10 text-destructive',
  paid: 'bg-money-in/10 text-money-in', void: 'bg-muted text-muted-foreground line-through',
};

export const DocumentState = ({ state }: { state: DocumentSummary['state'] }) => (
  <span className={cn('inline-block rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap', COLORS[state])}>{STATES[state]}</span>
);
