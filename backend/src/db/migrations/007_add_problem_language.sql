-- 007_add_problem_language.sql
ALTER TABLE interview_problems
  ADD COLUMN IF NOT EXISTS language VARCHAR(50) NOT NULL DEFAULT 'javascript';
