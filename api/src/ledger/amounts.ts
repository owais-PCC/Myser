// Amounts of invoice and bill lines. The web app uses this same file to show totals while someone types
// (ADR-027), so it must not import anything. What the server calculates is what counts.

/** ISO 4217 currencies that don't have two decimals. */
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
