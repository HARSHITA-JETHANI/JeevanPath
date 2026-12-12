// The only error type services and controllers should throw for expected failures.
// errorHandler turns it into: { success: false, error: { code, message, details? } }.

export class ApiError extends Error {
  /**
   * @param {number} statusCode HTTP status, e.g. 400, 404, 409
   * @param {string} code       machine-readable code, e.g. 'VALIDATION_ERROR'
   * @param {string} message    human-readable explanation
   * @param {Array<{field?: string, message: string}>|object} [details]
   */
  constructor(statusCode, code, message, details) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}

export default ApiError;
