import type { TicketActivity } from '@deskora/shared';
import { ErrorState, Splash } from '../../components/shared/states';
import { Button } from '../../components/ui/Button';
import { formatAgo, formatDateTime } from '../../utils/format';
import { useListMembersQuery } from '../members/member-api';
import { useListCategoriesQuery, useListTagsQuery } from '../taxonomy/taxonomy-api';
import { useListTeamsQuery } from '../teams/team-api';
import { useWorkspace } from '../workspace/workspace-context';
import { describeActivity, type Names } from './describe-activity';
import { useListActivityInfiniteQuery } from './ticket-api';

type Named = { id: string; name: string };
const finder = (items: Named[] | undefined, missing: string) => (id: string) =>
  items?.find((item) => item.id === id)?.name ?? missing;

function useNames(): Names {
  const { workspace } = useWorkspace();
  const members = useListMembersQuery({ workspaceId: workspace.id, limit: 100 });
  const teams = useListTeamsQuery();
  const categories = useListCategoriesQuery();
  const tags = useListTagsQuery();
  return {
    person: finder(members.data?.data, 'a former member'),
    team: finder(teams.data, 'another team'),
    category: finder(categories.data, 'another category'),
    tag: finder(tags.data, 'a deleted tag'),
  };
}

const actorName = ({ actor }: TicketActivity) =>
  actor.name ??
  { staff: 'A former member', customer: 'The customer', system: 'Deskora' }[actor.kind];

export function TicketHistory({ ticketId }: { ticketId: string }) {
  const names = useNames();
  const { data, error, refetch, hasNextPage, isFetchingNextPage, fetchNextPage } =
    useListActivityInfiniteQuery(ticketId);
  if (!data) {
    return error ? <ErrorState error={error} onRetry={() => void refetch()} /> : <Splash />;
  }
  return (
    <>
      <ol className="border-line ml-1 border-l">
        {data.pages
          .flatMap((page) => page.data)
          .map((activity) => (
            <li key={activity.id} className="relative pb-4 pl-5 leading-5 last:pb-0">
              <span
                aria-hidden
                className="bg-line-strong absolute top-1.5 -left-[4.5px] size-2 rounded-full"
              />
              <span className="font-medium">{actorName(activity)}</span>{' '}
              {describeActivity(activity, names)}
              <time
                dateTime={activity.createdAt}
                title={formatDateTime(activity.createdAt)}
                className="text-ink-muted ml-2 text-xs whitespace-nowrap"
              >
                {formatAgo(activity.createdAt)}
              </time>
            </li>
          ))}
      </ol>
      {hasNextPage && (
        <Button
          variant="secondary"
          size="sm"
          className="mt-4"
          busy={isFetchingNextPage}
          onClick={() => void fetchNextPage()}
        >
          Show earlier changes
        </Button>
      )}
    </>
  );
}
