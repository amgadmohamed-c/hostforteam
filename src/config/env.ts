import { z } from 'zod';

const DEV_PLACEHOLDER = /^dev-only-/;

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(3000),
    DATABASE_URL: z.string().min(1),
    JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be >= 32 chars'),
    JWT_REFRESH_SECRET: z.string().min(32, 'JWT_REFRESH_SECRET must be >= 32 chars'),
    ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(15 * 60),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),
    /** Where the web app lives; email links point here, e.g. https://app.example.com */
    APP_BASE_URL: z.string().url().default('https://fronthost.vercel.app'),
    /** smtp://user:pass@host:587 or smtps://... ; unset (or empty) = tokens are only logged (dev) */
    SMTP_URL: z.preprocess((v) => (v === '' ? undefined : v), z.string().url().optional()),
    MAIL_FROM: z.string().min(3).default('Fantasy El Regala <no-reply@localhost>'),
    TRUST_PROXY: z.coerce.number().int().min(0).default(0),
    /** comma-separated exact browser origins allowed by CORS, e.g. https://app.example.com ; empty = no CORS */
    CORS_ORIGINS: z.string().default('').refine((v) => v.split(',').map((x) => x.trim()).filter(Boolean).every((o) => /^https?:\/\/[^/\s]+$/.test(o.replace(/\/$/, ''))), 'CORS_ORIGINS must be comma-separated origins like https://app.example.com'),
    /** serve Swagger UI in production (off by default) */
    ENABLE_DOCS: z.enum(['true', 'false']).default('false'),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production') {
      for (const k of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET'] as const) {
        if (DEV_PLACEHOLDER.test(env[k])) {
          ctx.addIssue({ code: 'custom', path: [k], message: `${k} still has the dev placeholder value` });
        }
      }
    }
    if (env.NODE_ENV === 'production' && !env.SMTP_URL) {
      ctx.addIssue({ code: 'custom', path: ['SMTP_URL'], message: 'SMTP_URL is required in production (verification and reset emails)' });
    }
    if (env.NODE_ENV === 'production' && ['localhost', '127.0.0.1', '::1'].includes(new URL(env.APP_BASE_URL).hostname)) {
      ctx.addIssue({ code: 'custom', path: ['APP_BASE_URL'], message: 'APP_BASE_URL points at localhost in production; verification/reset email links would be unusable' });
    }
    if (env.NODE_ENV === 'production' && env.CORS_ORIGINS.split(',').some((o) => o.trim() === '*')) {
      ctx.addIssue({ code: 'custom', path: ['CORS_ORIGINS'], message: 'wildcard CORS is not allowed in production' });
    }
    if (env.JWT_ACCESS_SECRET === env.JWT_REFRESH_SECRET) {
      ctx.addIssue({ code: 'custom', path: ['JWT_REFRESH_SECRET'], message: 'access and refresh secrets must differ' });
    }
  });

export type Env = z.infer<typeof envSchema>;

/** Used by ConfigModule.forRoot({ validate }). Fails fast at boot with every problem listed. */
export function validateEnv(raw: Record<string, unknown>): Env {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment: ${msg}`);
  }
  return parsed.data;
}
