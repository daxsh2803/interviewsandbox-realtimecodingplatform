const request = require('supertest');
const app = require('../app');
const db = require('../db');
const jwt = require('jsonwebtoken');
const config = require('../config');

jest.mock('../db', () => ({
  query: jest.fn(),
}));

describe('Problem Endpoints', () => {
  let token;

  beforeAll(() => {
    token = jwt.sign({ userId: '1', email: 'test@test.com' }, config.jwtSecret);
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  const authHeader = (req) => req.set('Cookie', [`auth_token=${token}`]);

  describe('POST /api/problems', () => {
    it('should create a problem successfully', async () => {
      db.query.mockResolvedValueOnce({
        rows: [{ id: '1', title: 'Two Sum', description: 'desc', difficulty: 'EASY', created_by: '1' }]
      });

      const res = await authHeader(request(app).post('/api/problems'))
        .send({ title: 'Two Sum', description: 'desc', difficulty: 'EASY' });

      expect(res.status).toBe(201);
      expect(res.body.problem.id).toBe('1');
      expect(db.query).toHaveBeenCalledWith(
        expect.any(String),
        ['Two Sum', 'desc', 'EASY', '1']
      );
    });

    it('client-supplied created_by cannot override the authenticated user', async () => {
      db.query.mockResolvedValueOnce({
        rows: [{ id: '1', title: 'Two Sum', description: 'desc', difficulty: 'EASY', created_by: '1' }]
      });

      const res = await authHeader(request(app).post('/api/problems'))
        .send({ title: 'Two Sum', description: 'desc', difficulty: 'EASY', created_by: '999' });

      expect(res.status).toBe(201);
      expect(db.query).toHaveBeenCalledWith(
        expect.any(String),
        ['Two Sum', 'desc', 'EASY', '1'] // Still uses '1' from JWT
      );
    });

    it('should reject invalid difficulty', async () => {
      const res = await authHeader(request(app).post('/api/problems'))
        .send({ title: 'Two Sum', description: 'desc', difficulty: 'INVALID' });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe('Difficulty must be EASY, MEDIUM, or HARD');
    });

    it('should create a problem with optional starter_code without exposing driver_code', async () => {
      const starterCode = {
        javascript: 'function solve() {}',
        python: 'def solve():\n    pass',
        cpp: '   '
      };
      db.query.mockResolvedValueOnce({
        rows: [{
          id: '1',
          title: 'Custom Problem',
          description: 'desc',
          difficulty: 'MEDIUM',
          created_by: '1',
          starter_code: {
            javascript: 'function solve() {}',
            python: 'def solve():\n    pass'
          }
        }]
      });

      const res = await authHeader(request(app).post('/api/problems'))
        .send({
          title: '  Custom Problem  ',
          description: 'desc',
          difficulty: 'MEDIUM',
          starter_code: starterCode
        });

      expect(res.status).toBe(201);
      expect(res.body.problem.starter_code).toEqual({
        javascript: 'function solve() {}',
        python: 'def solve():\n    pass'
      });
      expect(res.body.problem.driver_code).toBeUndefined();
      expect(db.query).toHaveBeenCalledWith(
        expect.stringContaining('starter_code'),
        [
          'Custom Problem',
          'desc',
          'MEDIUM',
          '1',
          JSON.stringify({
            javascript: 'function solve() {}',
            python: 'def solve():\n    pass'
          })
        ]
      );
    });

    it('should reject non-object starter_code', async () => {
      const res = await authHeader(request(app).post('/api/problems'))
        .send({ title: 'Bad', description: 'desc', difficulty: 'EASY', starter_code: 'not-an-object' });

      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(/starter_code/i);
    });

    it('should reject invalid test_cases with missing input or expected_output', async () => {
      const res = await authHeader(request(app).post('/api/problems'))
        .send({
          title: 'Bad TC',
          description: 'desc',
          difficulty: 'EASY',
          test_cases: [{ input: '   ', expected_output: '1', is_hidden: false }]
        });

      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(/test_cases/i);
    });

    it('should create a problem with constraints and test_cases', async () => {
      db.query
        .mockResolvedValueOnce({
          rows: [{
            id: 'prob-tc-1',
            title: 'Sum Two',
            description: 'Add two numbers',
            difficulty: 'EASY',
            created_by: '1',
            constraints: '1 <= a, b <= 100'
          }]
        })
        .mockResolvedValueOnce({
          rows: [{ id: 'tc-1', input: '1 2', expected_output: '3', is_hidden: false }]
        })
        .mockResolvedValueOnce({
          rows: [{ id: 'tc-2', input: '10 20', expected_output: '30', is_hidden: true }]
        });

      const res = await authHeader(request(app).post('/api/problems'))
        .send({
          title: 'Sum Two',
          description: 'Add two numbers',
          difficulty: 'EASY',
          constraints: '1 <= a, b <= 100',
          test_cases: [
            { input: '1 2', expected_output: '3', is_hidden: false },
            { input: '10 20', expected_output: '30', is_hidden: true }
          ]
        });

      expect(res.status).toBe(201);
      expect(res.body.problem.constraints).toBe('1 <= a, b <= 100');
      expect(res.body.problem.test_cases).toHaveLength(2);
      expect(res.body.problem.driver_code).toBeUndefined();
    });

    it('should create a problem with optional driver_code including c language', async () => {
      const driverCode = {
        javascript: '{{USER_CODE}}\nconsole.log(solve());',
        c: '#include <stdio.h>\n{{USER_CODE}}\nint main() { return 0; }'
      };
      db.query.mockResolvedValueOnce({
        rows: [{
          id: 'prob-driver-1',
          title: 'Merge Intervals',
          description: 'Merge overlapping intervals',
          difficulty: 'MEDIUM',
          created_by: '1',
          starter_code: { javascript: 'function merge(intervals) {}' },
          driver_code: driverCode
        }]
      });

      const res = await authHeader(request(app).post('/api/problems'))
        .send({
          title: 'Merge Intervals',
          description: 'Merge overlapping intervals',
          difficulty: 'MEDIUM',
          starter_code: { javascript: 'function merge(intervals) {}' },
          driver_code: driverCode
        });

      expect(res.status).toBe(201);
      expect(res.body.problem.driver_code).toEqual(driverCode);
    });

    it('should reject non-object driver_code with 400', async () => {
      const res = await authHeader(request(app).post('/api/problems'))
        .send({
          title: 'Bad Driver',
          description: 'desc',
          difficulty: 'EASY',
          driver_code: 'not-an-object'
        });

      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(/driver_code/i);
    });

    it('should reject unknown language keys in starter_code or driver_code with 400', async () => {
      const resStarter = await authHeader(request(app).post('/api/problems'))
        .send({
          title: 'Bad Lang',
          description: 'desc',
          difficulty: 'EASY',
          starter_code: { ruby: 'puts 1' }
        });
      expect(resStarter.status).toBe(400);
      expect(resStarter.body.error).toMatch(/Unsupported language key/i);

      const resDriver = await authHeader(request(app).post('/api/problems'))
        .send({
          title: 'Bad Lang Driver',
          description: 'desc',
          difficulty: 'EASY',
          driver_code: { rust: 'fn main() {}' }
        });
      expect(resDriver.status).toBe(400);
      expect(resDriver.body.error).toMatch(/Unsupported language key/i);
    });
  });

  describe('GET /api/problems', () => {
    it('should get all problems with default pagination', async () => {
      db.query.mockResolvedValueOnce({
        rows: [{ id: '1', starter_code: { javascript: '// starter' } }]
      }); // SELECT problems
      db.query.mockResolvedValueOnce({ rows: [{ count: '1' }] }); // SELECT COUNT

      const res = await authHeader(request(app).get('/api/problems'));

      expect(res.status).toBe(200);
      expect(res.body.problems.length).toBe(1);
      expect(res.body.problems[0].starter_code).toBeDefined();
      expect(res.body.problems[0].driver_code).toBeUndefined();
      expect(res.body.pagination.page).toBe(1);
      expect(res.body.pagination.limit).toBe(50);
      expect(res.body.pagination.total).toBe(1);
    });

    it('should respect custom page and limit, and cap excessive limit', async () => {
      db.query.mockResolvedValueOnce({ rows: [{ id: '1' }] }); // SELECT problems
      db.query.mockResolvedValueOnce({ rows: [{ count: '1' }] }); // SELECT COUNT

      const res = await authHeader(request(app).get('/api/problems?page=2&limit=500'));

      expect(res.status).toBe(200);
      expect(res.body.pagination.page).toBe(2);
      expect(res.body.pagination.limit).toBe(100); // capped at 100
    });
  });

  describe('GET /api/problems/:id', () => {
    it('should get a problem by id', async () => {
      db.query.mockResolvedValueOnce({
        rows: [{ id: '1', starter_code: { javascript: '// starter' } }]
      });

      const res = await authHeader(request(app).get('/api/problems/1'));

      expect(res.status).toBe(200);
      expect(res.body.problem.id).toBe('1');
      expect(res.body.problem.starter_code).toBeDefined();
      expect(res.body.problem.driver_code).toBeUndefined();
    });

    it('should return 404 for nonexistent problem', async () => {
      db.query.mockResolvedValueOnce({ rows: [] });

      const res = await authHeader(request(app).get('/api/problems/999'));

      expect(res.status).toBe(404);
    });

    it('should redact hidden test cases and driver_code when caller is not the problem owner', async () => {
      db.query
        .mockResolvedValueOnce({
          rows: [{
            id: 'prob-other',
            created_by: 'other-user',
            title: 'Secret',
            driver_code: { javascript: '{{USER_CODE}}\nconsole.log(1);' }
          }]
        })
        .mockResolvedValueOnce({
          rows: [{ id: 'tc-pub', input: '1 2', expected_output: '3', is_hidden: false }]
        });

      const res = await authHeader(request(app).get('/api/problems/prob-other'));

      expect(res.status).toBe(200);
      expect(res.body.problem.driver_code).toBeUndefined();
      expect(db.query).toHaveBeenLastCalledWith(
        expect.stringContaining('is_hidden = false'),
        ['prob-other']
      );
      expect(res.body.problem.test_cases).toHaveLength(1);
    });

    it('should return both public and hidden test cases and driver_code for the problem owner', async () => {
      db.query
        .mockResolvedValueOnce({
          rows: [{
            id: 'prob-owned',
            created_by: '1',
            title: 'Owned',
            driver_code: { javascript: '{{USER_CODE}}\nconsole.log(1);' }
          }]
        })
        .mockResolvedValueOnce({
          rows: [
            { id: 'tc-pub', input: '1 2', expected_output: '3', is_hidden: false },
            { id: 'tc-hid', input: '9 9', expected_output: '18', is_hidden: true }
          ]
        });

      const res = await authHeader(request(app).get('/api/problems/prob-owned'));

      expect(res.status).toBe(200);
      expect(res.body.problem.driver_code).toEqual({ javascript: '{{USER_CODE}}\nconsole.log(1);' });
      expect(res.body.problem.test_cases).toHaveLength(2);
      expect(db.query).toHaveBeenLastCalledWith(
        expect.not.stringContaining('is_hidden = false'),
        ['prob-owned']
      );
    });
  });

  describe('PUT /api/problems/:id', () => {
    it('should update a problem when user is owner', async () => {
      // 1. SELECT checkRes
      db.query.mockResolvedValueOnce({ rows: [{ created_by: '1' }] });
      // 2. UPDATE result
      db.query.mockResolvedValueOnce({
        rows: [{ id: '1', title: 'Updated' }]
      });

      const res = await authHeader(request(app).put('/api/problems/1'))
        .send({ title: 'Updated', description: 'desc', difficulty: 'EASY' });

      expect(res.status).toBe(200);
      expect(res.body.problem.title).toBe('Updated');
    });

    it('should update starter_code when provided by owner without leaking driver_code', async () => {
      db.query.mockResolvedValueOnce({ rows: [{ created_by: '1' }] });
      db.query.mockResolvedValueOnce({
        rows: [{
          id: '1',
          title: 'Updated',
          description: 'desc',
          difficulty: 'HARD',
          starter_code: { javascript: 'const x = 1;' }
        }]
      });

      const res = await authHeader(request(app).put('/api/problems/1'))
        .send({
          title: 'Updated',
          description: 'desc',
          difficulty: 'HARD',
          starter_code: { javascript: 'const x = 1;' }
        });

      expect(res.status).toBe(200);
      expect(res.body.problem.starter_code).toEqual({ javascript: 'const x = 1;' });
      expect(res.body.problem.driver_code).toBeUndefined();
      expect(db.query).toHaveBeenLastCalledWith(
        expect.stringContaining('starter_code = $4::jsonb'),
        ['Updated', 'desc', 'HARD', JSON.stringify({ javascript: 'const x = 1;' }), '1']
      );
    });

    it('should update driver_code when provided by owner', async () => {
      const driver = { python: 'import sys\n{{USER_CODE}}\nprint(solve())' };
      db.query.mockResolvedValueOnce({ rows: [{ created_by: '1' }] });
      db.query.mockResolvedValueOnce({
        rows: [{
          id: '1',
          title: 'Updated',
          description: 'desc',
          difficulty: 'MEDIUM',
          driver_code: driver
        }]
      });

      const res = await authHeader(request(app).put('/api/problems/1'))
        .send({
          title: 'Updated',
          description: 'desc',
          difficulty: 'MEDIUM',
          driver_code: driver
        });

      expect(res.status).toBe(200);
      expect(res.body.problem.driver_code).toEqual(driver);
      expect(db.query).toHaveBeenLastCalledWith(
        expect.stringContaining('driver_code = $4::jsonb'),
        ['Updated', 'desc', 'MEDIUM', JSON.stringify(driver), '1']
      );
    });

    it('should return 403 if non-owner tries to update', async () => {
      // 1. SELECT checkRes
      db.query.mockResolvedValueOnce({ rows: [{ created_by: '2' }] }); // Different user

      const res = await authHeader(request(app).put('/api/problems/1'))
        .send({ title: 'Updated', description: 'desc', difficulty: 'EASY' });

      expect(res.status).toBe(403);
      expect(res.body.error).toBe('Not authorized to update this problem');
    });

    it('should return 404 for nonexistent problem on update', async () => {
      db.query.mockResolvedValueOnce({ rows: [] }); // Not found

      const res = await authHeader(request(app).put('/api/problems/1'))
        .send({ title: 'Updated', description: 'desc', difficulty: 'EASY' });

      expect(res.status).toBe(404);
    });
  });

  describe('DELETE /api/problems/:id', () => {
    it('should delete a problem when user is owner', async () => {
      // 1. SELECT checkRes
      db.query.mockResolvedValueOnce({ rows: [{ created_by: '1' }] });
      // 2. DELETE result
      db.query.mockResolvedValueOnce({ rows: [] });

      const res = await authHeader(request(app).delete('/api/problems/1'));

      expect(res.status).toBe(200);
    });

    it('should return 403 if non-owner tries to delete', async () => {
      // 1. SELECT checkRes
      db.query.mockResolvedValueOnce({ rows: [{ created_by: '2' }] }); // Different user

      const res = await authHeader(request(app).delete('/api/problems/1'));

      expect(res.status).toBe(403);
      expect(res.body.error).toBe('Not authorized to delete this problem');
    });

    it('should return 404 for nonexistent problem on delete', async () => {
      db.query.mockResolvedValueOnce({ rows: [] }); // Not found

      const res = await authHeader(request(app).delete('/api/problems/1'));

      expect(res.status).toBe(404);
    });
  });
});


afterAll(async () => { await require('../db/redis').closeRedis(); });
