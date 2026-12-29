-- 011_add_problem_constraints_examples.sql

ALTER TABLE problems
ADD COLUMN IF NOT EXISTS constraints TEXT NOT NULL DEFAULT '',
ADD COLUMN IF NOT EXISTS examples JSONB NOT NULL DEFAULT '[]'::jsonb;
