-- Runs once when the dev Postgres volume is created.
-- Integration tests use their own database (one per agent worktree: taskflow_test_<agent>).
CREATE DATABASE taskflow_test;
