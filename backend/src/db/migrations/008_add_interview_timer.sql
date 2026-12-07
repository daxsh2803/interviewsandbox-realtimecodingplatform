-- 008_add_interview_timer.sql
ALTER TABLE interviews
  ADD COLUMN IF NOT EXISTS duration_minutes INTEGER NOT NULL DEFAULT 45,
  ADD COLUMN IF NOT EXISTS timer_ends_at TIMESTAMPTZ;
