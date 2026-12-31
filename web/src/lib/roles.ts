import type { Member } from '@/api/client';

export type Role = Member['role'];

/** Names that fit a household as well as a business. `can` follows "You can" or "They can". */
export const ROLES: Record<Role, { label: string; can: string }> = {
  owner: { label: 'Owner', can: 'do everything, including deleting these books.' },
  admin: { label: 'Admin', can: 'add and change everything, invite people and change settings.' },
  bookkeeper: { label: 'Editor', can: 'add and change transactions, budgets and recurring entries.' },
  viewer: { label: 'Viewer', can: 'see and download everything, but not change it.' },
};
