CREATE TABLE IF NOT EXISTS spotify_oauth_states (
  state_hash CHAR(64) PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL,
  code_verifier VARCHAR(128) NOT NULL,
  expires_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_spotify_oauth_states_expiry (expires_at),
  INDEX idx_spotify_oauth_states_user (user_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS spotify_accounts (
  user_id VARCHAR(36) PRIMARY KEY,
  spotify_user_id VARCHAR(128) NULL,
  spotify_display_name VARCHAR(255) NOT NULL DEFAULT '',
  refresh_token_encrypted TEXT NOT NULL,
  scopes VARCHAR(500) NOT NULL DEFAULT '',
  connected_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS spotify_playlist_imports (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL,
  spotify_playlist_id VARCHAR(128) NOT NULL,
  spotify_playlist_name VARCHAR(255) NOT NULL,
  yfitops_playlist_id VARCHAR(64) NOT NULL UNIQUE,
  imported_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_spotify_import_user_playlist (user_id, spotify_playlist_id),
  INDEX idx_spotify_import_user (user_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
