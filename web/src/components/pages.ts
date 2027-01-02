import { ArrowLeftRight, ChartColumn, Ellipsis, FileText, Gauge, House, Landmark, ReceiptText, Repeat, Settings, Users, WalletCards } from 'lucide-react';
import type { Entity } from '@/api/client';

const page = (to: string, label: string, icon: typeof House, end = false) => ({ to, label, icon, end });
const [overview, transactions, recurring, budgets, reports, accounts, settings] = [
  page('.', 'Overview', House, true), page('transactions', 'Transactions', ArrowLeftRight), page('recurring', 'Recurring', Repeat),
  page('budgets', 'Budgets', Gauge), page('reports', 'Reports', ChartColumn), page('accounts', 'Accounts', WalletCards), page('settings', 'Settings', Settings),
];
const [invoices, bills, contacts] = [page('invoices', 'Invoices', FileText), page('bills', 'Bills', ReceiptText), page('contacts', 'Contacts', Users)];
const bank = page('bank', 'Bank', Landmark);
const more = page('more', 'More', Ellipsis);

const isBusiness = (entity: Entity) => entity.kind === 'business';
/** Someone who only sees their own entries has no use for the rest, and the server refuses it (ADR-049). */
export const pagesFor = (entity: Entity) =>
  (entity.sees === 'own' ? [overview, transactions, budgets, settings] : isBusiness(entity) ? [overview, invoices, bills, contacts, transactions, bank, recurring, budgets, reports, accounts, settings]
    : [overview, transactions, bank, recurring, budgets, reports, accounts, settings]);
/** Four fit in a phone's dock, around the button to add something. The rest is under More. */
export const phonePagesFor = (entity: Entity) => (entity.sees === 'own' ? pagesFor(entity) : isBusiness(entity) ? [overview, invoices, bills, more] : [overview, transactions, budgets, more]);
/** What the phone's More page lists. */
export const moreFor = (entity: Entity) => pagesFor(entity).filter((p) => !phonePagesFor(entity).includes(p));
