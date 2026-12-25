import { AUDIT_ACTIONS, type AuditLogEntry } from '@deskora/shared';
import { ScrollText } from 'lucide-react';
import { useSearchParams } from 'react-router';
import { Card, Page } from '../../components/shared/Page';
import { EmptyState, ErrorState } from '../../components/shared/states';
import { Button } from '../../components/ui/Button';
import { inlineSelectClass } from '../../components/ui/control-styles';
import { SkeletonRows } from '../../components/ui/Skeleton';
import { describeDevice } from '../../utils/device';
import { formatDateTime } from '../../utils/format';
import { useListMembersQuery } from '../members/member-api';
import { useListPoliciesQuery } from '../sla/sla-api';
import { useListTeamsQuery } from '../teams/team-api';
import { useWorkspace } from '../workspace/workspace-context';
import { useListAuditLogsInfiniteQuery } from './audit-log-api';
import { ACTION_NAMES, ACTION_TEXTS, describeChanges, type AuditNames } from './describe-audit';
import { readAuditFilters } from './audit-filters';

const finder =
  (items: { id: string; name: string }[] | undefined, missing: string) => (id: string) =>
    items?.find((item) => item.id === id)?.name ?? missing;

export function AuditLogPage() {
  const { workspace } = useWorkspace();
  const [params, setParams] = useSearchParams();
  const filters = readAuditFilters(params);
  const members = useListMembersQuery({ workspaceId: workspace.id, limit: 100 });
  const teams = useListTeamsQuery();
  const policies = useListPoliciesQuery();
  const { currentData, error, refetch, hasNextPage, isFetchingNextPage, fetchNextPage } =
    useListAuditLogsInfiniteQuery(filters);
  const entries = currentData?.pages.flatMap((page) => page.data);
  const names: AuditNames = {
    person: finder(members.data?.data, 'a former member'),
    team: finder(teams.data, 'another team'),
    policy: finder(policies.data, 'a deleted policy'),
  };

  const change = (name: string, value: string) =>
    setParams(
      (before) => {
        const next = new URLSearchParams(before);
        if (value) next.set(name, value);
        else next.delete(name);
        return next;
      },
      { replace: true },
    );

  return (
    <Page
      title="Audit log"
      description="Who changed access, settings and other important things. Entries stay for a year, and nobody can change them."
    >
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <select
          aria-label="What happened"
          value={filters.action ?? ''}
          onChange={(event) => change('action', event.target.value)}
          className={inlineSelectClass}
        >
          <option value="">Everything</option>
          {AUDIT_ACTIONS.map((action) => (
            <option key={action} value={action}>
              {ACTION_NAMES[action]}
            </option>
          ))}
        </select>
        <select
          aria-label="Who did it"
          value={filters.actorId ?? ''}
          onChange={(event) => change('actor', event.target.value)}
          className={inlineSelectClass}
        >
          <option value="">Everyone</option>
          {members.data?.data.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        {(['from', 'to'] as const).map((name) => (
          <label key={name} className="text-ink-muted flex items-center gap-2 text-xs">
            {name === 'from' ? 'From' : 'Until'}
            <input
              type="date"
              value={filters[name] ?? ''}
              onChange={(event) => change(name, event.target.value)}
              className={`${inlineSelectClass} text-ink text-sm`}
            />
          </label>
        ))}
      </div>
      <Card>
        {!entries &&
          (error ? (
            <ErrorState error={error} onRetry={() => void refetch()} />
          ) : (
            <SkeletonRows label="Loading the audit log" />
          ))}
        {entries?.length === 0 && (
          <EmptyState
            icon={ScrollText}
            title="Nothing found"
            description="Nothing like this happened in these days. Try fewer filters."
          />
        )}
        <ol className="divide-line divide-y">
          {entries?.map((entry) => (
            <Entry key={entry.id} entry={entry} names={names} />
          ))}
        </ol>
      </Card>
      {hasNextPage && (
        <Button
          variant="secondary"
          className="mt-4"
          busy={isFetchingNextPage}
          onClick={() => void fetchNextPage()}
        >
          Show earlier entries
        </Button>
      )}
    </Page>
  );
}

function Entry({ entry, names }: { entry: AuditLogEntry; names: AuditNames }) {
  const { action, actor, target, ip, userAgent, createdAt } = entry;
  return (
    <li className="flex flex-col gap-x-6 gap-y-1 px-4 py-3 sm:flex-row sm:justify-between">
      <div className="min-w-0 leading-5 wrap-anywhere">
        <span className="font-medium">{actor.name ?? 'A former member'}</span>{' '}
        {ACTION_TEXTS[action] ?? action} <span className="font-medium">{target.label}</span>
        {describeChanges(entry, names).map((text) => (
          <p key={text} className="text-ink-muted">
            {text}
          </p>
        ))}
      </div>
      <div className="text-ink-muted shrink-0 text-xs leading-5 sm:text-right">
        <time dateTime={createdAt}>{formatDateTime(createdAt)}</time>
        <p>{[describeDevice(userAgent), ip].filter(Boolean).join(' · ')}</p>
      </div>
    </li>
  );
}
