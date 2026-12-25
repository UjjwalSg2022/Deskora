import {
  API_PREFIX,
  MAX_FILE_BYTES,
  type Attachment,
  type DownloadLink,
  type Message,
  type PortalMessage,
  type PortalTicket,
} from '@deskora/shared';
import { randomUUID } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import mongoose from 'mongoose';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { purgeTickets, purgeWorkspaces } from '../src/jobs/purge';
import { eraseExpired } from '../src/modules/attachments/attachment-records.service';
import { cleanFileName, fileTypeOf } from '../src/modules/attachments/file-type';
import { FILES, zipOf } from './support/files';
import {
  codeOf,
  dataOf,
  DAY,
  MINUTE,
  PASSWORD,
  travel,
  useHarness,
  type Person,
  type World,
} from './support/harness';
import { ticketHelpers } from './support/tickets';

const t = useHarness();
const h = ticketHelpers(t);

describe('the content of a file', () => {
  const type = (name: string, content: Buffer | string) => fileTypeOf(Buffer.from(content), name);

  it('decides what it is, and has to match the name', () => {
    expect(type('a.png', FILES.png.content)).toBe('image/png');
    expect(type('a.jpg', FILES.png.content)).toBeNull();
    expect(
      type(
        'A.JPEG',
        '\xff\xd8\xff\xe0'.replace(/./g, (c) => c),
      ),
    ).toBeNull();
    expect(type('A.JPEG', Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(type('a.gif', 'GIF89a...')).toBe('image/gif');
    expect(type('a.webp', 'RIFF1234WEBPVP8 ')).toBe('image/webp');
    expect(type('a.pdf', '%PDF-1.7')).toBe('application/pdf');
    expect(type('a.txt', 'नमस्ते\r\n\tHello')).toBe('text/plain');
    expect(type('a.csv', 'name,age\nRavi,30')).toBe('text/csv');
    expect(type('noending', 'Hello')).toBeNull();
  });

  it.each([
    ['page.txt', '<!DOCTYPE html><script>alert(1)</script>'],
    ['page.txt', '\n  <svg xmlns="http://www.w3.org/2000/svg">'],
    ['image.svg', '<svg xmlns="http://www.w3.org/2000/svg">'],
    ['run.txt', '#!/bin/sh\nrm -rf /'],
    ['program.txt', 'MZ\u0000\u0001'],
    ['program.exe', 'MZ\u0000\u0001'],
    ['paper.txt', '%PDF-1.7'],
  ])('refuses %s', (name, content) => {
    expect(type(name, content)).toBeNull();
  });

  it('tells Office files from other archives, and refuses macros', () => {
    const word = ['[Content_Types].xml', 'word/document.xml'];
    expect(type('a.docx', zipOf(...word))).toMatch(/wordprocessingml/);
    expect(type('a.xlsx', zipOf('[Content_Types].xml', 'xl/workbook.xml'))).toMatch(/spreadsheet/);
    expect(type('a.xlsx', zipOf(...word))).toBeNull();
    expect(type('a.docx', zipOf(...word, 'word/vbaProject.bin'))).toBeNull();
    expect(type('a.docx', zipOf('anything.txt'))).toBeNull();
    expect(type('a.docx', 'PK\u0003\u0004 and nothing else that belongs to it')).toBeNull();
  });

  it('has a name without paths and signs that mislead', () => {
    expect(cleanFileName('C:\\Users\\Ravi\\bill.pdf')).toBe('bill.pdf');
    expect(cleanFileName('../../etc/passwd.txt')).toBe('passwd.txt');
    expect(cleanFileName('photo\u202Egnp.txt')).toBe('photognp.txt');
    expect(cleanFileName('a<b>"c".PNG')).toBe('a_b__c_.png');
    expect(cleanFileName('...png')).toBe('file.png');
    expect(cleanFileName('बिल मार्च.pdf')).toBe('बिल मार्च.pdf');
    expect(cleanFileName(`${'a'.repeat(300)}.pdf`)).toMatch(/^a{196}\.pdf$/);
  });
});

describe('files through the API', () => {
  let world: World;
  let owner: Person;
  let ticketId: string;
  let customerId: string;
  let ravi: { accessToken: string };

  beforeEach(async () => {
    world = await t.createWorld();
    owner = world.owner;
    const ticket = await h.createTicket(owner);
    ticketId = ticket.id;
    customerId = ticket.customer.id;
    ravi = await h.signInCustomer(world.org, customerId);
  });

  const upload = async (person = ravi, file: Parameters<typeof t.upload>[1] = FILES.png) =>
    dataOf<Attachment>(
      await t.upload(person, file, person === owner ? undefined : 'acme').expect(201),
    );
  const asRavi = () => t.as(ravi);
  const linkOf = (person: { accessToken: string }, id: string) =>
    t.as(person).get(`${person === owner ? '' : '/portal/acme'}/attachments/${id}/download`);
  const open = async (link: DownloadLink) =>
    request(t.app()).get(new URL(link.url).pathname).buffer(true);
  const send = (person: { accessToken: string }, attachmentIds: string[], type?: string) =>
    t.as(person).post(`${person === owner ? '' : '/portal/acme'}/tickets/${ticketId}/messages`, {
      ...(person === owner && { type: type ?? 'public' }),
      body: 'See the file',
      clientMessageId: randomUUID(),
      attachmentIds,
    });
  const stored = async () =>
    (await readdir(t.filesDirectory(), { recursive: true, withFileTypes: true })).filter((entry) =>
      entry.isFile(),
    ).length;

  it('go with a message, and both sides can download them', async () => {
    const file = await upload(ravi, { ...FILES.png, name: 'बिल.png' });
    expect(file).toEqual({
      id: expect.any(String) as string,
      fileName: 'बिल.png',
      mimeType: 'image/png',
      sizeBytes: FILES.png.content.length,
    });
    const message = dataOf<PortalMessage>(await send(ravi, [file.id]).expect(201));
    expect(message.attachments).toEqual([file]);
    const list = await t.as(owner).get(`/tickets/${ticketId}/messages`).expect(200);
    expect(dataOf<Message[]>(list)[0]?.attachments).toEqual([file]);

    for (const person of [owner, ravi]) {
      const link = dataOf<DownloadLink>(await linkOf(person, file.id).expect(200));
      const response = await open(link);
      expect(response.status).toBe(200);
      expect(response.headers['content-type']).toBe('image/png');
      expect(response.headers['content-disposition']).toMatch(/^attachment; .*filename\*=UTF-8/);
      expect(response.headers['x-content-type-options']).toBe('nosniff');
      expect(response.body).toEqual(FILES.png.content);
    }
  });

  it('go with a new ticket', async () => {
    const file = await upload();
    const body = { subject: 'With a file', description: 'See it', attachmentIds: [file.id] };
    const response = await asRavi().post('/portal/acme/tickets', body).expect(201);
    const { id, attachments } = dataOf<PortalTicket>(response);
    expect(attachments).toEqual([file]);
    expect((await h.getTicket(owner, id)).attachments).toEqual([file]);
    const own = await upload(owner);
    const byStaff = await h.createTicket(owner, { customerId, attachmentIds: [own.id] });
    expect(byStaff.attachments).toEqual([own]);
    await linkOf(ravi, own.id).expect(200);
  });

  it('of a note never reach the customer', async () => {
    const file = await upload(owner, FILES.text);
    await send(owner, [file.id], 'internal_note').expect(201);
    const response = await linkOf(ravi, file.id).expect(404);
    expect(response.text).not.toContain(FILES.text.name);
    const list = await asRavi().get(`/portal/acme/tickets/${ticketId}/messages`).expect(200);
    expect(list.text).not.toContain(file.id);
    await linkOf(owner, file.id).expect(200);
  });

  it('are for people who may see the ticket', async () => {
    const team = await t.createTeam(world, 'Private');
    await h.change(owner, ticketId, '/assign', { assignedTeamId: team.id });
    const agent = await t.join(world, 'agent');
    const mira = await h.signInCustomer(world.org, (await h.createCustomer(owner, 'Mira')).id);
    const file = await upload();
    // Before it is sent, nobody but the uploader knows about it.
    await linkOf(owner, file.id).expect(404);
    await linkOf(ravi, file.id).expect(200);
    await send(ravi, [file.id]).expect(201);
    await linkOf(owner, file.id).expect(200);
    await linkOf(mira, file.id).expect(404);
    await t.as(agent).get(`/attachments/${file.id}/download`).expect(404);
  });

  it('can be sent once, and only by whoever uploaded them', async () => {
    const file = await upload();
    const mira = await h.signInCustomer(world.org, (await h.createCustomer(owner, 'Mira')).id);
    const ofMira = await upload(mira);
    const mine = await upload();
    expect(codeOf(await send(ravi, [ofMira.id]).expect(409))).toBe('ATTACHMENT_INVALID');
    // All or nothing: the good file is still free afterwards.
    await send(ravi, [mine.id, ofMira.id]).expect(409);
    await send(owner, [file.id]).expect(409);
    await send(ravi, [file.id, mine.id]).expect(201);
    await send(ravi, [file.id]).expect(409);
    const twice = await upload();
    const message = await send(ravi, [twice.id, twice.id]).expect(201);
    expect(dataOf<PortalMessage>(message).attachments).toEqual([twice]);
    await send(
      ravi,
      Array.from({ length: 6 }, () => randomUUID()),
    ).expect(422);
  });

  it('are refused when they are too large, not allowed, empty or missing', async () => {
    const large = { name: 'large.txt', content: Buffer.alloc(MAX_FILE_BYTES + 1, 'a') };
    const allowed = { name: 'large.txt', content: Buffer.alloc(MAX_FILE_BYTES, 'a') };
    expect(codeOf(await t.upload(ravi, large, 'acme').expect(413))).toBe('FILE_TOO_LARGE');
    await t.upload(ravi, allowed, 'acme').expect(201);
    const bad = { name: 'page.html', content: '<html></html>' };
    expect(codeOf(await t.upload(ravi, bad, 'acme').expect(415))).toBe('FILE_TYPE_NOT_ALLOWED');
    const post = () =>
      request(t.app())
        .post(`${API_PREFIX}/portal/acme/attachments`)
        .set('Authorization', `Bearer ${ravi.accessToken}`);
    expect((await post().send({})).status).toBe(422);
    expect((await post().attach('other', FILES.png.content, 'a.png')).status).toBe(400);
    expect((await post().field('file', 'text')).status).toBe(400);
    expect(await stored()).toBeGreaterThan(0);
  });

  it('are limited to twenty in ten minutes', async () => {
    for (let index = 0; index < 20; index += 1) await upload(ravi, FILES.text);
    await t.upload(ravi, FILES.text, 'acme').expect(429);
  });

  it('can be taken back before they are sent, and not after', async () => {
    const [first, second] = [await upload(), await upload()];
    const remove = (person: { accessToken: string }, id: string) =>
      t.as(person).delete(`/portal/acme/attachments/${id}`);
    const mira = await h.signInCustomer(world.org, (await h.createCustomer(owner, 'Mira')).id);
    await remove(mira, first.id).expect(404);
    await remove(ravi, first.id).expect(204);
    await send(ravi, [first.id]).expect(409);
    await linkOf(ravi, first.id).expect(404);
    await send(ravi, [second.id]).expect(201);
    expect(codeOf(await remove(ravi, second.id).expect(409))).toBe('ATTACHMENT_IN_USE');
  });

  it('have links that end after five minutes and cannot be made up', async () => {
    const file = await upload();
    const link = dataOf<DownloadLink>(await linkOf(ravi, file.id).expect(200));
    expect((await open({ ...link, url: link.url.replace(/.$/, '') })).status).toBe(404);
    expect((await open({ ...link, url: 'http://x/api/v1/files/abc.def' })).status).toBe(404);
    travel(5 * MINUTE + 1);
    expect((await open(link)).status).toBe(404);
  });

  describe('cleaning up', () => {
    const errors: unknown[] = [];
    const clean = () => eraseExpired(t.dependencies().storage, (error) => errors.push(error));
    const records = () => mongoose.models.Attachment!.collection.countDocuments();

    it('deletes what was never sent, a day later, and nothing else', async () => {
      const before = await stored();
      const [, sent] = [await upload(), await upload()];
      await send(ravi, [sent.id]).expect(201);
      travel(DAY);
      expect(await clean()).toBe(0);
      travel(2 * 60 * MINUTE);
      expect(await clean()).toBe(1);
      expect([await records(), await stored()]).toEqual([1, before + 1]);
    });

    it('tries again later when the storage fails', async () => {
      await upload();
      travel(2 * DAY);
      const { storage } = t.dependencies();
      const failing = vi.spyOn(storage, 'remove').mockRejectedValue(new Error('offline'));
      expect(await clean()).toBe(0);
      expect(errors).toHaveLength(1);
      failing.mockRestore();
      expect(await clean()).toBe(1);
      expect(await records()).toBe(0);
    });

    it('follows an erased ticket and an erased workspace', async () => {
      const before = await stored();
      const file = await upload();
      await send(ravi, [file.id]).expect(201);
      const other = await upload(owner);
      await h.createTicket(owner, { attachmentIds: [other.id] });
      await t.as(owner).delete(`/tickets/${ticketId}`).expect(204);
      travel(31 * DAY);
      expect(await purgeTickets(t.dependencies().logger)).toBe(1);
      expect(await clean()).toBe(1);
      expect(await stored()).toBe(before + 1);

      owner = await t.login(owner.email);
      const body = { confirmSlug: 'acme', password: PASSWORD };
      await t.as(owner).delete(`/workspaces/${world.org}`, body).expect(202);
      travel(31 * DAY);
      const { logger, storage } = t.dependencies();
      expect(await purgeWorkspaces(logger, storage)).toBe(1);
      expect([await records(), await stored()]).toEqual([0, before]);
    });
  });

  it('that cannot be stored give an error and leave nothing to send', async () => {
    const { storage } = t.dependencies();
    vi.spyOn(storage, 'save').mockRejectedValueOnce(new Error('offline'));
    await t.upload(ravi, FILES.png, 'acme').expect(500);
    const record = await mongoose.models.Attachment!.collection.findOne({});
    expect(record?.expiresAt).toEqual(new Date(0));
  });
});
