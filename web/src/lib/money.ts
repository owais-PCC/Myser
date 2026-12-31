// Money is always an integer in minor units. Text is converted digit by digit, never through a float.

/** ISO 4217 currencies that don't have two decimals. Browsers disagree on some, so not taken from Intl. */
const DECIMALS: Record<string, number> = {
  BIF: 0, CLP: 0, DJF: 0, GNF: 0, ISK: 0, JPY: 0, KMF: 0, KRW: 0, PYG: 0, RWF: 0, UGX: 0, VND: 0, VUV: 0, XAF: 0, XOF: 0, XPF: 0,
  BHD: 3, IQD: 3, JOD: 3, KWD: 3, LYD: 3, OMR: 3, TND: 3,
};
export const decimalsOf = (currency: string) => DECIMALS[currency] ?? 2;

/** Minor units as plain decimal text, for an input field: 150050 → "1500.50", 150000 → "1500". */
export function toText(minor: number, currency: string): string {
  const decimals = decimalsOf(currency);
  const digits = String(Math.abs(minor)).padStart(decimals + 1, '0');
  const whole = digits.slice(0, digits.length - decimals);
  const fraction = digits.slice(digits.length - decimals);
  return (minor < 0 ? '-' : '') + (Number(fraction) ? `${whole}.${fraction}` : whole);
}

/** Text the user typed as minor units, or null if it isn't an amount in this currency. */
export function toMinor(text: string, currency: string): number | null {
  const decimals = decimalsOf(currency);
  const match = /^(-?)(\d*)(?:\.(\d*))?$/.exec(text.replace(/[\s,]/g, ''));
  if (!match || !(match[2] || match[3])) return null;
  const fraction = match[3] ?? '';
  if (/[1-9]/.test(fraction.slice(decimals))) return null;
  const minor = Number((match[2] || '0') + fraction.slice(0, decimals).padEnd(decimals, '0'));
  if (!Number.isSafeInteger(minor)) return null;
  return match[1] && minor ? -minor : minor;
}

const formats = new Map<string, Intl.NumberFormat>();
function format(currency: string, decimals: number, compact: boolean) {
  const key = `${currency}${decimals}${compact}`;
  // “Rs” instead of “PKR”. Others keep the locale's own symbol, so A$ and US$ stay apart.
  const currencyDisplay = currency === 'PKR' ? 'narrowSymbol' : 'symbol';
  let f = formats.get(key);
  if (!f) {
    f = new Intl.NumberFormat(undefined, compact
      ? { style: 'currency', currency, currencyDisplay, notation: 'compact', maximumFractionDigits: 1 }
      : { style: 'currency', currency, currencyDisplay, minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    formats.set(key, f);
  }
  return f;
}

/** For reading: Rs 1,500 or Rs 1,500.50. Decimals appear only when there are any, unless `exact`. */
export function money(minor: number, currency: string, { exact = false } = {}): string {
  const text = toText(minor, currency);
  // Intl formats a decimal string without losing digits.
  return format(currency, exact || text.includes('.') ? decimalsOf(currency) : 0, false).format(text as Intl.StringNumericLiteral);
}

/** The number alone, for tables whose heading names the currency. */
export function plainMoney(minor: number, currency: string): string {
  const text = toText(minor, currency);
  const decimals = text.includes('.') ? decimalsOf(currency) : 0;
  return new Intl.NumberFormat(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(text as Intl.StringNumericLiteral);
}

export const compactMoney = (minor: number, currency: string) =>
  format(currency, 0, true).format(toText(minor, currency) as Intl.StringNumericLiteral);
