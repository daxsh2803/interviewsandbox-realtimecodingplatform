const db = require('../db');
const judge0Client = require('../services/judge0Client');
const { executionQueue } = require('../services/executionQueue');
const { getSocketIo } = require('../socket');
const config = require('../config');

const normalizeOutput = (str) => {
  if (typeof str !== 'string') return '';
  return str.replace(/\r\n/g, '\n').trimEnd();
};

const formatSubmissionResult = (row, idx) => {
  const isHidden = Boolean(row.is_hidden);
  return {
    id: row.id,
    testCaseId: row.test_case_id,
    index: idx + 1,
    status: row.status,
    isHidden,
    executionTimeMs: row.execution_time_ms ?? null,
    memoryBytes: row.memory_bytes ?? null,
    input: isHidden ? null : (row.input ?? null),
    expectedOutput: isHidden ? null : (row.expected_output ?? null),
    actualOutput: isHidden ? null : (row.stdout ?? null),
    stderr: isHidden ? null : (row.stderr ?? null),
  };
};

const evaluateTestCases = async (submissionId, interviewId) => {
  // Fetch all test case results in deterministic order
  const results = await db.query(
    `SELECT sr.id, sr.test_case_id, sr.status, sr.stdout, sr.stderr,
            sr.execution_time_ms, sr.memory_bytes,
            tc.input, tc.expected_output, tc.is_hidden
     FROM submission_results sr
     JOIN test_cases tc ON sr.test_case_id = tc.id
     WHERE sr.submission_id = $1
     ORDER BY tc.created_at ASC, sr.id ASC`,
    [submissionId]
  );

  if (results.rowCount === 0) return;

  let hasProcessing = false;
  let hasWA = false;
  let hasCE = false;
  let hasRE = false;
  let hasTLE = false;
  let hasIE = false;
  let passedCount = 0;

  for (const r of results.rows) {
    if (r.status === 'Processing') {
      hasProcessing = true;
    } else if (r.status === 'Compilation Error') {
      hasCE = true;
    } else if (r.status === 'Internal Error') {
      hasIE = true;
    } else if (r.status === 'Time Limit Exceeded') {
      hasTLE = true;
    } else if (r.status === 'Runtime Error') {
      hasRE = true;
    } else if (r.status === 'Accepted' || r.status === 'Wrong Answer') {
      const actual = normalizeOutput(r.stdout);
      const expected = normalizeOutput(r.expected_output);
      if (actual !== expected) {
        hasWA = true;
        if (r.status !== 'Wrong Answer') {
          await db.query(`UPDATE submission_results SET status = 'Wrong Answer' WHERE id = $1`, [r.id]);
          r.status = 'Wrong Answer';
        }
      } else {
        if (r.status !== 'Accepted') {
          await db.query(`UPDATE submission_results SET status = 'Accepted' WHERE id = $1`, [r.id]);
          r.status = 'Accepted';
        }
        passedCount++;
      }
    } else {
      hasIE = true;
    }
  }

  const formattedResults = results.rows.map((row, idx) => formatSubmissionResult(row, idx));
  const io = getSocketIo();

  if (hasProcessing) {
    if (io) {
      io.to(`interview:${interviewId}`).emit('submission:updated', {
        submissionId,
        status: 'Processing',
        passedCount,
        totalCount: results.rowCount,
        results: formattedResults
      });
    }
    return;
  }

  let finalStatus = 'Accepted';
  if (hasIE) finalStatus = 'Internal Error';
  else if (hasCE) finalStatus = 'Compilation Error';
  else if (hasTLE) finalStatus = 'Time Limit Exceeded';
  else if (hasRE) finalStatus = 'Runtime Error';
  else if (hasWA) finalStatus = 'Wrong Answer';
  else if (passedCount === results.rowCount) finalStatus = 'Accepted';
  else finalStatus = 'Wrong Answer'; // Fallback if unexpected

  // Update submission row
  const subUpdateRes = await db.query(
    `UPDATE submissions SET status = $1 WHERE id = $2 RETURNING problem_id, source_code, language`,
    [finalStatus, submissionId]
  );
  const subRow = subUpdateRes.rows?.[0] || {};
  const problemId = subRow.problem_id || null;

  if (problemId && typeof subRow.source_code === 'string') {
    const { captureCodeSnapshot } = require('../services/playbackSnapshotService');
    await captureCodeSnapshot({
      interviewId,
      problemId,
      code: subRow.source_code,
      language: subRow.language || 'javascript',
      triggerType: 'SUBMIT',
      metadata: {
        submissionId,
        verdict: finalStatus,
        passedCount,
        totalCount: results.rowCount,
      },
    });
  }

  // Broadcast the final result
  if (io) {
    io.to(`interview:${interviewId}`).emit('submission:updated', {
      submissionId,
      problemId,
      status: finalStatus,
      passedCount,
      totalCount: results.rowCount,
      results: formattedResults
    });
    io.to(`interview:${interviewId}`).emit('interview:activity', {
      type: 'submission_completed',
      status: finalStatus,
      timestamp: new Date().toISOString()
    });
    io.to(`interview:${interviewId}`).emit('interview:report-updated', { type: 'submission_completed', submissionId });
  }
};

exports.submitCode = async (req, res, next) => {
  try {
    const interviewId = req.params.id || req.params.interviewId;
    const problemId = req.params.problemId;
    const { language, sourceCode } = req.body;
    const userId = req.user.userId;

    if (!problemId || !language || !sourceCode) {
      return res.status(400).json({ error: 'problemId, language, and sourceCode are required.' });
    }

    if (sourceCode.length > 50000) {
      return res.status(400).json({ error: 'Source code is too large.' });
    }

    const interviewRes = await db.query(
      `SELECT ip.role, i.status
       FROM interview_participants ip
       JOIN interview_problems iprob ON ip.interview_id = iprob.interview_id
       JOIN interviews i ON ip.interview_id = i.id
       WHERE ip.interview_id = $1 AND ip.user_id = $2 AND iprob.problem_id = $3`,
      [interviewId, userId, problemId]
    );

    if (interviewRes.rowCount === 0) {
      return res.status(403).json({ error: 'Not authorized for this interview or problem not assigned.' });
    }

    if (interviewRes.rows[0].status === 'COMPLETED' || interviewRes.rows[0].status === 'CANCELLED') {
      return res.status(403).json({ error: 'Interview is no longer active.' });
    }

    const testCasesRes = await db.query(
      'SELECT id, input FROM test_cases WHERE problem_id = $1 ORDER BY created_at ASC, id ASC',
      [problemId]
    );
    if (testCasesRes.rowCount === 0) {
      // If no test cases, we could just accept it or error out
      return res.status(400).json({ error: 'No test cases defined for this problem.' });
    }

    if (executionQueue.isSaturated()) {
      res.set('Retry-After', '5');
      return res.status(503).json({
        error: 'Execution queue is busy. Please try again in a few seconds.',
        retryAfterSeconds: 5,
      });
    }

    const preQueueMetrics = executionQueue.getMetrics();
    const isQueued = preQueueMetrics.activeJobs >= executionQueue.maxConcurrency;

    // Insert submission
    const insertSub = await db.query(
      `INSERT INTO submissions (interview_id, user_id, problem_id, language, source_code, status)
       VALUES ($1, $2, $3, $4, $5, 'Processing') RETURNING id`,
      [interviewId, userId, problemId, language, sourceCode]
    );
    const submissionId = insertSub.rows[0].id;

    const io = getSocketIo();
    if (io) {
      io.to(`interview:${interviewId}`).emit('interview:activity', {
        type: 'submission_started',
        userId,
        timestamp: new Date().toISOString()
      });
    }

    // Send HTTP 202
    res.status(202).json({
      message: 'Submission accepted',
      submissionId,
      status: 'Processing',
      queued: isQueued,
    });

    // Background processing
    (async () => {
      try {
        // Step 1: Pre-create ALL submission_results rows so callbacks don't race
        const placeholders = [];
        for (const tc of testCasesRes.rows) {
          const insertRes = await db.query(
            `INSERT INTO submission_results (submission_id, test_case_id, status) VALUES ($1, $2, 'Processing') RETURNING id`,
            [submissionId, tc.id]
          );
          placeholders.push({ resultId: insertRes.rows[0].id, tc });
        }

        // Prepare executable code (standalone -> driver_code -> generic auto-invoker)
        const { isStandaloneCode, prepareExecutableCode } = require('../utils/codeRunner');
        let driver = null;
        if (!isStandaloneCode(sourceCode, language)) {
          const probRes = await db.query('SELECT driver_code FROM problems WHERE id = $1', [problemId]);
          if (probRes.rowCount > 0 && probRes.rows[0].driver_code) {
            driver = probRes.rows[0].driver_code[language.toLowerCase()];
          }
        }
        const codeToSubmit = prepareExecutableCode({
          sourceCode,
          language,
          driverCode: driver,
        });

        // Step 2: Submit to Judge0 via bounded-concurrency queue
        for (const { resultId, tc } of placeholders) {
          try {
            const token = await executionQueue.enqueue('submit', () => judge0Client.submitCode({
              sourceCode: codeToSubmit,
              language,
              stdin: tc.input,
              executionId: `subres-${resultId}`,
              callbackUrlOverride: config.judge0.callbackUrl
                ? `${config.judge0.callbackUrl}?secret=${encodeURIComponent(config.judge0.callbackSecret)}&type=submission&base64=true&id=${resultId}`
                : undefined
            }));
            await db.query(`UPDATE submission_results SET judge0_token = $1 WHERE id = $2`, [token, resultId]);

            // If callback cannot reach us (e.g. localhost), start polling fallback
            const { shouldPollJudge0, pollSubmissionResult } = require('../services/judge0PollingService');
            if (shouldPollJudge0()) {
              pollSubmissionResult({ resultId, token });
            }
          } catch (err) {
            console.error(`Failed to submit test case ${tc.id}:`, err);
            await db.query(`UPDATE submission_results SET status = 'Internal Error', stderr = $1 WHERE id = $2`, [err.message, resultId]);
            await evaluateTestCases(submissionId, interviewId);
          }
        }
      } catch (err) {
        console.error('Background submission error:', err);
      }
    })();
  } catch (error) {
    next(error);
  }
};

// Shared idempotent submission result processor for both webhooks and polling fallback
const processSubmissionResult = async ({ resultId, token, result, isBase64 }) => {
  let { token: resToken, status, stdout, stderr, compile_output, time, memory } = result;
  const effectiveToken = resToken || token;

  if (isBase64) {
    if (typeof stdout === 'string') stdout = Buffer.from(stdout, 'base64').toString('utf8');
    if (typeof stderr === 'string') stderr = Buffer.from(stderr, 'base64').toString('utf8');
    if (typeof compile_output === 'string') compile_output = Buffer.from(compile_output, 'base64').toString('utf8');
  }

  let appStatus = judge0Client.mapJudge0Status(status.id);
  const finalStderr = compile_output ? (stderr ? compile_output + '\n' + stderr : compile_output) : stderr;

  let updateRes;
  if (resultId) {
    updateRes = await db.query(
      `UPDATE submission_results
       SET status = $1, stdout = $2, stderr = $3, execution_time_ms = $4, memory_bytes = $5, judge0_token = COALESCE(judge0_token, $6)
       WHERE id = $7 AND status = 'Processing'
       RETURNING id, submission_id`,
      [
        appStatus,
        stdout,
        finalStderr,
        time ? Math.round(parseFloat(time) * 1000) : null,
        memory,
        effectiveToken,
        resultId
      ]
    );
  } else {
    updateRes = await db.query(
      `UPDATE submission_results
       SET status = $1, stdout = $2, stderr = $3, execution_time_ms = $4, memory_bytes = $5
       WHERE judge0_token = $6 AND status = 'Processing'
       RETURNING id, submission_id`,
      [
        appStatus,
        stdout,
        finalStderr,
        time ? Math.round(parseFloat(time) * 1000) : null,
        memory,
        effectiveToken
      ]
    );
  }

  if (updateRes.rowCount > 0) {
    const { submission_id } = updateRes.rows[0];

    // After updating, check if the submission is fully complete and update overall verdict
    const subRes = await db.query('SELECT interview_id FROM submissions WHERE id = $1', [submission_id]);
    if (subRes.rowCount > 0) {
       await evaluateTestCases(submission_id, subRes.rows[0].interview_id);
    }
    return { updated: true, id: updateRes.rows[0].id, status: appStatus };
  }
  return { updated: false };
};

exports.submissionCallback = async (req, res, next) => {
  try {
    const incomingSecret = req.headers['x-judge0-callback-secret'] || req.query.secret;
    if (config.judge0.callbackSecret && incomingSecret !== config.judge0.callbackSecret) {
       console.warn('Unauthorized callback attempt', req.ip);
       return res.status(403).json({ error: 'Unauthorized callback' });
    }

    const type = req.query.type;
    if (type !== 'submission') {
      return next(); // Pass to next handler if not submission type
    }

    let { token, status } = req.body;
    if (!token || !status) {
      return res.status(400).json({ error: 'Missing token or status' });
    }

    await processSubmissionResult({
      resultId: req.query.id,
      token,
      result: req.body,
      isBase64: req.query.base64 === 'true'
    });

    res.status(200).send('OK');
  } catch (error) {
    console.error('Submission callback error:', error);
    next(error);
  }
};

exports.getSubmissions = async (req, res, next) => {
  try {
    const interviewId = req.params.id || req.params.interviewId;
    const userId = req.user.userId;

    const role = req.interviewRole;
    if (!role) {
      return res.status(403).json({ error: 'Not authorized for this interview.' });
    }
    const isInterviewer = role === 'INTERVIEWER';

    let { page = 1, limit = 50, problemId } = req.query;
    page = Math.max(1, parseInt(page, 10) || 1);
    limit = Math.max(1, Math.min(100, parseInt(limit, 10) || 50));
    const offset = (page - 1) * limit;

    const conditions = ['s.interview_id = $1'];
    const params = [interviewId];

    if (!isInterviewer) {
      params.push(userId);
      conditions.push(`s.user_id = $${params.length}`);
    }

    if (problemId) {
      params.push(problemId);
      conditions.push(`s.problem_id = $${params.length}`);
    }

    const whereClause = conditions.join(' AND ');

    const countQuery = `SELECT COUNT(*) FROM submissions s WHERE ${whereClause}`;
    const countRes = await db.query(countQuery, params);
    const total = parseInt(countRes.rows[0].count, 10);

    const query = `
      SELECT s.id, s.problem_id, s.user_id, s.language, s.status, s.source_code, s.created_at,
             (SELECT COUNT(*) FROM submission_results sr WHERE sr.submission_id = s.id) as total_count,
             (SELECT COUNT(*) FROM submission_results sr WHERE sr.submission_id = s.id AND sr.status = 'Accepted') as passed_count
      FROM submissions s
      WHERE ${whereClause}
      ORDER BY s.created_at DESC
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}
    `;

    const submissionsRes = await db.query(query, [...params, limit, offset]);
    const submissionRows = submissionsRes.rows;

    const resultsBySubId = new Map();
    if (submissionRows.length > 0) {
      const submissionIds = submissionRows.map(s => s.id);
      const resultsRes = await db.query(
        `SELECT sr.id, sr.submission_id, sr.test_case_id, sr.status, sr.stdout, sr.stderr,
                sr.execution_time_ms, sr.memory_bytes,
                tc.input, tc.expected_output, tc.is_hidden
         FROM submission_results sr
         JOIN test_cases tc ON sr.test_case_id = tc.id
         WHERE sr.submission_id = ANY($1)
         ORDER BY tc.created_at ASC, sr.id ASC`,
        [submissionIds]
      );

      for (const row of resultsRes.rows) {
        const subId = row.submission_id || (submissionIds.length === 1 ? submissionIds[0] : null);
        if (!subId) continue;
        if (!resultsBySubId.has(subId)) {
          resultsBySubId.set(subId, []);
        }
        resultsBySubId.get(subId).push(row);
      }
    }

    const submissions = submissionRows.map(sub => {
      const rawResults = resultsBySubId.get(sub.id) || [];
      const formattedResults = rawResults.map((row, idx) => formatSubmissionResult(row, idx));
      const totalCount = sub.total_count !== undefined
        ? parseInt(sub.total_count, 10)
        : (sub.total_tests !== undefined ? parseInt(sub.total_tests, 10) : formattedResults.length);
      const passedCount = sub.passed_count !== undefined
        ? parseInt(sub.passed_count, 10)
        : (sub.passed_tests !== undefined
            ? parseInt(sub.passed_tests, 10)
            : formattedResults.filter(r => r.status === 'Accepted').length);

      return {
        id: sub.id,
        problem_id: sub.problem_id,
        user_id: sub.user_id,
        language: sub.language,
        status: sub.status,
        passed_count: passedCount,
        total_count: totalCount,
        passed_tests: passedCount,
        total_tests: totalCount,
        source_code: sub.source_code,
        created_at: sub.created_at,
        results: formattedResults
      };
    });

    res.json({
      submissions,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit)
      }
    });
  } catch (error) {
    next(error);
  }
};

exports.processSubmissionResult = processSubmissionResult;
exports.evaluateTestCases = evaluateTestCases;
exports.formatSubmissionResult = formatSubmissionResult;
