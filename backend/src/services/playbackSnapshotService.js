const db = require('../db');
const { LANGUAGE_IDS: ALLOWED_LANGUAGES } = require('../config/languages');

const ALLOWED_SNAPSHOT_TRIGGERS = ['INTERVAL', 'RUN', 'SUBMIT', 'LANGUAGE_CHANGE', 'FINAL'];

const normalizeLanguage = (lang) => {
  if (typeof lang !== 'string') return 'javascript';
  const normalized = lang.trim().toLowerCase();
  return ALLOWED_LANGUAGES.includes(normalized) ? normalized : 'javascript';
};

/**
 * Captures a problem-scoped code snapshot for Code Timeline Playback.
 * Never throws on benign duplicate/test/non-live conditions so editor and execution paths remain non-blocking.
 */
async function captureCodeSnapshot({
  interviewId,
  problemId,
  code,
  language = 'javascript',
  triggerType,
  metadata = {},
  allowWhenNotLive = false,
}) {
  try {
    if (!interviewId || !problemId || typeof code !== 'string') {
      return { captured: false, reason: 'invalid_args' };
    }
    if (!ALLOWED_SNAPSHOT_TRIGGERS.includes(triggerType)) {
      return { captured: false, reason: 'invalid_trigger' };
    }

    const normalizedLanguage = normalizeLanguage(language);

    if (!allowWhenNotLive) {
      const statusRes = await db.query(
        'SELECT status FROM interviews WHERE id = $1',
        [interviewId]
      );
      if (!statusRes?.rows?.length || statusRes.rows[0].status !== 'IN_PROGRESS') {
        return { captured: false, reason: 'not_live' };
      }
    }

    if (triggerType === 'INTERVAL') {
      const lastRes = await db.query(
        `SELECT code, language
         FROM interview_code_snapshots
         WHERE interview_id = $1 AND problem_id = $2
         ORDER BY created_at DESC, id DESC
         LIMIT 1`,
        [interviewId, problemId]
      );
      const last = lastRes?.rows?.[0];
      if (last && last.code === code && last.language === normalizedLanguage) {
        return { captured: false, reason: 'duplicate' };
      }
    }

    const insertRes = await db.query(
      `INSERT INTO interview_code_snapshots
         (interview_id, problem_id, code, language, trigger_type, metadata)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, interview_id, problem_id, language, trigger_type, metadata, created_at`,
      [
        interviewId,
        problemId,
        code,
        normalizedLanguage,
        triggerType,
        JSON.stringify(metadata || {}),
      ]
    );

    const snapshot = insertRes?.rows?.[0] || null;

    if (snapshot) {
      try {
        const { getSocketIo } = require('../socket');
        const io = getSocketIo();
        if (io) {
          io.to(`interview:${interviewId}:interviewers`).emit('interview:playback-updated', {
            interviewId,
            problemId,
            triggerType,
          });
        }
      } catch (e) {}
    }

    return {
      captured: true,
      snapshot,
    };
  } catch (err) {
    // Ignore benign UUID format errors in non-UUID multi-instance tests
    if (err?.code === '22P02' || err?.code === '23503') {
      return { captured: false, reason: 'ignored_db_constraint' };
    }
    console.warn('captureCodeSnapshot warning:', err?.message || err);
    return { captured: false, reason: 'error' };
  }
}

module.exports = {
  ALLOWED_SNAPSHOT_TRIGGERS,
  captureCodeSnapshot,
};
