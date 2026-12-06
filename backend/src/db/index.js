const { Pool } = require('pg');
const config = require('../config');

const poolConfig = {
  connectionString: config.databaseUrl,
};

if (config.databaseSsl) {
  poolConfig.ssl = {
    rejectUnauthorized: config.databaseSslRejectUnauthorized,
  };
  if (config.databaseCaCert) {
    poolConfig.ssl.ca = config.databaseCaCert;
  }
}

const pool = new Pool(poolConfig);

const origEnd = pool.end.bind(pool);
pool.end = async function (...args) {
  try {
    const { stopAllPolling } = require('../services/judge0PollingService');
    stopAllPolling();
  } catch (_) {}
  return origEnd(...args);
};

pool.on('error', (err, client) => {
  console.error('Unexpected error on idle PostgreSQL client', err);
  process.exit(-1);
});

module.exports = {
  query: (text, params) => pool.query(text, params),
  pool,
};
