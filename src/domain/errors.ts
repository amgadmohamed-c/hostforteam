/** Framework-free domain error. The HTTP filter maps `httpStatus`/`code`. */
export class DomainError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly httpStatus: number = 422,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = new.target.name;
  }
}
export class ConflictError extends DomainError {
  constructor(code: string, message: string, details?: unknown) {
    super(code, message, 409, details);
  }
}
export class UnauthorizedError extends DomainError {
  constructor(code = 'UNAUTHORIZED', message = 'Authentication required') {
    super(code, message, 401);
  }
}
export class ForbiddenError extends DomainError {
  constructor(code = 'FORBIDDEN', message = 'You do not have permission to do this') {
    super(code, message, 403);
  }
}
export class NotFoundError extends DomainError {
  constructor(code = 'NOT_FOUND', message = 'Resource not found') {
    super(code, message, 404);
  }
}
