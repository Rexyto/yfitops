import { getConnection } from './mysql.js';

const RADIO_SONG_COLUMNS = 'id, title, artist, genre, album, duration, filename, url, cover_url, upload_date';

function radioSong(row) {
  return {
    id: row.id,
    title: row.title,
    artist: row.artist,
    genre: row.genre || '',
    album: row.album,
    duration: row.duration,
    filename: row.filename,
    url: row.url,
    coverUrl: row.cover_url || null,
    uploadDate: row.upload_date,
  };
}

export function registerRadioRoutes(app, prefix, middleware) {
  app.get(`${prefix}/radio/next`, middleware, async (req, res) => {
    const excludeId = typeof req.query.excludeId === 'string' ? req.query.excludeId : '';
    if (excludeId.length > 255) {
      return res.status(400).json({ error: 'El identificador de canción no es válido' });
    }

    try {
      const pool = await getConnection();
      let rows;
      if (excludeId) {
        [rows] = await pool.execute(
          `SELECT ${RADIO_SONG_COLUMNS} FROM songs WHERE id <> ? ORDER BY RAND() LIMIT 1`,
          [excludeId]
        );
      } else {
        [rows] = await pool.execute(
          `SELECT ${RADIO_SONG_COLUMNS} FROM songs ORDER BY RAND() LIMIT 1`
        );
      }

      if (rows.length === 0 && excludeId) {
        [rows] = await pool.execute(
          `SELECT ${RADIO_SONG_COLUMNS} FROM songs ORDER BY RAND() LIMIT 1`
        );
      }
      if (rows.length === 0) {
        return res.status(404).json({ error: 'La biblioteca global no tiene canciones disponibles' });
      }

      res.set('Cache-Control', 'no-store');
      return res.json(radioSong(rows[0]));
    } catch (error) {
      console.error(`[RADIO] No se pudo obtener una canción aleatoria (${prefix}):`, error.message);
      return res.status(500).json({ error: 'No se pudo obtener una canción para Radio' });
    }
  });
}
