import type { ReactNode } from 'react';
import { Brand } from './Brand';
import { Light } from './Light';

/** The pages outside any books: words on the light, and beside or over it what to do. */
export const Stage = ({ title, text, children }: { title: string; text?: ReactNode; children: ReactNode }) => (
  <main className="relative isolate grid min-h-dvh content-end lg:grid-cols-[1.1fr_1fr] lg:content-stretch">
    <Light className="lg:inset-4 lg:right-[calc(100%/2.1)] lg:rounded-[2rem]" />
    <div className="flex flex-col justify-between gap-16 p-6 pt-8 text-white lg:p-14">
      <Brand />
      <div className="enter max-w-xl pb-4">
        <div>
          <h1 className="text-5xl leading-[1.05] font-semibold tracking-tight text-balance wrap-anywhere lg:text-7xl">{title}</h1>
          {text && <p className="mt-5 max-w-md text-lg text-white/85">{text}</p>}
        </div>
      </div>
    </div>
    <div className="enter rounded-t-[2rem] bg-background p-6 pt-8 lg:grid lg:content-center lg:rounded-none lg:p-14">
      <div className="mx-auto grid w-full max-w-md gap-6">{children}</div>
    </div>
  </main>
);
