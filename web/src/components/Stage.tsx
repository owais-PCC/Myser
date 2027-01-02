import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { Brand } from './Brand';
import { Light } from './Light';

/** The pages outside any books: words on the light, and beside or over it what to do. */
export const Stage = ({ title, text, children, step }: { title: string; text?: ReactNode; children: ReactNode; /** Which of several pages in a row this is, so that each comes in anew. */ step?: string }) => (
  <main className="relative isolate grid min-h-dvh content-end lg:grid-cols-[1.1fr_1fr] lg:content-stretch">
    <Light className="lg:fixed lg:inset-4 lg:right-[calc(100%/2.1)] lg:rounded-[2rem]" />
    {/* Stays in sight next to a page that is longer than the window. */}
    <div className={cn('flex flex-col justify-between p-6 pt-8 text-white lg:sticky lg:top-0 lg:h-dvh lg:p-14', step ? 'gap-8' : 'gap-16')}>
      <Brand />
      <div key={step} className="enter max-w-xl pb-4">
        <div>
          <h1 className={cn('leading-[1.05] font-semibold tracking-tight text-balance wrap-anywhere lg:text-7xl', step ? 'text-4xl' : 'text-5xl')}>{title}</h1>
          {text && <p className="mt-4 max-w-md text-white/85 lg:mt-5 lg:text-lg">{text}</p>}
        </div>
      </div>
    </div>
    <div key={step} className="enter rounded-t-[2rem] bg-background p-6 pt-8 lg:grid lg:content-center lg:rounded-none lg:p-14">
      <div className="mx-auto grid w-full max-w-md gap-6">{children}</div>
    </div>
  </main>
);
