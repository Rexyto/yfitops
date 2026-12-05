CREATE TABLE IF NOT EXISTS song_share_links (
  token_hash CHAR(64) PRIMARY KEY,
  song_id VARCHAR(50) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_song_share_links_song_id (song_id)
);
