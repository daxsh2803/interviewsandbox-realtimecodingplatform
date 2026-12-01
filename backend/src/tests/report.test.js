const db = require('../db');
const request = require('supertest');
const app = require('../app');
const jwt = require('jsonwebtoken');
const config = require('../config');

jest.mock('../db', () => ({
  query: jest.fn()
}));

describe('Report and History API', () => {
  const interviewerToken = jwt.sign({ userId: 'interviewer-1' }, config.jwtSecret);
  const candidateToken = jwt.sign({ userId: 'candidate-1' }, config.jwtSecret);
  const interviewId = 'int-1';

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('GET /api/interviews/:id/report', () => {
    it('should reject non-participants', async () => {
      db.query.mockResolvedValueOnce({ rowCount: 0, rows: [] }); // Participant check

      const res = await request(app)
        .get(`/api/interviews/${interviewId}/report`)
        .set('Cookie', [`auth_token=${candidateToken}`]);

      expect(res.status).toBe(403);
      expect(res.body.error).toBe('User is not a participant in this interview');
    });

    it('should return full report for interviewer without exposing driver_code', async () => {
      db.query
        .mockResolvedValueOnce({ rowCount: 1, rows: [{ role: 'INTERVIEWER' }] }) // Participant check
        .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: interviewId, title: 'Test Interview', status: 'COMPLETED' }] }) // Interview metadata
        .mockResolvedValueOnce({ rowCount: 2, rows: [
          { id: 'user1', name: 'Int One', email: 'int@test.com', role: 'INTERVIEWER' },
          { id: 'user2', name: 'Cand One', email: 'cand@test.com', role: 'CANDIDATE' }
        ] }) // Participants
        .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 'prob1', title: 'Two Sum', difficulty: 'EASY', starter_code: { javascript: '// starter' } }] }) // Problems
        .mockResolvedValueOnce({ rowCount: 1, rows: [{ execution_count: '5', submission_count: '4', accepted_count: '2', problems_attempted: '1', problems_solved: '1' }] }) // Stats
        .mockResolvedValueOnce({ rowCount: 1, rows: [{ notes: 'Good candidate' }] }); // Notes

      const res = await request(app)
        .get(`/api/interviews/${interviewId}/report`)
        .set('Cookie', [`auth_token=${interviewerToken}`]);

      expect(res.status).toBe(200);
      expect(res.body.interview.title).toBe('Test Interview');
      expect(res.body.participants.length).toBe(2);
      expect(res.body.problems[0].driver_code).toBeUndefined();
      expect(res.body.stats).toEqual({
        execution_count: 5,
        submission_count: 4,
        accepted_count: 2,
        problems_attempted: 1,
        problems_solved: 1,
        problems_assigned: 1,
        pass_rate: 50
      });
      expect(res.body.notes).toBe('Good candidate');
    });

    it('should return candidate-safe report for candidate without notes or driver_code', async () => {
      db.query
        .mockResolvedValueOnce({ rowCount: 1, rows: [{ role: 'CANDIDATE' }] }) // Participant check
        .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: interviewId, title: 'Test Interview', status: 'COMPLETED' }] }) // Interview metadata
        .mockResolvedValueOnce({ rowCount: 2, rows: [
          { id: 'user1', role: 'INTERVIEWER' },
          { id: 'user2', role: 'CANDIDATE' }
        ] }) // Participants
        .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 'prob1', title: 'Two Sum', difficulty: 'EASY' }] }) // Problems
        .mockResolvedValueOnce({ rowCount: 1, rows: [{ execution_count: '5', submission_count: '2', accepted_count: '1', problems_attempted: '1', problems_solved: '1' }] }); // Stats

      const res = await request(app)
        .get(`/api/interviews/${interviewId}/report`)
        .set('Cookie', [`auth_token=${candidateToken}`]);

      expect(res.status).toBe(200);
      expect(res.body.notes).toBeUndefined(); // Notes are hidden from candidate
      expect(res.body.problems[0].driver_code).toBeUndefined();
      expect(res.body.stats.pass_rate).toBe(50);
      // Notes table was never queried for candidate
      expect(db.query).toHaveBeenCalledTimes(5);
    });
  });

  describe('GET /api/interviews/:id/submissions', () => {
    it('should filter candidate submissions and mask hidden test cases with default pagination', async () => {
      db.query
        .mockResolvedValueOnce({ rowCount: 1, rows: [{ role: 'CANDIDATE' }] }) // Participant check
        .mockResolvedValueOnce({ rowCount: 1, rows: [{ count: '1' }] }) // Count query
        .mockResolvedValueOnce({ rowCount: 1, rows: [
          {
            id: 'sub-1',
            problem_id: 'prob-1',
            language: 'python',
            status: 'Accepted',
            source_code: 'print("Hello")',
            created_at: '2026-09-26T00:00:00Z',
            user_id: 'candidate-1',
            passed_count: '1',
            total_count: '1'
          }
        ] }) // Submissions query
        .mockResolvedValueOnce({ rowCount: 1, rows: [
          {
            id: 'res-1',
            submission_id: 'sub-1',
            test_case_id: 'tc-1',
            status: 'Accepted',
            execution_time_ms: 10,
            memory_bytes: 100,
            is_hidden: true,
            input: 'hidden_in',
            expected_output: 'hidden_out',
            stdout: 'hidden_out',
            stderr: 'hidden_err'
          }
        ] }); // Results query

      const res = await request(app)
        .get(`/api/interviews/${interviewId}/submissions`)
        .set('Cookie', [`auth_token=${candidateToken}`]);

      expect(res.status).toBe(200);
      expect(res.body.submissions.length).toBe(1);
      expect(res.body.pagination.page).toBe(1);
      expect(res.body.pagination.limit).toBe(50);
      expect(res.body.pagination.total).toBe(1);

      const sub = res.body.submissions[0];
      expect(sub.source_code).toBe('print("Hello")');
      expect(sub.passed_count).toBe(1);
      expect(sub.total_count).toBe(1);

      const result = sub.results[0];
      expect(result.status).toBe('Accepted');
      expect(result.isHidden).toBe(true);
      expect(result.input).toBeNull(); // Hidden data strictly masked
      expect(result.expectedOutput).toBeNull();
      expect(result.actualOutput).toBeNull();
      expect(result.stderr).toBeNull();
    });

    it('should allow interviewer to see all submissions with sample details while masking hidden test cases', async () => {
      db.query
        .mockResolvedValueOnce({ rowCount: 1, rows: [{ role: 'INTERVIEWER' }] }) // Participant check
        .mockResolvedValueOnce({ rowCount: 1, rows: [{ count: '1' }] }) // Count query
        .mockResolvedValueOnce({ rowCount: 1, rows: [
          {
            id: 'sub-1',
            problem_id: 'prob-1',
            language: 'python',
            status: 'Wrong Answer',
            source_code: 'print("WA")',
            created_at: '2026-09-26T00:00:00Z',
            user_id: 'candidate-1',
            passed_count: '1',
            total_count: '2'
          }
        ] }) // Submissions query
        .mockResolvedValueOnce({ rowCount: 2, rows: [
          {
            id: 'res-sample',
            submission_id: 'sub-1',
            test_case_id: 'tc-sample',
            status: 'Wrong Answer',
            execution_time_ms: 10,
            memory_bytes: 100,
            is_hidden: false,
            input: 'sample_in',
            expected_output: 'sample_out',
            stdout: 'WA',
            stderr: ''
          },
          {
            id: 'res-hidden',
            submission_id: 'sub-1',
            test_case_id: 'tc-hidden',
            status: 'Accepted',
            execution_time_ms: 12,
            memory_bytes: 128,
            is_hidden: true,
            input: 'hidden_in',
            expected_output: 'hidden_out',
            stdout: 'hidden_out',
            stderr: null
          }
        ] }); // Results query

      const res = await request(app)
        .get(`/api/interviews/${interviewId}/submissions?page=2&limit=5`)
        .set('Cookie', [`auth_token=${interviewerToken}`]);

      expect(res.status).toBe(200);
      expect(res.body.pagination.page).toBe(2);
      expect(res.body.pagination.limit).toBe(5);

      const sub = res.body.submissions[0];
      expect(sub.results).toHaveLength(2);

      const sampleResult = sub.results[0];
      expect(sampleResult.isHidden).toBe(false);
      expect(sampleResult.input).toBe('sample_in');
      expect(sampleResult.expectedOutput).toBe('sample_out');
      expect(sampleResult.actualOutput).toBe('WA');

      const hiddenResult = sub.results[1];
      expect(hiddenResult.isHidden).toBe(true);
      expect(hiddenResult.input).toBeNull();
      expect(hiddenResult.expectedOutput).toBeNull();
      expect(hiddenResult.actualOutput).toBeNull();
      expect(hiddenResult.stderr).toBeNull();
    });
  });

  describe('Interviewer Notes API', () => {
    it('should reject candidate from viewing notes', async () => {
      db.query.mockResolvedValueOnce({ rowCount: 1, rows: [{ role: 'CANDIDATE' }] }); // Participant check

      const res = await request(app)
        .get(`/api/interviews/${interviewId}/notes`)
        .set('Cookie', [`auth_token=${candidateToken}`]);

      expect(res.status).toBe(403);
    });

    it('should reject candidate from modifying notes', async () => {
      db.query.mockResolvedValueOnce({ rowCount: 1, rows: [{ role: 'CANDIDATE' }] }); // Participant check

      const res = await request(app)
        .put(`/api/interviews/${interviewId}/notes`)
        .set('Cookie', [`auth_token=${candidateToken}`])
        .send({ notes: 'Hack' });

      expect(res.status).toBe(403);
    });

    it('should allow interviewer to upsert notes', async () => {
      db.query
        .mockResolvedValueOnce({ rowCount: 1, rows: [{ role: 'INTERVIEWER' }] }) // Participant check
        .mockResolvedValueOnce({ rowCount: 1, rows: [] }); // Upsert

      const res = await request(app)
        .put(`/api/interviews/${interviewId}/notes`)
        .set('Cookie', [`auth_token=${interviewerToken}`])
        .send({ notes: 'Updated notes' });

      expect(res.status).toBe(200);
      expect(res.body.notes).toBe('Updated notes');
    });
  });

  describe('IDOR / Cross-Interview Tests', () => {
    it('should reject access to report if user is not a participant of the interview', async () => {
      // Simulate IDOR: Interviewer of another interview tries to access this interview
      db.query.mockResolvedValueOnce({ rowCount: 0, rows: [] }); // Participant check returns empty

      const res = await request(app)
        .get(`/api/interviews/${interviewId}/report`)
        .set('Cookie', [`auth_token=${interviewerToken}`]);

      expect(res.status).toBe(403);
    });

    it('should reject access to snapshots if user is not a participant', async () => {
      db.query.mockResolvedValueOnce({ rowCount: 0, rows: [] });

      const res = await request(app)
        .get(`/api/interviews/${interviewId}/snapshots`)
        .set('Cookie', [`auth_token=${candidateToken}`]);

      expect(res.status).toBe(403);
    });
  });
});


afterAll(async () => { await require('../db/redis').closeRedis(); });
