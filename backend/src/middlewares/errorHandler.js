import { ApiError } from '../utils/ApiError.js';
import { ProviderError, publicMessage } from '../services/providers/providerError.js';

export const errorHandler = (err, req, res, next) => {
  let error = err;

  // Normalize error to ApiError if it is not already
  if (!(error instanceof ApiError)) {
    const statusCode = error.statusCode || error.status || 500;
    // Unexpected 5xx errors (e.g. a Prisma error) can contain queries and internals: log them,
    // and outside development send a generic message. 4xx errors such as body-parser's
    // "invalid JSON" or "payload too large" are meant for the client and are kept.
    const hide = statusCode >= 500 && process.env.NODE_ENV !== "development";
    if (statusCode >= 500) console.error('[error]', error.message);
    const message = hide ? "Internal Server Error" : (error.message || "Internal Server Error");
    error = new ApiError(statusCode, message, err.errors || [], err.stack);
  }

  if (error instanceof ProviderError) {
    console.error(`[provider] ${error.kind}: ${error.message}`);
  }

  const response = {
    statusCode: error.statusCode,
    success: error.success,
    message: error instanceof ProviderError ? publicMessage(error) : error.message,
    ...(error instanceof ProviderError ? { kind: error.kind, retryAfterSeconds: error.retryAfterMs ? Math.ceil(error.retryAfterMs / 1000) : null } : {}),
    errors: error instanceof ProviderError ? [] : error.errors,
    ...(process.env.NODE_ENV === "development" ? { stack: error.stack } : {})
  };

  res.status(error.statusCode).json(response);
};
