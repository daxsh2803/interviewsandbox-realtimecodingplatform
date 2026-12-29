require('dotenv').config({
  path: require('path').resolve(__dirname, '../../../.env')
});

const parseTrustProxy = (value) => {
  if (value === undefined || value === null || value === '') {
    return 1;
  }
  if (value === 'true') return true;
  if (value === 'false') return false;
  const num = Number(value);
  if (!isNaN(num)) return num;
  return value;
};

const parseBooleanFlag = (value, defaultValue) => {
  if (value === undefined || value === null || value === '') {
    return defaultValue;
  }
  const normalized = String(value).trim().toLowerCase();
  if (normalized === 'true') return true;
  if (normalized === 'false') return false;
  return defaultValue;
};

const parseFrontendOrigins = (raw) => {
  const source = raw && String(raw).trim() ? String(raw) : 'http://localhost:5173';
  const origins = source
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  if (origins.length === 0) return 'http://localhost:5173';
  return origins.length === 1 ? origins[0] : origins;
};

const parseCookieOptions = (envName) => {
  const rawSameSite = (process.env.COOKIE_SAME_SITE || '').trim().toLowerCase();
  const sameSite = ['strict', 'lax', 'none'].includes(rawSameSite)
    ? rawSameSite
    : (envName === 'production' ? 'strict' : 'lax');
  const secure = envName === 'production' || sameSite === 'none';

  return {
    httpOnly: true,
    secure,
    sameSite,
  };
};

const getDatabaseUrl = () => {
  if (process.env.NODE_ENV === 'test') {
    if (process.env.TEST_DATABASE_URL) {
      return process.env.TEST_DATABASE_URL;
    }
    // Safe fallback in CI where only DATABASE_URL is configured
    if (process.env.CI) {
      return process.env.DATABASE_URL;
    }
    // Safety guard / clear warning if pointing at non-test DB locally
    const dbUrl = process.env.DATABASE_URL || '';
    if (dbUrl && !dbUrl.includes('test')) {
      console.warn(
        '⚠️  WARNING: Running tests against non-test database! Set TEST_DATABASE_URL to avoid wiping development data.'
      );
    }
    return process.env.DATABASE_URL;
  }
  return process.env.DATABASE_URL;
};

const nodeEnv = process.env.NODE_ENV || 'development';
const isProduction = nodeEnv === 'production';
const isTest = nodeEnv === 'test';

const parseIntWithDefault = (value, fallback) => {
  if (value === undefined || value === null || value === '') return fallback;
  const parsed = parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
};

module.exports = {
  port: process.env.PORT || 5000,
  databaseUrl: getDatabaseUrl(),
  testDatabaseUrl: process.env.TEST_DATABASE_URL || null,
  databaseSsl: parseBooleanFlag(process.env.DATABASE_SSL, isProduction),
  databaseSslRejectUnauthorized: parseBooleanFlag(process.env.DATABASE_SSL_REJECT_UNAUTHORIZED, true),
  databaseCaCert: process.env.DATABASE_CA_CERT
    ? process.env.DATABASE_CA_CERT.replace(/\\n/g, '\n')
    : null,
  redisUrl: process.env.REDIS_URL,
  redisRequireTls: parseBooleanFlag(process.env.REDIS_REQUIRE_TLS, isProduction),
  nodeEnv,
  jwtSecret:
    process.env.JWT_SECRET || 'fallback_secret_do_not_use_in_prod',
  trustProxy: parseTrustProxy(process.env.TRUST_PROXY),
  frontendOrigins: parseFrontendOrigins(process.env.VITE_FRONTEND_URL),
  cookieOptions: parseCookieOptions(nodeEnv),

  judge0: {
    baseUrl: process.env.JUDGE0_BASE_URL || 'http://localhost:2358',
    apiKey: process.env.JUDGE0_API_KEY,
    callbackUrl:
      process.env.JUDGE0_CALLBACK_URL ||
      'http://localhost:5000/api/executions/judge0/callback',
    callbackSecret:
      process.env.JUDGE0_CALLBACK_SECRET ||
      'fallback_judge0_webhook_secret',
    cpuTimeLimit: parseFloat(process.env.JUDGE0_CPU_TIME_LIMIT) || 2.0,
    wallTimeLimit: parseFloat(process.env.JUDGE0_WALL_TIME_LIMIT) || 5.0,
    memoryLimit:
      parseInt(process.env.JUDGE0_MEMORY_LIMIT, 10) || 128000,
    webhookPayloadLimit: process.env.JUDGE0_WEBHOOK_PAYLOAD_LIMIT || '5mb',
    polling: {
      intervalMs: parseInt(process.env.JUDGE0_POLL_INTERVAL_MS, 10) || 1000,
      maxAttempts: parseInt(process.env.JUDGE0_POLL_MAX_ATTEMPTS, 10) || 15,
    },
  },

  reconciliation: {
    enabled: process.env.RECONCILIATION_ENABLED !== 'false',
    intervalMs: parseInt(process.env.RECONCILIATION_INTERVAL_MS, 10) || 60000,
    staleThresholdMs: parseInt(process.env.RECONCILIATION_STALE_THRESHOLD_MS, 10) || 120000,
  },

  authRateLimit: {
    windowMs:
      parseInt(process.env.AUTH_RATE_LIMIT_WINDOW_MS, 10) ||
      15 * 60 * 1000,
    max: parseInt(process.env.AUTH_RATE_LIMIT_MAX, 10) || 10,
  },

  executionRateLimit: {
    windowMs: parseIntWithDefault(
      process.env.RUN_RATE_LIMIT_WINDOW_MS || process.env.EXEC_RATE_LIMIT_WINDOW_MS,
      isTest ? 10000 : 60000
    ),
    max: parseIntWithDefault(
      process.env.RUN_RATE_LIMIT_MAX || process.env.EXEC_RATE_LIMIT_MAX,
      isTest ? 5 : 15
    ),
    submitWindowMs: parseIntWithDefault(
      process.env.SUBMIT_RATE_LIMIT_WINDOW_MS || process.env.EXEC_RATE_LIMIT_WINDOW_MS,
      60000
    ),
    submitMax: parseIntWithDefault(
      process.env.SUBMIT_RATE_LIMIT_MAX,
      10
    ),
  },

  executionQueue: {
    maxConcurrency: Math.max(1, parseIntWithDefault(process.env.EXECUTION_MAX_CONCURRENCY, 4)),
    maxQueueSize: Math.max(1, parseIntWithDefault(process.env.EXECUTION_MAX_QUEUE_SIZE, 25)),
    maxRetries: Math.max(0, parseIntWithDefault(process.env.EXECUTION_MAX_RETRIES, 2)),
    retryBaseDelayMs: Math.max(1, parseIntWithDefault(process.env.EXECUTION_RETRY_BASE_DELAY_MS, 250)),
  },

  yjsUpdateRateLimit: {
    windowMs:
      parseInt(process.env.YJS_UPDATE_RATE_LIMIT_WINDOW_MS, 10) ||
      1000,
    max:
      parseInt(process.env.YJS_UPDATE_RATE_LIMIT_MAX, 10) || 60,
  },

  aiDraftRateLimit: {
    windowMs: parseIntWithDefault(process.env.AI_DRAFT_RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000),
    max: parseIntWithDefault(process.env.AI_DRAFT_RATE_LIMIT_MAX, 5),
  },

  groq: {
    apiKey: (process.env.GROQ_API_KEY || '').trim(),
    model: (process.env.GROQ_MODEL || 'openai/gpt-oss-20b').trim(),
    baseUrl: (process.env.GROQ_BASE_URL || 'https://api.groq.com/openai/v1').trim().replace(/\/+$/, ''),
    reasoningEffort: (process.env.GROQ_REASONING_EFFORT || 'low').trim(),
  },
};

if (module.exports.nodeEnv === 'production') {
  const missing = [];

  if (!process.env.DATABASE_URL) {
    missing.push('DATABASE_URL');
  }

  if (!process.env.REDIS_URL) {
    missing.push('REDIS_URL');
  } else if (module.exports.redisRequireTls && !process.env.REDIS_URL.startsWith('rediss://')) {
    missing.push('REDIS_URL (must use rediss:// in production)');
  }

  if (
    !process.env.JWT_SECRET ||
    process.env.JWT_SECRET === 'fallback_secret_do_not_use_in_prod'
  ) {
    missing.push('JWT_SECRET (must be securely set)');
  }

  // Required in production because Judge0 callbacks must be authenticated.
  if (
    !process.env.JUDGE0_CALLBACK_SECRET ||
    process.env.JUDGE0_CALLBACK_SECRET ===
      'fallback_judge0_webhook_secret'
  ) {
    missing.push('JUDGE0_CALLBACK_SECRET (must be securely set)');
  }

  if (missing.length > 0) {
    console.error(
      'CRITICAL: Missing required production environment variables:',
      missing.join(', ')
    );

    process.exit(1);
  }
}