-- 012_add_ai_rubric_drafts.sql

CREATE TABLE IF NOT EXISTS interview_ai_drafts (
  interview_id UUID PRIMARY KEY REFERENCES interviews(id) ON DELETE CASCADE,
  evidence_hash VARCHAR(64) NOT NULL,
  model VARCHAR(100) NOT NULL,
  draft_json JSONB NOT NULL,
  ungrounded_refs_removed INTEGER NOT NULL DEFAULT 0,
  generated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
