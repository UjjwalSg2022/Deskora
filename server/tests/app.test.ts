import type { ApiErrorBody } from '@deskora/shared';
import express from 'express';
import type { Redis } from 'ioredis';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { connectDatabase, disconnectDatabase, pingDatabase } from '../src/config/database';
import { parseEnv } from '../src/config/env';
import { createLogger } from '../src/config/logger';
import { connectRedis } from '../src/config/redis';
import { errorHandler } from '../src/middlewares/errors';
import { createRateLimit } from '../src/middlewares/rate-limit';
import { requestLogger } from '../src/middlewares/request-logger';
import type { ReadinessChecks } from '../src/modules/health/health.routes';
import { createFileStorage } from '../src/storage/file-storage';
import { createBackground } from '../src/utils/background';

// These tests use the real MongoDB and Redis from docker-compose.yml.
const env = parseEnv(process.env);
const logLines: string[] = [];
const logger = createLogger(
  { NODE_ENV: 'test', LOG_LEVEL: 'debug' },
  { write: (line: string) => void logLines.push(line) },
);

let redis: Redis;

beforeAll(async () => {
  [redis] = await Promise.all([
    connectRedis(env.REDIS_URL, logger),
    connectDatabase(env.MONGODB_URI, logger),
  ]);
});

beforeEach(async () => {
  logLines.length = 0;
  await redis.flushdb();
});

afterAll(async () => {
  redis.disconnect();
  await disconnectDatabase();
});

function buildApp(overrides: ReadinessChecks = {}) {
  return createApp({
    env,
    logger,
    redis,
    mailer: { send: () => Promise.resolve() },
    background: createBackground(logger),
    storage: createFileStorage(env),
    readinessChecks: { mongodb: pingDatabase, redis: () => redis.ping(), ...overrides },
  });
}

const errorOf = (response: request.Response) => (response.body as ApiErrorBody).error;

describe('health checks', () => {
  it('is live and ready when MongoDB and Redis respond', async () => {
    const app = buildApp();
    await request(app)
      .get('/api/v1/health/live')
      .expect(200, { data: { status: 'ok' } });
    await request(app)
      .get('/api/v1/health/ready')
      .expect(200, { data: { status: 'ok' } });
  });

  it.each(['mongodb', 'redis'])('is live but not ready when %s fails', async (name) => {
    const app = buildApp({ [name]: () => Promise.reject(new Error('down')) });
    await request(app).get('/api/v1/health/live').expect(200);

    const response = await request(app).get('/api/v1/health/ready').expect(503);
    expect(errorOf(response).code).toBe('SERVICE_UNAVAILABLE');
    // The public response must not say which part is broken. The log must.
    expect(response.text).not.toContain(name);
    expect(logLines.join('')).toContain(`"failed":["${name}"]`);
  });

  it('reports not ready when a dependency hangs', async () => {
    const app = buildApp({ mongodb: () => new Promise(() => undefined) });
    await request(app).get('/api/v1/health/ready').expect(503);
  });
});

describe('MongoDB setup', () => {
  it('supports transactions', async () => {
    const collection = mongoose.connection.collection('transaction_check');
    await collection.deleteMany({});
    await expect(
      mongoose.connection.transaction(async (session) => {
        await collection.insertOne({ ok: true }, { session });
        throw new Error('roll back');
      }),
    ).rejects.toThrow('roll back');
    expect(await collection.countDocuments()).toBe(0);
  });

  it('does not let input smuggle query operators into a filter', async () => {
    const Probe = mongoose.model(
      'SanitizeProbe',
      new mongoose.Schema({ email: String }, { autoCreate: false, autoIndex: false }),
    );
    await Probe.deleteMany({});
    await Probe.create({ email: 'a@example.com' });
    const input = { $ne: null } as unknown as string;
    await expect(Probe.findOne({ email: input })).rejects.toThrow(mongoose.Error.CastError);
    await Probe.collection.drop();
  });
});

describe('errors', () => {
  it('answers an unknown route with the standard error body', async () => {
    const response = await request(buildApp()).get('/api/v1/nope').expect(404);
    expect(response.body).toEqual({
      error: {
        code: 'NOT_FOUND',
        message: 'This resource does not exist.',
        requestId: response.headers['x-request-id'],
      },
    });
  });

  it('answers invalid JSON with 400 and an oversized body with 413', async () => {
    const app = buildApp();
    const post = (body: string) =>
      request(app).post('/api/v1/nope').set('Content-Type', 'application/json').send(body);

    expect(errorOf(await post('{"a":').expect(400)).code).toBe('MALFORMED_REQUEST');
    const large = JSON.stringify({ a: 'x'.repeat(101 * 1024) });
    expect(errorOf(await post(large).expect(413)).code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('hides unexpected errors from the client and logs them with the request ID', async () => {
    const app = express();
    app.use(requestLogger(logger));
    app.get('/boom', async () => {
      await Promise.reject(new Error('secret database detail'));
    });
    app.use(errorHandler);

    const response = await request(app).get('/boom').expect(500);
    expect(errorOf(response).code).toBe('INTERNAL_ERROR');
    expect(response.text).not.toContain('secret database detail');

    const line = logLines.find((entry) => entry.includes('Unhandled error'));
    expect(line).toContain('secret database detail');
    expect(line).toContain(errorOf(response).requestId);
  });
});

describe('security', () => {
  it('sends security headers and forbids caching', async () => {
    const { headers } = await request(buildApp()).get('/api/v1/health/live');
    expect(headers['content-security-policy']).toBe("default-src 'none';frame-ancestors 'none'");
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['strict-transport-security']).toBeDefined();
    expect(headers['cache-control']).toBe('private, no-store');
    expect(headers['x-powered-by']).toBeUndefined();
  });

  it('allows only the configured origins', async () => {
    const app = buildApp();
    const allowed = await request(app)
      .get('/api/v1/health/live')
      .set('Origin', 'http://localhost:5173');
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(allowed.headers['access-control-allow-credentials']).toBe('true');

    const refused = await request(app)
      .get('/api/v1/health/live')
      .set('Origin', 'https://evil.example');
    expect(refused.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('does not log credentials, query strings or a request ID sent by the client', async () => {
    const response = await request(buildApp())
      .get('/api/v1/nope?email=private@example.com')
      .set('Authorization', 'Bearer top-secret')
      .set('X-Request-Id', 'forged');
    logger.info({ user: { password: 'hunter2' } }, 'redaction check');

    const logs = logLines.join('');
    expect(logs).toContain('"path":"/api/v1/nope"');
    expect(logs).not.toMatch(/top-secret|private@example\.com|hunter2|forged/);
    expect(response.headers['x-request-id']).toMatch(/^req_/);
  });
});

describe('rate limit', () => {
  function limitedApp(store: Redis, whenRedisIsDown?: 'memory') {
    const app = express();
    app.use(requestLogger(logger));
    app.use(
      createRateLimit({
        redis: store,
        logger,
        name: 'test',
        windowMs: 60_000,
        limit: 2,
        whenRedisIsDown,
      }),
    );
    app.get('/', (_req, res) => void res.json({ data: null }));
    app.use(errorHandler);
    return app;
  }

  it('answers 429 with Retry-After once the limit is passed', async () => {
    const app = limitedApp(redis);
    await request(app).get('/').expect(200);
    await request(app).get('/').expect(200);
    const response = await request(app).get('/').expect(429);
    expect(errorOf(response).code).toBe('RATE_LIMITED');
    expect(Number(response.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('counts in memory when Redis goes down, if the route asks for it', async () => {
    const store = await connectRedis(env.REDIS_URL, logger);
    const app = limitedApp(store, 'memory');
    store.disconnect();
    await request(app).get('/').expect(200);
    await request(app).get('/').expect(200);
    await request(app).get('/').expect(429);
  });

  it('keeps serving requests when Redis goes down', async () => {
    const store = await connectRedis(env.REDIS_URL, logger);
    const app = limitedApp(store);
    await request(app).get('/').expect(200);
    store.disconnect();
    for (let i = 0; i < 4; i += 1) await request(app).get('/').expect(200);
    expect(logLines.join('')).toContain('allowing request without rate-limiting');
  });
});
