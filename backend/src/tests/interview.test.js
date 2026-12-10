const request = require('supertest');
const app = require('../app');
const db = require('../db');
const jwt = require('jsonwebtoken');
const config = require('../config');

jest.mock('../db', () => ({
  query: jest.fn(),
  pool: {
    connect: jest.fn().mockResolvedValue({
      query: jest.fn(),
      release: jest.fn()
    })
  }
}));

jest.mock('../socket', () => ({
  getIo: jest.fn().mockReturnValue({
    to: jest.fn().mockReturnValue({
      emit: jest.fn()
    })
  })
}));

describe('Interview Endpoints', () => {
  let token;

  beforeAll(() => {
    token = jwt.sign(
      { userId: '1', email: 'test@test.com' },
      config.jwtSecret
    );
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  const authHeader = (req) =>
    req.set('Cookie', [`auth_token=${token}`]);

  describe('POST /api/interviews', () => {
    it('should create an interview and assign INTERVIEWER role', async () => {
      const mockClient = {
        query: jest.fn(),
        release: jest.fn()
      };

      mockClient.query
        .mockResolvedValueOnce() // BEGIN
        .mockResolvedValueOnce({
          rows: [{ id: 'int_1', title: 'Test Int' }]
        }) // INSERT interview
        .mockResolvedValueOnce() // INSERT participant
        .mockResolvedValueOnce(); // COMMIT

      db.pool.connect.mockResolvedValueOnce(mockClient);

      const res = await authHeader(
        request(app).post('/api/interviews')
      ).send({ title: 'Test Int' });

      expect(res.status).toBe(201);
      expect(res.body.interview.id).toBe('int_1');
      expect(mockClient.query).toHaveBeenCalledWith('COMMIT');
    });

    it('should accept custom duration_minutes and reject invalid duration_minutes', async () => {
      const badRes = await authHeader(
        request(app).post('/api/interviews')
      ).send({ title: 'Short Int', duration_minutes: 2 });

      expect(badRes.status).toBe(400);
      expect(badRes.body.error).toMatch(/duration_minutes must be an integer between 5 and 240/i);

      const mockClient = {
        query: jest.fn(),
        release: jest.fn()
      };
      mockClient.query
        .mockResolvedValueOnce() // BEGIN
        .mockResolvedValueOnce({
          rows: [{ id: 'int_60', title: '60 Min Int', duration_minutes: 60 }]
        })
        .mockResolvedValueOnce()
        .mockResolvedValueOnce();
      db.pool.connect.mockResolvedValueOnce(mockClient);

      const goodRes = await authHeader(
        request(app).post('/api/interviews')
      ).send({ title: '60 Min Int', duration_minutes: 60 });

      expect(goodRes.status).toBe(201);
      expect(goodRes.body.interview.duration_minutes).toBe(60);
    });
  });

  describe('GET /api/interviews', () => {
    it('should return interviews with pagination', async () => {
      db.query.mockImplementation((queryStr) => {
        if (queryStr.includes('SELECT COUNT(*)')) {
          return Promise.resolve({ rows: [{ count: '1' }] });
        }
        return Promise.resolve({ rows: [{ id: '1', title: 'Test' }] });
      });

      const res = await authHeader(
        request(app).get('/api/interviews?page=2&limit=10')
      );

      expect(res.status).toBe(200);
      expect(res.body.interviews.length).toBe(1);
      expect(res.body.pagination.page).toBe(2);
      expect(res.body.pagination.limit).toBe(10);
      expect(res.body.pagination.total).toBe(1);
    });
  });

  describe('GET /api/interviews/:id', () => {
    it('should return 403 if unauthorized', async () => {
      db.query.mockResolvedValueOnce({ rows: [] });

      const res = await authHeader(
        request(app).get('/api/interviews/1')
      );

      expect(res.status).toBe(403);
    });

    it('should return interview data if participant', async () => {
      db.query.mockImplementation((queryStr) => {
        if (queryStr.includes('FROM interview_participants')) return Promise.resolve({ rows: [{ role: 'CANDIDATE' }] });
        if (queryStr.includes('FROM interviews')) return Promise.resolve({ rows: [{ id: '1', title: 'Test' }] });
        if (queryStr.includes('FROM interview_problems')) {
          expect(queryStr).toContain('p.created_by');
          expect(queryStr).toContain('ip.language');
          expect(queryStr).not.toContain('driver_code');
          return Promise.resolve({
            rows: [{
              id: 'prob_1',
              title: 'Two Sum',
              description: 'desc',
              difficulty: 'EASY',
              created_by: '1',
              language: 'cpp',
              starter_code: { javascript: 'var twoSum = function() {};' }
            }]
          });
        }
        return Promise.resolve({ rows: [] });
      });

      const res = await authHeader(
        request(app).get('/api/interviews/1')
      );

      expect(res.status).toBe(200);
      expect(res.body.interview.id).toBe('1');
      expect(res.body.interview.problems).toHaveLength(1);
      expect(res.body.interview.problems[0].created_by).toBe('1');
      expect(res.body.interview.problems[0].language).toBe('cpp');
      expect(res.body.interview.problems[0].starter_code).toBeDefined();
      expect(res.body.interview.problems[0].driver_code).toBeUndefined();
    });
  });

  describe('POST /api/interviews/:id/participants', () => {
    it('should return 403 if user is not an INTERVIEWER', async () => {
      db.query.mockResolvedValueOnce({
        rows: [{ role: 'CANDIDATE' }]
      });

      const res = await authHeader(
        request(app).post('/api/interviews/1/participants')
      ).send({
        user_id: '2',
        role: 'CANDIDATE'
      });

      expect(res.status).toBe(403);
    });

    it('should add participant if user is INTERVIEWER', async () => {
      db.query.mockImplementation((queryStr, params) => {
        if (queryStr.includes('FROM interview_participants')) {
          if (params && params[1] === '2') return Promise.resolve({ rows: [] });
          return Promise.resolve({ rows: [{ role: 'INTERVIEWER' }] });
        }
        if (queryStr.includes('status FROM interviews')) return Promise.resolve({ rows: [{ status: 'IN_PROGRESS' }] });
        if (queryStr.includes('FROM users')) return Promise.resolve({ rows: [{ id: '2' }] });
        return Promise.resolve({ rows: [] });
      });

      const res = await authHeader(
        request(app).post('/api/interviews/1/participants')
      ).send({
        user_id: '2',
        role: 'CANDIDATE'
      });

      expect(res.status).toBe(201);
    });

    it('should add participant by case-insensitive email and default role to CANDIDATE', async () => {
      db.query.mockImplementation((queryStr, params) => {
        if (queryStr.includes('FROM interview_participants')) {
          if (params && params[1] === 'user-2') return Promise.resolve({ rows: [] });
          return Promise.resolve({ rows: [{ role: 'INTERVIEWER' }] });
        }
        if (queryStr.includes('status FROM interviews')) return Promise.resolve({ rows: [{ status: 'IN_PROGRESS' }] });
        if (queryStr.includes('LOWER(email) = LOWER($1)')) {
          expect(params[0]).toBe('Candidate@Example.com');
          return Promise.resolve({
            rows: [{ id: 'user-2', name: 'Jane Candidate', email: 'candidate@example.com' }]
          });
        }
        return Promise.resolve({ rows: [] });
      });

      const res = await authHeader(
        request(app).post('/api/interviews/1/participants')
      ).send({
        email: '  Candidate@Example.com  '
      });

      expect(res.status).toBe(201);
      expect(res.body.participant).toEqual({
        user_id: 'user-2',
        name: 'Jane Candidate',
        email: 'candidate@example.com',
        role: 'CANDIDATE'
      });
    });

    it('should return 404 when no account exists for the invited email', async () => {
      db.query.mockImplementation((queryStr) => {
        if (queryStr.includes('FROM interview_participants')) {
          return Promise.resolve({ rows: [{ role: 'INTERVIEWER' }] });
        }
        if (queryStr.includes('status FROM interviews')) return Promise.resolve({ rows: [{ status: 'IN_PROGRESS' }] });
        if (queryStr.includes('LOWER(email) = LOWER($1)')) return Promise.resolve({ rows: [] });
        return Promise.resolve({ rows: [] });
      });

      const res = await authHeader(
        request(app).post('/api/interviews/1/participants')
      ).send({
        email: 'missing@example.com',
        role: 'CANDIDATE'
      });

      expect(res.status).toBe(404);
      expect(res.body.error).toBe('No account found with that email address.');
    });

    it('should return 409 when invited email is already a participant', async () => {
      db.query.mockImplementation((queryStr, params) => {
        if (queryStr.includes('FROM interview_participants')) {
          if (params && params[1] === 'user-2') return Promise.resolve({ rows: [{ role: 'CANDIDATE' }] });
          return Promise.resolve({ rows: [{ role: 'INTERVIEWER' }] });
        }
        if (queryStr.includes('status FROM interviews')) return Promise.resolve({ rows: [{ status: 'IN_PROGRESS' }] });
        if (queryStr.includes('LOWER(email) = LOWER($1)')) {
          return Promise.resolve({
            rows: [{ id: 'user-2', name: 'Jane Candidate', email: 'candidate@example.com' }]
          });
        }
        return Promise.resolve({ rows: [] });
      });

      const res = await authHeader(
        request(app).post('/api/interviews/1/participants')
      ).send({
        email: 'candidate@example.com',
        role: 'CANDIDATE'
      });

      expect(res.status).toBe(409);
      expect(res.body.error).toBe('User is already a participant in this interview.');
    });
  });

  describe('PATCH /api/interviews/:id/status', () => {
    it('should return 403 if user is not an INTERVIEWER', async () => {
      db.query.mockResolvedValueOnce({
        rows: [{ role: 'CANDIDATE' }]
      });

      const res = await authHeader(
        request(app).patch('/api/interviews/1/status')
      ).send({
        status: 'IN_PROGRESS'
      });

      expect(res.status).toBe(403);
    });

    it('should update status if user is INTERVIEWER', async () => {
      db.query.mockImplementation((queryStr) => {
        if (queryStr.includes('FROM interview_participants')) return Promise.resolve({ rows: [{ role: 'INTERVIEWER' }] });
        if (queryStr.includes('UPDATE interviews SET status')) return Promise.resolve({ rows: [{ id: '1', status: 'IN_PROGRESS' }] });
        if (queryStr.includes('status FROM interviews')) return Promise.resolve({ rows: [{ status: 'SCHEDULED' }] });
        return Promise.resolve({ rows: [] });
      });

      const res = await authHeader(
        request(app).patch('/api/interviews/1/status')
      ).send({
        status: 'IN_PROGRESS'
      });

      expect(res.status).toBe(200);
      expect(res.body.interview.status).toBe('IN_PROGRESS');
    });

    it('should allow IN_PROGRESS to COMPLETED', async () => {
      db.query.mockImplementation((queryStr) => {
        if (queryStr.includes('FROM interview_participants')) return Promise.resolve({ rows: [{ role: 'INTERVIEWER' }] });
        if (queryStr.includes('UPDATE interviews SET status')) return Promise.resolve({ rows: [{ id: '1', status: 'COMPLETED' }] });
        if (queryStr.includes('status FROM interviews')) return Promise.resolve({ rows: [{ status: 'IN_PROGRESS' }] });
        return Promise.resolve({ rows: [] });
      });

      const res = await authHeader(
        request(app).patch('/api/interviews/1/status')
      ).send({
        status: 'COMPLETED'
      });

      expect(res.status).toBe(200);
      expect(res.body.interview.status).toBe('COMPLETED');
    });

    it('should reject SCHEDULED to COMPLETED', async () => {
      db.query.mockImplementation((queryStr) => {
        if (queryStr.includes('FROM interview_participants')) return Promise.resolve({ rows: [{ role: 'INTERVIEWER' }] });
        if (queryStr.includes('status FROM interviews')) return Promise.resolve({ rows: [{ status: 'SCHEDULED' }] });
        return Promise.resolve({ rows: [] });
      });

      const res = await authHeader(
        request(app).patch('/api/interviews/1/status')
      ).send({
        status: 'COMPLETED'
      });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe(
        'Invalid status transition from SCHEDULED to COMPLETED'
      );
    });

    it('should reject COMPLETED to IN_PROGRESS', async () => {
      db.query.mockImplementation((queryStr) => {
        if (queryStr.includes('FROM interview_participants')) return Promise.resolve({ rows: [{ role: 'INTERVIEWER' }] });
        if (queryStr.includes('status FROM interviews')) return Promise.resolve({ rows: [{ status: 'COMPLETED' }] });
        return Promise.resolve({ rows: [] });
      });

      const res = await authHeader(
        request(app).patch('/api/interviews/1/status')
      ).send({
        status: 'IN_PROGRESS'
      });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe(
        'Invalid status transition from COMPLETED to IN_PROGRESS'
      );
    });

    it('should reject CANCELLED to IN_PROGRESS', async () => {
      db.query.mockImplementation((queryStr) => {
        if (queryStr.includes('FROM interview_participants')) return Promise.resolve({ rows: [{ role: 'INTERVIEWER' }] });
        if (queryStr.includes('status FROM interviews')) return Promise.resolve({ rows: [{ status: 'CANCELLED' }] });
        return Promise.resolve({ rows: [] });
      });

      const res = await authHeader(
        request(app).patch('/api/interviews/1/status')
      ).send({
        status: 'IN_PROGRESS'
      });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe(
        'Invalid status transition from CANCELLED to IN_PROGRESS'
      );
    });
  });

  describe('Mutation Lifecycle Restrictions', () => {
    it('should reject adding a participant to a completed interview', async () => {
      db.query.mockImplementation((queryStr) => {
        if (queryStr.includes('FROM interview_participants')) return Promise.resolve({ rows: [{ role: 'INTERVIEWER' }] });
        if (queryStr.includes('status FROM interviews')) return Promise.resolve({ rows: [{ status: 'COMPLETED' }] });
        return Promise.resolve({ rows: [] });
      });

      const res = await authHeader(
        request(app).post('/api/interviews/1/participants')
      ).send({ user_id: '2', role: 'CANDIDATE' });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe('Cannot modify a completed or cancelled interview');
    });

    it('should reject adding a participant to a cancelled interview', async () => {
      db.query.mockImplementation((queryStr) => {
        if (queryStr.includes('FROM interview_participants')) return Promise.resolve({ rows: [{ role: 'INTERVIEWER' }] });
        if (queryStr.includes('status FROM interviews')) return Promise.resolve({ rows: [{ status: 'CANCELLED' }] });
        return Promise.resolve({ rows: [] });
      });

      const res = await authHeader(
        request(app).post('/api/interviews/1/participants')
      ).send({ user_id: '2', role: 'CANDIDATE' });

      expect(res.status).toBe(400);
    });

    it('should reject assigning a problem to a completed interview', async () => {
      db.query.mockImplementation((queryStr) => {
        if (queryStr.includes('FROM interview_participants')) return Promise.resolve({ rows: [{ role: 'INTERVIEWER' }] });
        if (queryStr.includes('status FROM interviews')) return Promise.resolve({ rows: [{ status: 'COMPLETED' }] });
        return Promise.resolve({ rows: [] });
      });

      const res = await authHeader(
        request(app).post('/api/interviews/1/problems')
      ).send({ problem_id: '1' });

      expect(res.status).toBe(400);
    });

    it('should reject assigning a problem to a cancelled interview', async () => {
      db.query.mockImplementation((queryStr) => {
        if (queryStr.includes('FROM interview_participants')) return Promise.resolve({ rows: [{ role: 'INTERVIEWER' }] });
        if (queryStr.includes('status FROM interviews')) return Promise.resolve({ rows: [{ status: 'CANCELLED' }] });
        return Promise.resolve({ rows: [] });
      });

      const res = await authHeader(
        request(app).post('/api/interviews/1/problems')
      ).send({ problem_id: '1' });

      expect(res.status).toBe(400);
    });

    it('should reject removing a problem from a completed interview', async () => {
      db.query.mockImplementation((queryStr) => {
        if (queryStr.includes('FROM interview_participants')) return Promise.resolve({ rows: [{ role: 'INTERVIEWER' }] });
        if (queryStr.includes('status FROM interviews')) return Promise.resolve({ rows: [{ status: 'COMPLETED' }] });
        return Promise.resolve({ rows: [] });
      });

      const res = await authHeader(
        request(app).delete('/api/interviews/1/problems/1')
      );

      expect(res.status).toBe(400);
    });

    it('should reject removing a problem from a cancelled interview', async () => {
      db.query.mockImplementation((queryStr) => {
        if (queryStr.includes('FROM interview_participants')) return Promise.resolve({ rows: [{ role: 'INTERVIEWER' }] });
        if (queryStr.includes('status FROM interviews')) return Promise.resolve({ rows: [{ status: 'CANCELLED' }] });
        return Promise.resolve({ rows: [] });
      });

      const res = await authHeader(
        request(app).delete('/api/interviews/1/problems/1')
      );

      expect(res.status).toBe(400);
    });
  });

  describe('PUT /api/interviews/:id/problems/:problemId/language', () => {
    it('should persist problem language for participant and broadcast update', async () => {
      db.query.mockImplementation((queryStr) => {
        if (queryStr.includes('FROM interview_participants')) {
          return Promise.resolve({ rows: [{ role: 'CANDIDATE' }] });
        }
        if (queryStr.includes('SELECT status FROM interviews')) {
          return Promise.resolve({ rows: [{ status: 'IN_PROGRESS' }] });
        }
        if (queryStr.includes('UPDATE interview_problems')) {
          return Promise.resolve({ rowCount: 1, rows: [{ language: 'cpp' }] });
        }
        return Promise.resolve({ rows: [] });
      });

      const res = await authHeader(
        request(app).put('/api/interviews/1/problems/prob_1/language')
      ).send({ language: 'cpp' });

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ problemId: 'prob_1', language: 'cpp' });
      expect(db.query).toHaveBeenCalledWith(
        expect.stringContaining('UPDATE interview_problems'),
        ['cpp', '1', 'prob_1']
      );
    });

    it('should reject unsupported language', async () => {
      db.query.mockResolvedValueOnce({ rows: [{ role: 'CANDIDATE' }] });

      const res = await authHeader(
        request(app).put('/api/interviews/1/problems/prob_1/language')
      ).send({ language: 'rust' });

      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(/Language must be one of/i);
    });

    it('should reject language change on completed interview', async () => {
      db.query.mockImplementation((queryStr) => {
        if (queryStr.includes('FROM interview_participants')) {
          return Promise.resolve({ rows: [{ role: 'INTERVIEWER' }] });
        }
        if (queryStr.includes('SELECT status FROM interviews')) {
          return Promise.resolve({ rows: [{ status: 'COMPLETED' }] });
        }
        return Promise.resolve({ rows: [] });
      });

      const res = await authHeader(
        request(app).put('/api/interviews/1/problems/prob_1/language')
      ).send({ language: 'python' });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe('Cannot modify a completed or cancelled interview');
    });
  });

  describe('Server-Authoritative Timer Endpoints', () => {
    it('should initialize timer_ends_at and broadcast interview:timer-updated when starting interview', async () => {
      const { getIo } = require('../socket');
      const mockEmit = jest.fn();
      getIo.mockReturnValue({
        to: jest.fn().mockReturnValue({ emit: mockEmit })
      });

      const timerEnd = new Date(Date.now() + 45 * 60 * 1000).toISOString();
      db.query.mockImplementation((queryStr) => {
        if (queryStr.includes('FROM interview_participants')) return Promise.resolve({ rows: [{ role: 'INTERVIEWER' }] });
        if (queryStr.includes('UPDATE interviews SET status')) {
          expect(queryStr).toContain('timer_ends_at');
          return Promise.resolve({
            rows: [{
              id: 'int-timer-1',
              status: 'IN_PROGRESS',
              duration_minutes: 45,
              started_at: new Date().toISOString(),
              timer_ends_at: timerEnd
            }]
          });
        }
        if (queryStr.includes('status FROM interviews')) return Promise.resolve({ rows: [{ status: 'SCHEDULED', duration_minutes: 45 }] });
        return Promise.resolve({ rows: [] });
      });

      const res = await authHeader(
        request(app).patch('/api/interviews/int-timer-1/status')
      ).send({ status: 'IN_PROGRESS' });

      expect(res.status).toBe(200);
      expect(res.body.interview.timer_ends_at).toBe(timerEnd);
      expect(res.body.serverNow).toBeDefined();
      expect(mockEmit).toHaveBeenCalledWith(
        'interview:timer-updated',
        expect.objectContaining({
          interviewId: 'int-timer-1',
          timer_ends_at: timerEnd,
          duration_minutes: 45
        })
      );
    });

    it('should extend timer on live interview for INTERVIEWER and broadcast updated timer_ends_at', async () => {
      const { getIo } = require('../socket');
      const mockEmit = jest.fn();
      getIo.mockReturnValue({
        to: jest.fn().mockReturnValue({ emit: mockEmit })
      });

      const extendedEnd = new Date(Date.now() + 50 * 60 * 1000).toISOString();
      db.query.mockImplementation((queryStr) => {
        if (queryStr.includes('FROM interview_participants')) return Promise.resolve({ rows: [{ role: 'INTERVIEWER' }] });
        if (queryStr.includes('UPDATE interviews')) {
          return Promise.resolve({
            rows: [{
              id: 'int-timer-1',
              status: 'IN_PROGRESS',
              duration_minutes: 50,
              started_at: new Date().toISOString(),
              timer_ends_at: extendedEnd
            }]
          });
        }
        if (queryStr.includes('status FROM interviews')) return Promise.resolve({ rows: [{ status: 'IN_PROGRESS', duration_minutes: 45 }] });
        return Promise.resolve({ rows: [] });
      });

      const res = await authHeader(
        request(app).post('/api/interviews/int-timer-1/timer/extend')
      ).send({ minutes: 5 });

      expect(res.status).toBe(200);
      expect(res.body.timer_ends_at).toBe(extendedEnd);
      expect(res.body.duration_minutes).toBe(50);
      expect(res.body.serverNow).toBeDefined();
      expect(mockEmit).toHaveBeenCalledWith(
        'interview:timer-updated',
        expect.objectContaining({
          interviewId: 'int-timer-1',
          timer_ends_at: extendedEnd,
          addedMinutes: 5
        })
      );
    });

    it('should reject timer extension for candidates or non-live interviews', async () => {
      db.query.mockResolvedValueOnce({ rows: [{ role: 'CANDIDATE' }] });

      const candRes = await authHeader(
        request(app).post('/api/interviews/int-timer-1/timer/extend')
      ).send({ minutes: 5 });
      expect(candRes.status).toBe(403);

      db.query.mockImplementation((queryStr) => {
        if (queryStr.includes('FROM interview_participants')) return Promise.resolve({ rows: [{ role: 'INTERVIEWER' }] });
        if (queryStr.includes('status FROM interviews')) return Promise.resolve({ rows: [{ status: 'SCHEDULED' }] });
        return Promise.resolve({ rows: [] });
      });

      const schedRes = await authHeader(
        request(app).post('/api/interviews/int-timer-1/timer/extend')
      ).send({ minutes: 5 });
      expect(schedRes.status).toBe(400);
      expect(schedRes.body.error).toMatch(/IN_PROGRESS/i);
    });
  });

  describe('Problem Assignment Broadcast & Candidate Multi-Problem Switching', () => {
    it('should broadcast full safe problem payload when INTERVIEWER assigns a problem and reject CANDIDATE assign attempts', async () => {
      const { getIo } = require('../socket');
      const mockEmit = jest.fn();
      getIo.mockReturnValue({
        to: jest.fn().mockReturnValue({ emit: mockEmit })
      });

      // Candidate attempt -> 403
      db.query.mockResolvedValueOnce({ rows: [{ role: 'CANDIDATE' }] });
      const candRes = await authHeader(
        request(app).post('/api/interviews/int-prob-1/problems')
      ).send({ problem_id: 'prob-2' });
      expect(candRes.status).toBe(403);

      // Interviewer attempt -> 201 + broadcasts interview:problem-assigned without driver_code
      db.query.mockImplementation((queryStr) => {
        if (queryStr.includes('FROM interview_participants')) return Promise.resolve({ rows: [{ role: 'INTERVIEWER' }] });
        if (queryStr.includes('status FROM interviews')) return Promise.resolve({ rows: [{ status: 'IN_PROGRESS' }] });
        if (queryStr.includes('FROM problems WHERE id = $1')) {
          expect(queryStr).not.toContain('driver_code');
          return Promise.resolve({
            rows: [{
              id: 'prob-2',
              title: 'Reverse String',
              description: 'Reverse a string',
              difficulty: 'EASY',
              starter_code: { javascript: 'var reverseString = function(s) {};' }
            }]
          });
        }
        if (queryStr.includes('FROM interview_problems')) return Promise.resolve({ rows: [] });
        return Promise.resolve({ rows: [] });
      });

      const intRes = await authHeader(
        request(app).post('/api/interviews/int-prob-1/problems')
      ).send({ problem_id: 'prob-2' });

      expect(intRes.status).toBe(201);
      expect(intRes.body.problem).toEqual(expect.objectContaining({
        id: 'prob-2',
        title: 'Reverse String',
        language: 'javascript'
      }));
      expect(intRes.body.problem.driver_code).toBeUndefined();
      expect(mockEmit).toHaveBeenCalledWith(
        'interview:problem-assigned',
        expect.objectContaining({
          interviewId: 'int-prob-1',
          problem: expect.objectContaining({
            id: 'prob-2',
            title: 'Reverse String'
          })
        })
      );
    });

    it('should allow CANDIDATE to inspect multiple assigned problems and switch language per problem', async () => {
      db.query.mockImplementation((queryStr) => {
        if (queryStr.includes('FROM interview_participants WHERE interview_id')) return Promise.resolve({ rows: [{ role: 'CANDIDATE' }] });
        if (queryStr.includes('FROM interviews')) return Promise.resolve({ rows: [{ id: 'int-prob-1', status: 'IN_PROGRESS' }] });
        if (queryStr.includes('FROM interview_participants p')) return Promise.resolve({ rows: [{ id: '1', role: 'CANDIDATE' }] });
        if (queryStr.includes('FROM interview_problems ip')) {
          return Promise.resolve({
            rows: [
              { id: 'prob-1', title: 'Two Sum', difficulty: 'EASY', language: 'python' },
              { id: 'prob-2', title: 'Reverse String', difficulty: 'EASY', language: 'cpp' }
            ]
          });
        }
        if (queryStr.includes('SELECT status FROM interviews')) return Promise.resolve({ rows: [{ status: 'IN_PROGRESS' }] });
        if (queryStr.includes('UPDATE interview_problems')) return Promise.resolve({ rowCount: 1, rows: [{ language: 'java' }] });
        return Promise.resolve({ rows: [] });
      });

      const getRes = await authHeader(request(app).get('/api/interviews/int-prob-1'));
      expect(getRes.status).toBe(200);
      expect(getRes.body.interview.problems).toHaveLength(2);

      const langRes = await authHeader(
        request(app).put('/api/interviews/int-prob-1/problems/prob-2/language')
      ).send({ language: 'java' });
      expect(langRes.status).toBe(200);
      expect(langRes.body).toEqual({ problemId: 'prob-2', language: 'java' });
    });
  });
});

afterAll(async () => {
  await require('../db/redis').closeRedis();
});