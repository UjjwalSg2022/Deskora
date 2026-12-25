import { createHash } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createCloudinaryStorage } from '../src/storage/cloudinary-storage';
import { createLocalStorage } from '../src/storage/local-storage';

/**
 * Cloudinary itself is not called here. This server checks what we send in the way that their
 * documentation describes: all parameters, sorted, followed by the secret, as SHA-1.
 */
const SECRET = 'cloudinary-secret';
const FILE = {
  storageKey: 'deskora/test/a/b/bill.pdf',
  fileName: 'bill.pdf',
  mimeType: 'application/pdf',
};

let server: Server;
let apiUrl: string;
let seen: { path: string; fields: Map<string, string>; file: string }[] = [];
let answer = { status: 200, body: '{"result":"ok"}' };

beforeAll(async () => {
  server = createServer((req, res) => {
    void (async () => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const form = await new Response(Buffer.concat(chunks), {
        headers: { 'Content-Type': req.headers['content-type']! },
      }).formData();
      const fields = new Map<string, string>();
      let file = '';
      for (const [name, value] of form) {
        if (typeof value === 'string') fields.set(name, value);
        else file = await value.text();
      }
      seen.push({ path: req.url!, fields, file });
      res.writeHead(answer.status, { 'Content-Type': 'application/json' }).end(answer.body);
    })();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  apiUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => void server.close());
beforeEach(() => {
  seen = [];
  answer = { status: 200, body: '{"result":"ok"}' };
});

function expectSignature(fields: Map<string, string>): void {
  const text = [...fields]
    .filter(([name]) => !['file', 'signature', 'api_key', 'resource_type'].includes(name))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, value]) => `${name}=${value}`)
    .join('&');
  expect(fields.get('signature')).toBe(
    createHash('sha1')
      .update(text + SECRET)
      .digest('hex'),
  );
  expect(fields.get('api_key')).toBe('123');
  expect([...fields.values()].join()).not.toContain(SECRET);
}
const cloudinary = () =>
  createCloudinaryStorage({ cloudName: 'demo', apiKey: '123', apiSecret: SECRET, apiUrl });

describe('Cloudinary', () => {
  it('gets a file that nobody can open without a signature', async () => {
    await cloudinary().save(FILE, Buffer.from('%PDF-1.7'));
    const [{ path, fields, file }] = seen as [(typeof seen)[0]];
    expect(path).toBe('/v1_1/demo/raw/upload');
    expect(fields.get('type')).toBe('authenticated');
    expect(fields.get('public_id')).toBe(FILE.storageKey);
    expect(file).toBe('%PDF-1.7');
    expectSignature(fields);
  });

  it('deletes a file, also one that is already gone', async () => {
    await cloudinary().remove(FILE);
    expect(seen[0]?.path).toBe('/v1_1/demo/raw/destroy');
    expectSignature(seen[0]!.fields);
    answer.body = '{"result":"not found"}';
    await cloudinary().remove(FILE);
    answer.body = '{"result":"error"}';
    await expect(cloudinary().remove(FILE)).rejects.toThrow('did not delete');
  });

  it('gives links that end', () => {
    const url = new URL(cloudinary().linkTo(FILE, new Date(1_900_000_000_500)));
    expect(url.pathname).toBe('/v1_1/demo/raw/download');
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      public_id: FILE.storageKey,
      type: 'authenticated',
      attachment: 'true',
      expires_at: '1900000000',
    });
    expectSignature(new Map(url.searchParams));
  });

  it('signs like their documentation', () => {
    // The example from "Generating authentication signatures" in their documentation.
    const text =
      'eager=w_400,h_300,c_pad|w_260,h_200,c_crop&public_id=sample_image&timestamp=1315060510';
    const signature = createHash('sha1').update(`${text}abcd`).digest('hex');
    expect(signature).toBe('bfd09f95f331f558cbd1320e67aa8d488770583e');
  });

  it('fails without the answer of Cloudinary in the message', async () => {
    answer = { status: 401, body: '{"error":{"message":"Invalid key 123 of demo"}}' };
    await expect(cloudinary().save(FILE, Buffer.from('a'))).rejects.toThrow(
      'Cloudinary refused "upload" (401)',
    );
  });
});

it('keeps local files inside their folder', async () => {
  const storage = createLocalStorage({ directory: '/tmp/deskora-inside', appUrl: 'http://x' });
  const outside = { ...FILE, storageKey: '../../etc/deskora' };
  await expect(storage.save(outside, Buffer.from('a'))).rejects.toThrow('outside');
});
