const names = new Intl.DisplayNames(undefined, { type: 'currency' });
const regions = new Intl.DisplayNames(undefined, { type: 'region' });

/** The launch markets and other common choices first, then everything else by name. */
const COMMON = ['PKR', 'AUD', 'USD', 'EUR', 'GBP', 'AED', 'SAR', 'INR', 'CAD', 'NZD'];
const others = Intl.supportedValuesOf('currency').filter((c) => !COMMON.includes(c));
const option = (code: string) => ({ code, label: `${code} · ${names.of(code) ?? code}` });
export const CURRENCIES = [...COMMON.map(option), ...others.map(option)];

/** Countries offered at sign-up, with the currency and the first month of the financial year each one suggests. */
export const COUNTRIES = ([
  ['PK', 'PKR', 7], ['AU', 'AUD', 7], ['AE', 'AED', 1], ['CA', 'CAD', 1], ['DE', 'EUR', 1], ['FR', 'EUR', 1], ['GB', 'GBP', 4],
  ['IE', 'EUR', 1], ['IN', 'INR', 4], ['NZ', 'NZD', 4], ['SA', 'SAR', 1], ['US', 'USD', 1],
] as const).map(([code, currency, yearStart]) => ({ code: code as string, currency: currency as string, yearStart: yearStart as number, label: regions.of(code) ?? code }));

export const localTimezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
export const guessCountry = () => {
  const zone = localTimezone();
  return zone.startsWith('Australia/') ? 'AU' : zone === 'Asia/Karachi' ? 'PK' : (COUNTRIES.find((c) => navigator.language.endsWith(`-${c.code}`))?.code ?? 'PK');
};
