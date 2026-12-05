import fsSync from 'fs';
import path from 'path';
import chokidar from 'chokidar';
import { CANCIONES_DIR, PLAYLIST_DIR, AUDIO_EXTS } from './config.js';
import { readUsers, writeUsers, readDataPl, writeDataPl } from './storage.js';
import { listPortadaFiles, scanPlaylistFolder } from './audio.js';
import { cleanupUnusedSongCovers, songCoverUrls } from './coverFiles.js';
import { getConnection } from './mysql.js';
import { mapConcurrent } from './async.js';
import { indexSongFile } from './songIngestion.js';
import { removeSongPlaylistReferences } from './songPlaylistReferences.js';

let playlistSyncPromise = null;
let playlistSyncProgressCallbacks = new Set();
let playlistSyncRequested = false;
let playlistRetryMissingCoversRequested = false;
let playlistFetchMissingCoversRequested = false;
let songWatcher = null;
let playlistWatcher = null;

async function syncPlaylistDirOnce({
  retryMissingCovers = false,
  fetchMissingCovers = true,
  onProgress = null,
} = {}) {
  const data = await readDataPl({ throwOnError: true });
  let folders;
  try {
    const entries = await fsSync.promises.readdir(PLAYLIST_DIR, { withFileTypes: true });
    folders = entries.filter(e => e.isDirectory() && e.name !== 'global').map(e => e.name);
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }

  const globalEntries = await fsSync.promises.readdir(CANCIONES_DIR);
  const globalFilenames = new Set(globalEntries);
  const existingMap = new Map(data.playlists.map(p => [p.folderName, p]));
  const preservedPlaylists = data.playlists.filter(playlist =>
    folders.includes(playlist.folderName)
    && (
      ['migrated', 'linked'].includes(playlist.source)
      || (
        Array.isArray(playlist.songs)
        && playlist.songs.length > 0
        && playlist.songs.every(song =>
          song?.globalSongId || globalFilenames.has(song?.filename)
        )
      )
    )
  );
  const preservedFolderNames = new Set(preservedPlaylists.map(playlist => playlist.folderName));
  const folderNamesToScan = folders.filter(folderName => !preservedFolderNames.has(folderName));
  const scanTargets = (await mapConcurrent(folderNamesToScan, 4, async folderName => {
    try {
      const files = await fsSync.promises.readdir(path.join(PLAYLIST_DIR, folderName));
      const audioFiles = files.filter(filename => AUDIO_EXTS.includes(path.extname(filename).toLowerCase()));
      const existingFiles = new Set((existingMap.get(folderName)?.songs || []).map(song => song.filename));
      return {
        folderName,
        files,
        audioCount: audioFiles.length,
        metadataCount: audioFiles.filter(filename => !existingFiles.has(filename)).length,
      };
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  })).filter(Boolean);
  const totalAudioFiles = scanTargets.reduce((total, target) => total + target.audioCount, 0);
  const totalMetadataFiles = scanTargets.reduce((total, target) => total + target.metadataCount, 0);
  const portadaFiles = scanTargets.length > 0 ? await listPortadaFiles() : [];
  const progressByFolder = new Map(scanTargets.map(target => [target.folderName, { metadata: 0, songs: 0 }]));
  const reportProgress = (folderName, progress) => {
    const folderProgress = progressByFolder.get(folderName);
    folderProgress[progress.stage] = progress.processed;
    const isMetadata = progress.stage === 'metadata';
    const processed = [...progressByFolder.values()].reduce(
      (total, current) => total + current[progress.stage],
      0
    );
    onProgress?.({
      phase: isMetadata ? 'playlist-metadata' : 'playlist-records',
      processed,
      total: isMetadata ? totalMetadataFiles : totalAudioFiles,
    });
  };
  onProgress?.({ phase: 'playlist-metadata', processed: 0, total: totalMetadataFiles });
  const scannedPlaylists = (await mapConcurrent(scanTargets, 4, target =>
    scanPlaylistFolder(target.folderName, existingMap.get(target.folderName), {
      retryMissingCovers,
      fetchMissingCovers,
      files: target.files,
      portadaFiles,
      onProgress: progress => reportProgress(target.folderName, progress),
    })
  )).filter(Boolean);
  data.playlists = [...preservedPlaylists, ...scannedPlaylists];
  await writeDataPl(data);
  console.log(`[PLAYLIST] ${data.playlists.length} colecciones, ${data.playlists.reduce((a, p) => a + p.songs.length, 0)} canciones`);
}

export function syncPlaylistDir({
  retryMissingCovers = false,
  fetchMissingCovers = true,
  onProgress = null,
} = {}) {
  if (playlistSyncPromise) {
    if (onProgress) playlistSyncProgressCallbacks.add(onProgress);
    playlistSyncRequested = true;
    playlistRetryMissingCoversRequested ||= retryMissingCovers;
    playlistFetchMissingCoversRequested ||= fetchMissingCovers;
    return playlistSyncPromise;
  }

  playlistSyncProgressCallbacks = new Set(onProgress ? [onProgress] : []);
  const reportProgress = progress => {
    for (const callback of playlistSyncProgressCallbacks) callback(progress);
  };
  playlistSyncPromise = (async () => {
    do {
      const retryCoversForThisPass = playlistRetryMissingCoversRequested || retryMissingCovers;
      const fetchCoversForThisPass = playlistFetchMissingCoversRequested || fetchMissingCovers;
      playlistSyncRequested = false;
      playlistRetryMissingCoversRequested = false;
      playlistFetchMissingCoversRequested = false;
      await syncPlaylistDirOnce({
        retryMissingCovers: retryCoversForThisPass,
        fetchMissingCovers: fetchCoversForThisPass,
        onProgress: reportProgress,
      });
    } while (playlistSyncRequested);
  })().finally(() => {
    playlistSyncPromise = null;
    playlistSyncProgressCallbacks = new Set();
    playlistRetryMissingCoversRequested = false;
    playlistFetchMissingCoversRequested = false;
  });
  return playlistSyncPromise;
}

async function syncSongFile(filename) {
  const filePath = path.join(CANCIONES_DIR, filename);
  const pool = await getConnection();
  let fileExists = true;
  try {
    await fsSync.promises.access(filePath);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    fileExists = false;
  }

  if (fileExists) {
    const song = await indexSongFile(filename);
    if (!song) return;
    console.log(`[DB] Añadida "${song.title}"${song.artist !== 'Desconocido' ? ` - ${song.artist}` : ''} (${filename})`);
    return;
  }

  const connection = await pool.getConnection();
  let removed;
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute(
      'SELECT id, title FROM songs WHERE filename = ? LIMIT 1 FOR UPDATE',
      [filename]
    );
    removed = rows[0];
    if (!removed) {
      await connection.commit();
      return;
    }
    await removeSongPlaylistReferences(connection, removed.id);
    const [result] = await connection.execute('DELETE FROM songs WHERE id = ?', [removed.id]);
    if (result.affectedRows !== 1) throw new Error('No se pudo eliminar la canción de la base de datos');
    await connection.commit();
  } catch (error) {
    await connection.rollback().catch(rollbackError => {
      console.error('[SONG WATCHER] No se pudo revertir la eliminación:', rollbackError.message);
    });
    throw error;
  } finally {
    connection.release();
  }
  if (!removed) return;

  const users = await readUsers();
  let usersChanged = false;
  for (const user of users) {
    const favorites = (user.favorites || []).filter(id => String(id) !== String(removed.id));
    const userSongs = (user.songs || []).filter(id => String(id) !== String(removed.id));
    if (favorites.length !== (user.favorites || []).length || userSongs.length !== (user.songs || []).length) {
      user.favorites = favorites;
      user.songs = userSongs;
      usersChanged = true;
    }
  }
  if (usersChanged) await writeUsers(users);
  await cleanupUnusedSongCovers(songCoverUrls(removed.id));
  console.log(`[DB] Eliminada "${removed.title}" (${filename})`);
}

export async function watchCanciones() {
  if (songWatcher) return songWatcher;

  const pendingFiles = new Set();
  let debounceTimer = null;
  let flushing = false;
  const flushPendingFiles = async () => {
    if (flushing) return;
    flushing = true;
    try {
      while (pendingFiles.size > 0) {
        const batch = [...pendingFiles];
        pendingFiles.clear();
        await mapConcurrent(batch, 4, async filename => {
          try {
            await syncSongFile(filename);
          } catch (error) {
            console.error(`[SONG WATCHER] Error sincronizando "${filename}":`, error.message);
          }
        });
      }
    } finally {
      flushing = false;
    }
  };
  const scheduleFlush = filename => {
    if (!filename || !AUDIO_EXTS.includes(path.extname(filename).toLowerCase())) return;
    pendingFiles.add(filename);
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      flushPendingFiles().catch(error => {
        console.error('[SONG WATCHER] Error procesando el lote de canciones:', error.message);
      });
    }, 1000);
  };

  songWatcher = chokidar.watch(CANCIONES_DIR, {
    depth: 0,
    ignoreInitial: true,
    awaitWriteFinish: { stabilityThreshold: 1500, pollInterval: 250 },
  });
  songWatcher
    .on('add', filePath => {
      const filename = path.basename(filePath);
      if (!filename.startsWith('creator-')) scheduleFlush(filename);
    })
    .on('change', filePath => {
      const filename = path.basename(filePath);
      if (!filename.startsWith('creator-')) scheduleFlush(filename);
    })
    .on('unlink', filePath => scheduleFlush(path.basename(filePath)))
    .on('error', error => console.error('[SONG WATCHER] Error vigilando la biblioteca global:', error.message));
  return songWatcher;
}

export async function watchPlaylistDir() {
  if (playlistWatcher) return playlistWatcher;

  let debounceTimeout = null;
  const globalDirectory = path.resolve(CANCIONES_DIR);
  playlistWatcher = chokidar.watch(PLAYLIST_DIR, {
    ignoreInitial: true,
    awaitWriteFinish: { stabilityThreshold: 1000, pollInterval: 250 },
    ignored: filePath => {
      const resolved = path.resolve(filePath);
      return resolved === globalDirectory || resolved.startsWith(`${globalDirectory}${path.sep}`);
    },
  });
  playlistWatcher
    .on('all', () => {
      if (debounceTimeout) clearTimeout(debounceTimeout);
      debounceTimeout = setTimeout(() => {
        debounceTimeout = null;
        syncPlaylistDir().catch(error => console.error('[PLAYLIST WATCHER]', error.message || error));
      }, 2000);
    })
    .on('error', error => console.error('[PLAYLIST WATCHER] Error vigilando playlists:', error.message));
  return playlistWatcher;
}
