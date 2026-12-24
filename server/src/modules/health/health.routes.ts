import type { ApiSuccess, HealthStatus } from '@deskora/shared';
import { Router } from 'express';
import { AppError } from '../../utils/app-error';
import { withTimeout } from '../../utils/with-timeout';

const CHECK_TIMEOUT_MS = 2_000;

/** Each check resolves when its dependency is usable and rejects when it is not. */
export type ReadinessChecks = Record<string, () => Promise<unknown>>;

export function healthRoutes(checks: ReadinessChecks): Router {
  const router = Router();
  const ok: ApiSuccess<HealthStatus> = { data: { status: 'ok' } };

  router.get('/live', (_req, res) => {
    res.json(ok);
  });

  router.get('/ready', async (req, res) => {
    const names = Object.keys(checks);
    const results = await Promise.allSettled(
      Object.values(checks).map((check) => withTimeout(check(), CHECK_TIMEOUT_MS)),
    );
    const failed = names.filter((_name, index) => results[index]?.status === 'rejected');

    if (failed.length > 0) {
      // This route is public, so the failing part is named in the log only.
      req.log.warn({ failed }, 'Readiness check failed');
      throw new AppError('SERVICE_UNAVAILABLE', 'The service is not ready.');
    }
    res.json(ok);
  });

  return router;
}
