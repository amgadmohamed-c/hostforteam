import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { Request, Response } from 'express';
import { DomainError } from '../domain/errors';

/** Prisma: write conflict / deadlock / serialization failure. Duck-typed so this file never needs the generated client. */
export const isTransientConflict = (e: unknown): boolean => typeof e === 'object' && e !== null && (e as { code?: unknown }).code === 'P2034';

/** One consistent error envelope: { error: { code, message, details?, requestId? } }. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly log = new Logger('Exceptions');

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const res = http.getResponse<Response>();
    const requestId = (http.getRequest<Request & { id?: string }>()).id;
    if (exception instanceof DomainError) {
      res.status(exception.httpStatus).json({ error: { code: exception.code, message: exception.message, details: exception.details, requestId } });
      return;
    }
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      const message = typeof body === 'string' ? body : ((body as { message?: unknown }).message ?? exception.message);
      res.status(status).json({ error: { code: HttpStatus[status] ?? 'HTTP_ERROR', message, requestId } });
      return;
    }
    // Two transactions collided and the DB picked a loser: the request is safe to retry, so say 409, not 500.
    if (isTransientConflict(exception)) {
      this.log.warn(`[${requestId}] transient DB conflict (P2034)`);
      res.status(409).json({ error: { code: 'CONCURRENT_UPDATE', message: 'Another request changed this at the same time; please retry', requestId } });
      return;
    }
    // Body-parser errors (too large / malformed JSON) carry a status; do not report them as 500s.
    const status = (exception as { status?: unknown } | null)?.status;
    if (typeof status === 'number' && status >= 400 && status < 500) {
      const type = (exception as { type?: string }).type;
      res.status(status).json({ error: { code: type === 'entity.too.large' ? 'PAYLOAD_TOO_LARGE' : 'BAD_REQUEST', message: type === 'entity.too.large' ? 'Request body too large' : 'Malformed request', requestId } });
      return;
    }
    this.log.error(`[${requestId}] ${exception instanceof Error ? exception.stack : String(exception)}`);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Unexpected error', requestId } });
  }
}
