// Reads the files banks let people download. Knows nothing about the books or the database.
import { ApiError, invalid } from '../lib/errors.ts';
import { MAX_MINOR } from '../ledger/money.ts';
import { DECIMALS } from '../ledger/amounts.ts';
import { isCurrency } from '../lib/util.ts';
import { isMarkup, readExcel, readMarkup } from './excel.ts';
import { isPdfWords, readPdf } from './pdf.ts';

/** Where a file with columns keeps what. Column numbers start at 0. */
export type Columns = {
  date: number | null;
  description: number | null;
  /** One column for both directions, or one for each. */
  amount: number | null;
  money_in: number | null;
  money_out: number | null;
  /** Says debit or credit next to an amount that has no sign. */
  direction: number | null;
  day_order: 'dmy' | 'mdy';
  /** The file shows money going out as a plain amount and money coming in as a negative one. Many cards do. */
  reversed: boolean;
  /** What was left after each line. */
  balance: number | null;
  /** The amounts have no sign, and whether the balance went up or down says what each one is. */
  by_balance: boolean;
};
/** `amount` is negative when money went out. */
export type StatementLine = { date: string; description: string; amount: number };
export type Statement = {
  format: 'csv' | 'ofx' | 'excel' | 'pdf';
  columns: Columns | null;
  /** What the columns are called, and what the first line has in them. */
  names: string[];
  examples: string[];
  lines: StatementLine[];
  /** Rows that have no date or no amount, such as totals. */
  skipped: number;
  /** The last balance the file shows, as people say it: what is there, or for a card what is owed. */
  closing: { date: string; amount: number } | null;
  /** How often the amounts didn't lead from one balance to the next. Null without balances. */
  misfits: number | null;
};
export type Hints = { currency: string; /** ISO country, for dates such as 03/04/2026. */ country: string; card: boolean; today: string; columns?: Columns; /** What was used for an earlier file, if its columns are the same. */ remembered?: (names: string[]) => Columns | undefined };

export const MAX_STATEMENT_BYTES = 1024 * 1024;
export const MAX_STATEMENT_LINES = 2000;
const MAX_COLUMNS = 40;

export async function readStatement(data: Uint8Array, hints: Hints): Promise<Statement> {
  if (data.byteLength > MAX_STATEMENT_BYTES) throw new ApiError('too_large', 'The file is over 1 MB. Download a shorter period from your bank.');
  const statement = await read(data, hints);
  if (statement.lines.length > MAX_STATEMENT_LINES) throw new ApiError('too_large', `The file has more than ${MAX_STATEMENT_LINES} lines. Download a shorter period from your bank.`);
  return statement;
}

async function read(data: Uint8Array, hints: Hints): Promise<Statement> {
  const start = String.fromCharCode(...data.subarray(0, 8));
  if (start.startsWith('PK') || start.startsWith('\xD0\xCF\x11\xE0')) return readCells(mostLines(await readExcel(data)), 'excel', hints);
  if (start.startsWith('%PDF')) throw invalid('content', 'Send the words of a PDF, not the PDF itself. If you see this in the app, update it.');
  const text = decode(data);
  if (text.includes('\0')) throw invalid('content', 'This file can’t be read. Choose CSV, Excel, PDF or OFX when you download it from your bank.');
  if (isPdfWords(text)) {
    const { names, rows } = readPdf(text, hints.today);
    return readTable(rows, names, 'pdf', hints);
  }
  if (/<OFX>/i.test(text)) return readOfx(text, hints);
  return isMarkup(text) ? readCells(mostLines(readMarkup(text)), 'excel', hints) : readCells(rowsOf(text), 'csv', hints);
}

function decode(data: Uint8Array): string {
  if (data[0] === 0xff && data[1] === 0xfe) return new TextDecoder('utf-16le').decode(data);
  if (data[0] === 0xfe && data[1] === 0xff) return new TextDecoder('utf-16be').decode(data);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    return new TextDecoder('windows-1252').decode(data);
  }
}

const tidy = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, 300);

// ---------------------------------------------------------------- amounts and dates

/** Reads "1,234.50", "1.234,50", "(12.00)", "12.00-", "Rs 1,00,000" and "55.00 DR". Null if it is anything else. */
export function readAmount(text: string, digits: number): number | null {
  let rest = text.replace(/[\s\u00a0\u202f'’]/g, '').replace(/[−–]/g, '-');
  let sign = 1;
  const side = /(DR|CR|DB)\.?$/i.exec(rest);
  if (side) {
    sign = /^C/i.test(side[1]!) ? 1 : -1;
    rest = rest.slice(0, side.index);
  }
  const unit = (found: string, before = '', name = '', after = '') => (!/^[A-Z]{3}$/i.test(name) || isCurrency(name.toUpperCase()) ? before + after : found);
  rest = rest.replace(/^([+-]?)(Rs\.?|[A-Z]{3}|[A-Z]{0,2}\p{Sc})([+-]?)(?=[\d.,(])/iu, (found, before, name, after) => unit(found, before, name, after))
    .replace(/(?<=[\d)-])([A-Z]{3}|\p{Sc})$/iu, (found, name) => unit(found, '', name));
  const inside = /^\((.+)\)$/.exec(rest);
  if (inside) [rest, sign] = [inside[1]!, -sign];
  const signs = /^([+-]?)([\d.,]+)([+-]?)$/.exec(rest);
  if (!signs || (signs[1] && signs[3])) return null;
  if ((signs[1] || signs[3]) === '-') sign = -sign;
  const number = signs[2]!;
  const [comma, dot] = [number.lastIndexOf(','), number.lastIndexOf('.')];
  let point = -1;
  if (comma >= 0 && dot >= 0) point = Math.max(comma, dot);
  else if (comma >= 0 || dot >= 0) {
    const at = Math.max(comma, dot);
    const mark = number[at]!;
    const after = number.length - at - 1;
    const single = number.indexOf(mark) === at;
    // "1,234" and, in a currency with cents, "1.234" are thousands. So is anything with the mark twice.
    const thousands = after === 3 && /^[1-9]\d{0,2}$/.test(number.slice(0, number.indexOf(mark))) && digits !== 3;
    if (single && !thousands) point = at;
  }
  const whole = (point < 0 ? number : number.slice(0, point)).replace(/[.,]/g, '') || '0';
  const part = point < 0 ? '' : number.slice(point + 1);
  if (!/^\d*$/.test(part) || /[1-9]/.test(part.slice(digits)) || whole.length > 13) return null;
  const minor = Number(whole + part.slice(0, digits).padEnd(digits, '0'));
  return minor > MAX_MINOR ? null : minor === 0 ? 0 : sign * minor;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const TIME = String.raw`(?:[T ,]+\d{1,2}[:.]\d{2}.*)?`;
const YEAR_FIRST = new RegExp(String.raw`^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})${TIME}$`);
const PACKED = /^((?:19|20)\d{2})(\d{2})(\d{2})(?:\d{6})?$/;
const NUMBERS = new RegExp(String.raw`^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4}|\d{2})${TIME}$`);
const DAY_NAMED = new RegExp(String.raw`^(?:[A-Za-z]{3,9},? )?(\d{1,2})[-/. ]?([A-Za-z]{3,9})[-/., ]*(\d{4}|\d{2})${TIME}$`);
const NAMED_DAY = new RegExp(String.raw`^(?:[A-Za-z]{3,9},? )?([A-Za-z]{3,9})[-. ]?(\d{1,2})[-., ]+(\d{4}|\d{2})${TIME}$`);

function calendar(y: string, m: number, d: number): string | null {
  const year = y.length === 2 ? 2000 + Number(y) : Number(y);
  const day = new Date(Date.UTC(year, m - 1, d));
  return year >= 1990 && year < 2100 && day.getUTCMonth() === m - 1 && day.getUTCDate() === d ? day.toISOString().slice(0, 10) : null;
}

export function readDate(text: string, order: 'dmy' | 'mdy'): string | null {
  const value = text.trim().replace(/\s+/g, ' ');
  const month = (name: string) => MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;
  let m = YEAR_FIRST.exec(value) ?? PACKED.exec(value);
  if (m) return calendar(m[1]!, Number(m[2]), Number(m[3]));
  if ((m = NUMBERS.exec(value))) return order === 'dmy' ? calendar(m[3]!, Number(m[2]), Number(m[1])) : calendar(m[3]!, Number(m[1]), Number(m[2]));
  if ((m = DAY_NAMED.exec(value))) return calendar(m[3]!, month(m[2]!), Number(m[1]));
  if ((m = NAMED_DAY.exec(value))) return calendar(m[3]!, month(m[1]!), Number(m[2]));
  return null;
}
const isDate = (text: string) => readDate(text, 'dmy') !== null || readDate(text, 'mdy') !== null;

// ---------------------------------------------------------------- OFX, also called QFX or Money

function readOfx(text: string, { currency, card }: Hints): Statement {
  const field = (block: string, tag: string) => {
    const value = new RegExp(`<${tag}>([^<\\r\\n]*)`, 'i').exec(block)?.[1] ?? '';
    return value.replace(/&(lt|gt|quot|apos|nbsp|#39);/gi, (_, n: string) => ({ lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" })[n.toLowerCase()]!).replace(/&amp;/gi, '&').trim();
  };
  const unit = field(text, 'CURDEF').toUpperCase();
  if (unit && unit !== currency) throw invalid('content', `This statement is in ${unit}, and the account is in ${currency}`);
  const lines: StatementLine[] = [];
  let skipped = 0;
  for (const part of text.split(/<STMTTRN>/i).slice(1)) {
    const block = part.split(/<\/STMTTRN>|<\/BANKTRANLIST>/i)[0]!;
    const date = readDate(field(block, 'DTPOSTED').slice(0, 8), 'dmy');
    const amount = readAmount(field(block, 'TRNAMT'), (DECIMALS[currency] ?? 2));
    const [name, memo] = [field(block, 'NAME'), field(block, 'MEMO')];
    if (!date || !amount) skipped++;
    else lines.push({ date, amount, description: tidy(!memo || name.includes(memo) ? name : memo.startsWith(name) ? memo : `${name} ${memo}`) });
  }
  const ledger = text.split(/<LEDGERBAL>/i)[1] ?? '';
  const [left, day] = [readAmount(field(ledger, 'BALAMT'), DECIMALS[currency] ?? 2), readDate(field(ledger, 'DTASOF').slice(0, 8), 'dmy')];
  // What is owed on a card is a negative balance here.
  const closing = left === null || !day ? null : { date: day, amount: card ? -left || 0 : left };
  return { format: 'ofx', columns: null, names: [], examples: [], lines, skipped, closing, misfits: null };
}

// ---------------------------------------------------------------- rows and columns

/** Splits text into rows and cells. Cells in quotes may hold the separator and line breaks. */
export function splitCsv(text: string, mark: string): string[][] {
  const rows: string[][] = [];
  let [row, cell, quoted] = [[] as string[], '', false];
  const endCell = () => {
    if (row.length < MAX_COLUMNS) row.push(cell.trim());
    cell = '';
  };
  const endRow = () => {
    endCell();
    if (row.some(Boolean)) rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') cell += text[++i];
      else quoted = false;
    } else if (c === '"' && !cell.trim()) [quoted, cell] = [true, ''];
    else if (c === mark) endCell();
    else if (c === '\n' || c === '\r') endRow();
    else cell += c;
  }
  endRow();
  return rows;
}

const BALANCE = /balance|saldo/i;
const isAmount = (text: string) => /\d/.test(text) && readAmount(text, 6) !== null;
/** A row about money: it has a date and an amount that isn't that date. */
const isLine = (row: string[]) => row.some(isDate) && row.some((cell) => !isDate(cell) && isAmount(cell));

const rowsOf = (text: string) => mostLines([',', ';', '\t', '|'].map((mark) => splitCsv(text, mark)));
/** The way of reading it, or the sheet of a workbook, that has the most rows about money. */
function mostLines(ways: string[][][]): string[][] {
  let best: { rows: string[][]; score: number } = { rows: [], score: -1 };
  for (const rows of ways) {
    const score = rows.slice(0, 200).filter((r) => r.length > 1 && isLine(r)).length;
    if (score > best.score) best = { rows, score };
  }
  return best.rows;
}

const MEANING: [keyof Columns, RegExp][] = [
  ['balance', BALANCE],
  ['date', /^((transaction|trans|txn|tran|booking|posting|posted|post|value|entry|completed|started)[ ._-]*)?date\b|^(datum|fecha|buchungstag|data)\b/i],
  ['money_out', /debit|withdraw|money ?out|paid ?out|spent|outflow|\bdr\b|payments?$|^out$/i],
  ['money_in', /credit(?! ?card)|deposit|money ?in|paid ?in|received|inflow|\bcr\b|^in$/i],
  ['amount', /amount|betrag|importe|montant|value$|\bamt\b/i],
  ['description', /desc|narrat|particular|detail|memo|payee|merchant|remark|name|text|reference/i],
  ['direction', /^(type|dr ?\/ ?cr|cr ?\/ ?dr|d ?\/ ?c|c ?\/ ?d|direction|sign|indicator)\b/i],
];
const WAY_OUT = /^(d|dr|db|debit|withdrawal|out|-)\.?$/i;
const WAY_IN = /^(c|cr|credit|deposit|in|\+)\.?$/i;

/** Works out which column holds what, from the names and from what is in them. */
function guess(names: string[], rows: string[][], hints: Hints): Columns {
  const width = names.length;
  const all = Array.from({ length: width }, (_, i) => i);
  const filled = (i: number) => rows.map((r) => r[i] ?? '').filter(Boolean);
  const share = (i: number, test: (cell: string) => boolean) => {
    const cells = filled(i);
    return cells.length ? cells.filter(test).length / cells.length : 0;
  };
  const dates = all.filter((i) => share(i, isDate) > 0.8);
  const amounts = all.filter((i) => !dates.includes(i) && share(i, isAmount) > 0.8 && !BALANCE.test(names[i]!));
  const balance = all.find((i) => BALANCE.test(names[i]!) && !dates.includes(i) && share(i, isAmount) > 0.8) ?? null;
  const named = (what: keyof Columns, among: number[]) => {
    const pattern = MEANING.find(([name]) => name === what)![1];
    return among.find((i) => pattern.test(names[i]!)) ?? null;
  };
  const date = named('date', dates) ?? dates[0] ?? null;
  const direction = all.find((i) => filled(i).length > 0 && share(i, (c) => WAY_OUT.test(c) || WAY_IN.test(c)) === 1) ?? null;
  let amount = named('amount', amounts.filter((i) => !/debit|credit|withdraw|deposit/i.test(names[i]!)));
  let [moneyOut, moneyIn] = [named('money_out', amounts), named('money_in', amounts)];
  // An empty column for money in is a column all the same: nothing came in that month.
  if (moneyOut !== null && moneyIn === null) moneyIn = named('money_in', all.filter((i) => !filled(i).length));
  if (moneyIn !== null && moneyOut === null) moneyOut = named('money_out', all.filter((i) => !filled(i).length));
  if (moneyOut !== null && moneyIn !== null && moneyOut !== moneyIn) amount = null;
  else {
    [moneyOut, moneyIn] = [null, null];
    // Without names, a column with money going out is likelier than reference numbers or a balance.
    amount ??= amounts.find((i) => share(i, (c) => (readAmount(c, 6) ?? 0) < 0) > 0) ?? amounts.find((i) => share(i, (c) => /[.,]\d{2}\D*$/.test(c)) > 0.5) ?? amounts[0] ?? null;
  }
  const words = all.filter((i) => !dates.includes(i) && ![amount, moneyIn, moneyOut, direction, balance].includes(i));
  const length = (i: number) => filled(i).filter((c) => /\p{L}{2}/u.test(c)).reduce((n, c) => n + c.length, 0);
  const description = named('description', words.filter((i) => share(i, (c) => /\p{L}{2}/u.test(c)) > 0.5)) ?? [...words].sort((a, b) => length(b) - length(a))[0] ?? null;
  const amountsIn = amount === null ? [] : filled(amount).map((c) => readAmount(c, 6) ?? 0);
  const positive = amountsIn.filter((n) => n > 0).length;
  const columns: Columns = {
    date, description, amount, money_in: moneyIn, money_out: moneyOut, direction: amount === null ? null : direction,
    day_order: date === null ? 'dmy' : dayOrder(filled(date), hints.country),
    // A card is mostly spent from.
    reversed: hints.card && amount !== null && direction === null && positive > amountsIn.length / 2, balance, by_balance: false,
  };
  // Amounts without any sign only make sense together with the balance.
  if (amount !== null && balance !== null && direction === null && positive === amountsIn.length && positive > 1) {
    const found = signs(rows, { ...columns, by_balance: true }, hints);
    if (found.known > (rows.length - 1) * 0.6) return { ...columns, reversed: false, by_balance: true };
  }
  return columns;
}

/** Whether 03/04 is the third of April. The other dates in the file usually tell. */
function dayOrder(cells: string[], country: string): 'dmy' | 'mdy' {
  const usual = ['US', 'PH'].includes(country) ? 'mdy' : 'dmy';
  const [as, other] = [usual, usual === 'dmy' ? 'mdy' : 'dmy'] as const;
  const read = (order: 'dmy' | 'mdy') => cells.map((c) => readDate(c, order));
  const [first, second] = [read(as), read(other)];
  const bad = (dates: (string | null)[]) => dates.filter((d) => d === null).length;
  if (bad(first) !== bad(second)) return bad(first) < bad(second) ? as : other;
  // Both can be read. A statement is in order, and covers a short time.
  const jumps = (dates: (string | null)[]) => {
    const steps = dates.slice(1).map((d, i) => Math.sign(Date.parse(d ?? '') - Date.parse(dates[i] ?? '')));
    return Math.min(steps.filter((s) => s > 0).length, steps.filter((s) => s < 0).length);
  };
  return jumps(second) < jumps(first) ? other : as;
}

function readCells(rows: string[][], format: Statement['format'], hints: Hints): Statement {
  const first = rows.findIndex(isLine);
  if (first < 0) throw invalid('content', 'No dates and amounts were found in this file. Is it the statement with your transactions?');
  const body = rows.slice(first);
  const width = Math.max(...body.filter(isLine).map((r) => r.length));
  // The names stand right above the first line, unless the file has none.
  const above = rows[first - 1];
  const header = above && above.filter(Boolean).length > 1 && above.length >= width - 1 && !above.some(isDate) ? above : [];
  return readTable(body, Array.from({ length: width }, (_, i) => header[i]?.slice(0, 100) || `Column ${i + 1}`), format, hints);
}

function readTable(body: string[][], names: string[], format: Statement['format'], hints: Hints): Statement {
  const some = body.filter(isLine);
  if (!some.length) throw invalid('content', 'No dates and amounts were found in this file. Is it the statement with your transactions?');
  const width = names.length;
  const columns = hints.columns ?? hints.remembered?.(names) ?? guess(names, some, hints);
  for (const [name, at] of Object.entries(columns)) if (typeof at === 'number' && at >= width) throw invalid(`columns.${name}`, 'The file has no such column');
  const { amounts } = signs(body, columns, hints);
  const lines: StatementLine[] = [];
  const steps: Step[] = [];
  let skipped = 0;
  body.forEach((row, i) => {
    const cell = (at: number | null) => (at === null ? '' : row[at] ?? '');
    const date = readDate(cell(columns.date), columns.day_order);
    const amount = amounts[i]!;
    if (date && amount) lines.push({ date, amount, description: tidy(cell(columns.description)) });
    else skipped++;
    steps.push({ date, amount: date ? amount ?? 0 : 0, balance: readAmount(cell(columns.balance), DECIMALS[hints.currency] ?? 2) });
  });
  return { format, columns, names, examples: Array.from({ length: width }, (_, i) => (some[0]![i] ?? '').slice(0, 100)), lines, skipped, ...follow(steps, hints.card) };
}

/** The signed amount of every row, or null. `known` counts those whose sign came from the balance. */
function signs(rows: string[][], columns: Columns, hints: Hints): { amounts: (number | null)[]; known: number } {
  const digits = DECIMALS[hints.currency] ?? 2;
  const at = (row: string[]) => (i: number | null) => (i === null ? '' : row[i] ?? '');
  const amounts = rows.map((row) => amountIn(at(row), columns, digits));
  if (!columns.by_balance || columns.balance === null) return { amounts, known: 0 };
  const balances = rows.map((row) => readAmount(at(row)(columns.balance), digits));
  // Spending makes what is owed on a card larger. A file may start with the latest line.
  const way = hints.card && balances.filter((b) => (b ?? 0) > 0).length > rows.length / 2 ? -1 : 1;
  const tries = [-1, 1].map((step) => {
    let known = 0;
    const signed = amounts.map((amount, i) => {
      const [before, after] = [balances[i + step], balances[i]];
      if (!amount || before == null || after == null || Math.abs(after - before) !== Math.abs(amount)) return null;
      known++;
      return Math.sign(after - before) * way * Math.abs(amount);
    });
    return { signed, known };
  });
  const best = tries[1]!.known > tries[0]!.known ? tries[1]! : tries[0]!;
  // The first line has no balance before it. Most lines are spending, and the preview shows what was taken.
  const guessed = (amount: number | null, text: string) => (amount === null ? null : /deposit|credit|salary|received|refund|cash in/i.test(text) ? Math.abs(amount) : -Math.abs(amount));
  return { amounts: amounts.map((amount, i) => best.signed[i] ?? guessed(amount, at(rows[i]!)(columns.description))), known: best.known };
}

type Step = { date: string | null; amount: number; balance: number | null };
/** Goes from balance to balance, in whichever direction the file runs, and counts where the amounts between two don't explain the difference. */
function follow(steps: Step[], card: boolean): Pick<Statement, 'closing' | 'misfits'> {
  if (!steps.some((s) => s.balance !== null)) return { closing: null, misfits: null };
  const ways = [1, -1].flatMap((way) => [steps, [...steps].reverse()].map((run) => {
    let [total, misfits, since] = [0, 0, 0];
    let before: number | null = null;
    for (const { amount, balance } of run) {
      since += amount * way;
      if (balance === null) continue;
      if (before !== null) {
        total++;
        if (before + since !== balance) misfits++;
      }
      [before, since] = [balance, 0];
    }
    return { way, run, total, misfits, rest: since };
  }));
  const best = ways.sort((a, b) => a.misfits - b.misfits)[0]!;
  if (!best.total || best.misfits > best.total / 2) return { closing: null, misfits: best.total ? best.misfits : null };
  const end = best.run.findLast((s) => s.balance !== null)!;
  const date = best.run.findLast((s) => s.date)?.date;
  // With `way` 1 the balance grows with what comes in, so on a card it is negative while something is owed.
  return { closing: date && !best.rest ? { date, amount: (card ? -best.way : best.way) * end.balance! || 0 } : null, misfits: best.misfits };
}

/** Positive for money in. Null if the row has no amount. */
function amountIn(cell: (at: number | null) => string, c: Columns, digits: number): number | null {
  if (c.amount === null) {
    const [into, out] = [readAmount(cell(c.money_in), digits) ?? 0, readAmount(cell(c.money_out), digits) ?? 0];
    // Some banks write what went out as a negative amount, in its own column.
    return Math.abs(into) - Math.abs(out) || null;
  }
  const amount = readAmount(cell(c.amount), digits);
  if (amount === null) return null;
  const way = cell(c.direction);
  const signed = WAY_OUT.test(way) ? -Math.abs(amount) : WAY_IN.test(way) ? Math.abs(amount) : amount;
  return (c.reversed ? -signed : signed) || null;
}

// ---------------------------------------------------------------- who it was

const NOISE = /^(pos|ecom|e-com|debit|credit|card|visa|mastercard|purchase|payment|transaction|txn|trx|ref|reference|no|id|stan|auth|via|ibft|raast|ift|fund|funds|transfer|online|mobile|internet|banking|to|from|at|by|of|the|on)$/i;

/** The shop or person in a bank's text: "POS PURCHASE 441122 CAREEM RIDE KARACHI" becomes "Careem Ride Karachi". */
export function payeeIn(description: string): string {
  const words = description.split(/[\s*|/\\:,;_#]+/).filter((w) => w && !/\d{3}/.test(w) && !/^[\d\W]+$/u.test(w));
  while (words.length > 1 && NOISE.test(words[0]!)) words.shift();
  const text = words.join(' ').replace(/^[^\p{L}\d]+|[^\p{L}\d.)]+$/gu, '') || tidy(description);
  // Capitals only are hard to read.
  const calm = text === text.toUpperCase() ? text.toLowerCase().replace(/(^|[\s&(-])(\p{L})/gu, (_, before: string, letter: string) => before + letter.toUpperCase()) : text;
  return calm.slice(0, 200);
}

/** The same for every visit to one shop, whatever the bank adds around it. */
export const sameness = (text: string) => payeeIn(text).toLowerCase().replace(/[^\p{L}]+/gu, ' ').trim().slice(0, 100);
