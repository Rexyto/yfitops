import { execFile as execFileCallback } from 'child_process';
import path from 'path';
import fs from 'fs/promises';
import { parseFile } from 'music-metadata';
import { promisify } from 'util';
import crypto from 'crypto';
import { CANCIONES_DIR, PLAYLIST_DIR, PORTADAS_DIR, AUDIO_EXTS, IMAGE_EXTS } from './config.js';
import { findCoverFile, findOrDownloadCover, normalizeCoverName, parseTrackFilename } from './covers.js';
import { mapConcurrent } from './async.js';

const execFile = promisify(execFileCallback);

// ── Carátulas personalizadas (carpeta portadas/) ──────────────
// Permite poner un .webp con el mismo nombre que el mp3 en la carpeta
// portadas/ del servidor, y se usará como carátula con prioridad sobre
// la que venga incrustada en los metadatos del propio archivo de audio.
export async function listPortadaFiles() {
  try {
    return await fs.readdir(PORTADAS_DIR);
  } catch {
    return [];
  }
}

export function matchCustomCover(filename, portadaFiles, title = '', artist = '') {
  return findCoverFile(filename, portadaFiles, title, artist);
}

export async function getAudioDuration(filePath) {
  try {
    const { stdout } = await execFile('ffprobe', [
      '-v', 'error',
      '-show_entries', 'format=duration',
      '-of', 'default=noprint_wrappers=1:nokey=1',
      filePath,
    ], { timeout: 10000 });
    const dur = parseFloat(stdout.trim());
    if (dur > 1) return dur;
  } catch {}

  try {
    const meta = await parseFile(filePath, { duration: true, skipCovers: true });
    if (meta.format.duration > 1) return meta.format.duration;
  } catch {}

  try {
    const stat = await fs.stat(filePath);
    const est = stat.size / 16000;
    if (est > 5) return est;
  } catch {}

  return 0;
}

export async function readTrackMetadata(filePath, filename, defaultAlbum) {
  const fallback = parseTrackFilename(filename);
  const metadata = {
    title: fallback.title,
    artist: fallback.artist,
    album: defaultAlbum,
    picture: null,
    duration: null,
  };
  try {
    const meta = await parseFile(filePath, { duration: true, skipCovers: false });
    if (meta.common.title) metadata.title = meta.common.title;
    if (meta.common.artist) metadata.artist = meta.common.artist;
    if (meta.common.album) metadata.album = meta.common.album;
    if (meta.common.picture?.length > 0) metadata.picture = meta.common.picture[0].data;
    metadata.duration = Number(meta.format.duration) > 1 ? Number(meta.format.duration) : null;
    const comments = Array.isArray(meta.common.comment)
      ? meta.common.comment.map(comment => typeof comment === 'string' ? comment : comment?.text || '')
      : [];
    metadata.source = [meta.common.url, ...comments].filter(Boolean).join(' ');
  } catch (e) {
    console.error('[AUDIO] Metadata error for', filename, e.message || e);
  }
  return metadata;
}

export async function writeMp3Metadata(filePath, { title, artist, album }) {
  const extension = path.extname(filePath).toLowerCase();
  if (extension !== '.mp3') return false;
  const { stdout: audioCodecOutput } = await execFile('ffprobe', [
    '-v', 'error',
    '-select_streams', 'a:0',
    '-show_entries', 'stream=codec_name',
    '-of', 'default=noprint_wrappers=1:nokey=1',
    filePath,
  ], { timeout: 10000 });
  const audioCodec = audioCodecOutput.trim().split(/\r?\n/)[0];
  if (!audioCodec) throw new Error('No se encontró una pista de audio en el archivo MP3');
  const audioCodecArgs = audioCodec === 'mp3'
    ? ['-c:a', 'copy']
    : ['-c:a', 'libmp3lame', '-q:a', '2'];
  const temporaryPath = path.join(
    path.dirname(filePath),
    `.${path.basename(filePath, extension)}.metadata-${crypto.randomUUID()}${extension}`
  );
  const backupPath = `${filePath}.metadata-${crypto.randomUUID()}.bak`;
  let originalMoved = false;
  let replacementInstalled = false;
  try {
    await execFile('ffmpeg', [
      '-hide_banner',
      '-loglevel', 'error',
      '-y',
      '-i', filePath,
      '-map', '0:a:0',
      '-map_metadata', '0',
      ...audioCodecArgs,
      '-id3v2_version', '3',
      '-metadata', `title=${title ?? ''}`,
      '-metadata', `artist=${artist ?? ''}`,
      '-metadata', `album=${album ?? ''}`,
      temporaryPath,
    ], { timeout: 120000 });

    if (audioCodec !== 'mp3') {
      console.warn(`[AUDIO] El archivo "${path.basename(filePath)}" usa ${audioCodec}; se convirtió a MP3 para guardar sus etiquetas ID3.`);
    }
    const updatedMetadata = await parseFile(temporaryPath, { duration: false, skipCovers: true });
    if (
      (updatedMetadata.common.title || '') !== (title || '')
      || (updatedMetadata.common.artist || '') !== (artist || '')
      || (updatedMetadata.common.album || '') !== (album || '')
    ) {
      throw new Error('Las etiquetas escritas no coinciden con los metadatos solicitados');
    }
    await fs.rename(filePath, backupPath);
    originalMoved = true;
    await fs.rename(temporaryPath, filePath);
    replacementInstalled = true;
  } catch (error) {
    await fs.rm(temporaryPath, { force: true }).catch(() => {});
    if (originalMoved) {
      try {
        if (replacementInstalled) await fs.rm(filePath, { force: true });
        await fs.rename(backupPath, filePath);
      } catch (restoreError) {
        throw new Error(`Falló la escritura ID3 y no se pudo restaurar el MP3 original: ${restoreError.message}`);
      }
    }
    throw new Error(`No se pudieron guardar las etiquetas ID3 del MP3: ${error.message}`);
  }
  await fs.rm(backupPath, { force: true }).catch(error => {
    console.error('[AUDIO] No se pudo eliminar una copia temporal tras editar etiquetas ID3:', error.message);
  });
  return true;
}

async function createAudioRecord({
  filePath,
  filename,
  songId,
  metadata,
  embeddedCoverPath,
  embeddedCoverUrl,
  audioUrl,
  previousCoverUrl = null,
  previousDuration = null,
  portadaFiles = null,
  fetchMissingArtwork = false,
  logArtwork = true,
}) {
  let coverUrl = null;
  const hasEmbeddedPicture = Boolean(metadata.picture);
  if (hasEmbeddedPicture) {
    await fs.writeFile(embeddedCoverPath, metadata.picture);
    coverUrl = embeddedCoverUrl;
    if (logArtwork) console.log(`[PORTADA] Extraída del audio "${metadata.title}"`);
  }

  const customCover = matchCustomCover(
    filename,
    portadaFiles || await listPortadaFiles(),
    metadata.title,
    metadata.artist
  );
  if (customCover) {
    coverUrl = customCover;
    if (logArtwork) console.log(`[PORTADA] Reutilizada "${metadata.title}" desde ${customCover}`);
  } else if (!hasEmbeddedPicture && fetchMissingArtwork) {
    coverUrl = await findOrDownloadCover(filename, metadata.title, metadata.artist, metadata.source);
  }
  if (!coverUrl && previousCoverUrl) coverUrl = previousCoverUrl;
  const duration = previousDuration ?? metadata.duration ?? await getAudioDuration(filePath);
  return {
    id: songId,
    title: metadata.title,
    artist: metadata.artist,
    album: metadata.album,
    duration,
    filename,
    url: audioUrl,
    coverUrl,
  };
}

export async function processAudioFile(
  filename,
  existingId = null,
  { quiet = false, portadaFiles = null } = {}
) {
  const filePath = path.join(CANCIONES_DIR, filename);
  const songId = existingId || crypto.randomUUID();
  const metadata = await readTrackMetadata(filePath, filename, 'Desconocido');
  return {
    ...await createAudioRecord({
      filePath,
      filename,
      songId,
      metadata,
      embeddedCoverPath: path.join(CANCIONES_DIR, `${songId}.jpg`),
      embeddedCoverUrl: `/canciones/${songId}.jpg`,
      audioUrl: `/canciones/${encodeURIComponent(filename)}`,
      logArtwork: !quiet,
      portadaFiles,
    }),
    uploadDate: new Date().toISOString(),
  };
}

export async function processPlaylistAudioFile(
  folderName,
  filename,
  previousSong = null,
  metadata = null,
  { fetchMissingArtwork = true, portadaFiles = null, quiet = false } = {}
) {
  const filePath = path.join(PLAYLIST_DIR, folderName, filename);
  const songId = previousSong?.id || `${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
  const trackMetadata = metadata || await readTrackMetadata(filePath, filename, folderName);
  const coverFilename = `pl_${songId}.jpg`;
  return createAudioRecord({
    filePath,
    filename,
    songId,
    metadata: trackMetadata,
    embeddedCoverPath: path.join(PLAYLIST_DIR, folderName, coverFilename),
    embeddedCoverUrl: `/playlist/${encodeURIComponent(folderName)}/${encodeURIComponent(coverFilename)}`,
    audioUrl: `/playlist/${encodeURIComponent(folderName)}/${encodeURIComponent(filename)}`,
    previousCoverUrl: previousSong?.coverUrl || null,
    previousDuration: previousSong?.duration ?? null,
    portadaFiles,
    fetchMissingArtwork,
    logArtwork: !quiet,
  });
}

export async function scanPlaylistFolder(
  folderName,
  existingPl,
  {
    retryMissingCovers = false,
    fetchMissingCovers = true,
    files: providedFiles = null,
    portadaFiles: providedPortadaFiles = null,
    onProgress = null,
  } = {}
) {
  const folderPath = path.join(PLAYLIST_DIR, folderName);
  try {
    const s = await fs.stat(folderPath);
    if (!s.isDirectory()) return null;
  } catch {
    return null;
  }

  const files = providedFiles || await fs.readdir(folderPath);
  const portadaFiles = providedPortadaFiles || await listPortadaFiles();
  let coverUrl = null;
  for (const ext of IMAGE_EXTS) {
    const coverFilename = files.includes(`cover${ext}`) ? `cover${ext}` : files.includes(folderName + ext) ? folderName + ext : null;
    if (coverFilename) {
      coverUrl = `/playlist/${encodeURIComponent(folderName)}/${encodeURIComponent(coverFilename)}`;
      break;
    }
  }

  const audioFiles = files.filter(f => AUDIO_EXTS.includes(path.extname(f).toLowerCase()));
  const existing = existingPl || { id: Date.now().toString() + Math.random().toString(36).slice(2, 5), songs: [] };
  const oldSongs = Array.isArray(existing.songs) ? existing.songs : [];
  const existingMap = new Map(oldSongs.map(s => [s.filename, s]));
  const remainingSongsByIdentity = new Map();
  const orphanSongs = oldSongs.filter(song => !audioFiles.includes(song.filename));
  for (const song of oldSongs) {
    if (audioFiles.includes(song.filename)) continue;
    const key = `${normalizeCoverName(song.title)}|${normalizeCoverName(song.artist)}`;
    if (key === '|') continue;
    if (!remainingSongsByIdentity.has(key)) remainingSongsByIdentity.set(key, []);
    remainingSongsByIdentity.get(key).push(song);
  }
  const newFiles = audioFiles.filter(filename => !existingMap.has(filename));
  const metadataByFilename = new Map();
  const previousSongByFilename = new Map();
  const matchedOldSongIds = new Set();

  let metadataProcessed = 0;
  const newMetadata = await mapConcurrent(newFiles, 4, async filename => {
    const metadata = await readTrackMetadata(path.join(folderPath, filename), filename, folderName);
    metadataProcessed += 1;
    onProgress?.({ stage: 'metadata', processed: metadataProcessed, total: newFiles.length });
    return metadata;
  });
  for (let index = 0; index < newFiles.length; index += 1) {
    const filename = newFiles[index];
    const metadata = newMetadata[index];
    metadataByFilename.set(filename, metadata);
    const key = `${normalizeCoverName(metadata.title)}|${normalizeCoverName(metadata.artist)}`;
    const matchingSongs = remainingSongsByIdentity.get(key);
    const previousSong = matchingSongs?.shift() || null;
    if (previousSong) {
      previousSongByFilename.set(filename, previousSong);
      matchedOldSongIds.add(previousSong.id);
    }
  }

  const unmatchedNewFiles = newFiles.filter(filename => !previousSongByFilename.has(filename));
  const unmatchedOldSongs = orphanSongs.filter(song => !matchedOldSongIds.has(song.id));
  if (
    unmatchedNewFiles.length === 1
    && unmatchedOldSongs.length === 1
    && unmatchedOldSongs[0].coverUrl
  ) {
    previousSongByFilename.set(unmatchedNewFiles[0], unmatchedOldSongs[0]);
    matchedOldSongIds.add(unmatchedOldSongs[0].id);
  }

  let songsProcessed = 0;
  const reportSongProgress = () => {
    songsProcessed += 1;
    onProgress?.({ stage: 'songs', processed: songsProcessed, total: audioFiles.length });
  };
  const songs = await mapConcurrent(audioFiles, 4, async filename => {
    if (existingMap.has(filename)) {
      const existingSong = existingMap.get(filename);
      const customCover = matchCustomCover(filename, portadaFiles, existingSong.title, existingSong.artist);
      if (customCover && existingSong.coverUrl !== customCover) {
        reportSongProgress();
        return { ...existingSong, coverUrl: customCover };
      } else if (retryMissingCovers && !existingSong.coverUrl) {
        const fileMetadata = await readTrackMetadata(path.join(folderPath, filename), filename, folderName);
        const persistedMetadata = {
          ...fileMetadata,
          title: typeof existingSong.title === 'string' ? existingSong.title : fileMetadata.title,
          artist: typeof existingSong.artist === 'string' ? existingSong.artist : fileMetadata.artist,
          album: typeof existingSong.album === 'string' ? existingSong.album : fileMetadata.album,
        };
        const recoveredSong = await processPlaylistAudioFile(
          folderName,
          filename,
          existingSong,
          persistedMetadata,
          { fetchMissingArtwork: fetchMissingCovers, portadaFiles, quiet: true }
        );
        reportSongProgress();
        return recoveredSong;
      }
      reportSongProgress();
      return existingSong;
    }

    const metadata = metadataByFilename.get(filename);
    const previousSong = previousSongByFilename.get(filename) || null;
    const song = await processPlaylistAudioFile(
      folderName,
      filename,
      previousSong,
      metadata,
      { fetchMissingArtwork: fetchMissingCovers, portadaFiles, quiet: true }
    );
    reportSongProgress();
    return song;
  });

  return {
    id: existing.id,
    name: folderName,
    folderName,
    songs,
    coverUrl,
    totalDuration: songs.reduce((acc, s) => acc + (s.duration || 0), 0),
    source: 'folder',
    createdAt: existing.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
}