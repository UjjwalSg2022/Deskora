import type { Article } from '@deskora/shared';
import { cleanup, screen, waitFor } from '@testing-library/react';
import { http } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { apiServer } from './api-server';
import { fail, idOf, me, noContent, ok, openApp, page, signIn, url } from './support';

const NOW = '2026-12-24T08:00:00.000Z';
const LIST = '/app/acme/articles';
const BILLING = { id: idOf(92), name: 'Billing', slug: 'billing', order: 0 };
const article = (changes: Partial<Article> = {}): Article => ({
  id: idOf(91),
  title: 'Change your address',
  slug: 'change-your-address',
  excerpt: null,
  category: { id: BILLING.id, name: BILLING.name },
  status: 'draft',
  visibility: 'public',
  publishedAt: null,
  updatedAt: '2026-12-24T08:00:00.000Z',
  viewCount: 0,
  helpfulCount: 0,
  notHelpfulCount: 0,
  body: '# Steps',
  ...changes,
});

beforeEach(() => {
  apiServer.use(http.get(url('/article-categories'), () => ok([BILLING])));
});

describe('articles', () => {
  it('can be written, checked in a preview and saved as a draft', async () => {
    signIn();
    let sent: unknown;
    apiServer.use(
      http.post(url('/articles'), async ({ request }) => {
        sent = await request.json();
        return ok(article());
      }),
      http.get(url('/articles/:id'), () => ok(article())),
    );
    const { user, path } = openApp(`${LIST}/new`);
    await user.type(await screen.findByLabelText('Title'), 'Change your address');
    await screen.findByRole('option', { name: 'Billing' });
    await user.selectOptions(screen.getByLabelText('Category'), 'Billing');
    await user.type(screen.getByLabelText('Article'), '# Steps');
    await user.click(screen.getByRole('button', { name: 'Preview' }));
    expect(await screen.findByRole('heading', { name: 'Steps' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(path()).toBe(`${LIST}/${idOf(91)}`));
    expect(sent).toEqual({
      title: 'Change your address',
      categoryId: BILLING.id,
      visibility: 'public',
      excerpt: '',
      body: '# Steps',
    });
  });

  it('are published with one click, and then link to the help center', async () => {
    signIn();
    let current = article();
    apiServer.use(
      http.get(url('/articles/:id'), () => ok(current)),
      http.post(url('/articles/:id/publish'), () => {
        current = article({ status: 'published' });
        return ok(current);
      }),
    );
    const { user } = openApp(`${LIST}/${idOf(91)}`);
    await user.click(await screen.findByRole('button', { name: 'Publish' }));
    expect(await screen.findByRole('link', { name: 'Open in the help center' })).toHaveAttribute(
      'href',
      '/portal/acme/articles/change-your-address',
    );
  });

  it('are only read by agents', async () => {
    signIn(me('agent'));
    apiServer.use(
      http.get(url('/articles'), () => page([article({ status: 'published' })])),
      http.get(url('/articles/:id'), () => ok(article({ status: 'published' }))),
    );
    const { user } = openApp(LIST);
    await user.click(await screen.findByRole('link', { name: 'Change your address' }));
    expect(await screen.findByRole('heading', { name: 'Steps' })).toBeVisible();
    for (const name of ['Edit', 'Back to draft', 'Delete']) {
      expect(screen.queryByText(name)).not.toBeInTheDocument();
    }
  });

  it('say why a category that is in use cannot be deleted', async () => {
    signIn();
    apiServer.use(
      http.get(url('/articles'), () => page([])),
      http.delete(url('/article-categories/:id'), () =>
        fail(409, 'CATEGORY_IN_USE', 'Move or delete the articles first.'),
      ),
    );
    const { user } = openApp(LIST);
    await user.click(await screen.findByRole('button', { name: 'Categories' }));
    await user.click(await screen.findByRole('button', { name: 'Delete Billing' }));
    expect(await screen.findByText('Move or delete the articles first.')).toBeVisible();
  });

  it('show managers what readers missed, and agents not', async () => {
    let asked = 0;
    apiServer.use(
      http.get(url('/articles/:id'), () =>
        ok(article({ status: 'published', notHelpfulCount: 1 })),
      ),
      http.get(url('/articles/:id/comments'), () => {
        asked += 1;
        const comment = { id: idOf(95), comment: 'No word about cards.', createdAt: NOW };
        return ok([comment], { nextCursor: null, hasMore: false });
      }),
    );
    signIn();
    openApp(`${LIST}/${idOf(91)}`);
    expect(await screen.findByText('No word about cards.')).toBeVisible();

    cleanup();
    signIn(me('agent'));
    openApp(`${LIST}/${idOf(91)}`);
    expect(await screen.findByRole('heading', { name: 'Steps' })).toBeVisible();
    expect(screen.queryByText('What readers missed')).not.toBeInTheDocument();
    expect(asked).toBe(1);
  });

  it('are deleted after a question', async () => {
    signIn();
    let isDeleted = false;
    apiServer.use(
      http.get(url('/articles'), () => page([])),
      http.get(url('/articles/:id'), () => (isDeleted ? fail(404, 'NOT_FOUND') : ok(article()))),
      http.delete(url('/articles/:id'), () => {
        isDeleted = true;
        return noContent();
      }),
    );
    const { user, path } = openApp(`${LIST}/${idOf(91)}`);
    await user.click(await screen.findByRole('button', { name: 'Delete' }));
    await user.click(await screen.findByRole('button', { name: 'Delete article' }));
    await waitFor(() => expect(path()).toBe(LIST));
    expect(isDeleted).toBe(true);
  });
});
