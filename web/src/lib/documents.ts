import type { DocumentSummary, DocumentType } from '@/api/client';
import { decimalsOf } from './money';

type Words = {
  one: string; lower: string; many: string; contact: string; issue: string; path: string;
  /** For our customer, not from our vendor. */
  sale: boolean;
  /** For a credit, what it can be used on. For an invoice or bill, its kind of credit. */
  credits?: 'invoice' | 'bill'; credit?: 'credit_note' | 'vendor_credit';
};
export const WORDS: Record<DocumentType, Words> = {
  invoice: { one: 'Invoice', lower: 'invoice', many: 'Invoices', contact: 'Customer', issue: 'Issue invoice', path: 'invoices', sale: true, credit: 'credit_note' },
  bill: { one: 'Bill', lower: 'bill', many: 'Bills', contact: 'Vendor', issue: 'Record bill', path: 'bills', sale: false, credit: 'vendor_credit' },
  credit_note: { one: 'Credit note', lower: 'credit note', many: 'Credit notes', contact: 'Customer', issue: 'Issue credit note', path: 'invoices/credits', sale: true, credits: 'invoice' },
  vendor_credit: { one: 'Vendor credit', lower: 'vendor credit', many: 'Vendor credits', contact: 'Vendor', issue: 'Record credit', path: 'bills/credits', sale: false, credits: 'bill' },
  estimate: { one: 'Estimate', lower: 'estimate', many: 'Estimates', contact: 'Customer', issue: '', path: 'invoices/estimates', sale: true },
};

const STATES: Record<DocumentSummary['state'], string> = { draft: 'Draft', open: 'Unpaid', overdue: 'Overdue', paid: 'Paid', void: 'Void', accepted: 'Accepted', declined: 'Declined', expired: 'Expired', invoiced: 'Invoiced' };
const CREDIT_STATES = { ...STATES, open: 'Available', paid: 'Used up' };
const ESTIMATE_STATES = { ...STATES, open: 'Waiting' };
export const stateLabel = ({ type, state }: Pick<DocumentSummary, 'type' | 'state'>) => (type === 'estimate' ? ESTIMATE_STATES : WORDS[type].credits ? CREDIT_STATES : STATES)[state];

/** Whether paying it brings money in. Paying back a credit goes the other way. */
export const paysIn = (type: DocumentType) => type === 'invoice' || type === 'vendor_credit';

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
