import { getConnection } from './mysql.js';
import { processAudioFile } from './audio.js';
import { formatDateForMySQL } from './storage.js';
import { cleanupUnusedSongCovers, songCoverUrls } from './coverFiles.js';

const activeIngestions = new Map();

export async function indexSongFile(filename, { quiet = false, portadaFiles = null } = {}) {
  const active = activeIngestions.get(filename);
  if (active) return active;

  const ingestion = (async () => {
    const pool = await getConnection();
    const [existing] = await pool.execute(
      'SELECT id FROM songs WHERE filename = ? LIMIT 1',
      [filename]
    );
    if (existing.length) return null;

    const processedSong = await processAudioFile(filename, null, { quiet, portadaFiles });
    const song = {
      ...processedSong,
      genre: typeof processedSong.genre === 'string' ? processedSong.genre : '',
    };
    try {
      await pool.execute(
        `INSERT INTO songs (id, title, artist, genre, album, duration, filename, url, cover_url, upload_date)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          song.id,
          song.title || '',
          song.artist || '',
          song.genre || '',
          song.album || '',
          song.duration || 0,
          song.filename,
          song.url || '',
          song.coverUrl || null,
          formatDateForMySQL(song.uploadDate || new Date()),
        ]
      );
      return song;
    } catch (error) {
      if (error.code !== 'ER_DUP_ENTRY') throw error;
      const [duplicate] = await pool.execute(
        'SELECT id FROM songs WHERE filename = ? LIMIT 1',
        [filename]
      );
      if (!duplicate.length) throw error;
      await cleanupUnusedSongCovers(songCoverUrls(song.id));
      return null;
    }
  })();

  activeIngestions.set(filename, ingestion);
  try {
    return await ingestion;
  } finally {
    if (activeIngestions.get(filename) === ingestion) activeIngestions.delete(filename);
  }
}
