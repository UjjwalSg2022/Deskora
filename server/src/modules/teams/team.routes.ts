import {
  archiveTeamSchema,
  createTeamSchema,
  listTeamsSchema,
  setTeamMembersSchema,
  updateTeamSchema,
  type ApiSuccess,
  type ArchiveTeamInput,
  type CreateTeamInput,
  type SetTeamMembersInput,
  type TeamDetail,
  type TeamSummary,
  type UpdateTeamInput,
} from '@deskora/shared';
import { Router, type RequestHandler, type Response } from 'express';
import type { Guards } from '../../middlewares/guards';
import { parseInput, validateBody } from '../../middlewares/validate';
import { tenantOf } from '../../tenancy/tenant-context';
import { pathId } from '../../utils/object-id';
import * as teams from './team.service';

type Params = Record<string, string>;
type Body<T> = RequestHandler<Params, unknown, T>;

const send = (res: Response, team: TeamDetail, status = 200) =>
  void res.status(status).json({ data: team } satisfies ApiSuccess<TeamDetail>);

const list: RequestHandler = async (req, res) => {
  const { includeArchived } = parseInput(listTeamsSchema, req.query);
  const found = await teams.list(tenantOf(req), { includeArchived: includeArchived === 'true' });
  res.json({ data: found } satisfies ApiSuccess<TeamSummary[]>);
};

const create: Body<CreateTeamInput> = async (req, res) => {
  send(res, await teams.create(tenantOf(req), req.body), 201);
};

const get: RequestHandler<Params> = async (req, res) => {
  send(res, await teams.get(tenantOf(req), pathId(req.params.teamId)));
};

const update: Body<UpdateTeamInput> = async (req, res) => {
  send(res, await teams.update(tenantOf(req), pathId(req.params.teamId), req.body));
};

const setMembers: Body<SetTeamMembersInput> = async (req, res) => {
  const id = pathId(req.params.teamId);
  send(res, await teams.setMembers(tenantOf(req), id, req.body.membershipIds));
};

const archive: Body<ArchiveTeamInput> = async (req, res) => {
  const id = pathId(req.params.teamId);
  send(res, await teams.archive(tenantOf(req), id, req.body.moveTicketsToTeamId));
};

export function teamRoutes({ guards: { inWorkspace } }: { guards: Guards }): Router {
  const router = Router();
  const manage = inWorkspace('teams.manage');
  router.get('/', inWorkspace('teams.read'), list);
  router.post('/', manage, validateBody(createTeamSchema), create);
  router.get('/:teamId', inWorkspace('teams.read'), get);
  router.patch('/:teamId', manage, validateBody(updateTeamSchema), update);
  router.put('/:teamId/members', manage, validateBody(setTeamMembersSchema), setMembers);
  router.post('/:teamId/archive', manage, validateBody(archiveTeamSchema), archive);
  return router;
}
