import { createHash, randomUUID } from 'node:crypto';
import { constants, createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  AUDIO_EXTS,
  CANCIONES_DIR,
  IMAGE_EXTS,
  PORTADAS_DIR,
  PLAYLIST_COVERS_DIR,
  PLAYLIST_DIR,
} from './config.js';
import { convertImageToWebp } from './covers.js';
import { getConnection } from './mysql.js';
import { mapConcurrent } from './async.js';

const MAX_PLAYLIST_COVER_SIZE = 10 * 1024 * 1024;
const HASH_READ_BUFFER_SIZE = 1024 * 1024;

function createLinkError(message, status = 500) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function safeFileName(value) {
  return typeof value === 'string'
    && value.length > 0
    && value !== '.'
    && value !== '..'
    && !/[\\/]/.test(value)
    ? value
    : null;
}

function parsePlaylistSongs(value) {
  const songs = typeof value === 'string' ? JSON.parse(value) : value;
  if (!Array.isArray(songs)) throw createLinkError('La lista de canciones de la playlist no es válida', 409);
  return songs;
}

async function hashFile(filePath) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filePath, { highWaterMark: HASH_READ_BUFFER_SIZE })) hash.update(chunk);
  return hash.digest('hex');
}

async function cachedFileHash(filePath, hashCache) {
  let hash = hashCache.get(filePath);
  if (!hash) {
    hash = hashFile(filePath);
    hashCache.set(filePath, hash);
  }
  hash = await hash;
  hashCache.set(filePath, hash);
  return hash;
}

function toPlaylistSong(row) {
  return {
    id: row.id,
    title: row.title || '',
    artist: row.artist || '',
    album: row.album || '',
    duration: Number(row.duration) || 0,
    filename: row.filename,
    url: `/canciones/${encodeURIComponent(row.filename)}`,
    coverUrl: row.cover_url || null,
    uploadDate: row.upload_date,
  };
}

async function indexGlobalSongs(globalSongs, onProgress = null) {
  let processed = 0;
  onProgress?.({ phase: 'index-global', processed: 0, total: globalSongs.length });
  const entries = await mapConcurrent(globalSongs, 16, async song => {
    const filename = safeFileName(song.filename);
    if (!filename) {
      processed += 1;
      onProgress?.({ phase: 'index-global', processed, total: globalSongs.length });
      return null;
    }
    const filePath = path.join(CANCIONES_DIR, filename);
    const stat = await fs.lstat(filePath).catch(error => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    processed += 1;
    onProgress?.({ phase: 'index-global', processed, total: globalSongs.length });
    return stat?.isFile() ? { song, filePath, size: stat.size } : null;
  });
  const entriesBySize = new Map();
  for (const entry of entries.filter(Boolean)) {
    const sizedEntries = entriesBySize.get(entry.size) || [];
    sizedEntries.push({ song: entry.song, filePath: entry.filePath });
    entriesBySize.set(entry.size, sizedEntries);
  }
  return entriesBySize;
}

async function restoreSourceAudioFiles(folderPath, mappings, hashCache, onProgress = null) {
  await fs.mkdir(folderPath, { recursive: true });
  const uniqueMappings = [...new Map(mappings.map(mapping => [
    `${mapping.sourceFilename}\0${mapping.globalFilename}`,
    mapping,
  ])).values()];
  let processed = 0;
  onProgress?.({ phase: 'restore-backups', processed: 0, total: uniqueMappings.length });
  await mapConcurrent(uniqueMappings, 16, async mapping => {
    const sourceFilename = safeFileName(mapping.sourceFilename);
    const globalFilename = safeFileName(mapping.globalFilename);
    if (!sourceFilename || !globalFilename) {
      throw createLinkError('No se pudo determinar el nombre de archivo para la copia de seguridad', 409);
    }

    const globalPath = path.join(CANCIONES_DIR, globalFilename);
    const sourcePath = path.join(folderPath, sourceFilename);
    const globalStat = await fs.lstat(globalPath).catch(error => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (!globalStat?.isFile()) {
      throw createLinkError(`No se encontró "${globalFilename}" en la biblioteca global`, 409);
    }

    const globalHash = await cachedFileHash(globalPath, hashCache);

    const sourceStat = await fs.lstat(sourcePath).catch(error => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (sourceStat) {
      if (!sourceStat.isFile() || sourceStat.size !== globalStat.size) {
        throw createLinkError(`El archivo de respaldo "${sourceFilename}" no coincide con la canción global`, 409);
      }
      const sourceHash = await cachedFileHash(sourcePath, hashCache);
      if (sourceHash !== globalHash) {
        throw createLinkError(`El archivo de respaldo "${sourceFilename}" no coincide con la canción global`, 409);
      }
    } else {
      await fs.copyFile(globalPath, sourcePath, constants.COPYFILE_EXCL);
      const copiedHash = await hashFile(sourcePath);
      if (copiedHash !== globalHash) {
        await fs.unlink(sourcePath);
        throw new Error(`No se pudo verificar la copia de seguridad de "${sourceFilename}"`);
      }
      hashCache.set(sourcePath, copiedHash);
    }
    processed += 1;
    onProgress?.({ phase: 'restore-backups', processed, total: mappings.length });
  });
}

async function findMatchingGlobalSong(sourcePath, sourceSong, globalSongsBySize, hashCache) {
  const filename = safeFileName(sourceSong.filename);
  if (!filename || !AUDIO_EXTS.includes(path.extname(filename).toLowerCase())) return null;

  const sourceStat = await fs.lstat(sourcePath).catch(error => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (!sourceStat?.isFile()) return null;

  const sourceHash = await cachedFileHash(sourcePath, hashCache);

  const candidates = (globalSongsBySize.get(sourceStat.size) || [])
    .slice()
    .sort((left, right) => Number(right.song.filename === filename) - Number(left.song.filename === filename));
  for (const candidate of candidates) {
    const globalHash = await cachedFileHash(candidate.filePath, hashCache);
    if (sourceHash === globalHash) return candidate.song;
  }
  return null;
}

function coverSourcePathFromUrl(coverUrl, folderPath) {
  if (typeof coverUrl !== 'string' || !coverUrl) return null;
  try {
    const pathname = decodeURIComponent(new URL(coverUrl, 'http://localhost').pathname);
    const filename = safeFileName(path.posix.basename(pathname));
    if (!filename) return null;
    if (pathname.startsWith('/portadas/portadas_playlist/')) return path.join(PLAYLIST_COVERS_DIR, filename);
    if (pathname.startsWith('/portadas/')) return path.join(PORTADAS_DIR, filename);
    return path.join(folderPath, filename);
  } catch {
    return null;
  }
}

function isManagedPlaylistCover(coverUrl) {
  if (typeof coverUrl !== 'string' || !coverUrl) return false;
  try {
    return new URL(coverUrl, 'http://localhost').pathname.startsWith('/portadas/portadas_playlist/');
  } catch {
    return false;
  }
}

async function convertFolderCover(folderName, folderPath, playlistId, coverUrl) {
  const linkedCoverPath = coverSourcePathFromUrl(coverUrl, folderPath);
  const candidatePaths = [
    linkedCoverPath,
    linkedCoverPath ? path.join(folderPath, path.basename(linkedCoverPath)) : null,
    ...IMAGE_EXTS.map(extension => path.join(folderPath, `cover${extension}`)),
    ...IMAGE_EXTS.map(extension => path.join(folderPath, `${folderName}${extension}`)),
  ].filter((filePath, index, list) => filePath && list.indexOf(filePath) === index);

  for (const sourcePath of candidatePaths) {
    const filename = path.basename(sourcePath);
    if (!safeFileName(filename) || !IMAGE_EXTS.includes(path.extname(filename).toLowerCase())) continue;
    const stat = await fs.lstat(sourcePath).catch(error => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (!stat?.isFile()) continue;
    if (stat.size > MAX_PLAYLIST_COVER_SIZE) {
      throw createLinkError('La portada supera el máximo permitido de 10 MB', 413);
    }

    const webp = await convertImageToWebp(await fs.readFile(sourcePath), filename);
    await fs.mkdir(PLAYLIST_COVERS_DIR, { recursive: true });
    const webpFilename = `${playlistId}.webp`;
    await fs.writeFile(path.join(PLAYLIST_COVERS_DIR, webpFilename), webp);
    return `/portadas/portadas_playlist/${encodeURIComponent(webpFilename)}`;
  }

  if (coverUrl) {
    throw createLinkError('No se encontró el archivo de portada de la playlist antigua', 409);
  }
  return null;
}

function mapManualPlaylist(row, songs, visibility) {
  return {
    id: row.id,
    type: 'manual',
    name: row.name,
    coverUrl: row.cover_url || null,
    coverColor: row.cover_color,
    songs,
    userId: row.user_id,
    visibility: visibility || 'private',
  };
}

async function finishExistingImport(pool, importedRow, requestedUserId, onProgress = null) {
  if (requestedUserId && requestedUserId !== importedRow.user_id) {
    throw createLinkError('Esta playlist ya está vinculada a otro usuario', 409);
  }
  const [rows] = await pool.execute(
    `SELECT p.*, a.visibility
     FROM playlists p
     LEFT JOIN playlist_access a ON a.playlist_id = p.id
     WHERE p.id = ?`,
    [importedRow.playlist_id]
  );
  if (!rows[0]) throw createLinkError('La playlist vinculada ya no existe', 409);
  const storedSongs = parsePlaylistSongs(rows[0].songs);
  const songIds = storedSongs.map(song => {
    const id = song && typeof song === 'object' ? song.id : song;
    if (id === null || id === undefined || id === '') {
      throw createLinkError('La playlist vinculada contiene una canción sin ID', 409);
    }
    return String(id);
  });
  const songsById = new Map();
  for (let offset = 0; offset < songIds.length; offset += 500) {
    const batch = [...new Set(songIds.slice(offset, offset + 500))];
    const placeholders = batch.map(() => '?').join(', ');
    const [songRows] = await pool.execute(
      `SELECT id, filename FROM songs WHERE id IN (${placeholders})`,
      batch
    );
    for (const song of songRows) songsById.set(String(song.id), song);
  }
  const backupMappings = songIds.map((id, index) => {
    const globalSong = songsById.get(id);
    if (!globalSong) throw createLinkError(`No se encontró la canción ${id} en global`, 409);
    const storedSong = storedSongs[index];
    const sourceFilename = storedSong && typeof storedSong === 'object'
      ? safeFileName(storedSong.filename) || globalSong.filename
      : globalSong.filename;
    return { sourceFilename, globalFilename: globalSong.filename };
  });
  if (JSON.stringify(storedSongs) !== JSON.stringify(songIds)) {
    await pool.execute('UPDATE playlists SET songs = ? WHERE id = ?', [JSON.stringify(songIds), rows[0].id]);
    rows[0].songs = JSON.stringify(songIds);
  }

  const folderName = safeFileName(importedRow.folder_name);
  const [folderRows] = await pool.execute(
    'SELECT cover_url FROM folder_playlists WHERE id = ? LIMIT 1',
    [importedRow.folder_playlist_id]
  );
  if (folderName && folderName !== 'global') {
    const folderPath = path.join(PLAYLIST_DIR, folderName);
    await restoreSourceAudioFiles(folderPath, backupMappings, new Map(), onProgress);
    onProgress?.({ phase: 'cover', processed: 0, total: 1 });
    const coverUrl = rows[0].cover_url;
    const managedCoverPath = isManagedPlaylistCover(coverUrl)
      ? coverSourcePathFromUrl(coverUrl, folderPath)
      : null;
    let coverExists = false;
    if (managedCoverPath) {
      coverExists = await fs.lstat(managedCoverPath).then(stat => stat.isFile()).catch(error => {
        if (error.code === 'ENOENT') return false;
        throw error;
      });
    }
    if (!coverExists) {
      const convertedCoverUrl = await convertFolderCover(
        folderName,
        folderPath,
        rows[0].id,
        folderRows[0]?.cover_url || coverUrl
      );
      if (convertedCoverUrl) {
        await pool.execute('UPDATE playlists SET cover_url = ? WHERE id = ?', [convertedCoverUrl, rows[0].id]);
        rows[0].cover_url = convertedCoverUrl;
      }
    }
    onProgress?.({ phase: 'cover', processed: 1, total: 1 });
  }

  return {
    playlist: mapManualPlaylist(rows[0], songIds, rows[0].visibility),
    sourceFolderPreserved: true,
    created: false,
  };
}

export async function linkFolderPlaylistToUser({ folderPlaylistId, userId, visibility, onProgress = null }) {
  onProgress?.({ phase: 'preparing', processed: 0, total: 1 });
  const pool = await getConnection();
  const [existingImports] = await pool.execute(
    'SELECT folder_playlist_id, folder_name, playlist_id, user_id FROM folder_playlist_imports WHERE folder_playlist_id = ?',
    [folderPlaylistId]
  );
  if (existingImports[0]) return finishExistingImport(pool, existingImports[0], userId, onProgress);

  if (typeof userId !== 'string' || !userId || !['private', 'public'].includes(visibility)) {
    throw createLinkError('Selecciona un usuario y una visibilidad válida', 400);
  }

  const [folderRows] = await pool.execute('SELECT * FROM folder_playlists WHERE id = ? LIMIT 1', [folderPlaylistId]);
  if (!folderRows[0]) throw createLinkError('Playlist antigua no encontrada', 404);
  const folderPlaylist = folderRows[0];
  const folderName = safeFileName(folderPlaylist.folder_name);
  if (!folderName || folderName === 'global') {
    throw createLinkError('La carpeta de origen no es válida', 409);
  }

  const [users] = await pool.execute('SELECT id FROM users WHERE id = ? LIMIT 1', [userId]);
  if (!users[0]) throw createLinkError('Usuario no encontrado', 404);

  const songs = parsePlaylistSongs(folderPlaylist.songs);
  const folderPath = path.join(PLAYLIST_DIR, folderName);
  const folderStat = await fs.lstat(folderPath).catch(error => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (!folderStat?.isDirectory()) {
    throw createLinkError('No se encontró la carpeta física de la playlist antigua', 409);
  }

  const [globalRows] = await pool.execute('SELECT * FROM songs');
  const globalSongsBySize = await indexGlobalSongs(globalRows, onProgress);
  const globalSongsById = new Map(
    [...globalSongsBySize.values()].flat().map(({ song }) => [String(song.id), song])
  );
  const globalSongsByFilename = new Map(
    [...globalSongsBySize.values()].flat().map(({ song }) => [song.filename, song])
  );

  const hashCache = new Map();
  onProgress?.({ phase: 'match-songs', processed: 0, total: songs.length });
  let processedSongs = 0;
  const songMatches = await mapConcurrent(songs, 16, async sourceSong => {
    const migratedGlobalSong = sourceSong?.globalSongId
      ? globalSongsById.get(String(sourceSong.globalSongId))
      : null;
    const migratedGlobalSongByFilename = sourceSong?.globalSongId
      ? globalSongsByFilename.get(safeFileName(sourceSong.filename))
      : null;
    const filename = safeFileName(sourceSong?.filename);
    const sourcePath = filename ? path.join(folderPath, filename) : '';
    const globalSong = migratedGlobalSong
      || migratedGlobalSongByFilename
      || (sourcePath ? await findMatchingGlobalSong(sourcePath, sourceSong, globalSongsBySize, hashCache) : null);
    processedSongs += 1;
    onProgress?.({ phase: 'match-songs', processed: processedSongs, total: songs.length });
    return globalSong ? {
      song: toPlaylistSong(globalSong),
      backupMapping: {
        sourceFilename: filename || globalSong.filename,
        globalFilename: globalSong.filename,
      },
    } : {
      missingSong: sourceSong?.title || sourceSong?.filename || 'Canción desconocida',
    };
  });
  const missingSongs = songMatches.filter(match => match?.missingSong).map(match => match.missingSong);
  if (missingSongs.length > 0) {
    throw createLinkError(
      `No se puede vincular todavía: estas canciones no tienen una copia idéntica registrada en global: ${missingSongs.join(', ')}`,
      409
    );
  }

  const mappedSongs = songMatches.map(match => match.song);
  const backupMappings = songMatches.map(match => match.backupMapping);
  await restoreSourceAudioFiles(folderPath, backupMappings, hashCache, onProgress);

  const playlistId = randomUUID();
  let coverUrl;
  let coverPath;
  try {
    onProgress?.({ phase: 'cover', processed: 0, total: 1 });
    coverUrl = await convertFolderCover(folderName, folderPath, playlistId, folderPlaylist.cover_url);
    if (coverUrl) coverPath = path.join(PLAYLIST_COVERS_DIR, `${playlistId}.webp`);
    onProgress?.({ phase: 'cover', processed: 1, total: 1 });

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [racedImports] = await connection.execute(
        'SELECT folder_playlist_id, folder_name, playlist_id, user_id FROM folder_playlist_imports WHERE folder_playlist_id = ? FOR UPDATE',
        [folderPlaylistId]
      );
      if (racedImports[0]) {
        await connection.rollback();
        if (coverPath) {
          await fs.rm(coverPath, { force: true }).catch(error => {
            console.error('[PLAYLIST] No se pudo limpiar una portada temporal:', error.message);
          });
        }
        return finishExistingImport(pool, racedImports[0], userId, onProgress);
      }

      const playlistSongIds = mappedSongs.map(song => String(song.id));
      onProgress?.({ phase: 'save-playlist', processed: 0, total: 1 });
      await connection.execute(
        `INSERT INTO playlists (id, name, songs, cover_color, cover_url, user_id, created_at)
         VALUES (?, ?, ?, '#1DB954', ?, ?, CURRENT_TIMESTAMP)`,
        [playlistId, folderPlaylist.name, JSON.stringify(playlistSongIds), coverUrl, userId]
      );
      await connection.execute(
        `INSERT INTO playlist_access (playlist_id, visibility)
         VALUES (?, ?)
         ON DUPLICATE KEY UPDATE visibility = VALUES(visibility)`,
        [playlistId, visibility]
      );
      await connection.execute(
        `INSERT INTO folder_playlist_imports (folder_playlist_id, folder_name, playlist_id, user_id)
         VALUES (?, ?, ?, ?)`,
        [folderPlaylistId, folderName, playlistId, userId]
      );
      await connection.execute(
        `UPDATE folder_playlists SET source = 'linked', updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [folderPlaylistId]
      );
      await connection.commit();
      onProgress?.({ phase: 'save-playlist', processed: 1, total: 1 });
    } catch (error) {
      await connection.rollback().catch(rollbackError => {
        console.error('[PLAYLIST] No se pudo revertir la vinculación:', rollbackError.message);
      });
      if (coverPath) {
        await fs.rm(coverPath, { force: true }).catch(cleanupError => {
          console.error('[PLAYLIST] No se pudo limpiar una portada temporal:', cleanupError.message);
        });
      }
      if (error.code === 'ER_DUP_ENTRY') {
        const [racedImports] = await pool.execute(
          'SELECT folder_playlist_id, folder_name, playlist_id, user_id FROM folder_playlist_imports WHERE folder_playlist_id = ?',
          [folderPlaylistId]
        );
        if (racedImports[0]) return finishExistingImport(pool, racedImports[0], userId, onProgress);
      }
      throw error;
    } finally {
      connection.release();
    }

    const createdPlaylist = {
      id: playlistId,
      type: 'manual',
      name: folderPlaylist.name,
      coverUrl: coverUrl || null,
      coverColor: '#1DB954',
      songs: mappedSongs.map(song => String(song.id)),
      userId,
      visibility,
    };
    return { playlist: createdPlaylist, sourceFolderPreserved: true, created: true };
  } catch (error) {
    if (coverPath) {
      await fs.rm(coverPath, { force: true }).catch(cleanupError => {
        console.error('[PLAYLIST] No se pudo limpiar una portada temporal:', cleanupError.message);
      });
    }
    throw error;
  }
}
