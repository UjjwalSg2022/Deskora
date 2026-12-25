import {
  reportSchema,
  trendReportSchema,
  type ApiSuccess,
  type Report,
  type ReportQuery,
} from '@deskora/shared';
import { Router, type RequestHandler } from 'express';
import type { ZodType } from 'zod';
import type { Guards } from '../../middlewares/guards';
import { parseInput } from '../../middlewares/validate';
import { tenantOf, type TenantContext } from '../../tenancy/tenant-context';
import type { AnalyticsService } from './analytics.service';

const answer =
  <Q extends ReportQuery>(
    schema: ZodType<Q>,
    read: (tenant: TenantContext, query: Q) => Promise<Report>,
  ): RequestHandler =>
  async (req, res) => {
    const report = await read(tenantOf(req), parseInput(schema, req.query));
    res.json({ data: report } satisfies ApiSuccess<Report>);
  };

/** Mounted at /analytics. */
export function analyticsRoutes({
  guards: { inWorkspace },
  service,
}: {
  guards: Guards;
  service: AnalyticsService;
}): Router {
  const router = Router();
  const organization = inWorkspace('analytics.org');
  router.get('/overview', organization, answer(reportSchema, service.overview));
  router.get('/tickets', organization, answer(trendReportSchema, service.tickets));
  router.get('/agents', organization, answer(reportSchema, service.agents));
  // The service limits team leads to their teams.
  router.get('/teams', inWorkspace('analytics.team'), answer(reportSchema, service.teams));
  router.get('/sla', organization, answer(reportSchema, service.sla));
  router.get('/csat', organization, answer(trendReportSchema, service.csat));
  router.get('/me', inWorkspace('analytics.self'), answer(reportSchema, service.mine));
  return router;
}
