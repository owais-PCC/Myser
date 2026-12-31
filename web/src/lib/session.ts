import type { QueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { session } from '@/api/client';

/** Leaves with a full page load, so nothing of this user stays in memory. */
export async function signOut(client: QueryClient) {
  try {
    await session.signOut();
    client.clear();
    location.assign('/signin');
  } catch (error) {
    toast.error((error as Error).message);
  }
}
