ALTER TABLE user_song_plays
  ADD COLUMN song_genre VARCHAR(255) NOT NULL DEFAULT '' AFTER song_artist;

UPDATE user_song_plays AS plays
JOIN songs ON songs.id = plays.song_id
SET plays.song_genre = songs.genre
WHERE plays.song_genre = '';
