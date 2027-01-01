import { ChevronRight } from 'lucide-react';
import { Link } from 'react-router';
import { useBooks } from '@/api/queries';
import { moreFor } from '@/components/pages';
import { Card, Title } from '@/components/ui/misc';

/** The pages that don't fit in a phone's navigation. */
export const More = () => (
  <div className="grid gap-4">
    <Title>More</Title>
    <Card className="p-2">
      <nav aria-label="More pages">
        <ul>
          {moreFor(useBooks().entity).map(({ to, label, icon: Icon }) => (
            <li key={to}>
              <Link to={`../${to}`} className="springy flex items-center gap-4 rounded-lg p-3 font-medium hover:bg-muted">
                <span className="grid size-11 place-items-center rounded-lg bg-accent text-accent-foreground"><Icon className="size-5" aria-hidden /></span>
                <span className="flex-1">{label}</span><ChevronRight className="size-4 text-muted-foreground" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </Card>
  </div>
);
