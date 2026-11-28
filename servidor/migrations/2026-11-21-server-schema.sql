-- Additive schema migration for the current YFitops server.
-- Core tables users, songs, playlists, and stats must exist before startup.

ALTER TABLE users
  ADD COLUMN must_change_password TINYINT(1) NOT NULL DEFAULT 0;

ALTER TABLE users
  ADD COLUMN auth_version INT UNSIGNED NOT NULL DEFAULT 0;

ALTER TABLE playlists
  ADD COLUMN cover_url VARCHAR(500) NULL;

CREATE TABLE IF NOT EXISTS bot_api_keys (
  id VARCHAR(36) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  api_key VARCHAR(128) NOT NULL UNIQUE,
  active TINYINT(1) NOT NULL DEFAULT 1,
  usage_count INT NOT NULL DEFAULT 0,
  avg_response_ms INT NOT NULL DEFAULT 0,
  last_response_ms INT NOT NULL DEFAULT 0,
  last_used_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS achievements (
  id VARCHAR(64) PRIMARY KEY,
  icon VARCHAR(10) NOT NULL DEFAULT '🏅',
  title VARCHAR(255) NOT NULL,
  description VARCHAR(500) NOT NULL DEFAULT '',
  category VARCHAR(50) NOT NULL DEFAULT 'general',
  metric VARCHAR(50) NOT NULL,
  threshold INT NOT NULL DEFAULT 1,
  client_reported TINYINT(1) NOT NULL DEFAULT 0,
  active TINYINT(1) NOT NULL DEFAULT 1,
  sort_order INT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS user_achievements (
  user_id VARCHAR(36) NOT NULL,
  achievement_id VARCHAR(64) NOT NULL,
  unlocked_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, achievement_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (achievement_id) REFERENCES achievements(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS user_listening_stats (
  user_id VARCHAR(36) PRIMARY KEY,
  total_listening_seconds BIGINT NOT NULL DEFAULT 0,
  total_songs_played INT NOT NULL DEFAULT 0,
  night_seconds BIGINT NOT NULL DEFAULT 0,
  weekend_seconds BIGINT NOT NULL DEFAULT 0,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS user_daily_listening (
  user_id VARCHAR(36) NOT NULL,
  day DATE NOT NULL,
  seconds INT NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS user_song_plays (
  user_id VARCHAR(36) NOT NULL,
  song_id VARCHAR(50) NOT NULL,
  song_title VARCHAR(500) NOT NULL DEFAULT '',
  song_artist VARCHAR(255) NOT NULL DEFAULT '',
  play_count INT NOT NULL DEFAULT 0,
  last_played_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, song_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS user_playlist_plays (
  user_id VARCHAR(36) NOT NULL,
  playlist_id VARCHAR(64) NOT NULL,
  playlist_type VARCHAR(10) NOT NULL DEFAULT 'manual',
  playlist_name VARCHAR(255) NOT NULL DEFAULT '',
  play_count INT NOT NULL DEFAULT 0,
  last_played_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, playlist_id, playlist_type),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS performance_metrics (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  metric_type ENUM('upload', 'download', 'playback_start') NOT NULL,
  platform ENUM('android', 'pc', 'tv', 'web', 'unknown') NOT NULL DEFAULT 'unknown',
  duration_ms INT UNSIGNED NOT NULL,
  bytes BIGINT UNSIGNED NULL,
  success TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_performance_metrics_created (created_at),
  INDEX idx_performance_metrics_group (metric_type, platform, created_at)
);

CREATE TABLE IF NOT EXISTS folder_playlists (
  id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  folder_name VARCHAR(255) NOT NULL,
  songs JSON NOT NULL,
  cover_url VARCHAR(500) NULL,
  total_duration DOUBLE NOT NULL DEFAULT 0,
  source VARCHAR(32) NOT NULL DEFAULT 'folder',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_folder_playlists_updated (updated_at)
);

CREATE TABLE IF NOT EXISTS smart_playlists (
  id VARCHAR(36) PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL,
  name VARCHAR(100) NOT NULL,
  rules JSON NOT NULL,
  sort_by VARCHAR(32) NOT NULL DEFAULT 'title',
  sort_direction VARCHAR(4) NOT NULL DEFAULT 'asc',
  result_limit SMALLINT UNSIGNED NOT NULL DEFAULT 100,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_smart_playlists_user (user_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS service_notices (
  id VARCHAR(36) PRIMARY KEY,
  title VARCHAR(180) NOT NULL,
  service VARCHAR(32) NOT NULL DEFAULT 'platform',
  severity VARCHAR(16) NOT NULL DEFAULT 'degraded',
  status VARCHAR(16) NOT NULL DEFAULT 'investigating',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_service_notices_status (status, updated_at)
);

CREATE TABLE IF NOT EXISTS service_notice_updates (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  notice_id VARCHAR(36) NOT NULL,
  status VARCHAR(16) NOT NULL,
  message VARCHAR(1000) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_notice_updates_time (notice_id, created_at),
  FOREIGN KEY (notice_id) REFERENCES service_notices(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS admin_tasks (
  id VARCHAR(36) PRIMARY KEY,
  task_type VARCHAR(32) NOT NULL,
  state VARCHAR(16) NOT NULL DEFAULT 'queued',
  progress_current BIGINT UNSIGNED NOT NULL DEFAULT 0,
  progress_total BIGINT UNSIGNED NOT NULL DEFAULT 0,
  details JSON NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  started_at DATETIME NULL,
  completed_at DATETIME NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_admin_tasks_created (created_at)
);

CREATE TABLE IF NOT EXISTS playlist_access (
  playlist_id VARCHAR(64) PRIMARY KEY,
  visibility ENUM('private', 'public') NOT NULL DEFAULT 'private',
  share_token CHAR(64) NULL UNIQUE,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS folder_playlist_imports (
  folder_playlist_id VARCHAR(64) PRIMARY KEY,
  folder_name VARCHAR(255) NOT NULL,
  playlist_id VARCHAR(64) NOT NULL UNIQUE,
  user_id VARCHAR(36) NOT NULL,
  imported_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_folder_playlist_imports_user (user_id),
  FOREIGN KEY (playlist_id) REFERENCES playlists(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS playlist_collaborators (
  playlist_id VARCHAR(64) NOT NULL,
  user_id VARCHAR(36) NOT NULL,
  permission ENUM('view', 'edit') NOT NULL DEFAULT 'view',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (playlist_id, user_id),
  INDEX idx_playlist_collaborators_user (user_id)
);

CREATE TABLE IF NOT EXISTS user_profiles (
  user_id VARCHAR(36) PRIMARY KEY,
  avatar_url VARCHAR(700) NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS user_play_history (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL,
  song_id VARCHAR(50) NOT NULL,
  song_title VARCHAR(500) NOT NULL DEFAULT '',
  song_artist VARCHAR(255) NOT NULL DEFAULT '',
  played_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_user_play_history_recent (user_id, played_at, id)
);

INSERT IGNORE INTO playlist_access (playlist_id, visibility)
SELECT id, 'private' FROM playlists;

INSERT INTO stats (
  id,
  total_listening_seconds,
  total_songs_played,
  latency_samples,
  processing_times,
  daily_listening
)
VALUES (1, 0, 0, JSON_ARRAY(), JSON_ARRAY(), JSON_OBJECT())
ON DUPLICATE KEY UPDATE id = VALUES(id);
