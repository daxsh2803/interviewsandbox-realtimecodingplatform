const db = require('../db');
const { captureCodeSnapshot } = require('../services/playbackSnapshotService');
const { createYjsManager } = require('../yjsManager');

jest.mock('../db', () => ({
  query: jest.fn(),
}));

jest.mock('../db/redis', () => ({
  redisClient: { isOpen: false, isReady: false },
  yjsSubClient: null,
  closeRedis: jest.fn().mockResolvedValue(),
}));

jest.mock('../socket', () => ({
  getSocketIo: jest.fn(() => null),
}));

describe('Playback Snapshot Service & Yjs Throttled Capture', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('captures milestone RUN snapshot when interview is IN_PROGRESS', async () => {
    db.query
      .mockResolvedValueOnce({ rows: [{ status: 'IN_PROGRESS' }] })
      .mockResolvedValueOnce({
        rows: [{
          id: 'snap-1',
          interview_id: 'int-1',
          problem_id: 'prob-1',
          language: 'python',
          trigger_type: 'RUN',
          metadata: { executionId: 'ex-1' },
        }],
      });

    const result = await captureCodeSnapshot({
      interviewId: 'int-1',
      problemId: 'prob-1',
      code: 'print(42)',
      language: 'python',
      triggerType: 'RUN',
      metadata: { executionId: 'ex-1' },
    });

    expect(result.captured).toBe(true);
    expect(result.snapshot.trigger_type).toBe('RUN');
    expect(db.query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO interview_code_snapshots'),
      ['int-1', 'prob-1', 'print(42)', 'python', 'RUN', JSON.stringify({ executionId: 'ex-1' })]
    );
  });

  it('skips capture when interview is not IN_PROGRESS (unless allowWhenNotLive)', async () => {
    db.query.mockResolvedValueOnce({ rows: [{ status: 'SCHEDULED' }] });

    const skipped = await captureCodeSnapshot({
      interviewId: 'int-1',
      problemId: 'prob-1',
      code: 'print(1)',
      language: 'python',
      triggerType: 'RUN',
    });
    expect(skipped).toEqual({ captured: false, reason: 'not_live' });

    db.query.mockResolvedValueOnce({
      rows: [{ id: 'snap-final', trigger_type: 'FINAL' }],
    });
    const finalSnap = await captureCodeSnapshot({
      interviewId: 'int-1',
      problemId: 'prob-1',
      code: 'print(1)',
      language: 'python',
      triggerType: 'FINAL',
      allowWhenNotLive: true,
    });
    expect(finalSnap.captured).toBe(true);
  });

  it('deduplicates consecutive identical (code, language) snapshots for INTERVAL trigger', async () => {
    db.query
      .mockResolvedValueOnce({ rows: [{ status: 'IN_PROGRESS' }] })
      .mockResolvedValueOnce({ rows: [{ code: 'const x = 1;', language: 'javascript' }] });

    const result = await captureCodeSnapshot({
      interviewId: 'int-1',
      problemId: 'prob-1',
      code: 'const x = 1;',
      language: 'javascript',
      triggerType: 'INTERVAL',
    });

    expect(result).toEqual({ captured: false, reason: 'duplicate' });
    expect(db.query).toHaveBeenCalledTimes(2);
  });

  it('throttles Yjs edit snapshots to at most once per interval and cleans timers on destroy()', async () => {
    jest.useFakeTimers();
    const manager = createYjsManager({
      redisClient: null,
      subClient: null,
      snapshotIntervalMs: 10000,
    });

    db.query.mockImplementation((queryStr) => {
      if (queryStr.includes('SELECT language FROM interview_problems')) {
        return Promise.resolve({ rows: [{ language: 'javascript' }] });
      }
      if (queryStr.includes('SELECT status FROM interviews')) {
        return Promise.resolve({ rows: [{ status: 'IN_PROGRESS' }] });
      }
      if (queryStr.includes('SELECT code, language')) {
        return Promise.resolve({ rows: [] });
      }
      if (queryStr.includes('INSERT INTO interview_code_snapshots')) {
        return Promise.resolve({ rows: [{ id: 'snap-int', trigger_type: 'INTERVAL' }] });
      }
      return Promise.resolve({ rows: [] });
    });

    try {
      const doc = manager.getDoc('int-throttle', 'prob-1');
      doc.getText('sourceCode').insert(0, 'const a = 1;');
      manager.scheduleIntervalSnapshot('int-throttle', 'prob-1', doc);
      doc.getText('sourceCode').insert(12, '\nconst b = 2;');
      manager.scheduleIntervalSnapshot('int-throttle', 'prob-1', doc);

      expect(manager.pendingSnapshotTimers.size).toBe(1);

      jest.advanceTimersByTime(10000);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();

      const insertCalls = db.query.mock.calls.filter(
        ([sql]) => typeof sql === 'string' && sql.includes('INSERT INTO interview_code_snapshots')
      );
      expect(insertCalls).toHaveLength(1);
      expect(insertCalls[0][1][2]).toBe('const a = 1;\nconst b = 2;');

      // Destroy cancels any future pending timers cleanly
      doc.getText('sourceCode').insert(0, '// edit 3\n');
      manager.scheduleIntervalSnapshot('int-throttle', 'prob-1', doc);
      expect(manager.pendingSnapshotTimers.size).toBe(1);
      await manager.destroy();
      expect(manager.pendingSnapshotTimers.size).toBe(0);
    } finally {
      jest.useRealTimers();
    }
  });
});

afterAll(async () => {
  await require('../yjsManager').closeYjsSync();
});
