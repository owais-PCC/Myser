/** Four or five round steps that cover the values and zero. `unit` is one whole unit of the currency. */
export function scale(values: number[], unit: number): { ticks: number[]; position: (value: number) => number } {
  const low = Math.min(0, ...values);
  const high = Math.max(0, ...values);
  const target = Math.max((high - low) / unit / 4, 1);
  const power = 10 ** Math.floor(Math.log10(target));
  const step = [1, 2, 2.5, 5, 10].map((n) => n * power).find((n) => n >= target && Number.isInteger(n))! * unit;
  const first = Math.floor(low / step);
  const last = Math.max(Math.ceil(high / step), first + 1);
  const ticks = Array.from({ length: last - first + 1 }, (_, i) => (first + i) * step);
  return { ticks, position: (value) => ((value / step - first) / (last - first)) * 100 };
}
