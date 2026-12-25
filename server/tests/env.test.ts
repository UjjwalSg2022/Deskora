import { describe, expect, it } from 'vitest';
import { parseEnv } from '../src/config/env';

const valid = {
  NODE_ENV: 'production',
  ALLOWED_ORIGINS: 'https://app.deskora.test, http://localhost:5173',
  MONGODB_URI: 'mongodb://127.0.0.1:27017/deskora',
  REDIS_URL: 'redis://127.0.0.1:6379',
  APP_URL: 'https://app.deskora.test',
  JWT_STAFF_SECRET: 'a-secret-that-is-at-least-32-characters',
  JWT_PORTAL_SECRET: 'another-secret-of-at-least-32-characters',
  SMTP_HOST: 'smtp.example.com',
  MAIL_FROM: 'no-reply@deskora.test',
  CLOUDINARY_CLOUD_NAME: 'deskora',
  CLOUDINARY_API_KEY: '123456',
  CLOUDINARY_API_SECRET: 'cloudinary-secret',
};

describe('parseEnv', () => {
  it('applies defaults and splits the origin list', () => {
    expect(parseEnv(valid)).toMatchObject({
      PORT: 4000,
      LOG_LEVEL: 'info',
      ALLOWED_ORIGINS: ['https://app.deskora.test', 'http://localhost:5173'],
    });
  });

  it('names every bad variable at once', () => {
    expect(() => parseEnv({ ...valid, PORT: 'abc', REDIS_URL: undefined })).toThrow(
      /PORT[\s\S]*REDIS_URL/,
    );
  });

  it('never prints the rejected value', () => {
    const secret = 'https://user:hunter2@example.com';
    expect(() => parseEnv({ ...valid, MONGODB_URI: secret })).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining('hunter2') as string }),
    );
  });

  it.each(['*', 'https://app.deskora.test/', 'app.deskora.test', ''])(
    'rejects %j as an allowed origin',
    (origin) => {
      expect(() => parseEnv({ ...valid, ALLOWED_ORIGINS: origin })).toThrow(/ALLOWED_ORIGINS/);
    },
  );

  it('refuses a short secret, and the example secret in production only', () => {
    expect(() => parseEnv({ ...valid, JWT_STAFF_SECRET: 'short' })).toThrow(/JWT_STAFF_SECRET/);

    const example = { ...valid, JWT_STAFF_SECRET: 'dev-only-secret-never-use-this-in-production' };
    expect(() => parseEnv(example)).toThrow(/JWT_STAFF_SECRET/);
    expect(() => parseEnv({ ...example, NODE_ENV: 'development' })).not.toThrow();
  });

  it('refuses one secret for both staff and customers', () => {
    expect(() => parseEnv({ ...valid, JWT_PORTAL_SECRET: valid.JWT_STAFF_SECRET })).toThrow(
      /JWT_PORTAL_SECRET/,
    );
  });

  it('reads the text "false" as false', () => {
    expect(parseEnv(valid).RUN_WORKER_IN_API).toBe(true);
    expect(parseEnv({ ...valid, RUN_WORKER_IN_API: 'false' }).RUN_WORKER_IN_API).toBe(false);
    expect(() => parseEnv({ ...valid, RUN_WORKER_IN_API: 'no' })).toThrow(/RUN_WORKER_IN_API/);
  });

  it('needs all of Cloudinary in production, and all or nothing elsewhere', () => {
    const none = {
      ...valid,
      CLOUDINARY_CLOUD_NAME: undefined,
      CLOUDINARY_API_KEY: undefined,
      CLOUDINARY_API_SECRET: undefined,
    };
    expect(() => parseEnv(none)).toThrow(/CLOUDINARY_CLOUD_NAME[\s\S]*CLOUDINARY_API_SECRET/);
    expect(() => parseEnv({ ...none, NODE_ENV: 'development' })).not.toThrow();
    const some = { ...none, NODE_ENV: 'development', CLOUDINARY_API_KEY: '123456' };
    expect(() => parseEnv(some)).toThrow(/CLOUDINARY_API_SECRET/);
  });

  it('needs the SMTP user and password together', () => {
    expect(() => parseEnv({ ...valid, SMTP_USER: 'deskora' })).toThrow(/SMTP_PASS/);
  });
});
