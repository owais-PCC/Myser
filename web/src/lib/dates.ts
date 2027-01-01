// Calendar dates are plain YYYY-MM-DD text. They are only turned into a Date, in UTC, to print them.

export const today = (timezone: string) => new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(new Date());

const pad = (n: number) => String(n).padStart(2, '0');

/** "2026-01" moved by a number of months. */
export function addMonths(month: string, by: number): string {
  const [year, m] = month.split('-').map(Number) as [number, number];
  const index = year * 12 + m - 1 + by;
  return `${Math.floor(index / 12)}-${pad((index % 12) + 1)}`;
}

export const addDays = (date: string, days: number) => new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10);

/** The same day some months away, or the last day of a shorter month. */
export function sameDay(date: string, months: number): string {
  const { from, to } = monthRange(addMonths(date.slice(0, 7), months));
  return [`${from.slice(0, 8)}${date.slice(8)}`, to].sort()[0]!;
}

/** The six weeks that show the month of a date. `first` is the day a week begins with: 1 for Monday, 7 for Sunday. */
export function weeksOf(date: string, first: number): string[][] {
  const start = `${date.slice(0, 7)}-01`;
  const begin = addDays(start, -((new Date(start).getUTCDay() - first + 7) % 7));
  return Array.from({ length: 6 }, (_, w) => Array.from({ length: 7 }, (_, d) => addDays(begin, w * 7 + d)));
}

export function monthRange(month: string): { from: string; to: string } {
  const [year, m] = month.split('-').map(Number) as [number, number];
  return { from: `${month}-01`, to: `${month}-${pad(new Date(Date.UTC(year, m, 0)).getUTCDate())}` };
}

/** The periods a report can be opened for. The financial year starts in the month set for the books. */
export function periods(now: string, yearStart: number) {
  const month = now.slice(0, 7);
  const span = (key: string, label: string, first: string, last: string) => ({ key, label, from: `${first}-01`, to: monthRange(last).to });
  const thisYearsStart = `${month.slice(0, 4)}-${pad(yearStart)}`;
  const start = thisYearsStart <= month ? thisYearsStart : addMonths(thisYearsStart, -12);
  return [
    span('month', 'This month', month, month),
    span('last-month', 'Last month', addMonths(month, -1), addMonths(month, -1)),
    span('3-months', 'Last 3 months', addMonths(month, -2), month),
    span('6-months', 'Last 6 months', addMonths(month, -5), month),
    span('12-months', 'Last 12 months', addMonths(month, -11), month),
    span('year', 'This financial year', start, addMonths(start, 11)),
    span('last-year', 'Last financial year', addMonths(start, -12), addMonths(start, -1)),
  ];
}

const print = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(undefined, { timeZone: 'UTC', ...options }).format(new Date(`${date}T00:00:00Z`));

export const showDate = (date: string) => print(date, { day: 'numeric', month: 'short', year: 'numeric' });
export const showMonth = (month: string) => print(`${month}-01`, { month: 'long', year: 'numeric' });
export const showShortMonth = (month: string) => print(`${month}-01`, { month: 'short' });
