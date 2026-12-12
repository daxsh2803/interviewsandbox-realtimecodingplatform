const db = require('../db');
const { buildIntegritySummary } = require('./integrityController');

const ALLOWED_RECOMMENDATIONS = ['STRONG_HIRE', 'HIRE', 'LEAN_HIRE', 'NO_HIRE', 'UNDECIDED'];
const SCORE_FIELDS = ['problem_solving', 'code_quality', 'edge_cases', 'communication'];

const computeAverageScore = (evaluation) => {
  if (!evaluation) return null;
  const nums = SCORE_FIELDS
    .map((k) => evaluation[k])
    .filter((v) => v !== null && v !== undefined && Number.isFinite(Number(v)))
    .map(Number);
  if (nums.length === 0) return null;
  const avg = nums.reduce((acc, n) => acc + n, 0) / nums.length;
  return Math.round(avg * 10) / 10;
};

const normalizeEvaluation = (row, interviewId, fallbackNotes = '') => {
  const base = row || {
    interview_id: interviewId,
    problem_solving: null,
    code_quality: null,
    edge_cases: null,
    communication: null,
    recommendation: 'UNDECIDED',
    summary_notes: fallbackNotes || '',
    updated_at: null,
  };
  return {
    ...base,
    summary_notes: base.summary_notes || fallbackNotes || '',
    recommendation: ALLOWED_RECOMMENDATIONS.includes(base.recommendation) ? base.recommendation : 'UNDECIDED',
    average_score: computeAverageScore(base),
  };
};

exports.getInterviewReport = async (req, res, next) => {
  try {
    const { id } = req.params;
    const userId = req.user.userId;

    const role = req.interviewRole;
    if (role !== 'INTERVIEWER') {
      return res.status(403).json({ error: 'Only interviewers can view the executive interview report.' });
    }

    const interviewRes = await db.query(
      'SELECT id, title, status, duration_minutes, scheduled_at, started_at, ended_at, timer_ends_at, created_at, updated_at FROM interviews WHERE id = $1',
      [id]
    );
    if (interviewRes.rowCount === 0) {
      return res.status(404).json({ error: 'Interview not found' });
    }
    const interview = interviewRes.rows[0];

    const participantsRes = await db.query(`
      SELECT u.id, u.name, u.email, p.role, p.joined_at
      FROM interview_participants p
      JOIN users u ON p.user_id = u.id
      WHERE p.interview_id = $1
    `, [id]);

    const problemsRes = await db.query(`
      SELECT p.id, p.title, p.description, p.difficulty, p.created_by, p.created_at, p.starter_code, ip.language
      FROM interview_problems ip
      JOIN problems p ON ip.problem_id = p.id
      WHERE ip.interview_id = $1
    `, [id]);

    const statsRes = await db.query(`
      SELECT
        (SELECT COUNT(*) FROM code_executions ce WHERE ce.interview_id = $1) AS execution_count,
        (SELECT COUNT(*) FROM submissions s WHERE s.interview_id = $1) AS submission_count,
        (SELECT COUNT(*) FROM submissions s WHERE s.interview_id = $1 AND s.status = 'Accepted') AS accepted_count,
        (SELECT COUNT(DISTINCT s.problem_id) FROM submissions s WHERE s.interview_id = $1) AS problems_attempted,
        (SELECT COUNT(DISTINCT s.problem_id) FROM submissions s WHERE s.interview_id = $1 AND s.status = 'Accepted') AS problems_solved
    `, [id]);
    const rawStats = statsRes.rows[0] || {};
    const executionCount = parseInt(rawStats.execution_count ?? 0, 10) || 0;
    const submissionCount = parseInt(rawStats.submission_count ?? 0, 10) || 0;
    const acceptedCount = parseInt(rawStats.accepted_count ?? 0, 10) || 0;
    const problemsAttempted = parseInt(rawStats.problems_attempted ?? 0, 10) || 0;
    const problemsSolved = parseInt(rawStats.problems_solved ?? 0, 10) || 0;
    const problemsAssigned = problemsRes.rows.length;
    const passRate = submissionCount > 0 ? Math.round((acceptedCount / submissionCount) * 100) : 0;

    const stats = {
      execution_count: executionCount,
      submission_count: submissionCount,
      accepted_count: acceptedCount,
      problems_attempted: problemsAttempted,
      problems_solved: problemsSolved,
      problems_assigned: problemsAssigned,
      pass_rate: passRate
    };

    const evalRes = await db.query(
      'SELECT * FROM interview_evaluations WHERE interview_id = $1 LIMIT 1',
      [id]
    );
    const notesRes = await db.query(
      'SELECT notes FROM interviewer_notes WHERE interview_id = $1 AND interviewer_id = $2',
      [id, userId]
    );
    const legacyNotes = notesRes.rowCount > 0 ? notesRes.rows[0].notes : '';
    const evaluation = normalizeEvaluation(evalRes?.rows?.[0] || null, id, legacyNotes);

    // Fetch submissions summary per problem for best/latest metrics
    const subsSummaryRes = await db.query(
      `SELECT s.id, s.problem_id, s.language, s.source_code, s.status, s.created_at,
              COUNT(sr.id)::int AS total_count,
              COUNT(sr.id) FILTER (WHERE sr.status = 'Accepted')::int AS passed_count,
              MAX(sr.execution_time_ms)::int AS max_time_ms,
              MAX(sr.memory_bytes)::int AS max_memory_bytes
       FROM submissions s
       LEFT JOIN submission_results sr ON sr.submission_id = s.id
       WHERE s.interview_id = $1
       GROUP BY s.id
       ORDER BY s.created_at DESC`,
      [id]
    );
    const subsRows = subsSummaryRes?.rows || [];

    // Fetch latest code snapshot per problem and total snapshot count for playback
    const codeSnapsRes = await db.query(
      `SELECT DISTINCT ON (problem_id) problem_id, code, language, trigger_type, created_at
       FROM interview_code_snapshots
       WHERE interview_id = $1
       ORDER BY problem_id, created_at DESC`,
      [id]
    );
    const latestCodeByProblem = new Map(
      (codeSnapsRes?.rows || []).map((row) => [row.problem_id, row])
    );

    const snapCountRes = await db.query(
      'SELECT COUNT(*)::int AS count FROM interview_code_snapshots WHERE interview_id = $1',
      [id]
    );
    const snapshotCount = snapCountRes?.rows?.[0]?.count ?? 0;

    // Live Yjs doc fallback when room is active or final snapshot hasn't flushed yet
    let liveDocsMap = null;
    try {
      liveDocsMap = require('../yjsManager').docs;
    } catch (e) {}

    const enrichedProblems = problemsRes.rows.map((prob) => {
      const probSubs = subsRows.filter((s) => s.problem_id === prob.id);
      const latestSubmission = probSubs[0] || null;
      const bestSubmission = probSubs.reduce((best, cur) => {
        if (!best) return cur;
        if (cur.status === 'Accepted' && best.status !== 'Accepted') return cur;
        if ((cur.passed_count || 0) > (best.passed_count || 0)) return cur;
        return best;
      }, null);

      const snap = latestCodeByProblem.get(prob.id);
      let liveCode = null;
      if (liveDocsMap) {
        const doc = liveDocsMap.get(`${id}:${prob.id}`);
        if (doc && !doc.isDestroyed) {
          liveCode = doc.getText('sourceCode').toString();
        }
      }

      const finalCode = snap?.code ?? liveCode ?? latestSubmission?.source_code ?? '';
      const resolvedLanguage = snap?.language || prob.language || latestSubmission?.language || 'javascript';

      return {
        ...prob,
        language: resolvedLanguage,
        final_code: finalCode,
        latest_submission: latestSubmission ? {
          id: latestSubmission.id,
          status: latestSubmission.status,
          language: latestSubmission.language,
          passed_count: latestSubmission.passed_count ?? 0,
          total_count: latestSubmission.total_count ?? 0,
          execution_time_ms: latestSubmission.max_time_ms ?? null,
          memory_bytes: latestSubmission.max_memory_bytes ?? null,
          created_at: latestSubmission.created_at,
        } : null,
        best_submission: bestSubmission ? {
          id: bestSubmission.id,
          status: bestSubmission.status,
          language: bestSubmission.language,
          passed_count: bestSubmission.passed_count ?? 0,
          total_count: bestSubmission.total_count ?? 0,
          execution_time_ms: bestSubmission.max_time_ms ?? null,
          memory_bytes: bestSubmission.max_memory_bytes ?? null,
          created_at: bestSubmission.created_at,
        } : null,
      };
    });

    const integrityRes = await db.query(
      `SELECT e.id, e.interview_id, e.user_id, e.event_type, e.metadata, e.created_at,
              u.name AS user_name, u.email AS user_email
       FROM interview_integrity_events e
       LEFT JOIN users u ON e.user_id = u.id
       WHERE e.interview_id = $1
       ORDER BY e.created_at ASC, e.id ASC`,
      [id]
    );
    const integrityEvents = integrityRes?.rows || [];
    const integritySummary = buildIntegritySummary(integrityEvents);

    let whiteboard = {
      interview_id: id,
      elements: [],
      app_state: {},
      updated_at: null,
    };
    try {
      const wbRes = await db.query(
        'SELECT interview_id, elements, app_state, updated_at FROM interview_whiteboards WHERE interview_id = $1',
        [id]
      );
      const wbRow = wbRes?.rows?.[0];
      if (wbRow) {
        whiteboard = {
          interview_id: wbRow.interview_id,
          elements: Array.isArray(wbRow.elements) ? wbRow.elements : [],
          app_state: wbRow.app_state && typeof wbRow.app_state === 'object' ? wbRow.app_state : {},
          updated_at: wbRow.updated_at || null,
        };
      }
    } catch (e) {}

    res.json({
      interview,
      participants: participantsRes.rows,
      problems: enrichedProblems,
      stats,
      evaluation,
      notes: evaluation.summary_notes || null,
      integrity: {
        summary: integritySummary,
        events: integrityEvents,
      },
      playback: {
        snapshotCount,
        available: snapshotCount > 0,
      },
      whiteboard,
    });
  } catch (error) {
    next(error);
  }
};

exports.getEvaluation = async (req, res, next) => {
  try {
    const { id } = req.params;
    const userId = req.user.userId;

    if (req.interviewRole !== 'INTERVIEWER') {
      return res.status(403).json({ error: 'Only interviewers can access evaluation scorecards.' });
    }

    const evalRes = await db.query(
      'SELECT * FROM interview_evaluations WHERE interview_id = $1 LIMIT 1',
      [id]
    );

    let fallbackNotes = '';
    if (!evalRes?.rows?.length || !evalRes.rows[0].summary_notes) {
      const notesRes = await db.query(
        'SELECT notes FROM interviewer_notes WHERE interview_id = $1 AND interviewer_id = $2',
        [id, userId]
      );
      if (notesRes?.rowCount > 0) {
        fallbackNotes = notesRes.rows[0].notes || '';
      }
    }

    const evaluation = normalizeEvaluation(evalRes?.rows?.[0] || null, id, fallbackNotes);
    res.json({ evaluation });
  } catch (error) {
    next(error);
  }
};

exports.upsertEvaluation = async (req, res, next) => {
  try {
    const { id } = req.params;
    const userId = req.user.userId;

    if (req.interviewRole !== 'INTERVIEWER') {
      return res.status(403).json({ error: 'Only interviewers can modify evaluation scorecards.' });
    }

    const body = req.body || {};
    const parsedScores = {};
    for (const field of SCORE_FIELDS) {
      const raw = body[field];
      if (raw === undefined || raw === null || raw === '') {
        parsedScores[field] = null;
      } else {
        const num = Number(raw);
        if (!Number.isInteger(num) || num < 1 || num > 5) {
          return res.status(400).json({
            error: `${field} must be an integer between 1 and 5`
          });
        }
        parsedScores[field] = num;
      }
    }

    const rawRec = body.recommendation === undefined || body.recommendation === null || body.recommendation === ''
      ? 'UNDECIDED'
      : String(body.recommendation).trim().toUpperCase();

    if (!ALLOWED_RECOMMENDATIONS.includes(rawRec)) {
      return res.status(400).json({
        error: `recommendation must be one of: ${ALLOWED_RECOMMENDATIONS.join(', ')}`
      });
    }

    const summaryNotes = typeof body.summary_notes === 'string' ? body.summary_notes : '';

    const upsertRes = await db.query(
      `INSERT INTO interview_evaluations
         (interview_id, interviewer_id, problem_solving, code_quality, edge_cases, communication, recommendation, summary_notes, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CURRENT_TIMESTAMP)
       ON CONFLICT (interview_id) DO UPDATE SET
         interviewer_id = EXCLUDED.interviewer_id,
         problem_solving = EXCLUDED.problem_solving,
         code_quality = EXCLUDED.code_quality,
         edge_cases = EXCLUDED.edge_cases,
         communication = EXCLUDED.communication,
         recommendation = EXCLUDED.recommendation,
         summary_notes = EXCLUDED.summary_notes,
         updated_at = CURRENT_TIMESTAMP
       RETURNING *`,
      [
        id,
        userId,
        parsedScores.problem_solving,
        parsedScores.code_quality,
        parsedScores.edge_cases,
        parsedScores.communication,
        rawRec,
        summaryNotes,
      ]
    );

    // Keep legacy interviewer_notes table synced best-effort
    try {
      await db.query(
        `INSERT INTO interviewer_notes (interview_id, interviewer_id, notes)
         VALUES ($1, $2, $3)
         ON CONFLICT (interview_id, interviewer_id)
         DO UPDATE SET notes = EXCLUDED.notes, updated_at = CURRENT_TIMESTAMP`,
        [id, userId, summaryNotes]
      );
    } catch (e) {}

    try {
      const { getSocketIo } = require('../socket');
      const io = getSocketIo();
      if (io) {
        io.to(`interview:${id}:interviewers`).emit('interview:report-updated', { type: 'evaluation' });
      }
    } catch (e) {}

    const evaluation = normalizeEvaluation(upsertRes?.rows?.[0] || {
      interview_id: id,
      interviewer_id: userId,
      ...parsedScores,
      recommendation: rawRec,
      summary_notes: summaryNotes,
    }, id);

    res.json({ evaluation });
  } catch (error) {
    next(error);
  }
};

exports.getPlayback = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { problemId } = req.query;

    if (req.interviewRole !== 'INTERVIEWER') {
      return res.status(403).json({ error: 'Only interviewers can view code timeline playback.' });
    }

    const interviewRes = await db.query(
      'SELECT id, title, status, duration_minutes, started_at, ended_at, created_at FROM interviews WHERE id = $1',
      [id]
    );
    if (interviewRes.rowCount === 0) {
      return res.status(404).json({ error: 'Interview not found' });
    }

    const problemsRes = await db.query(
      `SELECT p.id, p.title, p.difficulty, ip.language
       FROM interview_problems ip
       JOIN problems p ON ip.problem_id = p.id
       WHERE ip.interview_id = $1`,
      [id]
    );

    const snapshotQuery = problemId
      ? `SELECT id, interview_id, problem_id, code, language, trigger_type, metadata, created_at
         FROM interview_code_snapshots
         WHERE interview_id = $1 AND problem_id = $2
         ORDER BY created_at ASC, id ASC`
      : `SELECT id, interview_id, problem_id, code, language, trigger_type, metadata, created_at
         FROM interview_code_snapshots
         WHERE interview_id = $1
         ORDER BY created_at ASC, id ASC`;

    const snapshotParams = problemId ? [id, problemId] : [id];
    const snapshotsRes = await db.query(snapshotQuery, snapshotParams);

    const integrityRes = await db.query(
      `SELECT id, interview_id, user_id, event_type, metadata, created_at
       FROM interview_integrity_events
       WHERE interview_id = $1
       ORDER BY created_at ASC, id ASC`,
      [id]
    );

    res.json({
      interviewId: id,
      interview: interviewRes.rows[0],
      problems: problemsRes?.rows || [],
      snapshots: snapshotsRes?.rows || [],
      integrityEvents: integrityRes?.rows || [],
    });
  } catch (error) {
    next(error);
  }
};

exports.getSnapshots = async (req, res, next) => {
  try {
    const { id } = req.params;
    const userId = req.user.userId;

    const role = req.interviewRole;
    if (!role) {
      return res.status(403).json({ error: 'Not authorized for this interview.' });
    }

    const snapshotsRes = await db.query(`
      SELECT id, snapshot_content, language, trigger_type, created_at
      FROM interview_snapshots
      WHERE interview_id = $1
      ORDER BY created_at ASC
    `, [id]);

    res.json({ snapshots: snapshotsRes.rows });
  } catch (error) {
    next(error);
  }
};

exports.getNotes = async (req, res, next) => {
  try {
    const { id } = req.params;
    const userId = req.user.userId;

    // Must be interviewer
    const role = req.interviewRole;
    if (role !== 'INTERVIEWER') {
      return res.status(403).json({ error: 'Only interviewers can access notes.' });
    }

    const notesRes = await db.query('SELECT notes FROM interviewer_notes WHERE interview_id = $1 AND interviewer_id = $2', [id, userId]);
    const notes = notesRes.rowCount > 0 ? notesRes.rows[0].notes : '';

    res.json({ notes });
  } catch (error) {
    next(error);
  }
};

exports.upsertNotes = async (req, res, next) => {
  try {
    const { id } = req.params;
    const userId = req.user.userId;
    const { notes } = req.body;

    if (notes === undefined) {
      return res.status(400).json({ error: 'Notes are required' });
    }

    const role = req.interviewRole;
    if (role !== 'INTERVIEWER') {
      return res.status(403).json({ error: 'Only interviewers can access notes.' });
    }

    await db.query(`
      INSERT INTO interviewer_notes (interview_id, interviewer_id, notes)
      VALUES ($1, $2, $3)
      ON CONFLICT (interview_id, interviewer_id)
      DO UPDATE SET notes = EXCLUDED.notes, updated_at = CURRENT_TIMESTAMP
    `, [id, userId, notes]);

    // Optional: emit socket event
    const { getSocketIo } = require('../socket');
    const io = getSocketIo();
    if (io) {
      io.to(`interview:${id}`).emit('interview:report-updated', { type: 'notes' });
    }

    res.json({ success: true, notes });
  } catch (error) {
    next(error);
  }
};
