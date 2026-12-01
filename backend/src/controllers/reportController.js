const db = require('../db');

exports.getInterviewReport = async (req, res, next) => {
  try {
    const { id } = req.params;
    const userId = req.user.userId;

    const role = req.interviewRole;
    if (!role) {
      return res.status(403).json({ error: 'Not authorized for this interview.' });
    }
    const isInterviewer = role === 'INTERVIEWER';

    const interviewRes = await db.query(
      'SELECT id, title, status, scheduled_at, started_at, ended_at, created_at, updated_at FROM interviews WHERE id = $1',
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
      SELECT p.id, p.title, p.description, p.difficulty, p.created_by, p.created_at, p.starter_code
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

    let notes = null;
    if (isInterviewer) {
      const notesRes = await db.query('SELECT notes FROM interviewer_notes WHERE interview_id = $1 AND interviewer_id = $2', [id, userId]);
      notes = notesRes.rowCount > 0 ? notesRes.rows[0].notes : null;
    }

    res.json({
      interview,
      participants: participantsRes.rows,
      problems: problemsRes.rows,
      stats,
      notes: isInterviewer ? notes : undefined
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
