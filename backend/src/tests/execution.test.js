const request = require('supertest');
const app = require('../app');
const db = require('../db');
const judge0Client = require('../services/judge0Client');
const jwt = require('jsonwebtoken');
const config = require('../config');

jest.mock('../services/judge0Client');
jest.mock('../socket', () => ({
  getSocketIo: jest.fn(() => ({
    to: jest.fn().mockReturnThis(),
    emit: jest.fn()
  }))
}));

describe('Execution API', () => {
  let token;
  let user;
  let interview;
  let problem;

  beforeAll(async () => {
    await db.query('DELETE FROM users');
    await db.query('DELETE FROM problems');
    await db.query('DELETE FROM interviews');
    
    // Create User
    const userRes = await db.query(
      "INSERT INTO users (email, password_hash, name) VALUES ('exec_user@test.com', 'hash', 'Exec User') RETURNING id, email"
    );
    user = userRes.rows[0];
    token = jwt.sign({ userId: user.id, email: user.email }, config.jwtSecret, { expiresIn: '1h' });

    // Create Problem
    const probRes = await db.query(
      "INSERT INTO problems (title, description, difficulty) VALUES ('Test Prob', 'Desc', 'EASY') RETURNING id"
    );
    problem = probRes.rows[0];

    // Create Interview
    const intRes = await db.query(
      "INSERT INTO interviews (title, status) VALUES ('Test Interview', 'SCHEDULED') RETURNING id"
    );
    interview = intRes.rows[0];

    // Link user and problem
    await db.query(
      "INSERT INTO interview_participants (interview_id, user_id, role) VALUES ($1, $2, 'CANDIDATE')",
      [interview.id, user.id]
    );
    await db.query(
      "INSERT INTO interview_problems (interview_id, problem_id) VALUES ($1, $2)",
      [interview.id, problem.id]
    );
  });

  afterAll(async () => {
    require('../services/judge0PollingService').stopAllPolling();
    await new Promise(r => setTimeout(r, 50));
    await db.pool.end();
    await require('../db/redis').closeRedis();
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  beforeEach(async () => {
    const { redisClient } = require('../db/redis');
    if (redisClient && redisClient.isOpen && user) {
      await redisClient.del(`ratelimit:execute:${user.id}`);
    }
  });

  it('should submit code for execution', async () => {
    judge0Client.submitCode.mockResolvedValue('mock-token-123');

    const res = await request(app)
      .post(`/api/interviews/${interview.id}/execute`)
      .set('Cookie', `auth_token=${token}`)
      .send({
        problemId: problem.id,
        language: 'javascript',
        sourceCode: 'console.log("hello");'
      });

    expect(res.status).toBe(202);
    expect(res.body.message).toBe('Execution submitted');
    expect(res.body.executionId).toBeDefined();

    // Verify DB insertion
    const dbRes = await db.query('SELECT status, judge0_token FROM code_executions WHERE id = $1', [res.body.executionId]);
    expect(dbRes.rows[0].status).toBe('Processing');
    
    // Wait for the async background token update to happen
    let attempts = 0;
    let dbRes2;
    while(attempts < 50) {
      dbRes2 = await db.query('SELECT judge0_token FROM code_executions WHERE id = $1', [res.body.executionId]);
      if (dbRes2.rows[0].judge0_token === 'mock-token-123') break;
      await new Promise(r => setTimeout(r, 50));
      attempts++;
    }
    expect(dbRes2.rows[0].judge0_token).toBe('mock-token-123');
  });

  it('should handle judge0 callback', async () => {
    judge0Client.mapJudge0Status.mockReturnValue('Accepted');

    // Manually insert an execution waiting for callback
    const execRes = await db.query(
      `INSERT INTO code_executions (interview_id, user_id, problem_id, language, source_code, status, judge0_token) 
       VALUES ($1, $2, $3, 'javascript', 'code', 'Processing', 'mock-token-abc') RETURNING id`,
      [interview.id, user.id, problem.id]
    );
    const execId = execRes.rows[0].id;

    const res = await request(app)
      .put('/api/executions/judge0/callback?base64=true')
      .set('x-judge0-callback-secret', config.judge0.callbackSecret)
      .send({
        token: 'mock-token-abc',
        status: { id: 3 }, // 3 is accepted
        stdout: 'aGVsbG8=', // base64 of 'hello'
        stderr: null, // should remain null
        compile_output: null,
        time: '0.045',
        memory: 1234
      });

    expect(res.status).toBe(200);

    const dbRes = await db.query('SELECT status, stdout, stderr, execution_time_ms FROM code_executions WHERE id = $1', [execId]);
    expect(dbRes.rows[0].status).toBe('Accepted');
    expect(dbRes.rows[0].stdout).toBe('hello');
    expect(dbRes.rows[0].stderr).toBeNull();
    expect(dbRes.rows[0].execution_time_ms).toBe(45); // 0.045 * 1000
  });

  it('should NOT decode plain text that is valid Base64 when callback is declared plain text', async () => {
    judge0Client.mapJudge0Status.mockReturnValue('Accepted');

    const execRes = await db.query(
      `INSERT INTO code_executions (interview_id, user_id, problem_id, language, source_code, status, judge0_token)
       VALUES ($1, $2, $3, 'javascript', 'code', 'Processing', 'mock-token-test') RETURNING id`,
      [interview.id, user.id, problem.id]
    );
    const execId = execRes.rows[0].id;

    const res = await request(app)
      .put('/api/executions/judge0/callback')
      .set('x-judge0-callback-secret', config.judge0.callbackSecret)
      .send({
        token: 'mock-token-test',
        status: { id: 3 },
        stdout: 'test' // valid base64 but intended as plain text
      });

    expect(res.status).toBe(200);

    const dbRes = await db.query('SELECT stdout FROM code_executions WHERE id = $1', [execId]);
    expect(dbRes.rows[0].stdout).toBe('test');
  });

  it('should be idempotent and not overwrite terminal states', async () => {
    // Execution already in Accepted state
    const execRes = await db.query(
      `INSERT INTO code_executions (interview_id, user_id, problem_id, language, source_code, status, judge0_token) 
       VALUES ($1, $2, $3, 'javascript', 'code', 'Accepted', 'mock-token-terminal') RETURNING id`,
      [interview.id, user.id, problem.id]
    );
    const execId = execRes.rows[0].id;

    // Send callback for the same token but with "Wrong Answer"
    judge0Client.mapJudge0Status.mockReturnValue('Wrong Answer');

    const res = await request(app)
      .put('/api/executions/judge0/callback')
      .set('x-judge0-callback-secret', config.judge0.callbackSecret)
      .send({
        token: 'mock-token-terminal',
        status: { id: 4 }, // 4 is WA
        stdout: 'failed'
      });

    expect(res.status).toBe(200);

    // Verify it did NOT overwrite
    const dbRes = await db.query('SELECT status, stdout FROM code_executions WHERE id = $1', [execId]);
    expect(dbRes.rows[0].status).toBe('Accepted');
    expect(dbRes.rows[0].stdout).toBeNull(); // didn't update to 'failed'
  });

  it('should reject callback with missing secret', async () => {
    const res = await request(app)
      .put('/api/executions/judge0/callback')
      .send({
        token: 'mock-token',
        status: { id: 3 }
      });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('Unauthorized callback');
  });

  it('should reject callback with incorrect secret', async () => {
    const res = await request(app)
      .put('/api/executions/judge0/callback')
      .set('x-judge0-callback-secret', 'wrong_secret')
      .send({
        token: 'mock-token',
        status: { id: 3 }
      });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('Unauthorized callback');
  });

  it('should isolate rate limits per user', async () => {
    // Create a second user
    const user2Res = await db.query(
      "INSERT INTO users (email, password_hash, name) VALUES ('exec2@test.com', 'hash', 'Exec 2') RETURNING id, email"
    );
    const user2 = user2Res.rows[0];
    const token2 = jwt.sign({ userId: user2.id, email: user2.email }, config.jwtSecret, { expiresIn: '1h' });

    // Link user2 to interview
    await db.query(
      "INSERT INTO interview_participants (interview_id, user_id, role) VALUES ($1, $2, 'CANDIDATE')",
      [interview.id, user2.id]
    );

    judge0Client.submitCode.mockResolvedValue('mock-token-rl');

    const { redisClient } = require('../db/redis');
    await redisClient.del(`ratelimit:execute:${user.id}`);
    await redisClient.del(`ratelimit:execute:${user2.id}`);

    // Exhaust user1 limit (5 requests max)
    for (let i = 0; i < 5; i++) {
      const res = await request(app)
        .post(`/api/interviews/${interview.id}/execute`)
        .set('Cookie', `auth_token=${token}`)
        .send({ problemId: problem.id, language: 'javascript', sourceCode: 'console.log("hello");' });
      expect(res.status).toBe(202);
    }

    // 6th request for user1 should fail
    const blockedRes = await request(app)
      .post(`/api/interviews/${interview.id}/execute`)
      .set('Cookie', `auth_token=${token}`)
      .send({ problemId: problem.id, language: 'javascript', sourceCode: 'console.log("hello");' });
    expect(blockedRes.status).toBe(429);

    // user2 should still be able to execute
    const user2ResSuccess = await request(app)
      .post(`/api/interviews/${interview.id}/execute`)
      .set('Cookie', `auth_token=${token2}`)
      .send({ problemId: problem.id, language: 'javascript', sourceCode: 'console.log("hello");' });
    expect(user2ResSuccess.status).toBe(202);
  });

  it('should handle callback arriving before submitCode promise resolves (Race Condition)', async () => {
    let resolveSubmit;
    const submitPromise = new Promise((resolve) => {
      resolveSubmit = resolve;
    });
    judge0Client.submitCode.mockReturnValueOnce(submitPromise);
    judge0Client.mapJudge0Status.mockImplementation(id => id === 3 ? 'Accepted' : 'Wrong Answer');

    const raceUserRes = await db.query(
      "INSERT INTO users (email, password_hash, name) VALUES ('race_exec@test.com', 'hash', 'Race User') RETURNING id, email"
    );
    const raceUser = raceUserRes.rows[0];
    const raceToken = jwt.sign({ userId: raceUser.id, email: raceUser.email }, config.jwtSecret, { expiresIn: '1h' });
    await db.query(
      "INSERT INTO interview_participants (interview_id, user_id, role) VALUES ($1, $2, 'CANDIDATE')",
      [interview.id, raceUser.id]
    );

    const res = await request(app)
      .post(`/api/interviews/${interview.id}/execute`)
      .set('Cookie', `auth_token=${raceToken}`)
      .send({
        problemId: problem.id,
        language: 'javascript',
        sourceCode: 'console.log("race");'
      });
    expect(res.status).toBe(202);

    await new Promise(r => setTimeout(r, 50));

    const dbRows = await db.query('SELECT id FROM code_executions WHERE status = \'Processing\' AND judge0_token IS NULL ORDER BY created_at DESC LIMIT 1');
    const executionId = dbRows.rows[0].id;

    const callbackRes = await request(app)
      .put('/api/executions/judge0/callback')
      .query({ secret: config.judge0.callbackSecret, id: executionId })
      .send({
        token: 'race-mock-token',
        status: { id: 3 },
        stdout: Buffer.from('race').toString('base64'),
        time: '0.010',
        memory: 1024
      });

    expect(callbackRes.status).toBe(200);

    const dbCheck1 = await db.query('SELECT status, judge0_token FROM code_executions WHERE id = $1', [executionId]);
    expect(dbCheck1.rows[0].status).toBe('Accepted');
    expect(dbCheck1.rows[0].judge0_token).toBe('race-mock-token');

    resolveSubmit('race-mock-token');

    // Wait briefly for the then() block to run
    await new Promise(r => setTimeout(r, 50));

    const dbCheck2 = await db.query('SELECT status, judge0_token FROM code_executions WHERE id = $1', [executionId]);
    expect(dbCheck2.rows[0].status).toBe('Accepted');
    expect(dbCheck2.rows[0].judge0_token).toBe('race-mock-token');
  });

  it('should accept a webhook payload near the configured limit and reject an oversized one', async () => {
    // 2. Send callback payload near the 5mb limit (4MB string)
    const nearLimitSize = 4 * 1024 * 1024; // 4MB
    const largeStr = 'a'.repeat(nearLimitSize);
    const resNear = await request(app)
      .put('/api/executions/judge0/callback')
      .set('x-judge0-callback-secret', config.judge0.callbackSecret)
      .send({
        token: 'mock-token',
        status: { id: 3 },
        stdout: largeStr
      });
    expect(resNear.status).toBe(200);

    // 3. Send oversized callback (6MB string, limit is 5MB)
    const overLimitSize = 6 * 1024 * 1024; // 6MB
    const tooLargeStr = 'b'.repeat(overLimitSize);
    const resOver = await request(app)
      .put('/api/executions/judge0/callback')
      .set('x-judge0-callback-secret', config.judge0.callbackSecret)
      .send({
        token: 'mock-token',
        status: { id: 3 },
        stdout: tooLargeStr
      });
    expect(resOver.status).toBe(413); // Payload Too Large
  });

  it('should return sample testcase input and expectedOutput when running function-only solution without custom stdin', async () => {
    judge0Client.submitCode.mockResolvedValue('mock-token-sample');

    // Create problem with driver and testcase
    const probWithDriver = await db.query(
      `INSERT INTO problems (title, description, difficulty, driver_code)
       VALUES ('Two Sum Driver', 'Desc', 'EASY', $1) RETURNING id`,
      [JSON.stringify({ javascript: '{{USER_CODE}}\n// driver' })]
    );
    const pId = probWithDriver.rows[0].id;
    await db.query(
      `INSERT INTO test_cases (problem_id, input, expected_output, is_hidden)
       VALUES ($1, $2, $3, false)`,
      [pId, '2 7 11 15\n9', '0 1']
    );
    await db.query(
      `INSERT INTO interview_problems (interview_id, problem_id) VALUES ($1, $2)`,
      [interview.id, pId]
    );

    const res = await request(app)
      .post(`/api/interviews/${interview.id}/execute`)
      .set('Cookie', `auth_token=${token}`)
      .send({
        problemId: pId,
        language: 'javascript',
        sourceCode: 'var twoSum = function(nums, target) { return [0, 1]; };'
      });

    expect(res.status).toBe(202);
    expect(res.body.usedSampleTestCase).toBe(true);
    expect(res.body.stdin).toBe('2 7 11 15\n9');
    expect(res.body.expectedOutput).toBe('0 1');

    // Check judge0Client was invoked with effectiveStdin
    expect(judge0Client.submitCode).toHaveBeenCalledWith(
      expect.objectContaining({
        stdin: '2 7 11 15\n9',
        sourceCode: expect.stringContaining('var twoSum')
      })
    );
  });

  it('should use custom stdin and null expectedOutput when custom stdin is provided', async () => {
    judge0Client.submitCode.mockResolvedValue('mock-token-custom');

    const probRes = await db.query("SELECT id FROM problems WHERE title = 'Two Sum Driver' LIMIT 1");
    const pId = probRes.rows[0].id;

    const res = await request(app)
      .post(`/api/interviews/${interview.id}/execute`)
      .set('Cookie', `auth_token=${token}`)
      .send({
        problemId: pId,
        language: 'javascript',
        sourceCode: 'var twoSum = function(nums, target) { return [0, 1]; };',
        stdin: '3 3\n6'
      });

    expect(res.status).toBe(202);
    expect(res.body.usedSampleTestCase).toBe(false);
    expect(res.body.stdin).toBe('3 3\n6');
    expect(res.body.expectedOutput).toBeNull();

    expect(judge0Client.submitCode).toHaveBeenCalledWith(
      expect.objectContaining({
        stdin: '3 3\n6'
      })
    );
  });

  it('should bypass driver wrapping for debug snippets calling output directly', async () => {
    judge0Client.submitCode.mockResolvedValue('mock-token-snippet');

    const probRes = await db.query("SELECT id FROM problems WHERE title = 'Two Sum Driver' LIMIT 1");
    const pId = probRes.rows[0].id;

    const res = await request(app)
      .post(`/api/interviews/${interview.id}/execute`)
      .set('Cookie', `auth_token=${token}`)
      .send({
        problemId: pId,
        language: 'javascript',
        sourceCode: 'console.log("direct debug snippet");'
      });

    expect(res.status).toBe(202);
    expect(res.body.usedSampleTestCase).toBe(false);
    expect(res.body.stdin).toBe('');
    expect(res.body.expectedOutput).toBeNull();

    // Verify raw sourceCode was submitted to Judge0 unwrapped
    expect(judge0Client.submitCode).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceCode: 'console.log("direct debug snippet");',
        stdin: ''
      })
    );
  });

  it('should auto-invoke function-only JS on custom problems without driver_code and load sample input', async () => {
    judge0Client.submitCode.mockResolvedValue('mock-token-auto');

    const customProb = await db.query(
      `INSERT INTO problems (title, description, difficulty)
       VALUES ('Custom Sort', 'Sort numbers', 'EASY') RETURNING id`
    );
    const pId = customProb.rows[0].id;
    await db.query(
      `INSERT INTO test_cases (problem_id, input, expected_output, is_hidden)
       VALUES ($1, '7 3 4 5', '3 4 5 7', false)`,
      [pId]
    );
    await db.query(
      `INSERT INTO interview_problems (interview_id, problem_id) VALUES ($1, $2)`,
      [interview.id, pId]
    );

    const { redisClient } = require('../db/redis');
    await redisClient.del(`ratelimit:execute:${user.id}`);

    const res = await request(app)
      .post(`/api/interviews/${interview.id}/execute`)
      .set('Cookie', `auth_token=${token}`)
      .send({
        problemId: pId,
        language: 'javascript',
        sourceCode: 'function bubbleSort(nums) { return [...nums].sort((a, b) => a - b); }'
      });

    expect(res.status).toBe(202);
    expect(res.body.usedSampleTestCase).toBe(true);
    expect(res.body.stdin).toBe('7 3 4 5');
    expect(res.body.expectedOutput).toBe('3 4 5 7');
    expect(judge0Client.submitCode).toHaveBeenCalledWith(
      expect.objectContaining({
        stdin: '7 3 4 5',
        sourceCode: expect.stringContaining('__runnerFn')
      })
    );
  });
});
