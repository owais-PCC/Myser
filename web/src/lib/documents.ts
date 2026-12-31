import type { DocumentSummary, DocumentType } from '@/api/client';
import { decimalsOf } from './money';

export const WORDS = {
  invoice: { one: 'Invoice', lower: 'invoice', many: 'Invoices', contact: 'Customer', issue: 'Issue invoice', path: 'invoices' },
  bill: { one: 'Bill', lower: 'bill', many: 'Bills', contact: 'Vendor', issue: 'Record bill', path: 'bills' },
} satisfies Record<DocumentType, object>;

export const STATES: Record<DocumentSummary['state'], string> = { draft: 'Draft', open: 'Unpaid', overdue: 'Overdue', paid: 'Paid', void: 'Void' };

/** A quantity or price as the API takes it: "1,250.5" → "1250.5". Null if it isn't a number it accepts. */
export function decimal(text: string, { wholeDigits, negative = false }: { wholeDigits: number; negative?: boolean }): string | null {
  const match = /^(-?)(\d*)(?:\.(\d*))?$/.exec(text.replace(/[\s,]/g, ''));
  if (!match || !(match[2] || match[3]) || (match[1] && !negative)) return null;
  const whole = match[2]!.replace(/^0+(?=\d)/, '') || '0';
  const fraction = (match[3] ?? '').replace(/0+$/, '');
  if (whole.length > wholeDigits || fraction.length > 6) return null;
  return match[1] + whole + (fraction && `.${fraction}`);
}

/** Decimal text for reading. Shows every digit, and a price at least with the currency's own decimals. */
export function showDecimal(text: string, currency?: string): string {
  const minimumFractionDigits = currency ? decimalsOf(currency) : 0;
  return new Intl.NumberFormat(undefined, { minimumFractionDigits, maximumFractionDigits: 6 }).format(text as Intl.StringNumericLiteral);
}

/** 100000 → "10%" */
export const percent = (ppm: number) => `${showDecimal(String(ppm / 10_000))}%`;

/** "10" or "17.5" percent as parts per million, or null. */
export function toPpm(text: string): number | null {
  const value = decimal(text.replace('%', ''), { wholeDigits: 3 });
  if (value === null || (value.split('.')[1]?.length ?? 0) > 4) return null;
  const ppm = Math.round(Number(value) * 10_000);
  return ppm <= 1_000_000 ? ppm : null;
}
