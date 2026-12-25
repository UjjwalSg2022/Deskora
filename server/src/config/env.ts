import { z } from 'zod';

const isOrigin = (value: string) => URL.canParse(value) && new URL(value).origin === value;

const originList = z
  .string()
  .transform((value) =>
    value
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
  )
  .pipe(
    z
      .array(
        // An origin is scheme, host and port only. A trailing slash or a path
        // would never match the browser's Origin header.
        z.string().refine(isOrigin, {
          message: 'Each entry must look like https://app.example.com, without a trailing slash.',
        }),
      )
      .min(1),
  );

const DEV_SECRET_PREFIX = 'dev-only';
const CLOUDINARY = [
  'CLOUDINARY_CLOUD_NAME',
  'CLOUDINARY_API_KEY',
  'CLOUDINARY_API_SECRET',
] as const;

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    ALLOWED_ORIGINS: originList,
    MONGODB_URI: z
      .string()
      .regex(/^mongodb(\+srv)?:\/\//, 'Must start with mongodb:// or mongodb+srv://'),
    REDIS_URL: z.string().regex(/^rediss?:\/\//, 'Must start with redis:// or rediss://'),
    APP_URL: z
      .string()
      .refine(isOrigin, 'Must look like https://app.example.com, no trailing slash.'),
    JWT_STAFF_SECRET: z.string().min(32, 'Must have at least 32 characters'),
    JWT_PORTAL_SECRET: z.string().min(32, 'Must have at least 32 characters'),
    SMTP_HOST: z.string().min(1),
    SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
    SMTP_USER: z.string().optional(),
    SMTP_PASS: z.string().optional(),
    MAIL_FROM: z.string().min(3),
    CLOUDINARY_CLOUD_NAME: z.string().optional(),
    CLOUDINARY_API_KEY: z.string().optional(),
    CLOUDINARY_API_SECRET: z.string().optional(),
    // Where files are kept without Cloudinary. The API and the worker must share it.
    FILES_DIR: z.string().min(1).default('.files'),
    // z.coerce would read the text "false" as true.
    RUN_WORKER_IN_API: z
      .enum(['true', 'false'])
      .default('true')
      .transform((value) => value === 'true'),
  })
  .refine((env) => Boolean(env.SMTP_USER) === Boolean(env.SMTP_PASS), {
    path: ['SMTP_PASS'],
    message: 'Set SMTP_USER and SMTP_PASS together, or neither',
  })
  .refine((env) => env.JWT_STAFF_SECRET !== env.JWT_PORTAL_SECRET, {
    path: ['JWT_PORTAL_SECRET'],
    message: 'Must differ from JWT_STAFF_SECRET, so a customer token can never pass as staff',
  })
  .superRefine((env, context) => {
    const missing = CLOUDINARY.filter((name) => !env[name]);
    const isProduction = env.NODE_ENV === 'production';
    if (missing.length > 0 && (isProduction || missing.length < CLOUDINARY.length)) {
      const message = 'Set all three Cloudinary variables. Production cannot do without them';
      for (const name of missing) context.addIssue({ code: 'custom', path: [name], message });
    }
    if (!isProduction) return;
    for (const name of ['JWT_STAFF_SECRET', 'JWT_PORTAL_SECRET'] as const) {
      if (!env[name].startsWith(DEV_SECRET_PREFIX)) continue;
      const message = 'The example secret cannot be used in production';
      context.addIssue({ code: 'custom', path: [name], message });
    }
  });

export type Env = z.infer<typeof envSchema>;

/** Reports variable names and rules only, never values, because values may be secret. */
export function parseEnv(source: NodeJS.ProcessEnv): Env {
  const result = envSchema.safeParse(source);
  if (result.success) return result.data;

  const problems = result.error.issues.map(
    (issue) => `  - ${issue.path.join('.')}: ${issue.message}`,
  );
  throw new Error(`Invalid environment variables:\n${problems.join('\n')}`);
}
