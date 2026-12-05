SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS users (
  id VARCHAR(36) PRIMARY KEY,
  username VARCHAR(100) NOT NULL UNIQUE,
  password VARCHAR(255) NOT NULL,
  favorites JSON NOT NULL,
  songs JSON NOT NULL,
  must_change_password TINYINT(1) NOT NULL DEFAULT 0,
  auth_version INT UNSIGNED NOT NULL DEFAULT 0,
  suspended_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS service_maintenance (
  id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
  active TINYINT(1) NOT NULL DEFAULT 0,
  reason VARCHAR(500) NOT NULL DEFAULT '',
  scheduled_at DATETIME NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

INSERT IGNORE INTO service_maintenance (id, active, reason, scheduled_at)
VALUES (1, 0, '', NULL);

CREATE TABLE IF NOT EXISTS songs (
  id VARCHAR(50) PRIMARY KEY,
  title VARCHAR(500) NOT NULL,
  artist VARCHAR(255) DEFAULT 'Desconocido',
  genre VARCHAR(255) NOT NULL DEFAULT '',
  album VARCHAR(255) DEFAULT 'Desconocido',
  duration FLOAT DEFAULT 0,
  filename VARCHAR(500) NOT NULL,
  url VARCHAR(700) NOT NULL,
  cover_url VARCHAR(700) NULL,
  upload_date DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS playlists (
  id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  songs JSON NOT NULL,
  cover_color VARCHAR(7) DEFAULT '#1DB954',
  cover_url VARCHAR(700) NULL,
  user_id VARCHAR(36) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS stats (
  id TINYINT PRIMARY KEY,
  total_listening_seconds BIGINT NOT NULL DEFAULT 0,
  total_songs_played INT NOT NULL DEFAULT 0,
  latency_samples JSON NOT NULL,
  processing_times JSON NOT NULL,
  daily_listening JSON NOT NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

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
  song_genre VARCHAR(255) NOT NULL DEFAULT '',
  play_count INT NOT NULL DEFAULT 0,
  last_played_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, song_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS user_yearly_listening_stats (
  user_id VARCHAR(36) NOT NULL,
  year SMALLINT UNSIGNED NOT NULL,
  total_listening_seconds BIGINT UNSIGNED NOT NULL DEFAULT 0,
  total_songs_played BIGINT UNSIGNED NOT NULL DEFAULT 0,
  estimated_baseline TINYINT(1) NOT NULL DEFAULT 0,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, year),
  CONSTRAINT fk_user_yearly_listening_stats_user
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS user_yearly_song_plays (
  user_id VARCHAR(36) NOT NULL,
  year SMALLINT UNSIGNED NOT NULL,
  song_id VARCHAR(50) NOT NULL,
  song_title VARCHAR(500) NOT NULL DEFAULT '',
  song_artist VARCHAR(255) NOT NULL DEFAULT '',
  song_genre VARCHAR(255) NOT NULL DEFAULT '',
  play_count BIGINT UNSIGNED NOT NULL DEFAULT 0,
  estimated_baseline TINYINT(1) NOT NULL DEFAULT 0,
  last_played_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, year, song_id),
  INDEX idx_user_yearly_song_ranking (user_id, year, play_count),
  CONSTRAINT fk_user_yearly_song_plays_user
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS wrapped_recaps (
  user_id VARCHAR(36) NOT NULL,
  year SMALLINT UNSIGNED NOT NULL,
  share_token VARCHAR(64) NULL,
  snapshot_json JSON NOT NULL,
  published_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, year),
  UNIQUE INDEX idx_wrapped_recaps_share_token (share_token),
  CONSTRAINT fk_wrapped_recaps_user
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS wrapped_release_schedule (
  year SMALLINT UNSIGNED NOT NULL PRIMARY KEY,
  release_at_utc DATETIME NOT NULL,
  availability_days SMALLINT UNSIGNED NOT NULL DEFAULT 365,
  is_cancelled TINYINT(1) NOT NULL DEFAULT 0,
  updated_by VARCHAR(36) NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_wrapped_release_schedule_admin
    FOREIGN KEY (updated_by) REFERENCES users (id) ON DELETE SET NULL
);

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
  bio VARCHAR(500) NULL,
  is_public TINYINT(1) NOT NULL DEFAULT 0,
  share_stats TINYINT(1) NOT NULL DEFAULT 0,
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

CREATE TABLE IF NOT EXISTS device_sessions (
  id VARCHAR(36) PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL,
  device_type ENUM('android', 'pc', 'tv', 'web') NOT NULL,
  device_name VARCHAR(120) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  revoked_at DATETIME NULL,
  location_latitude DECIMAL(4,2) NULL,
  location_longitude DECIMAL(5,2) NULL,
  location_updated_at DATETIME NULL,
  INDEX idx_device_sessions_user_created (user_id, created_at),
  INDEX idx_device_sessions_active (id, user_id, revoked_at),
  CONSTRAINT fk_device_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS qr_login_requests (
  request_id VARCHAR(36) PRIMARY KEY,
  secret_hash CHAR(64) NOT NULL,
  device_type ENUM('pc', 'tv') NOT NULL,
  device_name VARCHAR(120) NOT NULL,
  status ENUM('pending', 'approved', 'rejected', 'expired') NOT NULL DEFAULT 'pending',
  user_id VARCHAR(36) NULL,
  session_id VARCHAR(36) NULL,
  approval_auth_version INT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at DATETIME NOT NULL,
  approved_at DATETIME NULL,
  rejected_at DATETIME NULL,
  token_delivered_at DATETIME NULL,
  INDEX idx_qr_login_expiry (status, expires_at),
  CONSTRAINT fk_qr_login_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_qr_login_session FOREIGN KEY (session_id) REFERENCES device_sessions(id) ON DELETE SET NULL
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

CREATE TABLE IF NOT EXISTS song_share_links (
  token_hash CHAR(64) PRIMARY KEY,
  song_id VARCHAR(50) NOT NULL,
  created_by VARCHAR(36) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_song_share_links_song_id (song_id),
  INDEX idx_song_share_links_created_by (created_by),
  CONSTRAINT fk_song_share_links_creator
    FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS schema_migrations (
  migration_id VARCHAR(255) PRIMARY KEY,
  applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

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

INSERT IGNORE INTO playlist_access (playlist_id, visibility)
SELECT id, 'private' FROM playlists;

INSERT IGNORE INTO schema_migrations (migration_id) VALUES
  ('2026-11-21-server-schema.sql'),
  ('2026-11-22-spotify-integration.sql'),
  ('2026-11-23-profile-privacy.sql'),
  ('2026-11-24-spotify-profile-optional.sql'),
  ('2026-11-25-playlist-sharing-links.sql'),
  ('2026-11-25-song-genres.sql'),
  ('2026-11-28-user-listening-genres.sql'),
  ('2026-11-30-device-sessions-qr.sql'),
  ('2026-11-30-user-suspension-maintenance.sql'),
  ('2026-11-30-creators.sql'),
  ('2026-11-30-song-share-links.sql'),
  ('2026-12-01-song-share-owners.sql'),
  ('2026-12-01-user-wrapped.sql'),
  ('2026-12-02-wrapped-availability.sql');
