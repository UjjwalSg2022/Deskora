import {
  blockCustomerSchema,
  createCustomerSchema,
  listCustomersSchema,
  updateCustomerSchema,
  type ApiSuccess,
  type BlockCustomerInput,
  type CreateCustomerInput,
  type Customer,
  type CustomerDetail,
  type UpdateCustomerInput,
} from '@deskora/shared';
import { Router, type RequestHandler } from 'express';
import type { Guards } from '../../middlewares/guards';
import { parseInput, validateBody } from '../../middlewares/validate';
import { tenantOf } from '../../tenancy/tenant-context';
import { pathId } from '../../utils/object-id';
import * as customers from './customer.service';

type Params = Record<string, string>;
type Body<T> = RequestHandler<Params, unknown, T>;

const list: RequestHandler = async (req, res) => {
  res.json(await customers.list(tenantOf(req), parseInput(listCustomersSchema, req.query)));
};
const create: Body<CreateCustomerInput> = async (req, res) => {
  const created = await customers.create(tenantOf(req), req.body);
  res.status(201).json({ data: created } satisfies ApiSuccess<Customer>);
};
const get: RequestHandler<Params> = async (req, res) => {
  const found = await customers.get(tenantOf(req), pathId(req.params.customerId));
  res.json({ data: found } satisfies ApiSuccess<CustomerDetail>);
};
const update: Body<UpdateCustomerInput> = async (req, res) => {
  const updated = await customers.update(tenantOf(req), pathId(req.params.customerId), req.body);
  res.json({ data: updated } satisfies ApiSuccess<Customer>);
};
const block: Body<BlockCustomerInput> = async (req, res) => {
  const blocked = await customers.block(tenantOf(req), pathId(req.params.customerId), req.body);
  res.json({ data: blocked } satisfies ApiSuccess<Customer>);
};
const unblock: RequestHandler<Params> = async (req, res) => {
  const unblocked = await customers.unblock(tenantOf(req), pathId(req.params.customerId));
  res.json({ data: unblocked } satisfies ApiSuccess<Customer>);
};
const anonymise: RequestHandler<Params> = async (req, res) => {
  await customers.anonymise(tenantOf(req), pathId(req.params.customerId));
  res.status(204).end();
};

export function customerRoutes({ guards: { inWorkspace } }: { guards: Guards }): Router {
  const router = Router();
  const write = inWorkspace('customers.write');
  const mayBlock = inWorkspace('customers.block');
  router.get('/', inWorkspace('customers.read'), list);
  router.post('/', write, validateBody(createCustomerSchema), create);
  router.get('/:customerId', inWorkspace('customers.read'), get);
  router.patch('/:customerId', write, validateBody(updateCustomerSchema), update);
  router.post('/:customerId/block', mayBlock, validateBody(blockCustomerSchema), block);
  router.post('/:customerId/unblock', mayBlock, unblock);
  router.delete('/:customerId', inWorkspace('customers.delete'), anonymise);
  return router;
}
