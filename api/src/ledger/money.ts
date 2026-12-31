import { invalid } from '../lib/errors.ts';

export const MAX_MINOR = Number.MAX_SAFE_INTEGER;

/** Adds amounts and refuses a total too large to be exact. */
export function sum(amounts: readonly number[], path: string): number {
  const total = amounts.reduce((a, b) => a + BigInt(b), 0n);
  if (total > BigInt(MAX_MINOR) || total < -BigInt(MAX_MINOR)) throw invalid(path, 'The total is too large');
  return Number(total);
}

/**
 * Divides `total` in proportion to `weights` (all positive). The parts always add up to
 * `total`; leftover units go to the largest remainders, earliest first.
 */
export function allocate(total: number, weights: readonly number[]): number[] {
  const whole = weights.reduce((a, b) => a + BigInt(b), 0n);
  const parts = weights.map((w, i) => {
    const product = BigInt(total) * BigInt(w);
    return { i, share: product / whole, remainder: product % whole };
  });
  let left = BigInt(total) - parts.reduce((a, p) => a + p.share, 0n);
  for (const part of [...parts].sort((a, b) => (a.remainder === b.remainder ? a.i - b.i : a.remainder > b.remainder ? -1 : 1))) {
    if (left === 0n) break;
    part.share += 1n;
    left -= 1n;
  }
  return parts.map((p) => Number(p.share));
}

/** ISO 4217 currencies that don't have two decimals. web/src/lib/money.ts has the same list, and a test there compares them. */
export const DECIMALS: Record<string, number> = {
  BIF: 0, CLP: 0, DJF: 0, GNF: 0, ISK: 0, JPY: 0, KMF: 0, KRW: 0, PYG: 0, RWF: 0, UGX: 0, VND: 0, VUV: 0, XAF: 0, XOF: 0, XPF: 0,
  BHD: 3, IQD: 3, JOD: 3, KWD: 3, LYD: 3, OMR: 3, TND: 3,
};

/** Divides and rounds half away from zero. `by` is positive. */
export function divide(value: bigint, by: bigint): bigint {
  const size = value < 0n ? -value : value;
  const rounded = (2n * size + by) / (2n * by);
  return value < 0n ? -rounded : rounded;
}

const PLACES = 6;
/** "-1.5" as -1500000: a decimal of up to six places, scaled to a whole number. */
function scaled(text: string): bigint {
  const negative = text.startsWith('-');
  const [whole = '0', fraction = ''] = text.slice(negative ? 1 : 0).split('.');
  const value = BigInt(whole + fraction.padEnd(PLACES, '0'));
  return negative ? -value : value;
}

const PPM = 1_000_000n;

/** The amounts of one invoice or bill line. Tax is rounded here, once per line. */
export function lineAmounts(line: { quantity: string; unit_price: string }, currency: string, ratePpm: number, taxInclusive: boolean) {
  const unit = 10n ** BigInt(DECIMALS[currency] ?? 2);
  const typed = divide(scaled(line.quantity) * scaled(line.unit_price) * unit, 10n ** BigInt(2 * PLACES));
  const rate = BigInt(ratePpm);
  const tax = taxInclusive ? divide(typed * rate, PPM + rate) : divide(typed * rate, PPM);
  return { net: Number(taxInclusive ? typed - tax : typed), tax: Number(tax) };
}
