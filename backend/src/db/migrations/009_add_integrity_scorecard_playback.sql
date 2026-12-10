-- 009_add_integrity_scorecard_playback.sql

-- 1. Candidate Proctoring & Integrity Telemetry Events
CREATE TABLE IF NOT EXISTS interview_integrity_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  interview_id UUID NOT NULL REFERENCES interviews(id) ON DELETE CASCADE,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  event_type VARCHAR(50) NOT NULL CHECK (event_type IN ('TAB_HIDDEN', 'TAB_RETURNED', 'WINDOW_BLUR', 'LARGE_PASTE')),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_interview_integrity_events_interview_created
  ON interview_integrity_events (interview_id, created_at);

-- 2. Structured Interviewer Evaluation Scorecard
CREATE TABLE IF NOT EXISTS interview_evaluations (
  interview_id UUID PRIMARY KEY REFERENCES interviews(id) ON DELETE CASCADE,
  interviewer_id UUID REFERENCES users(id) ON DELETE SET NULL,
  problem_solving SMALLINT CHECK (problem_solving BETWEEN 1 AND 5),
  code_quality SMALLINT CHECK (code_quality BETWEEN 1 AND 5),
  edge_cases SMALLINT CHECK (edge_cases BETWEEN 1 AND 5),
  communication SMALLINT CHECK (communication BETWEEN 1 AND 5),
  recommendation VARCHAR(30) NOT NULL DEFAULT 'UNDECIDED'
    CHECK (recommendation IN ('STRONG_HIRE', 'HIRE', 'LEAN_HIRE', 'NO_HIRE', 'UNDECIDED')),
  summary_notes TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 3. Code Timeline Playback Snapshots
CREATE TABLE IF NOT EXISTS interview_code_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  interview_id UUID NOT NULL REFERENCES interviews(id) ON DELETE CASCADE,
  problem_id UUID NOT NULL REFERENCES problems(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  language VARCHAR(50) NOT NULL,
  trigger_type VARCHAR(30) NOT NULL CHECK (trigger_type IN ('INTERVAL', 'RUN', 'SUBMIT', 'LANGUAGE_CHANGE', 'FINAL')),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_interview_code_snapshots_lookup
  ON interview_code_snapshots (interview_id, problem_id, created_at);
