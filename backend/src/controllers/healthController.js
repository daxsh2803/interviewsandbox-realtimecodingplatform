const db = require('../db');
const { redisClient } = require('../db/redis');
const { executionQueue } = require('../services/executionQueue');

const checkLiveness = (req, res) => {
  res.status(200).json({
    status: 'alive',
    timestamp: new Date().toISOString(),
  });
};

const checkHealth = async (req, res) => {
  let dbStatus = 'disconnected';
  let redisStatus = 'disconnected';
  let dbHealthy = false;

  try {
    const dbRes = await db.query('SELECT 1');
    if (dbRes.rowCount === 1) {
      dbStatus = 'connected';
      dbHealthy = true;
    }
  } catch (err) {
    dbStatus = `error: ${err.message}`;
  }

  try {
    const redisPing = await redisClient.ping();
    if (redisPing === 'PONG') redisStatus = 'connected';
  } catch (err) {
    redisStatus = `error: ${err.message}`;
  }

  const httpStatus = dbHealthy ? 200 : 503;

  res.status(httpStatus).json({
    status: dbHealthy ? 'ok' : 'degraded',
    timestamp: new Date().toISOString(),
    postgres: dbStatus,
    redis: redisStatus,
    metrics: {
      execution: executionQueue.getMetrics(),
    },
  });
};

module.exports = {
  checkLiveness,
  checkHealth,
};
