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
  updated_by VARCHAR(36) NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_wrapped_release_schedule_admin
    FOREIGN KEY (updated_by) REFERENCES users (id) ON DELETE SET NULL
);

INSERT INTO user_yearly_listening_stats
  (user_id, year, total_listening_seconds, total_songs_played, estimated_baseline)
SELECT user_id, YEAR(UTC_DATE()), total_listening_seconds, total_songs_played, 1
FROM user_listening_stats
WHERE total_listening_seconds > 0 OR total_songs_played > 0;

INSERT INTO user_yearly_song_plays
  (user_id, year, song_id, song_title, song_artist, song_genre, play_count, estimated_baseline, last_played_at)
SELECT user_id, YEAR(UTC_DATE()), song_id, song_title, song_artist, song_genre, play_count, 1, last_played_at
FROM user_song_plays
WHERE play_count > 0;

UPDATE user_playlist_plays AS history
JOIN playlists AS playlist ON playlist.id = history.playlist_id
SET history.playlist_name = playlist.name
WHERE history.playlist_type = 'manual'
  AND history.playlist_name <> playlist.name;
