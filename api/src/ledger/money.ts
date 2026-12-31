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
