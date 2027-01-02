// Source of truth for the tables that exist. Design notes: docs/ledger-data-model.md.
// Integrity triggers cannot be expressed here; they are in migrations/0001_guards.sql.
import { sql } from 'drizzle-orm';
import { check, foreignKey, index, integer, primaryKey, sqliteTable, text, unique, uniqueIndex, type AnySQLiteColumn } from 'drizzle-orm/sqlite-core';
import type { Columns } from '../bank/statement.ts';

const bool = (name: string) => integer(name, { mode: 'boolean' });
const authTime = (name: string) => integer(name, { mode: 'timestamp_ms' });

// ---------------------------------------------------------------- Better Auth

export const authUser = sqliteTable('auth_user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: bool('email_verified').notNull().default(false),
  image: text('image'),
  createdAt: authTime('created_at').notNull(),
  updatedAt: authTime('updated_at').notNull(),
});

export const authSession = sqliteTable('auth_session', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => authUser.id),
  token: text('token').notNull().unique(),
  expiresAt: authTime('expires_at').notNull(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  createdAt: authTime('created_at').notNull(),
  updatedAt: authTime('updated_at').notNull(),
}, (t) => [index('auth_session_user').on(t.userId)]);

export const authAccount = sqliteTable('auth_account', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => authUser.id),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: authTime('access_token_expires_at'),
  refreshTokenExpiresAt: authTime('refresh_token_expires_at'),
  scope: text('scope'),
  password: text('password'),
  createdAt: authTime('created_at').notNull(),
  updatedAt: authTime('updated_at').notNull(),
}, (t) => [index('auth_account_user').on(t.userId), unique('auth_account_provider').on(t.providerId, t.accountId)]);

export const authVerification = sqliteTable('auth_verification', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: authTime('expires_at').notNull(),
  createdAt: authTime('created_at').notNull(),
  updatedAt: authTime('updated_at').notNull(),
}, (t) => [index('auth_verification_identifier').on(t.identifier)]);

// ---------------------------------------------------------------- entities

export const entities = sqliteTable('entities', {
  id: text('id').primaryKey(),
  kind: text('kind', { enum: ['personal', 'business'] }).notNull(),
  name: text('name').notNull(),
  country: text('country').notNull(),
  baseCurrency: text('base_currency').notNull(),
  timezone: text('timezone').notNull(),
  fiscalYearStartMonth: integer('fiscal_year_start_month').notNull().default(7),
  taxRegistered: bool('tax_registered').notNull().default(false),
  taxNumber: text('tax_number'),
  // Printed on invoices: address, phone, how to pay.
  invoiceDetails: text('invoice_details'),
  lockedThrough: text('locked_through'),
  /** The owner doesn't want to see the list of things left to set up (ADR-048). */
  setupClosed: bool('setup_closed').notNull().default(false),
  status: text('status', { enum: ['active', 'purging'] }).notNull().default('active'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
}, (t) => [
  check('entities_kind', sql`${t.kind} IN ('personal', 'business')`),
  check('entities_status', sql`${t.status} IN ('active', 'purging')`),
  check('entities_fiscal_month', sql`${t.fiscalYearStartMonth} BETWEEN 1 AND 12`),
]);

export const entityMembers = sqliteTable('entity_members', {
  entityId: text('entity_id').notNull().references(() => entities.id),
  userId: text('user_id').notNull(), // no foreign key: see the data model doc
  role: text('role', { enum: ['owner', 'admin', 'bookkeeper', 'viewer'] }).notNull(),
  /** `own`: only what they added themselves (ADR-049). Only for the bookkeeper role. */
  sees: text('sees', { enum: ['all', 'own'] }).notNull().default('all'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
}, (t) => [
  primaryKey({ columns: [t.entityId, t.userId] }),
  index('entity_members_user').on(t.userId),
  check('entity_members_role', sql`${t.role} IN ('owner', 'admin', 'bookkeeper', 'viewer')`),
]);

export const entityInvites = sqliteTable('entity_invites', {
  id: text('id').primaryKey(),
  entityId: text('entity_id').notNull().references(() => entities.id),
  email: text('email').notNull(),
  role: text('role', { enum: ['admin', 'bookkeeper', 'viewer'] }).notNull(),
  sees: text('sees', { enum: ['all', 'own'] }).notNull().default('all'),
  tokenHash: text('token_hash').notNull().unique(),
  invitedBy: text('invited_by').notNull(),
  expiresAt: text('expires_at').notNull(),
  acceptedAt: text('accepted_at'),
  createdAt: text('created_at').notNull(),
}, (t) => [
  index('entity_invites_entity').on(t.entityId),
  check('entity_invites_role', sql`${t.role} IN ('admin', 'bookkeeper', 'viewer')`),
]);

/** When someone first got an email from us. Consent is dated from then, so a later opt-out always counts (ADR-050). */
export const mailRecipients = sqliteTable('mail_recipients', {
  addressHash: text('address_hash').primaryKey(),
  firstAt: text('first_at').notNull(),
});

// ---------------------------------------------------------------- accounts and contacts

export const accounts = sqliteTable('accounts', {
  id: text('id').primaryKey(),
  entityId: text('entity_id').notNull().references(() => entities.id),
  parentId: text('parent_id'),
  type: text('type', { enum: ['asset', 'liability', 'equity', 'income', 'expense'] }).notNull(),
  subtype: text('subtype').notNull(),
  systemKey: text('system_key'),
  code: text('code'),
  name: text('name').notNull(),
  currency: text('currency').notNull(),
  color: text('color'),
  icon: text('icon'),
  sortOrder: integer('sort_order').notNull().default(0),
  /** An expense category the person may deduct from their taxable income (ADR-034). */
  deductible: bool('deductible').notNull().default(false),
  balanceConfirmedAt: text('balance_confirmed_at'),
  archivedAt: text('archived_at'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
}, (t) => [
  unique('accounts_entity_id').on(t.entityId, t.id),
  unique('accounts_system_key').on(t.entityId, t.systemKey, t.currency),
  unique('accounts_code').on(t.entityId, t.code),
  foreignKey({ columns: [t.entityId, t.parentId], foreignColumns: [t.entityId, t.id] }),
  check('accounts_type', sql`${t.type} IN ('asset', 'liability', 'equity', 'income', 'expense')`),
]);

export const contacts = sqliteTable('contacts', {
  id: text('id').primaryKey(),
  entityId: text('entity_id').notNull().references(() => entities.id),
  name: text('name').notNull(),
  isCustomer: bool('is_customer').notNull().default(false),
  isVendor: bool('is_vendor').notNull().default(false),
  email: text('email'),
  phone: text('phone'),
  address: text('address'),
  taxNumber: text('tax_number'),
  paymentTermsDays: integer('payment_terms_days'),
  notes: text('notes'),
  archivedAt: text('archived_at'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
}, (t) => [unique('contacts_entity_id').on(t.entityId, t.id)]);

export const taxRates = sqliteTable('tax_rates', {
  id: text('id').primaryKey(),
  entityId: text('entity_id').notNull().references(() => entities.id),
  name: text('name').notNull(),
  ratePpm: integer('rate_ppm').notNull(),
  treatment: text('treatment', { enum: ['taxable', 'zero_rated', 'exempt'] }).notNull(),
  archivedAt: text('archived_at'),
  createdAt: text('created_at').notNull(),
}, (t) => [
  unique('tax_rates_entity_id').on(t.entityId, t.id),
  check('tax_rates_rate', sql`${t.ratePpm} >= 0`),
  check('tax_rates_treatment', sql`${t.treatment} IN ('taxable', 'zero_rated', 'exempt')`),
]);

// ---------------------------------------------------------------- ledger

export const ENTRY_KINDS = [
  'expense', 'income', 'transfer', 'opening', 'adjustment',
  'invoice', 'bill', 'credit_note', 'vendor_credit', 'payment', 'reversal',
] as const;

export const journalEntries = sqliteTable('journal_entries', {
  id: text('id').primaryKey(),
  entityId: text('entity_id').notNull().references(() => entities.id),
  entryNo: integer('entry_no').notNull(),
  entryDate: text('entry_date').notNull(),
  kind: text('kind', { enum: ENTRY_KINDS }).notNull(),
  status: text('status', { enum: ['pending', 'posted'] }).notNull().default('pending'),
  payee: text('payee'),
  contactId: text('contact_id'),
  description: text('description'),
  notes: text('notes'),
  notedTaxMinor: integer('noted_tax_minor'),
  /** Only who added it sees more than the amount (ADR-049). */
  private: bool('private').notNull().default(false),
  reversesEntryId: text('reverses_entry_id').unique('journal_entries_reverses'),
  replacesEntryId: text('replaces_entry_id').unique('journal_entries_replaces'),
  createdBy: text('created_by').notNull(),
  createdAt: text('created_at').notNull(),
  postedAt: text('posted_at'),
}, (t) => [
  unique('journal_entries_entity_id').on(t.entityId, t.id),
  unique('journal_entries_no').on(t.entityId, t.entryNo),
  index('journal_entries_date').on(t.entityId, t.entryDate, t.entryNo),
  foreignKey({ columns: [t.entityId, t.contactId], foreignColumns: [contacts.entityId, contacts.id] }),
  foreignKey({ columns: [t.entityId, t.reversesEntryId], foreignColumns: [t.entityId, t.id] }),
  foreignKey({ columns: [t.entityId, t.replacesEntryId], foreignColumns: [t.entityId, t.id] }),
  check('journal_entries_status', sql`${t.status} IN ('pending', 'posted')`),
  check('journal_entries_kind', sql`${t.kind} IN ('expense', 'income', 'transfer', 'opening', 'adjustment', 'invoice', 'bill', 'credit_note', 'vendor_credit', 'payment', 'reversal')`),
  check('journal_entries_reversal', sql`(${t.kind} = 'reversal') = (${t.reversesEntryId} IS NOT NULL)`),
]);

export const journalLines = sqliteTable('journal_lines', {
  id: text('id').primaryKey(),
  entityId: text('entity_id').notNull(),
  entryId: text('entry_id').notNull(),
  lineNo: integer('line_no').notNull(),
  entryDate: text('entry_date').notNull(),
  accountId: text('account_id').notNull(),
  amountMinor: integer('amount_minor').notNull(),
  baseMinor: integer('base_minor').notNull(),
  // A split as the user entered it, when the paying account isn't in the base currency (ADR-017).
  enteredMinor: integer('entered_minor'),
  contactId: text('contact_id'),
  taxRateId: text('tax_rate_id'),
  taxRole: text('tax_role', { enum: ['base', 'tax'] }),
  description: text('description'),
}, (t) => [
  unique('journal_lines_no').on(t.entryId, t.lineNo),
  index('journal_lines_account').on(t.entityId, t.accountId, t.entryDate, t.amountMinor, t.baseMinor),
  index('journal_lines_contact').on(t.entityId, t.contactId, t.accountId).where(sql`${t.contactId} IS NOT NULL`),
  foreignKey({ columns: [t.entityId, t.entryId], foreignColumns: [journalEntries.entityId, journalEntries.id] }),
  foreignKey({ columns: [t.entityId, t.accountId], foreignColumns: [accounts.entityId, accounts.id] }),
  foreignKey({ columns: [t.entityId, t.contactId], foreignColumns: [contacts.entityId, contacts.id] }),
  foreignKey({ columns: [t.entityId, t.taxRateId], foreignColumns: [taxRates.entityId, taxRates.id] }),
  check('journal_lines_not_zero', sql`${t.amountMinor} <> 0 OR ${t.baseMinor} <> 0`),
  // SQLite would otherwise store 5.5 in an INTEGER column. Not needed on Postgres.
  check('journal_lines_whole', sql`typeof(${t.amountMinor}) = 'integer' AND typeof(${t.baseMinor}) = 'integer'`),
  check('journal_lines_tax', sql`(${t.taxRateId} IS NULL) = (${t.taxRole} IS NULL)`),
]);

export const entryItems = sqliteTable('entry_items', {
  id: text('id').primaryKey(),
  entityId: text('entity_id').notNull(),
  entryId: text('entry_id').notNull(),
  position: integer('position').notNull(),
  accountId: text('account_id').notNull(),
  name: text('name').notNull(),
  quantity: text('quantity').notNull().default('1'),
  unitPrice: text('unit_price'),
  totalMinor: integer('total_minor').notNull(),
}, (t) => [
  unique('entry_items_position').on(t.entryId, t.position),
  foreignKey({ columns: [t.entityId, t.entryId], foreignColumns: [journalEntries.entityId, journalEntries.id] }),
  foreignKey({ columns: [t.entityId, t.accountId], foreignColumns: [accounts.entityId, accounts.id] }),
]);

// ---------------------------------------------------------------- invoices, bills, payments

export const documents = sqliteTable('documents', {
  id: text('id').primaryKey(),
  entityId: text('entity_id').notNull().references(() => entities.id),
  type: text('type', { enum: ['invoice', 'bill', 'credit_note', 'vendor_credit'] }).notNull(),
  status: text('status', { enum: ['draft', 'issued', 'void'] }).notNull().default('draft'),
  number: text('number'), // ours for sales, the vendor's own (if any) for purchases
  contactId: text('contact_id').notNull(),
  issueDate: text('issue_date').notNull(),
  dueDate: text('due_date').notNull(),
  currency: text('currency').notNull(),
  taxInclusive: bool('tax_inclusive').notNull(),
  subtotalMinor: integer('subtotal_minor').notNull(),
  taxMinor: integer('tax_minor').notNull(),
  totalMinor: integer('total_minor').notNull(),
  notes: text('notes'),
  entryId: text('entry_id').unique('documents_entry'), // the posting; null while a draft
  correctsId: text('corrects_id').references((): AnySQLiteColumn => documents.id), // the invoice or bill a credit is about
  estimateId: text('estimate_id').references((): AnySQLiteColumn => estimates.id), // the estimate an invoice was made from
  // Goes up by one with every change, so nobody overwrites or issues a version they haven't seen.
  revision: integer('revision').notNull().default(1),
  createdBy: text('created_by').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
}, (t) => [
  unique('documents_entity_id').on(t.entityId, t.id),
  uniqueIndex('documents_sales_number').on(t.entityId, t.type, t.number).where(sql`${t.type} IN ('invoice', 'credit_note')`),
  uniqueIndex('documents_vendor_number').on(t.entityId, t.type, t.contactId, t.number).where(sql`${t.type} IN ('bill', 'vendor_credit') AND ${t.status} <> 'void'`),
  // An estimate becomes one invoice. Voiding that one makes room for another.
  uniqueIndex('documents_estimate').on(t.estimateId).where(sql`${t.status} <> 'void'`),
  index('documents_date').on(t.entityId, t.type, t.issueDate, t.id),
  foreignKey({ columns: [t.entityId, t.contactId], foreignColumns: [contacts.entityId, contacts.id] }),
  foreignKey({ columns: [t.entityId, t.entryId], foreignColumns: [journalEntries.entityId, journalEntries.id] }),
  check('documents_type', sql`${t.type} IN ('invoice', 'bill', 'credit_note', 'vendor_credit')`),
  check('documents_status', sql`${t.status} IN ('draft', 'issued', 'void')`),
  check('documents_total', sql`${t.totalMinor} = ${t.subtotalMinor} + ${t.taxMinor}`),
  check('documents_due', sql`${t.dueDate} >= ${t.issueDate}`),
  check('documents_issued', sql`${t.status} = 'draft' OR (${t.entryId} IS NOT NULL AND ${t.totalMinor} > 0 AND (${t.number} IS NOT NULL OR ${t.type} IN ('bill', 'vendor_credit')))`),
]);

export const documentLines = sqliteTable('document_lines', {
  id: text('id').primaryKey(),
  entityId: text('entity_id').notNull(),
  documentId: text('document_id').notNull(),
  position: integer('position').notNull(),
  description: text('description').notNull(),
  quantity: text('quantity').notNull(), // decimal text
  unitPrice: text('unit_price').notNull(), // decimal text, in whole currency units
  accountId: text('account_id').notNull(),
  taxRateId: text('tax_rate_id'),
  netMinor: integer('net_minor').notNull(), // authoritative, rounded once by the server
  taxMinor: integer('tax_minor').notNull(),
}, (t) => [
  unique('document_lines_position').on(t.documentId, t.position),
  foreignKey({ columns: [t.entityId, t.documentId], foreignColumns: [documents.entityId, documents.id] }),
  foreignKey({ columns: [t.entityId, t.accountId], foreignColumns: [accounts.entityId, accounts.id] }),
  foreignKey({ columns: [t.entityId, t.taxRateId], foreignColumns: [taxRates.entityId, taxRates.id] }),
]);

// ---------------------------------------------------------------- estimates

/** An offer to a customer. Never in the ledger, so it can change until an invoice is made from it (ADR-036). */
export const estimates = sqliteTable('estimates', {
  id: text('id').primaryKey(),
  entityId: text('entity_id').notNull().references(() => entities.id),
  // What the customer said. Expired and invoiced are calculated.
  status: text('status', { enum: ['open', 'accepted', 'declined'] }).notNull().default('open'),
  number: text('number').notNull(),
  contactId: text('contact_id').notNull(),
  issueDate: text('issue_date').notNull(),
  dueDate: text('due_date').notNull(), // valid until
  currency: text('currency').notNull(),
  taxInclusive: bool('tax_inclusive').notNull(),
  subtotalMinor: integer('subtotal_minor').notNull(),
  taxMinor: integer('tax_minor').notNull(),
  totalMinor: integer('total_minor').notNull(),
  notes: text('notes'),
  revision: integer('revision').notNull().default(1), // as in documents
  createdBy: text('created_by').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
}, (t) => [
  unique('estimates_entity_id').on(t.entityId, t.id),
  uniqueIndex('estimates_number').on(t.entityId, t.number),
  index('estimates_date').on(t.entityId, t.issueDate, t.id),
  foreignKey({ columns: [t.entityId, t.contactId], foreignColumns: [contacts.entityId, contacts.id] }),
  check('estimates_status', sql`${t.status} IN ('open', 'accepted', 'declined')`),
  check('estimates_total', sql`${t.totalMinor} = ${t.subtotalMinor} + ${t.taxMinor} AND ${t.totalMinor} > 0`),
  check('estimates_due', sql`${t.dueDate} >= ${t.issueDate}`),
]);

export const estimateLines = sqliteTable('estimate_lines', {
  id: text('id').primaryKey(),
  entityId: text('entity_id').notNull(),
  estimateId: text('estimate_id').notNull(),
  position: integer('position').notNull(),
  description: text('description').notNull(),
  quantity: text('quantity').notNull(),
  unitPrice: text('unit_price').notNull(),
  accountId: text('account_id').notNull(),
  taxRateId: text('tax_rate_id'),
  netMinor: integer('net_minor').notNull(),
  taxMinor: integer('tax_minor').notNull(),
}, (t) => [
  unique('estimate_lines_position').on(t.estimateId, t.position),
  foreignKey({ columns: [t.entityId, t.estimateId], foreignColumns: [estimates.entityId, estimates.id] }),
  foreignKey({ columns: [t.entityId, t.accountId], foreignColumns: [accounts.entityId, accounts.id] }),
  foreignKey({ columns: [t.entityId, t.taxRateId], foreignColumns: [taxRates.entityId, taxRates.id] }),
]);

/** Which payment settled how much of which invoice or bill. */
export const allocations = sqliteTable('allocations', {
  sourceEntryId: text('source_entry_id').notNull(),
  documentId: text('document_id').notNull(),
  entityId: text('entity_id').notNull(),
  amountMinor: integer('amount_minor').notNull(),
}, (t) => [
  primaryKey({ columns: [t.sourceEntryId, t.documentId] }),
  index('allocations_document').on(t.documentId),
  foreignKey({ columns: [t.entityId, t.sourceEntryId], foreignColumns: [journalEntries.entityId, journalEntries.id] }),
  foreignKey({ columns: [t.entityId, t.documentId], foreignColumns: [documents.entityId, documents.id] }),
  check('allocations_amount', sql`${t.amountMinor} > 0`),
]);

// ---------------------------------------------------------------- files

export const files = sqliteTable('files', {
  id: text('id').primaryKey(),
  entityId: text('entity_id').notNull().references(() => entities.id),
  r2Key: text('r2_key').notNull().unique(),
  fileName: text('file_name').notNull(),
  mimeType: text('mime_type').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  sha256: text('sha256').notNull(),
  createdBy: text('created_by').notNull(),
  createdAt: text('created_at').notNull(),
}, (t) => [
  unique('files_entity_id').on(t.entityId, t.id),
  index('files_sha256').on(t.entityId, t.sha256),
  index('files_created').on(t.createdAt),
]);

export const attachments = sqliteTable('attachments', {
  entryId: text('entry_id').notNull(),
  fileId: text('file_id').notNull(),
  entityId: text('entity_id').notNull(),
}, (t) => [
  primaryKey({ columns: [t.entryId, t.fileId] }),
  index('attachments_file').on(t.fileId),
  foreignKey({ columns: [t.entityId, t.fileId], foreignColumns: [files.entityId, files.id] }),
  foreignKey({ columns: [t.entityId, t.entryId], foreignColumns: [journalEntries.entityId, journalEntries.id] }),
]);

// ---------------------------------------------------------------- planning

/** A row applies from its month until a later row for the same category. No category: the overall monthly limit. */
export const budgets = sqliteTable('budgets', {
  id: text('id').primaryKey(),
  entityId: text('entity_id').notNull().references(() => entities.id),
  accountId: text('account_id'),
  fromMonth: text('from_month').notNull(), // YYYY-MM
  amountMinor: integer('amount_minor'), // null: the budget stops here
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
}, (t) => [
  uniqueIndex('budgets_overall').on(t.entityId, t.fromMonth).where(sql`${t.accountId} IS NULL`),
  uniqueIndex('budgets_account').on(t.entityId, t.accountId, t.fromMonth).where(sql`${t.accountId} IS NOT NULL`),
  foreignKey({ columns: [t.entityId, t.accountId], foreignColumns: [accounts.entityId, accounts.id] }),
  check('budgets_amount', sql`${t.amountMinor} >= 0`),
]);

/** An entry that repeats. Due dates are always counted from start_date. */
export const recurringRules = sqliteTable('recurring_rules', {
  id: text('id').primaryKey(),
  entityId: text('entity_id').notNull().references(() => entities.id),
  template: text('template', { mode: 'json' }).notNull(), // the create request without its date
  frequency: text('frequency', { enum: ['daily', 'weekly', 'monthly', 'yearly'] }).notNull(),
  intervalCount: integer('interval_count').notNull(),
  startDate: text('start_date').notNull(),
  endDate: text('end_date'),
  nextDate: text('next_date'), // null: finished
  autoPost: bool('auto_post').notNull(),
  pausedAt: text('paused_at'),
  createdBy: text('created_by').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
}, (t) => [
  unique('recurring_rules_entity_id').on(t.entityId, t.id),
  index('recurring_rules_due').on(t.nextDate).where(sql`${t.pausedAt} IS NULL`),
  check('recurring_rules_frequency', sql`${t.frequency} IN ('daily', 'weekly', 'monthly', 'yearly')`),
  check('recurring_rules_interval', sql`${t.intervalCount} > 0`),
]);

/** One due date of a rule. The primary key is what stops the same date being recorded twice. */
export const recurringOccurrences = sqliteTable('recurring_occurrences', {
  ruleId: text('rule_id').notNull(),
  dueDate: text('due_date').notNull(),
  entityId: text('entity_id').notNull(),
  status: text('status', { enum: ['waiting', 'created', 'skipped'] }).notNull(),
  entryId: text('entry_id'), // follows corrections
  problem: text('problem'), // why it couldn't be recorded by itself
}, (t) => [
  primaryKey({ columns: [t.ruleId, t.dueDate] }),
  index('recurring_occurrences_entity').on(t.entityId, t.status),
  index('recurring_occurrences_entry').on(t.entryId),
  foreignKey({ columns: [t.entityId, t.ruleId], foreignColumns: [recurringRules.entityId, recurringRules.id] }),
  foreignKey({ columns: [t.entityId, t.entryId], foreignColumns: [journalEntries.entityId, journalEntries.id] }),
  check('recurring_occurrences_status', sql`${t.status} IN ('waiting', 'created', 'skipped')`),
  check('recurring_occurrences_entry', sql`(${t.status} = 'created') = (${t.entryId} IS NOT NULL)`),
]);

// ---------------------------------------------------------------- bank statements

export const bankImports = sqliteTable('bank_imports', {
  id: text('id').primaryKey(),
  entityId: text('entity_id').notNull().references(() => entities.id),
  accountId: text('account_id').notNull(),
  fileName: text('file_name').notNull(),
  // What the columns were called and what they hold, so the next file of this bank is understood at once.
  layout: text('layout', { mode: 'json' }).$type<{ names: string[]; columns: Columns }>(),
  // The last balance the file shows, as in the everyday balance of the account: what is there, or what is owed.
  closingDate: text('closing_date'),
  closingMinor: integer('closing_minor'),
  createdBy: text('created_by').notNull(),
  createdAt: text('created_at').notNull(),
}, (t) => [
  unique('bank_imports_entity_id').on(t.entityId, t.id),
  index('bank_imports_account').on(t.accountId, t.id),
  foreignKey({ columns: [t.entityId, t.accountId], foreignColumns: [accounts.entityId, accounts.id] }),
]);

/** One line of a statement. It is in the ledger only once it is linked to an entry. */
export const bankLines = sqliteTable('bank_lines', {
  id: text('id').primaryKey(),
  entityId: text('entity_id').notNull(),
  importId: text('import_id').notNull(),
  accountId: text('account_id').notNull(),
  date: text('date').notNull(),
  amountMinor: integer('amount_minor').notNull(), // as in journal_lines: negative when money went out
  description: text('description').notNull(),
  payeeKey: text('payee_key').notNull(), // the same for every visit to one shop
  fingerprint: text('fingerprint').notNull(), // recognises the line in another file
  ignored: bool('ignored').notNull().default(false),
  entryId: text('entry_id'),
  /** The entry was made from this line, not found in the books. */
  added: bool('added').notNull().default(false),
}, (t) => [
  uniqueIndex('bank_lines_fingerprint').on(t.accountId, t.fingerprint),
  // A transfer may stand on the statements of both accounts.
  uniqueIndex('bank_lines_entry').on(t.entryId, t.accountId),
  index('bank_lines_date').on(t.entityId, t.accountId, t.date, t.id),
  index('bank_lines_payee').on(t.entityId, t.payeeKey),
  index('bank_lines_import').on(t.importId),
  foreignKey({ columns: [t.entityId, t.importId], foreignColumns: [bankImports.entityId, bankImports.id] }),
  foreignKey({ columns: [t.entityId, t.accountId], foreignColumns: [accounts.entityId, accounts.id] }),
  foreignKey({ columns: [t.entityId, t.entryId], foreignColumns: [journalEntries.entityId, journalEntries.id] }),
  check('bank_lines_amount', sql`${t.amountMinor} <> 0`),
  check('bank_lines_state', sql`NOT (${t.ignored} AND ${t.entryId} IS NOT NULL) AND (${t.entryId} IS NOT NULL OR NOT ${t.added})`),
]);

/** Someone compared the books with the bank's balance on a day, and they agreed. Whether they still do is calculated. */
export const bankChecks = sqliteTable('bank_checks', {
  id: text('id').primaryKey(),
  entityId: text('entity_id').notNull().references(() => entities.id),
  accountId: text('account_id').notNull(),
  date: text('date').notNull(),
  balanceMinor: integer('balance_minor').notNull(), // what the bank said, as in bank_imports.closing_minor
  /** Entries the bank didn't have yet, and what they come to as in journal_lines. */
  waiting: text('waiting', { mode: 'json' }).$type<string[]>().notNull(),
  waitingMinor: integer('waiting_minor').notNull(),
  createdBy: text('created_by').notNull(),
  createdAt: text('created_at').notNull(),
}, (t) => [
  uniqueIndex('bank_checks_day').on(t.accountId, t.date),
  foreignKey({ columns: [t.entityId, t.accountId], foreignColumns: [accounts.entityId, accounts.id] }),
]);

// ---------------------------------------------------------------- control

export const operations = sqliteTable('operations', {
  userId: text('user_id').notNull(),
  opId: text('op_id').notNull(), // the Idempotency-Key header
  entityId: text('entity_id').notNull().references(() => entities.id),
  requestHash: text('request_hash').notNull(),
  resultId: text('result_id').notNull(), // id of what was created; a retry reads it again
  createdAt: text('created_at').notNull(),
}, (t) => [primaryKey({ columns: [t.userId, t.opId] }), index('operations_entity').on(t.entityId)]);

export const auditLog = sqliteTable('audit_log', {
  id: text('id').primaryKey(),
  entityId: text('entity_id').notNull().references(() => entities.id),
  userId: text('user_id').notNull(),
  action: text('action').notNull(),
  targetId: text('target_id').notNull(),
  before: text('before', { mode: 'json' }),
  after: text('after', { mode: 'json' }),
  createdAt: text('created_at').notNull(),
}, (t) => [index('audit_log_target').on(t.entityId, t.targetId)]);

// ---------------------------------------------------------------- plans (ADR-042)

/** What a login may use. There is no row until its first set of books starts the free month. */
export const userPlans = sqliteTable('user_plans', {
  userId: text('user_id').primaryKey(),
  superUser: bool('super_user').notNull().default(false),
  trialEndsAt: text('trial_ends_at'),
  /** The plan the free month tries. Null, from before people chose one: everything (ADR-048). */
  trialPlan: text('trial_plan', { enum: ['home', 'solo', 'business'] }),
  plan: text('plan', { enum: ['home', 'solo', 'business'] }),
  paidUntil: text('paid_until'),
  updatedAt: text('updated_at').notNull(),
}, (t) => [
  check('user_plans_plan', sql`${t.plan} IN ('home', 'solo', 'business')`),
  check('user_plans_paid', sql`${t.paidUntil} IS NULL OR ${t.plan} IS NOT NULL`),
]);

/** Who pays by card. A copy of what Stripe says, without anything about the card itself. */
export const cardPlans = sqliteTable('card_plans', {
  userId: text('user_id').primaryKey(),
  customerId: text('customer_id').notNull().unique(),
  subscriptionId: text('subscription_id'), // only while it runs
  status: text('status', { enum: ['active', 'unpaid'] }),
  period: text('period', { enum: ['month', 'year'] }),
  currency: text('currency', { enum: ['USD', 'PKR'] }),
  renews: bool('renews').notNull().default(false),
  nextAt: text('next_at'), // the next charge, or the end if it doesn't renew
  updatedAt: text('updated_at').notNull(),
});

/** Kept after the login is deleted, because it is a record of money received. */
export const planPayments = sqliteTable('plan_payments', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  plan: text('plan', { enum: ['home', 'solo', 'business'] }).notNull(),
  period: text('period', { enum: ['month', 'year'] }).notNull(),
  amountMinor: integer('amount_minor').notNull(),
  currency: text('currency', { enum: ['USD', 'PKR'] }).notNull(),
  method: text('method'), // its name when the payment was made
  reference: text('reference'),
  status: text('status', { enum: ['waiting', 'received', 'declined', 'refunded', 'withdrawn'] }).notNull().default('waiting'),
  paidUntil: text('paid_until'),
  handledBy: text('handled_by'),
  handledAt: text('handled_at'),
  requestKey: text('request_key').notNull(),
  createdAt: text('created_at').notNull(),
}, (t) => [
  index('plan_payments_user').on(t.userId),
  index('plan_payments_status').on(t.status, t.createdAt),
  uniqueIndex('plan_payments_waiting').on(t.userId).where(sql`${t.status} = 'waiting'`),
  uniqueIndex('plan_payments_key').on(t.userId, t.requestKey),
  check('plan_payments_status_known', sql`${t.status} IN ('waiting', 'received', 'declined', 'refunded', 'withdrawn')`),
]);

/** Where customers send the money, in the super users' words. */
export const payMethods = sqliteTable('pay_methods', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  details: text('details').notNull(),
  currency: text('currency', { enum: ['USD', 'PKR'] }).notNull(),
  createdAt: text('created_at').notNull(),
});

/** What super users changed. */
export const adminLog = sqliteTable('admin_log', {
  id: text('id').primaryKey(),
  adminId: text('admin_id').notNull(),
  userId: text('user_id'),
  action: text('action').notNull(),
  details: text('details', { mode: 'json' }),
  createdAt: text('created_at').notNull(),
}, (t) => [index('admin_log_user').on(t.userId)]);
