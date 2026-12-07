const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../db');
const config = require('../config');

const DEMO_INTERVIEWER_EMAIL = 'demo@interviewsandbox.dev';
const DEMO_INTERVIEWER_NAME = 'Demo Recruiter';

// Helper to normalize email
const normalizeEmail = (email) => {
  return email ? email.trim().toLowerCase() : '';
};

exports.register = async (req, res, next) => {
  try {
    const { name, email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    if (password.length > 72) {
      return res.status(400).json({ error: 'Password exceeds maximum allowed length of 72 characters' });
    }

    const normalizedEmail = normalizeEmail(email);

    // Check if user already exists
    const existingUser = await db.query('SELECT id FROM users WHERE email = $1', [normalizedEmail]);
    if (existingUser.rows.length > 0) {
      return res.status(409).json({ error: 'User with this email already exists' });
    }

    // Hash password
    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);

    // Insert user
    const newUser = await db.query(
      'INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3) RETURNING id, name, email, created_at, updated_at',
      [name, normalizedEmail, passwordHash]
    );

    res.status(201).json({ user: newUser.rows[0] });
  } catch (error) {
    next(error);
  }
};

exports.login = async (req, res, next) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    if (password.length > 72) {
      return res.status(400).json({ error: 'Password exceeds maximum allowed length of 72 characters' });
    }

    const normalizedEmail = normalizeEmail(email);

    // Find user
    const userResult = await db.query('SELECT * FROM users WHERE email = $1', [normalizedEmail]);

    // Constant-time protection against user enumeration
    const DUMMY_HASH = '$2b$10$ebMN69FnuSwRiwUEzKNLFuriXBz11/yT4ONNm9gCwhE4dyjdfn0Sy';
    const userExists = userResult.rows.length > 0;
    const user = userExists ? userResult.rows[0] : null;
    const hashToCompare = userExists ? user.password_hash : DUMMY_HASH;

    // Check password
    const isMatch = await bcrypt.compare(password, hashToCompare);

    if (!userExists || !isMatch) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    // Generate JWT
    const payload = {
      userId: user.id,
      email: user.email,
    };

    const token = jwt.sign(payload, config.jwtSecret, { expiresIn: '1d' });

    // Set HTTP-only cookie
    res.cookie('auth_token', token, {
      ...config.cookieOptions,
      maxAge: 24 * 60 * 60 * 1000 // 1 day
    });

    res.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        created_at: user.created_at,
        updated_at: user.updated_at
      }
    });
  } catch (error) {
    next(error);
  }
};

exports.getCurrentUser = async (req, res, next) => {
  try {
    const userId = req.user.userId;

    const userResult = await db.query('SELECT id, name, email, created_at, updated_at FROM users WHERE id = $1', [userId]);
    
    if (userResult.rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }

    res.json({ user: userResult.rows[0] });
  } catch (error) {
    next(error);
  }
};

exports.logout = (req, res) => {
  res.clearCookie('auth_token', { ...config.cookieOptions });
  res.json({ message: 'Logged out successfully' });
};

exports.demoLogin = async (req, res, next) => {
  try {
    // 1. Find or create idempotent demo interviewer account
    let userResult = await db.query(
      'SELECT id, name, email, created_at, updated_at FROM users WHERE email = $1',
      [DEMO_INTERVIEWER_EMAIL]
    );

    let demoUser = userResult.rows[0];
    if (!demoUser) {
      const randomPassword = crypto.randomBytes(24).toString('hex');
      const passwordHash = await bcrypt.hash(randomPassword, 10);
      const insertUserRes = await db.query(
        `INSERT INTO users (name, email, password_hash)
         VALUES ($1, $2, $3)
         ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name
         RETURNING id, name, email, created_at, updated_at`,
        [DEMO_INTERVIEWER_NAME, DEMO_INTERVIEWER_EMAIL, passwordHash]
      );
      demoUser = insertUserRes.rows[0];
    }

    // 2. Find an existing live/usable demo interview or create a fresh one
    const existingInterviewRes = await db.query(
      `SELECT i.id
       FROM interviews i
       JOIN interview_participants ip ON i.id = ip.interview_id
       WHERE ip.user_id = $1
         AND ip.role = 'INTERVIEWER'
         AND i.status IN ('SCHEDULED', 'IN_PROGRESS')
         AND (i.timer_ends_at IS NULL OR i.timer_ends_at > CURRENT_TIMESTAMP + INTERVAL '5 minutes')
       ORDER BY i.created_at DESC
       LIMIT 1`,
      [demoUser.id]
    );

    let demoInterviewId = existingInterviewRes.rows[0]?.id;

    if (!demoInterviewId) {
      const createdInterviewRes = await db.query(
        `INSERT INTO interviews (title, status, duration_minutes, started_at, timer_ends_at)
         VALUES ($1, 'IN_PROGRESS', 45, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP + INTERVAL '45 minutes')
         RETURNING id`,
        ['Live Demo Interview']
      );
      demoInterviewId = createdInterviewRes.rows[0].id;

      await db.query(
        `INSERT INTO interview_participants (interview_id, user_id, role, joined_at)
         VALUES ($1, $2, 'INTERVIEWER', CURRENT_TIMESTAMP)
         ON CONFLICT (interview_id, user_id) DO NOTHING`,
        [demoInterviewId, demoUser.id]
      );
    }

    // 3. Ensure Two Sum + one MEDIUM problem (if available) are assigned
    const problemsRes = await db.query(
      `SELECT id, title, difficulty
       FROM problems
       WHERE LOWER(title) = 'two sum' OR difficulty = 'MEDIUM'
       ORDER BY CASE WHEN LOWER(title) = 'two sum' THEN 0 ELSE 1 END, created_at ASC`
    );

    const assignedIds = [];
    const twoSum = problemsRes.rows.find((p) => (p.title || '').toLowerCase() === 'two sum');
    if (twoSum) assignedIds.push(twoSum.id);
    const mediumProb = problemsRes.rows.find((p) => p.difficulty === 'MEDIUM' && p.id !== twoSum?.id);
    if (mediumProb) assignedIds.push(mediumProb.id);

    for (const problemId of assignedIds) {
      await db.query(
        `INSERT INTO interview_problems (interview_id, problem_id)
         VALUES ($1, $2)
         ON CONFLICT (interview_id, problem_id) DO NOTHING`,
        [demoInterviewId, problemId]
      );
    }

    // 4. Sign the exact same auth cookie/token mechanism as normal login
    const token = jwt.sign(
      { userId: demoUser.id, email: demoUser.email },
      config.jwtSecret,
      { expiresIn: '1d' }
    );

    res.cookie('auth_token', token, {
      ...config.cookieOptions,
      maxAge: 24 * 60 * 60 * 1000
    });

    res.json({
      user: {
        id: demoUser.id,
        name: demoUser.name,
        email: demoUser.email,
        created_at: demoUser.created_at,
        updated_at: demoUser.updated_at
      },
      demoInterviewId
    });
  } catch (error) {
    next(error);
  }
};

exports.demoCandidateJoin = async (req, res, next) => {
  try {
    const { interviewId } = req.body || {};
    if (!interviewId) {
      return res.status(400).json({ error: 'interviewId is required' });
    }

    // Only allow frictionless candidate join on active interviews hosted by the demo recruiter
    const demoInterviewRes = await db.query(
      `SELECT i.id, i.status
       FROM interviews i
       JOIN interview_participants ip ON i.id = ip.interview_id
       JOIN users u ON ip.user_id = u.id
       WHERE i.id = $1 AND u.email = $2 AND ip.role = 'INTERVIEWER'
       LIMIT 1`,
      [interviewId, DEMO_INTERVIEWER_EMAIL]
    );

    if (demoInterviewRes.rows.length === 0) {
      return res.status(403).json({ error: 'Guest invite link is only enabled for demo interviews' });
    }

    if (['COMPLETED', 'CANCELLED'].includes(demoInterviewRes.rows[0].status)) {
      return res.status(400).json({ error: 'This demo interview has already ended' });
    }

    const suffix = crypto.randomBytes(4).toString('hex');
    const guestEmail = `demo-candidate-${suffix}@interviewsandbox.dev`;
    const passwordHash = await bcrypt.hash(crypto.randomBytes(16).toString('hex'), 10);

    const userRes = await db.query(
      `INSERT INTO users (name, email, password_hash)
       VALUES ($1, $2, $3)
       RETURNING id, name, email, created_at, updated_at`,
      [`Demo Candidate (${suffix.slice(0, 4)})`, guestEmail, passwordHash]
    );
    const guestUser = userRes.rows[0];

    await db.query(
      `INSERT INTO interview_participants (interview_id, user_id, role, joined_at)
       VALUES ($1, $2, 'CANDIDATE', CURRENT_TIMESTAMP)
       ON CONFLICT (interview_id, user_id) DO NOTHING`,
      [interviewId, guestUser.id]
    );

    const token = jwt.sign(
      { userId: guestUser.id, email: guestUser.email },
      config.jwtSecret,
      { expiresIn: '1d' }
    );

    res.cookie('auth_token', token, {
      ...config.cookieOptions,
      maxAge: 24 * 60 * 60 * 1000
    });

    res.json({
      user: guestUser,
      interviewId
    });
  } catch (error) {
    next(error);
  }
};
