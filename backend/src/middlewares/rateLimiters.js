import rateLimit, { ipKeyGenerator } from 'express-rate-limit';

const isProd = () => process.env.NODE_ENV === 'production';

const message = (text) => ({ statusCode: 429, success: false, message: text });

/** Per-user key when logged in (so one user can't drain the shared free quota), else per-IP. */
const userOrIpKey = (req) => (req.user?.id ? `user:${req.user.id}` : ipKeyGenerator(req.ip));

/** Every battle / turn spends two model calls. Must run after verifyJWT. */
export const generationLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: () => (isProd() ? 60 : 1000),
  keyGenerator: userOrIpKey,
  standardHeaders: true,
  legacyHeaders: false,
  message: message('Battle limit reached for this hour. Free model quota is shared, please try again later.'),
});

/** Judge and recommender calls. */
export const llmToolLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: () => (isProd() ? 20 : 500),
  keyGenerator: userOrIpKey,
  standardHeaders: true,
  legacyHeaders: false,
  message: message('Too many AI requests, please try again in a few minutes.'),
});

/** A full benchmark run spends dozens of calls. */
export const benchmarkLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: () => (isProd() ? 2 : 50),
  keyGenerator: userOrIpKey,
  standardHeaders: true,
  legacyHeaders: false,
  message: message('Benchmark can only be run twice per hour.'),
});
