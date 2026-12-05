import fs from 'fs/promises';
import path from 'path';
import { CANCIONES_DIR, AUDIO_EXTS } from './config.js';
import { formatDateForMySQL, readData } from './storage.js';
import { listPortadaFiles, processAudioFile } from './audio.js';
import { migrateFolderSongsToGlobal } from './songMigration.js';
import { getConnection } from './mysql.js';
import { syncPlaylistDir } from './watchers.js';
import { mapConcurrent } from './async.js';

let songScanPromise;
let songScanStartedAt = null;
let songScanPhase = null;
let songScanPhaseStartedAt = null;
let songScanStatus = {
  status: 'idle',
  phase: null,
  totalFiles: null,
  processedFiles: null,
  elapsedSeconds: 0,
  etaSeconds: null,
  totalSongs: null,
  error: null,
};

function updateSongScanProgress(phase, processedFiles, totalFiles) {
  const now = Date.now();
  if (phase !== songScanPhase) {
    songScanPhase = phase;
    songScanPhaseStartedAt = now;
  }
  const elapsedSeconds = Math.max(0, Math.floor((now - songScanStartedAt) / 1000));
  const phaseElapsedSeconds = Math.max(0.1, (now - songScanPhaseStartedAt) / 1000);
  const remaining = Math.max(0, totalFiles - processedFiles);
  const filesPerSecond = processedFiles / phaseElapsedSeconds;
  songScanStatus = {
    status: 'running',
    phase,
    totalFiles,
    processedFiles,
    elapsedSeconds,
    etaSeconds: remaining === 0 ? 0 : filesPerSecond > 0 ? Math.ceil(remaining / filesPerSecond) : null,
    totalSongs: null,
    error: null,
  };
}

function songValues(song) {
  return [
    song.id,
    song.title || '',
    song.artist || '',
    song.genre || '',
    song.album || '',
    song.duration || 0,
    song.filename || '',
    song.url || '',
    song.coverUrl || null,
    formatDateForMySQL(song.uploadDate || new Date()),
  ];
}

async function insertSongsInBatches(connection, songs, onProgress = null) {
  const batchSize = 250;
  for (let offset = 0; offset < songs.length; offset += batchSize) {
    const batch = songs.slice(offset, offset + batchSize);
    const rowPlaceholders = batch.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ');
    await connection.execute(
      `INSERT INTO songs (id, title, artist, genre, album, duration, filename, url, cover_url, upload_date) VALUES ${rowPlaceholders}`,
      batch.flatMap(songValues)
    );
    onProgress?.(Math.min(offset + batch.length, songs.length));
  }
}

async function deleteSongsInBatches(connection, songs, onProgress = null) {
  const batchSize = 500;
  let processed = 0;
  for (let offset = 0; offset < songs.length; offset += batchSize) {
    const batch = songs.slice(offset, offset + batchSize);
    const placeholders = batch.map(() => '?').join(', ');
    await connection.execute(
      `DELETE FROM songs WHERE id IN (${placeholders})`,
      batch.map(song => song.id)
    );
    processed += batch.length;
    onProgress?.(processed);
  }
}

export function getSongScanStatus() {
  return { ...songScanStatus };
}

export function scanSongsOnStartup() {
  if (!songScanPromise) {
    songScanStartedAt = Date.now();
    songScanPhase = null;
    songScanPhaseStartedAt = songScanStartedAt;
    updateSongScanProgress('preparing', 0, 1);
    songScanPromise = (async () => {
      await syncPlaylistDir({
        fetchMissingCovers: false,
        onProgress: progress => updateSongScanProgress(progress.phase, progress.processed, progress.total),
      });
      const portadaFiles = await listPortadaFiles();
      const migrationPool = await getConnection();
      const [linkedFolders] = await migrationPool.execute('SELECT folder_name FROM folder_playlist_imports');
      const preserveFolders = new Set(linkedFolders.map(row => row.folder_name));
      await migrateFolderSongsToGlobal(async mappings => {
        const data = await readData({ throwOnError: true });
        const songsByFilename = new Map(data.songs.map(song => [song.filename, song]));
        const missingTargetFilenames = [...new Set(mappings.map(mapping => mapping.targetFilename))]
          .filter(filename => !songsByFilename.has(filename));
        let migratedSongsProcessed = 0;
        updateSongScanProgress('index-migrated', 0, missingTargetFilenames.length);
        const migratedSongRecords = await mapConcurrent(missingTargetFilenames, 4, async filename => {
          const song = await processAudioFile(filename, null, { quiet: true, portadaFiles });
          migratedSongsProcessed += 1;
          updateSongScanProgress('index-migrated', migratedSongsProcessed, missingTargetFilenames.length);
          return song;
        });
        const migratedSongs = new Map(migratedSongRecords.map(song => [song.filename, song]));

        const pool = await getConnection();
        const connection = await pool.getConnection();
        try {
          await connection.beginTransaction();
          await insertSongsInBatches(connection, [...migratedSongs.values()], processed =>
            updateSongScanProgress('save-migrated', processed, migratedSongs.size)
          );
          for (const song of migratedSongs.values()) {
            songsByFilename.set(song.filename, song);
          }

          const [folderRows] = await connection.execute('SELECT id, folder_name, songs, source FROM folder_playlists');
          const folderRowsByName = new Map(folderRows.map(row => [row.folder_name, row]));
          const mappingsByFolder = new Map();
          const persistedMappings = new Set();
          for (const mapping of mappings) {
            const folderMappings = mappingsByFolder.get(mapping.folderName) || new Map();
            folderMappings.set(mapping.sourceFilename, mapping.targetFilename);
            mappingsByFolder.set(mapping.folderName, folderMappings);
          }
          const playlistUpdates = new Map();
          const storedSongsByRowId = new Map();
          let addedMissingLinks = 0;
          for (const row of folderRows) {
            const folderMappings = mappingsByFolder.get(row.folder_name);
            if (!folderMappings) continue;
            const storedSongs = typeof row.songs === 'string' ? JSON.parse(row.songs || '[]') : row.songs;
            if (!Array.isArray(storedSongs)) {
              throw new Error(`La lista de canciones de la playlist antigua ${row.id} no es válida`);
            }
            let changed = false;
            const updatedSongs = storedSongs.map(storedSong => {
              if (!storedSong || typeof storedSong !== 'object' || Array.isArray(storedSong)) return storedSong;
              const sourceFilename = storedSong.sourceFilename || storedSong.filename;
              const targetFilename = folderMappings.get(sourceFilename) || folderMappings.get(storedSong.filename);
              const globalSong = targetFilename ? songsByFilename.get(targetFilename) : null;
              if (!globalSong) return storedSong;
              persistedMappings.add(JSON.stringify([row.folder_name, sourceFilename]));
              changed = true;
              return {
                ...storedSong,
                id: globalSong.id,
                filename: globalSong.filename,
                url: globalSong.url,
                globalSongId: globalSong.id,
                sourceFolderName: row.folder_name,
                sourceFilename,
              };
            });
            storedSongsByRowId.set(row.id, updatedSongs);
            if (changed) {
              playlistUpdates.set(row.id, { row, songs: updatedSongs });
            }
          }
          for (const mapping of mappings) {
            const mappingKey = JSON.stringify([mapping.folderName, mapping.sourceFilename]);
            if (persistedMappings.has(mappingKey)) continue;
            const row = folderRowsByName.get(mapping.folderName);
            const globalSong = songsByFilename.get(mapping.targetFilename);
            if (!row || !globalSong) continue;
            const update = playlistUpdates.get(row.id) || {
              row,
              songs: storedSongsByRowId.get(row.id) || [],
            };
            update.songs.push({
              ...globalSong,
              globalSongId: globalSong.id,
              sourceFolderName: mapping.folderName,
              sourceFilename: mapping.sourceFilename,
            });
            playlistUpdates.set(row.id, update);
            persistedMappings.add(mappingKey);
            addedMissingLinks += 1;
          }
          const unlinkedFiles = mappings.filter(mapping => (
            !persistedMappings.has(JSON.stringify([mapping.folderName, mapping.sourceFilename]))
          ));
          if (unlinkedFiles.length > 0) {
            const examples = unlinkedFiles.slice(0, 10)
              .map(mapping => `"${mapping.folderName}/${mapping.sourceFilename}"`)
              .join(', ');
            throw new Error(
              `No se pudieron guardar los vínculos de ${unlinkedFiles.length} canciones migradas ` +
              `(por ejemplo: ${examples}); se conservarán los archivos de origen`
            );
          }
          for (const { row, songs } of playlistUpdates.values()) {
            if (row.source === 'linked') {
              await connection.execute(
                'UPDATE folder_playlists SET songs = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
                [JSON.stringify(songs), row.id]
              );
            } else {
              await connection.execute(
                `UPDATE folder_playlists SET songs = ?, source = 'migrated', updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
                [JSON.stringify(songs), row.id]
              );
            }
          }
          if (addedMissingLinks > 0) {
            console.log(`[STARTUP] Se añadieron ${addedMissingLinks} vínculos de canciones que faltaban en sus playlists`);
          }
          await connection.commit();
        } catch (error) {
          await connection.rollback();
          throw error;
        } finally {
          connection.release();
        }
      }, {
        preserveFolders,
        onProgress: progress => updateSongScanProgress(progress.phase, progress.processed, progress.total),
      });
      let totalSongs;
      const files = await fs.readdir(CANCIONES_DIR);
      const audioFiles = new Set(files.filter(f => AUDIO_EXTS.includes(path.extname(f).toLowerCase())));
      const data = await readData({ throwOnError: true });
      const songsByFilename = new Map(data.songs.map(song => [song.filename, song]));
      data.songs = data.songs.filter(s => audioFiles.has(s.filename));
      const removedSongs = [...songsByFilename.values()].filter(song => !audioFiles.has(song.filename));
      const removed = removedSongs.length;
      const processedFilenames = new Set(data.songs.map(song => song.filename));
      updateSongScanProgress('index-global', processedFilenames.size, audioFiles.size);
      const missingAudioFiles = [...audioFiles].filter(filename => !songsByFilename.has(filename));
      let globalSongsProcessed = processedFilenames.size;
      const addedSongs = await mapConcurrent(missingAudioFiles, 4, async filename => {
        const song = await processAudioFile(filename, null, { quiet: true, portadaFiles });
        processedFilenames.add(filename);
        globalSongsProcessed += 1;
        updateSongScanProgress('index-global', globalSongsProcessed, audioFiles.size);
        return song;
      });

      if (addedSongs.length > 0 || removed > 0) {
        const pool = await getConnection();
        const connection = await pool.getConnection();
        try {
          await connection.beginTransaction();
          const totalChanges = addedSongs.length + removedSongs.length;
          updateSongScanProgress('save-global', 0, totalChanges);
          await deleteSongsInBatches(connection, removedSongs, processed =>
            updateSongScanProgress('save-global', processed, totalChanges)
          );
          await insertSongsInBatches(connection, addedSongs, processed =>
            updateSongScanProgress('save-global', removedSongs.length + processed, totalChanges)
          );
          await connection.commit();
        } catch (error) {
          await connection.rollback();
          throw error;
        } finally {
          connection.release();
        }
      }

      const pool = await getConnection();
      updateSongScanProgress('verify-global', 0, audioFiles.size);
      const [indexedRows] = await pool.execute('SELECT filename FROM songs');
      const indexedFilenames = new Set(indexedRows.map(row => row.filename));
      const missingFilenames = [...audioFiles].filter(filename => !indexedFilenames.has(filename));
      if (missingFilenames.length > 0) {
        throw new Error(`El catálogo quedó incompleto: faltan ${missingFilenames.length} de ${audioFiles.size} archivos de audio`);
      }

      totalSongs = audioFiles.size;
      console.log(`[STARTUP] +${addedSongs.length} -${removed} = ${totalSongs} canciones`);
      songScanStatus = {
        status: 'complete',
        phase: 'complete',
        totalFiles: totalSongs,
        processedFiles: totalSongs,
        elapsedSeconds: Math.floor((Date.now() - songScanStartedAt) / 1000),
        etaSeconds: 0,
        totalSongs,
        error: null,
      };
      return totalSongs;
    })().catch(error => {
      songScanStatus = {
        ...songScanStatus,
        status: 'error',
        elapsedSeconds: Math.floor((Date.now() - songScanStartedAt) / 1000),
        etaSeconds: null,
        error: error.message,
      };
      songScanPromise = null;
      throw error;
    });
  }
  return songScanPromise;
}
