import {
  assignTicketSchema,
  bulkTicketsSchema,
  changeTicketStatusSchema,
  createTicketSchema,
  listActivitySchema,
  listTicketsSchema,
  updateTicketSchema,
  type ApiSuccess,
  type AssignTicketInput,
  type BulkTicketResult,
  type BulkTicketsInput,
  type ChangeTicketStatusInput,
  type CreateTicketInput,
  type TicketCounts,
  type TicketDetail,
  type UpdateTicketInput,
} from '@deskora/shared';
import { Router, type RequestHandler, type Response } from 'express';
import type { Guards } from '../../middlewares/guards';
import { parseInput, validateBody } from '../../middlewares/validate';
import { tenantOf } from '../../tenancy/tenant-context';
import { pathId } from '../../utils/object-id';
import * as tickets from './ticket.service';

type Params = Record<string, string>;
type Body<T> = RequestHandler<Params, unknown, T>;

const send = (res: Response, ticket: TicketDetail, status = 200) =>
  void res.status(status).json({ data: ticket } satisfies ApiSuccess<TicketDetail>);

const list: RequestHandler = async (req, res) => {
  res.json(await tickets.list(tenantOf(req), parseInput(listTicketsSchema, req.query)));
};
const count: RequestHandler = async (req, res) => {
  const counts = await tickets.count(tenantOf(req));
  res.json({ data: counts } satisfies ApiSuccess<TicketCounts>);
};
const create: Body<CreateTicketInput> = async (req, res) => {
  send(res, await tickets.create(tenantOf(req), req.body), 201);
};
const bulk: Body<BulkTicketsInput> = async (req, res) => {
  const results = await tickets.bulk(tenantOf(req), req.body, (error) =>
    req.log.error({ err: error }, 'Bulk action failed for a ticket'),
  );
  res.json({ data: results } satisfies ApiSuccess<BulkTicketResult[]>);
};
const get: RequestHandler<Params> = async (req, res) => {
  send(res, await tickets.get(tenantOf(req), pathId(req.params.ticketId)));
};
const update: Body<UpdateTicketInput> = async (req, res) => {
  send(res, await tickets.updateTicket(tenantOf(req), pathId(req.params.ticketId), req.body));
};
const assign: Body<AssignTicketInput> = async (req, res) => {
  send(res, await tickets.assignTicket(tenantOf(req), pathId(req.params.ticketId), req.body));
};
const changeStatus: Body<ChangeTicketStatusInput> = async (req, res) => {
  const id = pathId(req.params.ticketId);
  send(res, await tickets.changeTicketStatus(tenantOf(req), id, req.body));
};
const remove: RequestHandler<Params> = async (req, res) => {
  await tickets.deleteTicket(tenantOf(req), pathId(req.params.ticketId));
  res.status(204).end();
};
const restore: RequestHandler<Params> = async (req, res) => {
  send(res, await tickets.restoreTicket(tenantOf(req), pathId(req.params.ticketId)));
};
const listActivity: RequestHandler<Params> = async (req, res) => {
  const query = parseInput(listActivitySchema, req.query);
  res.json(await tickets.listActivity(tenantOf(req), pathId(req.params.ticketId), query));
};

export function ticketRoutes({ guards: { inWorkspace } }: { guards: Guards }): Router {
  const router = Router();
  const read = inWorkspace('tickets.read');
  const mayDelete = inWorkspace('tickets.delete');
  router.get('/', read, list);
  router.get('/counts', read, count);
  router.post('/', inWorkspace('tickets.create'), validateBody(createTicketSchema), create);
  router.post('/bulk', inWorkspace('tickets.bulk'), validateBody(bulkTicketsSchema), bulk);
  router.get('/:ticketId', read, get);
  router.patch(
    '/:ticketId',
    inWorkspace('tickets.update'),
    validateBody(updateTicketSchema),
    update,
  );
  router.patch(
    '/:ticketId/assign',
    inWorkspace('tickets.assign'),
    validateBody(assignTicketSchema),
    assign,
  );
  router.patch(
    '/:ticketId/status',
    inWorkspace('tickets.change_status'),
    validateBody(changeTicketStatusSchema),
    changeStatus,
  );
  router.delete('/:ticketId', mayDelete, remove);
  router.post('/:ticketId/restore', mayDelete, restore);
  router.get('/:ticketId/activity', read, listActivity);
  return router;
}
