import { createHash } from 'node:crypto';
import type { FileStorage } from './file-storage';

export interface CloudinaryOptions {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
  /** Tests put their own server here. */
  apiUrl?: string;
}

const TIMEOUT_MS = 30_000;

/**
 * Every file is `raw`, so Cloudinary stores it as it is and never makes other versions of it.
 * `authenticated` means that no address works without our signature.
 */
const RESOURCE = 'raw';
const DELIVERY = 'authenticated';

/**
 * The three calls that we need of the Cloudinary Upload API. Its documentation:
 * https://cloudinary.com/documentation/image_upload_api_reference
 */
export function createCloudinaryStorage(options: CloudinaryOptions): FileStorage {
  const { cloudName, apiKey, apiSecret, apiUrl = 'https://api.cloudinary.com' } = options;
  const base = `${apiUrl}/v1_1/${encodeURIComponent(cloudName)}/${RESOURCE}`;

  /** All parameters except the file, sorted by name and signed with the secret. */
  function sign(parameters: Record<string, string>): URLSearchParams {
    const all = { ...parameters, timestamp: String(Math.floor(Date.now() / 1000)) };
    const text = Object.entries(all)
      .toSorted(([a], [b]) => (a < b ? -1 : 1))
      .map(([name, value]) => `${name}=${value}`)
      .join('&');
    const signature = createHash('sha1')
      .update(text + apiSecret)
      .digest('hex');
    return new URLSearchParams({ ...all, signature, api_key: apiKey });
  }

  async function call(
    action: string,
    body: FormData | URLSearchParams,
  ): Promise<{ result?: string }> {
    const signal = AbortSignal.timeout(TIMEOUT_MS);
    const response = await fetch(`${base}/${action}`, { method: 'POST', body, signal });
    // The answer can name the account, so only the status reaches the log.
    if (!response.ok) throw new Error(`Cloudinary refused "${action}" (${response.status})`);
    return (await response.json()) as { result?: string };
  }

  return {
    async save({ storageKey, mimeType }, content) {
      const form = new FormData();
      const signed = sign({ public_id: storageKey, type: DELIVERY, overwrite: 'false' });
      for (const [name, value] of signed) form.append(name, value);
      form.append('file', new Blob([new Uint8Array(content)], { type: mimeType }), 'file');
      await call('upload', form);
    },

    async remove({ storageKey }) {
      const signed = sign({ public_id: storageKey, type: DELIVERY, invalidate: 'true' });
      const { result } = await call('destroy', signed);
      if (result !== 'ok' && result !== 'not found') {
        throw new Error('Cloudinary did not delete a file');
      }
    },

    linkTo({ storageKey }, expiresAt) {
      const signed = sign({
        public_id: storageKey,
        type: DELIVERY,
        attachment: 'true',
        expires_at: String(Math.floor(expiresAt.getTime() / 1000)),
      });
      return `${base}/download?${signed}`;
    },
  };
}
