const db = require('../db');

const WHITEBOARD_DEBOUNCE_MS = Number(process.env.WHITEBOARD_SAVE_DEBOUNCE_MS) || 1500;
const MAX_ELEMENTS = 1000;
const MAX_PAYLOAD_BYTES = 2 * 1024 * 1024; // 2 MB guard

const pendingWhiteboardTimers = new Map();

const isPlainObject = (val) =>
  Boolean(val) && typeof val === 'object' && !Array.isArray(val);

const sanitizeWhiteboardPayload = (rawElements, rawAppState) => {
  if (rawElements !== undefined && !Array.isArray(rawElements)) {
    return { error: 'elements must be an array' };
  }
  if (rawAppState !== undefined && !isPlainObject(rawAppState)) {
    return { error: 'app_state must be an object' };
  }

  const elements = Array.isArray(rawElements) ? rawElements : [];
  if (elements.length > MAX_ELEMENTS) {
    return { error: `elements exceeds maximum allowed count (${MAX_ELEMENTS})` };
  }

  const appState = isPlainObject(rawAppState) ? rawAppState : {};
  const serializedSize = Buffer.byteLength(
    JSON.stringify({ elements, app_state: appState }),
    'utf8'
  );
  if (serializedSize > MAX_PAYLOAD_BYTES) {
    return { error: 'Whiteboard state exceeds maximum allowed payload size' };
  }

  return { elements, appState };
};

const clearDebouncedTimer = (interviewId) => {
  const existing = pendingWhiteboardTimers.get(interviewId);
  if (existing) {
    clearTimeout(existing);
    pendingWhiteboardTimers.delete(interviewId);
  }
};

const clearPendingWhiteboardTimers = () => {
  for (const timer of pendingWhiteboardTimers.values()) {
    clearTimeout(timer);
  }
  pendingWhiteboardTimers.clear();
};

const persistWhiteboard = async (interviewId, elements, appState) => {
  const res = await db.query(
    `INSERT INTO interview_whiteboards (interview_id, elements, app_state, updated_at)
     VALUES ($1, $2::jsonb, $3::jsonb, CURRENT_TIMESTAMP)
     ON CONFLICT (interview_id) DO UPDATE SET
       elements = EXCLUDED.elements,
       app_state = EXCLUDED.app_state,
       updated_at = CURRENT_TIMESTAMP
     RETURNING interview_id, elements, app_state, updated_at`,
    [interviewId, JSON.stringify(elements), JSON.stringify(appState)]
  );
  return res?.rows?.[0] || {
    interview_id: interviewId,
    elements,
    app_state: appState,
    updated_at: new Date().toISOString(),
  };
};

const saveWhiteboardNow = async (interviewId, elements = [], appState = {}) => {
  clearDebouncedTimer(interviewId);
  return await persistWhiteboard(interviewId, elements, appState);
};

const scheduleDebouncedWhiteboardSave = (interviewId, elements, appState = {}) => {
  if (!interviewId) return;
  clearDebouncedTimer(interviewId);

  const timer = setTimeout(async () => {
    pendingWhiteboardTimers.delete(interviewId);
    try {
      await persistWhiteboard(interviewId, elements, appState);
    } catch (err) {
      if (
        (db.pool && (db.pool.ending || db.pool.ended)) ||
        err?.message?.includes('after calling end on the pool') ||
        err?.code === '22P02' ||
        err?.code === '23503'
      ) {
        return;
      }
      console.warn('Debounced whiteboard save warning:', err?.message || err);
    }
  }, WHITEBOARD_DEBOUNCE_MS);

  if (typeof timer.unref === 'function') {
    timer.unref();
  }
  pendingWhiteboardTimers.set(interviewId, timer);
};

const isEditorLocked = async (interviewId) => {
  try {
    const { redisClient } = require('../db/redis');
    if (redisClient && redisClient.isOpen) {
      const state = await redisClient.get(`interview:${interviewId}:editor:lock`);
      return state === 'locked';
    }
  } catch (e) {}
  return false;
};

exports.getWhiteboard = async (req, res, next) => {
  try {
    const { id } = req.params;

    const wbRes = await db.query(
      `SELECT interview_id, elements, app_state, updated_at
       FROM interview_whiteboards
       WHERE interview_id = $1`,
      [id]
    );

    const row = wbRes?.rows?.[0];
    res.json({
      whiteboard: row
        ? {
            interview_id: row.interview_id,
            elements: Array.isArray(row.elements) ? row.elements : [],
            app_state: isPlainObject(row.app_state) ? row.app_state : {},
            updated_at: row.updated_at || null,
          }
        : {
            interview_id: id,
            elements: [],
            app_state: {},
            updated_at: null,
          },
    });
  } catch (error) {
    next(error);
  }
};

exports.upsertWhiteboard = async (req, res, next) => {
  try {
    const { id } = req.params;
    const role = req.interviewRole;

    const interviewRes = await db.query(
      'SELECT status FROM interviews WHERE id = $1',
      [id]
    );
    if (interviewRes.rowCount === 0) {
      return res.status(404).json({ error: 'Interview not found' });
    }

    const status = interviewRes.rows[0].status;
    if (status === 'COMPLETED' || status === 'CANCELLED') {
      return res.status(403).json({
        error: 'Cannot modify whiteboard after interview has ended.',
      });
    }

    if (role !== 'INTERVIEWER') {
      const locked = await isEditorLocked(id);
      if (locked) {
        return res.status(403).json({
          error: 'Whiteboard is locked while editor is locked by interviewer.',
        });
      }
    }

    const { elements, app_state } = req.body || {};
    const sanitized = sanitizeWhiteboardPayload(elements, app_state);
    if (sanitized.error) {
      return res.status(400).json({ error: sanitized.error });
    }

    const whiteboard = await saveWhiteboardNow(
      id,
      sanitized.elements,
      sanitized.appState
    );

    res.json({ whiteboard });
  } catch (error) {
    next(error);
  }
};

exports.sanitizeWhiteboardPayload = sanitizeWhiteboardPayload;
exports.scheduleDebouncedWhiteboardSave = scheduleDebouncedWhiteboardSave;
exports.saveWhiteboardNow = saveWhiteboardNow;
exports.clearPendingWhiteboardTimers = clearPendingWhiteboardTimers;
exports.isEditorLocked = isEditorLocked;
