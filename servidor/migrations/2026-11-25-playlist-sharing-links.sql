CREATE TABLE IF NOT EXISTS playlist_shared_imports (
  share_token CHAR(64) NOT NULL,
  user_id VARCHAR(36) NOT NULL,
  playlist_id VARCHAR(64) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (share_token, user_id),
  UNIQUE KEY uq_playlist_shared_imports_playlist (playlist_id),
  INDEX idx_playlist_shared_imports_user (user_id)
);

CREATE TABLE IF NOT EXISTS playlist_collaborator_invites (
  token CHAR(64) PRIMARY KEY,
  playlist_id VARCHAR(64) NOT NULL,
  created_by VARCHAR(36) NOT NULL,
  permission ENUM('view', 'edit') NOT NULL,
  active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_playlist_collaborator_invites_playlist (playlist_id, active)
);
