import type { Member } from '@/api/client';

export type Role = Member['role'];
/** Roles as they are chosen: seeing only one's own entries is a choice like the others (ADR-049). */
export type Choice = Role | 'own';
export const choiceOf = ({ role, sees }: Pick<Member, 'role' | 'sees'>): Choice => (role === 'bookkeeper' && sees === 'own' ? 'own' : role);
export const fromChoice = <C extends Choice>(choice: C) => ({
  role: (choice === 'own' ? 'bookkeeper' : choice) as Exclude<C, 'own'> | 'bookkeeper', ...((choice === 'own' || choice === 'bookkeeper') && { sees: choice === 'own' ? 'own' as const : 'all' as const }),
});

/** Names that fit a household as well as a business. `can` follows "You can" or "They can". */
export const ROLES: Record<Choice, { label: string; can: string }> = {
  owner: { label: 'Owner', can: 'do everything, including deleting these books.' },
  admin: { label: 'Admin', can: 'add and change everything, invite people and change settings.' },
  bookkeeper: { label: 'Editor', can: 'add and change transactions, budgets and recurring entries.' },
  own: { label: 'Only their own', can: 'add expenses and income, and see those and what is left of the budgets. No balances, and nothing of the others.' },
  viewer: { label: 'Viewer', can: 'see and download everything, but not change it.' },
};
