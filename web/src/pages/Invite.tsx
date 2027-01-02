import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, type ReactNode } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { toast } from 'sonner';
import { api, ApiError, type Me } from '@/api/client';
import { Stage } from '@/components/Stage';
import { Button } from '@/components/ui/button';
import { FormError } from '@/components/ui/form';
import { Card, LoadError, Skeleton } from '@/components/ui/misc';
import { forgetInvite, keepInvite, keptInvite } from '@/lib/invite';
import { choiceOf, ROLES } from '@/lib/roles';
import { signOut } from '@/lib/session';

/** Moves the token out of the address bar, then shows the page. Runs before anyone is asked to sign in. */
export function InviteLink({ children }: { children: ReactNode }) {
  const token = useLocation().hash.slice(1);
  const navigate = useNavigate();
  useEffect(() => {
    if (!token) return;
    keepInvite(token);
    navigate('/invite', { replace: true });
  }, [token, navigate]);
  return token ? null : children;
}

export function Invite({ me }: { me: Me }) {
  const token = keptInvite();
  return token ? <Open key={token} token={token} me={me} /> : <Navigate to="/open" replace />;
}

function Open({ token, me }: { token: string; me: Me }) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const invite = useQuery({ queryKey: ['invite', token], queryFn: ({ signal }) => api.previewInvite(token, signal), staleTime: Infinity });
  const join = useMutation({
    mutationFn: () => api.acceptInvite(token),
    onSuccess: async (entity) => {
      await client.invalidateQueries({ queryKey: ['me'] });
      forgetInvite();
      toast.success(`You joined ${entity.name}`);
      navigate(`/e/${entity.id}`, { replace: true });
    },
  });
  const leave = () => {
    forgetInvite();
    navigate('/open', { replace: true });
  };
  const error = invite.error;
  const code = error instanceof ApiError ? error.code : undefined;
  const account = <strong className="font-medium wrap-anywhere text-foreground">{me.email}</strong>;

  return (
    <Stage title="Better together" text="One set of books, kept together. Each entry shows who added it.">
      <Card className="grid gap-4 p-6">
        {invite.data ? (
          <>
            <h2 className="text-xl font-semibold tracking-tight wrap-anywhere">Join {invite.data.entity_name}</h2>
            <p className="text-sm text-muted-foreground">
              {invite.data.invited_by} invited you{invite.data.sees === 'own' ? '' : ` as ${invite.data.role === 'viewer' ? 'a' : 'an'} ${ROLES[invite.data.role].label.toLowerCase()}`}. You can {ROLES[choiceOf(invite.data)].can}
            </p>
            <p className="text-sm text-muted-foreground">You’re signed in as {account}. The other members will see your name and this address.</p>
            <FormError error={join.error} />
            <div className="flex justify-end gap-2">
              <Button variant="ghost" disabled={join.isPending} onClick={leave}>Not now</Button>
              <Button busy={join.isPending} onClick={() => join.mutate()}>Join</Button>
            </div>
          </>
        ) : code === 'email_mismatch' ? (
          <>
            <h2 className="text-xl font-semibold tracking-tight">This invite is for another address</h2>
            <p className="text-sm text-muted-foreground">You’re signed in as {account}. Sign in with the address that was invited, or ask for an invite to this one.</p>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="ghost" onClick={leave}>Not now</Button>
              <Button onClick={() => void signOut(client)}>Use another account</Button>
            </div>
          </>
        ) : code === 'not_found' || code === 'invite_expired' || code === 'already_member' ? (
          <>
            <h2 className="text-xl font-semibold tracking-tight">{code === 'already_member' ? 'You already joined' : 'This invite no longer works'}</h2>
            <p className="text-sm text-muted-foreground">
              {code === 'already_member' ? 'You can open these books from the list at the top of the app.'
                : code === 'invite_expired' ? 'It has expired. Ask the person who invited you for a new link.'
                  : 'It was already used, cancelled or replaced by a newer one. Ask the person who invited you for a new link.'}
            </p>
            <Button className="justify-self-end" onClick={leave}>Continue to Myserly</Button>
          </>
        ) : error ? <LoadError error={error} retry={() => void invite.refetch()} /> : <Skeleton className="h-32" />}
      </Card>
    </Stage>
  );
}
