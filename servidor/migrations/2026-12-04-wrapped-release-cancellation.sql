ALTER TABLE wrapped_release_schedule
  ADD COLUMN is_cancelled TINYINT(1) NOT NULL DEFAULT 0;
