const request = require('supertest');
const app = require('../app');
const db = require('../db');
const { ExecutionQueue, QueueSaturatedError, executionQueue } = require('../services/executionQueue');

jest.mock('../db', () => ({
  query: jest.fn(),
  pool: { end: jest.fn() },
}));

describe('Execution Queue & Health Telemetry', () => {
  afterEach(() => {
    executionQueue.reset();
    jest.clearAllMocks();
  });

  afterAll(async () => {
    executionQueue.reset();
    await require('../db/redis').closeRedis();
  });

  it('should enforce maxConcurrency and compute rolling latency percentiles', async () => {
    const q = new ExecutionQueue({
      maxConcurrency: 2,
      maxQueueSize: 10,
      maxRetries: 0,
      retryBaseDelayMs: 5,
    });

    let currentActive = 0;
    let peakActive = 0;

    const tasks = Array.from({ length: 5 }, (_, idx) =>
      q.enqueue(idx % 2 === 0 ? 'run' : 'submit', async () => {
        currentActive++;
        peakActive = Math.max(peakActive, currentActive);
        await new Promise((r) => setTimeout(r, 20));
        currentActive--;
        return `ok-${idx}`;
      })
    );

    // Immediately 2 active and 3 queued
    const midMetrics = q.getMetrics();
    expect(midMetrics.activeJobs).toBe(2);
    expect(midMetrics.queuedJobs).toBe(3);

    const results = await Promise.all(tasks);
    expect(results).toEqual(['ok-0', 'ok-1', 'ok-2', 'ok-3', 'ok-4']);
    expect(peakActive).toBeLessThanOrEqual(2);

    const endMetrics = q.getMetrics();
    expect(endMetrics.totalRuns).toBe(3);
    expect(endMetrics.totalSubmits).toBe(2);
    expect(endMetrics.activeJobs).toBe(0);
    expect(endMetrics.queuedJobs).toBe(0);
    expect(endMetrics.p50LatencyMs).toBeGreaterThanOrEqual(10);
    expect(endMetrics.p95LatencyMs).toBeGreaterThanOrEqual(endMetrics.p50LatencyMs);
    q.reset();
  });

  it('should reject with QueueSaturatedError (503) when queue reaches maxQueueSize', async () => {
    const q = new ExecutionQueue({
      maxConcurrency: 1,
      maxQueueSize: 1,
      maxRetries: 0,
    });

    let releaseFirst;
    const firstGate = new Promise((resolve) => {
      releaseFirst = resolve;
    });

    const p1 = q.enqueue('run', () => firstGate); // occupies active slot (1)
    const p2 = q.enqueue('run', async () => 'second'); // occupies queue slot (1)
    const p3 = q.enqueue('run', async () => 'overflow'); // should fail with 503

    await expect(p3).rejects.toBeInstanceOf(QueueSaturatedError);
    await expect(p3).rejects.toMatchObject({ status: 503, retryAfterSeconds: 5 });

    releaseFirst('first');
    expect(await p1).toBe('first');
    expect(await p2).toBe('second');
    q.reset();
  });

  it('should retry transient 5xx/429/network errors with backoff and NOT retry 4xx errors', async () => {
    const q = new ExecutionQueue({
      maxConcurrency: 2,
      maxQueueSize: 5,
      maxRetries: 2,
      retryBaseDelayMs: 5,
    });

    // 1. Transient 503 succeeds on 3rd attempt (2 retries)
    let transientAttempts = 0;
    const recovered = await q.enqueue('run', async () => {
      transientAttempts++;
      if (transientAttempts < 3) {
        const err = new Error('Judge0 API error: Service Unavailable');
        err.status = 503;
        throw err;
      }
      return 'recovered-token';
    });
    expect(recovered).toBe('recovered-token');
    expect(transientAttempts).toBe(3);
    expect(q.getMetrics().retryCount).toBe(2);
    expect(q.getMetrics().failureCount).toBe(0);

    // 2. Non-transient 400 error should NOT retry
    let clientAttempts = 0;
    await expect(
      q.enqueue('submit', async () => {
        clientAttempts++;
        const err = new Error('Judge0 API error: Bad Request');
        err.status = 400;
        throw err;
      })
    ).rejects.toThrow('Bad Request');
    expect(clientAttempts).toBe(1);
    expect(q.getMetrics().retryCount).toBe(2);
    expect(q.getMetrics().failureCount).toBe(1);
    q.reset();
  });

  it('should expose sanitized metrics.execution on GET /api/health', async () => {
    db.query.mockResolvedValueOnce({ rowCount: 1, rows: [{ '?column?': 1 }] });

    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.metrics).toBeDefined();
    expect(res.body.metrics.execution).toEqual(
      expect.objectContaining({
        totalRuns: expect.any(Number),
        totalSubmits: expect.any(Number),
        activeJobs: expect.any(Number),
        queuedJobs: expect.any(Number),
        maxConcurrency: expect.any(Number),
        maxQueueSize: expect.any(Number),
        retryCount: expect.any(Number),
        failureCount: expect.any(Number),
        p50LatencyMs: expect.any(Number),
        p95LatencyMs: expect.any(Number),
      })
    );
  });

  it('should return 200 alive on GET /api/live with zero DB calls', async () => {
    const res = await request(app).get('/api/live');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('alive');
    expect(res.body.timestamp).toBeDefined();
    expect(db.query).not.toHaveBeenCalled();
  });

  it('should return 503 degraded on GET /api/health when PostgreSQL fails', async () => {
    db.query.mockRejectedValueOnce(new Error('connection terminated'));

    const res = await request(app).get('/api/health');
    expect(res.status).toBe(503);
    expect(res.body.status).toBe('degraded');
    expect(res.body.postgres).toMatch(/error: connection terminated/i);
    expect(res.body.metrics?.execution).toBeDefined();
  });
});
