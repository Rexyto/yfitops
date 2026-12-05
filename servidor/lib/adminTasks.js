import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { getConnection } from './mysql.js';
import { AUDIO_EXTS, CANCIONES_DIR } from './config.js';
import { readData, writeData, readDataPl, readUsers, writeUsers } from './storage.js';
import { processAudioFile, listPortadaFiles, matchCustomCover } from './audio.js';
import { syncPlaylistDir } from './watchers.js';
import { mapConcurrent } from './async.js';
import { indexSongFile } from './songIngestion.js';
import { renameFileExactly } from './songFilename.js';
import { cleanupUnusedSongCovers, coverUrlForCleanup, songCoverUrls } from './coverFiles.js';
import { removeSongPlaylistReferences } from './songPlaylistReferences.js';
import { findOrDownloadCover } from './covers.js';
import {
  deleteWrappedPrecompilations,
  getWrappedReleaseSchedule,
  getWrappedVideoSnapshot,
  saveWrappedPrecompilation,
} from './wrapped.js';
import {
  clearWrappedRenderStatus,
  getWrappedRenderStatus,
  precompileWrappedVideo,
  removeUnusedPrecompiledWrappedVideo,
} from './wrappedRoutes.js';

const TASK_TYPES = new Set(['library-sync', 'folder-playlist-sync', 'artwork-refresh', 'missing-cover-fill', 'wrapped-precompile-all']);
const CONTROLLABLE_TASK_TYPES = new Set(['mp3-rename-import', 'missing-cover-fill']);
let taskQueue = Promise.resolve();
let wrappedTaskQueue = Promise.resolve();
const taskControls = new Map();

function normalizeTask(row) {
  if (!row) return null;
  let details = row.details;
  if (typeof details === 'string') {
    try {
      details = JSON.parse(details);
    } catch (error) {
      console.error(`[ADMIN-TASK] id=${row.id} contains invalid details JSON:`, error.message);
      details = { message: 'Los detalles de esta tarea no están disponibles.' };
    }
  }
  return {
    id: row.id,
    type: row.task_type,
    state: row.state,
    progress: {
      current: Number(row.progress_current) || 0,
      total: Number(row.progress_total) || 0,
    },
    details: details || {},
    createdAt: row.created_at,
    startedAt: row.started_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at,
  };
}

async function updateTask(id, { state, current, total, details, complete = false }) {
  const connection = await getConnection();
  const fields = [];
  const values = [];
  if (state) { fields.push('state = ?'); values.push(state); }
  if (current !== undefined) { fields.push('progress_current = ?'); values.push(current); }
  if (total !== undefined) { fields.push('progress_total = ?'); values.push(total); }
  if (details !== undefined) { fields.push('details = ?'); values.push(JSON.stringify(details)); }
  if (state === 'running') fields.push('started_at = COALESCE(started_at, CURRENT_TIMESTAMP)');
  if (complete) fields.push('completed_at = CURRENT_TIMESTAMP');
  await connection.execute(`UPDATE admin_tasks SET ${fields.join(', ')} WHERE id = ?`, [...values, id]);
}

function getTaskControl(id) {
  let control = taskControls.get(id);
  if (!control) {
    control = {
      pauseRequested: false,
      cancelRequested: false,
      pauseStartedAt: null,
      pausedDurationMs: 0,
      resumeWaiters: [],
    };
    taskControls.set(id, control);
  }
  return control;
}

function settleTaskPause(control) {
  if (control.pauseStartedAt !== null) {
    control.pausedDurationMs += Date.now() - control.pauseStartedAt;
    control.pauseStartedAt = null;
  }
}

function wakePausedTask(control) {
  const waiters = control.resumeWaiters.splice(0);
  waiters.forEach(resolve => resolve());
}

async function waitForTaskControl(id, progress) {
  const control = taskControls.get(id);
  if (!control) return false;
  if (control.cancelRequested) {
    settleTaskPause(control);
    return true;
  }
  if (!control.pauseRequested) return false;

  let resume;
  const resumed = new Promise(resolve => {
    resume = resolve;
    control.resumeWaiters.push(resolve);
  });
  control.pauseStartedAt = Date.now();
  await updateTask(id, {
    ...progress,
    state: 'paused',
    details: {
      ...progress.details,
      pausedAt: new Date(control.pauseStartedAt).toISOString(),
      pausedDurationMs: control.pausedDurationMs,
    },
  });
  if (!control.pauseRequested || control.cancelRequested) wakePausedTask(control);
  await resumed;
  settleTaskPause(control);
  if (control.cancelRequested) return true;
  await updateTask(id, {
    ...progress,
    state: 'running',
    details: { ...progress.details, pausedDurationMs: control.pausedDurationMs },
  });
  return false;
}

function taskControlError(message, status = 409) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function parseSongFilenameMetadata(filename, preferredArtist = '', preferredTitle = '') {
  const name = path.parse(filename).name;
  const separators = [];
  let searchFrom = 0;
  while (true) {
    const separator = name.indexOf(' - ', searchFrom);
    if (separator < 0) break;
    separators.push(separator);
    searchFrom = separator + 3;
  }
  if (!separators.length) return null;
  let separator = separators[0];
  const normalizedArtist = String(preferredArtist || '').trim().toLocaleLowerCase();
  const normalizedTitle = String(preferredTitle || '').trim().toLocaleLowerCase();
  if (!normalizedArtist || ['desconocido', 'unknown'].includes(normalizedArtist)) {
    if (!normalizedTitle) return null;
    const matchingTitleSeparator = separators.find(candidate => (
      name.slice(candidate + 3).trim().toLocaleLowerCase() === normalizedTitle
    ));
    if (matchingTitleSeparator === undefined) return null;
    separator = matchingTitleSeparator;
  } else {
    const matchingArtistSeparator = separators.find(candidate => (
      name.slice(0, candidate).trim().toLocaleLowerCase() === normalizedArtist
    ));
    if (matchingArtistSeparator !== undefined) {
      separator = matchingArtistSeparator;
    } else {
      const lastSeparator = separators[separators.length - 1];
      if (name.slice(lastSeparator + 3).trim().toLocaleLowerCase() === normalizedArtist) {
        separator = lastSeparator;
      }
    }
  }
  if (separator <= 0 || separator + 3 >= name.length) return null;
  const artist = name.slice(0, separator).trim();
  const title = name.slice(separator + 3).trim();
  return artist && title ? { artist, title } : null;
}

async function processLibrarySync(id) {
  const filenames = (await fs.readdir(CANCIONES_DIR))
    .filter(filename => AUDIO_EXTS.includes(path.extname(filename).toLowerCase()));
  const available = new Set(filenames);
  const data = await readData({ throwOnError: true });
  const existing = new Set(data.songs.map(song => song.filename));
  const existingByFilename = new Map(data.songs.map(song => [song.filename, song]));
  const addedSongs = [];
  const updatedSongs = [];
  await updateTask(id, {
    state: 'running',
    total: filenames.length,
    details: { phase: 'reading-library', added: 0, updated: 0, removed: 0 },
  });
  for (let index = 0; index < filenames.length; index += 1) {
    const filename = filenames[index];
    if (!existing.has(filename)) {
      addedSongs.push(await processAudioFile(filename));
    } else {
      const song = existingByFilename.get(filename);
      const metadata = parseSongFilenameMetadata(filename, song?.artist, song?.title);
      if (song && metadata && (song.title !== metadata.title || song.artist !== metadata.artist)) {
        song.title = metadata.title;
        song.artist = metadata.artist;
        updatedSongs.push({
          songId: song.id,
          filename: song.filename,
          url: song.url,
          title: song.title,
          artist: song.artist,
        });
      }
    }
    if ((index + 1) % 10 === 0 || index + 1 === filenames.length) {
      await updateTask(id, {
        current: index + 1,
        total: filenames.length,
        details: {
          phase: 'reading-library',
          added: addedSongs.length,
          updated: updatedSongs.length,
          removed: 0,
        },
      });
    }
  }
  const before = data.songs.length;
  data.songs.push(...addedSongs);
  data.songs = data.songs.filter(song => available.has(song.filename));
  const removed = before + addedSongs.length - data.songs.length;
  await writeData(data);
  await updatePlaylistFilenameReferences(updatedSongs);
  return { added: addedSongs.length, updated: updatedSongs.length, removed, total: data.songs.length };
}

async function processFolderPlaylistSync(id) {
  await updateTask(id, { state: 'running', details: { phase: 'synchronizing-folders' } });
  await syncPlaylistDir({ fetchMissingCovers: false });
  const data = await readDataPl({ throwOnError: true });
  const songCount = data.playlists.reduce((count, playlist) => count + (playlist.songs?.length || 0), 0);
  await updateTask(id, { current: songCount, total: songCount });
  return { playlists: data.playlists.length, songs: songCount };
}

async function processArtworkRefresh(id) {
  const [portadaFiles, data] = await Promise.all([
    listPortadaFiles(),
    readData({ throwOnError: true }),
  ]);
  let updated = 0;
  const total = data.songs.length;
  await updateTask(id, { state: 'running', total, details: { phase: 'matching-artwork', updated: 0 } });
  for (let index = 0; index < total; index += 1) {
    const song = data.songs[index];
    const cover = matchCustomCover(song.filename, portadaFiles);
    if (cover && song.coverUrl !== cover) {
      song.coverUrl = cover;
      updated += 1;
    }
    if ((index + 1) % 25 === 0 || index + 1 === total) {
      await updateTask(id, {
        current: index + 1,
        total,
        details: { phase: 'matching-artwork', updated },
      });
    }
  }
  await writeData(data);
  await syncPlaylistDir({ fetchMissingCovers: false });
  const folders = await readDataPl({ throwOnError: true });
  return {
    librarySongsUpdated: updated,
    folderPlaylistsChecked: folders.playlists.length,
  };
}

async function processMissingCoverFill(id) {
  const pool = await getConnection();
  const [songs] = await pool.execute(
    "SELECT id, title, artist, filename FROM songs WHERE cover_url IS NULL OR TRIM(cover_url) = '' ORDER BY title, id"
  );
  const total = songs.length;
  let processed = 0;
  let updated = 0;
  let noCoverFound = 0;
  let alreadyCovered = 0;
  let failed = 0;
  let rateLimitHits = 0;
  let cancelled = false;
  const errors = [];
  const progressDetails = (phase, song = null, extra = {}) => ({
    phase,
    currentSong: song ? `${song.title || song.filename} — ${song.artist || 'Desconocido'}` : undefined,
    updated,
    noCoverFound,
    alreadyCovered,
    failed,
    rateLimitHits,
    remaining: total - processed,
    errors: errors.slice(-20),
    ...extra,
  });

  await updateTask(id, {
    state: 'running',
    current: 0,
    total,
    details: progressDetails('checking-missing-covers'),
  });

  let index = 0;
  while (index < total) {
    const song = songs[index];
    const details = progressDetails('searching-cover', song);
    if (await waitForTaskControl(id, { current: processed, total, details })) {
      cancelled = true;
      break;
    }

    await updateTask(id, {
      state: 'running',
      current: processed,
      total,
      details,
    });

    try {
      const audioSong = await processAudioFile(song.filename, song.id, { quiet: true });
      const coverUrl = audioSong.coverUrl || await findOrDownloadCover(
        song.filename,
        song.title,
        song.artist || 'Desconocido',
        '',
        { stopOnRateLimit: true, retryNegativeCache: true }
      );
      if (coverUrl) {
        const saved = await saveMissingSongCover(song.id, coverUrl);
        if (saved) updated += 1;
        else {
          alreadyCovered += 1;
          await cleanupUnusedSongCovers(coverUrlForCleanup(coverUrl));
        }
      } else {
        noCoverFound += 1;
      }
    } catch (error) {
      if (error.status === 429 || error.status === 403) {
        rateLimitHits += 1;
        const control = getTaskControl(id);
        control.pauseRequested = true;
        const rateLimitDetails = progressDetails('rate-limited', song, {
          rateLimitProvider: error.provider || 'fuente de portadas',
          rateLimitStatus: error.status,
          retryAfterMs: Number.isFinite(error.retryAfterMs) ? error.retryAfterMs : null,
        });
        if (await waitForTaskControl(id, { current: processed, total, details: rateLimitDetails })) {
          cancelled = true;
          break;
        }
        continue;
      }
      failed += 1;
      errors.push({
        filename: song.filename,
        error: error.message,
      });
      console.error(`[ADMIN-TASK] id=${id} no se pudo completar la portada de "${song.filename}":`, error.message);
    }

    processed += 1;
    index += 1;
    await updateTask(id, {
      current: processed,
      total,
      details: progressDetails(index < total ? 'searching-cover' : 'saving-results', songs[index] || null),
    });
  }

  return {
    updated,
    noCoverFound,
    alreadyCovered,
    failed,
    rateLimitHits,
    cancelled,
    remaining: total - processed,
    errors,
  };
}

async function processBatchUpload(id, filenames) {
  const uniqueFilenames = [...new Set(filenames)];
  const portadaFiles = await listPortadaFiles();
  let uploaded = 0;
  let processed = 0;
  await updateTask(id, {
    state: 'running',
    total: uniqueFilenames.length,
    details: { phase: 'processing-uploads', uploaded, received: filenames.length },
  });
  for (let offset = 0; offset < uniqueFilenames.length; offset += 80) {
    const batch = uniqueFilenames.slice(offset, offset + 80);
    const results = await mapConcurrent(batch, 4, filename => (
      indexSongFile(filename, { quiet: true, portadaFiles })
    ));
    uploaded += results.filter(Boolean).length;
    processed += batch.length;
    await updateTask(id, {
      current: processed,
      total: uniqueFilenames.length,
      details: { phase: 'processing-uploads', uploaded, received: filenames.length },
    });
  }
  return { uploaded, received: filenames.length };
}

async function writePlaylistSongReferences(connection, changes) {
  if (!changes.length) return;
  const updatesBySongId = new Map(changes.map(change => [String(change.songId), change]));
  for (const { table, hasUpdatedAt } of [
    { table: 'playlists', hasUpdatedAt: false },
    { table: 'folder_playlists', hasUpdatedAt: true },
  ]) {
    const [rows] = await connection.execute(`SELECT id, songs FROM ${table}`);
    for (const row of rows) {
      const storedSongs = typeof row.songs === 'string' ? JSON.parse(row.songs || '[]') : row.songs;
      if (!Array.isArray(storedSongs)) {
        throw new Error(`La lista de canciones de ${table} ${row.id} no es válida.`);
      }
      let changed = false;
      const nextSongs = storedSongs.map(item => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
        const songId = item.id ?? item.globalSongId;
        const update = updatesBySongId.get(String(songId));
        if (!update) return item;
        changed = true;
        return {
          ...item,
          ...(update.filename !== undefined ? { filename: update.filename } : {}),
          ...(update.url !== undefined ? { url: update.url } : {}),
          ...(update.title !== undefined ? { title: update.title } : {}),
          ...(update.artist !== undefined ? { artist: update.artist } : {}),
          ...(update.genre !== undefined ? { genre: update.genre } : {}),
          ...(update.coverUrl !== undefined ? { coverUrl: update.coverUrl } : {}),
        };
      });
      if (changed) {
        await connection.execute(
          `UPDATE ${table} SET songs = ?${hasUpdatedAt ? ', updated_at = CURRENT_TIMESTAMP' : ''} WHERE id = ?`,
          [JSON.stringify(nextSongs), row.id]
        );
      }
    }
  }
}

async function saveMissingSongCover(songId, coverUrl) {
  const pool = await getConnection();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [result] = await connection.execute(
      "UPDATE songs SET cover_url = ? WHERE id = ? AND (cover_url IS NULL OR TRIM(cover_url) = '')",
      [coverUrl, songId]
    );
    const updated = result.affectedRows > 0;
    if (updated) await writePlaylistSongReferences(connection, [{ songId, coverUrl }]);
    await connection.commit();
    return updated;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function updatePlaylistFilenameReferences(changes) {
  if (!changes.length) return;
  const pool = await getConnection();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await writePlaylistSongReferences(connection, changes);
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

function normalizeGenre(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

async function renameSongFileAndDatabase(change) {
  const pool = await getConnection();
  const connection = await pool.getConnection();
  const metadata = parseSongFilenameMetadata(change.nuevo);
  let destinationPath;
  let sourcePath;
  let songId;
  let title;
  let artist;
  let fileRenamed = false;
  let alreadyRenamed = false;
  try {
    await connection.beginTransaction();
    const [songs] = await connection.execute(
      'SELECT id, title, artist, genre FROM songs WHERE BINARY filename = BINARY ? LIMIT 2 FOR UPDATE',
      [change.original]
    );
    let song = songs[0];
    if (songs.length > 1) {
      throw new Error('Hay más de una canción con ese nombre en la base de datos.');
    }
    if (songs.length === 0) {
      const [destinationSongs] = await connection.execute(
        'SELECT id, title, artist, genre FROM songs WHERE BINARY filename = BINARY ? LIMIT 2 FOR UPDATE',
        [change.nuevo]
      );
      if (destinationSongs.length !== 1) {
        throw new Error(destinationSongs.length
          ? 'Hay más de una canción con el nombre de destino en la base de datos.'
          : 'No existe una canción con ese nombre ni con el nombre de destino en la base de datos.');
      }
      song = destinationSongs[0];
      alreadyRenamed = true;
    }
    songId = song.id;
    title = metadata?.title || song.title;
    artist = metadata?.artist || song.artist;
    const genre = change.genre !== undefined ? change.genre : (song.genre || '');
    if (change.expectedGenre !== undefined
      && normalizeGenre(song.genre) !== normalizeGenre(change.expectedGenre)
      && normalizeGenre(song.genre) !== normalizeGenre(genre)) {
      throw new Error(`El género de "${change.original}" ya no coincide con el indicado en el CSV.`);
    }
    sourcePath = path.join(CANCIONES_DIR, change.original);
    destinationPath = path.join(CANCIONES_DIR, change.nuevo);
    if (alreadyRenamed) {
      try {
        await fs.stat(sourcePath);
        throw new Error(`Existen físicamente tanto "${change.original}" como "${change.nuevo}"; no se puede asumir que el renombrado ya se completó.`);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      try {
        const destinationInfo = await fs.stat(destinationPath);
        if (!destinationInfo.isFile()) throw new Error(`La ruta de "${change.nuevo}" no es un archivo normal.`);
      } catch (error) {
        if (error.code === 'ENOENT') {
          throw new Error(`La canción ya figura con el nombre de destino en la base de datos, pero no existe el archivo físico "${change.nuevo}".`);
        }
        throw error;
      }
    } else {
      try {
        const sourceInfo = await fs.stat(sourcePath);
        if (!sourceInfo.isFile()) throw new Error(`La ruta de "${change.original}" no es un archivo normal.`);
      } catch (error) {
        if (error.code === 'ENOENT') {
          throw new Error(`No existe el archivo físico "${change.original}" para renombrarlo.`);
        }
        throw error;
      }
      try {
        await renameFileExactly(sourcePath, destinationPath);
      } catch (error) {
        if (error.code === 'EEXIST') throw new Error(`Ya existe el archivo de destino "${change.nuevo}".`);
        throw error;
      }
      fileRenamed = true;
    }
    const url = `/canciones/${encodeURIComponent(change.nuevo)}`;
    const [result] = await connection.execute(
      'UPDATE songs SET filename = ?, url = ?, title = ?, artist = ?, genre = ? WHERE id = ?',
      [change.nuevo, url, title, artist, genre, songId]
    );
    if (result.affectedRows !== 1 && !(alreadyRenamed && result.affectedRows === 0)) {
      throw new Error('No se pudo actualizar la canción en la base de datos.');
    }
    await connection.commit();
    return {
      songId,
      original: change.original,
      filename: change.nuevo,
      url,
      title,
      artist,
      genre,
      alreadyRenamed,
      genreChanged: normalizeGenre(song.genre) !== normalizeGenre(genre),
    };
  } catch (error) {
    try {
      await connection.rollback();
    } catch (rollbackError) {
      console.error('[ADMIN-TASK] No se pudo revertir la transacción de renombrado:', rollbackError.message);
    }
    if (fileRenamed) {
      try {
        await renameFileExactly(destinationPath, sourcePath);
      } catch (restoreError) {
        console.error('[ADMIN-TASK] No se pudo restaurar el nombre físico original:', restoreError.message);
        throw new Error(`Falló la actualización de la base de datos y no se pudo restaurar "${change.original}".`);
      }
    }
    throw error;
  } finally {
    connection.release();
  }
}

async function updateSongGenre(change) {
  const pool = await getConnection();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [songs] = await connection.execute(
      'SELECT id, genre FROM songs WHERE BINARY filename = BINARY ? LIMIT 2 FOR UPDATE',
      [change.filename]
    );
    if (songs.length !== 1) {
      throw new Error(songs.length
        ? `Hay más de una canción con el nombre "${change.filename}" en la base de datos.`
        : `No existe una canción con el nombre "${change.filename}" en la base de datos.`);
    }
    const song = songs[0];
    const currentGenre = song.genre || '';
    const alreadyUpdated = normalizeGenre(currentGenre) === normalizeGenre(change.genre);
    if (change.expectedGenre !== undefined
      && normalizeGenre(currentGenre) !== normalizeGenre(change.expectedGenre)
      && !alreadyUpdated) {
      throw new Error(`El género de "${change.filename}" ya no coincide con el indicado en el CSV.`);
    }
    if (!alreadyUpdated) {
      await connection.execute('UPDATE songs SET genre = ? WHERE id = ?', [change.genre, song.id]);
      await writePlaylistSongReferences(connection, [{ songId: song.id, genre: change.genre }]);
    }
    await connection.commit();
    return { songId: song.id, filename: change.filename, genre: change.genre, alreadyUpdated };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function normalizeSongGenreAlias(change) {
  const pool = await getConnection();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [songs] = await connection.execute(
      "SELECT id, genre FROM songs WHERE genre IS NOT NULL AND genre <> '' FOR UPDATE"
    );
    const updates = [];
    for (const song of songs) {
      const genres = String(song.genre).split(/[,;|]/).map(value => value.trim()).filter(Boolean);
      let replaced = false;
      const normalizedGenres = [];
      const seen = new Set();
      for (const currentGenre of genres) {
        const nextGenre = normalizeGenre(currentGenre) === normalizeGenre(change.oldGenre)
          ? change.genre
          : currentGenre;
        if (nextGenre !== currentGenre) replaced = true;
        const key = normalizeGenre(nextGenre);
        if (seen.has(key)) {
          replaced = true;
          continue;
        }
        seen.add(key);
        normalizedGenres.push(nextGenre);
      }
      const genre = normalizedGenres.join(', ');
      if (replaced && genre !== song.genre) updates.push({ songId: song.id, genre });
    }

    for (const update of updates) {
      await connection.execute('UPDATE songs SET genre = ? WHERE id = ?', [update.genre, update.songId]);
    }
    if (updates.length) await writePlaylistSongReferences(connection, updates);
    await connection.commit();
    return { updatedSongCount: updates.length };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function deleteSongFileAndDatabase(filename) {
  const pool = await getConnection();
  const connection = await pool.getConnection();
  let song;
  const filePath = path.join(CANCIONES_DIR, filename);
  try {
    await connection.beginTransaction();
    let fileInfo;
    try {
      fileInfo = await fs.stat(filePath);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    const [songs] = await connection.execute(
      'SELECT id, title, cover_url FROM songs WHERE BINARY filename = BINARY ? LIMIT 2 FOR UPDATE',
      [filename]
    );
    if (songs.length === 0 && !fileInfo) {
      await connection.commit();
      return { warnings: [], coverUrls: [], alreadyDeleted: true };
    }
    if (!fileInfo) throw new Error(`No existe el archivo físico que se debe eliminar: "${filename}".`);
    if (!fileInfo.isFile()) throw new Error(`La ruta de "${filename}" no es un archivo normal.`);
    if (songs.length !== 1) {
      throw new Error(songs.length
        ? 'Hay más de una canción con ese nombre en la base de datos; no se eliminó ninguna.'
        : 'No hay ninguna canción de la biblioteca que coincida con ese nombre; no se eliminó ningún archivo.');
    }
    song = songs[0];

    await removeSongPlaylistReferences(connection, song.id);
    const [result] = await connection.execute('DELETE FROM songs WHERE id = ?', [song.id]);
    if (result.affectedRows !== 1) throw new Error('No se pudo eliminar la canción de la base de datos.');
    await connection.commit();
  } catch (error) {
    try {
      await connection.rollback();
    } catch (rollbackError) {
      console.error('[ADMIN-TASK] No se pudo revertir la transacción de eliminación:', rollbackError.message);
    }
    throw error;
  } finally {
    connection.release();
  }

  const cleanupErrors = [];
  try {
    const users = await readUsers();
    let usersChanged = false;
    for (const user of users) {
      const favorites = (user.favorites || []).filter(id => String(id) !== String(song.id));
      const userSongs = (user.songs || []).filter(id => String(id) !== String(song.id));
      if (favorites.length !== (user.favorites || []).length || userSongs.length !== (user.songs || []).length) {
        user.favorites = favorites;
        user.songs = userSongs;
        usersChanged = true;
      }
    }
    if (usersChanged) await writeUsers(users);
  } catch (error) {
    cleanupErrors.push(`No se pudieron actualizar favoritos/asociaciones: ${error.message}`);
  }
  try {
    await fs.unlink(filePath);
  } catch (error) {
    if (error.code !== 'ENOENT') cleanupErrors.push(`No se pudo eliminar el archivo físico: ${error.message}`);
  }
  return {
    warnings: cleanupErrors,
    alreadyDeleted: false,
    coverUrls: [
      ...songCoverUrls(String(song.id)),
      ...coverUrlForCleanup(song.cover_url),
    ],
  };
}

async function processMp3RenameImport(id, importData) {
  const { renames, deletions } = importData;
  const genreUpdates = importData.genreUpdates || [];
  const genreMappings = importData.genreMappings || [];
  const total = renames.length + genreUpdates.length + genreMappings.length + deletions.length;
  const completedChanges = [];
  const coverUrlsToClean = [];
  const errors = [];
  let deleted = 0;
  let alreadyDeleted = 0;
  let renamed = 0;
  let alreadyRenamed = 0;
  let genreUpdated = 0;
  let genreMappingsProcessed = 0;
  let alreadyGenre = 0;
  let protectedSongs = 0;
  let failed = 0;
  await updateTask(id, {
    state: 'running',
    total,
    details: {
      phase: renames.length
        ? 'renaming-mp3-files'
        : genreUpdates.length
          ? 'updating-song-genres'
          : genreMappings.length
            ? 'normalizing-song-genres'
          : 'deleting-duplicates',
      deleted,
      alreadyDeleted,
      renamed,
      alreadyRenamed,
      genreUpdated,
      genreMappingsProcessed: 0,
      alreadyGenre,
      protectedSongs,
      failed,
      remaining: total,
    },
  });

  let processed = 0;
  let cancelled = false;
  const progressDetails = (phase, currentItem = {}) => ({
    phase,
    ...currentItem,
    deleted,
    alreadyDeleted,
    renamed,
    alreadyRenamed,
    genreUpdated,
    genreMappingsProcessed,
    alreadyGenre,
    protectedSongs,
    failed,
    remaining: total - processed,
    pausedDurationMs: taskControls.get(id)?.pausedDurationMs || 0,
    errors: errors.slice(-20),
  });
  const recordProgress = async (phase, currentItem = {}) => {
    await updateTask(id, {
      current: processed,
      total,
      details: progressDetails(phase, currentItem),
    });
  };
  const checkpoint = async (phase, currentItem = {}) => waitForTaskControl(id, {
    current: processed,
    total,
    details: progressDetails(phase, currentItem),
  });

  for (const change of renames) {
    const currentItem = { currentOriginal: change.original, currentNuevo: change.nuevo };
    if (await checkpoint('renaming-mp3-files', currentItem)) {
      cancelled = true;
      break;
    }
    try {
      const completedChange = await renameSongFileAndDatabase(change);
      completedChanges.push(completedChange);
      if (completedChange.alreadyRenamed) alreadyRenamed += 1;
      else renamed += 1;
      if (completedChange.genreChanged) genreUpdated += 1;
    } catch (error) {
      failed += 1;
      errors.push({
        action: 'renombrar',
        original: change.original,
        nuevo: change.nuevo,
        error: error.message,
      });
      console.error(`[ADMIN-TASK] id=${id} no se pudo renombrar "${change.original}":`, error.message);
    }
    processed += 1;
    if (processed % 10 === 0 || processed === total) {
      await recordProgress('renaming-mp3-files', currentItem);
    }
    if (await checkpoint('renaming-mp3-files', currentItem)) {
      cancelled = true;
      break;
    }
  }

  for (const change of cancelled ? [] : genreUpdates) {
    const currentItem = { currentOriginal: change.filename };
    if (await checkpoint('updating-song-genres', currentItem)) {
      cancelled = true;
      break;
    }
    try {
      const result = await updateSongGenre(change);
      if (result.alreadyUpdated) alreadyGenre += 1;
      else genreUpdated += 1;
    } catch (error) {
      failed += 1;
      errors.push({
        action: 'actualizar-género',
        filename: change.filename,
        error: error.message,
      });
      console.error(`[ADMIN-TASK] id=${id} no se pudo actualizar el género de "${change.filename}":`, error.message);
    }
    processed += 1;
    if (processed % 10 === 0 || processed === total) {
      await recordProgress('updating-song-genres', currentItem);
    }
    if (await checkpoint('updating-song-genres', currentItem)) {
      cancelled = true;
      break;
    }
  }

  for (const change of cancelled ? [] : genreMappings) {
    const currentItem = { currentGenre: change.oldGenre, targetGenre: change.genre };
    if (await checkpoint('normalizing-song-genres', currentItem)) {
      cancelled = true;
      break;
    }
    try {
      const result = await normalizeSongGenreAlias(change);
      genreUpdated += result.updatedSongCount;
      genreMappingsProcessed += 1;
    } catch (error) {
      failed += 1;
      errors.push({
        action: 'normalizar-género',
        genre: change.oldGenre,
        error: error.message,
      });
      console.error(`[ADMIN-TASK] id=${id} no se pudo normalizar "${change.oldGenre}":`, error.message);
    }
    processed += 1;
    if (processed % 10 === 0 || processed === total) {
      await recordProgress('normalizing-song-genres', currentItem);
    }
    if (await checkpoint('normalizing-song-genres', currentItem)) {
      cancelled = true;
      break;
    }
  }

  const protectedNames = new Map();
  for (const change of renames) {
    protectedNames.set(change.original.toLowerCase(), change);
    protectedNames.set(change.nuevo.toLowerCase(), change);
  }
  if (!cancelled && deletions.length) {
    await recordProgress('deleting-duplicates');
    if (await checkpoint('deleting-duplicates')) cancelled = true;
  }

  for (const filename of cancelled ? [] : deletions) {
    if (await checkpoint('deleting-duplicates', { currentFile: filename })) {
      cancelled = true;
      break;
    }
    const renamedSong = protectedNames.get(filename.toLowerCase());
    if (renamedSong) {
      protectedSongs += 1;
      failed += 1;
      errors.push({
        action: 'preservado',
        filename,
        error: `No se eliminó porque también aparece en la fila de renombrado "${renamedSong.original}" → "${renamedSong.nuevo}".`,
      });
      processed += 1;
      if (processed % 10 === 0 || processed === total) {
        await recordProgress('deleting-duplicates', { currentFile: filename });
      }
      if (await checkpoint('deleting-duplicates', { currentFile: filename })) {
        cancelled = true;
        break;
      }
      continue;
    }

    try {
      const { warnings, coverUrls, alreadyDeleted: wasAlreadyDeleted } = await deleteSongFileAndDatabase(filename);
      if (wasAlreadyDeleted) alreadyDeleted += 1;
      else deleted += 1;
      coverUrlsToClean.push(...coverUrls);
      for (const warning of warnings) {
        failed += 1;
        errors.push({ action: 'limpiar', filename, error: warning });
      }
    } catch (error) {
      failed += 1;
      errors.push({ action: 'eliminar', filename, error: error.message });
      console.error(`[ADMIN-TASK] id=${id} no se pudo eliminar "${filename}":`, error.message);
    }
    processed += 1;
    if (processed % 10 === 0 || processed === total) {
      await recordProgress('deleting-duplicates', { currentFile: filename });
    }
    if (await checkpoint('deleting-duplicates', { currentFile: filename })) {
      cancelled = true;
      break;
    }
  }

  if (!cancelled && deletions.length && processed % 10 !== 0 && processed !== total) {
    await recordProgress('deleting-duplicates', { currentFile: deletions[deletions.length - 1] });
  }
  if (coverUrlsToClean.length) {
    try {
      const coversCleaned = await cleanupUnusedSongCovers(coverUrlsToClean);
      if (!coversCleaned) {
        failed += 1;
        errors.push({
          action: 'limpiar-portadas',
          files: coverUrlsToClean,
          error: 'No se pudo verificar o eliminar con seguridad las portadas; se conservaron.',
        });
      }
    } catch (error) {
      failed += 1;
      errors.push({
        action: 'limpiar-portadas',
        files: coverUrlsToClean,
        error: error.message,
      });
      console.error(`[ADMIN-TASK] id=${id} no se pudieron limpiar las portadas:`, error.message);
    }
  }

  if (await checkpoint(cancelled ? 'updating-playlist-references' : 'cleaning-up-import')) {
    cancelled = true;
  }

  let referenceError = null;
  try {
    await updateTask(id, {
      current: processed,
      total,
      details: {
        phase: 'updating-playlist-references',
        deleted,
        alreadyDeleted,
        renamed,
        alreadyRenamed,
        genreUpdated,
        genreMappingsProcessed,
        alreadyGenre,
        protectedSongs,
        failed,
        remaining: total - processed,
        pausedDurationMs: taskControls.get(id)?.pausedDurationMs || 0,
        errors: errors.slice(-20),
      },
    });
    await updatePlaylistFilenameReferences(completedChanges);
  } catch (error) {
    referenceError = error.message;
    failed += 1;
    errors.push({ scope: 'playlist-references', error: error.message });
    console.error(`[ADMIN-TASK] id=${id} no se pudieron actualizar las referencias de playlists:`, error.message);
  }

  cancelled = cancelled || Boolean(taskControls.get(id)?.cancelRequested);
  return {
    deleted,
    alreadyDeleted,
    renamed,
    alreadyRenamed,
    genreUpdated,
    genreMappingsProcessed,
    alreadyGenre,
    protectedSongs,
    failed,
    referenceError,
    errors,
    cancelled,
    remaining: total - processed,
    pausedDurationMs: taskControls.get(id)?.pausedDurationMs || 0,
  };
}

async function processWrappedPrecompileAll(id, { year, trigger }) {
  const schedule = await getWrappedReleaseSchedule(year);
  if (!schedule.releaseAt) throw new Error(`Programa primero la fecha de publicación de Wrapped ${year}.`);
  if (schedule.expired || Date.parse(schedule.expiresAt) <= Date.now()) {
    throw new Error(`Wrapped ${year} ya ha caducado.`);
  }

  const connection = await getConnection();
  const [users] = await connection.execute(
    `SELECT candidates.user_id AS id, users.username
     FROM (
       SELECT user_id FROM user_yearly_listening_stats
       WHERE year = ? AND (total_listening_seconds > 0 OR total_songs_played > 0)
       UNION
       SELECT user_id FROM user_yearly_song_plays WHERE year = ? AND play_count > 0
       UNION
       SELECT user_id FROM wrapped_recaps
       WHERE year = ?
         AND (
           CAST(JSON_UNQUOTE(JSON_EXTRACT(snapshot_json, '$.totalListeningSeconds')) AS UNSIGNED) > 0
           OR CAST(JSON_UNQUOTE(JSON_EXTRACT(snapshot_json, '$.totalSongsPlayed')) AS UNSIGNED) > 0
           OR CAST(JSON_UNQUOTE(JSON_EXTRACT(snapshot_json, '$.songRanking[0].playCount')) AS UNSIGNED) > 0
         )
     ) AS candidates
     INNER JOIN users ON users.id = candidates.user_id
     ORDER BY users.username ASC`,
    [year, year, year]
  );
  const total = users.length;
  const taskStartedAt = Date.now();
  let processed = 0;
  let generated = 0;
  let reused = 0;
  let skipped = 0;
  let failed = 0;
  const errors = [];

  console.info(`[WRAPPED] Precompilación ${year} iniciada (${trigger}): ${total} cuenta(s) con actividad anual.`);
  await updateTask(id, {
    state: 'running',
    current: 0,
    total,
    details: {
      year,
      trigger,
      phase: 'preparing',
      message: total ? `Preparando ${total} cuentas.` : 'No hay cuentas con datos para este año.',
      generated,
      reused,
      skipped,
      failed,
      errors,
    },
  });

  for (const user of users) {
    const accountIndex = processed + 1;
    const accountStartedAt = Date.now();
    const persistProgress = async (phase, message, renderStatus = null) => {
      const details = {
        year,
        trigger,
        phase,
        message,
        currentUsername: user.username,
        currentAccountIndex: accountIndex,
        currentAccountTotal: total,
        currentAccountElapsedSeconds: Math.floor((Date.now() - accountStartedAt) / 1000),
        currentRenderPhase: renderStatus?.phase || null,
        currentRenderProgress: renderStatus?.progress || 0,
        generated,
        reused,
        skipped,
        failed,
        errors,
      };
      try {
        await updateTask(id, { current: processed, total, details });
      } catch (error) {
        console.error(`[WRAPPED] No se pudo guardar el progreso de ${year} para ${user.username}:`, error.message);
      }
    };

    try {
      console.info(`[WRAPPED] ${year} ${accountIndex}/${total} (${user.username}): recopilando datos.`);
      await persistProgress('collecting', `Recopilando los datos anuales de ${user.username}.`);
      const snapshot = await getWrappedVideoSnapshot(user.id, year);
      if (!snapshot) {
        skipped += 1;
        console.info(`[WRAPPED] ${year} ${accountIndex}/${total} (${user.username}): omitida, sin actividad anual.`);
      } else {
        const accessKey = `precompile:${id}:${user.id}`;
        let renderOutcome = null;
        console.info(`[WRAPPED] ${year} ${accountIndex}/${total} (${user.username}): iniciando render.`);
        await persistProgress('rendering', `Iniciando el render de ${user.username}.`, { phase: 'queued', progress: 0 });
        const renderPromise = precompileWrappedVideo(snapshot, schedule.expiresAt, accessKey).then(
          result => ({ result }),
          error => ({ error }),
        );
        renderPromise.then(outcome => { renderOutcome = outcome; });

        let lastLoggedPhase = '';
        let lastLoggedProgress = -1;
        let lastLoggedAt = Date.now();
        try {
          while (!renderOutcome) {
            await new Promise(resolve => setTimeout(resolve, 1000));
            if (renderOutcome) break;
            const renderStatus = getWrappedRenderStatus(accessKey);
            await persistProgress(
              renderStatus.phase === 'ready' ? 'saving' : 'rendering',
              `${user.username}: ${renderStatus.phase} (${renderStatus.progress}%).`,
              renderStatus,
            );
            const now = Date.now();
            if (
              renderStatus.phase !== lastLoggedPhase
              || renderStatus.progress >= lastLoggedProgress + 5
              || now - lastLoggedAt >= 10_000
            ) {
              const elapsedSeconds = Math.floor((now - accountStartedAt) / 1000);
              console.info(`[WRAPPED] ${year} ${accountIndex}/${total} (${user.username}): ${renderStatus.phase} ${renderStatus.progress}% · ${elapsedSeconds}s.`);
              lastLoggedPhase = renderStatus.phase;
              lastLoggedProgress = renderStatus.progress;
              lastLoggedAt = now;
            }
          }
        } finally {
          clearWrappedRenderStatus(accessKey);
        }
        if (renderOutcome.error) throw renderOutcome.error;
        const result = renderOutcome.result;
        await persistProgress('saving', `Guardando el vídeo y el resumen de ${user.username}.`, { phase: 'ready', progress: 100 });
        const previousFilename = await saveWrappedPrecompilation(user.id, year, snapshot, result.videoFilename, schedule.expiresAt);
        if (previousFilename && previousFilename !== result.videoFilename) {
          await removeUnusedPrecompiledWrappedVideo(previousFilename);
        }
        if (result.cached) reused += 1;
        else generated += 1;
        console.info(`[WRAPPED] ${year} ${accountIndex}/${total} (${user.username}): ${result.cached ? 'reutilizado' : 'generado'} ${result.videoFilename}.`);
      }
    } catch (error) {
      failed += 1;
      if (errors.length < 20) errors.push({ username: user.username, error: error.message });
      console.error(`[WRAPPED] No se pudo precompilar ${year} para ${user.username}:`, error.message);
    }

    processed += 1;
    const current = processed;
    const details = {
      year,
      trigger,
      phase: 'account-complete',
      currentUsername: user.username,
      currentAccountIndex: current,
      currentAccountTotal: total,
      currentAccountElapsedSeconds: Math.floor((Date.now() - accountStartedAt) / 1000),
      currentRenderPhase: null,
      currentRenderProgress: 0,
      message: `Procesadas ${current} de ${total} cuentas; última: ${user.username}.`,
      generated,
      reused,
      skipped,
      failed,
      errors,
    };
    await updateTask(id, { current, total, details });
  }

  console.info(`[WRAPPED] ${year}: limpiando precompilaciones obsoletas.`);
  await updateTask(id, {
    current: processed,
    total,
    details: {
      year,
      trigger,
      phase: 'cleaning',
      message: `Limpiando precompilaciones obsoletas de ${year}.`,
      generated,
      reused,
      skipped,
      failed,
      errors,
    },
  });
  const stalePrecompilations = await deleteWrappedPrecompilations(year, users.map(user => user.id));
  for (const precompilation of stalePrecompilations) {
    try {
      await removeUnusedPrecompiledWrappedVideo(precompilation.video_filename);
    } catch (error) {
      failed += 1;
      if (errors.length < 20) errors.push({ username: precompilation.user_id, error: error.message });
      console.error(`[WRAPPED] No se pudo limpiar el MP4 antiguo de ${year}:`, error.message);
    }
  }

  const elapsedSeconds = Math.floor((Date.now() - taskStartedAt) / 1000);
  const message = failed
    ? `Precompilación de Wrapped ${year} terminada con ${failed} errores.`
    : `Precompilación de Wrapped ${year} completada.`;
  console.info(`[WRAPPED] ${message} ${processed}/${total} cuentas · ${generated} generados · ${reused} reutilizados · ${skipped} omitidos · ${elapsedSeconds}s.`);
  return {
    year,
    trigger,
    total,
    processed,
    generated,
    reused,
    skipped,
    failed,
    errors,
    elapsedSeconds,
    message,
  };
}

async function executeTask(id, type, payload = []) {
  try {
    let result;
    if (type === 'library-sync') result = await processLibrarySync(id);
    else if (type === 'folder-playlist-sync') result = await processFolderPlaylistSync(id);
    else if (type === 'artwork-refresh') result = await processArtworkRefresh(id);
    else if (type === 'missing-cover-fill') result = await processMissingCoverFill(id);
    else if (type === 'wrapped-precompile-all') result = await processWrappedPrecompileAll(id, payload);
    else if (type === 'batch-upload') result = await processBatchUpload(id, payload);
    else result = await processMp3RenameImport(id, payload);
    await updateTask(id, {
      state: result.cancelled ? 'cancelled' : result.failed ? 'failed' : 'completed',
      details: {
        ...result,
        message: result.cancelled
          ? 'Tarea detenida. Los cambios ya aplicados se conservaron.'
          : result.failed
              ? result.message || 'El proceso terminó con errores. Revisa los detalles antes de volver a intentarlo.'
              : result.message || 'Tarea completada.',
      },
      complete: true,
    });
  } catch (error) {
    console.error(`[ADMIN-TASK] id=${id} type=${type} failed:`, error);
    const details = type === 'wrapped-precompile-all'
      ? { year: payload.year, trigger: payload.trigger, message: 'No se pudo completar la precompilación.', error: error.message }
      : { message: 'No se pudo completar la tarea. Revisa los registros del servidor.', error: error.message };
    await updateTask(id, {
      state: 'failed',
      details,
      complete: true,
    });
  } finally {
    if (CONTROLLABLE_TASK_TYPES.has(type)) {
      const control = taskControls.get(id);
      if (control) wakePausedTask(control);
      taskControls.delete(id);
    }
  }
}

function enqueueTask(id, type, payload = []) {
  setImmediate(() => {
    if (type === 'wrapped-precompile-all') {
      wrappedTaskQueue = wrappedTaskQueue.then(() => executeTask(id, type, payload)).catch(() => {
        console.error(`[ADMIN-TASK] id=${id} could not persist its final state`);
      });
    } else {
      taskQueue = taskQueue.then(() => executeTask(id, type, payload)).catch(() => {
        console.error(`[ADMIN-TASK] id=${id} could not persist its final state`);
      });
    }
  });
}

export async function startAdminTask(type, options = {}) {
  if (!TASK_TYPES.has(type)) return null;
  let payload = [];
  let initialDetails = { message: 'Tarea en cola.' };
  if (type === 'wrapped-precompile-all') {
    const year = Number(options.year);
    if (!Number.isInteger(year) || year < 2000 || year > 2100) return null;
    const trigger = options.trigger === 'scheduled' ? 'scheduled' : 'manual';
    payload = { year, trigger };
    initialDetails = { ...initialDetails, year, trigger };
  }

  const id = crypto.randomUUID();
  const connection = await getConnection();
  if (type === 'wrapped-precompile-all') {
    const [existingRows] = await connection.execute(
      `SELECT id, state, details FROM admin_tasks
       WHERE task_type = ? AND JSON_UNQUOTE(JSON_EXTRACT(details, '$.year')) = ?
       ORDER BY created_at DESC LIMIT 10`,
      [type, String(payload.year)]
    );
    for (const row of existingRows) {
      let details = row.details;
      if (typeof details === 'string') {
        try {
          details = JSON.parse(details);
        } catch {
          details = {};
        }
      }
      if (Number(details?.year) !== payload.year) continue;
      const state = String(row.state).toLowerCase();
      const isTerminal = ['completed', 'failed', 'cancelled', 'canceled'].includes(state);
      if (payload.trigger === 'scheduled' && (!isTerminal || details?.trigger === 'scheduled')) return null;
      if (!isTerminal) {
        return getAdminTask(row.id);
      }
    }
  }
  await connection.execute(
    'INSERT INTO admin_tasks (id, task_type, state, details) VALUES (?, ?, ?, ?)',
    [id, type, 'queued', JSON.stringify(initialDetails)]
  );
  if (type === 'missing-cover-fill') getTaskControl(id);
  enqueueTask(id, type, payload);
  return getAdminTask(id);
}

export async function startBatchUploadTask(files) {
  if (!Array.isArray(files) || files.length < 1 || files.length > 20) return null;
  const id = crypto.randomUUID();
  const filenames = files.map(file => file.filename);
  const connection = await getConnection();
  await connection.execute(
    'INSERT INTO admin_tasks (id, task_type, state, progress_total, details) VALUES (?, ?, ?, ?, ?)',
    [id, 'batch-upload', 'queued', filenames.length, JSON.stringify({ message: 'Tarea en cola.' })]
  );
  enqueueTask(id, 'batch-upload', filenames);
  return getAdminTask(id);
}

export async function startMp3RenameImportTask(importData) {
  if (!importData || !Array.isArray(importData.renames) || !Array.isArray(importData.deletions)
    || !Array.isArray(importData.genreUpdates) || !Array.isArray(importData.genreMappings)) return null;
  const total = importData.renames.length + importData.genreUpdates.length
    + importData.genreMappings.length + importData.deletions.length;
  if (total < 1 || total > 10000) return null;
  const id = crypto.randomUUID();
  const connection = await getConnection();
  await connection.execute(
    'INSERT INTO admin_tasks (id, task_type, state, progress_total, details) VALUES (?, ?, ?, ?, ?)',
    [id, 'mp3-rename-import', 'queued', total, JSON.stringify({
      message: 'CSV validado. Tarea en cola.',
      renames: importData.renames.length,
      genreUpdates: importData.genreUpdates.length,
      genreMappings: importData.genreMappings.length,
      deletions: importData.deletions.length,
    })]
  );
  getTaskControl(id);
  enqueueTask(id, 'mp3-rename-import', importData);
  return getAdminTask(id);
}

export async function getAdminTask(id) {
  const connection = await getConnection();
  const [rows] = await connection.execute('SELECT * FROM admin_tasks WHERE id = ? LIMIT 1', [id]);
  return normalizeTask(rows[0]);
}

export async function controlAdminTask(id, action) {
  const task = await getAdminTask(id);
  if (!task) return null;
  if (!CONTROLLABLE_TASK_TYPES.has(task.type)) {
    throw taskControlError('Esta tarea no admite controles de pausa.', 400);
  }
  if (!['pause', 'resume', 'stop'].includes(action)) {
    throw taskControlError('Acción no válida. Usa pause, resume o stop.', 400);
  }
  if (['completed', 'failed', 'cancelled', 'canceled'].includes(task.state)) {
    throw taskControlError('La tarea ya ha terminado.', 409);
  }

  let control = taskControls.get(id);
  if (!control && task.state === 'queued') control = getTaskControl(id);
  if (!control) throw taskControlError('No hay una tarea activa que se pueda controlar.', 409);

  if (action === 'pause') {
    if (['paused', 'pausing'].includes(task.state) && control.pauseRequested) return task;
    if (!['queued', 'running', 'paused', 'pausing'].includes(task.state)) {
      throw taskControlError('La tarea no se puede pausar en su estado actual.', 409);
    }
    control.pauseRequested = true;
    await updateTask(id, { state: 'pausing' });
  } else if (action === 'resume') {
    if (!['paused', 'pausing'].includes(task.state)) {
      throw taskControlError('La tarea no está pausada.', 409);
    }
    if (!control.pauseRequested) return task;
    control.pauseRequested = false;
    wakePausedTask(control);
    if (task.state === 'pausing') await updateTask(id, { state: 'running' });
  } else {
    if (task.state === 'cancelling') return task;
    if (!['queued', 'running', 'pausing', 'paused'].includes(task.state)) {
      throw taskControlError('La tarea no se puede detener en su estado actual.', 409);
    }
    control.cancelRequested = true;
    control.pauseRequested = false;
    wakePausedTask(control);
    await updateTask(id, { state: 'cancelling' });
  }

  return getAdminTask(id);
}

export async function listAdminTasks(limit = 50) {
  const connection = await getConnection();
  const requestedLimit = Number(limit);
  const boundedLimit = Number.isSafeInteger(requestedLimit)
    ? Math.min(Math.max(requestedLimit, 1), 100)
    : 50;
  const [rows] = await connection.execute(
    `SELECT * FROM admin_tasks ORDER BY created_at DESC LIMIT ${boundedLimit}`
  );
  return rows.map(normalizeTask);
}
