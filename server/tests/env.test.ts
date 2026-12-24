import { describe, expect, it } from 'vitest';
import { parseEnv } from '../src/config/env';

const valid = {
  NODE_ENV: 'production',
  ALLOWED_ORIGINS: 'https://app.deskora.test, http://localhost:5173',
  MONGODB_URI: 'mongodb://127.0.0.1:27017/deskora',
  REDIS_URL: 'redis://127.0.0.1:6379',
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
});
