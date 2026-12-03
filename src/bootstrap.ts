import { RequestMethod, ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { AllExceptionsFilter } from './common/http-exception.filter';
import { requestId } from './common/request-id';

export interface AppOptions {
  trustProxy: number;
  /**
   * exact origins allowed to call the API from a browser;
   * empty array = CORS disabled; true = allow any origin (reflects the caller's Origin)
   */
  corsOrigins: string[] | boolean;
}

export const parseOrigins = (raw: string | undefined): string[] =>
  (raw ?? '').split(',').map((s) => s.trim().replace(/\/$/, '')).filter(Boolean);

/** Shared by main.ts and the wiring tests, so tests exercise the same security/validation setup as production. */
export function configureApp(app: NestExpressApplication, opts: AppOptions): void {
  // Behind a reverse proxy, req.ip (rate limiting, session records) is only right if told how many hops to trust.
  app.set('trust proxy', opts.trustProxy);
  app.use(requestId);
  app.use(helmet());
  app.useBodyParser('json', { limit: '100kb' });
  app.useBodyParser('urlencoded', { extended: false, limit: '10kb' });

  const corsEnabled = opts.corsOrigins === true || (Array.isArray(opts.corsOrigins) && opts.corsOrigins.length > 0);
  if (corsEnabled) {
    app.enableCors({
      origin: opts.corsOrigins,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Authorization', 'Content-Type', 'X-Request-Id'],
      exposedHeaders: ['X-Request-Id'],
      maxAge: 600,
    });
  }

  app.setGlobalPrefix('api/v1', { exclude: [{ path: '/', method: RequestMethod.GET }] });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.useGlobalFilters(new AllExceptionsFilter());
}