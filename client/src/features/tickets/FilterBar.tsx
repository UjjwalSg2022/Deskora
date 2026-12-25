import { TICKET_PRIORITIES, TICKET_STATUSES } from '@deskora/shared';
import { ChevronDown, Search, SlidersHorizontal, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '../../components/ui/Button';
import {
  inlineSelectClass,
  inputClass,
  searchClass,
  selectClass,
} from '../../components/ui/control-styles';
import { Menu, MenuCheckbox } from '../../components/ui/Menu';
import { useShortcuts } from '../../hooks/use-shortcuts';
import { PRIORITY_LABELS, STATUS_LABELS } from '../../utils/labels';
import { useListMembersQuery } from '../members/member-api';
import { useListCategoriesQuery, useListTagsQuery } from '../taxonomy/taxonomy-api';
import { useListTeamsQuery } from '../teams/team-api';
import { useWorkspace } from '../workspace/workspace-context';
import { SORTS, type TicketFilters } from './ticket-filters';

interface FilterBarProps {
  filters: TicketFilters;
  onChange: (changes: Partial<TicketFilters>, replace?: boolean) => void;
}

export function FilterBar({ filters, onChange }: FilterBarProps) {
  const { agent, team, category, tag, from, to } = filters;
  const hidden = [agent, team, category, tag, from, to].filter(Boolean).length;
  const [open, setOpen] = useState(hidden > 0);
  return (
    <div className="mb-3 space-y-2">
      <div className="flex flex-wrap gap-2">
        <SearchBox value={filters.q} onChange={(q) => onChange({ q }, true)} />
        {filters.view !== 'deleted' && (
          <MultiSelect
            label="Status"
            options={TICKET_STATUSES}
            labels={STATUS_LABELS}
            value={filters.status}
            onChange={(status) => onChange({ status })}
          />
        )}
        <MultiSelect
          label="Priority"
          options={TICKET_PRIORITIES}
          labels={PRIORITY_LABELS}
          value={filters.priority}
          onChange={(priority) => onChange({ priority })}
        />
        <Button variant="secondary" aria-expanded={open} onClick={() => setOpen(!open)}>
          <SlidersHorizontal aria-hidden className="size-4" />
          More filters{hidden > 0 && ` (${hidden})`}
        </Button>
        <select
          aria-label="Sort"
          value={filters.sort}
          onChange={(event) => onChange({ sort: event.target.value as TicketFilters['sort'] })}
          className={`${inlineSelectClass} sm:ml-auto`}
        >
          {Object.entries(SORTS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>
      {open && <MoreFilters filters={filters} onChange={onChange} />}
    </div>
  );
}

function SearchBox({ value, onChange }: { value: string; onChange: (q: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useShortcuts({ '/': () => input.current?.focus() });
  useEffect(() => () => clearTimeout(timer.current), []);

  // A link or the back button can change the search. Someone who is typing keeps their text.
  useEffect(() => {
    if (input.current && input.current !== document.activeElement) input.current.value = value;
  }, [value]);

  return (
    <div className="relative min-w-52 flex-1 sm:max-w-xs">
      <Search
        aria-hidden
        className="text-ink-muted pointer-events-none absolute top-2.5 left-2.5 size-4"
      />
      <input
        ref={input}
        type="search"
        aria-label="Search tickets"
        placeholder="Words or #number"
        defaultValue={value}
        maxLength={100}
        onChange={(event) => {
          const text = event.target.value;
          clearTimeout(timer.current);
          timer.current = setTimeout(() => onChange(text), 350);
        }}
        className={searchClass}
      />
    </div>
  );
}

interface MultiSelectProps<T extends string> {
  label: string;
  options: readonly T[];
  labels: Record<T, string>;
  value: T[];
  onChange: (value: T[]) => void;
}

function MultiSelect<T extends string>({
  label,
  options,
  labels,
  value,
  onChange,
}: MultiSelectProps<T>) {
  const chosen = value.map((item) => labels[item]).join(', ');
  return (
    <Menu
      trigger={
        <Button variant="secondary">
          {label}
          {chosen && <span className="text-accent max-w-36 truncate">{chosen}</span>}
          <ChevronDown aria-hidden className="text-ink-muted size-4" />
        </Button>
      }
    >
      {options.map((option) => (
        <MenuCheckbox
          key={option}
          checked={value.includes(option)}
          onCheckedChange={(checked) =>
            onChange(checked ? [...value, option] : value.filter((item) => item !== option))
          }
        >
          {labels[option]}
        </MenuCheckbox>
      ))}
    </Menu>
  );
}

interface FilterSelect {
  key: 'agent' | 'team' | 'category' | 'tag';
  label: string;
  any: string;
  options: { id: string; name: string }[] | undefined;
}

function MoreFilters({ filters, onChange }: FilterBarProps) {
  const { workspace } = useWorkspace();
  const members = useListMembersQuery({ workspaceId: workspace.id, limit: 100 });
  const teams = useListTeamsQuery();
  const categories = useListCategoriesQuery();
  const tags = useListTagsQuery();
  const hasOwnAgent = filters.view === 'mine' || filters.view === 'unassigned';

  const selects: FilterSelect[] = [
    { key: 'agent', label: 'Assigned to', any: 'Anyone', options: members.data?.data },
    { key: 'team', label: 'Team', any: 'Any team', options: teams.data },
    { key: 'category', label: 'Category', any: 'Any category', options: categories.data },
    { key: 'tag', label: 'Tag', any: 'Any tag', options: tags.data },
  ];

  return (
    <div className="border-line bg-surface rounded-card grid gap-3 border p-3 sm:grid-cols-2 lg:grid-cols-6">
      {selects
        .filter(({ key }) => key !== 'agent' || !hasOwnAgent)
        .map(({ key, label, any, options }) => (
          <label key={key} className="block">
            <span className="text-ink-muted mb-1 block text-xs">{label}</span>
            <select
              value={filters[key]}
              onChange={(event) => onChange({ [key]: event.target.value })}
              className={selectClass}
            >
              <option value="">{any}</option>
              {options?.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        ))}
      {(['from', 'to'] as const).map((key) => (
        <label key={key} className="block">
          <span className="text-ink-muted mb-1 block text-xs">
            {key === 'from' ? 'Created from' : 'Created until'}
          </span>
          <span className="flex gap-1">
            <input
              type="date"
              value={filters[key]}
              onChange={(event) => onChange({ [key]: event.target.value })}
              className={inputClass}
            />
            {filters[key] && (
              <Button
                variant="ghost"
                size="icon"
                className="mt-0.5"
                aria-label={key === 'from' ? 'Clear the start date' : 'Clear the end date'}
                onClick={() => onChange({ [key]: '' })}
              >
                <X aria-hidden className="size-4" />
              </Button>
            )}
          </span>
        </label>
      ))}
    </div>
  );
}
