const request = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../app');
const db = require('../db');
const config = require('../config');
const { clearPendingWhiteboardTimers } = require('../controllers/whiteboardController');

jest.mock('../db', () => ({
  query: jest.fn(),
  pool: { end: jest.fn() },
}));

describe('Whiteboard API', () => {
  const interviewerToken = jwt.sign({ userId: 'int-user-1' }, config.jwtSecret);
  const candidateToken = jwt.sign({ userId: 'cand-user-1' }, config.jwtSecret);
  const interviewId = 'wb-int-1';

  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterAll(async () => {
    clearPendingWhiteboardTimers();
    await require('../db/redis').closeRedis();
  });

  it('should reject non-participants on GET whiteboard', async () => {
    db.query.mockResolvedValueOnce({ rowCount: 0, rows: [] });

    const res = await request(app)
      .get(`/api/interviews/${interviewId}/whiteboard`)
      .set('Cookie', [`auth_token=${candidateToken}`]);

    expect(res.status).toBe(403);
  });

  it('should return default empty whiteboard when none persisted yet', async () => {
    db.query.mockImplementation((queryStr) => {
      if (queryStr.includes('FROM interview_participants')) {
        return Promise.resolve({ rowCount: 1, rows: [{ role: 'CANDIDATE' }] });
      }
      if (queryStr.includes('FROM interview_whiteboards')) {
        return Promise.resolve({ rowCount: 0, rows: [] });
      }
      return Promise.resolve({ rowCount: 0, rows: [] });
    });

    const res = await request(app)
      .get(`/api/interviews/${interviewId}/whiteboard`)
      .set('Cookie', [`auth_token=${candidateToken}`]);

    expect(res.status).toBe(200);
    expect(res.body.whiteboard).toEqual({
      interview_id: interviewId,
      elements: [],
      app_state: {},
      updated_at: null,
    });
  });

  it('should persist whiteboard elements via PUT for active interview participant', async () => {
    const sampleElements = [
      { id: 'el-1', type: 'service', x: 100, y: 120, width: 156, height: 74, text: 'Auth API', color: '#6366f1' },
      { id: 'el-2', type: 'database', x: 340, y: 120, width: 128, height: 86, text: 'Postgres', color: '#38bdf8' },
    ];

    db.query.mockImplementation((queryStr) => {
      if (queryStr.includes('FROM interview_participants')) {
        return Promise.resolve({ rowCount: 1, rows: [{ role: 'INTERVIEWER' }] });
      }
      if (queryStr.includes('SELECT status FROM interviews')) {
        return Promise.resolve({ rowCount: 1, rows: [{ status: 'IN_PROGRESS' }] });
      }
      if (queryStr.includes('INSERT INTO interview_whiteboards')) {
        return Promise.resolve({
          rowCount: 1,
          rows: [{
            interview_id: interviewId,
            elements: sampleElements,
            app_state: { zoom: 1.1 },
            updated_at: '2026-12-11T00:00:00.000Z',
          }],
        });
      }
      return Promise.resolve({ rowCount: 0, rows: [] });
    });

    const res = await request(app)
      .put(`/api/interviews/${interviewId}/whiteboard`)
      .set('Authorization', `Bearer ${interviewerToken}`)
      .send({
        elements: sampleElements,
        app_state: { zoom: 1.1 },
      });

    expect(res.status).toBe(200);
    expect(res.body.whiteboard.elements).toHaveLength(2);
    expect(res.body.whiteboard.app_state.zoom).toBe(1.1);
  });

  it('should reject PUT whiteboard with 403 when interview status is COMPLETED', async () => {
    db.query.mockImplementation((queryStr) => {
      if (queryStr.includes('FROM interview_participants')) {
        return Promise.resolve({ rowCount: 1, rows: [{ role: 'INTERVIEWER' }] });
      }
      if (queryStr.includes('SELECT status FROM interviews')) {
        return Promise.resolve({ rowCount: 1, rows: [{ status: 'COMPLETED' }] });
      }
      return Promise.resolve({ rowCount: 0, rows: [] });
    });

    const res = await request(app)
      .put(`/api/interviews/${interviewId}/whiteboard`)
      .set('Cookie', [`auth_token=${interviewerToken}`])
      .send({ elements: [], app_state: {} });

    expect(res.status).toBe(403);
    expect(res.body.error).toMatch(/ended/i);
  });

  it('should reject PUT whiteboard with 400 when elements is not an array', async () => {
    db.query.mockImplementation((queryStr) => {
      if (queryStr.includes('FROM interview_participants')) {
        return Promise.resolve({ rowCount: 1, rows: [{ role: 'INTERVIEWER' }] });
      }
      if (queryStr.includes('SELECT status FROM interviews')) {
        return Promise.resolve({ rowCount: 1, rows: [{ status: 'IN_PROGRESS' }] });
      }
      return Promise.resolve({ rowCount: 0, rows: [] });
    });

    const res = await request(app)
      .put(`/api/interviews/${interviewId}/whiteboard`)
      .set('Cookie', [`auth_token=${interviewerToken}`])
      .send({ elements: 'invalid', app_state: {} });

    expect(res.status).toBe(400);
  });

  it('should reject candidate PUT whiteboard with 403 when editor is locked', async () => {
    const { redisClient } = require('../db/redis');
    const lockKey = `interview:${interviewId}:editor:lock`;
    await redisClient.set(lockKey, 'locked');

    try {
      db.query.mockImplementation((queryStr) => {
        if (queryStr.includes('FROM interview_participants')) {
          return Promise.resolve({ rowCount: 1, rows: [{ role: 'CANDIDATE' }] });
        }
        if (queryStr.includes('SELECT status FROM interviews')) {
          return Promise.resolve({ rowCount: 1, rows: [{ status: 'IN_PROGRESS' }] });
        }
        return Promise.resolve({ rowCount: 0, rows: [] });
      });

      const res = await request(app)
        .put(`/api/interviews/${interviewId}/whiteboard`)
        .set('Cookie', [`auth_token=${candidateToken}`])
        .send({ elements: [], app_state: {} });

      expect(res.status).toBe(403);
      expect(res.body.error).toMatch(/locked/i);
    } finally {
      await redisClient.del(lockKey);
    }
  });
});
