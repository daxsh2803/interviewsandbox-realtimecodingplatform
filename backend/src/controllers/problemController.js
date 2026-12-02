const db = require('../db');

const ALLOWED_STARTER_LANGUAGES = ['javascript', 'python', 'cpp', 'java'];

/**
 * Validates and normalizes an optional starter_code JSONB map.
 * Returns { value } (undefined if omitted) or { error }.
 */
const parseStarterCode = (raw) => {
  if (raw === undefined) {
    return { value: undefined };
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return { error: 'starter_code must be an object mapping language keys to strings' };
  }

  const sanitized = {};
  for (const [lang, code] of Object.entries(raw)) {
    if (!ALLOWED_STARTER_LANGUAGES.includes(lang)) {
      continue;
    }
    if (typeof code !== 'string') {
      return { error: `starter_code.${lang} must be a string` };
    }
    if (code.trim().length > 0) {
      sanitized[lang] = code.replace(/\r\n/g, '\n');
    }
  }

  return { value: sanitized };
};

exports.createProblem = async (req, res, next) => {
  try {
    const { title, description, difficulty, starter_code } = req.body;
    const trimmedTitle = typeof title === 'string' ? title.trim() : '';
    const trimmedDescription = typeof description === 'string' ? description.trim() : '';

    if (!trimmedTitle || !trimmedDescription || !difficulty) {
      return res.status(400).json({ error: 'Title, description, and difficulty are required' });
    }

    if (!['EASY', 'MEDIUM', 'HARD'].includes(difficulty)) {
      return res.status(400).json({ error: 'Difficulty must be EASY, MEDIUM, or HARD' });
    }

    const parsedStarter = parseStarterCode(starter_code);
    if (parsedStarter.error) {
      return res.status(400).json({ error: parsedStarter.error });
    }

    const userId = req.user.userId;

    const result = parsedStarter.value !== undefined
      ? await db.query(
          'INSERT INTO problems (title, description, difficulty, created_by, starter_code) VALUES ($1, $2, $3, $4, $5::jsonb) RETURNING id, title, description, difficulty, created_by, created_at, starter_code',
          [trimmedTitle, trimmedDescription, difficulty, userId, JSON.stringify(parsedStarter.value)]
        )
      : await db.query(
          'INSERT INTO problems (title, description, difficulty, created_by) VALUES ($1, $2, $3, $4) RETURNING id, title, description, difficulty, created_by, created_at, starter_code',
          [trimmedTitle, trimmedDescription, difficulty, userId]
        );

    res.status(201).json({ problem: result.rows[0] });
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
      'SELECT id, title, description, difficulty, created_by, created_at, starter_code FROM problems ORDER BY created_at DESC LIMIT $1 OFFSET $2',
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
    const result = await db.query('SELECT id, title, description, difficulty, created_by, created_at, starter_code FROM problems WHERE id = $1', [id]);

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Problem not found' });
    }

    res.json({ problem: result.rows[0] });
  } catch (error) {
    next(error);
  }
};

exports.updateProblem = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { title, description, difficulty, starter_code } = req.body;
    const trimmedTitle = typeof title === 'string' ? title.trim() : '';
    const trimmedDescription = typeof description === 'string' ? description.trim() : '';

    if (!trimmedTitle || !trimmedDescription || !difficulty) {
      return res.status(400).json({ error: 'Title, description, and difficulty are required' });
    }

    if (!['EASY', 'MEDIUM', 'HARD'].includes(difficulty)) {
      return res.status(400).json({ error: 'Difficulty must be EASY, MEDIUM, or HARD' });
    }

    const parsedStarter = parseStarterCode(starter_code);
    if (parsedStarter.error) {
      return res.status(400).json({ error: parsedStarter.error });
    }

    const userId = req.user.userId;

    const checkRes = await db.query('SELECT created_by FROM problems WHERE id = $1', [id]);

    if (checkRes.rows.length === 0) {
      return res.status(404).json({ error: 'Problem not found' });
    }

    if (checkRes.rows[0].created_by !== userId) {
      return res.status(403).json({ error: 'Not authorized to update this problem' });
    }

    const result = parsedStarter.value !== undefined
      ? await db.query(
          'UPDATE problems SET title = $1, description = $2, difficulty = $3, starter_code = $4::jsonb WHERE id = $5 RETURNING id, title, description, difficulty, created_by, created_at, starter_code',
          [trimmedTitle, trimmedDescription, difficulty, JSON.stringify(parsedStarter.value), id]
        )
      : await db.query(
          'UPDATE problems SET title = $1, description = $2, difficulty = $3 WHERE id = $4 RETURNING id, title, description, difficulty, created_by, created_at, starter_code',
          [trimmedTitle, trimmedDescription, difficulty, id]
        );

    res.json({ problem: result.rows[0] });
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
