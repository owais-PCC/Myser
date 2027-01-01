export type FieldError = { path: string; message: string };

const STATUS = {
  unauthenticated: 401,
  forbidden: 403,
  plan_needed: 403,
  not_found: 404,
  period_locked: 409,
  already_replaced: 409,
  already_handled: 409,
  wrong_kind: 409,
  account_archived: 409,
  system_account: 409,
  code_taken: 409,
  number_taken: 409,
  changed_meanwhile: 409,
  has_payments: 409,
  already_paid: 409,
  currency_fixed: 409,
  sole_owner: 409,
  plan_limit: 409,
  payment_waiting: 409,
  card_plan: 409,
  card_failed: 409,
  already_member: 409,
  email_mismatch: 409,
  invite_expired: 409,
  balance_differs: 409,
  idempotency_mismatch: 409,
  too_large: 413,
  invalid: 422,
  unbalanced: 422,
  internal: 500,
} as const;

export type ErrorCode = keyof typeof STATUS;

export class ApiError extends Error {
  readonly status: number;
  constructor(readonly code: ErrorCode, message: string, readonly errors?: FieldError[]) {
    super(message);
    this.status = STATUS[code];
  }
  toResponse(): Response {
    const body = { title: this.message, status: this.status, code: this.code, ...(this.errors && { errors: this.errors }) };
    return Response.json(body, { status: this.status, headers: { 'content-type': 'application/problem+json' } });
  }
}

export const notFound = (what: string) => new ApiError('not_found', `${what} not found`);
export const invalid = (path: string, message: string) =>
  new ApiError('invalid', 'The request is invalid', [{ path, message }]);

/** Turns a database guard firing (normally a race with another request) into the matching API error. */
export function fromDatabase(error: unknown): unknown {
  const text = databaseMessage(error);
  if (text.includes('period is locked')) return new ApiError('period_locked', 'The books are locked for this date');
  if (/journal_entries\.(reverses|replaces)_entry_id/.test(text)) return alreadyReplaced();
  if (text.includes('accounts.code')) return new ApiError('code_taken', 'Another account already uses this code');
  if (/UNIQUE.*recurring_occurrences/.test(text)) return new ApiError('already_handled', 'This date was already added or skipped');
  if (/bank line (already|differs)/.test(text)) return bankLineHandled();
  if (/UNIQUE.*bank_lines\.entry_id/.test(text)) return new ApiError('already_handled', 'This transaction already stands for another line of the statement');
  if (text.includes('documents.estimate_id')) return alreadyInvoiced();
  if (/UNIQUE.*(documents|estimates)/.test(text)) return numberTaken();
  if (text.includes('document changed meanwhile') || text.includes('issued document is immutable')) return changedMeanwhile();
  if (text.includes('document has payments')) return hasPayments();
  if (text.includes('document cannot be paid') || text.includes('allocation needs a source') || /UNIQUE.*allocations/.test(text)) return new ApiError('already_paid', 'Someone just paid, used or voided this. Reload to see what is left.');
  if (/UNIQUE.*plan_payments\.user_id/.test(text)) return new ApiError('payment_waiting', 'You already told us about a payment. We are checking it.');
  return error;
}

export function databaseMessage(error: unknown): string {
  let text = '';
  for (let e = error; e instanceof Error; e = e.cause) text += `${e.message}\n`;
  return text;
}

export const alreadyReplaced = () =>
  new ApiError('already_replaced', 'This record was already corrected or voided. Reload to see the latest version.');

export const alreadyInvoiced = () => new ApiError('already_handled', 'An invoice was already made from this estimate');
export const numberTaken = () => new ApiError('number_taken', 'This number is already used. Choose another one.');
export const changedMeanwhile = () => new ApiError('changed_meanwhile', 'This was changed in the meantime. Reload to see the latest version.');
export const hasPayments = () => new ApiError('has_payments', 'Something was already paid or credited on it, so it can’t be voided. Correct it with a credit note or vendor credit instead');
export const bankLineHandled = () => new ApiError('already_handled', 'This line was already dealt with. Reload to see it.');
