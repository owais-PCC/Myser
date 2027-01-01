import type { DocumentSummary } from '@/api/client';
import { cn } from '@/lib/cn';
import { stateLabel } from '@/lib/documents';

const COLORS: Record<DocumentSummary['state'], string> = {
  draft: 'bg-muted text-muted-foreground', open: 'bg-accent text-accent-foreground', overdue: 'bg-destructive/10 text-destructive',
  paid: 'bg-money-in/10 text-money-in', void: 'bg-muted text-muted-foreground line-through',
  accepted: 'bg-money-in/10 text-money-in', declined: 'bg-muted text-muted-foreground', expired: 'bg-destructive/10 text-destructive', invoiced: 'bg-muted text-muted-foreground',
};

export const DocumentState = ({ doc }: { doc: Pick<DocumentSummary, 'type' | 'state'> }) => (
  <span className={cn('inline-block rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap', COLORS[doc.state])}>{stateLabel(doc)}</span>
);
