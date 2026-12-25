import type { Router } from 'express';
import type { Env } from '../config/env';
import { createCloudinaryStorage } from './cloudinary-storage';
import { createLocalStorage } from './local-storage';

export interface StoredFile {
  /** Chosen by us and never sent to a client. */
  storageKey: string;
  fileName: string;
  mimeType: string;
}

/** Where the content of files is. Everything else about them is in MongoDB. */
export interface FileStorage {
  save(file: StoredFile, content: Buffer): Promise<void>;
  /** Not an error if the file is already gone, so a clean-up can run twice. */
  remove(file: Pick<StoredFile, 'storageKey'>): Promise<void>;
  /** An address that works until then, without signing in. It always downloads the file. */
  linkTo(file: StoredFile, expiresAt: Date): string;
}

/** A folder also needs a route for its downloads. Cloudinary has its own. */
export interface AppStorage extends FileStorage {
  routes?: () => Router;
}

type StorageEnv = Pick<
  Env,
  'APP_URL' | 'FILES_DIR' | 'CLOUDINARY_CLOUD_NAME' | 'CLOUDINARY_API_KEY' | 'CLOUDINARY_API_SECRET'
>;

/** Cloudinary if it is configured, and otherwise a folder. Production requires Cloudinary. */
export function createFileStorage(env: StorageEnv): AppStorage {
  const {
    CLOUDINARY_CLOUD_NAME: cloudName,
    CLOUDINARY_API_KEY: apiKey,
    CLOUDINARY_API_SECRET: apiSecret,
  } = env;
  if (cloudName && apiKey && apiSecret) {
    return createCloudinaryStorage({ cloudName, apiKey, apiSecret });
  }
  return createLocalStorage({ directory: env.FILES_DIR, appUrl: env.APP_URL });
}
