import {
  API_PREFIX,
  articleFeedbackSchema,
  listHelpArticlesSchema,
  type ApiSuccess,
  type ArticleFeedbackInput,
  type HelpArticle,
  type HelpCategory,
  type PortalInfo,
} from '@deskora/shared';
import { parseCookie } from 'cookie';
import { Router, type Request, type RequestHandler, type Response } from 'express';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import type { PortalGuards } from '../../middlewares/portal-guard';
import { createRateLimit } from '../../middlewares/rate-limit';
import { parseInput, validateBody } from '../../middlewares/validate';
import { portalOf } from '../../tenancy/portal-context';
import { createSecret } from '../../utils/secrets';
import * as help from '../articles/help-center.service';

type Params = Record<string, string>;
type Handler = RequestHandler<Params>;

const VISITOR_COOKIE = 'deskora_visitor';
const YEAR_MS = 365 * 24 * 60 * 60 * 1000;

const info: Handler = (req, res) => {
  const { name, slug } = portalOf(req);
  res.json({ data: { name, slug } } satisfies ApiSuccess<PortalInfo>);
};
const listCategories: Handler = async (req, res) => {
  const categories = await help.listCategories(portalOf(req));
  res.json({ data: categories } satisfies ApiSuccess<HelpCategory[]>);
};
const list: Handler = async (req, res) => {
  res.json(await help.list(portalOf(req), parseInput(listHelpArticlesSchema, req.query)));
};
const read: Handler = async (req, res) => {
  const article = await help.read(portalOf(req), req.params.articleSlug ?? '');
  res.json({ data: article } satisfies ApiSuccess<HelpArticle>);
};

/** For everybody, without signing in. Mounted at /portal. */
export function helpCenterRoutes(dependencies: {
  portalGuards: PortalGuards;
  redis: Redis;
  logger: Logger;
  secure: boolean;
}): Router {
  const { portalGuards, redis, logger, secure } = dependencies;
  const { openPortal, openPortalAsAnyone } = portalGuards;
  const perVisitor = createRateLimit({
    redis,
    logger,
    name: 'help-center',
    windowMs: 60_000,
    limit: 120,
  }) as Handler;

  /** A visitor gets a random value, which says nothing about them and is only used to vote. */
  function voterOf(req: Request<Params>, res: Response): string {
    if (req.customer) return req.customer.customerId;
    const known = parseCookie(req.get('Cookie') ?? '')[VISITOR_COOKIE];
    const visitor = known && /^[\w-]{20,64}$/.test(known) ? known : createSecret();
    res.cookie(VISITOR_COOKIE, visitor, {
      httpOnly: true,
      secure,
      sameSite: 'lax',
      path: `${API_PREFIX}/portal/${portalOf(req).slug}/articles`,
      maxAge: YEAR_MS,
    });
    return `visitor:${visitor}`;
  }

  const vote: RequestHandler<Params, unknown, ArticleFeedbackInput> = async (req, res) => {
    const voter = voterOf(req as Request<Params>, res);
    await help.vote(portalOf(req), req.params.articleSlug ?? '', voter, req.body);
    res.status(204).end();
  };

  const router = Router();
  router.get('/:orgSlug', perVisitor, openPortal, info);
  router.get('/:orgSlug/article-categories', perVisitor, openPortal, listCategories);
  router.get('/:orgSlug/articles', perVisitor, openPortal, list);
  router.get('/:orgSlug/articles/:articleSlug', perVisitor, openPortal, read);
  router.post(
    '/:orgSlug/articles/:articleSlug/feedback',
    perVisitor,
    openPortalAsAnyone,
    validateBody(articleFeedbackSchema),
    vote,
  );
  return router;
}
