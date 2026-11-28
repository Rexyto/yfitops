import crypto from 'crypto';
import { getConnection } from './mysql.js';
import { parseSemicolonCsv } from './mp3RenameCsv.js';

function normalized(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLocaleLowerCase();
}

function parsePlaylistCsv(buffer) {
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buffer).replace(/^\uFEFF/, '');
  } catch {
    throw new Error('El CSV debe estar codificado en UTF-8.');
  }

  const records = parseSemicolonCsv(text);
  if (records.length < 2) throw new Error('El CSV debe incluir encabezados y al menos una canción.');
  const headers = records.shift().map(normalized);
  const songColumn = headers.findIndex(value => ['cancion', 'canciones', 'nombre', 'title', 'track'].includes(value));
  const artistColumn = headers.findIndex(value => ['artista', 'artistas', 'artist'].includes(value));
  if (songColumn < 0 || artistColumn < 0 || songColumn === artistColumn || headers.length !== 2) {
    throw new Error('La primera fila debe contener dos columnas: canción y artista (por ejemplo, "canciones;artistas").');
  }
  if (records.length > 10000) throw new Error('El CSV supera el límite de 10.000 canciones.');

  const rows = records.map((record, index) => {
    const rowNumber = index + 2;
    if (record.length !== 2) throw new Error(`Fila ${rowNumber}: se esperaban exactamente dos columnas.`);
    const title = record[songColumn].trim();
    const artist = record[artistColumn].trim();
    if (!title || !artist) throw new Error(`Fila ${rowNumber}: canción y artista son obligatorios.`);
    return { rowNumber, title, artist };
  });
  if (!rows.length) throw new Error('El CSV no contiene canciones.');
  return rows;
}

export async function previewCsvPlaylistLink(buffer) {
  const rows = parsePlaylistCsv(buffer);
  const pool = await getConnection();
  const [songs] = await pool.execute('SELECT id, title, artist FROM songs');
  return matchPlaylistCsvRows(rows, songs);
}

export function matchPlaylistCsvRows(rows, songs) {
  const songsByKey = new Map();
  for (const song of songs) {
    const key = `${normalized(song.title)}\u0000${normalized(song.artist)}`;
    const matches = songsByKey.get(key) || [];
    matches.push(song);
    songsByKey.set(key, matches);
  }

  const matchedSongIds = [];
  const unresolved = [];
  for (const row of rows) {
    const matches = songsByKey.get(`${normalized(row.title)}\u0000${normalized(row.artist)}`) || [];
    if (matches.length === 1) {
      matchedSongIds.push(String(matches[0].id));
    } else {
      unresolved.push({
        ...row,
        reason: matches.length ? 'ambiguous' : 'not_found',
        matches: matches.map(song => ({ id: String(song.id), title: song.title, artist: song.artist })),
      });
    }
  }

  return {
    total: rows.length,
    matched: matchedSongIds.length,
    unresolved,
    canLink: matchedSongIds.length > 0,
    matchedSongIds,
  };
}

export async function createPlaylistFromCsv({ buffer, userId, name }) {
  const playlistName = typeof name === 'string' ? name.trim() : '';
  if (!playlistName || playlistName.length > 255) {
    throw Object.assign(new Error('El nombre debe tener entre 1 y 255 caracteres.'), { status: 400 });
  }

  const preview = await previewCsvPlaylistLink(buffer);
  if (!preview.canLink) {
    throw Object.assign(
      new Error('No se encontró ninguna canción con una coincidencia única en global.'),
      { status: 409, preview }
    );
  }

  const pool = await getConnection();
  const connection = await pool.getConnection();
  const playlistId = crypto.randomUUID();
  try {
    await connection.beginTransaction();
    const [users] = await connection.execute('SELECT id FROM users WHERE id = ? LIMIT 1', [userId]);
    if (!users[0]) {
      const error = new Error('El usuario seleccionado no existe.');
      error.status = 404;
      throw error;
    }

    const [globalSongs] = await connection.execute('SELECT id FROM songs');
    const availableIds = new Set(globalSongs.map(song => String(song.id)));
    if (preview.matchedSongIds.some(id => !availableIds.has(id))) {
      const error = new Error('La biblioteca global cambió durante la importación. Vuelve a cargar el CSV.');
      error.status = 409;
      throw error;
    }

    await connection.execute(
      `INSERT INTO playlists (id, name, songs, cover_color, cover_url, user_id, created_at)
       VALUES (?, ?, ?, '#1DB954', NULL, ?, CURRENT_TIMESTAMP)`,
      [playlistId, playlistName, JSON.stringify(preview.matchedSongIds), userId]
    );
    await connection.execute(
      'INSERT INTO playlist_access (playlist_id, visibility) VALUES (?, ?)',
      [playlistId, 'private']
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }

  return {
    id: playlistId,
    name: playlistName,
    songCount: preview.matchedSongIds.length,
    omittedCount: preview.unresolved.length,
  };
}
