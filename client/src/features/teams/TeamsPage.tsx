import {
  archiveTeamSchema,
  createTeamSchema,
  type TeamDetail,
  type TeamSummary,
} from '@deskora/shared';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Controller, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { Form } from '../../components/shared/Form';
import { Card, Page } from '../../components/shared/Page';
import { ErrorState, Splash } from '../../components/shared/states';
import { Button } from '../../components/ui/Button';
import { CheckboxGroup } from '../../components/ui/CheckboxGroup';
import { Dialog } from '../../components/ui/Dialog';
import { SelectField, TextField } from '../../components/ui/Field';
import { Pill } from '../../components/ui/Pill';
import { SkeletonRows } from '../../components/ui/Skeleton';
import { useApiForm } from '../../hooks/use-api-form';
import { useToast } from '../../hooks/use-toast';
import { plural } from '../../utils/format';
import { useListMembersQuery } from '../members/member-api';
import { useWorkspace } from '../workspace/workspace-context';
import {
  useArchiveTeamMutation,
  useCreateTeamMutation,
  useGetTeamQuery,
  useListTeamsQuery,
  useSetTeamMembersMutation,
  useUpdateTeamMutation,
} from './team-api';
import { useActiveTeams } from './use-active-teams';

type Open =
  { kind: 'create' } | { kind: 'edit'; team: TeamSummary } | { kind: 'archive'; team: TeamSummary };

export function TeamsPage() {
  const { data, error, refetch } = useListTeamsQuery();
  const teams = useActiveTeams();
  const [open, setOpen] = useState<Open | null>(null);
  const close = () => setOpen(null);

  return (
    <Page
      title="Teams"
      description="Agents see the tickets of their teams."
      width="narrow"
      actions={
        <Button onClick={() => setOpen({ kind: 'create' })}>
          <Plus aria-hidden className="size-4" />
          New team
        </Button>
      }
    >
      <Card>
        {!data &&
          (error ? (
            <ErrorState error={error} onRetry={() => void refetch()} />
          ) : (
            <SkeletonRows label="Loading teams" rows={3} />
          ))}
        {data && (
          <ul className="divide-line divide-y">
            {teams.map((team) => (
              <li key={team.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                <div className="min-w-48 flex-1">
                  <p className="flex items-center gap-2 font-medium">
                    {team.name}
                    {team.isDefault && <Pill>Default</Pill>}
                  </p>
                  <p className="text-ink-muted mt-0.5">
                    {plural(team.memberCount, 'member')}
                    {team.description && ` · ${team.description}`}
                  </p>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  aria-label={`Edit ${team.name}`}
                  onClick={() => setOpen({ kind: 'edit', team })}
                >
                  Edit
                </Button>
                {!team.isDefault && (
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Archive ${team.name}`}
                    onClick={() => setOpen({ kind: 'archive', team })}
                  >
                    Archive
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Dialog open={open?.kind === 'create'} onClose={close} title="New team">
        <TeamForm onDone={close} />
      </Dialog>
      <Dialog open={open?.kind === 'edit'} onClose={close} title="Edit team">
        {open?.kind === 'edit' && <EditTeam id={open.team.id} onDone={close} />}
      </Dialog>
      <Dialog
        open={open?.kind === 'archive'}
        onClose={close}
        title={open?.kind === 'archive' ? `Archive ${open.team.name}?` : ''}
        description="Its unfinished tickets move to another team. This cannot be undone."
      >
        {open?.kind === 'archive' && <ArchiveForm team={open.team} onDone={close} />}
      </Dialog>
    </Page>
  );
}

function EditTeam({ id, onDone }: { id: string; onDone: () => void }) {
  const { currentData: team, error, refetch } = useGetTeamQuery(id);
  if (!team) {
    return error ? <ErrorState error={error} onRetry={() => void refetch()} /> : <Splash />;
  }
  return <TeamForm team={team} onDone={onDone} />;
}

const formSchema = z.strictObject({
  name: createTeamSchema.shape.name,
  description: createTeamSchema.shape.description.unwrap(),
  membershipIds: createTeamSchema.shape.membershipIds.unwrap(),
  leadMembershipId: z.string(),
});

function TeamForm({ team, onDone }: { team?: TeamDetail; onDone: () => void }) {
  const { workspace } = useWorkspace();
  const { data } = useListMembersQuery({
    workspaceId: workspace.id,
    status: 'active',
    limit: 100,
  });
  const [create] = useCreateTeamMutation();
  const [update] = useUpdateTeamMutation();
  const [setMembers] = useSetTeamMembersMutation();
  const toast = useToast();

  const { register, control, errors, formProps } = useApiForm(formSchema, {
    defaultValues: {
      name: team?.name ?? '',
      description: team?.description ?? '',
      membershipIds: team?.members.map(({ id }) => id) ?? [],
      leadMembershipId: team?.leadMembershipId ?? '',
    },
    onSubmit: async ({ leadMembershipId, membershipIds, ...fields }) => {
      // Someone who was unticked cannot stay the lead.
      const lead = membershipIds.includes(leadMembershipId) ? leadMembershipId : null;
      if (team) {
        // Members first, because a lead must already belong to the team.
        await setMembers({ id: team.id, membershipIds }).unwrap();
        await update({ id: team.id, ...fields, leadMembershipId: lead }).unwrap();
      } else {
        await create({
          ...fields,
          membershipIds,
          ...(lead && { leadMembershipId: lead }),
        }).unwrap();
      }
      onDone();
      toast.success(team ? 'Team saved.' : 'Team created.');
    },
  });
  const chosen = useWatch({ control, name: 'membershipIds' });
  // Suspended people stay in their team, so they are listed even though they are not active.
  const people = [
    ...(data?.data ?? []),
    ...(team?.members ?? []).filter(({ id }) => !data?.data.some((member) => member.id === id)),
  ];

  return (
    <Form {...formProps} submitLabel={team ? 'Save' : 'Create team'} onCancel={onDone}>
      <TextField label="Name" error={errors.name?.message} {...register('name')} />
      <TextField
        label="Description"
        hint="Optional"
        error={errors.description?.message}
        {...register('description')}
      />
      {data && (
        <>
          <Controller
            control={control}
            name="membershipIds"
            render={({ field }) => (
              <CheckboxGroup
                label="Members"
                options={people}
                value={field.value}
                onChange={field.onChange}
                error={errors.membershipIds?.message}
              />
            )}
          />
          <SelectField
            label="Team lead"
            error={errors.leadMembershipId?.message}
            {...register('leadMembershipId')}
          >
            <option value="">No lead</option>
            {people
              .filter(({ id }) => chosen.includes(id))
              .map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
          </SelectField>
        </>
      )}
    </Form>
  );
}

function ArchiveForm({ team, onDone }: { team: TeamSummary; onDone: () => void }) {
  const teams = useActiveTeams().filter(({ id }) => id !== team.id);
  const [archive] = useArchiveTeamMutation();
  const toast = useToast();
  const { register, errors, formProps } = useApiForm(archiveTeamSchema, {
    defaultValues: { moveTicketsToTeamId: teams.find(({ isDefault }) => isDefault)?.id ?? '' },
    onSubmit: async (values) => {
      await archive({ id: team.id, ...values }).unwrap();
      onDone();
      toast.success(`${team.name} archived.`);
    },
  });
  return (
    <Form {...formProps} submitLabel="Archive team" onCancel={onDone}>
      <SelectField
        label="Move its tickets to"
        error={errors.moveTicketsToTeamId?.message}
        {...register('moveTicketsToTeamId')}
      >
        {teams.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </SelectField>
    </Form>
  );
}
