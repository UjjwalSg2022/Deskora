import {
  createSlaPolicySchema,
  updateSlaPolicySchema,
  type ApiSuccess,
  type CreateSlaPolicyInput,
  type SlaPolicy,
  type UpdateSlaPolicyInput,
} from '@deskora/shared';
import { Router, type RequestHandler, type Response } from 'express';
import type { Guards } from '../../middlewares/guards';
import { validateBody } from '../../middlewares/validate';
import { tenantOf } from '../../tenancy/tenant-context';
import { pathId } from '../../utils/object-id';
import * as policies from './sla-policy.service';

type Params = Record<string, string>;
type Body<T> = RequestHandler<Params, unknown, T>;

const send = (res: Response, policy: SlaPolicy, status = 200) =>
  void res.status(status).json({ data: policy } satisfies ApiSuccess<SlaPolicy>);

const list: RequestHandler = async (req, res) => {
  const found = await policies.list(tenantOf(req));
  res.json({ data: found } satisfies ApiSuccess<SlaPolicy[]>);
};
const get: RequestHandler<Params> = async (req, res) => {
  send(res, await policies.get(tenantOf(req), pathId(req.params.policyId)));
};
const create: Body<CreateSlaPolicyInput> = async (req, res) => {
  send(res, await policies.create(tenantOf(req), req.body), 201);
};
const update: Body<UpdateSlaPolicyInput> = async (req, res) => {
  send(res, await policies.update(tenantOf(req), pathId(req.params.policyId), req.body));
};
const makeDefault: RequestHandler<Params> = async (req, res) => {
  send(res, await policies.makeDefault(tenantOf(req), pathId(req.params.policyId)));
};
const remove: RequestHandler<Params> = async (req, res) => {
  await policies.remove(tenantOf(req), pathId(req.params.policyId));
  res.status(204).end();
};

export function slaPolicyRoutes({ guards: { inWorkspace } }: { guards: Guards }): Router {
  const router = Router();
  const read = inWorkspace('sla.read');
  const manage = inWorkspace('sla.manage');
  router.get('/', read, list);
  router.get('/:policyId', read, get);
  router.post('/', manage, validateBody(createSlaPolicySchema), create);
  router.patch('/:policyId', manage, validateBody(updateSlaPolicySchema), update);
  router.post('/:policyId/make-default', manage, makeDefault);
  router.delete('/:policyId', manage, remove);
  return router;
}
