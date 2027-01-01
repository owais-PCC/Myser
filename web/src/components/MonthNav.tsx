import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useSearchParams } from 'react-router';
import { useBooks } from '@/api/queries';
import { addMonths, showMonth, today } from '@/lib/dates';
import { Button } from './ui/button';

/** The month in the address, or the current one. */
export function useMonth() {
  const { entity } = useBooks();
  const [params, setParams] = useSearchParams();
  const thisMonth = today(entity.timezone).slice(0, 7);
  const asked = params.get('month') ?? '';
  return { month: /^\d{4}-(0[1-9]|1[0-2])$/.test(asked) ? asked : thisMonth, thisMonth, setMonth: (month: string) => setParams({ month }, { replace: true }) };
}

export function MonthNav({ last }: { last: string }) {
  const { month, setMonth } = useMonth();
  return (
    <div className="flex items-center rounded-full bg-card shadow-lift">
      <Button variant="ghost" size="icon" aria-label="Previous month" onClick={() => setMonth(addMonths(month, -1))}><ChevronLeft /></Button>
      <span className="min-w-36 text-center text-sm font-medium" aria-live="polite">{showMonth(month)}</span>
      <Button variant="ghost" size="icon" aria-label="Next month" disabled={month >= last} onClick={() => setMonth(addMonths(month, 1))}><ChevronRight /></Button>
    </div>
  );
}
