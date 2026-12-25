import type { Attachment } from '@deskora/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { http } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { formatBytes, problemWith } from '../src/features/attachments/file-form';
import { apiServer } from './api-server';
import {
  idOf,
  message,
  messagePage,
  noContent,
  ok,
  openApp,
  serveTicket,
  signIn,
  ticket,
  url,
} from './support';

const PATH = '/app/acme/tickets/1001';
const file = (number: number, fileName: string): Attachment => ({
  id: idOf(number),
  fileName,
  mimeType: 'application/pdf',
  sizeBytes: 2048,
});
const pdf = (name: string) => new File(['%PDF'], name, { type: 'application/pdf' });

let uploaded = 0;
beforeEach(() => {
  uploaded = 0;
  signIn();
  apiServer.use(
    http.post(url('/attachments'), () => {
      uploaded += 1;
      return ok(file(200 + uploaded, `file-${uploaded}.pdf`));
    }),
  );
});

describe('files of staff', () => {
  it('go out with the message, and a file of a note never moves to a reply', async () => {
    serveTicket(() => ticket());
    const sent: unknown[] = [];
    const discarded: unknown[] = [];
    apiServer.use(
      http.post(url('/tickets/:id/messages'), async ({ request }) => {
        const input = (await request.json()) as { body: string; attachmentIds: string[] };
        sent.push(input);
        return ok(message({ body: input.body, attachments: [file(202, 'file-2.pdf')] }));
      }),
      http.delete(url('/attachments/:id'), ({ params }) => {
        discarded.push(params.id);
        return noContent();
      }),
    );
    const { user } = openApp(PATH);
    await user.click(await screen.findByRole('button', { name: 'Internal note' }));
    await user.upload(screen.getByLabelText('Files'), pdf('a.pdf'));
    expect(await screen.findByRole('button', { name: 'Remove file-1.pdf' })).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Reply' }));
    expect(screen.queryByRole('button', { name: 'Remove file-1.pdf' })).not.toBeInTheDocument();
    await user.upload(screen.getByLabelText('Files'), pdf('b.pdf'));
    await screen.findByRole('button', { name: 'Remove file-2.pdf' });
    await user.type(screen.getByLabelText('Your reply'), 'See the file');
    await user.click(screen.getByRole('button', { name: 'Send reply' }));
    const log = await screen.findByRole('log', { name: 'Messages' });
    expect(await within(log).findByRole('button', { name: /Download file-2.pdf/ })).toBeVisible();
    expect(sent).toMatchObject([{ type: 'public', attachmentIds: [idOf(202)] }]);

    await user.click(screen.getByRole('button', { name: 'Internal note' }));
    await user.click(await screen.findByRole('button', { name: 'Remove file-1.pdf' }));
    await waitFor(() => expect(discarded).toEqual([idOf(201)]));
  });

  it('are downloaded with a new link each time, in a frame, so that the page stays connected', async () => {
    const opened: (string | null)[][] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click');
    click.mockImplementation(function (this: HTMLAnchorElement) {
      opened.push([this.getAttribute('href'), this.download, this.target]);
    });
    serveTicket(() => ticket({ attachments: [file(210, 'order.pdf')] }));
    const links = vi.fn(() => ok({ url: '#file', expiresAt: '2026-12-25T08:00:00.000Z' }));
    apiServer.use(http.get(url('/attachments/:id/download'), links));
    const { user } = openApp(PATH);
    const button = await screen.findByRole('button', { name: /Download order.pdf/ });
    await user.click(button);
    await waitFor(() => expect(opened).toHaveLength(1));
    await waitFor(() => expect(button).toBeEnabled());
    await user.click(button);
    await waitFor(() => expect(opened).toHaveLength(2));
    expect(links).toHaveBeenCalledTimes(2);
    expect(opened[0]).toEqual(['#file', 'order.pdf', 'deskora-download']);
    const frames = document.querySelectorAll('iframe[name="deskora-download"]');
    expect(frames).toHaveLength(1);
    expect(frames[0]).not.toBeVisible();
    click.mockRestore();
  });

  it('are at most five', async () => {
    serveTicket(() => ticket());
    apiServer.use(http.get(url('/tickets/:id/messages'), () => messagePage([])));
    const { user } = openApp(PATH);
    const input = await screen.findByLabelText('Files');
    await user.upload(
      input,
      [1, 2, 3, 4, 5, 6].map((number) => pdf(`${number}.pdf`)),
    );
    expect(await screen.findByText('You can add at most 5 files.')).toBeVisible();
    await waitFor(() => expect(uploaded).toBe(5));
    expect(screen.getByRole('button', { name: 'Add files' })).toBeDisabled();
  });
});

describe('the rating', () => {
  it('stands on the ticket for the team', async () => {
    const rating = {
      score: 2 as const,
      comment: 'Too slow',
      createdAt: '2026-12-25T08:00:00.000Z',
    };
    serveTicket(() => ticket({ status: 'resolved', rating }));
    openApp(PATH);
    const section = await screen.findByRole('region', { name: 'Rating of the customer' });
    expect(section).toHaveTextContent('2 out of 5');
    expect(section).toHaveTextContent('Too slow');
  });
});

describe('a chosen file', () => {
  it.each([
    [{ name: 'photo.JPG', size: 10 }, null],
    [{ name: 'setup.exe', size: 10 }, 'setup.exe: this kind of file is not allowed.'],
    [{ name: 'big.pdf', size: 11 * 1024 * 1024 }, 'big.pdf is larger than 10 MB.'],
    [{ name: 'empty.txt', size: 0 }, 'empty.txt is empty.'],
  ])('is checked before the upload: %o', (chosen, problem) => {
    expect(problemWith(chosen)).toBe(problem);
  });

  it('shows its size in words that people know', () => {
    expect([500, 2048, 3.5 * 1024 * 1024].map(formatBytes)).toEqual(['500 B', '2 KB', '3.5 MB']);
  });
});
