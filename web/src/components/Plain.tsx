import { ArrowLeft } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Brand } from './Brand';
import { Title } from './ui/misc';

/** A page about the login instead of about one set of books. */
export const Plain = ({ title, actions, children }: { title: string; actions?: ReactNode; children: ReactNode }) => (
  <div className="mx-auto grid w-full max-w-6xl gap-4 p-4 pb-16 md:gap-5 md:p-8">
    <header className="flex items-center justify-between gap-3">
      <Brand />
      <Link to="/open" className="flex items-center gap-1.5 text-sm text-accent-foreground underline-offset-4 hover:underline"><ArrowLeft className="size-4" aria-hidden />Back to the books</Link>
    </header>
    <main className="enter"><div className="grid gap-4 md:gap-5"><Title actions={actions}>{title}</Title>{children}</div></main>
  </div>
);
