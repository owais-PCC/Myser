import { keepPreviousData, QueryCache, QueryClient, queryOptions, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, use } from 'react';
import { api, ApiError, ConnectionError, type Account, type AgedType, type BankFile, type DocumentFilter, type Entity, type Me, type TransactionFilter } from './client';

export const queryClient: QueryClient = new QueryClient({
  queryCache: new QueryCache({
    // Refused although the page offered it: this user was removed or their role was changed meanwhile.
    onError: (error, query) => {
      if (query.queryKey[0] === 'entity' && error instanceof ApiError && (error.status === 403 || error.status === 404)) {
        void queryClient.invalidateQueries({ queryKey: ['me'] });
      }
    },
  }),
  defaultOptions: {
    // 'always': fail at once when offline. The default would hold a save back and send it later (ADR-014: no queue).
    queries: { staleTime: 30_000, networkMode: 'always', retry: (count, error) => error instanceof ConnectionError && count < 1 },
    mutations: { networkMode: 'always' },
  },
});

export const meQuery = queryOptions({ queryKey: ['me'], queryFn: ({ signal }) => api.me(signal) });

const inEntity = (id: string, ...rest: unknown[]) => ['entity', id, ...rest];

/** The open books, provided by the layout to every page under /e/:entityId. */
export type Books = { me: Me; entity: Entity; accounts: Account[]; canPost: boolean; canManage: boolean; /** Sees only what they added themselves (ADR-049). */ ownOnly: boolean };
/** What someone may do in these books. */
export const rightsIn = (entity: Entity) => ({
  canPost: entity.role !== 'viewer' && !entity.view_only, canManage: !entity.view_only && (entity.role === 'owner' || entity.role === 'admin'), ownOnly: entity.sees === 'own',
});
export const BooksContext = createContext<Books | null>(null);
export const useBooks = () => use(BooksContext)!;

export const useAccounts = (id: string) => useQuery({ queryKey: inEntity(id, 'accounts'), queryFn: ({ signal }) => api.accounts(id, signal) });

export const useSetup = (id: string, enabled = true) => useQuery({ queryKey: inEntity(id, 'setup'), queryFn: ({ signal }) => api.setup(id, signal), enabled });

export const useMembers = (id: string) => useQuery({ queryKey: inEntity(id, 'members'), queryFn: ({ signal }) => api.members(id, signal) });
export const useInvites = (id: string, enabled: boolean) =>
  useQuery({ queryKey: inEntity(id, 'invites'), queryFn: ({ signal }) => api.invites(id, signal), enabled });

export const useSummary = (id: string, range: { from: string; to: string }) =>
  useQuery({ queryKey: inEntity(id, 'summary', range), queryFn: ({ signal }) => api.summary(id, range, signal), placeholderData: keepPreviousData });

export const useIncomeAndSpending = (id: string, range: { from: string; to: string }) =>
  useQuery({ queryKey: inEntity(id, 'income-and-spending', range), queryFn: ({ signal }) => api.incomeAndSpending(id, range, signal) });

export const useNetWorth = (id: string, range: { from: string; to: string }) =>
  useQuery({ queryKey: inEntity(id, 'net-worth', range), queryFn: ({ signal }) => api.netWorth(id, range, signal) });

export const useBudgets = (id: string, month: string) =>
  useQuery({ queryKey: inEntity(id, 'budgets', month), queryFn: ({ signal }) => api.budgets(id, month, signal) });

export const useRecurring = (id: string, enabled = true) => useQuery({ queryKey: inEntity(id, 'recurring'), queryFn: ({ signal }) => api.recurring(id, signal), enabled });

export const useTransactions = (id: string, filter: TransactionFilter) =>
  useInfiniteQuery({
    queryKey: inEntity(id, 'transactions', filter),
    queryFn: ({ pageParam, signal }) => api.transactions(id, filter, pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    placeholderData: keepPreviousData,
  });

export const useContacts = (id: string) => useQuery({ queryKey: inEntity(id, 'contacts'), queryFn: ({ signal }) => api.contacts(id, signal) });
export const useTaxRates = (id: string) => useQuery({ queryKey: inEntity(id, 'tax-rates'), queryFn: ({ signal }) => api.taxRates(id, signal) });

export const useDocuments = (id: string, filter: DocumentFilter) =>
  useInfiniteQuery({
    queryKey: inEntity(id, 'documents', filter),
    queryFn: ({ pageParam, signal }) => api.documents(id, filter, pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    placeholderData: keepPreviousData,
  });
export const useDocument = (id: string, doc: string | null | undefined) =>
  useQuery({ queryKey: inEntity(id, 'document', doc), queryFn: ({ signal }) => api.document(id, doc!, signal), enabled: Boolean(doc) });

export const useBalanceSheet = (id: string, date: string) => useQuery({ queryKey: inEntity(id, 'balance-sheet', date), queryFn: ({ signal }) => api.balanceSheet(id, date, signal) });
export const useTrialBalance = (id: string, date: string) => useQuery({ queryKey: inEntity(id, 'trial-balance', date), queryFn: ({ signal }) => api.trialBalance(id, date, signal) });
export const useTaxReport = (id: string, range: { from: string; to: string }) =>
  useQuery({ queryKey: inEntity(id, 'tax', range), queryFn: ({ signal }) => api.taxReport(id, range, signal) });
export const useAged = (id: string, type: AgedType, date: string, enabled = true) =>
  useQuery({ queryKey: inEntity(id, 'aged', type, date), queryFn: ({ signal }) => api.aged(id, type, date, signal), enabled });

export const useBankImports = (id: string) => useQuery({ queryKey: inEntity(id, 'bank-imports'), queryFn: ({ signal }) => api.bankImports(id, signal) });
export const useBankLines = (id: string, filter: { account_id?: string; state: 'open' | 'done' }) =>
  useInfiniteQuery({
    queryKey: inEntity(id, 'bank-lines', filter),
    queryFn: ({ pageParam, signal }) => api.bankLines(id, filter, pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
  });
export const useBankChecks = (id: string) => useQuery({ queryKey: inEntity(id, 'bank-checks'), queryFn: ({ signal }) => api.bankChecks(id, signal) });
export const useBankComparison = (id: string, account: string, date: string) =>
  useQuery({ queryKey: inEntity(id, 'bank-comparison', account, date), queryFn: ({ signal }) => api.compareWithBank(id, account, date, signal), enabled: Boolean(date), placeholderData: keepPreviousData });
/** What a file holds. `file.key` stands for its content, which is too long for a key. */
export const useBankPreview = (id: string, file: { key: string; body: BankFile } | undefined) =>
  useQuery({
    queryKey: inEntity(id, 'bank-preview', file?.key, file?.body.account_id, file?.body.columns),
    queryFn: ({ signal }) => api.previewBankFile(id, file!.body, signal), enabled: Boolean(file), placeholderData: keepPreviousData, gcTime: 0,
  });

/** A change to the open books. Everything shown about them is loaded again, whether it succeeded or not. */
export function useWrite<T, V>(entityId: string, run: (values: V) => Promise<T>, onDone?: (result: T) => void) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: onDone,
    onSettled: () => client.invalidateQueries({ queryKey: inEntity(entityId) }),
  });
}
