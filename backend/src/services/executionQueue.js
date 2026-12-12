const config = require('../config');

class QueueSaturatedError extends Error {
  constructor(message = 'Execution queue is busy. Please try again shortly.', retryAfterSeconds = 5) {
    super(message);
    this.name = 'QueueSaturatedError';
    this.status = 503;
    this.statusCode = 503;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

const TRANSIENT_NETWORK_CODES = new Set([
  'ECONNRESET',
  'ECONNREFUSED',
  'ETIMEDOUT',
  'EAI_AGAIN',
  'ENOTFOUND',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT',
]);

const isTransientError = (err) => {
  if (!err) return false;
  if (typeof err.status === 'number') {
    if (err.status === 429 || err.status >= 500) return true;
    if (err.status >= 400 && err.status < 500) return false;
  }
  if (typeof err.isTransient === 'boolean') {
    return err.isTransient;
  }
  const code = err.code || err.cause?.code;
  if (code && TRANSIENT_NETWORK_CODES.has(code)) {
    return true;
  }
  if (err.name === 'FetchError' || (err.name === 'TypeError' && /fetch/i.test(err.message || ''))) {
    return true;
  }
  if (/network|fetch failed|timed out|ECONNRESET|ECONNREFUSED|ETIMEDOUT/i.test(err.message || '')) {
    return true;
  }
  return false;
};

const computePercentile = (sortedArr, percentile) => {
  if (!sortedArr.length) return 0;
  const idx = Math.ceil((percentile / 100) * sortedArr.length) - 1;
  const boundedIdx = Math.max(0, Math.min(sortedArr.length - 1, idx));
  return Math.round(sortedArr[boundedIdx]);
};

class ExecutionQueue {
  constructor(options = {}) {
    this.maxConcurrency = Math.max(1, options.maxConcurrency ?? config.executionQueue?.maxConcurrency ?? 4);
    this.maxQueueSize = Math.max(1, options.maxQueueSize ?? config.executionQueue?.maxQueueSize ?? 25);
    this.maxRetries = Math.max(0, options.maxRetries ?? config.executionQueue?.maxRetries ?? 2);
    this.retryBaseDelayMs = Math.max(1, options.retryBaseDelayMs ?? config.executionQueue?.retryBaseDelayMs ?? 250);
    this.maxLatencySamples = options.maxLatencySamples ?? 200;

    this.queue = [];
    this.activeJobs = 0;
    this.totalRuns = 0;
    this.totalSubmits = 0;
    this.retryCount = 0;
    this.failureCount = 0;
    this.latenciesMs = [];
    this.pendingTimers = new Set();
  }

  isSaturated() {
    return this.activeJobs >= this.maxConcurrency && this.queue.length >= this.maxQueueSize;
  }

  _recordLatency(durationMs) {
    this.latenciesMs.push(Math.max(0, durationMs));
    if (this.latenciesMs.length > this.maxLatencySamples) {
      this.latenciesMs.shift();
    }
  }

  _sleep(ms) {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pendingTimers.delete(timer);
        resolve();
      }, ms);
      if (typeof timer.unref === 'function') {
        timer.unref();
      }
      this.pendingTimers.add(timer);
    });
  }

  async _executeWithRetry(taskFn) {
    let attempt = 0;
    while (true) {
      try {
        return await taskFn();
      } catch (err) {
        if (attempt < this.maxRetries && isTransientError(err)) {
          attempt++;
          this.retryCount++;
          const delayMs = this.retryBaseDelayMs * Math.pow(2, attempt - 1);
          await this._sleep(delayMs);
          continue;
        }
        throw err;
      }
    }
  }

  _drain() {
    while (this.activeJobs < this.maxConcurrency && this.queue.length > 0) {
      const item = this.queue.shift();
      this.activeJobs++;
      const startedAt = Date.now();

      Promise.resolve()
        .then(() => this._executeWithRetry(item.taskFn))
        .then(
          (result) => {
            this._recordLatency(Date.now() - startedAt);
            this.activeJobs = Math.max(0, this.activeJobs - 1);
            this._drain();
            item.resolve(result);
          },
          (err) => {
            this.failureCount++;
            this._recordLatency(Date.now() - startedAt);
            this.activeJobs = Math.max(0, this.activeJobs - 1);
            this._drain();
            item.reject(err);
          }
        );
    }
  }

  enqueue(type, taskFn) {
    if (this.isSaturated()) {
      return Promise.reject(new QueueSaturatedError());
    }

    if (type === 'submit') {
      this.totalSubmits++;
    } else {
      this.totalRuns++;
    }

    return new Promise((resolve, reject) => {
      this.queue.push({ type, taskFn, resolve, reject });
      this._drain();
    });
  }

  getMetrics() {
    const sorted = [...this.latenciesMs].sort((a, b) => a - b);
    return {
      totalRuns: this.totalRuns,
      totalSubmits: this.totalSubmits,
      activeJobs: this.activeJobs,
      queuedJobs: this.queue.length,
      maxConcurrency: this.maxConcurrency,
      maxQueueSize: this.maxQueueSize,
      retryCount: this.retryCount,
      failureCount: this.failureCount,
      p50LatencyMs: computePercentile(sorted, 50),
      p95LatencyMs: computePercentile(sorted, 95),
    };
  }

  reset() {
    for (const timer of this.pendingTimers) {
      clearTimeout(timer);
    }
    this.pendingTimers.clear();
    this.queue = [];
    this.activeJobs = 0;
    this.totalRuns = 0;
    this.totalSubmits = 0;
    this.retryCount = 0;
    this.failureCount = 0;
    this.latenciesMs = [];
  }
}

const executionQueue = new ExecutionQueue();

module.exports = {
  ExecutionQueue,
  QueueSaturatedError,
  isTransientError,
  executionQueue,
};
