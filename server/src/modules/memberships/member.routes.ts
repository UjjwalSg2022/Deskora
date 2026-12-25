import {
  listMembersSchema,
  updateMemberSchema,
  type ApiSuccess,
  type Member,
  type UpdateMemberInput,
} from '@deskora/shared';
import { Router, type RequestHandler } from 'express';
import type { Guards } from '../../middlewares/guards';
import type { PresenceStore } from '../../sockets/presence';
import { parseInput, validateBody } from '../../middlewares/validate';
import { tenantOf } from '../../tenancy/tenant-context';
import { pathId } from '../../utils/object-id';
import * as members from './member.service';

type Params = Record<string, string>;

const list =
  (presence: PresenceStore): RequestHandler =>
  async (req, res) => {
    const query = parseInput(listMembersSchema, req.query);
    res.json(await members.list(tenantOf(req), query, presence));
  };

const update =
  (presence: PresenceStore): RequestHandler<Params, unknown, UpdateMemberInput> =>
  async (req, res) => {
    const id = pathId(req.params.membershipId);
    const member = await members.update(tenantOf(req), id, req.body, presence);
    res.json({ data: member } satisfies ApiSuccess<Member>);
  };

const remove: RequestHandler<Params> = async (req, res) => {
  await members.remove(tenantOf(req), pathId(req.params.membershipId));
  res.status(204).end();
};

const leave: RequestHandler = async (req, res) => {
  await members.leave(tenantOf(req));
  res.status(204).end();
};

/** Mounted at /workspaces. */
export function memberRoutes({
  guards: { inWorkspace },
  presence,
}: {
  guards: Guards;
  presence: PresenceStore;
}): Router {
  const router = Router();
  router.get('/:workspaceId/members', inWorkspace('members.read'), list(presence));
  router.patch(
    '/:workspaceId/members/:membershipId',
    inWorkspace('members.manage'),
    validateBody(updateMemberSchema),
    update(presence),
  );
  router.delete('/:workspaceId/members/:membershipId', inWorkspace('members.manage'), remove);
  router.post('/:workspaceId/leave', inWorkspace('org.read'), leave);
  return router;
}
