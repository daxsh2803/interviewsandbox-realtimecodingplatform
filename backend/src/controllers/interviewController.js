const db = require('../db');

exports.createInterview = async (req, res, next) => {
  const client = await db.pool.connect();
  try {
    const { title, scheduled_at, duration_minutes } = req.body;
    const userId = req.user.userId;

    if (!title) {
      return res.status(400).json({ error: 'Title is required' });
    }

    let parsedDuration = 45;
    if (duration_minutes !== undefined && duration_minutes !== null && duration_minutes !== '') {
      parsedDuration = Number(duration_minutes);
      if (!Number.isInteger(parsedDuration) || parsedDuration < 5 || parsedDuration > 240) {
        return res.status(400).json({
          error: 'duration_minutes must be an integer between 5 and 240'
        });
      }
    }

    await client.query('BEGIN');

    const interviewResult = await client.query(
      'INSERT INTO interviews (title, scheduled_at, duration_minutes) VALUES ($1, $2, $3) RETURNING *',
      [title, scheduled_at || null, parsedDuration]
    );

    const interview = interviewResult.rows[0];

    await client.query(
      'INSERT INTO interview_participants (interview_id, user_id, role, joined_at) VALUES ($1, $2, $3, CURRENT_TIMESTAMP)',
      [interview.id, userId, 'INTERVIEWER']
    );

    await client.query('COMMIT');

    res.status(201).json({ interview });
  } catch (error) {
    await client.query('ROLLBACK');
    next(error);
  } finally {
    client.release();
  }
};

exports.getInterviews = async (req, res, next) => {
  try {
    const userId = req.user.userId;
    let { page = 1, limit = 50 } = req.query;
    page = Math.max(1, parseInt(page, 10) || 1);
    limit = Math.max(1, Math.min(100, parseInt(limit, 10) || 50));

    const offset = (page - 1) * limit;

    const result = await db.query(`
      SELECT
        i.*,
        p.role,
        CASE WHEN p.role = 'INTERVIEWER' THEN e.recommendation ELSE NULL END AS recommendation,
        COALESCE((
          SELECT json_agg(
            json_build_object('id', u.id, 'name', u.name, 'email', u.email)
            ORDER BY u.email ASC
          )
          FROM interview_participants cp
          JOIN users u ON cp.user_id = u.id
          WHERE cp.interview_id = i.id AND cp.role = 'CANDIDATE'
        ), '[]'::json) AS candidates
      FROM interviews i
      JOIN interview_participants p ON i.id = p.interview_id
      LEFT JOIN interview_evaluations e ON e.interview_id = i.id
      WHERE p.user_id = $1
      ORDER BY i.created_at DESC
      LIMIT $2 OFFSET $3
    `, [userId, limit, offset]);

    const countRes = await db.query(`
      SELECT COUNT(*)
      FROM interviews i
      JOIN interview_participants p ON i.id = p.interview_id
      WHERE p.user_id = $1
    `, [userId]);
    const total = parseInt(countRes.rows[0].count, 10);

    res.json({
      interviews: result.rows,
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

const { LANGUAGE_IDS: ALLOWED_EDITOR_LANGUAGES } = require('../config/languages');

const getProblemLanguageRedisKey = (interviewId, problemId) =>
  `interview:${interviewId}:problem:${problemId}:language`;

const normalizeEditorLanguage = (lang) => {
  if (typeof lang !== 'string') return 'javascript';
  const normalized = lang.trim().toLowerCase();
  return ALLOWED_EDITOR_LANGUAGES.includes(normalized) ? normalized : 'javascript';
};

const readRedisLanguage = async (interviewId, problemId) => {
  try {
    const { redisClient } = require('../db/redis');
    if (redisClient && redisClient.isReady && typeof redisClient.get === 'function') {
      const cached = await redisClient.get(getProblemLanguageRedisKey(interviewId, problemId));
      if (cached && ALLOWED_EDITOR_LANGUAGES.includes(cached)) {
        return cached;
      }
    }
  } catch (e) {}
  return null;
};

exports.getInterviewById = async (req, res, next) => {
  try {
    const { id } = req.params;

    // We can rely on requireParticipant middleware to ensure they have access.

    const interviewResult = await db.query('SELECT * FROM interviews WHERE id = $1', [id]);

    if (interviewResult.rows.length === 0) {
      return res.status(404).json({ error: 'Interview not found' });
    }

    const interview = interviewResult.rows[0];

    const participantsResult = await db.query(`
      SELECT u.id, u.name, u.email, p.role, p.joined_at
      FROM interview_participants p
      JOIN users u ON p.user_id = u.id
      WHERE p.interview_id = $1
    `, [id]);

    const problemsResult = await db.query(`
      SELECT p.id, p.title, p.description, p.difficulty, p.created_by, p.created_at, p.starter_code, p.constraints, ip.language
      FROM interview_problems ip
      JOIN problems p ON ip.problem_id = p.id
      WHERE ip.interview_id = $1
    `, [id]);

    const hydratedProblems = await Promise.all(
      problemsResult.rows.map(async (row) => {
        const cachedLang = await readRedisLanguage(id, row.id);
        return {
          ...row,
          language: cachedLang || normalizeEditorLanguage(row.language),
        };
      })
    );

    interview.participants = participantsResult.rows;
    interview.problems = hydratedProblems;

    res.json({
      interview,
      serverNow: new Date().toISOString()
    });
  } catch (error) {
    next(error);
  }
};

exports.addParticipant = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { user_id, userId: bodyUserId, email, role: rawRole } = req.body;
    const targetUserId = user_id || bodyUserId;
    const normalizedEmail = typeof email === 'string' ? email.trim() : '';
    const role = rawRole === undefined ? (normalizedEmail ? 'CANDIDATE' : undefined) : rawRole;

    if (!targetUserId && !normalizedEmail) {
      return res.status(400).json({ error: 'user_id or email is required' });
    }

    if (!role || !['INTERVIEWER', 'CANDIDATE'].includes(role)) {
      return res.status(400).json({ error: 'Role must be INTERVIEWER or CANDIDATE' });
    }

    const interviewRes = await db.query('SELECT status FROM interviews WHERE id = $1', [id]);
    if (interviewRes.rows.length === 0) {
      return res.status(404).json({ error: 'Interview not found' });
    }
    if (['COMPLETED', 'CANCELLED'].includes(interviewRes.rows[0].status)) {
      return res.status(400).json({ error: 'Cannot modify a completed or cancelled interview' });
    }

    let userResult;
    if (targetUserId) {
      userResult = await db.query('SELECT id, name, email FROM users WHERE id = $1', [targetUserId]);
      if (userResult.rows.length === 0) {
        return res.status(404).json({ error: 'User not found' });
      }
    } else {
      userResult = await db.query(
        'SELECT id, name, email FROM users WHERE LOWER(email) = LOWER($1)',
        [normalizedEmail]
      );
      if (userResult.rows.length === 0) {
        return res.status(404).json({ error: 'No account found with that email address.' });
      }
    }

    const targetUser = userResult.rows[0];

    const existingParticipant = await db.query(
      'SELECT role FROM interview_participants WHERE interview_id = $1 AND user_id = $2',
      [id, targetUser.id]
    );

    if (existingParticipant.rows.length > 0) {
      return res.status(409).json({ error: 'User is already a participant in this interview.' });
    }

    try {
      await db.query(
        'INSERT INTO interview_participants (interview_id, user_id, role, joined_at) VALUES ($1, $2, $3, CURRENT_TIMESTAMP)',
        [id, targetUser.id, role]
      );
    } catch (insertErr) {
      if (insertErr.code === '23505') {
        return res.status(409).json({ error: 'User is already a participant in this interview.' });
      }
      throw insertErr;
    }

    res.status(201).json({
      message: 'Participant added successfully',
      participant: {
        user_id: targetUser.id,
        name: targetUser.name || null,
        email: targetUser.email || null,
        role
      }
    });
  } catch (error) {
    next(error);
  }
};

exports.assignProblem = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { problem_id } = req.body;

    if (!problem_id) {
      return res.status(400).json({ error: 'problem_id is required' });
    }

    const interviewRes = await db.query('SELECT status FROM interviews WHERE id = $1', [id]);
    if (interviewRes.rows.length === 0) {
      return res.status(404).json({ error: 'Interview not found' });
    }
    if (['COMPLETED', 'CANCELLED'].includes(interviewRes.rows[0].status)) {
      return res.status(400).json({ error: 'Cannot modify a completed or cancelled interview' });
    }

    const problemResult = await db.query(
      'SELECT id, title, description, difficulty, created_by, created_at, starter_code FROM problems WHERE id = $1',
      [problem_id]
    );

    if (problemResult.rows.length === 0) {
      return res.status(404).json({ error: 'Problem not found' });
    }

    const existingProblem = await db.query(
      'SELECT * FROM interview_problems WHERE interview_id = $1 AND problem_id = $2',
      [id, problem_id]
    );

    if (existingProblem.rows.length > 0) {
      return res.status(409).json({ error: 'Problem is already assigned to this interview' });
    }

    await db.query(
      'INSERT INTO interview_problems (interview_id, problem_id) VALUES ($1, $2)',
      [id, problem_id]
    );

    const probRow = problemResult.rows[0];
    const assignedProblem = {
      ...probRow,
      problem_id: probRow.id || problem_id,
      language: 'javascript'
    };

    try {
      const { getIo } = require('../socket');
      const io = getIo();
      if (io) {
        io.to(`interview:${id}`).emit('interview:problem-assigned', {
          interviewId: id,
          problem: assignedProblem
        });
        io.to(`interview:${id}`).emit('interview:activity', {
          type: 'problem_assigned',
          problemId: problem_id,
          timestamp: new Date().toISOString()
        });
      }
    } catch (e) {}

    res.status(201).json({
      message: 'Problem assigned successfully',
      problem: assignedProblem
    });
  } catch (error) {
    next(error);
  }
};

exports.removeProblem = async (req, res, next) => {
  try {
    const { id, problemId } = req.params;

    const interviewRes = await db.query('SELECT status FROM interviews WHERE id = $1', [id]);
    if (interviewRes.rows.length === 0) {
      return res.status(404).json({ error: 'Interview not found' });
    }
    if (['COMPLETED', 'CANCELLED'].includes(interviewRes.rows[0].status)) {
      return res.status(400).json({ error: 'Cannot modify a completed or cancelled interview' });
    }

    const result = await db.query(
      'DELETE FROM interview_problems WHERE interview_id = $1 AND problem_id = $2 RETURNING *',
      [id, problemId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Problem not assigned to this interview' });
    }

    res.json({ message: 'Problem removed successfully' });
  } catch (error) {
    next(error);
  }
};

exports.updateStatus = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    const validStatuses = ['SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'];

    if (!status || !validStatuses.includes(status)) {
      return res.status(400).json({
        error: `Status must be one of: ${validStatuses.join(', ')}`
      });
    }

    const interviewResult = await db.query(
      'SELECT duration_minutes, status FROM interviews WHERE id = $1',
      [id]
    );

    if (interviewResult.rows.length === 0) {
      return res.status(404).json({ error: 'Interview not found' });
    }

    const currentStatus = interviewResult.rows[0].status;

    if (currentStatus === status) {
      return res.json({ message: 'Status is already set to this value' });
    }

    // Lifecycle constraints
    const allowedTransitions = {
      SCHEDULED: ['IN_PROGRESS', 'CANCELLED'],
      IN_PROGRESS: ['COMPLETED', 'CANCELLED'],
      COMPLETED: [],
      CANCELLED: []
    };

    if (!allowedTransitions[currentStatus]?.includes(status)) {
      return res.status(400).json({
        error: `Invalid status transition from ${currentStatus} to ${status}`
      });
    }

    let query = 'UPDATE interviews SET status = $1, updated_at = CURRENT_TIMESTAMP';
    const params = [status, id];

    if (status === 'IN_PROGRESS' && currentStatus === 'SCHEDULED') {
      query += ", started_at = CURRENT_TIMESTAMP, timer_ends_at = CURRENT_TIMESTAMP + (COALESCE(duration_minutes, 45) * INTERVAL '1 minute')";
    } else if (
      (status === 'COMPLETED' || status === 'CANCELLED') &&
      currentStatus !== 'COMPLETED' &&
      currentStatus !== 'CANCELLED'
    ) {
      query += ', ended_at = CURRENT_TIMESTAMP';
    }

    query += ' WHERE id = $2 RETURNING *';

    const result = await db.query(query, params);
    const updatedInterview = result.rows[0];
    const serverNow = new Date().toISOString();

    if (status === 'IN_PROGRESS' && currentStatus === 'SCHEDULED') {
      try {
        const { getIo } = require('../socket');
        const io = getIo();
        if (io) {
          io.to(`interview:${id}`).emit('interview:timer-updated', {
            interviewId: id,
            status: updatedInterview.status,
            started_at: updatedInterview.started_at,
            timer_ends_at: updatedInterview.timer_ends_at,
            duration_minutes: updatedInterview.duration_minutes,
            serverNow
          });
          io.to(`interview:${id}`).emit('interview:activity', {
            type: 'interview_started',
            timestamp: serverNow
          });
        }
      } catch (e) {}
    }

    // Handle COMPLETED side effects
    if (status === 'COMPLETED') {
      const { getIo } = require('../socket');
      const { redisClient } = require('../db/redis');
      const { docs } = require('../yjsManager');

      // Save snapshots BEFORE cleanup
      const problemRes = await db.query(
        'SELECT problem_id, language FROM interview_problems WHERE interview_id = $1',
        [id]
      );

      for (const row of problemRes.rows) {
        const docId = `${id}:${row.problem_id}`;
        const doc = docs.get(docId);

        if (doc) {
          const sourceCode = doc.getText('sourceCode').toString();

          if (sourceCode) {
            const cachedLang = await readRedisLanguage(id, row.problem_id);
            const snapshotLang = cachedLang || normalizeEditorLanguage(row.language);
            await db.query(
              `INSERT INTO interview_snapshots (interview_id, snapshot_content, language, trigger_type)
               VALUES ($1, $2, $3, $4)`,
              [id, sourceCode, snapshotLang, 'TERMINATION']
            );
            const { captureCodeSnapshot } = require('../services/playbackSnapshotService');
            await captureCodeSnapshot({
              interviewId: id,
              problemId: row.problem_id,
              code: sourceCode,
              language: snapshotLang,
              triggerType: 'FINAL',
              allowWhenNotLive: true,
            });
          }
        }
      }

      // Clean ephemeral state
      await redisClient.del(`interview:${id}:editor:lock`);
      await redisClient.del(`interview:${id}:active-problem`);

      // Emit ended event
      const io = getIo();

      if (io) {
        io.to(`interview:${id}`).emit('interview:ended', {
          interviewId: id,
          status: 'COMPLETED'
        });

        io.to(`interview:${id}`).emit('interview:report-updated', {
          type: 'interview_completed'
        });
      }
    }

    res.json({ interview: updatedInterview, serverNow });
  } catch (error) {
    next(error);
  }
};

exports.extendTimer = async (req, res, next) => {
  try {
    const { id } = req.params;
    const rawMinutes = req.body?.minutes === undefined ? 5 : Number(req.body.minutes);

    if (!Number.isInteger(rawMinutes) || rawMinutes < 1 || rawMinutes > 60) {
      return res.status(400).json({
        error: 'minutes must be an integer between 1 and 60'
      });
    }

    const interviewResult = await db.query(
      'SELECT duration_minutes, timer_ends_at, status FROM interviews WHERE id = $1',
      [id]
    );

    if (interviewResult.rows.length === 0) {
      return res.status(404).json({ error: 'Interview not found' });
    }

    if (interviewResult.rows[0].status !== 'IN_PROGRESS') {
      return res.status(400).json({
        error: 'Timer can only be extended while the interview is live (IN_PROGRESS)'
      });
    }

    const updateRes = await db.query(
      `UPDATE interviews
       SET timer_ends_at = GREATEST(COALESCE(timer_ends_at, CURRENT_TIMESTAMP), CURRENT_TIMESTAMP) + ($1 * INTERVAL '1 minute'),
           duration_minutes = COALESCE(duration_minutes, 45) + $1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $2
       RETURNING *`,
      [rawMinutes, id]
    );

    const updatedInterview = updateRes.rows[0];
    const serverNow = new Date().toISOString();

    try {
      const { getIo } = require('../socket');
      const io = getIo();
      if (io) {
        io.to(`interview:${id}`).emit('interview:timer-updated', {
          interviewId: id,
          status: updatedInterview.status,
          started_at: updatedInterview.started_at,
          timer_ends_at: updatedInterview.timer_ends_at,
          duration_minutes: updatedInterview.duration_minutes,
          addedMinutes: rawMinutes,
          serverNow
        });
        io.to(`interview:${id}`).emit('interview:activity', {
          type: 'timer_extended',
          minutes: rawMinutes,
          timestamp: serverNow
        });
      }
    } catch (e) {}

    res.json({
      interview: updatedInterview,
      timer_ends_at: updatedInterview.timer_ends_at,
      duration_minutes: updatedInterview.duration_minutes,
      serverNow
    });
  } catch (error) {
    next(error);
  }
};

exports.setLock = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { locked } = req.body;

    if (typeof locked !== 'boolean') {
      return res.status(400).json({ error: 'locked must be a boolean' });
    }

    const interviewRes = await db.query('SELECT status FROM interviews WHERE id = $1', [id]);
    if (interviewRes.rows.length === 0) {
      return res.status(404).json({ error: 'Interview not found' });
    }
    if (['COMPLETED', 'CANCELLED'].includes(interviewRes.rows[0].status)) {
      return res.status(400).json({ error: 'Cannot modify a completed or cancelled interview' });
    }

    const { redisClient } = require('../db/redis');
    const lockKey = `interview:${id}:editor:lock`;

    if (locked) {
      await redisClient.set(lockKey, 'locked');
    } else {
      await redisClient.del(lockKey);
    }

    const { getIo } = require('../socket');
    const io = getIo();

    if (io) {
      io.to(`interview:${id}`).emit(
        locked ? 'interview:editor-lock' : 'interview:editor-unlock',
        {
          interviewId: id,
          locked
        }
      );

      // Candidate activity event for interviewer
      io.to(`interview:${id}`).emit('interview:activity', {
        type: 'editor_lock',
        locked,
        timestamp: new Date().toISOString()
      });
    }

    res.json({ locked });
  } catch (error) {
    next(error);
  }
};

exports.getLock = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { redisClient } = require('../db/redis');
    const lockKey = `interview:${id}:editor:lock`;

    const lockState = await redisClient.get(lockKey);
    const locked = lockState === 'locked';

    res.json({ locked });
  } catch (error) {
    next(error);
  }
};

exports.setActiveProblem = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { problemId } = req.body;

    if (!problemId) {
      return res.status(400).json({ error: 'problemId is required' });
    }

    const interviewRes = await db.query('SELECT status FROM interviews WHERE id = $1', [id]);
    if (interviewRes.rows.length === 0) {
      return res.status(404).json({ error: 'Interview not found' });
    }
    if (['COMPLETED', 'CANCELLED'].includes(interviewRes.rows[0].status)) {
      return res.status(400).json({ error: 'Cannot modify a completed or cancelled interview' });
    }

    // Verify problem belongs to interview and gather safe metadata for live broadcast
    const problemResult = await db.query(
      `SELECT p.id, p.title, p.description, p.difficulty, p.created_by, p.created_at, p.starter_code, ip.language
       FROM interview_problems ip
       LEFT JOIN problems p ON ip.problem_id = p.id
       WHERE ip.interview_id = $1 AND ip.problem_id = $2`,
      [id, problemId]
    );

    if (problemResult.rows.length === 0) {
      return res.status(403).json({
        error: 'Problem is not assigned to this interview'
      });
    }

    const { redisClient } = require('../db/redis');
    const problemKey = `interview:${id}:active-problem`;

    await redisClient.set(problemKey, problemId);

    const probRow = problemResult.rows[0];
    const cachedLang = await readRedisLanguage(id, problemId);
    const resolvedLanguage = cachedLang || normalizeEditorLanguage(probRow?.language);
    const problemPayload = probRow?.title
      ? {
          id: probRow.id || problemId,
          problem_id: problemId,
          title: probRow.title,
          description: probRow.description,
          difficulty: probRow.difficulty,
          created_by: probRow.created_by,
          created_at: probRow.created_at,
          starter_code: probRow.starter_code,
          language: resolvedLanguage
        }
      : undefined;

    const { getIo } = require('../socket');
    const io = getIo();

    if (io) {
      io.to(`interview:${id}`).emit('problem:pushed', {
        interviewId: id,
        problemId,
        problem: problemPayload
      });

      // Candidate activity event
      io.to(`interview:${id}`).emit('interview:activity', {
        type: 'problem_pushed',
        problemId,
        timestamp: new Date().toISOString()
      });
    }

    res.json({ problemId });
  } catch (error) {
    next(error);
  }
};

exports.getActiveProblem = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { redisClient } = require('../db/redis');
    const problemKey = `interview:${id}:active-problem`;

    const problemId = await redisClient.get(problemKey);

    res.json({ problemId });
  } catch (error) {
    next(error);
  }
};

exports.setProblemLanguage = async (req, res, next) => {
  try {
    const { id, problemId } = req.params;
    const rawLanguage = req.body?.language;
    const normalized = typeof rawLanguage === 'string' ? rawLanguage.trim().toLowerCase() : '';

    if (!ALLOWED_EDITOR_LANGUAGES.includes(normalized)) {
      return res.status(400).json({
        error: `Language must be one of: ${ALLOWED_EDITOR_LANGUAGES.join(', ')}`
      });
    }

    const interviewRes = await db.query('SELECT status FROM interviews WHERE id = $1', [id]);
    if (interviewRes.rows.length === 0) {
      return res.status(404).json({ error: 'Interview not found' });
    }
    if (['COMPLETED', 'CANCELLED'].includes(interviewRes.rows[0].status)) {
      return res.status(400).json({ error: 'Cannot modify a completed or cancelled interview' });
    }

    // Respect editor lock for candidates
    let isLocked = false;
    try {
      const { redisClient } = require('../db/redis');
      if (redisClient && redisClient.isReady && typeof redisClient.get === 'function') {
        const lockState = await redisClient.get(`interview:${id}:editor:lock`);
        isLocked = lockState === 'locked';
      }
    } catch (e) {}

    if (isLocked && req.interviewRole !== 'INTERVIEWER') {
      return res.status(403).json({ error: 'Editor is currently locked by interviewer' });
    }

    const updateRes = await db.query(
      `UPDATE interview_problems
       SET language = $1
       WHERE interview_id = $2 AND problem_id = $3
       RETURNING language`,
      [normalized, id, problemId]
    );

    if (updateRes.rowCount === 0) {
      return res.status(404).json({ error: 'Problem is not assigned to this interview' });
    }

    try {
      const { redisClient } = require('../db/redis');
      if (redisClient && redisClient.isReady && typeof redisClient.set === 'function') {
        await redisClient.set(getProblemLanguageRedisKey(id, problemId), normalized, { EX: 86400 });
      }
    } catch (e) {}

    const { getIo } = require('../socket');
    let io = null;
    try {
      io = getIo();
    } catch (e) {}
    if (io) {
      io.to(`interview:${id}`).emit('interview:language-updated', {
        interviewId: id,
        problemId,
        language: normalized,
        updatedBy: req.user?.userId || null,
      });
    }

    try {
      const { docs } = require('../yjsManager');
      const doc = docs.get(`${id}:${problemId}`);
      if (doc && !doc.isDestroyed) {
        const { captureCodeSnapshot } = require('../services/playbackSnapshotService');
        await captureCodeSnapshot({
          interviewId: id,
          problemId,
          code: doc.getText('sourceCode').toString(),
          language: normalized,
          triggerType: 'LANGUAGE_CHANGE',
          metadata: { language: normalized },
        });
      }
    } catch (e) {}

    res.json({ problemId, language: normalized });
  } catch (error) {
    next(error);
  }
};