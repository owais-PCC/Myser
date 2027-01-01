import { Combobox } from '@base-ui/react/combobox';
import { Select as Base } from '@base-ui/react/select';
import { Check, ChevronDown, Search } from 'lucide-react';
import { Children, Fragment, isValidElement, useId, type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { control, describe, Field, type FieldProps } from './form';

type Option = { value: string; label: string; icon?: string; group?: string };
/** A list this long can be searched. */
const LONG = 8;

const textOf = (node: ReactNode): string => Children.toArray(node).map((n) => (typeof n === 'string' || typeof n === 'number' ? String(n) : '')).join('');

/** Reads `<option>` and `<optgroup>`, the way they are written for the browser's own list. */
function optionsIn(children: ReactNode, group?: string): Option[] {
  return Children.toArray(children).flatMap((node): Option[] => {
    if (!isValidElement<{ value?: string | number; label?: string; 'data-icon'?: string; children?: ReactNode }>(node)) return [];
    const { value, label, children: inside, 'data-icon': icon } = node.props;
    if (node.type === Fragment) return optionsIn(inside, group);
    if (node.type === 'optgroup') return optionsIn(inside, label);
    if (node.type !== 'option') throw new Error('A select takes only options');
    const text = textOf(inside);
    return [{ value: String(value ?? text), label: text, icon, group }];
  });
}

const trigger = 'springy flex h-11 items-center gap-2.5 pr-3.5 pl-4 text-left data-popup-open:bg-transparent data-popup-open:outline-2 data-popup-open:outline-offset-2 data-popup-open:outline-accent-foreground active:scale-100 disabled:cursor-default';
const popup = 'flex max-h-[min(var(--available-height),22rem)] min-w-(--anchor-width) max-w-[min(var(--available-width),24rem)] origin-(--transform-origin) flex-col overflow-hidden rounded-[1.25rem] bg-card text-foreground shadow-2xl ring-1 ring-border outline-none transition duration-200 ease-settle data-ending-style:opacity-0 data-ending-style:duration-100 data-starting-style:opacity-0 motion-safe:data-starting-style:-translate-y-1 motion-safe:data-starting-style:scale-95';
const list = 'min-h-0 flex-1 scroll-py-1.5 overflow-y-auto overscroll-contain p-1.5 outline-none';
const item = 'flex min-h-10 cursor-pointer items-center gap-3 rounded-xl py-1.5 pr-3 pl-2.5 text-sm outline-none select-none data-highlighted:bg-muted data-selected:bg-accent data-selected:font-medium data-selected:text-accent-foreground';
const heading = 'px-2.5 pt-3 pb-1 text-xs font-medium text-muted-foreground';

const Inside = ({ option }: { option: Option }) => (
  <>
    {option.icon && <span aria-hidden className="w-6 shrink-0 text-center text-lg leading-none">{option.icon}</span>}
    <span className="min-w-0 flex-1 wrap-anywhere">{option.label}</span>
  </>
);
const Chosen = ({ option, empty }: { option?: Option; empty: string }) => (
  <>
    {option?.icon && <span aria-hidden className="text-base leading-none">{option.icon}</span>}
    <span className={cn('min-w-0 flex-1 truncate', !option && 'text-muted-foreground')}>{option?.label ?? empty}</span>
  </>
);
const arrow = <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform duration-200 in-data-popup-open:rotate-180" aria-hidden />;
const tick = <Check className="size-4" aria-hidden />;

/** A field that opens a list. Long lists can be searched. An empty option called "Choose…" is what shows until something is chosen. */
export function Select({ label, hint, error, className, children, value, onChange, disabled }:
  FieldProps & { value: string | number; onChange: (value: string) => void; disabled?: boolean; children: ReactNode }) {
  const id = useId();
  const all = optionsIn(children);
  const isPrompt = (o: Option) => o.value === '' && o.label.startsWith('Choose');
  const options = all.filter((o) => !isPrompt(o));
  const empty = all.find(isPrompt)?.label ?? 'Choose';
  const chosen = options.find((o) => o.value === String(value)) ?? null;
  const groups = [...new Set(options.map((o) => o.group))].map((name) => ({ name, items: options.filter((o) => o.group === name) }));
  const field = { ...describe(id, { hint, error }), className: cn(control, trigger) };
  const pick = (next: Option | null) => { if (next && next.value !== String(value)) onChange(next.value); };
  const same = (a: Option, b: Option) => a.value === b.value;

  return (
    <Field {...{ id, label, hint, error, className }}>
      {options.length > LONG ? (
        <Combobox.Root items={groups.length > 1 ? groups : options} value={chosen} onValueChange={pick} disabled={disabled} isItemEqualToValue={same} itemToStringLabel={(o: Option) => o.label} autoHighlight>
          <Combobox.Trigger {...field}><Chosen option={chosen ?? undefined} empty={empty} />{arrow}</Combobox.Trigger>
          <Combobox.Portal>
            <Combobox.Positioner sideOffset={6} align="start" collisionPadding={12} className="z-20 outline-none">
              <Combobox.Popup className={popup} aria-label="Choose from the list">
                <div className="relative border-b p-1.5">
                  <Search className="pointer-events-none absolute top-1/2 left-4.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                  <Combobox.Input placeholder="Search" aria-label="Search the list" className="h-10 w-full rounded-xl bg-transparent pr-3 pl-10 text-base outline-none sm:text-sm" />
                </div>
                <Combobox.Empty className="px-4 text-sm text-muted-foreground not-empty:py-5">Nothing found</Combobox.Empty>
                <Combobox.List className={cn(list, 'empty:hidden')}>
                  {(entry: Option | { name?: string; items: Option[] }) => ('items' in entry ? (
                    <Combobox.Group key={entry.name ?? ''} items={entry.items}>
                      {entry.name && <Combobox.GroupLabel className={heading}>{entry.name}</Combobox.GroupLabel>}
                      <Combobox.Collection>{(o: Option) => <Found key={o.value} option={o} />}</Combobox.Collection>
                    </Combobox.Group>
                  ) : <Found key={entry.value} option={entry} />)}
                </Combobox.List>
              </Combobox.Popup>
            </Combobox.Positioner>
          </Combobox.Portal>
        </Combobox.Root>
      ) : (
        <Base.Root value={chosen} onValueChange={pick} disabled={disabled} isItemEqualToValue={same} itemToStringLabel={(o: Option) => o.label} modal={false}>
          <Base.Trigger {...field}><Chosen option={chosen ?? undefined} empty={empty} />{arrow}</Base.Trigger>
          <Base.Portal>
            <Base.Positioner sideOffset={6} align="start" collisionPadding={12} alignItemWithTrigger={false} className="z-20 outline-none">
              <Base.Popup className={popup}>
                <Base.List className={list}>
                  {groups.map((g) => (
                    <Base.Group key={g.name ?? ''}>
                      {g.name && <Base.GroupLabel className={heading}>{g.name}</Base.GroupLabel>}
                      {g.items.map((o) => <Base.Item key={o.value} value={o} className={item}><Inside option={o} /><Base.ItemIndicator>{tick}</Base.ItemIndicator></Base.Item>)}
                    </Base.Group>
                  ))}
                  {!options.length && <p className="px-2.5 py-3 text-sm text-muted-foreground">Nothing to choose from yet</p>}
                </Base.List>
              </Base.Popup>
            </Base.Positioner>
          </Base.Portal>
        </Base.Root>
      )}
    </Field>
  );
}

const Found = ({ option }: { option: Option }) => (
  <Combobox.Item value={option} className={item}><Inside option={option} /><Combobox.ItemIndicator>{tick}</Combobox.ItemIndicator></Combobox.Item>
);
