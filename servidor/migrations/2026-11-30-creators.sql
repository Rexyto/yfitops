CREATE TABLE IF NOT EXISTS creator_permissions (
  user_id VARCHAR(36) NOT NULL PRIMARY KEY,
  granted_by VARCHAR(36) NULL,
  granted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_creator_permissions_user
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_creator_permissions_granted_by
    FOREIGN KEY (granted_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS creator_song_uploads (
  song_id VARCHAR(50) NOT NULL PRIMARY KEY,
  uploader_user_id VARCHAR(36) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_creator_song_uploads_user_created (uploader_user_id, created_at),
  CONSTRAINT fk_creator_song_uploads_song
    FOREIGN KEY (song_id) REFERENCES songs (id) ON DELETE CASCADE,
  CONSTRAINT fk_creator_song_uploads_user
    FOREIGN KEY (uploader_user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
