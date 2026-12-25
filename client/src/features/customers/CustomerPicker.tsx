import type { PersonRef } from '@deskora/shared';
import { useId, useState, type KeyboardEvent } from 'react';
import { Button } from '../../components/ui/Button';
import { inputClass } from '../../components/ui/control-styles';
import { Field } from '../../components/ui/Field';
import { useDebounced } from '../../hooks/use-debounced';
import { useListCustomersQuery } from './customer-api';

interface CustomerPickerProps {
  value: PersonRef | null;
  onChange: (customer: PersonRef | null) => void;
  error?: string;
}

/** A search box with a list below it, following the ARIA combobox pattern. */
export function CustomerPicker({ value, onChange, error }: CustomerPickerProps) {
  const listId = useId();
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const search = useDebounced(text.trim(), 200);
  const { currentData, isFetching } = useListCustomersQuery(
    { search: search || undefined, status: 'active', sort: 'name', limit: 8 },
    { skip: !open },
  );
  const options = currentData?.data ?? [];

  if (value) {
    return (
      <div>
        <p className="mb-1.5 font-medium">Customer</p>
        <div className="border-line-strong rounded-control flex h-9 items-center justify-between border pr-1 pl-3">
          <span className="truncate">{value.name}</span>
          <Button
            variant="ghost"
            size="sm"
            className="h-7"
            aria-label="Choose another customer"
            onClick={() => onChange(null)}
          >
            Change
          </Button>
        </div>
      </div>
    );
  }

  const choose = (index: number) => {
    const option = options[index];
    if (!option) return;
    onChange({ id: option.id, name: option.name });
    setText('');
    setOpen(false);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((index) => Math.min(Math.max(index + step, 0), Math.max(options.length - 1, 0)));
    } else if (event.key === 'Enter' && open) {
      event.preventDefault();
      choose(active);
    } else if (event.key === 'Escape') {
      setOpen(false);
    }
  };

  return (
    <Field label="Customer" hint="Search by the start of a name or email." error={error}>
      {(control) => (
        <div className="relative">
          <input
            {...control}
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={open}
            aria-controls={listId}
            aria-activedescendant={open && options[active] ? `${listId}-${active}` : undefined}
            autoComplete="off"
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              setActive(0);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onBlur={() => setOpen(false)}
            onKeyDown={onKeyDown}
            className={inputClass}
          />
          <div
            className={`rounded-card border-line bg-surface shadow-overlay absolute inset-x-0 top-10 z-20 border p-1 ${open ? '' : 'hidden'}`}
          >
            <ul id={listId} role="listbox" aria-label="Customers">
              {options.map(({ id, name, email }, index) => (
                <li
                  key={id}
                  id={`${listId}-${index}`}
                  role="option"
                  aria-selected={index === active}
                  // Pressing the mouse would move the focus and close the list before the click.
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setActive(index)}
                  onClick={() => choose(index)}
                  className={`rounded-control cursor-pointer px-2 py-1.5 ${index === active ? 'bg-neutral-soft' : ''}`}
                >
                  <span className="block truncate font-medium">{name}</span>
                  <span className="text-ink-muted block truncate">{email}</span>
                </li>
              ))}
            </ul>
            {options.length === 0 && (
              <p role="status" className="text-ink-muted px-2 py-1.5">
                {isFetching ? 'Searching…' : 'No customer found. Choose "New customer" to add one.'}
              </p>
            )}
          </div>
        </div>
      )}
    </Field>
  );
}
