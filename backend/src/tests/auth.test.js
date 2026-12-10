const request = require('supertest');
const app = require('../app');
const db = require('../db');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

// Mock db
jest.mock('../db', () => ({
  query: jest.fn(),
}));

describe('Auth Endpoints', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    try {
      const { redisClient } = require('../db/redis');
      if (redisClient && redisClient.isOpen) {
        const keys = await redisClient.keys('ratelimit:auth:*');
        if (keys.length > 0) {
          await redisClient.del(keys);
        }
      }
    } catch (e) {}
  });

  describe('POST /api/auth/register', () => {
    it('should register a new user successfully', async () => {
      db.query.mockResolvedValueOnce({ rows: [] }); // No existing user
      db.query.mockResolvedValueOnce({ 
        rows: [{ id: '1', name: 'Test', email: 'test@test.com' }] 
      });

      const res = await request(app)
        .post('/api/auth/register')
        .send({ name: 'Test', email: 'test@test.com', password: 'password123' });

      expect(res.status).toBe(201);
      expect(res.body.user).toHaveProperty('id', '1');
      expect(res.body.user).not.toHaveProperty('password_hash');
      expect(res.headers['set-cookie'][0]).toMatch(/auth_token=/);
      expect(typeof res.body.token).toBe('string');
      expect(res.body.token.length).toBeGreaterThan(10);
    });

    it('should reject duplicate email', async () => {
      db.query.mockResolvedValueOnce({ rows: [{ id: '1' }] }); // Existing user

      const res = await request(app)
        .post('/api/auth/register')
        .send({ name: 'Test', email: 'test@test.com', password: 'password123' });

      expect(res.status).toBe(409);
      expect(res.body.error).toBe('User with this email already exists');
    });

    it('should reject registration with password > maximum', async () => {
      const longPassword = 'a'.repeat(73);
      const res = await request(app)
        .post('/api/auth/register')
        .send({ name: 'Test', email: 'test@test.com', password: longPassword });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe('Password exceeds maximum allowed length of 72 characters');
    });
  });

  describe('POST /api/auth/login', () => {
    it('should login successfully', async () => {
      const hash = await bcrypt.hash('password123', 10);
      db.query.mockResolvedValueOnce({ 
        rows: [{ id: '1', email: 'test@test.com', password_hash: hash }] 
      });

      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: 'test@test.com', password: 'password123' });

      expect(res.status).toBe(200);
      expect(res.headers['set-cookie'][0]).toMatch(/auth_token=/);
      expect(typeof res.body.token).toBe('string');
      expect(res.body.user).not.toHaveProperty('password_hash');
    });

    it('should reject invalid password', async () => {
      const hash = await bcrypt.hash('password123', 10);
      db.query.mockResolvedValueOnce({ 
        rows: [{ id: '1', email: 'test@test.com', password_hash: hash }] 
      });

      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: 'test@test.com', password: 'wrongpassword' });

      expect(res.status).toBe(401);
      expect(res.body.error).toBe('Invalid credentials');
    });

    it('should reject login with password > maximum', async () => {
      const longPassword = 'a'.repeat(73);
      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: 'test@test.com', password: longPassword });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe('Password exceeds maximum allowed length of 72 characters');
    });
    it('should return 401 for nonexistent user with same error message', async () => {
      db.query.mockResolvedValueOnce({ rows: [] }); // User not found

      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: 'nonexistent@test.com', password: 'password123' });

      expect(res.status).toBe(401);
      expect(res.body.error).toBe('Invalid credentials');
    });
  });

  describe('GET /api/auth/me (JWT Validation)', () => {
    const config = require('../config');

    it('should accept a valid HS256 token', async () => {
      const validToken = jwt.sign({ userId: '1', email: 'test@test.com' }, config.jwtSecret, { algorithm: 'HS256' });
      db.query.mockResolvedValueOnce({ rows: [{ id: '1', name: 'Test', email: 'test@test.com' }] });

      const res = await request(app)
        .get('/api/auth/me')
        .set('Cookie', `auth_token=${validToken}`);

      expect(res.status).toBe(200);
      expect(res.body.user).toHaveProperty('email', 'test@test.com');
    });

    it('should reject a tampered token', async () => {
      const validToken = jwt.sign({ userId: '1', email: 'test@test.com' }, config.jwtSecret, { algorithm: 'HS256' });
      const tamperedToken = validToken.slice(0, -5) + 'abcde';

      const res = await request(app)
        .get('/api/auth/me')
        .set('Cookie', `auth_token=${tamperedToken}`);

      expect(res.status).toBe(401);
      expect(res.body.error).toBe('Invalid or expired token');
    });

    it('should reject a token signed with unsupported algorithm', async () => {
      // Create a token with 'none' algorithm
      const noneToken = jwt.sign({ userId: '1', email: 'test@test.com' }, config.jwtSecret, { algorithm: 'none' });

      const res = await request(app)
        .get('/api/auth/me')
        .set('Cookie', `auth_token=${noneToken}`);

      expect(res.status).toBe(401);
      expect(res.body.error).toBe('Invalid or expired token');
    });

    it('should reject an expired token', async () => {
      const expiredToken = jwt.sign({ userId: '1', email: 'test@test.com' }, config.jwtSecret, { algorithm: 'HS256', expiresIn: '-1s' });

      const res = await request(app)
        .get('/api/auth/me')
        .set('Cookie', `auth_token=${expiredToken}`);

      expect(res.status).toBe(401);
      expect(res.body.error).toBe('Invalid or expired token');
    });

    it('should accept Authorization Bearer token when cookie is missing (Incognito cross-origin fallback)', async () => {
      const validToken = jwt.sign({ userId: '1', email: 'test@test.com' }, config.jwtSecret, { algorithm: 'HS256' });
      db.query.mockResolvedValueOnce({ rows: [{ id: '1', name: 'Test', email: 'test@test.com' }] });

      const res = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${validToken}`);

      expect(res.status).toBe(200);
      expect(res.body.user).toHaveProperty('email', 'test@test.com');
    });

    it('should reject missing cookie', async () => {
      const res = await request(app).get('/api/auth/me');

      expect(res.status).toBe(401);
      expect(res.body.error).toBe('Authentication required');
    });
  });

  describe('POST /api/auth/demo', () => {
    it('should create/reuse demo user and live demo interview with problems and auth cookie', async () => {
      db.query
        .mockResolvedValueOnce({ rows: [] }) // SELECT existing demo user
        .mockResolvedValueOnce({
          rows: [{ id: 'demo-user-1', name: 'Demo Recruiter', email: 'demo@interviewsandbox.dev' }]
        }) // INSERT demo user
        .mockResolvedValueOnce({ rows: [] }) // SELECT existing live demo interview
        .mockResolvedValueOnce({ rows: [{ id: 'demo-int-1' }] }) // INSERT demo interview
        .mockResolvedValueOnce({ rows: [] }) // INSERT INTERVIEWER participant
        .mockResolvedValueOnce({
          rows: [
            { id: 'prob-two-sum', title: 'Two Sum', difficulty: 'EASY' },
            { id: 'prob-medium', title: 'Add Two Numbers', difficulty: 'MEDIUM' }
          ]
        }) // SELECT seeded problems
        .mockResolvedValueOnce({ rows: [] }) // INSERT problem 1
        .mockResolvedValueOnce({ rows: [] }); // INSERT problem 2

      const res = await request(app).post('/api/auth/demo');

      expect(res.status).toBe(200);
      expect(res.headers['set-cookie'][0]).toMatch(/auth_token=/);
      expect(typeof res.body.token).toBe('string');
      expect(res.body.user).toEqual(expect.objectContaining({
        id: 'demo-user-1',
        email: 'demo@interviewsandbox.dev',
        name: 'Demo Recruiter'
      }));
      expect(res.body.demoInterviewId).toBe('demo-int-1');
    });

    it('should reuse an existing active demo interview without creating a duplicate', async () => {
      db.query
        .mockResolvedValueOnce({
          rows: [{ id: 'demo-user-1', name: 'Demo Recruiter', email: 'demo@interviewsandbox.dev' }]
        }) // SELECT existing demo user
        .mockResolvedValueOnce({ rows: [{ id: 'demo-int-existing' }] }) // SELECT existing live demo interview
        .mockResolvedValueOnce({
          rows: [{ id: 'prob-two-sum', title: 'Two Sum', difficulty: 'EASY' }]
        }) // SELECT problems
        .mockResolvedValueOnce({ rows: [] }); // INSERT problem ON CONFLICT DO NOTHING

      const res = await request(app).post('/api/auth/demo');

      expect(res.status).toBe(200);
      expect(res.body.demoInterviewId).toBe('demo-int-existing');
      expect(res.headers['set-cookie'][0]).toMatch(/auth_token=/);
    });
  });

  describe('POST /api/auth/demo-candidate', () => {
    it('should join a live demo interview as a guest candidate', async () => {
      db.query
        .mockResolvedValueOnce({ rows: [{ id: 'demo-int-1', status: 'IN_PROGRESS' }] }) // Verify demo interview
        .mockResolvedValueOnce({
          rows: [{ id: 'guest-cand-1', name: 'Demo Candidate (abcd)', email: 'demo-candidate-abcd1234@interviewsandbox.dev' }]
        }) // INSERT guest user
        .mockResolvedValueOnce({ rows: [] }); // INSERT CANDIDATE participant

      const res = await request(app)
        .post('/api/auth/demo-candidate')
        .send({ interviewId: 'demo-int-1' });

      expect(res.status).toBe(200);
      expect(res.headers['set-cookie'][0]).toMatch(/auth_token=/);
      expect(typeof res.body.token).toBe('string');
      expect(res.body.interviewId).toBe('demo-int-1');
      expect(res.body.user.id).toBe('guest-cand-1');
    });

    it('should reject joining a non-demo interview with 403', async () => {
      db.query.mockResolvedValueOnce({ rows: [] });

      const res = await request(app)
        .post('/api/auth/demo-candidate')
        .send({ interviewId: 'private-int-1' });

      expect(res.status).toBe(403);
    });
  });

  describe('GET / (API Root Metadata Fallback)', () => {
    it('should return 200 JSON API status when frontend build is absent or in API mode', async () => {
      const res = await request(app).get('/');

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        status: 'ok',
        service: 'interviewsandbox-api',
        health: '/api/health'
      });
    });

    it('should return 200 JSON API status in production mode when frontend/dist/index.html is missing', async () => {
      const fs = require('fs');
      const existsSpy = jest.spyOn(fs, 'existsSync').mockReturnValue(false);

      const prevEnv = { ...process.env };
      process.env.NODE_ENV = 'production';
      process.env.DATABASE_URL = 'postgres://user:pass@localhost:5432/db';
      process.env.REDIS_URL = 'rediss://user:pass@localhost:6379';
      process.env.JWT_SECRET = 'prod-secret-value';
      process.env.JUDGE0_CALLBACK_SECRET = 'prod-callback-secret';

      let prodApp;
      try {
        jest.isolateModules(() => {
          jest.doMock('../routes', () => require('express').Router());
          prodApp = require('../app');
        });

        const res = await request(prodApp).get('/').set('Accept', 'text/html');
        expect(res.status).toBe(200);
        expect(res.body).toEqual({
          status: 'ok',
          service: 'interviewsandbox-api',
          health: '/api/health'
        });
      } finally {
        existsSpy.mockRestore();
        process.env = prevEnv;
      }
    });
  });
});


afterAll(async () => {
  try {
    const { redisClient, closeRedis } = require('../db/redis');
    if (redisClient && redisClient.isOpen) {
      const keys = await redisClient.keys('ratelimit:auth:*');
      if (keys.length > 0) {
        await redisClient.del(keys);
      }
    }
    await closeRedis();
  } catch (e) {}
});
