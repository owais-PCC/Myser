// Calendar dates are plain YYYY-MM-DD text. They are only turned into a Date, in UTC, to print them.

export const today = (timezone: string) => new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(new Date());

const pad = (n: number) => String(n).padStart(2, '0');

/** "2026-01" moved by a number of months. */
export function addMonths(month: string, by: number): string {
  const [year, m] = month.split('-').map(Number) as [number, number];
  const index = year * 12 + m - 1 + by;
  return `${Math.floor(index / 12)}-${pad((index % 12) + 1)}`;
}

export function monthRange(month: string): { from: string; to: string } {
  const [year, m] = month.split('-').map(Number) as [number, number];
  return { from: `${month}-01`, to: `${month}-${pad(new Date(Date.UTC(year, m, 0)).getUTCDate())}` };
}

const print = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(undefined, { timeZone: 'UTC', ...options }).format(new Date(`${date}T00:00:00Z`));

export const showDate = (date: string) => print(date, { day: 'numeric', month: 'short', year: 'numeric' });
export const showMonth = (month: string) => print(`${month}-01`, { month: 'long', year: 'numeric' });
export const showShortMonth = (month: string) => print(`${month}-01`, { month: 'short' });
