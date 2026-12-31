import { invalid } from './errors.ts';

const DAY = 86_400_000;
const MAX_MONTHS = 60;

const day = (date: string) => Date.parse(`${date}T00:00:00Z`);
const show = (time: number) => new Date(time).toISOString().slice(0, 10);

/** "2026-01" moved by a number of months. */
export function addMonths(month: string, by: number): string {
  const [year, m] = month.split('-').map(Number) as [number, number];
  const index = year * 12 + m - 1 + by;
  return `${String(Math.floor(index / 12)).padStart(4, '0')}-${String((index % 12) + 1).padStart(2, '0')}`;
}

export const monthEnd = (month: string) => show(day(`${addMonths(month, 1)}-01`) - DAY);

/** Every calendar month touched by the period. */
export function monthsBetween({ from, to }: { from: string; to: string }): string[] {
  if (from > to) throw invalid('to', 'Must not be before from');
  const months: string[] = [];
  for (let month = from.slice(0, 7); month <= to.slice(0, 7); month = addMonths(month, 1)) {
    if (months.length === MAX_MONTHS) throw invalid('to', `At most ${MAX_MONTHS} months at a time`);
    months.push(month);
  }
  return months;
}

/** The period of the same length just before: as many calendar months if it is made of whole ones, else as many days. */
export function previousPeriod({ from, to }: { from: string; to: string }): { from: string; to: string } {
  const months = monthsBetween({ from, to }).length;
  if (from.endsWith('-01') && to === monthEnd(to.slice(0, 7))) {
    const first = addMonths(from.slice(0, 7), -months);
    return { from: `${first}-01`, to: monthEnd(addMonths(first, months - 1)) };
  }
  return { from: show(2 * day(from) - day(to) - DAY), to: show(day(from) - DAY) };
}
