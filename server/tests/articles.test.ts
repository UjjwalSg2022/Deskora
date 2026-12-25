import type {
  ApiCursorPage,
  Article,
  ArticleCategory,
  ArticleComment,
  ArticleSummary,
  HelpArticle,
  HelpArticleSummary,
  HelpCategory,
} from '@deskora/shared';
import mongoose from 'mongoose';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { toSlug } from '../src/utils/slug';
import {
  codeOf,
  cookieOf,
  dataOf,
  errorOf,
  NO_ID,
  useHarness,
  type Person,
  type World,
} from './support/harness';
import { ticketHelpers } from './support/tickets';

const t = useHarness();
const h = ticketHelpers(t);

let world: World;
let owner: Person;
let agent: Person;
let categoryId: string;

const createCategory = async (name: string) =>
  dataOf<ArticleCategory>(await t.as(owner).post('/article-categories', { name }).expect(201));

beforeEach(async () => {
  world = await t.createWorld();
  owner = world.owner;
  agent = await t.join(world, 'agent');
  categoryId = (await createCategory('Getting started')).id;
});

const write = async (fields: object = {}) => {
  const body = { title: 'Reset your password', body: 'Open **Login**.', categoryId, ...fields };
  return dataOf<Article>(await t.as(owner).post('/articles', body).expect(201));
};
const publish = async ({ id }: { id: string }) =>
  dataOf<Article>(await t.as(owner).post(`/articles/${id}/publish`).expect(200));
const help = (path: string) => t.anonymous('get', `/portal/acme${path}`);
const titles = async (path: string) =>
  dataOf<HelpArticleSummary[]>(await help(path).expect(200)).map(({ title }) => title);

it.each([
  ['Reset your password!', 'reset-your-password'],
  ['  Café & Crème — 2025 ', 'cafe-creme-2025'],
  ["Don't panic", 'dont-panic'],
  ['पासवर्ड कैसे बदलें?', 'पासवर्ड-कैसे-बदलें'],
  ['🎉🎉🎉', 'article'],
])('turns %j into the address %s', (title, slug) => {
  expect(toSlug(title, { fallback: 'article' })).toBe(slug);
});

describe('an article', () => {
  it('starts as a draft that only managers see', async () => {
    const article = await write();
    expect(article).toMatchObject({
      slug: 'reset-your-password',
      status: 'draft',
      visibility: 'public',
      publishedAt: null,
      category: { id: categoryId, name: 'Getting started' },
    });
    await help(`/articles/${article.slug}`).expect(404);
    await t.as(agent).get(`/articles/${article.id}`).expect(404);
    for (const query of ['', '?status=draft']) {
      const list = await t.as(agent).get(`/articles${query}`).expect(200);
      expect(list.body).toMatchObject({ data: [], meta: { total: 0 } });
    }
    const list = await t.as(owner).get('/articles?status=draft').expect(200);
    expect(dataOf<ArticleSummary[]>(list)).toHaveLength(1);
    expect(list.text).not.toContain('Open **Login**');
  });

  it('is public after publishing, and gone again after unpublishing', async () => {
    const { slug, id, publishedAt } = await publish(await write());
    const read = dataOf<HelpArticle>(await help(`/articles/${slug}`).expect(200));
    expect(read).toEqual({
      title: 'Reset your password',
      slug,
      excerpt: null,
      body: 'Open **Login**.',
      category: { name: 'Getting started', slug: 'getting-started' },
      updatedAt: expect.any(String) as string,
    });
    await t.as(owner).post(`/articles/${id}/unpublish`).expect(200);
    await help(`/articles/${slug}`).expect(404);
    expect((await publish({ id })).publishedAt).toBe(publishedAt);
    const audit = await mongoose.models.AuditLog!.collection.find().sort({ _id: 1 }).toArray();
    expect(audit.map(({ action }) => action as string).slice(-3)).toEqual([
      'article.published',
      'article.unpublished',
      'article.published',
    ]);
  });

  it('for staff stays inside, also in search and in the counts', async () => {
    const internal = await publish(await write({ title: 'Refund limits', visibility: 'internal' }));
    await t.as(agent).get(`/articles/${internal.id}`).expect(200);
    await help(`/articles/${internal.slug}`).expect(404);
    expect(await titles('/articles')).toEqual([]);
    expect(await titles('/articles?q=refund')).toEqual([]);
    expect(dataOf<HelpCategory[]>(await help('/article-categories'))).toEqual([]);
    const vote = { helpful: true };
    await t.anonymous('post', `/portal/acme/articles/${internal.slug}/feedback`, vote).expect(404);
  });

  it('keeps its address once it was public', async () => {
    const article = await write();
    const rename = async (title: string) =>
      dataOf<Article>(await t.as(owner).patch(`/articles/${article.id}`, { title }).expect(200))
        .slug;
    expect(await rename('Change your password')).toBe('change-your-password');
    await publish(article);
    expect(await rename('A new title')).toBe('change-your-password');
  });

  it('gets a number when the address is taken, also at the same moment', async () => {
    const slugs = (await Promise.all([write(), write()])).map(({ slug }) => slug);
    expect(slugs.sort()).toEqual(['reset-your-password', 'reset-your-password-2']);
  });

  it('can be long in any language', async () => {
    await write({ body: 'क'.repeat(50_000) });
    const body = { title: 'Too long', body: 'a'.repeat(50_001), categoryId };
    await t.as(owner).post('/articles', body).expect(422);
  });

  it('needs a category that exists, and can be deleted for good', async () => {
    const body = { title: 'Lost', body: 'Lost', categoryId: NO_ID };
    const response = await t.as(owner).post('/articles', body).expect(422);
    expect(errorOf(response).details?.[0]?.path).toBe('categoryId');
    const { id, slug } = await publish(await write());
    await t
      .anonymous('post', `/portal/acme/articles/${slug}/feedback`, { helpful: true })
      .expect(204);
    await t.as(owner).delete(`/articles/${id}`).expect(204);
    await help(`/articles/${slug}`).expect(404);
    expect(await mongoose.models.ArticleFeedback!.collection.countDocuments()).toBe(0);
  });
});

describe('the help center', () => {
  it('searches whole words, best match first, and filters by category', async () => {
    const billing = await createCategory('Billing');
    await publish(await write({ title: 'Pay an invoice', categoryId: billing.id }));
    await publish(await write({ title: 'Your profile', body: 'Invoices are elsewhere.' }));
    await write({ title: 'Invoice draft' });
    expect(await titles('/articles?q=invoice')).toEqual(['Pay an invoice', 'Your profile']);
    expect(await titles('/articles?q=nothing')).toEqual([]);
    expect(await titles('/articles?category=billing')).toEqual(['Pay an invoice']);
    expect(await titles('/articles?category=unknown')).toEqual([]);
    expect(dataOf<HelpCategory[]>(await help('/article-categories'))).toEqual([
      { name: 'Getting started', slug: 'getting-started', articleCount: 1 },
      { name: 'Billing', slug: 'billing', articleCount: 1 },
    ]);
    await help('/articles?q=a').expect(422);
    await help('/articles?q[$ne]=a').expect(422);
  });

  it('counts views without changing the date', async () => {
    const { id, slug, updatedAt } = await publish(await write());
    for (let view = 0; view < 3; view += 1) await help(`/articles/${slug}`).expect(200);
    const article = dataOf<Article>(await t.as(owner).get(`/articles/${id}`));
    expect(article).toMatchObject({ viewCount: 3, updatedAt });
  });

  it('counts one vote for each visitor and customer, which they can change', async () => {
    const { id, slug } = await publish(await write());
    const vote = (body: object, cookie = '') =>
      request(t.app())
        .post(`/api/v1/portal/acme/articles/${slug}/feedback`)
        .set('Cookie', cookie)
        .send(body);
    const counts = async () => {
      const article = dataOf<Article>(await t.as(owner).get(`/articles/${id}`));
      return [article.helpfulCount, article.notHelpfulCount];
    };
    const first = await vote({ helpful: true }).expect(204);
    const visitor = cookieOf(first)!;
    expect(visitor).toMatchObject({ httpOnly: true, path: '/api/v1/portal/acme/articles' });
    const cookie = `${visitor.name}=${visitor.value}`;
    await vote({ helpful: true }, cookie).expect(204);
    expect(await counts()).toEqual([1, 0]);
    await vote({ helpful: false, comment: 'Too short' }, cookie).expect(204);
    expect(await counts()).toEqual([0, 1]);
    await vote({ helpful: true }).expect(204);
    expect(await counts()).toEqual([1, 1]);

    const customer = await h.createCustomer(owner);
    const ravi = t.as(await h.signInCustomer(world.org, customer.id));
    for (const helpful of [true, true]) {
      await ravi.post(`/portal/acme/articles/${slug}/feedback`, { helpful }).expect(204);
    }
    expect(await counts()).toEqual([2, 1]);
  });
});

describe('comments of readers', () => {
  const vote = (slug: string, body: object) =>
    t.anonymous('post', `/portal/acme/articles/${slug}/feedback`, body).expect(204);
  const read = async (id: string, query = '', reader = owner) =>
    t.as(reader).get(`/articles/${id}/comments${query}`);

  it('come newest first, in parts, and only from this article', async () => {
    const article = await publish(await write());
    const other = await publish(await write({ title: 'Something else' }));
    await vote(other.slug, { helpful: false, comment: 'Elsewhere' });
    await vote(article.slug, { helpful: false });
    for (const comment of ['First', 'Second', 'Third']) {
      await vote(article.slug, { helpful: false, comment });
    }
    const first = await read(article.id, '?limit=2');
    const { nextCursor } = (first.body as ApiCursorPage<ArticleComment>).meta;
    const second = await read(article.id, `?limit=2&cursor=${nextCursor}`);
    const texts = [first, second].map((response) =>
      dataOf<ArticleComment[]>(response).map(({ comment }) => comment),
    );
    expect(texts).toEqual([['Third', 'Second'], ['First']]);
    expect(second.body).toMatchObject({ meta: { hasMore: false, nextCursor: null } });
    // Who wrote it stays private.
    expect(Object.keys(dataOf<object[]>(second)[0]!).sort()).toEqual([
      'comment',
      'createdAt',
      'id',
    ]);
  });

  it('are for managers of articles', async () => {
    const { id } = await publish(await write());
    expect((await read(id, '', agent)).status).toBe(403);
    expect((await read(NO_ID)).status).toBe(404);
  });
});

describe('a category', () => {
  it('cannot be deleted while it has articles', async () => {
    const { id } = await write();
    const path = `/article-categories/${categoryId}`;
    expect(codeOf(await t.as(owner).delete(path).expect(409))).toBe('CATEGORY_IN_USE');
    await t.as(owner).delete(`/articles/${id}`).expect(204);
    await t.as(owner).delete(path).expect(204);
  });

  it('has its own name, and its place in the list', async () => {
    const same = await t.as(owner).post('/article-categories', { name: 'getting  STARTED' });
    expect(codeOf(same)).toBe('NAME_TAKEN');
    const billing = await createCategory('Billing');
    expect(billing.order).toBe(1);
    await t.as(owner).patch(`/article-categories/${categoryId}`, { order: 2 }).expect(200);
    const list = await t.as(agent).get('/article-categories').expect(200);
    expect(dataOf<ArticleCategory[]>(list).map(({ name }) => name)).toEqual([
      'Billing',
      'Getting started',
    ]);
  });
});
