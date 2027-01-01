// Reads the cells of Excel files: .xlsx, the older .xls, and the web pages some banks call .xls. Only what statements need.
import { invalid } from '../lib/errors.ts';

const MAX_UNPACKED = 12 * 1024 * 1024;
const MAX_ROWS = 20_000;
const MAX_CELLS = 40;
const broken = () => invalid('content', 'This Excel file can’t be read. Open it and save it as CSV, then choose that.');
const locked = () => invalid('content', 'This Excel file has a password. Open it, save it without one, and choose that.');

type Sheet = string[][];
const put = (sheet: Sheet, row: number, column: number, text: string) => {
  if (row < MAX_ROWS && column < MAX_CELLS && text) (sheet[row] ??= [])[column] = text;
};
const filled = (sheet: Sheet): Sheet => Array.from(sheet, (row) => Array.from(row ?? [], (cell) => (cell ?? '').trim())).filter((row) => row.some(Boolean));

/** A number as text, without what binary fractions add. Days since 1900 become a date. */
function cellText(value: number, isDate: boolean, from1904: boolean): string {
  if (!Number.isFinite(value)) return '';
  if (!isDate) return String(Number(value.toFixed(6)));
  const day = Math.floor(value) + (from1904 ? 1462 : 0);
  return day < 1 || day > 73_050 ? '' : new Date(Date.UTC(1899, 11, 30) + day * 86_400_000).toISOString().slice(0, 10);
}
const DATE_FORMATS = new Set([14, 15, 16, 17, 22, 27, 28, 29, 30, 31, 36, 50, 51, 52, 53, 54, 55, 56, 57, 58]);
const isDateFormat = (id: number, code?: string) =>
  (code === undefined ? DATE_FORMATS.has(id) : /[dy]|mmm/i.test(code.split(';')[0]!.replace(/"[^"]*"|\\.|_.|\[[^\]]*\]|general/gi, '')));

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const plain = (text: string) => text.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, dec?: string, hex?: string, name?: string) => {
  const code = dec ? Number(dec) : hex ? parseInt(hex, 16) : 0;
  return name ? ENTITIES[name.toLowerCase()] ?? all : code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
});

export async function readExcel(data: Uint8Array): Promise<Sheet[]> {
  try {
    return (data[0] === 0x50 ? await readXlsx(data) : readXls(data)).map(filled);
  } catch (error) {
    if (error instanceof RangeError || error instanceof TypeError) throw broken();
    throw error;
  }
}

// ---------------------------------------------------------------- .xlsx: XML files in a zip

async function unzip(data: Uint8Array): Promise<(name: string) => Promise<string | null>> {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let end = data.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw broken();
  const files = new Map<string, { at: number; size: number; packed: boolean }>();
  let at = view.getUint32(end + 16, true);
  for (let n = view.getUint16(end + 10, true); n > 0 && view.getUint32(at, true) === 0x02014b50; n--) {
    const [nameSize, extra, comment] = [view.getUint16(at + 28, true), view.getUint16(at + 30, true), view.getUint16(at + 32, true)];
    files.set(new TextDecoder().decode(data.subarray(at + 46, at + 46 + nameSize)).replace(/^\//, '').toLowerCase(), {
      at: view.getUint32(at + 42, true), size: view.getUint32(at + 20, true), packed: view.getUint16(at + 10, true) === 8,
    });
    at += 46 + nameSize + extra + comment;
  }
  let room = MAX_UNPACKED;
  return async (name) => {
    const file = files.get(name.toLowerCase());
    if (!file) return null;
    const start = file.at + 30 + view.getUint16(file.at + 26, true) + view.getUint16(file.at + 28, true);
    const body = data.subarray(start, start + file.size);
    if (!file.packed) return new TextDecoder().decode(body);
    const decoder = new TextDecoder();
    let text = '';
    try {
      // A small file can unpack to a very large one, so this stops in time.
      const stream = new Blob([body as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      for await (const part of stream as unknown as AsyncIterable<Uint8Array>) {
        if ((room -= part.byteLength) < 0) throw invalid('content', 'This Excel file is too large. Download a shorter period from your bank.');
        text += decoder.decode(part, { stream: true });
      }
    } catch (error) {
      if (error instanceof Error && 'status' in error) throw error;
      throw broken();
    }
    return text + decoder.decode();
  };
}

const attribute = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
const texts = (xml: string) => plain([...xml.replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, '').matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([^<]*)</g)].map((m) => m[1]!).join(''));

async function readXlsx(data: Uint8Array): Promise<Sheet[]> {
  const file = await unzip(data);
  const [book, links, strings, styles] = [await file('xl/workbook.xml'), await file('xl/_rels/workbook.xml.rels'), await file('xl/sharedStrings.xml'), await file('xl/styles.xml')];
  if (!book) throw broken();
  const shared = [...(strings ?? '').matchAll(/<(?:\w+:)?si\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?si>)/g)].map((m) => texts(m[1] ?? ''));
  const codes = new Map([...(styles ?? '').matchAll(/<(?:\w+:)?numFmt\s[^>]*>/g)].map(([tag]) => [Number(attribute(tag, 'numFmtId')), plain(attribute(tag, 'formatCode') ?? '')]));
  const dated = [...(/<(?:\w+:)?cellXfs\b[\s\S]*?<\/(?:\w+:)?cellXfs>/.exec(styles ?? '')?.[0] ?? '').matchAll(/<(?:\w+:)?xf\b[^>]*>/g)]
    .map(([tag]) => Number(attribute(tag, 'numFmtId') ?? 0)).map((id) => isDateFormat(id, codes.get(id)));
  const from1904 = /date1904="(1|true)"/.test(book);
  const targets = new Map([...(links ?? '').matchAll(/<(?:\w+:)?Relationship\s[^>]*>/g)].map(([tag]) => [attribute(tag, 'Id'), attribute(tag, 'Target') ?? '']));
  const sheets: Sheet[] = [];
  for (const [tag] of [...book.matchAll(/<(?:\w+:)?sheet\s[^>]*>/g)].slice(0, 10)) {
    const target = targets.get(attribute(tag, 'r:id') ?? attribute(tag, '\\w+:id'));
    const xml = target && await file(target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`);
    if (!xml) continue;
    const sheet: Sheet = [];
    let [row, column] = [-1, -1];
    for (const m of xml.matchAll(/<(?:\w+:)?(row|c)\b([^>]*?)(?:\/>|>)/g)) {
      const at = attribute(m[2]!, 'r');
      if (m[1] === 'row') {
        [row, column] = [at ? Number(at) - 1 : row + 1, -1];
        continue;
      }
      const letters = at && /^[A-Z]+/.exec(at)?.[0];
      column = letters ? [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1 : column + 1;
      if (m[0].endsWith('/>') || column >= MAX_CELLS) continue;
      const start = m.index + m[0].length;
      const body = xml.slice(start, endOfCell(xml, start));
      const value = /<(?:\w+:)?v(?:\s[^>]*)?>([^<]*)</.exec(body)?.[1] ?? '';
      const type = attribute(m[2]!, 't') ?? 'n';
      put(sheet, row, column, type === 's' ? shared[Number(value)] ?? '' : type === 'inlineStr' ? texts(body) : type === 'd' ? value.slice(0, 10)
        : type !== 'n' ? (type === 'e' ? '' : plain(value)) : value === '' ? '' : cellText(Number(value), dated[Number(attribute(m[2]!, 's') ?? 0)] ?? false, from1904));
    }
    sheets.push(sheet);
  }
  return sheets;
}
function endOfCell(xml: string, start: number): number {
  const end = /<\/(?:\w+:)?c>/g;
  end.lastIndex = start;
  return end.exec(xml)?.index ?? xml.length;
}

// ---------------------------------------------------------------- .xls: records in a small file system

function streamsOf(data: Uint8Array): Map<string, Uint8Array> {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const size = 1 << view.getUint16(30, true);
  const mini = 1 << view.getUint16(32, true);
  const sector = (n: number) => data.subarray((n + 1) * size, (n + 2) * size);
  const numbers = (part: Uint8Array) => Array.from({ length: part.byteLength >> 2 }, (_, i) => new DataView(part.buffer, part.byteOffset).getUint32(i * 4, true));
  const maps = numbers(data.subarray(76, 512));
  for (let next = view.getUint32(68, true), n = 0; next < 0xfffffffa && n < 100; n++) {
    const more = numbers(sector(next));
    next = more.pop()!;
    maps.push(...more);
  }
  const fat = maps.filter((n) => n < 0xfffffffa).flatMap((n) => numbers(sector(n)));
  const chain = (start: number, table: number[], part: (n: number) => Uint8Array, length = Infinity) => {
    const parts: Uint8Array[] = [];
    let total = 0;
    for (let n = start; n < 0xfffffffa && total < length && total < MAX_UNPACKED; n = table[n] ?? 0xffffffff) {
      const piece = part(n);
      if (!piece.length) break;
      parts.push(piece);
      total += piece.length;
    }
    const all = new Uint8Array(Math.min(total, length));
    let at = 0;
    for (const p of parts) {
      all.set(p.subarray(0, all.length - at), at);
      at += p.length;
      if (at >= all.length) break;
    }
    return all;
  };
  const folder = chain(view.getUint32(48, true), fat, sector);
  const entries = Array.from({ length: folder.length >> 7 }, (_, i) => {
    const e = folder.subarray(i * 128, (i + 1) * 128);
    const v = new DataView(e.buffer, e.byteOffset, 128);
    return { name: new TextDecoder('utf-16le').decode(e.subarray(0, Math.max(0, v.getUint16(64, true) - 2))), type: e[66]!, start: v.getUint32(116, true), size: v.getUint32(120, true) };
  });
  const root = entries.find((e) => e.type === 5);
  const small = root ? chain(root.start, fat, sector, root.size) : new Uint8Array();
  const smallTable = numbers(chain(view.getUint32(60, true), fat, sector));
  const limit = view.getUint32(56, true);
  return new Map(entries.filter((e) => e.type === 2).map((e) => [e.name.toLowerCase(), e.size < limit
    ? chain(e.start, smallTable, (n) => small.subarray(n * mini, (n + 1) * mini), e.size) : chain(e.start, fat, sector, e.size)]));
}

/** A run of records as one, because long texts go on in the next record. Each of those starts with the width of its letters again. */
class Parts {
  #part = 0;
  #at = 0;
  readonly parts: Uint8Array[];
  constructor(parts: Uint8Array[]) {
    this.parts = parts;
  }
  get done() {
    return this.#part >= this.parts.length || (this.#part === this.parts.length - 1 && this.#at >= this.parts[this.#part]!.length);
  }
  byte(): number {
    while (this.#part < this.parts.length && this.#at >= this.parts[this.#part]!.length) [this.#part, this.#at] = [this.#part + 1, 0];
    if (this.#part >= this.parts.length) throw new RangeError('End of the record');
    return this.parts[this.#part]![this.#at++]!;
  }
  number(bytes: number): number {
    let n = 0;
    for (let i = 0; i < bytes; i++) n += this.byte() * 256 ** i;
    return n;
  }
  skip(bytes: number) {
    for (; bytes > 0; bytes--) this.byte();
  }
  text(length: number, codePage: TextDecoder | null): string {
    if (codePage) return codePage.decode(Uint8Array.from({ length }, () => this.byte()));
    const flags = this.byte();
    let wide = flags & 1;
    const runs = flags & 8 ? this.number(2) : 0;
    const extra = flags & 4 ? this.number(4) : 0;
    let text = '';
    for (let i = 0; i < length; i++) {
      if (this.#at >= this.parts[this.#part]!.length && this.#part + 1 < this.parts.length) {
        [this.#part, this.#at] = [this.#part + 1, 0];
        wide = this.byte() & 1;
      }
      text += String.fromCharCode(wide ? this.number(2) : this.byte());
    }
    this.skip(runs * 4 + extra);
    return text;
  }
}

function readXls(data: Uint8Array): Sheet[] {
  const streams = streamsOf(data);
  if (streams.has('encryptedpackage')) throw locked();
  const book = streams.get('workbook') ?? streams.get('book');
  if (!book) throw broken();
  const view = new DataView(book.buffer, book.byteOffset, book.byteLength);
  const codes = new Map<number, string>();
  const formats: number[] = [];
  let shared: string[] = [];
  let from1904 = false;
  // Excel 95 writes its texts in the letters of one region.
  let old: TextDecoder | null = null;
  const sheets: Sheet[] = [];
  let sheet: Sheet | undefined;
  let waiting: [number, number] | undefined;
  const short = (x: number) => (x & 2 ? (x >> 2) : float(x)) / (x & 1 ? 100 : 1);
  const float = (x: number) => {
    const v = new DataView(new ArrayBuffer(8));
    v.setUint32(4, x & 0xfffffffc, true);
    return v.getFloat64(0, true);
  };
  for (let at = 0; at + 4 <= book.length;) {
    const [type, size] = [view.getUint16(at, true), view.getUint16(at + 2, true)];
    const start = at + 4;
    at = start + size;
    const body = book.subarray(start, at);
    const number = (row: number, column: number, format: number, value: number) => {
      const id = formats[format] ?? 0;
      if (sheet) put(sheet, row, column, cellText(value, isDateFormat(id, codes.get(id)), from1904));
    };
    const u16 = (i: number) => view.getUint16(start + i, true);
    if (type === 0x809) {
      old ??= u16(0) < 0x600 ? new TextDecoder('windows-1252') : null;
      // 16 is a sheet, 5 the start of the book.
      sheet = u16(2) === 0x10 ? [] : undefined;
      if (sheet) sheets.push(sheet);
    } else if (type === 0x2f) throw locked();
    else if (type === 0x22) from1904 = u16(0) === 1;
    else if (type === 0xe0) formats.push(u16(2));
    else if (type === 0x41e) {
      const parts = new Parts([body.subarray(2)]);
      codes.set(u16(0), old ? parts.text(parts.number(1), old) : parts.text(parts.number(2), null));
    } else if (type === 0xfc) {
      const parts = [body];
      while (at + 4 <= book.length && view.getUint16(at, true) === 0x3c) {
        const more = view.getUint16(at + 2, true);
        parts.push(book.subarray(at + 4, at + 4 + more));
        at += 4 + more;
      }
      const all = new Parts(parts);
      all.skip(4);
      const count = all.number(4);
      shared = [];
      while (shared.length < count && !all.done) shared.push(all.text(all.number(2), null));
    } else if (!sheet) continue;
    else if (type === 0xfd) put(sheet, u16(0), u16(2), shared[view.getUint32(start + 6, true)] ?? '');
    else if (type === 0x204) {
      const parts = new Parts([body.subarray(6)]);
      put(sheet, u16(0), u16(2), parts.text(parts.number(2), old));
    } else if (type === 0x203) number(u16(0), u16(2), u16(4), view.getFloat64(start + 6, true));
    else if (type === 0x27e) number(u16(0), u16(2), u16(4), short(view.getInt32(start + 6, true)));
    else if (type === 0xbd) for (let i = 0; 10 + i * 6 <= size; i++) number(u16(0), u16(2) + i, u16(4 + i * 6), short(view.getInt32(start + 6 + i * 6, true)));
    else if (type === 0x06) {
      // The result of a formula. A text stands in the next record.
      if (u16(12) === 0xffff) waiting = body[6] === 0 ? [u16(0), u16(2)] : undefined;
      else number(u16(0), u16(2), u16(4), view.getFloat64(start + 6, true));
    } else if (type === 0x207 && waiting) {
      const parts = new Parts([body]);
      put(sheet, ...waiting, parts.text(parts.number(2), old));
      waiting = undefined;
    }
  }
  return sheets;
}

// ---------------------------------------------------------------- web pages and XML called .xls

/** The rows of every table in a web page, or of an XML spreadsheet. */
export const isMarkup = (text: string) => /<table\b|<(?:\w+:)?Worksheet\b/i.test(text.slice(0, 200_000));
export function readMarkup(text: string): Sheet[] {
  const clean = (html: string) => plain(html.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
  const rows = text.replace(/<!--[\s\S]*?-->|<(script|style)\b[\s\S]*?<\/\1>/gi, '').split(/<(?:tr|(?:\w+:)?Row)\b/i).slice(1);
  return [rows.slice(0, MAX_ROWS).map((row) => row.split(/<(?:t[dh]|(?:\w+:)?Cell)\b/i).slice(1).flatMap((cell) => {
    const tag = /^[^>]*/.exec(cell)![0];
    const value = clean(cell.slice(tag.length + 1).split(/<\/(?:t[dh]|tr|(?:\w+:)?Cell)>/i)[0]!);
    const date = /\bType="DateTime"/i.test(cell);
    return [date ? value.slice(0, 10) : value, ...Array.from({ length: Math.min(MAX_CELLS, Number(/colspan\s*=\s*["']?(\d+)/i.exec(tag)?.[1] ?? 1)) - 1 }, () => '')];
  }).slice(0, MAX_CELLS)).filter((row) => row.some(Boolean))];
}
