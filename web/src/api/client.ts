import type { components } from './schema';

type S = components['schemas'];
export type Me = S['Me'];
export type Entity = S['Entity'];
export type EntityCreate = S['EntityCreate'];
export type Account = S['Account'];
export type AccountCreate = S['AccountCreate'];
export type Transaction = S['Transaction'];
export type TransactionInput = S['TransactionInput'];
export type TransactionDetails = S['TransactionDetails'];
export type TransferInput = S['TransferInput'];
export type Receipt = S['Receipt'];
export type Summary = S['Summary'];
export type Budgets = S['Budgets'];
export type BudgetInput = S['BudgetInput'];
export type IncomeAndSpending = S['IncomeAndSpending'];
export type NetWorth = S['NetWorth'];
export type RecurringRule = S['RecurringRule'];
export type RecurringInput = S['RecurringInput'];
export type Member = S['Member'];
export type Invite = S['Invite'];
export type InvitePreview = S['InvitePreview'];
export type Contact = S['Contact'];
export type ContactInput = S['ContactInput'];
export type TaxRate = S['TaxRate'];
export type TaxRates = S['TaxRates'];
export type TaxRateInput = S['TaxRateInput'];
export type DocumentType = S['DocumentType'];
export type DocumentInput = S['DocumentInput'];
export type DocumentSummary = S['DocumentSummary'];
/** An invoice or bill. Not called Document, which is the browser's page. */
export type Doc = S['Document'];
export type PaymentInput = S['PaymentInput'];
export type BankColumns = S['BankColumns'];
export type BankFile = S['BankFile'];
export type BankPreview = S['BankPreview'];
export type BankCheck = S['BankCheck'];
export type BankComparison = S['BankComparison'];
export type BankImport = S['BankImport'];
export type BankImports = S['BankImports'];
export type BankLine = S['BankLine'];
export type BankSettleLine = S['BankSettleLine'];
export type BalanceSheet = S['BalanceSheet'];
export type TrialBalance = S['TrialBalance'];
export type TaxReport = S['TaxReport'];
export type AgedReport = S['AgedReport'];
/** Reports have a side for sales and one for purchases. */
export type AgedType = AgedReport['type'];
export type Setup = S['Setup'];
export type SetupStep = S['SetupStepId'];
export type MyPlan = S['MyPlan'];
export type PlanPage = S['PlanPage'];
export type PlanPayment = S['PlanPayment'];
export type PayMethod = S['PayMethod'];
export type AdminOverview = S['AdminOverview'];
export type AdminUser = S['AdminUser'];
export type AdminUserDetails = S['AdminUserDetails'];
export type AdminPayment = S['AdminPayment'];
type Range = { from: string; to: string };
type Page<T> = { data: T[]; next_cursor: string | null };

/** Online, the API has the same address as the app. */
export const API_ORIGIN: string = import.meta.env.VITE_API_ORIGIN ?? (import.meta.env.DEV ? 'http://localhost:8787' : '');

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

/** The connection failed, so it isn't known whether the server acted on the request. */
export class ConnectionError extends Error {
  constructor() {
    super('No connection to Myserly. Check your internet and try again.');
  }
}

async function send(path: string, init: RequestInit): Promise<any> {
  let response: Response;
  try {
    response = await fetch(API_ORIGIN + path, { credentials: 'include', ...init });
  } catch (error) {
    if (init.signal?.aborted) throw error;
    throw new ConnectionError();
  }
  const text = await response.text();
  const body = text && (response.headers.get('content-type') ?? '').includes('json') ? JSON.parse(text) : undefined;
  if (response.ok) return body;
  const field = body?.errors?.[0];
  // An idempotency mismatch means the first attempt did arrive and the form was changed since.
  const message = body?.code === 'idempotency_mismatch'
    ? 'Your first attempt was saved, but these later changes were not. Close this and check the list.'
    : field ? `${field.message} (${field.path})` : (body?.title ?? body?.message ?? `The server answered with error ${response.status}`);
  throw new ApiError(response.status, body?.code ?? 'unknown', message);
}

const get = (path: string, signal?: AbortSignal) => send(`/v1${path}`, { signal });
const write = (method: string, path: string, body?: unknown, key?: string) =>
  send(`/v1${path}`, {
    method,
    headers: { ...(body !== undefined && { 'content-type': 'application/json' }), ...(key && { 'idempotency-key': key }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

/** One per user action, reused on every retry of it. */
export const newKey = () => crypto.randomUUID();

export type TransactionFilter = { from?: string; to?: string; kind?: string; account_id?: string; q?: string; limit?: number };

export type DocumentFilter = { type: DocumentType; state?: string; contact_id?: string; q?: string; limit?: number };

function query(values: Record<string, string | number | undefined>) {
  const q = new URLSearchParams();
  for (const [name, value] of Object.entries(values)) if (value) q.set(name, String(value));
  return q.size ? `?${q}` : '';
}

export const api = {
  me: (signal?: AbortSignal): Promise<Me> => get('/me', signal),
  deleteMe: (): Promise<void> => write('DELETE', '/me'),

  plan: (signal?: AbortSignal): Promise<PlanPage> => get('/plan', signal),
  /** Starts the free month, or changes what is tried in it. */
  tryPlan: (plan: S['PlanId']): Promise<MyPlan> => write('POST', '/plan/trial', { plan }),
  askForPlan: (body: S['PlanPaymentInput'], key: string): Promise<PlanPayment> => write('POST', '/plan/payments', body, key),
  payByCard: (body: { plan: S['PlanId']; period: 'month' | 'year'; currency: S['PlanCurrency'] }): Promise<{ url: string }> => write('POST', '/plan/card', body),
  changeCardPlan: (body: { plan: S['PlanId']; period: 'month' | 'year'; preview?: boolean }): Promise<{ due_minor: number; currency: string; next_at: string }> => write('POST', '/plan/card/change', body),
  refreshCard: (): Promise<void> => write('POST', '/plan/card/refresh'),
  cardPortal: (): Promise<{ url: string }> => write('POST', '/plan/card/portal'),
  cardSetup: (signal?: AbortSignal): Promise<S['CardSetup']> => get('/admin/card', signal),
  connectCards: (): Promise<S['CardSetup']> => write('POST', '/admin/card'),
  withdrawPayment: (id: string): Promise<void> => write('POST', `/plan/payments/${id}/withdraw`),

  adminOverview: (signal?: AbortSignal): Promise<AdminOverview> => get('/admin/overview', signal),
  adminUsers: (filter: { q?: string; status?: string }, cursor?: string, signal?: AbortSignal): Promise<Page<AdminUser>> => get(`/admin/users${query({ ...filter, cursor })}`, signal),
  adminUser: (id: string, signal?: AbortSignal): Promise<AdminUserDetails> => get(`/admin/users/${id}`, signal),
  changeUser: (id: string, body: { super_user?: boolean; plan?: S['PlanId']; paid_until?: string | null; trial_ends_at?: string }): Promise<AdminUserDetails> => write('PATCH', `/admin/users/${id}`, body),
  adminPayments: (filter: { status?: string }, cursor?: string, signal?: AbortSignal): Promise<Page<AdminPayment>> => get(`/admin/payments${query({ ...filter, cursor })}`, signal),
  decidePayment: (id: string, decision: 'received' | 'declined' | 'refunded'): Promise<AdminPayment> => write('POST', `/admin/payments/${id}/decide`, { decision }),
  savePayMethod: (body: S['PayMethodInput'], id?: string): Promise<PayMethod> => (id ? write('PUT', `/admin/pay-methods/${id}`, body) : write('POST', '/admin/pay-methods', body)),
  removePayMethod: (id: string): Promise<void> => write('DELETE', `/admin/pay-methods/${id}`),

  createEntity: (body: EntityCreate, key: string): Promise<Entity> => write('POST', '/entities', body, key),
  updateEntity: (id: string, body: S['EntityUpdate']): Promise<Entity> => write('PATCH', `/entities/${id}`, body),
  deleteEntity: (id: string): Promise<void> => write('DELETE', `/entities/${id}`),

  setup: (id: string, signal?: AbortSignal): Promise<Setup> => get(`/entities/${id}/setup`, signal),
  closeSetup: (id: string): Promise<void> => write('POST', `/entities/${id}/setup/close`),

  members: async (id: string, signal?: AbortSignal): Promise<Member[]> => (await get(`/entities/${id}/members`, signal)).data,
  updateMember: (id: string, user: string, body: { role: Member['role']; sees?: Member['sees'] }): Promise<Member> => write('PATCH', `/entities/${id}/members/${user}`, body),
  removeMember: (id: string, user: string): Promise<void> => write('DELETE', `/entities/${id}/members/${user}`),
  invites: async (id: string, signal?: AbortSignal): Promise<Invite[]> => (await get(`/entities/${id}/invites`, signal)).data,
  /** Repeating this replaces the first link, so it needs no key. */
  createInvite: (id: string, body: { email: string; role: Invite['role']; sees?: Invite['sees'] }): Promise<{ invite: Invite; url: string; emailed: boolean }> => write('POST', `/entities/${id}/invites`, body),
  revokeInvite: (id: string, invite: string): Promise<void> => write('DELETE', `/entities/${id}/invites/${invite}`),
  /** Sent as a POST only to keep the token out of addresses and logs. */
  previewInvite: (token: string, signal?: AbortSignal): Promise<InvitePreview> =>
    send('/v1/invites/preview', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token }), signal }),
  acceptInvite: (token: string): Promise<Entity> => write('POST', '/invites/accept', { token }),

  accounts: async (id: string, signal?: AbortSignal): Promise<Account[]> =>
    (await get(`/entities/${id}/accounts?include_archived=true`, signal)).data,
  createAccount: (id: string, body: AccountCreate, key: string): Promise<Account> => write('POST', `/entities/${id}/accounts`, body, key),
  updateAccount: (id: string, accountId: string, body: S['AccountUpdate']): Promise<Account> =>
    write('PATCH', `/entities/${id}/accounts/${accountId}`, body),
  setBalance: (id: string, accountId: string, body: { date: string; balance_minor: number; base_balance_minor?: number }, key: string): Promise<Account> =>
    write('POST', `/entities/${id}/accounts/${accountId}/balance`, body, key),

  summary: (id: string, range: Range, signal?: AbortSignal): Promise<Summary> =>
    get(`/entities/${id}/summary${query(range)}`, signal),

  incomeAndSpending: (id: string, range: Range, signal?: AbortSignal): Promise<IncomeAndSpending> =>
    get(`/entities/${id}/reports/income-and-spending${query(range)}`, signal),
  netWorth: (id: string, range: Range, signal?: AbortSignal): Promise<NetWorth> => get(`/entities/${id}/reports/net-worth${query(range)}`, signal),

  budgets: (id: string, month: string, signal?: AbortSignal): Promise<Budgets> => get(`/entities/${id}/budgets${query({ month })}`, signal),
  /** Repeating this changes nothing, so it needs no key. */
  setBudget: (id: string, body: BudgetInput): Promise<Budgets> => write('PUT', `/entities/${id}/budgets`, body),

  /** Shares an amount out among the categories that aren't decided yet. */
  suggestBudget: (id: string, amount: number, without: string[]): Promise<S['BudgetSuggestion']> => get(`/entities/${id}/budgets/suggestion${query({ amount_minor: amount, without: without.join(',') || undefined })}`),

  recurring: async (id: string, signal?: AbortSignal): Promise<RecurringRule[]> => (await get(`/entities/${id}/recurring`, signal)).data,
  createRecurring: (id: string, body: RecurringInput, key: string): Promise<RecurringRule> => write('POST', `/entities/${id}/recurring`, body, key),
  updateRecurring: (id: string, rule: string, body: RecurringInput): Promise<RecurringRule> => write('PUT', `/entities/${id}/recurring/${rule}`, body),
  deleteRecurring: (id: string, rule: string): Promise<void> => write('DELETE', `/entities/${id}/recurring/${rule}`),
  confirmDate: (id: string, rule: string, date: string, body: S['RecurringConfirm'], key: string): Promise<Transaction> =>
    write('POST', `/entities/${id}/recurring/${rule}/dates/${date}/confirm`, body, key),
  skipDate: (id: string, rule: string, date: string): Promise<void> => write('POST', `/entities/${id}/recurring/${rule}/dates/${date}/skip`),

  transactions: (id: string, filter: TransactionFilter, cursor: string | undefined, signal?: AbortSignal): Promise<Page<Transaction>> =>
    get(`/entities/${id}/transactions${query({ ...filter, cursor })}`, signal),
  createTransaction: (id: string, body: TransactionInput, key: string): Promise<Transaction> => write('POST', `/entities/${id}/transactions`, body, key),
  replaceTransaction: (id: string, old: string, body: TransactionInput, key: string): Promise<Transaction> =>
    write('POST', `/entities/${id}/transactions/${old}/replace`, body, key),
  createTransfer: (id: string, body: TransferInput, key: string): Promise<Transaction> => write('POST', `/entities/${id}/transfers`, body, key),
  replaceTransfer: (id: string, old: string, body: TransferInput, key: string): Promise<Transaction> =>
    write('POST', `/entities/${id}/transfers/${old}/replace`, body, key),
  updateDetails: (id: string, tx: string, body: TransactionDetails): Promise<Transaction> => write('PATCH', `/entities/${id}/transactions/${tx}`, body),
  voidTransaction: (id: string, tx: string): Promise<void> => write('DELETE', `/entities/${id}/transactions/${tx}`),

  contacts: async (id: string, signal?: AbortSignal): Promise<Contact[]> => (await get(`/entities/${id}/contacts`, signal)).data,
  createContact: (id: string, body: ContactInput, key: string): Promise<Contact> => write('POST', `/entities/${id}/contacts`, body, key),
  updateContact: (id: string, contact: string, body: S['ContactUpdate']): Promise<Contact> => write('PATCH', `/entities/${id}/contacts/${contact}`, body),

  taxRates: (id: string, signal?: AbortSignal): Promise<TaxRates> => get(`/entities/${id}/tax-rates`, signal),
  createTaxRate: (id: string, body: TaxRateInput, key: string): Promise<TaxRate> => write('POST', `/entities/${id}/tax-rates`, body, key),
  updateTaxRate: (id: string, rate: string, body: S['TaxRateUpdate']): Promise<TaxRate> => write('PATCH', `/entities/${id}/tax-rates/${rate}`, body),

  documents: (id: string, filter: DocumentFilter, cursor: string | undefined, signal?: AbortSignal): Promise<Page<DocumentSummary>> =>
    get(`/entities/${id}/documents${query({ ...filter, cursor })}`, signal),
  document: (id: string, doc: string, signal?: AbortSignal): Promise<Doc> => get(`/entities/${id}/documents/${doc}`, signal),
  createDocument: (id: string, body: DocumentInput, key: string): Promise<Doc> => write('POST', `/entities/${id}/documents`, body, key),
  updateDocument: (id: string, doc: string, body: S['DocumentUpdate']): Promise<Doc> => write('PUT', `/entities/${id}/documents/${doc}`, body),
  deleteDraft: (id: string, doc: string): Promise<void> => write('DELETE', `/entities/${id}/documents/${doc}`),
  answerEstimate: (id: string, doc: string, answer: 'accepted' | 'declined' | null): Promise<Doc> => write('PUT', `/entities/${id}/documents/${doc}/answer`, { answer }),
  issueDocument: (id: string, doc: string, revision: number, key: string): Promise<Doc> => write('POST', `/entities/${id}/documents/${doc}/issue`, { revision }, key),
  voidDocument: (id: string, doc: string): Promise<Doc> => write('POST', `/entities/${id}/documents/${doc}/void`),
  applyCredit: (id: string, credit: string, documents: PaymentInput['documents'], key: string): Promise<Doc> =>
    write('POST', `/entities/${id}/documents/${credit}/applications`, { documents }, key),
  removeCredit: (id: string, credit: string, doc: string): Promise<void> => write('DELETE', `/entities/${id}/documents/${credit}/applications/${doc}`),
  createPayment: (id: string, body: PaymentInput, key: string): Promise<Transaction> => write('POST', `/entities/${id}/payments`, body, key),

  balanceSheet: (id: string, date: string, signal?: AbortSignal): Promise<BalanceSheet> => get(`/entities/${id}/reports/balance-sheet${query({ date })}`, signal),
  trialBalance: (id: string, date: string, signal?: AbortSignal): Promise<TrialBalance> => get(`/entities/${id}/reports/trial-balance${query({ date })}`, signal),
  taxReport: (id: string, range: Range, signal?: AbortSignal): Promise<TaxReport> => get(`/entities/${id}/reports/tax${query(range)}`, signal),
  aged: (id: string, type: AgedType, date: string, signal?: AbortSignal): Promise<AgedReport> => get(`/entities/${id}/reports/aged${query({ type, date })}`, signal),

  previewBankFile: (id: string, body: BankFile, signal?: AbortSignal): Promise<BankPreview> =>
    send(`/v1/entities/${id}/bank-imports/preview`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal }),
  importBankFile: (id: string, body: S['BankFileImport'], key: string): Promise<BankImport> => write('POST', `/entities/${id}/bank-imports`, body, key),
  bankImports: (id: string, signal?: AbortSignal): Promise<BankImports> => get(`/entities/${id}/bank-imports`, signal),
  removeBankImport: (id: string, bankImport: string): Promise<void> => write('DELETE', `/entities/${id}/bank-imports/${bankImport}`),
  bankLines: (id: string, filter: { account_id?: string; state: 'open' | 'done' }, cursor?: string, signal?: AbortSignal): Promise<Page<BankLine>> =>
    get(`/entities/${id}/bank-lines${query({ ...filter, cursor })}`, signal),
  bankChecks: (id: string, signal?: AbortSignal): Promise<{ data: BankCheck[] }> => get(`/entities/${id}/bank-checks`, signal),
  compareWithBank: (id: string, account_id: string, date: string, signal?: AbortSignal): Promise<BankComparison> => get(`/entities/${id}/bank-checks/compare${query({ account_id, date })}`, signal),
  saveBankCheck: (id: string, body: S['BankCheckInput'], key: string): Promise<BankCheck> => write('POST', `/entities/${id}/bank-checks`, body, key),
  settleBankLines: (id: string, lines: BankSettleLine[], key: string): Promise<void> => write('POST', `/entities/${id}/bank-lines/settle`, { lines }, key),
  /** Repeating these two changes nothing, so they need no key. */
  ignoreBankLine: (id: string, line: string): Promise<void> => write('POST', `/entities/${id}/bank-lines/${line}/ignore`),
  reopenBankLine: (id: string, line: string): Promise<void> => write('POST', `/entities/${id}/bank-lines/${line}/reopen`),

  uploadReceipt: (id: string, file: File): Promise<Receipt> => {
    const body = new FormData();
    body.set('file', file);
    return send(`/v1/entities/${id}/receipts`, { method: 'POST', body, headers: { 'idempotency-key': newKey() } });
  },
  receiptUrl: (id: string, receipt: string) => `${API_ORIGIN}/v1/entities/${id}/receipts/${receipt}/content`,
};

const auth = (path: string, body: object) =>
  send(`/auth${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

export const session = {
  /** Sends the browser to Google or Apple, which returns to `/open`. */
  async signInWith(provider: string) {
    const { url } = await auth('/sign-in/social', { provider, callbackURL: `${location.origin}/open`, errorCallbackURL: `${location.origin}/signin` });
    // Where to return if it can't be finished (see the API's app-sign-in.ts).
    document.cookie = 'myserly.from=web; path=/auth; max-age=86400; samesite=lax';
    location.assign(url);
  },
  signIn: (email: string, password: string) => auth('/sign-in/email', { email, password }),
  signUp: (email: string, password: string, name: string) => auth('/sign-up/email', { email, password, name }),
  signOut: () => auth('/sign-out', {}),
};
