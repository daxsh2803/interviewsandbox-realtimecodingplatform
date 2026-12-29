const db = require('../db');
const { buildRubricEvidence } = require('../services/rubricEvidenceService');
const {
  getGroqConfig,
  isAiConfigured,
  generateRubricDraft,
} = require('../services/aiRubricService');

exports.getAiDraft = async (req, res, next) => {
  try {
    const { id } = req.params;
    const userId = req.user.userId;

    if (req.interviewRole !== 'INTERVIEWER') {
      return res.status(403).json({
        error: 'Only interviewers can view AI rubric drafts.',
      });
    }

    const configured = isAiConfigured();
    const defaultModel = getGroqConfig().model;

    const draftRes = await db.query(
      `SELECT interview_id, evidence_hash, model, draft_json, ungrounded_refs_removed, generated_by, created_at, updated_at
       FROM interview_ai_drafts
       WHERE interview_id = $1`,
      [id]
    );

    const row = draftRes?.rows?.[0];
    if (!row) {
      return res.json({
        draft: null,
        is_stale: false,
        configured,
        model: defaultModel,
        ungrounded_refs_removed: 0,
        updated_at: null,
      });
    }

    let isStale = false;
    try {
      const { evidenceHash } = await buildRubricEvidence(id, userId);
      isStale = row.evidence_hash !== evidenceHash;
    } catch (_) {
      isStale = false;
    }

    res.json({
      draft: row.draft_json,
      evidence_hash: row.evidence_hash,
      is_stale: isStale,
      configured,
      model: row.model,
      ungrounded_refs_removed: row.ungrounded_refs_removed ?? 0,
      updated_at: row.updated_at || null,
    });
  } catch (error) {
    next(error);
  }
};

exports.generateAiDraft = async (req, res, next) => {
  try {
    const { id } = req.params;
    const userId = req.user.userId;

    if (req.interviewRole !== 'INTERVIEWER') {
      return res.status(403).json({
        error: 'Only interviewers can generate AI rubric drafts.',
      });
    }

    if (!isAiConfigured()) {
      return res.status(503).json({
        error: 'AI rubric drafting is not configured',
        code: 'AI_UNAVAILABLE',
      });
    }

    const { evidence, evidenceHash, validRefIds } = await buildRubricEvidence(id, userId);

    const result = await generateRubricDraft({ evidence, validRefIds });

    const upsertRes = await db.query(
      `INSERT INTO interview_ai_drafts
         (interview_id, evidence_hash, model, draft_json, ungrounded_refs_removed, generated_by, created_at, updated_at)
       VALUES ($1, $2, $3, $4::jsonb, $5, $6, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
       ON CONFLICT (interview_id) DO UPDATE SET
         evidence_hash = EXCLUDED.evidence_hash,
         model = EXCLUDED.model,
         draft_json = EXCLUDED.draft_json,
         ungrounded_refs_removed = EXCLUDED.ungrounded_refs_removed,
         generated_by = EXCLUDED.generated_by,
         updated_at = CURRENT_TIMESTAMP
       RETURNING updated_at`,
      [
        id,
        evidenceHash,
        result.model,
        JSON.stringify(result.draft),
        result.ungroundedRefsRemoved,
        userId,
      ]
    );

    res.json({
      draft: result.draft,
      evidence_hash: evidenceHash,
      model: result.model,
      latency_ms: result.latencyMs,
      ungrounded_refs_removed: result.ungroundedRefsRemoved,
      is_stale: false,
      configured: true,
      updated_at: upsertRes?.rows?.[0]?.updated_at || new Date().toISOString(),
    });
  } catch (error) {
    if (error?.status === 429) {
      if (error.retryAfter) {
        res.set('Retry-After', String(error.retryAfter));
      }
      const retryAfterSec = error.retryAfter ? parseInt(error.retryAfter, 10) : null;
      return res.status(429).json({
        error: error.message || 'AI provider rate limit reached. Please try again shortly.',
        code: error.code || 'AI_RATE_LIMITED',
        ...(Number.isFinite(retryAfterSec) && retryAfterSec > 0
          ? { retryAfterSeconds: retryAfterSec }
          : {}),
      });
    }
    if (error?.status === 503 && error?.code === 'AI_UNAVAILABLE') {
      return res.status(503).json({
        error: error.message,
        code: error.code,
      });
    }
    if (error?.status === 502 || error?.status === 504 || error?.status === 404) {
      return res.status(error.status).json({
        error: error.message,
        ...(error.code ? { code: error.code } : {}),
      });
    }
    next(error);
  }
};
