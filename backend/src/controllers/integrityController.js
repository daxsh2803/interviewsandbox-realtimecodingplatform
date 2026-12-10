const db = require('../db');

const ALLOWED_INTEGRITY_EVENTS = ['TAB_HIDDEN', 'TAB_RETURNED', 'WINDOW_BLUR', 'LARGE_PASTE'];

const sanitizeIntegrityMetadata = (eventType, rawMeta) => {
  const meta = rawMeta && typeof rawMeta === 'object' ? rawMeta : {};
  const clean = {};

  if (eventType === 'TAB_RETURNED' || eventType === 'WINDOW_BLUR') {
    const dur = Number(meta.durationMs);
    if (Number.isFinite(dur) && dur >= 0) {
      clean.durationMs = Math.min(Math.round(dur), 24 * 60 * 60 * 1000);
    }
  }

  if (eventType === 'LARGE_PASTE') {
    const chars = Number(meta.charCount);
    const lines = Number(meta.lineCount);
    if (Number.isFinite(chars) && chars >= 0) {
      clean.charCount = Math.min(Math.round(chars), 200000);
    }
    if (Number.isFinite(lines) && lines >= 0) {
      clean.lineCount = Math.min(Math.round(lines), 10000);
    }
    if (typeof meta.preview === 'string' && meta.preview.length > 0) {
      clean.preview = meta.preview.slice(0, 120);
    }
  }

  return clean;
};

const buildIntegritySummary = (events = []) => {
  let tabSwitches = 0;
  let windowBlurs = 0;
  let largePastes = 0;
  let totalAwayMs = 0;

  for (const ev of events) {
    const type = ev.event_type;
    const meta = ev.metadata || {};
    if (type === 'TAB_HIDDEN') tabSwitches++;
    else if (type === 'WINDOW_BLUR') {
      windowBlurs++;
      if (Number.isFinite(Number(meta.durationMs))) {
        totalAwayMs += Math.max(0, Number(meta.durationMs));
      }
    } else if (type === 'TAB_RETURNED') {
      if (Number.isFinite(Number(meta.durationMs))) {
        totalAwayMs += Math.max(0, Number(meta.durationMs));
      }
    } else if (type === 'LARGE_PASTE') {
      largePastes++;
    }
  }

  return {
    tabSwitches,
    windowBlurs,
    largePastes,
    totalAwayMs,
    totalEvents: events.length,
  };
};

exports.ALLOWED_INTEGRITY_EVENTS = ALLOWED_INTEGRITY_EVENTS;
exports.sanitizeIntegrityMetadata = sanitizeIntegrityMetadata;
exports.buildIntegritySummary = buildIntegritySummary;

exports.getIntegrityEvents = async (req, res, next) => {
  try {
    const { id } = req.params;

    const eventsRes = await db.query(
      `SELECT e.id, e.interview_id, e.user_id, e.event_type, e.metadata, e.created_at,
              u.name AS user_name, u.email AS user_email
       FROM interview_integrity_events e
       LEFT JOIN users u ON e.user_id = u.id
       WHERE e.interview_id = $1
       ORDER BY e.created_at ASC, e.id ASC`,
      [id]
    );

    const events = eventsRes.rows || [];
    const summary = buildIntegritySummary(events);

    res.json({ events, summary });
  } catch (error) {
    next(error);
  }
};
