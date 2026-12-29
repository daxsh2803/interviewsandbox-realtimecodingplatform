const db = require('../db');
const { LANGUAGE_IDS: ALLOWED_CODE_LANGUAGES } = require('../config/languages');

/**
 * Validates and normalizes an optional JSONB code map (starter_code or driver_code).
 * Rejects unknown language keys or non-string values with { error }.
 */
const parseCodeMap = (raw, fieldName) => {
  if (raw === undefined) {
    return { value: undefined };
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return { error: `${fieldName} must be an object mapping language keys to strings` };
  }

  const sanitized = {};
  for (const [lang, code] of Object.entries(raw)) {
    if (!ALLOWED_CODE_LANGUAGES.includes(lang)) {
      return {
        error: `Unsupported language key "${lang}" in ${fieldName}. Supported languages: ${ALLOWED_CODE_LANGUAGES.join(', ')}`
      };
    }
    if (typeof code !== 'string') {
      return { error: `${fieldName}.${lang} must be a string` };
    }
    if (code.trim().length > 0) {
      sanitized[lang] = code.replace(/\r\n/g, '\n');
    }
  }

  return { value: sanitized };
};

const parseConstraints = (raw) => {
  if (raw === undefined) return { value: undefined };
  if (raw === null) return { value: '' };
  if (typeof raw !== 'string') {
    return { error: 'constraints must be a string' };
  }
  return { value: raw.replace(/\r\n/g, '\n').trim() };
};

const parseExamples = (raw) => {
  if (raw === undefined) return { value: undefined };
  if (!Array.isArray(raw)) {
    return { error: 'examples must be an array' };
  }

  const sanitized = [];
  for (const item of raw) {
    if (typeof item === 'string') {
      if (item.trim()) sanitized.push(item.trim());
    } else if (item && typeof item === 'object' && !Array.isArray(item)) {
      const input = typeof item.input === 'string' ? item.input : '';
      const output = typeof item.output === 'string' ? item.output : '';
      const explanation = typeof item.explanation === 'string' ? item.explanation : '';
      if (input.trim() || output.trim() || explanation.trim()) {
        sanitized.push({ input, output, explanation });
      }
    } else {
      return { error: 'Each example must be a string or object with input/output fields' };
    }
  }

  return { value: sanitized };
};

const parseTestCases = (raw) => {
  if (raw === undefined) return { value: undefined };
  if (!Array.isArray(raw)) {
    return { error: 'test_cases must be an array' };
  }
  if (raw.length > 50) {
    return { error: 'Maximum of 50 test cases allowed per problem' };
  }

  const sanitized = [];
  for (let i = 0; i < raw.length; i++) {
    const tc = raw[i];
    if (!tc || typeof tc !== 'object' || Array.isArray(tc)) {
      return { error: `test_cases[${i}] must be an object` };
    }
    const input = typeof tc.input === 'string' ? tc.input.replace(/\r\n/g, '\n') : '';
    const expectedOutput =
      typeof tc.expected_output === 'string' ? tc.expected_output.replace(/\r\n/g, '\n') : '';

    if (input.trim().length === 0 || expectedOutput.trim().length === 0) {
      return { error: `test_cases[${i}] requires non-empty input and expected_output` };
    }

    sanitized.push({
      input,
      expected_output: expectedOutput,
      is_hidden: Boolean(tc.is_hidden),
    });
  }

  return { value: sanitized };
};

const insertTestCasesForProblem = async (problemId, testCases) => {
  const inserted = [];
  for (const tc of testCases) {
    const tcRes = await db.query(
      `INSERT INTO test_cases (problem_id, input, expected_output, is_hidden)
       VALUES ($1, $2, $3, $4)
       RETURNING id, input, expected_output, is_hidden, created_at`,
      [problemId, tc.input, tc.expected_output, tc.is_hidden]
    );
    if (tcRes?.rows?.[0]) {
      inserted.push(tcRes.rows[0]);
    }
  }
  return inserted;
};

exports.createProblem = async (req, res, next) => {
  try {
    const { title, description, difficulty, starter_code, driver_code, constraints, examples, test_cases } = req.body;
    const trimmedTitle = typeof title === 'string' ? title.trim() : '';
    const trimmedDescription = typeof description === 'string' ? description.trim() : '';

    if (!trimmedTitle || !trimmedDescription || !difficulty) {
      return res.status(400).json({ error: 'Title, description, and difficulty are required' });
    }

    if (!['EASY', 'MEDIUM', 'HARD'].includes(difficulty)) {
      return res.status(400).json({ error: 'Difficulty must be EASY, MEDIUM, or HARD' });
    }

    const parsedStarter = parseCodeMap(starter_code, 'starter_code');
    if (parsedStarter.error) {
      return res.status(400).json({ error: parsedStarter.error });
    }

    const parsedDriver = parseCodeMap(driver_code, 'driver_code');
    if (parsedDriver.error) {
      return res.status(400).json({ error: parsedDriver.error });
    }

    const parsedConstraints = parseConstraints(constraints);
    if (parsedConstraints.error) {
      return res.status(400).json({ error: parsedConstraints.error });
    }

    const parsedExamples = parseExamples(examples);
    if (parsedExamples.error) {
      return res.status(400).json({ error: parsedExamples.error });
    }

    const parsedTestCases = parseTestCases(test_cases);
    if (parsedTestCases.error) {
      return res.status(400).json({ error: parsedTestCases.error });
    }

    const userId = req.user.userId;

    const cols = ['title', 'description', 'difficulty', 'created_by'];
    const vals = ['$1', '$2', '$3', '$4'];
    const params = [trimmedTitle, trimmedDescription, difficulty, userId];

    if (parsedStarter.value !== undefined) {
      params.push(JSON.stringify(parsedStarter.value));
      cols.push('starter_code');
      vals.push(`$${params.length}::jsonb`);
    }
    if (parsedDriver.value !== undefined) {
      params.push(JSON.stringify(parsedDriver.value));
      cols.push('driver_code');
      vals.push(`$${params.length}::jsonb`);
    }
    if (parsedConstraints.value !== undefined) {
      params.push(parsedConstraints.value);
      cols.push('constraints');
      vals.push(`$${params.length}`);
    }
    if (parsedExamples.value !== undefined) {
      params.push(JSON.stringify(parsedExamples.value));
      cols.push('examples');
      vals.push(`$${params.length}::jsonb`);
    }

    const returningCols = parsedDriver.value !== undefined
      ? 'id, title, description, difficulty, created_by, created_at, starter_code, driver_code, constraints, examples'
      : 'id, title, description, difficulty, created_by, created_at, starter_code, constraints, examples';

    const result = await db.query(
      `INSERT INTO problems (${cols.join(', ')}) VALUES (${vals.join(', ')}) RETURNING ${returningCols}`,
      params
    );

    const problem = result.rows[0];
    if (parsedTestCases.value && parsedTestCases.value.length > 0 && problem?.id) {
      const insertedCases = await insertTestCasesForProblem(problem.id, parsedTestCases.value);
      problem.test_cases = insertedCases;
    }

    res.status(201).json({ problem });
  } catch (error) {
    next(error);
  }
};

exports.getProblems = async (req, res, next) => {
  try {
    let { page = 1, limit = 50 } = req.query;
    page = Math.max(1, parseInt(page, 10) || 1);
    limit = Math.max(1, Math.min(100, parseInt(limit, 10) || 50));

    const offset = (page - 1) * limit;

    const result = await db.query(
      'SELECT id, title, description, difficulty, created_by, created_at, starter_code, constraints, examples FROM problems ORDER BY created_at DESC LIMIT $1 OFFSET $2',
      [limit, offset]
    );

    const countRes = await db.query('SELECT COUNT(*) FROM problems');
    const total = parseInt(countRes.rows[0].count, 10);

    res.json({
      problems: result.rows,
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

exports.getProblem = async (req, res, next) => {
  try {
    const { id } = req.params;
    const result = await db.query(
      'SELECT id, title, description, difficulty, created_by, created_at, starter_code, driver_code, constraints, examples FROM problems WHERE id = $1',
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Problem not found' });
    }

    const problem = { ...result.rows[0] };
    const isOwner = Boolean(problem.created_by && problem.created_by === req.user.userId);

    // Strictly strip hidden driver_code for non-owners / candidates
    if (!isOwner) {
      delete problem.driver_code;
    }

    try {
      const tcRes = isOwner
        ? await db.query(
            'SELECT id, input, expected_output, is_hidden, created_at FROM test_cases WHERE problem_id = $1 ORDER BY created_at ASC, id ASC',
            [id]
          )
        : await db.query(
            'SELECT id, input, expected_output, is_hidden, created_at FROM test_cases WHERE problem_id = $1 AND is_hidden = false ORDER BY created_at ASC, id ASC',
            [id]
          );
      if (tcRes?.rows) {
        problem.test_cases = tcRes.rows;
      }
    } catch (_) {
      problem.test_cases = [];
    }

    res.json({ problem });
  } catch (error) {
    next(error);
  }
};

exports.updateProblem = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { title, description, difficulty, starter_code, driver_code, constraints, examples, test_cases } = req.body;
    const trimmedTitle = typeof title === 'string' ? title.trim() : '';
    const trimmedDescription = typeof description === 'string' ? description.trim() : '';

    if (!trimmedTitle || !trimmedDescription || !difficulty) {
      return res.status(400).json({ error: 'Title, description, and difficulty are required' });
    }

    if (!['EASY', 'MEDIUM', 'HARD'].includes(difficulty)) {
      return res.status(400).json({ error: 'Difficulty must be EASY, MEDIUM, or HARD' });
    }

    const parsedStarter = parseCodeMap(starter_code, 'starter_code');
    if (parsedStarter.error) {
      return res.status(400).json({ error: parsedStarter.error });
    }

    const parsedDriver = parseCodeMap(driver_code, 'driver_code');
    if (parsedDriver.error) {
      return res.status(400).json({ error: parsedDriver.error });
    }

    const parsedConstraints = parseConstraints(constraints);
    if (parsedConstraints.error) {
      return res.status(400).json({ error: parsedConstraints.error });
    }

    const parsedExamples = parseExamples(examples);
    if (parsedExamples.error) {
      return res.status(400).json({ error: parsedExamples.error });
    }

    const parsedTestCases = parseTestCases(test_cases);
    if (parsedTestCases.error) {
      return res.status(400).json({ error: parsedTestCases.error });
    }

    const userId = req.user.userId;

    const checkRes = await db.query('SELECT created_by FROM problems WHERE id = $1', [id]);

    if (checkRes.rows.length === 0) {
      return res.status(404).json({ error: 'Problem not found' });
    }

    if (checkRes.rows[0].created_by !== userId) {
      return res.status(403).json({ error: 'Not authorized to update this problem' });
    }

    const setClauses = ['title = $1', 'description = $2', 'difficulty = $3'];
    const params = [trimmedTitle, trimmedDescription, difficulty];

    if (parsedStarter.value !== undefined) {
      params.push(JSON.stringify(parsedStarter.value));
      setClauses.push(`starter_code = $${params.length}::jsonb`);
    }
    if (parsedDriver.value !== undefined) {
      params.push(JSON.stringify(parsedDriver.value));
      setClauses.push(`driver_code = $${params.length}::jsonb`);
    }
    if (parsedConstraints.value !== undefined) {
      params.push(parsedConstraints.value);
      setClauses.push(`constraints = $${params.length}`);
    }
    if (parsedExamples.value !== undefined) {
      params.push(JSON.stringify(parsedExamples.value));
      setClauses.push(`examples = $${params.length}::jsonb`);
    }

    params.push(id);
    const idPlaceholder = `$${params.length}`;

    const returningCols = parsedDriver.value !== undefined
      ? 'id, title, description, difficulty, created_by, created_at, starter_code, driver_code, constraints, examples'
      : 'id, title, description, difficulty, created_by, created_at, starter_code, constraints, examples';

    const result = await db.query(
      `UPDATE problems SET ${setClauses.join(', ')} WHERE id = ${idPlaceholder} RETURNING ${returningCols}`,
      params
    );

    const problem = result.rows[0];
    if (parsedTestCases.value !== undefined) {
      await db.query('DELETE FROM test_cases WHERE problem_id = $1', [id]);
      const insertedCases = await insertTestCasesForProblem(id, parsedTestCases.value);
      problem.test_cases = insertedCases;
    }

    res.json({ problem });
  } catch (error) {
    next(error);
  }
};

exports.deleteProblem = async (req, res, next) => {
  try {
    const { id } = req.params;
    const userId = req.user.userId;

    const checkRes = await db.query('SELECT created_by FROM problems WHERE id = $1', [id]);

    if (checkRes.rows.length === 0) {
      return res.status(404).json({ error: 'Problem not found' });
    }

    if (checkRes.rows[0].created_by !== userId) {
      return res.status(403).json({ error: 'Not authorized to delete this problem' });
    }

    await db.query('DELETE FROM problems WHERE id = $1', [id]);

    res.json({ message: 'Problem deleted successfully' });
  } catch (error) {
    next(error);
  }
};
