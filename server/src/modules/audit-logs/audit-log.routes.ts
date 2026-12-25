import { listAuditLogsSchema } from '@deskora/shared';
import { Router, type RequestHandler } from 'express';
import type { Guards } from '../../middlewares/guards';
import { parseInput } from '../../middlewares/validate';
import { tenantOf } from '../../tenancy/tenant-context';
import * as auditLogs from './audit-log-reader.service';

const list: RequestHandler = async (req, res) => {
  const query = parseInput(listAuditLogsSchema, req.query);
  res.json(await auditLogs.list(tenantOf(req), query));
};

/** Mounted at /audit-logs. There is deliberately no route to change or delete an entry. */
export function auditLogRoutes({ guards: { inWorkspace } }: { guards: Guards }): Router {
  const router = Router();
  router.get('/', inWorkspace('audit.read'), list);
  return router;
}
