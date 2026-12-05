import fs from 'fs/promises';
import path from 'path';
import crypto from 'crypto';
import { getConnection } from './mysql.js';
import {
  UPDATES_FILE,
  LEGACY_APP_VERSION_FILE,
  LEGACY_CHANGELOG_FILE,
  DATAPL_FILE,
  DEFAULT_UPDATES,
} from './config.js';

// Función helper para formatear fechas a MySQL
export function formatDateForMySQL(date) {
  if (!date) return new Date().toISOString().slice(0, 19).replace('T', ' ');
  if (typeof date === 'string' && date.includes('T')) {
    return new Date(date).toISOString().slice(0, 19).replace('T', ' ');
  }
  return date;
}

function parseJsonField(field, defaultValue = []) {
  if (field === null || field === undefined) return defaultValue;
  if (typeof field === 'object') return field;
  try {
    return JSON.parse(field);
  } catch {
    return defaultValue;
  }
}

async function readExistingJsonFile(filePath) {
  try {
    const content = await fs.readFile(filePath, 'utf-8');
    return JSON.parse(content);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

async function writeJsonFile(filePath, data) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${crypto.randomUUID()}.tmp`;
  await fs.writeFile(tempPath, JSON.stringify(data, null, 2) + '\n', 'utf-8');
  await fs.rename(tempPath, filePath);
}

function mergeLegacyUpdateFiles(version, changelog) {
  const updates = {
    ...DEFAULT_UPDATES,
    ...version,
    notes: changelog.notes || DEFAULT_UPDATES.notes,
    pc: {
      ...DEFAULT_UPDATES.pc,
      ...(version.pc || {}),
      ...(changelog.pc || {}),
    },
  };
  delete updates.tv;
  if (version.notes && !changelog.notes) updates.notes = version.notes;
  return updates;
}

async function removeLegacyUpdateFiles() {
  for (const filePath of [LEGACY_APP_VERSION_FILE, LEGACY_CHANGELOG_FILE]) {
    try {
      await fs.rm(filePath, { force: true });
    } catch (error) {
      console.error(`[STORAGE] No se pudo retirar el JSON de actualización heredado ${path.basename(filePath)}:`, error.message);
    }
  }
}

let updatesReadPromise = null;

async function loadUpdates() {
  let updates = await readExistingJsonFile(UPDATES_FILE);
  if (!updates) {
    const [legacyVersion, legacyChangelog] = await Promise.all([
      readExistingJsonFile(LEGACY_APP_VERSION_FILE),
      readExistingJsonFile(LEGACY_CHANGELOG_FILE),
    ]);
    updates = mergeLegacyUpdateFiles(legacyVersion || {}, legacyChangelog || {});
    await writeJsonFile(UPDATES_FILE, updates);
    const saved = await readExistingJsonFile(UPDATES_FILE);
    if (!saved) throw new Error('No se pudo verificar el archivo unificado de actualizaciones');
    updates = saved;
  }
  if ('tv' in updates) {
    delete updates.tv;
    await writeJsonFile(UPDATES_FILE, updates);
  }
  await removeLegacyUpdateFiles();
  return updates;
}

export async function readUpdates() {
  if (!updatesReadPromise) {
    updatesReadPromise = loadUpdates();
  }
  try {
    return await updatesReadPromise;
  } finally {
    updatesReadPromise = null;
  }
}

export async function writeUpdates(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('Los metadatos de actualización no tienen un formato válido');
  }
  const current = await readUpdates();
  const updated = {
    ...current,
    ...data,
    pc: { ...(current.pc || {}), ...(data.pc || {}) },
  };
  delete updated.tv;
  await writeJsonFile(UPDATES_FILE, updated);
  return updated;
}

// Funciones MySQL para usuarios
export async function readUsers() {
  const connection = await getConnection();
  try {
    const [rows] = await connection.execute('SELECT * FROM users ORDER BY created_at DESC');
    return rows.map(row => ({
      id: row.id,
      username: row.username,
      password: row.password,
      favorites: parseJsonField(row.favorites, []),
      songs: parseJsonField(row.songs, []),
      mustChangePassword: Boolean(row.must_change_password),
      authVersion: Number(row.auth_version || 0),
      suspendedAt: row.suspended_at || null
    }));
  } catch (error) {
    console.error('[STORAGE] Error leyendo usuarios:', error.message);
    return [];
  }
}

export async function writeUsers(users) {
  const pool = await getConnection();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    for (const user of users) {
      await connection.execute(
        `INSERT INTO users (id, username, password, favorites, songs, must_change_password, auth_version)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           username = VALUES(username),
           password = VALUES(password),
           favorites = VALUES(favorites),
           songs = VALUES(songs),
           must_change_password = VALUES(must_change_password),
           auth_version = VALUES(auth_version)`,
        [
          user.id,
          user.username,
          user.password,
          JSON.stringify(user.favorites || []),
          JSON.stringify(user.songs || []),
          user.mustChangePassword ? 1 : 0,
          Number(user.authVersion || 0)
        ]
      );
    }

    if (users.length > 0) {
      const ids = users.map(user => user.id);
      await connection.query(
        `DELETE FROM users WHERE id NOT IN (${ids.map(() => '?').join(', ')})`,
        ids
      );
    } else {
      await connection.execute('DELETE FROM users');
    }

    await connection.commit();

    console.log(`[STORAGE] ${users.length} usuarios guardados`);
  } catch (error) {
    await connection.rollback().catch(rollbackError => {
      console.error('[STORAGE] No se pudo revertir el guardado de usuarios:', rollbackError.message);
    });
    console.error('[STORAGE] Error guardando usuarios:', error.message);
    throw error;
  } finally {
    connection.release();
  }
}

export async function deleteUserAccount(userId) {
  const pool = await getConnection();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [userRows] = await connection.execute(
      'SELECT id FROM users WHERE id = ? FOR UPDATE',
      [userId]
    );
    if (!userRows.length) {
      await connection.rollback();
      return null;
    }

    const [playlistRows] = await connection.execute(
      'SELECT id FROM playlists WHERE user_id = ? FOR UPDATE',
      [userId]
    );
    const playlistIds = playlistRows.map(row => row.id);
    const [folderImportRows] = await connection.execute(
      'SELECT folder_playlist_id FROM folder_playlist_imports WHERE user_id = ? FOR UPDATE',
      [userId]
    );
    const playlistClause = playlistIds.length
      ? ` OR playlist_id IN (${playlistIds.map(() => '?').join(', ')})`
      : '';
    const playlistParams = playlistIds;

    await connection.execute(
      `DELETE FROM playlist_collaborator_invites WHERE created_by = ?${playlistClause}`,
      [userId, ...playlistParams]
    );
    await connection.execute(
      `DELETE FROM playlist_collaborators WHERE user_id = ?${playlistClause}`,
      [userId, ...playlistParams]
    );
    await connection.execute(
      `DELETE FROM playlist_shared_imports WHERE user_id = ?${playlistClause}`,
      [userId, ...playlistParams]
    );
    if (playlistIds.length) {
      await connection.execute(
        `DELETE FROM playlist_access WHERE playlist_id IN (${playlistIds.map(() => '?').join(', ')})`,
        playlistIds
      );
    }
    await connection.execute('DELETE FROM user_profiles WHERE user_id = ?', [userId]);
    await connection.execute('DELETE FROM user_play_history WHERE user_id = ?', [userId]);
    for (const folderImport of folderImportRows) {
      await connection.execute(
        `UPDATE folder_playlists
         SET source = 'folder', updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [folderImport.folder_playlist_id]
      );
    }

    const [deletedRows] = await connection.execute('DELETE FROM users WHERE id = ?', [userId]);
    if (deletedRows.affectedRows !== 1) {
      throw new Error('No se pudo eliminar el registro de usuario');
    }

    await connection.commit();
    return { userId: userRows[0].id, playlistIds };
  } catch (error) {
    await connection.rollback().catch(rollbackError => {
      console.error('[STORAGE] No se pudo revertir la eliminación de la cuenta:', rollbackError.message);
    });
    console.error('[STORAGE] Error eliminando la cuenta:', error.message);
    throw error;
  } finally {
    connection.release();
  }
}

// Funciones MySQL para canciones
export async function readData({ throwOnError = false } = {}) {
  const connection = await getConnection();
  try {
    const [songs] = await connection.execute('SELECT * FROM songs ORDER BY upload_date DESC');
    const [playlists] = await connection.execute('SELECT * FROM playlists ORDER BY created_at DESC');
    const [accessRows] = await connection.execute('SELECT playlist_id, visibility, share_token FROM playlist_access');
    const [collaboratorRows] = await connection.execute(
      `SELECT c.playlist_id, c.user_id, u.username, u_profile.avatar_url, c.permission
       FROM playlist_collaborators c
       LEFT JOIN users u ON u.id = c.user_id
       LEFT JOIN user_profiles u_profile ON u_profile.user_id = c.user_id`
    );
    const [ownerRows] = await connection.execute(
      `SELECT p.id, u.username, user_profile.avatar_url
       FROM playlists p
       LEFT JOIN users u ON u.id = p.user_id
       LEFT JOIN user_profiles user_profile ON user_profile.user_id = p.user_id`
    );
    const accessById = new Map(accessRows.map(row => [row.playlist_id, row]));
    const ownersByPlaylist = new Map(ownerRows.map(row => [row.id, row]));
    const collaboratorsByPlaylist = new Map();
    for (const collaborator of collaboratorRows) {
      const collaborators = collaboratorsByPlaylist.get(collaborator.playlist_id) || [];
      collaborators.push({
        userId: collaborator.user_id,
        username: collaborator.username || '',
        avatarUrl: collaborator.avatar_url || null,
        permission: collaborator.permission,
      });
      collaboratorsByPlaylist.set(collaborator.playlist_id, collaborators);
    }

    return {
      songs: songs.map(song => ({
        id: song.id,
        title: song.title,
        artist: song.artist,
        genre: song.genre || '',
        album: song.album,
        duration: song.duration,
        filename: song.filename,
        url: song.url,
        coverUrl: song.cover_url,
        uploadDate: song.upload_date
      })),
      playlists: playlists.map(playlist => {
        const access = accessById.get(playlist.id);
        const owner = ownersByPlaylist.get(playlist.id);
        const storedSongs = parseJsonField(playlist.songs, []);
        const songIds = Array.isArray(storedSongs)
          ? storedSongs.map(song => {
            const id = song && typeof song === 'object' ? song.id : song;
            return id === null || id === undefined ? '' : String(id);
          }).filter(Boolean)
          : [];
        return {
          id: playlist.id,
          name: playlist.name,
          songs: songIds,
          coverColor: playlist.cover_color,
          coverUrl: playlist.cover_url,
          userId: playlist.user_id,
          ownerUsername: owner?.username || '',
          ownerAvatarUrl: owner?.avatar_url || null,
          createdAt: playlist.created_at,
          visibility: access?.visibility || 'private',
          shareToken: access?.share_token || null,
          collaborators: collaboratorsByPlaylist.get(playlist.id) || [],
        };
      })
    };
  } catch (error) {
    console.error('[STORAGE] Error leyendo datos:', error.message);
    if (throwOnError) throw error;
    return { songs: [], playlists: [] };
  }
}

let writeDataQueue = Promise.resolve();

async function writeDataNow(data) {
  const pool = await getConnection();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    // Limpiar tablas
    await connection.execute('DELETE FROM songs');
    await connection.execute('DELETE FROM playlists');

    // Insertar canciones uno por uno
    if (data.songs && data.songs.length > 0) {
      for (const song of data.songs) {
        await connection.execute(
          'INSERT INTO songs (id, title, artist, genre, album, duration, filename, url, cover_url, upload_date) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [
            song.id,
            song.title || '',
            song.artist || '',
            song.genre || '',
            song.album || '',
            song.duration || 0,
            song.filename || '',
            song.url || '',
            song.coverUrl || null,
            formatDateForMySQL(song.uploadDate || new Date())
          ]
        );
      }
    }

    // Insertar playlists uno por uno
    if (data.playlists && data.playlists.length > 0) {
      for (const playlist of data.playlists) {
        await connection.execute(
          'INSERT INTO playlists (id, name, songs, cover_color, cover_url, user_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [
            playlist.id,
            playlist.name || '',
            JSON.stringify(playlist.songs || []),
            playlist.coverColor || '#1DB954',
            playlist.coverUrl || null,
            playlist.userId || null,
            formatDateForMySQL(playlist.createdAt || new Date())
          ]
        );
      }
    }

    await connection.commit();
    console.log(`[STORAGE] ${data.songs?.length || 0} canciones y ${data.playlists?.length || 0} playlists guardadas`);
  } catch (error) {
    await connection.rollback().catch(rollbackError => {
      console.error('[STORAGE] Error revirtiendo el guardado de datos:', rollbackError.message);
    });
    console.error('[STORAGE] Error guardando datos:', error.message);
    throw error;
  } finally {
    connection.release();
  }
}

export function writeData(data) {
  const writePromise = writeDataQueue.then(() => writeDataNow(data));
  writeDataQueue = writePromise.catch(() => {});
  return writePromise;
}

// Funciones MySQL para playlists de carpeta
export async function readDataPl({ throwOnError = false } = {}) {
  const connection = await getConnection();
  try {
    const [rows] = await connection.execute('SELECT * FROM folder_playlists');
    rows.sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime());
    return {
      playlists: rows.map(row => {
        try {
          return {
            id: row.id,
            name: row.name,
            folderName: row.folder_name,
            songs: parseJsonField(row.songs, []),
            coverUrl: row.cover_url,
            totalDuration: row.total_duration,
            source: row.source,
            createdAt: row.created_at,
            updatedAt: row.updated_at
          };
        } catch (parseError) {
          console.error(`[STORAGE] Error parseando playlist de carpeta ${row.id}:`, parseError.message);
          console.error('[STORAGE] Datos raw songs:', row.songs);

          // Intentar reparar automáticamente
          const fixedSongs = Array.isArray(row.songs) ? JSON.stringify(row.songs) : '[]';

          connection.execute(
            'UPDATE folder_playlists SET songs = ? WHERE id = ?',
            [fixedSongs, row.id]
          ).catch(err => console.error('[STORAGE] Error actualizando playlist:', err.message));

          return {
            id: row.id,
            name: row.name,
            folderName: row.folder_name,
            songs: JSON.parse(fixedSongs),
            coverUrl: row.cover_url,
            totalDuration: row.total_duration,
            source: row.source,
            createdAt: row.created_at,
            updatedAt: row.updated_at
          };
        }
      })
    };
  } catch (error) {
    console.error('[STORAGE] Error leyendo playlists de carpeta:', error.message);
    if (throwOnError) throw error;
    return { playlists: [] };
  }
}

export async function restoreFolderPlaylistsFromLegacyFile() {
  const pool = await getConnection();
  const [rows] = await pool.execute('SELECT COUNT(*) AS playlist_count FROM folder_playlists');
  if (Number(rows[0]?.playlist_count) > 0) return 0;

  let contents;
  try {
    contents = await fs.readFile(DATAPL_FILE, 'utf-8');
  } catch (error) {
    if (error.code === 'ENOENT') return 0;
    throw error;
  }

  const legacyData = JSON.parse(contents);
  if (!Array.isArray(legacyData?.playlists)) {
    throw new Error('El archivo dataplaylist.json no contiene una lista de playlists válida');
  }
  if (legacyData.playlists.length === 0) return 0;

  await writeDataPl(legacyData);
  console.log(`[STARTUP] Restauradas ${legacyData.playlists.length} playlists desde dataplaylist.json`);
  return legacyData.playlists.length;
}

export async function readFolderPlaylistMetadata() {
  const connection = await getConnection();
  const [rows] = await connection.execute(`
    SELECT id, name, folder_name, cover_url, total_duration, source,
           created_at, updated_at,
           CASE WHEN JSON_VALID(songs) THEN JSON_LENGTH(songs) ELSE 0 END AS song_count
    FROM folder_playlists
  `);
  rows.sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime());
  return rows.map(row => ({
    id: row.id,
    name: row.name,
    folderName: row.folder_name,
    coverUrl: row.cover_url,
    totalDuration: row.total_duration,
    source: row.source,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    songCount: Number(row.song_count) || 0,
  }));
}

export async function readFolderPlaylistSongPage(id, { offset = 0, limit = 100, search = '' } = {}) {
  const connection = await getConnection();
  const [rows] = await connection.execute(
    'SELECT songs FROM folder_playlists WHERE id = ? LIMIT 1',
    [id]
  );
  if (!rows[0]) return null;

  const parsedSongs = parseJsonField(rows[0].songs, []);
  const allSongs = Array.isArray(parsedSongs) ? parsedSongs : [];
  const normalizedSearch = search.trim().toLocaleLowerCase();
  const filteredSongs = normalizedSearch
    ? allSongs.filter(song => [song.title, song.artist, song.album]
      .some(value => String(value || '').toLocaleLowerCase().includes(normalizedSearch)))
    : allSongs;

  return {
    songs: filteredSongs.slice(offset, offset + limit),
    total: filteredSongs.length,
    offset,
    limit,
    nextOffset: Math.min(offset + limit, filteredSongs.length),
    hasMore: offset + limit < filteredSongs.length,
  };
}

export async function writeDataPl(data) {
  const pool = await getConnection();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    if (data.playlists && data.playlists.length > 0) {
      for (const playlist of data.playlists) {
        await connection.execute(
          `INSERT INTO folder_playlists (id, name, folder_name, songs, cover_url, total_duration, source, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE
             name = VALUES(name),
             folder_name = VALUES(folder_name),
             songs = VALUES(songs),
             cover_url = VALUES(cover_url),
             total_duration = VALUES(total_duration),
             source = VALUES(source),
             updated_at = VALUES(updated_at)`,
          [
            playlist.id,
            playlist.name || '',
            playlist.folderName || '',
            JSON.stringify(playlist.songs || []),
            playlist.coverUrl || null,
            playlist.totalDuration || 0,
            playlist.source || 'folder',
            formatDateForMySQL(playlist.createdAt),
            formatDateForMySQL(playlist.updatedAt)
          ]
        );
      }
    }
    if (data.playlists?.length > 0) {
      const ids = data.playlists.map(playlist => playlist.id);
      await connection.query(
        `DELETE FROM folder_playlists WHERE id NOT IN (${ids.map(() => '?').join(', ')})`,
        ids
      );
    } else {
      await connection.execute('DELETE FROM folder_playlists');
    }

    await connection.commit();
    console.log(`[STORAGE] ${data.playlists?.length || 0} playlists de carpeta guardadas`);
  } catch (error) {
    try {
      await connection.rollback();
    } catch (rollbackError) {
      console.error('[STORAGE] Error revirtiendo la sincronización de playlists:', rollbackError.message);
    }
    console.error('[STORAGE] Error guardando playlists de carpeta:', error.message);
    throw error;
  } finally {
    connection.release();
  }
}

export async function readBotApiKeys() {
  const connection = await getConnection();
  try {
    const [rows] = await connection.execute('SELECT * FROM bot_api_keys ORDER BY created_at DESC');
    return rows.map(row => ({
      id: row.id,
      name: row.name,
      apiKey: row.api_key,
      active: Boolean(row.active),
      usageCount: row.usage_count,
      avgResponseMs: row.avg_response_ms,
      lastResponseMs: row.last_response_ms,
      lastUsedAt: row.last_used_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
  } catch (error) {
    console.error('[STORAGE] Error leyendo claves de bot:', error.message);
    return [];
  }
}

export async function findBotApiKeyByKey(apiKey) {
  if (!apiKey) return null;
  const connection = await getConnection();
  try {
    const [rows] = await connection.execute('SELECT * FROM bot_api_keys WHERE api_key = ?', [apiKey]);
    const row = rows[0];
    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      apiKey: row.api_key,
      active: Boolean(row.active),
      usageCount: row.usage_count,
      avgResponseMs: row.avg_response_ms,
      lastResponseMs: row.last_response_ms,
      lastUsedAt: row.last_used_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  } catch (error) {
    console.error('[STORAGE] Error buscando clave de bot:', error.message);
    return null;
  }
}

export async function createBotApiKey(name = 'Bot API Key') {
  const connection = await getConnection();
  const apiKey = crypto.randomBytes(24).toString('hex');
  const id = crypto.randomUUID();
  const now = formatDateForMySQL(new Date());
  try {
    await connection.execute(
      `INSERT INTO bot_api_keys (id, name, api_key, active, usage_count, avg_response_ms, last_response_ms, created_at, updated_at)
       VALUES (?, ?, ?, 1, 0, 0, 0, ?, ?)`,
      [id, name, apiKey, now, now]
    );

    return {
      id,
      name,
      apiKey,
      active: true,
      usageCount: 0,
      avgResponseMs: 0,
      lastResponseMs: 0,
      lastUsedAt: null,
      createdAt: now,
      updatedAt: now,
    };
  } catch (error) {
    console.error('[STORAGE] Error creando clave de bot:', error.message);
    throw error;
  }
}

export async function updateBotApiKey(id, updates) {
  const connection = await getConnection();
  const fields = [];
  const values = [];
  if (updates.name !== undefined) {
    fields.push('name = ?');
    values.push(updates.name);
  }
  if (updates.active !== undefined) {
    fields.push('active = ?');
    values.push(updates.active ? 1 : 0);
  }
  if (fields.length === 0) return null;
  values.push(id);
  try {
    await connection.execute(
      `UPDATE bot_api_keys SET ${fields.join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      values
    );
    const [rows] = await connection.execute('SELECT * FROM bot_api_keys WHERE id = ?', [id]);
    const row = rows[0];
    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      apiKey: row.api_key,
      active: Boolean(row.active),
      usageCount: row.usage_count,
      avgResponseMs: row.avg_response_ms,
      lastResponseMs: row.last_response_ms,
      lastUsedAt: row.last_used_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  } catch (error) {
    console.error('[STORAGE] Error actualizando clave de bot:', error.message);
    throw error;
  }
}

export async function resetBotApiKey(id) {
  const connection = await getConnection();
  const apiKey = crypto.randomBytes(24).toString('hex');
  try {
    await connection.execute(
      `UPDATE bot_api_keys SET api_key = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [apiKey, id]
    );
    const [rows] = await connection.execute('SELECT * FROM bot_api_keys WHERE id = ?', [id]);
    const row = rows[0];
    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      apiKey: row.api_key,
      active: Boolean(row.active),
      usageCount: row.usage_count,
      avgResponseMs: row.avg_response_ms,
      lastResponseMs: row.last_response_ms,
      lastUsedAt: row.last_used_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  } catch (error) {
    console.error('[STORAGE] Error reseteando clave de bot:', error.message);
    throw error;
  }
}

export async function deleteBotApiKey(id) {
  const connection = await getConnection();
  try {
    await connection.execute('DELETE FROM bot_api_keys WHERE id = ?', [id]);
  } catch (error) {
    console.error('[STORAGE] Error eliminando clave de bot:', error.message);
    throw error;
  }
}

export async function recordBotApiKeyUsage(apiKey, responseMs) {
  if (!apiKey || typeof responseMs !== 'number') return;
  const connection = await getConnection();
  try {
    const [rows] = await connection.execute('SELECT usage_count, avg_response_ms FROM bot_api_keys WHERE api_key = ?', [apiKey]);
    const row = rows[0];
    if (!row) return;
    const count = row.usage_count || 0;
    const avg = row.avg_response_ms || 0;
    const nextCount = count + 1;
    const nextAvg = Math.round((avg * count + responseMs) / nextCount);
    await connection.execute(
      `UPDATE bot_api_keys SET
        usage_count = ?,
        avg_response_ms = ?,
        last_response_ms = ?,
        last_used_at = CURRENT_TIMESTAMP,
        updated_at = CURRENT_TIMESTAMP
      WHERE api_key = ?`,
      [nextCount, nextAvg, responseMs, apiKey]
    );
  } catch (error) {
    console.error('[STORAGE] Error registrando uso de bot key:', error.message);
  }
}

// Endpoints existentes adaptados al documento único updates.json.
export async function readVersion() {
  return readUpdates();
}

export async function writeVersion(data) {
  return writeUpdates(data);
}

export async function readChangelog() {
  const updates = await readUpdates();
  return {
    version: updates.version,
    notes: updates.notes || '',
    pc: { version: updates.pc?.version || '', notes: updates.pc?.notes || '' },
  };
}

// Funciones MySQL para estadísticas
export async function readStats() {
  const connection = await getConnection();
  try {
    const [rows] = await connection.execute('SELECT * FROM stats WHERE id = 1');
    if (rows.length === 0) {
      return {
        totalListeningSeconds: 0,
        totalSongsPlayed: 0,
        latencySamples: [],
        processingTimes: [],
        dailyListening: {}
      };
    }

    const row = rows[0];
    return {
      totalListeningSeconds: row.total_listening_seconds,
      totalSongsPlayed: row.total_songs_played,
      latencySamples: parseJsonField(row.latency_samples, []),
      processingTimes: parseJsonField(row.processing_times, []),
      dailyListening: parseJsonField(row.daily_listening, {})
    };
  } catch (error) {
    console.error('[STORAGE] Error leyendo estadísticas:', error.message);
    return {
      totalListeningSeconds: 0,
      totalSongsPlayed: 0,
      latencySamples: [],
      processingTimes: [],
      dailyListening: {}
    };
  }
}

export async function writeStats(stats) {
  const connection = await getConnection();
  try {
    await connection.execute(`
      UPDATE stats SET
        total_listening_seconds = ?,
        total_songs_played = ?,
        latency_samples = ?,
        processing_times = ?,
        daily_listening = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = 1
    `, [
      stats.totalListeningSeconds || 0,
      stats.totalSongsPlayed || 0,
      JSON.stringify(stats.latencySamples || []),
      JSON.stringify(stats.processingTimes || []),
      JSON.stringify(stats.dailyListening || {})
    ]);

    console.log('[STORAGE] Estadísticas guardadas');
  } catch (error) {
    console.error('[STORAGE] Error guardando estadísticas:', error.message);
    throw error;
  }
}

// Función auxiliar
export function avg(arr) {
  return Array.isArray(arr) && arr.length ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : 0;
}
