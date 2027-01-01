import { Popover } from '@base-ui/react/popover';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { cn } from '@/lib/cn';
import { addDays, sameDay, weeksOf } from '@/lib/dates';
import { Button } from './button';
import { control, describe, Field, type FieldProps } from './form';

const DAY = new Intl.DateTimeFormat(undefined, { dateStyle: 'full', timeZone: 'UTC' });
const MONTH = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' });
const WEEKDAY = new Intl.DateTimeFormat(undefined, { weekday: 'narrow', timeZone: 'UTC' });
const WEEKDAY_LONG = new Intl.DateTimeFormat(undefined, { weekday: 'long', timeZone: 'UTC' });
type WeekInfo = { firstDay: number };
const locale = new Intl.Locale(navigator.language) as Intl.Locale & { getWeekInfo?: () => WeekInfo; weekInfo?: WeekInfo };
const WEEK_START = (locale.getWeekInfo?.() ?? locale.weekInfo)?.firstDay ?? 1;
const at = (date: string) => new Date(`${date}T00:00:00Z`);
const here = () => new Intl.DateTimeFormat('en-CA').format(new Date());
const isDate = (text: string) => /^[12]\d{3}-\d\d-\d\d$/.test(text);

/** A date that can be typed, or chosen from a calendar. */
export function DateInput({ label, hint, error, className, value, onChange, min, max, disabled }:
  FieldProps & { value: string; onChange: (value: string) => void; min?: string; max?: string; disabled?: boolean }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const field = useRef<HTMLDivElement>(null);
  return (
    <Field {...{ id, label, hint, error, className }}>
      <div ref={field} className="relative">
        <input type="date" {...describe(id, { hint, error })} value={value} min={min} max={max} disabled={disabled} onChange={(e) => onChange(e.target.value)}
          className={cn(control, 'h-11 pr-11 pl-4 [&::-webkit-calendar-picker-indicator]:hidden')} />
        <Popover.Root open={open} onOpenChange={setOpen}>
          <Popover.Trigger disabled={disabled} aria-label="Open the calendar" className="springy absolute top-1 right-1 grid size-9 place-items-center rounded-xl text-muted-foreground hover:bg-foreground/8 data-popup-open:bg-accent data-popup-open:text-accent-foreground">
            <CalendarDays className="size-4" aria-hidden />
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Positioner anchor={field} sideOffset={6} align="end" collisionPadding={12} className="z-20">
              <Popover.Popup initialFocus={() => document.querySelector<HTMLElement>('[data-day][tabindex="0"]')} aria-label="Calendar"
                className="w-76 origin-(--transform-origin) rounded-[1.25rem] bg-card p-3 text-foreground shadow-2xl ring-1 ring-border outline-none transition duration-200 ease-settle data-ending-style:opacity-0 data-ending-style:duration-100 data-starting-style:opacity-0 motion-safe:data-starting-style:-translate-y-1 motion-safe:data-starting-style:scale-95">
                <Calendar value={value} min={min} max={max} onChoose={(date) => { onChange(date); setOpen(false); }} />
              </Popover.Popup>
            </Popover.Positioner>
          </Popover.Portal>
        </Popover.Root>
      </div>
    </Field>
  );
}

function Calendar({ value, min, max, onChoose }: { value: string; min?: string; max?: string; onChoose: (date: string) => void }) {
  const today = here();
  // The day the arrow keys are on. Its month is what shows.
  const [day, setDay] = useState(isDate(value) ? value : max && max < today ? max : min && min > today ? min : today);
  const grid = useRef<HTMLTableElement>(null);
  const weeks = weeksOf(day, WEEK_START);
  const allowed = (date: string) => (!min || date >= min) && (!max || date <= max);

  function onKeyDown(event: KeyboardEvent) {
    const moves: Record<string, () => string> = {
      ArrowLeft: () => addDays(day, -1), ArrowRight: () => addDays(day, 1), ArrowUp: () => addDays(day, -7), ArrowDown: () => addDays(day, 7),
      PageUp: () => sameDay(day, event.shiftKey ? -12 : -1), PageDown: () => sameDay(day, event.shiftKey ? 12 : 1),
    };
    const next = moves[event.key]?.();
    if (!next) return;
    event.preventDefault();
    setDay(next);
    requestAnimationFrame(() => grid.current?.querySelector<HTMLElement>(`[data-day="${next}"]`)?.focus());
  }

  return (
    <>
      <div className="flex items-center justify-between pb-2">
        <Button variant="ghost" size="icon" aria-label="The month before" onClick={() => setDay(sameDay(day, -1))}><ChevronLeft /></Button>
        <p className="text-sm font-semibold" aria-live="polite">{MONTH.format(at(day))}</p>
        <Button variant="ghost" size="icon" aria-label="The month after" onClick={() => setDay(sameDay(day, 1))}><ChevronRight /></Button>
      </div>
      <table ref={grid} role="grid" aria-label={MONTH.format(at(day))} className="w-full table-fixed text-sm" onKeyDown={onKeyDown}>
        <thead><tr>{weeks[0]!.map((d) => <th key={d} scope="col" abbr={WEEKDAY_LONG.format(at(d))} className="h-8 text-xs font-medium text-muted-foreground">{WEEKDAY.format(at(d))}</th>)}</tr></thead>
        <tbody>
          {weeks.map((week) => (
            <tr key={week[0]}>
              {week.map((d) => (
                <td key={d} role="gridcell" aria-selected={d === value} className="p-0.5 text-center">
                  <button type="button" data-day={d} tabIndex={d === day ? 0 : -1} disabled={!allowed(d)} aria-label={DAY.format(at(d))} aria-current={d === today ? 'date' : undefined} onClick={() => onChoose(d)}
                    className={cn('springy grid h-9 w-full place-items-center rounded-xl tabular-nums hover:bg-muted disabled:cursor-default disabled:opacity-35 disabled:hover:bg-transparent',
                      d.slice(0, 7) !== day.slice(0, 7) && 'text-muted-foreground/70', d === today && 'font-semibold text-accent-foreground ring-1 ring-accent-foreground/40 ring-inset',
                      d === value && 'bg-primary font-semibold text-primary-foreground ring-0 hover:bg-primary-hover')}>
                    {Number(d.slice(8))}
                  </button>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex justify-center pt-2"><Button variant="ghost" size="sm" disabled={!allowed(today)} onClick={() => onChoose(today)}>Today</Button></div>
    </>
  );
}
