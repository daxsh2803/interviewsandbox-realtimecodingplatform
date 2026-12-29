const { redisClient, connectPromise } = require('../db/redis');
const config = require('../config');

// Fallback in-memory rate limiter cache for IP-based limiting when Redis is unavailable or closed
const fallbackRateLimitCache = new Map();

setInterval(() => {
  const now = Date.now();
  for (const [k, record] of fallbackRateLimitCache.entries()) {
    if (now > record.resetTime) {
      fallbackRateLimitCache.delete(k);
    }
  }
}, 60000).unref();

/**
 * Factory for creating auth rate limiter middlewares.
 * Backed by Redis with atomic INCR and PEXPIRE.
 */
const createAuthRateLimiter = (options = {}) => {
  const getClient = () => {
    if (options.redisClient !== undefined) return options.redisClient;
    return redisClient;
  };

  return async function authRateLimiter(req, res, next) {
    const windowMs = options.windowMs || config.authRateLimit.windowMs || 15 * 60 * 1000;
    const maxRequests = options.max || config.authRateLimit.max || 10;
    const keyPrefix = options.keyPrefix || 'ratelimit:auth:';

    // Express 'trust proxy' setup correctly populates req.ip.
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const key = `${keyPrefix}${ip}`;

    try {
      const client = getClient();

      // If default Redis client is connecting, give it a moment to finish connecting
      if (client === redisClient && !client.isOpen && typeof connectPromise !== 'undefined') {
        let timeoutId;
        try {
          const timeoutPromise = new Promise((_, reject) => {
            timeoutId = setTimeout(() => reject(new Error('timeout')), 500);
          });
          await Promise.race([connectPromise, timeoutPromise]);
        } catch (e) {
        } finally {
          if (timeoutId) {
            clearTimeout(timeoutId);
          }
        }
      }

      if (client && client.isOpen && client.isReady) {
        const currentCount = await client.incr(key);
        let ttlMs;

        if (currentCount === 1) {
          await client.pExpire(key, windowMs);
          ttlMs = windowMs;
        } else {
          const pttl = await client.pTTL(key);
          if (pttl < 0) {
            await client.pExpire(key, windowMs);
            ttlMs = windowMs;
          } else {
            ttlMs = pttl;
          }
        }

        const resetSeconds = Math.ceil(ttlMs / 1000);

        if (typeof res.set === 'function') {
          res.set('RateLimit-Limit', String(maxRequests));
          res.set('RateLimit-Remaining', String(Math.max(0, maxRequests - currentCount)));
          res.set('RateLimit-Reset', String(resetSeconds));
        }

        if (currentCount > maxRequests) {
          if (typeof res.set === 'function') {
            res.set('Retry-After', String(resetSeconds));
          }
          return res.status(429).json({
            error: 'Too many authentication attempts. Please try again later.'
          });
        }

        return next();
      }
    } catch (error) {
      console.error('Redis auth rate limiter error:', error);
      // Fall through to in-memory fallback on Redis error
    }

    // Fallback in-memory rate limiter if Redis is unavailable or closed
    const now = Date.now();
    let record = fallbackRateLimitCache.get(key);
    if (!record || now > record.resetTime) {
      record = { count: 1, resetTime: now + windowMs };
      fallbackRateLimitCache.set(key, record);
    } else {
      record.count++;
    }

    const resetSeconds = Math.ceil(Math.max(0, record.resetTime - now) / 1000);

    if (typeof res.set === 'function') {
      res.set('RateLimit-Limit', String(maxRequests));
      res.set('RateLimit-Remaining', String(Math.max(0, maxRequests - record.count)));
      res.set('RateLimit-Reset', String(resetSeconds));
    }

    if (record.count > maxRequests) {
      if (typeof res.set === 'function') {
        res.set('Retry-After', String(resetSeconds));
      }
      return res.status(429).json({
        error: 'Too many authentication attempts. Please try again later.'
      });
    }

    return next();
  };
};

const authRateLimiter = createAuthRateLimiter();

// Distributed per-user execution rate limiter using Redis with atomic INCR + PEXPIRE
// and automatic in-memory fallback when Redis is closed/unavailable.
const createExecutionRateLimiter = (options = {}) => {
  const keyPrefix = options.keyPrefix || 'ratelimit:execute:';
  const getClient = () => {
    if (options.redisClient !== undefined) return options.redisClient;
    return redisClient;
  };
  const getWindowMs = () => {
    if (typeof options.getWindowMs === 'function') return options.getWindowMs();
    return options.windowMs || config.executionRateLimit.windowMs || 60000;
  };
  const getMaxRequests = () => {
    if (typeof options.getMax === 'function') return options.getMax();
    return options.max || config.executionRateLimit.max || 15;
  };

  return async function executionLimiterMiddleware(req, res, next) {
    if (
      process.env.NODE_ENV === 'test' &&
      options.bypassInTest &&
      process.env.ENABLE_EXEC_RATE_LIMIT_IN_TEST !== 'true'
    ) {
      return next();
    }

    const userId = req.user?.userId || req.ip || 'anonymous';
    const windowMs = getWindowMs();
    const maxRequests = getMaxRequests();
    const key = `${keyPrefix}${userId}`;

    try {
      const client = getClient();

      if (client === redisClient && !client.isOpen && typeof connectPromise !== 'undefined') {
        let timeoutId;
        try {
          const timeoutPromise = new Promise((_, reject) => {
            timeoutId = setTimeout(() => reject(new Error('timeout')), 500);
          });
          await Promise.race([connectPromise, timeoutPromise]);
        } catch (_) {
        } finally {
          if (timeoutId) clearTimeout(timeoutId);
        }
      }

      if (client && client.isOpen && client.isReady) {
        const currentCount = await client.incr(key);
        let ttlMs;

        if (currentCount === 1) {
          await client.pExpire(key, windowMs);
          ttlMs = windowMs;
        } else {
          const pttl = await client.pTTL(key);
          if (pttl < 0) {
            await client.pExpire(key, windowMs);
            ttlMs = windowMs;
          } else {
            ttlMs = pttl;
          }
        }

        const resetSeconds = Math.max(1, Math.ceil(ttlMs / 1000));

        if (typeof res.set === 'function') {
          res.set('RateLimit-Limit', String(maxRequests));
          res.set('RateLimit-Remaining', String(Math.max(0, maxRequests - currentCount)));
          res.set('RateLimit-Reset', String(resetSeconds));
        }

        if (currentCount > maxRequests) {
          if (typeof res.set === 'function') {
            res.set('Retry-After', String(resetSeconds));
          }
          return res.status(429).json({
            error: `Too many code executions. Please wait ${resetSeconds}s before trying again.`,
            retryAfterSeconds: resetSeconds,
          });
        }

        return next();
      }
    } catch (error) {
      console.error('Execution rate limiter Redis error:', error);
    }

    // Automatic in-memory fallback if Redis is unavailable/closed
    const now = Date.now();
    let record = fallbackRateLimitCache.get(key);
    if (!record || now > record.resetTime) {
      record = { count: 1, resetTime: now + windowMs };
      fallbackRateLimitCache.set(key, record);
    } else {
      record.count++;
    }

    const resetSeconds = Math.max(1, Math.ceil(Math.max(0, record.resetTime - now) / 1000));

    if (typeof res.set === 'function') {
      res.set('RateLimit-Limit', String(maxRequests));
      res.set('RateLimit-Remaining', String(Math.max(0, maxRequests - record.count)));
      res.set('RateLimit-Reset', String(resetSeconds));
    }

    if (record.count > maxRequests) {
      if (typeof res.set === 'function') {
        res.set('Retry-After', String(resetSeconds));
      }
      return res.status(429).json({
        error: `Too many code executions. Please wait ${resetSeconds}s before trying again.`,
        retryAfterSeconds: resetSeconds,
      });
    }

    return next();
  };
};

const executionRateLimiter = createExecutionRateLimiter({
  keyPrefix: 'ratelimit:execute:',
  getWindowMs: () => config.executionRateLimit.windowMs,
  getMax: () => config.executionRateLimit.max,
});

const submissionRateLimiter = createExecutionRateLimiter({
  keyPrefix: 'ratelimit:submit:',
  getWindowMs: () => config.executionRateLimit.submitWindowMs,
  getMax: () => config.executionRateLimit.submitMax,
});

const aiDraftRateLimiter = createExecutionRateLimiter({
  keyPrefix: 'ratelimit:ai-draft:',
  getWindowMs: () => config.aiDraftRateLimit.windowMs,
  getMax: () => config.aiDraftRateLimit.max,
});

module.exports = {
  createAuthRateLimiter,
  authRateLimiter,
  createExecutionRateLimiter,
  executionRateLimiter,
  submissionRateLimiter,
  aiDraftRateLimiter,
  fallbackRateLimitCache
};
