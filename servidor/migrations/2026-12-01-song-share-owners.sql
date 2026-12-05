ALTER TABLE song_share_links
  ADD COLUMN created_by VARCHAR(36) NULL AFTER song_id,
  ADD INDEX idx_song_share_links_created_by (created_by),
  ADD CONSTRAINT fk_song_share_links_creator
    FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE CASCADE;
