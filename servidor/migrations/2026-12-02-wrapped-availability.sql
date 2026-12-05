ALTER TABLE wrapped_release_schedule
  ADD COLUMN availability_days SMALLINT UNSIGNED NOT NULL DEFAULT 365;
