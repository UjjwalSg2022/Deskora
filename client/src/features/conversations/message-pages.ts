import type { ApiCursorPage } from '@deskora/shared';

interface Dated {
  id: string;
  createdAt: string;
}

/** Puts a new message in its place. The sender gets it twice, and it appears once. */
export function addToPages<M extends Dated>(pages: ApiCursorPage<M>[], message: M): void {
  const newest = pages[0];
  if (!newest || pages.some(({ data }) => data.some(({ id }) => id === message.id))) return;
  const place = newest.data.findIndex(({ createdAt }) => createdAt <= message.createdAt);
  newest.data.splice(place === -1 ? newest.data.length : place, 0, message);
}
