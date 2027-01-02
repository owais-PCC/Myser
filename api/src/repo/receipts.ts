import { and, eq, inArray, lt, notExists, sql } from 'drizzle-orm';
import { audit, insertMany, once, type Db, type Operation, type Scope, type Statement } from '../db/client.ts';
import { attachments, files } from '../db/schema.ts';
import { ApiError, invalid, notFound } from '../lib/errors.ts';
import { newId, nowIso } from '../lib/util.ts';
import { forIds } from './entries.ts';

export const MAX_FILE_BYTES = 10 * 1024 * 1024;

/** The type is read from the file itself; the name and header a client sends can be wrong. */
function detectType(data: ArrayBuffer): string | undefined {
  const text = String.fromCharCode(...new Uint8Array(data.slice(0, 16)));
  if (text.startsWith('\xFF\xD8\xFF')) return 'image/jpeg';
  if (text.startsWith('\x89PNG\r\n\x1A\n')) return 'image/png';
  if (text.startsWith('RIFF') && text.slice(8, 12) === 'WEBP') return 'image/webp';
  if (/^(heic|heix|hevc|mif1|msf1)$/.test(text.slice(8, 12)) && text.slice(4, 8) === 'ftyp') return 'image/heic';
  if (text.startsWith('%PDF-')) return 'application/pdf';
  return undefined;
}

/** The oldest other receipt in the same entity with the same content. One that was uploaded but never saved with an entry doesn't count.
 *  Written out, because Drizzle drops table names from columns in a single-table select. */
const duplicateOf = (scope: Scope) => sql<string | null>`(SELECT MIN(twin.id) FROM files twin
  WHERE twin.entity_id = files.entity_id AND twin.sha256 = files.sha256 AND twin.id < files.id
  AND EXISTS (SELECT 1 FROM attachments used WHERE used.file_id = twin.id) AND ${maySee(scope, 'twin')})`;

/** Not on someone else's private expense, and for a member who only sees their own entries, uploaded by them. */
const maySee = ({ userId, sees }: Scope, file: 'files' | 'twin') => sql`(${sees === 'own' ? sql`${sql.raw(file)}.created_by = ${userId} AND` : sql``} NOT EXISTS (
  SELECT 1 FROM attachments a JOIN journal_entries j ON j.id = a.entry_id WHERE a.file_id = ${sql.raw(file)}.id AND j.private = 1 AND j.created_by <> ${userId}))`;

const receiptColumns = (scope: Scope) => ({
  id: files.id,
  file_name: files.fileName,
  mime_type: files.mimeType,
  size_bytes: files.sizeBytes,
  duplicate_of_id: duplicateOf(scope),
  created_at: files.createdAt,
});

const isFile = (scope: Scope, id: string) => and(eq(files.entityId, scope.entity.id), eq(files.id, id), maySee(scope, 'files'));

export async function getReceipt(scope: Scope, id: string) {
  const [receipt] = await scope.db.select(receiptColumns(scope)).from(files).where(isFile(scope, id));
  if (!receipt) throw notFound('Receipt');
  return receipt;
}

export async function uploadReceipt(scope: Scope, bucket: R2Bucket, file: { name: string; data: ArrayBuffer; sha256: string }, op: Operation) {
  if (file.data.byteLength > MAX_FILE_BYTES) throw new ApiError('too_large', 'The file is over 10 MB');
  const mimeType = detectType(file.data);
  if (!mimeType) throw invalid('file', 'Must be a JPEG, PNG, WebP, HEIC or PDF file');
  let stored: string | undefined;
  const id = await once(scope, op, async () => {
    const id = newId();
    const r2Key = `${scope.entity.id}/${id}`;
    await bucket.put(r2Key, file.data, { httpMetadata: { contentType: mimeType } });
    stored = id;
    return {
      id,
      entityId: scope.entity.id,
      statements: [
        scope.db.insert(files).values({
          id, entityId: scope.entity.id, r2Key, fileName: file.name, mimeType, sizeBytes: file.data.byteLength,
          sha256: file.sha256, createdBy: scope.userId, createdAt: nowIso(),
        }),
        audit(scope, 'receipt.upload', id),
      ],
    };
  });
  // A parallel retry won: drop our copy.
  if (stored && stored !== id) await bucket.delete(`${scope.entity.id}/${stored}`);
  return getReceipt(scope, id);
}

export async function openReceipt(scope: Scope, bucket: R2Bucket, id: string) {
  const [file] = await scope.db.select().from(files).where(isFile(scope, id));
  const object = file && (await bucket.get(file.r2Key));
  if (!object) throw notFound('Receipt');
  return { body: object.body, mimeType: file.mimeType, fileName: file.fileName, sizeBytes: file.sizeBytes };
}

// ---------------------------------------------------------------- attaching to entries

export async function checkReceipts(scope: Scope, ids: string[]): Promise<void> {
  if (!ids.length) return;
  const found = await scope.db.select({ id: files.id }).from(files).where(and(eq(files.entityId, scope.entity.id), inArray(files.id, ids), maySee(scope, 'files')));
  const known = new Set(found.map((f) => f.id));
  const missing = ids.findIndex((id) => !known.has(id));
  if (missing >= 0) throw invalid(`receipt_ids.${missing}`, 'No such receipt');
}

export const attach = ({ db, entity }: Scope, entryId: string, ids: string[]): Statement[] =>
  insertMany(db, attachments, [...new Set(ids)].map((fileId) => ({ entryId, fileId, entityId: entity.id })));

export const receiptsOf = (scope: Scope, entryIds: string[]) =>
  forIds(entryIds, (part) => scope.db.select({ entryId: attachments.entryId, receipt: receiptColumns(scope) }).from(attachments)
    .innerJoin(files, eq(files.id, attachments.fileId)).where(inArray(attachments.entryId, part)).orderBy(files.id));

// ---------------------------------------------------------------- cleanup

/** Deletes receipts that were uploaded over a week ago and never attached. */
export async function deleteAbandoned(db: Db, bucket: R2Bucket): Promise<void> {
  const cutoff = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const unattached = notExists(db.select({ id: attachments.fileId }).from(attachments).where(eq(attachments.fileId, files.id)));
  const old = await db.select({ id: files.id }).from(files).where(and(lt(files.createdAt, cutoff), unattached)).limit(50);
  if (!old.length) return;
  // Rows first, checking again: a file attached in the meantime must keep its data.
  const gone = await db.delete(files).where(and(inArray(files.id, old.map((f) => f.id)), unattached)).returning({ key: files.r2Key });
  if (gone.length) await bucket.delete(gone.map((f) => f.key));
}
