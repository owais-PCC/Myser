// Turns the words of a PDF statement into rows and columns. The apps read the PDF itself, so the file and its password never leave the device (ADR-038).
import { invalid } from '../lib/errors.ts';
import { readAmount, readDate } from './statement.ts';

/** Where a word stands on its page, in points from the top left: x, baseline, width, text. */
type Word = { x: number; y: number; end: number; text: string };
type Row = { y: number; words: Word[] };
type Token = { x: number; end: number; text: string };
type Kind = 'date' | 'description' | 'money_out' | 'money_in' | 'amount' | 'balance' | 'direction';

const MAX_PAGES = 60;
const MAX_WORDS = 60_000;

export const isPdfWords = (text: string) => /^\s*\{\s*"pages"\s*:/.test(text);

function pagesOf(text: string): Word[][] {
  let pages: unknown;
  try {
    pages = (JSON.parse(text) as { pages: unknown }).pages;
  } catch { /* reported below */ }
  const isWord = (w: unknown): w is [number, number, number, string] => Array.isArray(w) && w.length === 4 && w.slice(0, 3).every((n) => Number.isFinite(n)) && typeof w[3] === 'string';
  if (!Array.isArray(pages) || !pages.every((p) => Array.isArray(p) && p.every(isWord))) throw invalid('content', 'Must be {"pages": [[[x, y, width, "word"], …], …]}');
  if (pages.length > MAX_PAGES || pages.reduce((n: number, p) => n + p.length, 0) > MAX_WORDS) throw invalid('content', `This PDF is too long. Download a shorter period from your bank.`);
  return (pages as [number, number, number, string][][]).map((p) => p.map(([x, y, width, word]) => ({ x, y, end: x + width, text: word.trim() })).filter((w) => w.text));
}

function rowsOf(words: Word[]): Row[] {
  const rows: Row[] = [];
  for (const word of [...words].sort((a, b) => a.y - b.y)) {
    const row = rows.at(-1);
    if (row && word.y - row.y <= 3) row.words.push(word);
    else rows.push({ y: word.y, words: [word] });
  }
  for (const row of rows) row.words.sort((a, b) => a.x - b.x);
  return rows;
}

const letter = (words: Word[]) => {
  const sizes = words.map((w) => (w.end - w.x) / w.text.length).sort((a, b) => a - b);
  return sizes[sizes.length >> 1] || 5;
};
/** Words with no more than a space between them. */
function phrases(words: Word[], gap: number): Token[] {
  const out: Token[] = [];
  for (const w of words) {
    const last = out.at(-1);
    if (last && w.x - last.end < gap) [last.end, last.text] = [w.end, `${last.text} ${w.text}`];
    else out.push({ x: w.x, end: w.end, text: w.text });
  }
  return out;
}

// ---------------------------------------------------------------- what stands above the columns

const HEADS: [Kind, RegExp][] = [
  ['balance', /\bbalance\b|\bsaldo\b/i],
  ['money_out', /debits?\b|withdraw|money out|paid out|payments? out|\bdr\b|^out$/i],
  ['money_in', /credits?\b(?! card| limit)|deposit|money in|paid in|payments? in|\bcr\b|^in$/i],
  ['amount', /amount|^value$/i],
  ['date', /\bdate\b/i],
  ['description', /desc|narrat|particular|details?\b|transactions?$|merchant|remarks?|reference/i],
];
const kindOf = (text: string): Kind | undefined => {
  if (/(debit|dr) ?\/ ?(credit|cr)|(credit|cr) ?\/ ?(debit|dr)/i.test(text)) return /amount/i.test(text) ? 'amount' : 'direction';
  return HEADS.find(([, pattern]) => pattern.test(text))?.[0];
};

type Head = Token & { kind: Kind };
function headOf(row: Row, gap: number): Head[] {
  if (row.words.length > 30 || row.words.some((w) => MONEY.test(w.text))) return [];
  const heads = phrases(row.words, gap).flatMap((cell): Head[] => {
    // Narrow columns leave no more than a space between their names.
    const inside = row.words.filter((w) => w.x >= cell.x && w.end <= cell.end).flatMap((w) => { const kind = kindOf(w.text); return kind ? [{ ...w, kind }] : []; });
    if (new Set(inside.map((w) => w.kind)).size > 1 && !inside.some((w) => w.kind === 'amount')) return inside;
    const kind = kindOf(cell.text);
    return kind ? [{ ...cell, kind }] : [];
  });
  const kinds = new Set(heads.map((h) => h.kind));
  const money = ['money_out', 'money_in', 'amount', 'balance'].some((k) => kinds.has(k as Kind));
  return money && kinds.size > 1 && (kinds.has('date') || kinds.has('description') || kinds.size > 2) ? heads : [];
}

// ---------------------------------------------------------------- what is in a row

/** An amount always shows its cents, or groups its thousands. That tells it from a reference number. */
const MONEY = /^[-+−–(]?(?:Rs\.?|[A-Z]{3}|[A-Z]{0,2}\p{Sc})?[-+−–(]?(?:\d{1,3}(?:[,.'’]\d{2,3})+|\d+)(?:[.,]\d{2,3})?\)?[-+]?(?:CR|DR)?\)?$/u;
const isMoney = (text: string) => MONEY.test(text) && /[.,'’]\d/.test(text) && readAmount(text, 3) !== null && !readDate(text, 'dmy') && !readDate(text, 'mdy');

const SHORT_DATE = /^(?:(\d{1,2})[-/. ]?([A-Za-z]{3,9})|([A-Za-z]{3,9})[-. ]?(\d{1,2})|(\d{1,2})[-/](\d{1,2}))\.?$/;
const MONTH = /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i;
const isShort = (text: string) => {
  const m = SHORT_DATE.exec(text);
  return Boolean(m && (m[5] ? Number(m[5]) <= 31 && Number(m[6]) <= 31 : MONTH.test(m[2] ?? m[3]!)));
};
const isFull = (text: string) => readDate(text, 'dmy') !== null || readDate(text, 'mdy') !== null;

/** The date at the start of some words, and how many words it takes. */
function dateAt(words: Word[], short: boolean): { text: string; words: number } | null {
  for (let n = Math.min(4, words.length); n > 0; n--) {
    const text = words.slice(0, n).map((w) => w.text).join(' ');
    if (text.length <= 24 && (isFull(text) || (short && isShort(text)))) return { text, words: n };
  }
  return null;
}

const ENDS = /^(grand |sub ?)?totals?\b|^page \d|^(end of|\*+ ?end)|^statement (period|date)/i;
const BALANCE = /^(opening|closing|previous|new|starting|ending|available|current)? ?balance\b|^balance (brought|carried|b|c)|brought forward|carried forward|^b\/?f\b|^c\/?f\b/i;

/** Rows as a CSV file would have them, with the names of the columns. */
export function readPdf(text: string, today: string): { names: string[]; rows: string[][] } {
  const pages = pagesOf(text);
  const words = pages.flat();
  if (!words.length) throw invalid('content', 'This PDF holds a picture, not text. Download the statement itself from your bank, not a scan or a photo.');
  const size = letter(words);
  const gap = size * 1.3;
  const rows = pages.map(rowsOf);

  // Balances often show the year where the lines between them don't.
  const starts = rows.flat().filter((r) => r.words.some((w) => isMoney(w.text)) && !r.words.some((w) => /^balance$/i.test(w.text))).map((r) => dateAt(r.words, true)).filter((d) => d !== null);
  const short = starts.filter((d) => !isFull(d.text)).length > starts.filter((d) => isFull(d.text)).length;
  // "03 Dec" gets its year from the dates of the whole statement.
  const last = !short ? today : rows.flat().flatMap((r) => r.words.flatMap((_, i) => {
    const found = dateAt(r.words.slice(i), false);
    return found ? readDate(found.text, 'dmy') ?? readDate(found.text, 'mdy') ?? [] : [];
  })).filter((d) => d <= today).sort().at(-1) ?? today;
  const withYear = (date: string) => {
    if (isFull(date)) return date;
    const spaced = date.replace(/^(\d{1,2})[-/. ]?([A-Za-z]+)\.?$/, '$1 $2').replace(/^([A-Za-z]+)[-. ]?(\d{1,2})$/, '$2 $1').replace(/^(\d{1,2})[-/](\d{1,2})$/, '$1/$2');
    const join = (year: number) => `${spaced}${spaced.includes('/') ? '/' : ' '}${year}`;
    const year = Number(last.slice(0, 4));
    const read = readDate(join(year), 'dmy') ?? readDate(join(year), 'mdy');
    return join(read && Date.parse(read) > Date.parse(last) + 7 * 86_400_000 ? year - 1 : year);
  };

  // The first row of names counts for every page, unless a page has its own.
  const heads = rows.map((page) => page.map((row) => ({ row, cells: headOf(row, gap) })).filter((h) => h.cells.length).sort((a, b) => b.cells.length - a.cells.length)[0]);
  const common = heads.find(Boolean);
  const isCash = (h: Head) => h.kind !== 'date' && h.kind !== 'description' && h.kind !== 'direction';
  let columns: { name: string; kind?: Kind }[] = (common?.cells ?? []).filter(isCash).map((h) => ({ name: h.text, kind: h.kind }));

  type Entry = { date: string; text: string[]; cash: Token[]; y: number; page: number; note?: 'balance' };
  const entries: Entry[] = [];
  rows.forEach((page, p) => {
    const head = heads[p] ?? common;
    const top = heads[p]?.row.y ?? -1;
    const cash = (head?.cells ?? []).filter(isCash);
    const near = (t: Token) => !cash.length || cash.some((h) => distance(t, h) < size * 9);
    let now: Entry | undefined;
    let [date, middle] = [entries.at(-1)?.date ?? '', 0];
    for (const row of page) {
      if (row.y <= top) continue;
      let rest = row.words;
      const found = dateAt(rest, short);
      if (found) {
        middle = rest[found.words - 1]!.end;
        rest = rest.slice(found.words);
        // The day it was booked often follows. Before a word it may also belong to the text, and then little is lost.
        const second = dateAt(rest, short);
        if (second && rest.length > second.words) rest = rest.slice(second.words);
      }
      const money = moneyIn(rest, gap).filter(near);
      const text = rest.filter((w) => !money.some((m) => w.x >= m.x && w.end <= m.end)).map((w) => w.text).join(' ');
      if (!found && ENDS.test(text)) {
        now = undefined;
        continue;
      }
      if (BALANCE.test(text)) {
        if (money.length) entries.push({ date: found ? withYear(found.text) : date, text: [text], cash: money.slice(-1), y: row.y, page: p, note: 'balance' });
        now = undefined;
      } else if (found) {
        date = withYear(found.text);
        now = { date, text: text ? [text] : [], cash: money, y: row.y, page: p };
        entries.push(now);
      } else if (money.length && now && !now.cash.length) {
        // The amount stands on the last line of what it is about.
        now.cash = money;
        if (text) now.text.push(text);
        now.y = row.y;
      } else if (money.length && text && date && (now || entries.length)) {
        // A date above several lines counts for all of them.
        now = { date, text: [text], cash: money, y: row.y, page: p };
        entries.push(now);
      } else if (!money.length && now && row.y - now.y < size * 4.2 && rest[0]!.x > middle - size * 2 && now.text.length < 6) {
        now.text.push(text);
        now.y = row.y;
      } else now = undefined;
    }
  });
  const useful = entries.filter((e) => e.cash.length);

  const place = new Map<Token, number>();
  if (columns.length) {
    for (const e of useful) {
      const cells = ((heads[e.page] ?? common)!.cells).filter(isCash);
      for (const t of e.cash) {
        const nearest = cells.map((h) => ({ h, d: distance(t, h) })).sort((a, b) => a.d - b.d)[0]!.h;
        place.set(t, e.note ? columns.findLastIndex((c) => c.kind === 'balance') : columns.findIndex((c) => c.name === nearest.text && c.kind === nearest.kind));
      }
    }
  } else {
    // Without names: the column furthest to the right is the balance if another one stands beside it, and the rest is the amount.
    const rights = useful.filter((e) => e.cash.length > 1).map((e) => e.cash.at(-1)!.end);
    const edge = rights.length > useful.length / 3 ? rights.sort((a, b) => a - b)[rights.length >> 1]! : Infinity;
    columns = edge === Infinity ? [{ name: 'Amount' }] : [{ name: 'Amount' }, { name: 'Balance' }];
    for (const e of useful) for (const t of e.cash) place.set(t, e.note || Math.abs(t.end - edge) < size * 4 ? columns.length - 1 : 0);
  }
  return {
    names: ['Date', 'Description', ...columns.map((c) => c.name)],
    rows: useful.map((e) => [e.date, e.text.join(' '), ...columns.map((_, i) => e.cash.find((t) => place.get(t) === i)?.text ?? '')]),
  };
}

/** How far an amount is from the name of a column. They share a side or the middle. */
const distance = (t: Token, h: Token) => Math.min(Math.abs(t.end - h.end), Math.abs(t.x - h.x), Math.abs(t.x + t.end - h.x - h.end) / 2);

/** The amounts in a row, with the sign, currency or "CR" that stands beside them. */
function moneyIn(words: Word[], gap: number): Token[] {
  const out: Token[] = [];
  words.forEach((w, i) => {
    if (!isMoney(w.text)) return;
    const token = { x: w.x, end: w.end, text: w.text };
    const [before, after] = [words[i - 1], words[i + 1]];
    if (before && w.x - before.end < gap && /^(?:[-+−–]|Rs\.?|\p{Sc}|[-+−–]?(?:Rs\.?|\p{Sc}))$/iu.test(before.text)) [token.x, token.text] = [before.x, before.text + token.text];
    if (after && after.x - w.end < gap * 1.5 && /^(CR|DR|DB|-)\.?$/i.test(after.text)) [token.end, token.text] = [after.end, token.text + after.text];
    out.push(token);
  });
  return out;
}
