CREATE TABLE IF NOT EXISTS wrapped_precompilations (
  user_id VARCHAR(36) NOT NULL,
  year SMALLINT UNSIGNED NOT NULL,
  snapshot_json JSON NOT NULL,
  video_filename VARCHAR(255) NOT NULL,
  expires_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, year),
  INDEX idx_wrapped_precompilations_expiry (expires_at),
  CONSTRAINT fk_wrapped_precompilations_user
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
);
