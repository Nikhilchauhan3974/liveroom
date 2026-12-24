/**
 * AppError: the single "expected" error type.
 *
 * Expected errors (bad input, not found, permission denied, ...) throw
 * AppError with an HTTP status. Unexpected errors (DB timeouts, bugs)
 * fall through to the generic 500 handler. This split is what makes
 * error responses useful to the client without leaking internals.
 */
export class AppError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number = 500,
    public readonly details?: unknown
  ) {
    super(message);
    Error.captureStackTrace(this, AppError);
  }

  static badRequest(message: string, details?: unknown) {
    return new AppError(message, 400, details);
  }
  static unauthorized(message = 'Authentication required') {
    return new AppError(message, 401);
  }
  static forbidden(message = 'You do not have permission to do that') {
    return new AppError(message, 403);
  }
  static notFound(message = 'Resource not found') {
    return new AppError(message, 404);
  }
  static conflict(message: string) {
    return new AppError(message, 409);
  }
  static tooManyRequests(message = 'Too many requests') {
    return new AppError(message, 429);
  }
}
