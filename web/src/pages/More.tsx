import { ChevronRight } from 'lucide-react';
import { Link } from 'react-router';
import { MORE } from '@/components/pages';
import { Card, Title } from '@/components/ui/misc';

/** The pages that don't fit in a phone's navigation. */
export const More = () => (
  <div className="grid gap-4">
    <Title>More</Title>
    <Card>
      <nav aria-label="More pages">
        <ul className="divide-y">
          {MORE.map(({ to, label, icon: Icon }) => (
            <li key={to}><Link to={`../${to}`} className="flex h-14 items-center gap-3 px-5 text-sm font-medium"><Icon className="size-5 text-muted-foreground" aria-hidden /><span className="flex-1">{label}</span><ChevronRight className="size-4 text-muted-foreground" aria-hidden /></Link></li>
          ))}
        </ul>
      </nav>
    </Card>
  </div>
);
