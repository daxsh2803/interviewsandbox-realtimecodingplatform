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

  describe('GET /api/interviews/:id/report (Strict Interviewer-Only)', () => {
    it('should reject non-participants', async () => {
      db.query.mockResolvedValueOnce({ rowCount: 0, rows: [] }); // Participant check

      const res = await request(app)
        .get(`/api/interviews/${interviewId}/report`)
        .set('Cookie', [`auth_token=${candidateToken}`]);

      expect(res.status).toBe(403);
      expect(res.body.error).toBe('User is not a participant in this interview');
    });

    it('should reject CANDIDATE with 403 on report endpoint', async () => {
      db.query.mockResolvedValueOnce({ rowCount: 1, rows: [{ role: 'CANDIDATE' }] });

      const res = await request(app)
        .get(`/api/interviews/${interviewId}/report`)
        .set('Cookie', [`auth_token=${candidateToken}`]);

      expect(res.status).toBe(403);
    });

    it('should return aggregated executive report for interviewer without exposing driver_code', async () => {
      db.query.mockImplementation((queryStr) => {
        if (queryStr.includes('FROM interview_participants') && queryStr.includes('user_id = $2')) {
          return Promise.resolve({ rowCount: 1, rows: [{ role: 'INTERVIEWER' }] });
        }
        if (queryStr.includes('FROM interviews')) {
          return Promise.resolve({
            rowCount: 1,
            rows: [{ id: interviewId, title: 'Test Interview', status: 'COMPLETED', duration_minutes: 45 }]
          });
        }
        if (queryStr.includes('FROM interview_participants p')) {
          return Promise.resolve({
            rowCount: 2,
            rows: [
              { id: 'user1', name: 'Int One', email: 'int@test.com', role: 'INTERVIEWER' },
              { id: 'user2', name: 'Cand One', email: 'cand@test.com', role: 'CANDIDATE' }
            ]
          });
        }
        if (queryStr.includes('FROM interview_problems ip')) {
          return Promise.resolve({
            rowCount: 1,
            rows: [{
              id: 'prob1',
              title: 'Two Sum',
              difficulty: 'EASY',
              language: 'python',
              starter_code: { python: 'class Solution:' }
            }]
          });
        }
        if (queryStr.includes('AS execution_count')) {
          return Promise.resolve({
            rowCount: 1,
            rows: [{
              execution_count: '5',
              submission_count: '4',
              accepted_count: '2',
              problems_attempted: '1',
              problems_solved: '1'
            }]
          });
        }
        if (queryStr.includes('FROM interview_evaluations')) {
          return Promise.resolve({
            rowCount: 1,
            rows: [{
              interview_id: interviewId,
              problem_solving: 5,
              code_quality: 4,
              edge_cases: 4,
              communication: 5,
              recommendation: 'STRONG_HIRE',
              summary_notes: 'Excellent clarity'
            }]
          });
        }
        if (queryStr.includes('FROM interviewer_notes')) {
          return Promise.resolve({ rowCount: 1, rows: [{ notes: 'Legacy note' }] });
        }
        if (queryStr.includes('FROM submissions s')) {
          return Promise.resolve({
            rowCount: 1,
            rows: [{
              id: 'sub-best',
              problem_id: 'prob1',
              language: 'python',
              source_code: 'print(1)',
              status: 'Accepted',
              passed_count: 4,
              total_count: 4,
              max_time_ms: 28,
              max_memory_bytes: 2048,
              created_at: '2026-12-07T00:00:00Z'
            }]
          });
        }
        if (queryStr.includes('DISTINCT ON (problem_id)')) {
          return Promise.resolve({
            rowCount: 1,
            rows: [{
              problem_id: 'prob1',
              code: 'def twoSum(nums, target): return [0, 1]',
              language: 'python',
              trigger_type: 'FINAL'
            }]
          });
        }
        if (queryStr.includes('COUNT(*)::int AS count FROM interview_code_snapshots')) {
          return Promise.resolve({ rowCount: 1, rows: [{ count: 12 }] });
        }
        if (queryStr.includes('FROM interview_integrity_events')) {
          return Promise.resolve({
            rowCount: 2,
            rows: [
              { id: 'ev1', event_type: 'TAB_HIDDEN', metadata: {}, created_at: '2026-12-07T00:01:00Z' },
              { id: 'ev2', event_type: 'TAB_RETURNED', metadata: { durationMs: 4000 }, created_at: '2026-12-07T00:01:04Z' }
            ]
          });
        }
        return Promise.resolve({ rowCount: 0, rows: [] });
      });

      const res = await request(app)
        .get(`/api/interviews/${interviewId}/report`)
        .set('Cookie', [`auth_token=${interviewerToken}`]);

      expect(res.status).toBe(200);
      expect(res.body.interview.title).toBe('Test Interview');
      expect(res.body.participants.length).toBe(2);
      expect(res.body.problems[0].driver_code).toBeUndefined();
      expect(res.body.problems[0].final_code).toBe('def twoSum(nums, target): return [0, 1]');
      expect(res.body.problems[0].best_submission.passed_count).toBe(4);
      expect(res.body.evaluation.recommendation).toBe('STRONG_HIRE');
      expect(res.body.evaluation.average_score).toBe(4.5);
      expect(res.body.integrity.summary).toEqual({
        tabSwitches: 1,
        windowBlurs: 0,
        largePastes: 0,
        totalAwayMs: 4000,
        totalEvents: 2
      });
      expect(res.body.playback).toEqual({ snapshotCount: 12, available: true });
      expect(res.body.stats.pass_rate).toBe(50);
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

  describe('Structured Evaluation Scorecard API', () => {
    it('should reject candidates from GET and PUT /evaluation', async () => {
      db.query.mockResolvedValueOnce({ rowCount: 1, rows: [{ role: 'CANDIDATE' }] });
      const getRes = await request(app)
        .get(`/api/interviews/${interviewId}/evaluation`)
        .set('Cookie', [`auth_token=${candidateToken}`]);
      expect(getRes.status).toBe(403);

      db.query.mockResolvedValueOnce({ rowCount: 1, rows: [{ role: 'CANDIDATE' }] });
      const putRes = await request(app)
        .put(`/api/interviews/${interviewId}/evaluation`)
        .set('Cookie', [`auth_token=${candidateToken}`])
        .send({ problem_solving: 5, recommendation: 'HIRE' });
      expect(putRes.status).toBe(403);
    });

    it('should validate ratings 1..5 and recommendation enum', async () => {
      db.query.mockResolvedValueOnce({ rowCount: 1, rows: [{ role: 'INTERVIEWER' }] });
      const badScoreRes = await request(app)
        .put(`/api/interviews/${interviewId}/evaluation`)
        .set('Cookie', [`auth_token=${interviewerToken}`])
        .send({ problem_solving: 6 });
      expect(badScoreRes.status).toBe(400);

      db.query.mockResolvedValueOnce({ rowCount: 1, rows: [{ role: 'INTERVIEWER' }] });
      const badRecRes = await request(app)
        .put(`/api/interviews/${interviewId}/evaluation`)
        .set('Cookie', [`auth_token=${interviewerToken}`])
        .send({ recommendation: 'MAYBE_LATER' });
      expect(badRecRes.status).toBe(400);
    });

    it('should upsert and return scorecard evaluation for interviewer', async () => {
      db.query
        .mockResolvedValueOnce({ rowCount: 1, rows: [{ role: 'INTERVIEWER' }] }) // role check
        .mockResolvedValueOnce({
          rowCount: 1,
          rows: [{
            interview_id: interviewId,
            problem_solving: 4,
            code_quality: 5,
            edge_cases: 4,
            communication: 5,
            recommendation: 'HIRE',
            summary_notes: 'Strong system sense'
          }]
        })
        .mockResolvedValueOnce({ rowCount: 1, rows: [] }); // interviewer_notes sync

      const res = await request(app)
        .put(`/api/interviews/${interviewId}/evaluation`)
        .set('Cookie', [`auth_token=${interviewerToken}`])
        .send({
          problem_solving: 4,
          code_quality: 5,
          edge_cases: 4,
          communication: 5,
          recommendation: 'HIRE',
          summary_notes: 'Strong system sense'
        });

      expect(res.status).toBe(200);
      expect(res.body.evaluation.recommendation).toBe('HIRE');
      expect(res.body.evaluation.average_score).toBe(4.5);
      expect(res.body.evaluation.summary_notes).toBe('Strong system sense');
    });
  });

  describe('Integrity Events & Playback APIs (Strict Interviewer-Only)', () => {
    it('should reject candidates from GET /integrity-events and GET /playback', async () => {
      db.query.mockResolvedValueOnce({ rowCount: 1, rows: [{ role: 'CANDIDATE' }] });
      const intRes = await request(app)
        .get(`/api/interviews/${interviewId}/integrity-events`)
        .set('Cookie', [`auth_token=${candidateToken}`]);
      expect(intRes.status).toBe(403);

      db.query.mockResolvedValueOnce({ rowCount: 1, rows: [{ role: 'CANDIDATE' }] });
      const playRes = await request(app)
        .get(`/api/interviews/${interviewId}/playback`)
        .set('Cookie', [`auth_token=${candidateToken}`]);
      expect(playRes.status).toBe(403);
    });

    it('should return chronological integrity events and computed summary for interviewer', async () => {
      db.query
        .mockResolvedValueOnce({ rowCount: 1, rows: [{ role: 'INTERVIEWER' }] })
        .mockResolvedValueOnce({
          rowCount: 3,
          rows: [
            { id: 'e1', event_type: 'TAB_HIDDEN', metadata: {}, created_at: '2026-12-07T00:00:00Z' },
            { id: 'e2', event_type: 'TAB_RETURNED', metadata: { durationMs: 14000 }, created_at: '2026-12-07T00:00:14Z' },
            { id: 'e3', event_type: 'LARGE_PASTE', metadata: { charCount: 412, lineCount: 18, preview: 'function solve() {}' }, created_at: '2026-12-07T00:01:00Z' }
          ]
        });

      const res = await request(app)
        .get(`/api/interviews/${interviewId}/integrity-events`)
        .set('Cookie', [`auth_token=${interviewerToken}`]);

      expect(res.status).toBe(200);
      expect(res.body.events).toHaveLength(3);
      expect(res.body.summary).toEqual({
        tabSwitches: 1,
        windowBlurs: 0,
        largePastes: 1,
        totalAwayMs: 14000,
        totalEvents: 3
      });
    });

    it('should return ordered snapshots and integrity events on GET /playback', async () => {
      db.query
        .mockResolvedValueOnce({ rowCount: 1, rows: [{ role: 'INTERVIEWER' }] })
        .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: interviewId, title: 'Live Demo', status: 'COMPLETED' }] })
        .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 'prob-1', title: 'Two Sum', language: 'javascript' }] })
        .mockResolvedValueOnce({
          rowCount: 2,
          rows: [
            { id: 's1', problem_id: 'prob-1', code: 'const a = 1;', language: 'javascript', trigger_type: 'INTERVAL', metadata: {}, created_at: '2026-12-07T00:00:10Z' },
            { id: 's2', problem_id: 'prob-1', code: 'const a = 2;', language: 'javascript', trigger_type: 'RUN', metadata: { executionId: 'ex-1' }, created_at: '2026-12-07T00:00:25Z' }
          ]
        })
        .mockResolvedValueOnce({
          rowCount: 1,
          rows: [
            { id: 'e1', event_type: 'TAB_HIDDEN', metadata: {}, created_at: '2026-12-07T00:00:15Z' }
          ]
        });

      const res = await request(app)
        .get(`/api/interviews/${interviewId}/playback?problemId=prob-1`)
        .set('Cookie', [`auth_token=${interviewerToken}`]);

      expect(res.status).toBe(200);
      expect(res.body.snapshots).toHaveLength(2);
      expect(res.body.integrityEvents).toHaveLength(1);
      expect(res.body.problems[0].id).toBe('prob-1');
    });
  });
});


afterAll(async () => { await require('../db/redis').closeRedis(); });
