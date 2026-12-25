import {
  createInvitationSchema,
  INVITABLE_ROLES,
  MEMBER_STATUSES,
  ROLES,
  updateMemberSchema,
  type Invitation,
  type Member,
  type MemberCard,
  type MemberStatus,
  type Role,
} from '@deskora/shared';
import { Search, UserPlus, Users } from 'lucide-react';
import { useState } from 'react';
import { Controller, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { Form } from '../../components/shared/Form';
import { Card, Page } from '../../components/shared/Page';
import { EmptyState, ErrorState } from '../../components/shared/states';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { CheckboxGroup } from '../../components/ui/CheckboxGroup';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { inlineSelectClass, searchClass } from '../../components/ui/control-styles';
import { Dialog } from '../../components/ui/Dialog';
import { SelectField, TextField } from '../../components/ui/Field';
import { Online } from '../../components/ui/Online';
import { Pagination } from '../../components/ui/Pagination';
import { Pill } from '../../components/ui/Pill';
import { SkeletonRows } from '../../components/ui/Skeleton';
import { useApiForm } from '../../hooks/use-api-form';
import { useDebounced } from '../../hooks/use-debounced';
import { useToast } from '../../hooks/use-toast';
import { formatDate } from '../../utils/format';
import { MEMBER_STATUS_LABELS, ROLE_LABELS } from '../../utils/labels';
import { useActiveTeams } from '../teams/use-active-teams';
import { useWorkspace } from '../workspace/workspace-context';
import {
  useCreateInvitationMutation,
  useListInvitationsQuery,
  useListMembersQuery,
  useRemoveMemberMutation,
  useResendInvitationMutation,
  useRevokeInvitationMutation,
  useUpdateMemberMutation,
} from './member-api';

/** This page needs `members.manage`, so the API always sends full members here. */
const isFullMember = (member: Member | MemberCard): member is Member => 'role' in member;

/** An admin manages agents only. Nobody manages the owner or themselves. */
function useCanManage() {
  const { can, workspace } = useWorkspace();
  return (role: Role, id?: string) =>
    id !== workspace.membershipId &&
    role !== 'owner' &&
    (role !== 'admin' || can('members.manage_admins'));
}

export function MembersPage() {
  const [inviting, setInviting] = useState(false);
  return (
    <Page
      title="Members"
      description="People who answer tickets or run this workspace."
      actions={
        <Button onClick={() => setInviting(true)}>
          <UserPlus aria-hidden className="size-4" />
          Invite
        </Button>
      }
    >
      <Invitations />
      <MemberList />
      <Dialog
        open={inviting}
        onClose={() => setInviting(false)}
        title="Invite someone"
        description="They get an email with a link that works for 7 days."
      >
        <InviteForm onDone={() => setInviting(false)} />
      </Dialog>
    </Page>
  );
}

function MemberList() {
  const { workspace } = useWorkspace();
  const canManage = useCanManage();
  const [text, setText] = useState('');
  const search = useDebounced(text.trim());
  const [role, setRole] = useState<Role | ''>('');
  const [status, setStatus] = useState<MemberStatus | ''>('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Member | null>(null);
  const [removing, setRemoving] = useState<Member | null>(null);
  const [remove] = useRemoveMemberMutation();

  const { data, error, isFetching, refetch } = useListMembersQuery({
    workspaceId: workspace.id,
    search: search || undefined,
    role: role || undefined,
    status: status || undefined,
    page,
  });
  const members = data?.data.filter(isFullMember);

  return (
    <section aria-label="Members">
      <div className="mb-3 flex flex-wrap gap-2">
        <div className="relative min-w-52 flex-1 sm:max-w-xs">
          <Search
            aria-hidden
            className="text-ink-muted pointer-events-none absolute top-2.5 left-2.5 size-4"
          />
          <input
            type="search"
            aria-label="Search members"
            placeholder="Name or email"
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              setPage(1);
            }}
            className={searchClass}
          />
        </div>
        <select
          aria-label="Role"
          value={role}
          onChange={(event) => {
            setRole(event.target.value as Role | '');
            setPage(1);
          }}
          className={inlineSelectClass}
        >
          <option value="">All roles</option>
          {ROLES.map((value) => (
            <option key={value} value={value}>
              {ROLE_LABELS[value]}
            </option>
          ))}
        </select>
        <select
          aria-label="Status"
          value={status}
          onChange={(event) => {
            setStatus(event.target.value as MemberStatus | '');
            setPage(1);
          }}
          className={inlineSelectClass}
        >
          <option value="">Current members</option>
          {MEMBER_STATUSES.map((value) => (
            <option key={value} value={value}>
              {MEMBER_STATUS_LABELS[value]}
            </option>
          ))}
        </select>
      </div>

      <Card>
        {!members &&
          (error ? (
            <ErrorState error={error} onRetry={() => void refetch()} />
          ) : (
            <SkeletonRows label="Loading members" />
          ))}
        {members?.length === 0 && (
          <EmptyState
            icon={Users}
            title="Nobody matches"
            description="Try another name, role or status."
          />
        )}
        <ul aria-busy={isFetching} className="divide-line divide-y">
          {members?.map((member) => (
            <li key={member.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
              <Avatar name={member.name} />
              <div className="min-w-48 flex-1">
                <p className="font-medium">
                  {member.name}
                  {member.id === workspace.membershipId && (
                    <span className="text-ink-muted font-normal"> (you)</span>
                  )}
                  {member.presence === 'online' && (
                    <span className="ml-2 inline-flex font-normal">
                      <Online>Online</Online>
                    </span>
                  )}
                </p>
                <p className="text-ink-muted break-all">{member.email}</p>
              </div>
              <p className="text-ink-muted w-44 truncate">
                {member.teams.map(({ name }) => name).join(', ') || 'No team'}
              </p>
              <div className="flex w-36 gap-1.5">
                <Pill tone={member.role === 'agent' ? 'neutral' : 'accent'}>
                  {ROLE_LABELS[member.role]}
                </Pill>
                {member.status !== 'active' && (
                  <Pill tone="warning">{MEMBER_STATUS_LABELS[member.status]}</Pill>
                )}
              </div>
              <div className="flex w-36 justify-end gap-1">
                {member.status !== 'removed' && canManage(member.role, member.id) && (
                  <>
                    <Button
                      variant="secondary"
                      size="sm"
                      aria-label={`Edit ${member.name}`}
                      onClick={() => setEditing(member)}
                    >
                      Edit
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Remove ${member.name}`}
                      onClick={() => setRemoving(member)}
                    >
                      Remove
                    </Button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      </Card>
      {data && <Pagination meta={data.meta} noun="members" onPage={setPage} />}

      <Dialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing ? `Edit ${editing.name}` : ''}
      >
        {editing && <EditForm member={editing} onDone={() => setEditing(null)} />}
      </Dialog>
      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        title={removing ? `Remove ${removing.name}?` : ''}
        description="They lose access at once. Their unfinished tickets stay with the team, without an agent."
        confirmLabel="Remove member"
        onConfirm={() => remove({ workspaceId: workspace.id, id: removing?.id ?? '' }).unwrap()}
      />
    </section>
  );
}

function RoleOptions() {
  const canManage = useCanManage();
  return INVITABLE_ROLES.filter((role) => canManage(role)).map((role) => (
    <option key={role} value={role}>
      {ROLE_LABELS[role]}
    </option>
  ));
}

const roleHint = (role: string) =>
  role === 'admin'
    ? 'Sees all tickets, and manages agents, teams and categories.'
    : 'Sees the tickets of their teams.';

const editSchema = z.strictObject({
  role: updateMemberSchema.shape.role.unwrap(),
  teamIds: updateMemberSchema.shape.teamIds.unwrap(),
  status: updateMemberSchema.shape.status.unwrap(),
});

function EditForm({ member, onDone }: { member: Member; onDone: () => void }) {
  const { workspace } = useWorkspace();
  const teams = useActiveTeams();
  const [update] = useUpdateMemberMutation();
  const toast = useToast();
  const { register, control, errors, formProps } = useApiForm(editSchema, {
    defaultValues: {
      role: member.role === 'admin' ? 'admin' : 'agent',
      teamIds: member.teams.map(({ id }) => id),
      status: member.status === 'suspended' ? 'suspended' : 'active',
    },
    onSubmit: async (values) => {
      await update({ workspaceId: workspace.id, id: member.id, ...values }).unwrap();
      onDone();
      toast.success(`${member.name} saved.`);
    },
  });
  const role = useWatch({ control, name: 'role' });
  return (
    <Form {...formProps} submitLabel="Save" onCancel={onDone}>
      <SelectField
        label="Role"
        hint={roleHint(role)}
        error={errors.role?.message}
        {...register('role')}
      >
        <RoleOptions />
      </SelectField>
      <Controller
        control={control}
        name="teamIds"
        render={({ field }) => (
          <CheckboxGroup
            label="Teams"
            options={teams}
            value={field.value}
            onChange={field.onChange}
            hint="An agent needs at least one team."
            error={errors.teamIds?.message}
          />
        )}
      />
      <SelectField
        label="Access"
        hint="A suspended member keeps their place but cannot open the workspace."
        error={errors.status?.message}
        {...register('status')}
      >
        <option value="active">Active</option>
        <option value="suspended">Suspended</option>
      </SelectField>
    </Form>
  );
}

const inviteSchema = createInvitationSchema.required({ teamIds: true });

function InviteForm({ onDone }: { onDone: () => void }) {
  const { workspace } = useWorkspace();
  const teams = useActiveTeams();
  const [invite] = useCreateInvitationMutation();
  const toast = useToast();
  const { register, control, errors, formProps } = useApiForm(inviteSchema, {
    defaultValues: {
      email: '',
      role: 'agent',
      teamIds: teams.filter(({ isDefault }) => isDefault).map(({ id }) => id),
    },
    onSubmit: async (values) => {
      await invite({ workspaceId: workspace.id, ...values }).unwrap();
      onDone();
      toast.success(`Invitation sent to ${values.email}.`);
    },
  });
  const role = useWatch({ control, name: 'role' });
  return (
    <Form {...formProps} submitLabel="Send invitation" onCancel={onDone}>
      <TextField
        label="Email"
        type="email"
        autoComplete="off"
        error={errors.email?.message}
        {...register('email')}
      />
      <SelectField
        label="Role"
        hint={roleHint(role)}
        error={errors.role?.message}
        {...register('role')}
      >
        <RoleOptions />
      </SelectField>
      <Controller
        control={control}
        name="teamIds"
        render={({ field }) => (
          <CheckboxGroup
            label="Teams"
            options={teams}
            value={field.value}
            onChange={field.onChange}
            hint="Without a choice they join the default team."
            error={errors.teamIds?.message}
          />
        )}
      />
    </Form>
  );
}

function Invitations() {
  const { workspace } = useWorkspace();
  const canManage = useCanManage();
  const { data } = useListInvitationsQuery({ workspaceId: workspace.id });
  const [resend] = useResendInvitationMutation();
  const [revoke] = useRevokeInvitationMutation();
  const toast = useToast();
  if (!data || data.length === 0) return null;

  const run = (work: Promise<unknown>, done: string) =>
    void work.then(() => toast.success(done)).catch(toast.error);
  const target = ({ id }: Invitation) => ({ workspaceId: workspace.id, id });

  return (
    <section aria-label="Open invitations" className="mb-6">
      <h2 className="mb-2 font-medium">Open invitations</h2>
      <Card>
        <ul className="divide-line divide-y">
          {data.map((invitation) => (
            <li
              key={invitation.id}
              className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3"
            >
              <div className="min-w-48 flex-1">
                <p className="font-medium break-all">{invitation.email}</p>
                <p className="text-ink-muted">
                  {ROLE_LABELS[invitation.role]} ·{' '}
                  {invitation.expired
                    ? 'The link has expired'
                    : `Works until ${formatDate(invitation.expiresAt)}`}
                </p>
              </div>
              {canManage(invitation.role) && (
                <div className="flex gap-1">
                  <Button
                    variant="secondary"
                    size="sm"
                    aria-label={`Send the invitation to ${invitation.email} again`}
                    onClick={() =>
                      run(
                        resend(target(invitation)).unwrap(),
                        'A new link was sent. The old one no longer works.',
                      )
                    }
                  >
                    Send again
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Withdraw the invitation to ${invitation.email}`}
                    onClick={() =>
                      run(revoke(target(invitation)).unwrap(), 'Invitation withdrawn.')
                    }
                  >
                    Withdraw
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </Card>
    </section>
  );
}
