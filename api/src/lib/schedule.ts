// Due dates of recurring entries. Each is counted from the start date, never from the one
// before, so a bill on the 31st falls on 28 February and then on 31 March again.
import { addMonths, monthEnd } from './periods.ts';

export type Schedule = { frequency: 'daily' | 'weekly' | 'monthly' | 'yearly'; interval: number; startDate: string; endDate: string | null };

const DAY = 86_400_000;
const time = (date: string) => Date.parse(`${date}T00:00:00Z`);

function nth({ frequency, interval, startDate }: Schedule, n: number): string {
  if (frequency === 'daily' || frequency === 'weekly') {
    return new Date(time(startDate) + n * interval * (frequency === 'weekly' ? 7 : 1) * DAY).toISOString().slice(0, 10);
  }
  const month = addMonths(startDate.slice(0, 7), n * interval * (frequency === 'yearly' ? 12 : 1));
  const [date, last] = [`${month}-${startDate.slice(8)}`, monthEnd(month)];
  return date < last ? date : last;
}

/** The first due date on or after `from`, or null if the schedule has ended by then. */
export function dueFrom(s: Schedule, from: string): string | null {
  const days = (time(from) - time(s.startDate)) / DAY;
  const step = s.interval * { daily: 1, weekly: 7, monthly: 31, yearly: 366 }[s.frequency];
  // The longest possible steps give a number that is never too high. Count up from there.
  let n = Math.max(0, Math.floor(days / step));
  while (nth(s, n) < from) n++;
  const due = nth(s, n);
  return s.endDate && due > s.endDate ? null : due;
}

export const dayAfter = (date: string) => new Date(time(date) + DAY).toISOString().slice(0, 10);
export const dueAfter = (s: Schedule, date: string) => dueFrom(s, dayAfter(date));
