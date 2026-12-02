const db = require('../db');

exports.getTestCases = async (req, res, next) => {
  try {
    const { id: interviewId, problemId } = req.params;
    const userId = req.user.userId;

    // Verify interviewer role and problem belongs to interview
    const checkRes = await db.query(
      `SELECT ip.role 
       FROM interview_participants ip 
       JOIN interview_problems iprob ON ip.interview_id = iprob.interview_id
       WHERE ip.interview_id = $1 AND ip.user_id = $2 AND iprob.problem_id = $3`,
      [interviewId, userId, problemId]
    );

    if (checkRes.rowCount === 0 || checkRes.rows[0].role !== 'INTERVIEWER') {
      return res.status(403).json({ error: 'Not authorized for this operation.' });
    }

    const testCasesRes = await db.query(
      'SELECT id, problem_id, input, expected_output, is_hidden, created_at FROM test_cases WHERE problem_id = $1 ORDER BY created_at ASC',
      [problemId]
    );

    return res.json({ testCases: testCasesRes.rows });
  } catch (error) {
    next(error);
  }
};

exports.createTestCase = async (req, res, next) => {
  try {
    const { id: interviewId, problemId } = req.params;
    const { input, expectedOutput, expected_output, isHidden, is_hidden } = req.body;
    const resolvedExpectedOutput = expectedOutput !== undefined ? expectedOutput : expected_output;
    const resolvedIsHidden = isHidden !== undefined ? Boolean(isHidden) : (is_hidden !== undefined ? Boolean(is_hidden) : true);
    const userId = req.user.userId;

    if (
      typeof input !== 'string' ||
      !input.trim() ||
      typeof resolvedExpectedOutput !== 'string' ||
      !resolvedExpectedOutput.trim()
    ) {
      return res.status(400).json({ error: 'Input and expected output are required.' });
    }

    const checkRes = await db.query(
      `SELECT ip.role 
       FROM interview_participants ip 
       JOIN interview_problems iprob ON ip.interview_id = iprob.interview_id
       WHERE ip.interview_id = $1 AND ip.user_id = $2 AND iprob.problem_id = $3`,
      [interviewId, userId, problemId]
    );

    if (checkRes.rowCount === 0 || checkRes.rows[0].role !== 'INTERVIEWER') {
      return res.status(403).json({ error: 'Not authorized for this operation.' });
    }

    const client = await db.pool.connect();
    try {
      await client.query('BEGIN');

      // Verify problem ownership with lock to prevent race conditions
      const problemRes = await client.query('SELECT created_by FROM problems WHERE id = $1 FOR UPDATE', [problemId]);
      if (problemRes.rowCount === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Problem not found.' });
      }
      if (problemRes.rows[0].created_by !== userId) {
        await client.query('ROLLBACK');
        return res.status(403).json({ error: 'Not authorized for this operation.' });
      }

      const countRes = await client.query('SELECT COUNT(*) FROM test_cases WHERE problem_id = $1', [problemId]);
      if (parseInt(countRes.rows[0].count, 10) >= 50) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Maximum number of test cases (50) reached for this problem.' });
      }

      const insertRes = await client.query(
        `INSERT INTO test_cases (problem_id, input, expected_output, is_hidden)
         VALUES ($1, $2, $3, $4) RETURNING id, problem_id, input, expected_output, is_hidden, created_at`,
        [problemId, input, resolvedExpectedOutput, resolvedIsHidden]
      );

      await client.query('COMMIT');
      return res.status(201).json({ testCase: insertRes.rows[0] });
    } catch (error) {
      await client.query('ROLLBACK');
      next(error);
    } finally {
      client.release();
    }
  } catch (error) {
    next(error);
  }
};

exports.deleteTestCase = async (req, res, next) => {
  try {
    const { id: interviewId, problemId, testCaseId } = req.params;
    const userId = req.user.userId;

    const checkRes = await db.query(
      `SELECT ip.role 
       FROM interview_participants ip 
       JOIN interview_problems iprob ON ip.interview_id = iprob.interview_id
       WHERE ip.interview_id = $1 AND ip.user_id = $2 AND iprob.problem_id = $3`,
      [interviewId, userId, problemId]
    );

    if (checkRes.rowCount === 0 || checkRes.rows[0].role !== 'INTERVIEWER') {
      return res.status(403).json({ error: 'Not authorized for this operation.' });
    }

    // Verify problem ownership
    const problemRes = await db.query('SELECT created_by FROM problems WHERE id = $1', [problemId]);
    if (problemRes.rowCount === 0) {
      return res.status(404).json({ error: 'Problem not found.' });
    }
    if (problemRes.rows[0].created_by !== userId) {
      return res.status(403).json({ error: 'Not authorized for this operation.' });
    }

    const delRes = await db.query('DELETE FROM test_cases WHERE id = $1 AND problem_id = $2 RETURNING id', [testCaseId, problemId]);
    if (delRes.rowCount === 0) {
      return res.status(404).json({ error: 'Test case not found.' });
    }

    return res.status(204).send();
  } catch (error) {
    next(error);
  }
};
