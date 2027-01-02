import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { session } from '@/api/client';
import { GoogleMark } from '@/components/GoogleMark';
import { Stage } from '@/components/Stage';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/cn';
import { keptInvite } from '@/lib/invite';
import { FormError, Input } from '@/components/ui/form';
import { Card } from '@/components/ui/misc';

const LABELS: Record<string, string> = { google: 'Google', apple: 'Apple' };
const PROVIDERS = (import.meta.env.VITE_SIGN_IN ?? 'google,apple').split(',').map((p: string) => p.trim()).filter((p: string) => p in LABELS) as string[];

export function SignIn() {
  const [params] = useSearchParams();
  const social = useMutation({ mutationFn: session.signInWith });
  return (
    <Stage title={keptInvite() ? 'You’re invited' : 'Know where your money goes'}
      text={keptInvite() ? 'Sign in with the address that was invited. That also creates an account if you’re new.' : 'Spending, invoices, bills and taxes in one place, for you, your family and your business.'}>
      <h2 className="text-2xl font-semibold tracking-tight">Sign in or create an account</h2>
      <div className="grid gap-3">
        {PROVIDERS.map((p) => (
          // The colours, letters and sign are those Google asks for.
          <Button key={p} variant="outline" className={cn('h-13 text-base', p === 'google' && 'gap-3 border-[#747775] bg-white font-[Roboto] text-[#1f1f1f] hover:bg-[#f2f2f2] [&_svg]:size-5')} busy={social.isPending && social.variables === p} disabled={social.isPending || social.isSuccess} onClick={() => social.mutate(p)}>
            {p === 'google' && !(social.isPending && social.variables === p) && <GoogleMark />}
            Continue with {LABELS[p]}
          </Button>
        ))}
        <FormError error={social.error ?? (params.has('error') && 'Sign-in was cancelled or failed. Try again.')} />
      </div>
      <p className="text-sm text-muted-foreground">By going on, you agree to the <a className="underline underline-offset-4" href="/terms">terms</a> and the <a className="underline underline-offset-4" href="/privacy">privacy policy</a>.</p>
      {import.meta.env.DEV && <LocalSignIn />}
    </Stage>
  );
}

/** Development only: not part of the built app, and the API refuses it unless it runs on localhost. */
function LocalSignIn() {
  const client = useQueryClient();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const enter = useMutation({
    mutationFn: (create: boolean) => (create ? session.signUp(email, password, email.split('@')[0]!) : session.signIn(email, password)),
    onSuccess: async () => {
      await client.resetQueries();
      navigate('/open', { replace: true });
    },
  });
  return (
    <Card className="p-5">
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); enter.mutate(false); }}>
        <p className="text-sm text-muted-foreground">Local development only. Any email works.</p>
        <Input label="Email" type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
        <Input label="Password" type="password" required minLength={8} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} hint="At least 8 characters" />
        <FormError error={enter.error} />
        <div className="grid grid-cols-2 gap-2">
          <Button type="submit" busy={enter.isPending}>Sign in</Button>
          <Button variant="outline" disabled={enter.isPending} onClick={(e) => e.currentTarget.form!.reportValidity() && enter.mutate(true)}>Create account</Button>
        </div>
      </form>
    </Card>
  );
}
