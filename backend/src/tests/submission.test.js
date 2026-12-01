const request = require('supertest');
const app = require('../app');
const db = require('../db');
const judge0Client = require('../services/judge0Client');
const jwt = require('jsonwebtoken');
const config = require('../config');

jest.mock('../services/judge0Client');
const mockIo = {
  to: jest.fn().mockReturnThis(),
  emit: jest.fn()
};
jest.mock('../socket', () => ({
  getSocketIo: jest.fn(() => mockIo)
}));

describe('Submission API', () => {
  let token;
  let user;
  let interview;
  let problem;
  let testCase;

  beforeAll(async () => {
    await db.query('DELETE FROM users');
    await db.query('DELETE FROM problems');
    await db.query('DELETE FROM interviews');

    const userRes = await db.query(
      "INSERT INTO users (email, password_hash, name) VALUES ('sub_user@test.com', 'hash', 'Sub User') RETURNING id, email"
    );
    user = userRes.rows[0];
    token = jwt.sign({ userId: user.id, email: user.email }, config.jwtSecret, { expiresIn: '1h' });

    const probRes = await db.query(
      "INSERT INTO problems (title, description, difficulty) VALUES ('Test Prob', 'Desc', 'EASY') RETURNING id"
    );
    problem = probRes.rows[0];

    const intRes = await db.query(
      "INSERT INTO interviews (title, status) VALUES ('Test Interview', 'SCHEDULED') RETURNING id"
    );
    interview = intRes.rows[0];

    await db.query(
      "INSERT INTO interview_participants (interview_id, user_id, role) VALUES ($1, $2, 'CANDIDATE')",
      [interview.id, user.id]
    );
    await db.query(
      "INSERT INTO interview_problems (interview_id, problem_id) VALUES ($1, $2)",
      [interview.id, problem.id]
    );

    const tcRes = await db.query(
      "INSERT INTO test_cases (problem_id, input, expected_output) VALUES ($1, 'in', 'out') RETURNING id",
      [problem.id]
    );
    testCase = tcRes.rows[0];
  });

  afterAll(async () => {
    await db.pool.end();
    await require('../db/redis').closeRedis();
  });

  afterEach(async () => {
    jest.clearAllMocks();
    await db.query('DELETE FROM test_cases WHERE problem_id = $1 AND id != $2', [problem.id, testCase.id]);
  });

  it('should submit code for evaluation', async () => {
    judge0Client.submitCode.mockResolvedValue('mock-sub-token-123');

    const res = await request(app)
      .post(`/api/interviews/${interview.id}/problems/${problem.id}/submit`)
      .set('Cookie', `auth_token=${token}`)
      .send({
        language: 'javascript',
        sourceCode: 'console.log("out");'
      });

    expect(res.status).toBe(202);
    expect(res.body.message).toBe('Submission accepted');
    expect(res.body.submissionId).toBeDefined();

    // Verify DB insertion
    const dbRes = await db.query('SELECT status FROM submissions WHERE id = $1', [res.body.submissionId]);
    expect(dbRes.rows[0].status).toBe('Processing');

    // Wait for the background task to complete
    let attempts = 0;
    let tcRes;
    while(attempts < 50) {
      tcRes = await db.query('SELECT judge0_token FROM submission_results WHERE submission_id = $1', [res.body.submissionId]);
      if (tcRes.rowCount > 0 && tcRes.rows.every(r => r.judge0_token === 'mock-sub-token-123')) break;
      await new Promise(r => setTimeout(r, 50));
      attempts++;
    }
    expect(tcRes.rows[0].judge0_token).toBe('mock-sub-token-123');
  });

  it('should handle judge0 submission callback', async () => {
    judge0Client.mapJudge0Status.mockReturnValue('Accepted');

    const subRes = await db.query(
      `INSERT INTO submissions (interview_id, user_id, problem_id, language, source_code, status)
       VALUES ($1, $2, $3, 'javascript', 'code', 'Processing') RETURNING id`,
      [interview.id, user.id, problem.id]
    );
    const subId = subRes.rows[0].id;

    await db.query(
      `INSERT INTO submission_results (submission_id, test_case_id, status, judge0_token)
       VALUES ($1, $2, 'Processing', 'mock-sub-token-abc')`,
      [subId, testCase.id]
    );

    const res = await request(app)
      .put('/api/executions/judge0/callback?type=submission')
      .set('x-judge0-callback-secret', config.judge0.callbackSecret)
      .send({
        token: 'mock-sub-token-abc',
        status: { id: 3 }, // 3 is accepted
        stdout: 'out\n', // plain text
        time: '0.045',
        memory: 1234
      });

    expect(res.status).toBe(200);

    const dbSubRes = await db.query('SELECT status FROM submission_results WHERE submission_id = $1', [subId]);
    expect(dbSubRes.rows[0].status).toBe('Accepted');

    // Should compute final verdict
    const finalSubRes = await db.query('SELECT status FROM submissions WHERE id = $1', [subId]);
    expect(finalSubRes.rows[0].status).toBe('Accepted');
  });

  it('should persist Wrong Answer if output mismatches expected', async () => {
    judge0Client.mapJudge0Status.mockReturnValue('Accepted');

    const subRes = await db.query(
      `INSERT INTO submissions (interview_id, user_id, problem_id, language, source_code, status)
       VALUES ($1, $2, $3, 'javascript', 'code', 'Processing') RETURNING id`,
      [interview.id, user.id, problem.id]
    );
    const subId = subRes.rows[0].id;

    await db.query(
      `INSERT INTO submission_results (submission_id, test_case_id, status, judge0_token)
       VALUES ($1, $2, 'Processing', 'mock-sub-token-mismatch')`,
      [subId, testCase.id]
    );

    const res = await request(app)
      .put('/api/executions/judge0/callback?type=submission')
      .set('x-judge0-callback-secret', config.judge0.callbackSecret)
      .send({
        token: 'mock-sub-token-mismatch',
        status: { id: 3 }, // 3 is accepted
        stdout: 'wrong_out\n', // Mismatches 'out'
        time: '0.045',
        memory: 1234
      });

    expect(res.status).toBe(200);

    const dbSubRes = await db.query('SELECT status FROM submission_results WHERE submission_id = $1', [subId]);
expect(dbSubRes.rows[0].status).toBe('Wrong Answer'); // Changed from Accepted

    const finalSubRes = await db.query('SELECT status FROM submissions WHERE id = $1', [subId]);
    expect(finalSubRes.rows[0].status).toBe('Wrong Answer');
  });

  it('should correctly decode base64 stdout "5\\n" and mark as Accepted if it matches expected', async () => {
    judge0Client.mapJudge0Status.mockReturnValue('Accepted');

    // Create a new test case for '5'
    const tc5Res = await db.query(
      "INSERT INTO test_cases (problem_id, input, expected_output) VALUES ($1, 'in5', '5') RETURNING id",
      [problem.id]
    );
    const tc5 = tc5Res.rows[0];

    const subRes = await db.query(
      `INSERT INTO submissions (interview_id, user_id, problem_id, language, source_code, status)
       VALUES ($1, $2, $3, 'javascript', 'console.log(add(2,3));', 'Processing') RETURNING id`,
      [interview.id, user.id, problem.id]
    );
    const subId = subRes.rows[0].id;

    await db.query(
      `INSERT INTO submission_results (submission_id, test_case_id, status, judge0_token)
       VALUES ($1, $2, 'Processing', 'mock-sub-token-5')`,
      [subId, tc5.id]
    );

    const res = await request(app)
      .put('/api/executions/judge0/callback?type=submission&base64=true')
      .set('x-judge0-callback-secret', config.judge0.callbackSecret)
      .send({
        token: 'mock-sub-token-5',
        status: { id: 3 }, // 3 is accepted
        stdout: 'NQo=', // base64 of "5\n"
        stderr: null, // should remain null
        compile_output: 'Y29tcGlsZWQ=', // base64 of "compiled"
        time: '0.045',
        memory: 1234
      });

    expect(res.status).toBe(200);

    const dbSubRes = await db.query('SELECT status, stdout, stderr FROM submission_results WHERE submission_id = $1', [subId]);
    expect(dbSubRes.rows[0].status).toBe('Accepted');
    expect(dbSubRes.rows[0].stdout).toBe('5\n');
    expect(dbSubRes.rows[0].stderr).toBe('compiled');

    const finalSubRes = await db.query('SELECT status FROM submissions WHERE id = $1', [subId]);
    expect(finalSubRes.rows[0].status).toBe('Accepted');
  });

  it('should NOT decode plain text that is valid Base64 when callback is declared plain text', async () => {
    judge0Client.mapJudge0Status.mockReturnValue('Accepted');

    const tcTestRes = await db.query(
      "INSERT INTO test_cases (problem_id, input, expected_output) VALUES ($1, 'in', 'test') RETURNING id",
      [problem.id]
    );
    const tcTest = tcTestRes.rows[0];

    const subRes = await db.query(
      `INSERT INTO submissions (interview_id, user_id, problem_id, language, source_code, status)
       VALUES ($1, $2, $3, 'javascript', 'console.log("test");', 'Processing') RETURNING id`,
      [interview.id, user.id, problem.id]
    );
    const subId = subRes.rows[0].id;

    await db.query(
      `INSERT INTO submission_results (submission_id, test_case_id, status, judge0_token)
       VALUES ($1, $2, 'Processing', 'mock-sub-token-test')`,
      [subId, tcTest.id]
    );

    // No base64=true in URL
    const res = await request(app)
      .put('/api/executions/judge0/callback?type=submission')
      .set('x-judge0-callback-secret', config.judge0.callbackSecret)
      .send({
        token: 'mock-sub-token-test',
        status: { id: 3 },
        stdout: 'test', // "test" is valid base64 but is intended as plain text here
        time: '0.045',
        memory: 1234
      });

    expect(res.status).toBe(200);

    const dbSubRes = await db.query('SELECT status, stdout FROM submission_results WHERE submission_id = $1', [subId]);
    expect(dbSubRes.rows[0].stdout).toBe('test'); // Remained plain text

    const finalSubRes = await db.query('SELECT status FROM submissions WHERE id = $1', [subId]);
    expect(finalSubRes.rows[0].status).toBe('Accepted'); // Because 'test' === 'test'
  });

  it('should reject callback with missing or incorrect secret', async () => {
    const res1 = await request(app)
      .put('/api/executions/judge0/callback?type=submission')
      .send({
        token: 'mock-token',
        status: { id: 3 }
      });
    expect(res1.status).toBe(403);

    const res2 = await request(app)
      .put('/api/executions/judge0/callback?type=submission')
      .set('x-judge0-callback-secret', 'wrong_secret')
      .send({
        token: 'mock-token',
        status: { id: 3 }
      });
    expect(res2.status).toBe(403);
  });

  it('should keep concurrent submissions isolated', async () => {
    // Create Submission A
    const subARes = await db.query(
      `INSERT INTO submissions (interview_id, user_id, problem_id, language, source_code, status)
       VALUES ($1, $2, $3, 'javascript', 'code A', 'Processing') RETURNING id`,
      [interview.id, user.id, problem.id]
    );
    const subAId = subARes.rows[0].id;

    await db.query(
      `INSERT INTO submission_results (submission_id, test_case_id, status, judge0_token)
       VALUES ($1, $2, 'Processing', 'token-A1')`,
      [subAId, testCase.id]
    );

    // Create Submission B
    const subBRes = await db.query(
      `INSERT INTO submissions (interview_id, user_id, problem_id, language, source_code, status)
       VALUES ($1, $2, $3, 'javascript', 'code B', 'Processing') RETURNING id`,
      [interview.id, user.id, problem.id]
    );
    const subBId = subBRes.rows[0].id;

    await db.query(
      `INSERT INTO submission_results (submission_id, test_case_id, status, judge0_token)
       VALUES ($1, $2, 'Processing', 'token-B1')`,
      [subBId, testCase.id]
    );

    // Callback for Submission A (Wrong Answer)
    judge0Client.mapJudge0Status.mockReturnValue('Wrong Answer');
    await request(app)
      .put('/api/executions/judge0/callback?type=submission')
      .set('x-judge0-callback-secret', config.judge0.callbackSecret)
      .send({ token: 'token-A1', status: { id: 4 }, stdout: 'wrong\n' });

    // Callback for Submission B (Accepted)
    judge0Client.mapJudge0Status.mockReturnValue('Accepted');
    await request(app)
      .put('/api/executions/judge0/callback?type=submission')
      .set('x-judge0-callback-secret', config.judge0.callbackSecret)
      .send({ token: 'token-B1', status: { id: 3 }, stdout: 'out\n' });

    // Verify A
    const finalA = await db.query('SELECT status FROM submissions WHERE id = $1', [subAId]);
    expect(finalA.rows[0].status).toBe('Wrong Answer');

    // Verify B
    const finalB = await db.query('SELECT status FROM submissions WHERE id = $1', [subBId]);
    expect(finalB.rows[0].status).toBe('Accepted');
  });

  it('should handle callback arriving before submitCode promise resolves (Race Condition)', async () => {
    let resolveSubmit;
    const submitPromise = new Promise((resolve) => {
      resolveSubmit = resolve;
    });
    judge0Client.submitCode.mockReturnValueOnce(submitPromise);
    judge0Client.mapJudge0Status.mockImplementation(id => id === 3 ? 'Accepted' : 'Wrong Answer');


    const raceUserRes = await db.query(
      "INSERT INTO users (email, password_hash, name) VALUES ('race_sub@test.com', 'hash', 'Race User') RETURNING id, email"
    );
    const raceUser = raceUserRes.rows[0];
    const raceToken = jwt.sign({ userId: raceUser.id, email: raceUser.email }, config.jwtSecret, { expiresIn: '1h' });
    await db.query(
      "INSERT INTO interview_participants (interview_id, user_id, role) VALUES ($1, $2, 'CANDIDATE')",
      [interview.id, raceUser.id]
    );

    const res = await request(app)
      .post(`/api/interviews/${interview.id}/problems/${problem.id}/submit`)
      .set('Cookie', `auth_token=${raceToken}`)
      .send({
        language: 'javascript',
        sourceCode: 'console.log("out");'
      });
    expect(res.status).toBe(202);

    await new Promise(r => setTimeout(r, 50));

    const subRows = await db.query('SELECT id FROM submissions WHERE status = \'Processing\' ORDER BY created_at DESC LIMIT 1');
    const submissionId = subRows.rows[0].id;

    const resRows = await db.query('SELECT id FROM submission_results WHERE submission_id = $1 AND judge0_token IS NULL', [submissionId]);
    const resultId = resRows.rows[0].id;

    const callbackRes = await request(app)
      .put('/api/executions/judge0/callback')
      .query({ secret: config.judge0.callbackSecret, type: 'submission', base64: 'true', id: resultId })
      .send({
        token: 'race-sub-token',
        status: { id: 3 },
        stdout: Buffer.from('out\n').toString('base64'),
        time: '0.010',
        memory: 1024
      });

    expect(callbackRes.status).toBe(200);

    const dbCheck1 = await db.query('SELECT status, judge0_token FROM submission_results WHERE id = $1', [resultId]);
    expect(dbCheck1.rows[0].status).toBe('Accepted');
    expect(dbCheck1.rows[0].judge0_token).toBe('race-sub-token');

    resolveSubmit('race-sub-token');

    // Wait for the background loop to finish evaluateTestCases
    await new Promise(r => setTimeout(r, 50));

    const dbCheck2 = await db.query('SELECT status, judge0_token FROM submission_results WHERE id = $1', [resultId]);
    expect(dbCheck2.rows[0].status).toBe('Accepted');
    expect(dbCheck2.rows[0].judge0_token).toBe('race-sub-token');

    const subFinal = await db.query('SELECT status FROM submissions WHERE id = $1', [submissionId]);
    expect(subFinal.rows[0].status).toBe('Accepted');
  });

  describe('Per-Test-Case Breakdown, Hidden Masking & Submissions History', () => {
    it('should emit ordered results in submission:updated and mask hidden test cases', async () => {
      judge0Client.mapJudge0Status.mockImplementation(id => (id === 3 ? 'Accepted' : 'Wrong Answer'));

      const tcSample = await db.query(
        "INSERT INTO test_cases (problem_id, input, expected_output, is_hidden, created_at) VALUES ($1, 'sample_in', 'sample_out', false, NOW() - INTERVAL '10 seconds') RETURNING id",
        [problem.id]
      );
      const tcHidden = await db.query(
        "INSERT INTO test_cases (problem_id, input, expected_output, is_hidden, created_at) VALUES ($1, 'secret_in', 'secret_out', true, NOW() - INTERVAL '5 seconds') RETURNING id",
        [problem.id]
      );

      const subRes = await db.query(
        `INSERT INTO submissions (interview_id, user_id, problem_id, language, source_code, status)
         VALUES ($1, $2, $3, 'javascript', 'solve()', 'Processing') RETURNING id`,
        [interview.id, user.id, problem.id]
      );
      const subId = subRes.rows[0].id;

      await db.query(
        `INSERT INTO submission_results (submission_id, test_case_id, status, judge0_token)
         VALUES ($1, $2, 'Processing', 'tok-sample-1'), ($1, $3, 'Processing', 'tok-hidden-1')`,
        [subId, tcSample.rows[0].id, tcHidden.rows[0].id]
      );

      // Sample fails
      await request(app)
        .put('/api/executions/judge0/callback?type=submission')
        .set('x-judge0-callback-secret', config.judge0.callbackSecret)
        .send({ token: 'tok-sample-1', status: { id: 3 }, stdout: 'wrong_sample\n', stderr: 'warn', time: '0.012', memory: 2048 });

      // Hidden passes
      await request(app)
        .put('/api/executions/judge0/callback?type=submission')
        .set('x-judge0-callback-secret', config.judge0.callbackSecret)
        .send({ token: 'tok-hidden-1', status: { id: 3 }, stdout: 'secret_out\n', stderr: 'secret_err', time: '0.025', memory: 4096 });

      const updateCalls = mockIo.emit.mock.calls.filter(c => c[0] === 'submission:updated');
      const finalCall = updateCalls[updateCalls.length - 1][1];

      expect(finalCall.submissionId).toBe(subId);
      expect(finalCall.status).toBe('Wrong Answer');
      expect(finalCall.passedCount).toBe(1);
      expect(finalCall.totalCount).toBe(2);
      expect(finalCall.results).toHaveLength(2);

      // Ordered deterministically: sample first (index 1), hidden second (index 2)
      const [sampleResult, hiddenResult] = finalCall.results;
      expect(sampleResult).toMatchObject({
        testCaseId: tcSample.rows[0].id,
        index: 1,
        status: 'Wrong Answer',
        isHidden: false,
        executionTimeMs: 12,
        memoryBytes: 2048,
        input: 'sample_in',
        expectedOutput: 'sample_out',
        actualOutput: 'wrong_sample\n',
        stderr: 'warn'
      });

      expect(hiddenResult).toEqual({
        id: expect.any(String),
        testCaseId: tcHidden.rows[0].id,
        index: 2,
        status: 'Accepted',
        isHidden: true,
        executionTimeMs: 25,
        memoryBytes: 4096,
        input: null,
        expectedOutput: null,
        actualOutput: null,
        stderr: null
      });
    });

    it('should return newest-first submissions filtered by problemId with strict hidden masking', async () => {
      const otherProbRes = await db.query(
        "INSERT INTO problems (title, description, difficulty) VALUES ('Other Prob', 'Desc 2', 'MEDIUM') RETURNING id"
      );
      const otherProblem = otherProbRes.rows[0];
      await db.query(
        'INSERT INTO interview_problems (interview_id, problem_id) VALUES ($1, $2)',
        [interview.id, otherProblem.id]
      );

      const tcSample = await db.query(
        "INSERT INTO test_cases (problem_id, input, expected_output, is_hidden, created_at) VALUES ($1, 'vis_in', 'vis_out', false, NOW() - INTERVAL '10 seconds') RETURNING id",
        [otherProblem.id]
      );
      const tcHidden = await db.query(
        "INSERT INTO test_cases (problem_id, input, expected_output, is_hidden, created_at) VALUES ($1, 'hid_in', 'hid_out', true, NOW() - INTERVAL '5 seconds') RETURNING id",
        [otherProblem.id]
      );

      const olderSub = await db.query(
        `INSERT INTO submissions (interview_id, user_id, problem_id, language, source_code, status, created_at)
         VALUES ($1, $2, $3, 'python', 'print(1)', 'Wrong Answer', NOW() - INTERVAL '2 minutes') RETURNING id`,
        [interview.id, user.id, otherProblem.id]
      );
      const newerSub = await db.query(
        `INSERT INTO submissions (interview_id, user_id, problem_id, language, source_code, status, created_at)
         VALUES ($1, $2, $3, 'javascript', 'console.log(2)', 'Accepted', NOW() - INTERVAL '1 minute') RETURNING id`,
        [interview.id, user.id, otherProblem.id]
      );

      await db.query(
        `INSERT INTO submission_results (submission_id, test_case_id, status, stdout, stderr, execution_time_ms, memory_bytes)
         VALUES ($1, $2, 'Accepted', 'vis_out', NULL, 15, 512), ($1, $3, 'Accepted', 'hid_out', 'hid_err', 20, 1024)`,
        [newerSub.rows[0].id, tcSample.rows[0].id, tcHidden.rows[0].id]
      );
      await db.query(
        `INSERT INTO submission_results (submission_id, test_case_id, status, stdout, execution_time_ms, memory_bytes)
         VALUES ($1, $2, 'Wrong Answer', 'bad', 10, 500), ($1, $3, 'Wrong Answer', 'bad_hid', 11, 510)`,
        [olderSub.rows[0].id, tcSample.rows[0].id, tcHidden.rows[0].id]
      );

      // Query filtered by problemId (as candidate)
      const res = await request(app)
        .get(`/api/interviews/${interview.id}/submissions?problemId=${otherProblem.id}`)
        .set('Cookie', `auth_token=${token}`);

      expect(res.status).toBe(200);
      expect(res.body.submissions).toHaveLength(2);

      // Newest-first ordering
      expect(res.body.submissions[0].id).toBe(newerSub.rows[0].id);
      expect(res.body.submissions[1].id).toBe(olderSub.rows[0].id);

      const first = res.body.submissions[0];
      expect(first).toMatchObject({
        id: newerSub.rows[0].id,
        problem_id: otherProblem.id,
        user_id: user.id,
        language: 'javascript',
        status: 'Accepted',
        passed_count: 2,
        total_count: 2,
        source_code: 'console.log(2)'
      });
      expect(first.created_at).toBeDefined();
      expect(first.results).toHaveLength(2);

      expect(first.results[0]).toMatchObject({
        testCaseId: tcSample.rows[0].id,
        index: 1,
        status: 'Accepted',
        isHidden: false,
        input: 'vis_in',
        expectedOutput: 'vis_out',
        actualOutput: 'vis_out',
        stderr: null
      });

      expect(first.results[1]).toEqual({
        id: expect.any(String),
        testCaseId: tcHidden.rows[0].id,
        index: 2,
        status: 'Accepted',
        isHidden: true,
        executionTimeMs: 20,
        memoryBytes: 1024,
        input: null,
        expectedOutput: null,
        actualOutput: null,
        stderr: null
      });

      // Verify interviewer ALSO gets strict hidden masking on GET /submissions
      const intUserRes = await db.query(
        "INSERT INTO users (email, password_hash, name) VALUES ('sub_interviewer@test.com', 'hash', 'Interviewer') RETURNING id, email"
      );
      const intUser = intUserRes.rows[0];
      const intToken = jwt.sign({ userId: intUser.id, email: intUser.email }, config.jwtSecret, { expiresIn: '1h' });
      await db.query(
        "INSERT INTO interview_participants (interview_id, user_id, role) VALUES ($1, $2, 'INTERVIEWER')",
        [interview.id, intUser.id]
      );

      const intRes = await request(app)
        .get(`/api/interviews/${interview.id}/submissions?problemId=${otherProblem.id}`)
        .set('Cookie', `auth_token=${intToken}`);

      expect(intRes.status).toBe(200);
      expect(intRes.body.submissions[0].results[0].input).toBe('vis_in');
      expect(intRes.body.submissions[0].results[1]).toMatchObject({
        isHidden: true,
        input: null,
        expectedOutput: null,
        actualOutput: null,
        stderr: null
      });

      await db.query('DELETE FROM problems WHERE id = $1', [otherProblem.id]);
    });
  });
});
