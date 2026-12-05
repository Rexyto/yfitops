import path from 'path';
import fs from 'fs';
import fsp from 'fs/promises';
import os from 'os';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import {
  changeRequiredPassword,
  generateTemporaryPassword,
  hashPassword,
  verifyPassword,
  webAuthMiddleware,
} from '../lib/auth.js';
import { upload, uploadMemoryImage, uploadMemoryCsv } from '../lib/upload.js';
import { cleanupUnusedSongCovers, coverUrlForCleanup, songCoverUrls } from '../lib/coverFiles.js';
import { convertImageToWebp, findOrDownloadCover, sharedCoverFilename } from '../lib/covers.js';
import {
  readUsers,
  writeUsers,
  deleteUserAccount,
  readUpdates,
  readVersion,
  writeVersion,
  writeUpdates,
  readBotApiKeys,
  createBotApiKey,
  updateBotApiKey,
  resetBotApiKey,
  deleteBotApiKey,
  formatDateForMySQL
} from '../lib/storage.js';
import {
  ROOT_DIR,
  WEB_JWT_SECRET,
  CANCIONES_DIR,
  PLAYLIST_DIR,
  PORTADAS_DIR,
  PLAYLIST_COVERS_DIR,
  PROFILE_COVERS_DIR,
  CONTACTO,
} from '../lib/config.js';
import { getConnection, isDatabaseConnectionError } from '../lib/mysql.js';
import { getFullCatalog, createAchievement, updateAchievement, deleteAchievement, getUserAchievementsView } from '../lib/achievements.js';
import { getUserListeningStats, getMostPlayedSong, getMostPlayedPlaylist, getMostPlayedArtist, getMostPlayedGenre, getCurrentStreak, getUserDailyListening } from '../lib/userStats.js';
import { processAudioFile, writeMp3Metadata } from '../lib/audio.js';
import { buildMp3Filename, renameFileToUniqueName } from '../lib/songFilename.js';
import { getSongScanStatus, scanSongsOnStartup } from '../lib/startup.js';
import { linkFolderPlaylistToUser } from '../lib/folderPlaylistLink.js';
import { registerSpotifyRoutes } from '../lib/spotify.js';
import { createDeviceSession, normalizeDeviceName } from '../lib/deviceSessions.js';
import {
  getUserRole,
  getMaintenanceStatus,
  rejectUnavailableLogin,
  setUserSuspended,
  updateMaintenanceStatus,
  validateMaintenanceUpdate,
} from '../lib/serviceState.js';
import { getPerformanceMetrics, measureRequest } from '../lib/performanceMetrics.js';
import { startAdminTask, startBatchUploadTask, startMp3RenameImportTask, getAdminTask, listAdminTasks, controlAdminTask } from '../lib/adminTasks.js';
import { parseMp3RenameCsv } from '../lib/mp3RenameCsv.js';
import { createPlaylistFromCsv, previewCsvPlaylistLink } from '../lib/playlistCsvLink.js';
import { registerUserPlaylistRoutes } from '../lib/userPlaylistRoutes.js';
import { getWrappedVideoSnapshot, getWrappedReleaseSchedule, setWrappedReleaseSchedule, cancelWrappedReleaseSchedule, deleteWrappedPrecompilations } from '../lib/wrapped.js';
import {
  generateWrappedVideoWithLimit,
  registerWrappedUserRoutes,
  removeUnusedPrecompiledWrappedVideo,
} from '../lib/wrappedRoutes.js';
import {
  appendNoticeUpdate,
  createServiceNotice,
  deleteServiceNotice,
  listAdminNotices,
  serviceNoticeServices,
  updateServiceNotice,
} from '../lib/serviceNotices.js';

const folderPlaylistLinkStatuses = new Map();
const wrappedDemoJobs = new Map();
const WRAPPED_DEMO_TTL_MS = 30 * 60 * 1000;

async function cleanupWrappedDemoJob(jobId) {
  const job = wrappedDemoJobs.get(jobId);
  if (!job) return;
  clearTimeout(job.cleanupTimer);
  wrappedDemoJobs.delete(jobId);
  if (!job.outputPath) return;
  await fsp.unlink(job.outputPath).catch(error => {
    if (error.code !== 'ENOENT') console.error('[WRAPPED] No se pudo limpiar la demo MP4:', error.message);
  });
}

function expireWrappedDemoJob(jobId) {
  const timer = setTimeout(() => {
    cleanupWrappedDemoJob(jobId).catch(error => {
      console.error('[WRAPPED] No se pudo caducar la demo MP4:', error.message);
    });
  }, WRAPPED_DEMO_TTL_MS);
  timer.unref();
  return timer;
}

function renderWrappedDemoJob(job) {
  setImmediate(async () => {
    try {
      console.info(`[WRAPPED] Demo ${job.id} en cola para render.`);
      await generateWrappedVideoWithLimit(
        job.snapshot,
        job.outputPath,
        progress => {
          job.status = 'rendering';
          job.progress = progress;
        },
        phase => {
          job.phase = phase;
          if (phase !== 'queued') job.status = 'rendering';
        },
        (phase, progress) => {
          job.phase = phase;
          job.progress = progress;
          job.status = phase === 'queued' ? 'queued' : 'rendering';
        },
      );
      job.snapshot = null;
      job.status = 'completed';
      job.phase = 'completed';
      job.progress = 100;
      console.info(`[WRAPPED] Demo ${job.id} completada.`);
    } catch (error) {
      job.snapshot = null;
      job.status = 'failed';
      job.phase = 'failed';
      job.error = error.message || 'No se pudo generar la demo de Wrapped';
      console.error(`[WRAPPED] Demo ${job.id} fallida:`, job.error);
      await fsp.unlink(job.outputPath).catch(cleanupError => {
        if (cleanupError.code !== 'ENOENT') console.error('[WRAPPED] No se pudo limpiar la demo fallida:', cleanupError.message);
      });
      job.outputPath = null;
    }
  });
}

function createFolderPlaylistLinkProgress(folderPlaylistId) {
  const startedAt = Date.now();
  let phaseStartedAt = startedAt;
  let currentPhase = null;
  let latestStatus = null;

  const publish = ({
    status = 'running',
    phase,
    processed,
    total,
    error = null,
  }) => {
    const now = Date.now();
    if (phase !== currentPhase) {
      currentPhase = phase;
      phaseStartedAt = now;
    }
    const elapsedSeconds = Math.floor((now - startedAt) / 1000);
    const phaseElapsedSeconds = Math.max(0.1, (now - phaseStartedAt) / 1000);
    const remaining = Math.max(0, total - processed);
    const filesPerSecond = processed / phaseElapsedSeconds;
    latestStatus = {
      status,
      phase,
      totalFiles: total,
      processedFiles: processed,
      elapsedSeconds,
      etaSeconds: remaining === 0 ? 0 : filesPerSecond > 0 ? Math.ceil(remaining / filesPerSecond) : null,
      error,
    };
    folderPlaylistLinkStatuses.set(String(folderPlaylistId), latestStatus);
    return latestStatus;
  };

  return { publish, latest: () => latestStatus };
}

function requireSuperadmin(req, res) {
  if (req.webUser.role !== 'superadmin') {
    res.status(403).json({ error: 'Sin permisos' });
    return false;
  }
  return true;
}

function playlistType(value) {
  return value === 'folder' || value === 'manual' || value === 'global' ? value : null;
}

function safeFileName(value) {
  return typeof value === 'string' && value && value !== '.' && value !== '..' && !/[\\/]/.test(value) ? value : null;
}

function csvField(value) {
  const field = String(value ?? '');
  return /[;"\r\n]/.test(field) ? `"${field.replace(/"/g, '""')}"` : field;
}

function songReferenceId(song) {
  return song && typeof song === 'object' ? song.id : song;
}

async function readAdminPlaylists() {
  const pool = await getConnection();
  const [manualRows] = await pool.execute(
    `SELECT p.*, a.visibility
     FROM playlists p
     LEFT JOIN playlist_access a ON a.playlist_id = p.id
     ORDER BY p.created_at DESC`
  );
  const [folderRows] = await pool.execute(
    `SELECT f.*, i.playlist_id AS imported_playlist_id, i.user_id AS imported_user_id
     FROM folder_playlists f
     LEFT JOIN folder_playlist_imports i ON i.folder_playlist_id = f.id`
  );
  const [songCountRows] = await pool.execute('SELECT COUNT(*) AS song_count FROM songs');
  const parse = value => {
    try { return typeof value === 'object' ? value : JSON.parse(value || '[]'); } catch { return []; }
  };
  const manualSongIds = [...new Set(manualRows.flatMap(row => {
    const storedSongs = parse(row.songs);
    return Array.isArray(storedSongs)
      ? storedSongs.map(song => song && typeof song === 'object' ? song.id : song)
        .filter(id => id !== null && id !== undefined)
        .map(String)
      : [];
  }))];
  const songsById = new Map();
  for (let offset = 0; offset < manualSongIds.length; offset += 500) {
    const batch = manualSongIds.slice(offset, offset + 500);
    const placeholders = batch.map(() => '?').join(', ');
    const [songRows] = await pool.execute(
      `SELECT id, title, artist, genre, album, duration, filename, url, cover_url, upload_date
       FROM songs WHERE id IN (${placeholders})`,
      batch
    );
    for (const song of songRows) {
      songsById.set(String(song.id), {
        id: song.id,
        title: song.title,
        artist: song.artist,
        genre: song.genre || '',
        album: song.album,
        duration: song.duration,
        filename: song.filename,
        url: song.url,
        coverUrl: song.cover_url || null,
        uploadDate: song.upload_date,
      });
    }
  }
  folderRows.sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime());
  return [
    {
      id: 'global',
      type: 'global',
      name: 'Biblioteca global',
      songs: [],
      songCount: Number(songCountRows[0]?.song_count) || 0,
    },
    ...manualRows.map(row => {
      const storedSongs = parse(row.songs);
      const songs = Array.isArray(storedSongs) ? storedSongs.map(reference => {
        const id = reference && typeof reference === 'object' ? reference.id : reference;
        return songsById.get(String(id)) || (reference && typeof reference === 'object' ? reference : null);
      }).filter(Boolean) : [];
      return {
        id: row.id, type: 'manual', name: row.name, coverUrl: row.cover_url || null,
        coverColor: row.cover_color, songs, userId: row.user_id,
        visibility: row.visibility || 'private',
      };
    }),
    ...folderRows.map(row => ({
      id: row.id, type: 'folder', name: row.name, folderName: row.folder_name,
      coverUrl: row.cover_url || null, songs: parse(row.songs), source: row.source,
      importedPlaylistId: row.imported_playlist_id || null,
      importedUserId: row.imported_user_id || null,
    })),
  ];
}

async function findAdminPlaylist(type, id) {
  const playlists = await readAdminPlaylists();
  return playlists.find(playlist => playlist.type === type && playlist.id === id) || null;
}

async function findAdminPlaylistSong(type, playlist, songId) {
  if (!playlist) return null;
  if (type !== 'global') return playlist?.songs?.find(song => String(song.id) === String(songId)) || null;
  const pool = await getConnection();
  const [rows] = await pool.execute(
    `SELECT id, title, artist, genre, album, duration, filename, url, cover_url, upload_date
     FROM songs WHERE id = ? LIMIT 1`,
    [songId]
  );
  const song = rows[0];
  if (!song) return null;
  return {
    id: song.id,
    title: song.title,
    artist: song.artist,
    genre: song.genre || '',
    album: song.album,
    duration: song.duration,
    filename: song.filename,
    url: song.url,
    coverUrl: song.cover_url || null,
    uploadDate: song.upload_date,
  };
}

export default function webRoutes(app) {
  registerUserPlaylistRoutes(app, '/web', webAuthMiddleware, req => req.webUser);
  registerSpotifyRoutes(app, '/web', webAuthMiddleware, req => req.webUser);
  registerWrappedUserRoutes(app, '/web', webAuthMiddleware, req => req.webUser.id);

  app.get('/web/admin/wrapped', webAuthMiddleware, async (req, res) => {
    if (!requireSuperadmin(req, res)) return;
    const year = Number(req.query.year) || new Date().getUTCFullYear();
    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
      return res.status(400).json({ error: 'Año no válido' });
    }
    try {
      const connection = await getConnection();
      const [userResult, schedule, precompiledResult] = await Promise.all([
        connection.execute('SELECT id, username FROM users ORDER BY username ASC'),
        getWrappedReleaseSchedule(year),
        connection.execute(
          'SELECT COUNT(*) AS count FROM wrapped_precompilations WHERE year = ? AND expires_at > UTC_TIMESTAMP()',
          [year]
        ),
      ]);
      res.set('Cache-Control', 'no-store');
      res.json({ users: userResult[0], schedule, precompiledCount: Number(precompiledResult[0][0]?.count) || 0 });
    } catch (error) {
      console.error('[WRAPPED] No se pudo cargar la configuración del panel:', error.message);
      res.status(isDatabaseConnectionError(error) ? 503 : 500).json(isDatabaseConnectionError(error)
        ? { error: 'La base de datos no responde; vuelve a intentarlo en unos instantes.', code: 'DATABASE_UNAVAILABLE' }
        : { error: 'No se pudo cargar la configuración de Wrapped' });
    }
  });

  app.put('/web/admin/wrapped/release', webAuthMiddleware, async (req, res) => {
    if (!requireSuperadmin(req, res)) return;
    const year = Number(req.body?.year);
    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
      return res.status(400).json({ error: 'Año no válido' });
    }
    const availabilityDays = Number(req.body?.availabilityDays);
    if (!Number.isInteger(availabilityDays) || availabilityDays < 5) {
      return res.status(400).json({ error: 'Wrapped debe estar disponible durante al menos 5 días' });
    }
    try {
      const schedule = await setWrappedReleaseSchedule(year, req.body?.releaseAt, availabilityDays, req.webUser.id);
      res.set('Cache-Control', 'no-store');
      res.json(schedule);
    } catch (error) {
      console.error('[WRAPPED] No se pudo programar el lanzamiento:', error.message);
      res.status(isDatabaseConnectionError(error) ? 503 : 400).json(isDatabaseConnectionError(error)
        ? { error: 'La base de datos no responde; vuelve a intentarlo en unos instantes.', code: 'DATABASE_UNAVAILABLE' }
        : { error: error.message || 'No se pudo programar el lanzamiento' });
    }
  });

  app.delete('/web/admin/wrapped/release', webAuthMiddleware, async (req, res) => {
    if (!requireSuperadmin(req, res)) return;
    const year = Number(req.body?.year);
    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
      return res.status(400).json({ error: 'Año no válido' });
    }
    try {
      const tasks = await listAdminTasks(100);
      const activePrecompile = tasks.find(task =>
        task.type === 'wrapped-precompile-all'
        && Number(task.details?.year) === year
        && !['completed', 'failed', 'cancelled', 'canceled'].includes(String(task.state).toLowerCase())
      );
      if (activePrecompile) {
        return res.status(409).json({ error: 'Espera a que termine la precompilación antes de cancelar la publicación.' });
      }

      const currentSchedule = await getWrappedReleaseSchedule(year);
      if (!currentSchedule.releaseAt || currentSchedule.cancelled) {
        return res.status(409).json({ error: 'No hay una publicación activa que cancelar.' });
      }

      const schedule = await cancelWrappedReleaseSchedule(year);
      const precompilations = await deleteWrappedPrecompilations(year);
      const cleanupErrors = [];
      let removedFiles = 0;
      for (const precompilation of precompilations) {
        try {
          if (await removeUnusedPrecompiledWrappedVideo(precompilation.video_filename)) removedFiles += 1;
        } catch (error) {
          cleanupErrors.push({ filename: precompilation.video_filename, error: error.message });
          console.error(`[WRAPPED] No se pudo eliminar el MP4 cancelado ${precompilation.video_filename}:`, error.message);
        }
      }
      if (cleanupErrors.length) {
        return res.status(500).json({
          error: 'La publicación se canceló, pero no se pudieron limpiar algunos archivos precompilados.',
          schedule,
          removed: precompilations.length,
          cleanupErrors,
        });
      }
      res.set('Cache-Control', 'no-store');
      res.json({
        schedule,
        removed: precompilations.length,
        removedFiles,
      });
    } catch (error) {
      console.error('[WRAPPED] No se pudo cancelar la publicación:', error.message);
      res.status(isDatabaseConnectionError(error) ? 503 : 500).json({
        error: isDatabaseConnectionError(error)
          ? 'La base de datos no responde; vuelve a intentarlo en unos instantes.'
          : 'No se pudo cancelar la publicación de Wrapped.',
      });
    }
  });

  app.delete('/web/admin/wrapped/precompiled', webAuthMiddleware, async (req, res) => {
    if (!requireSuperadmin(req, res)) return;
    const year = Number(req.body?.year);
    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
      return res.status(400).json({ error: 'Año no válido' });
    }
    try {
      const tasks = await listAdminTasks(100);
      const activePrecompile = tasks.find(task =>
        task.type === 'wrapped-precompile-all'
        && Number(task.details?.year) === year
        && !['completed', 'failed', 'cancelled', 'canceled'].includes(String(task.state).toLowerCase())
      );
      if (activePrecompile) {
        return res.status(409).json({ error: 'Espera a que termine la precompilación antes de eliminar sus vídeos.' });
      }

      const precompilations = await deleteWrappedPrecompilations(year);
      const cleanupErrors = [];
      let removedFiles = 0;
      for (const precompilation of precompilations) {
        try {
          if (await removeUnusedPrecompiledWrappedVideo(precompilation.video_filename)) removedFiles += 1;
        } catch (error) {
          cleanupErrors.push({ filename: precompilation.video_filename, error: error.message });
          console.error(`[WRAPPED] No se pudo eliminar el MP4 precompilado ${precompilation.video_filename}:`, error.message);
        }
      }
      if (cleanupErrors.length) {
        return res.status(500).json({
          error: 'Se eliminaron las referencias, pero no se pudieron limpiar algunos archivos.',
          removed: precompilations.length,
          cleanupErrors,
        });
      }
      res.json({
        year,
        removed: precompilations.length,
        removedFiles,
        message: precompilations.length
          ? `Se eliminaron ${precompilations.length} precompilaciones de ${year}.`
          : `No había precompilaciones guardadas para ${year}.`,
      });
    } catch (error) {
      console.error('[WRAPPED] No se pudieron eliminar las precompilaciones:', error.message);
      res.status(isDatabaseConnectionError(error) ? 503 : 500).json({
        error: isDatabaseConnectionError(error)
          ? 'La base de datos no responde; vuelve a intentarlo en unos instantes.'
          : 'No se pudieron eliminar las precompilaciones.',
      });
    }
  });

  app.post('/web/admin/wrapped/demo', webAuthMiddleware, async (req, res) => {
    if (!requireSuperadmin(req, res)) return;
    const userId = typeof req.body?.userId === 'string' ? req.body.userId : '';
    const year = Number(req.body?.year);
    if (!userId || !Number.isInteger(year) || year < 2000 || year > 2100) {
      return res.status(400).json({ error: 'Usuario o año no válido' });
    }
    try {
      const connection = await getConnection();
      const [users] = await connection.execute('SELECT id, username FROM users WHERE id = ? LIMIT 1', [userId]);
      if (!users[0]) return res.status(404).json({ error: 'Usuario no encontrado' });
      const snapshot = await getWrappedVideoSnapshot(userId, year);
      if (!snapshot) return res.status(404).json({ error: 'No hay datos para generar la demo' });

      const safeUsername = users[0].username.replace(/[^a-zA-Z0-9_-]/g, '_');
      const jobId = crypto.randomBytes(24).toString('hex');
      const job = {
        id: jobId,
        snapshot,
        outputPath: path.join(os.tmpdir(), `yfitops-wrapped-demo-${jobId}.mp4`),
        filename: `YFitops-Wrapped-${year}-${safeUsername}-demo.mp4`,
        status: 'queued',
        phase: 'queued',
        progress: 0,
        error: null,
        cleanupTimer: expireWrappedDemoJob(jobId),
      };
      wrappedDemoJobs.set(jobId, job);
      renderWrappedDemoJob(job);
      res.set('Cache-Control', 'no-store');
      res.status(202).json({
        jobId,
        status: job.status,
        phase: job.phase,
        progress: job.progress,
      });
    } catch (error) {
      console.error('[WRAPPED] No se pudo generar la demo de administración:', error.message);
      res.status(isDatabaseConnectionError(error) ? 503 : 500).json(isDatabaseConnectionError(error)
        ? { error: 'La base de datos no responde; vuelve a intentarlo en unos instantes.', code: 'DATABASE_UNAVAILABLE' }
        : { error: error.message || 'No se pudo generar la demo de Wrapped' });
    }
  });

  app.get('/web/admin/wrapped/demo/:jobId', webAuthMiddleware, (req, res) => {
    if (!requireSuperadmin(req, res)) return;
    const job = wrappedDemoJobs.get(req.params.jobId);
    if (!job) return res.status(404).json({ error: 'La demo ha caducado o no existe' });
    res.set('Cache-Control', 'no-store');
    res.json({
      jobId: job.id,
      status: job.status,
      phase: job.phase,
      progress: job.progress,
      error: job.error,
    });
  });

  app.get('/web/admin/wrapped/demo/:jobId/download', webAuthMiddleware, (req, res) => {
    if (!requireSuperadmin(req, res)) return;
    const job = wrappedDemoJobs.get(req.params.jobId);
    if (!job) return res.status(404).json({ error: 'La demo ha caducado o no existe' });
    if (job.status !== 'completed' || !job.outputPath) {
      return res.status(409).json({ error: 'La demo todavía se está renderizando' });
    }

    clearTimeout(job.cleanupTimer);
    res.set('Cache-Control', 'no-store');
    res.download(job.outputPath, job.filename, error => {
      cleanupWrappedDemoJob(job.id).catch(cleanupError => {
        console.error('[WRAPPED] No se pudo limpiar la demo descargada:', cleanupError.message);
      });
      if (error) {
        console.error('[WRAPPED] No se pudo enviar la demo MP4:', error.message);
        if (!res.headersSent) res.status(500).json({ error: 'No se pudo descargar la demo de Wrapped' });
      }
    });
  });

  app.get('/web/admin/notices', webAuthMiddleware, async (req, res) => {
    if (!requireSuperadmin(req, res)) return;
    res.json({ services: serviceNoticeServices(), notices: await listAdminNotices() });
  });

  app.get('/web/admin/performance', webAuthMiddleware, async (req, res) => {
    if (!requireSuperadmin(req, res)) return;
    const days = Number(req.query.days) || 30;
    if (![7, 30].includes(days)) return res.status(400).json({ error: 'El periodo debe ser de 7 o 30 días' });
    res.set('Cache-Control', 'no-store');
    res.json(await getPerformanceMetrics(days));
  });

  app.post('/web/admin/notices', webAuthMiddleware, async (req, res) => {
    if (!requireSuperadmin(req, res)) return;
    const id = await createServiceNotice(req.body);
    if (!id) return res.status(400).json({ error: 'Aviso o actualización no válidos' });
    res.status(201).json({ id });
  });

  app.put('/web/admin/notices/:id', webAuthMiddleware, async (req, res) => {
    if (!requireSuperadmin(req, res)) return;
    const updated = await updateServiceNotice(req.params.id, req.body);
    if (updated === null) return res.status(400).json({ error: 'Datos del aviso no válidos' });
    if (!updated) return res.status(404).json({ error: 'Aviso no encontrado' });
    res.json({ success: true });
  });

  app.post('/web/admin/notices/:id/updates', webAuthMiddleware, async (req, res) => {
    if (!requireSuperadmin(req, res)) return;
    const updated = await appendNoticeUpdate(req.params.id, req.body);
    if (updated === null) return res.status(400).json({ error: 'Estado o actualización no válidos' });
    if (!updated) return res.status(404).json({ error: 'Aviso no encontrado' });
    res.status(201).json({ success: true });
  });

  app.delete('/web/admin/notices/:id', webAuthMiddleware, async (req, res) => {
    if (!requireSuperadmin(req, res)) return;
    const deleted = await deleteServiceNotice(req.params.id);
    if (!deleted) return res.status(404).json({ error: 'Aviso no encontrado' });
    res.json({ success: true });
  });

  app.get('/web/admin/tasks', webAuthMiddleware, async (req, res) => {
    if (!requireSuperadmin(req, res)) return;
    res.json(await listAdminTasks(req.query.limit));
  });

  app.post('/web/admin/tasks/playlist-user-link/preview', webAuthMiddleware, (req, res, next) => {
    if (requireSuperadmin(req, res)) next();
  }, uploadMemoryCsv.single('csv'), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'Selecciona un archivo CSV.' });
    try {
      res.json(await previewCsvPlaylistLink(req.file.buffer));
    } catch (error) {
      res.status(error.status || 400).json({ error: error.message || 'No se pudo analizar el CSV.' });
    }
  });

  app.post('/web/admin/tasks/playlist-user-link', webAuthMiddleware, (req, res, next) => {
    if (requireSuperadmin(req, res)) next();
  }, uploadMemoryCsv.single('csv'), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'Selecciona un archivo CSV.' });
    try {
      const playlist = await createPlaylistFromCsv({
        buffer: req.file.buffer,
        userId: req.body.userId,
        name: req.body.name,
      });
      res.status(201).json(playlist);
    } catch (error) {
      res.status(error.status || 500).json({
        error: error.message || 'No se pudo crear la playlist.',
        ...(error.preview ? { preview: error.preview } : {}),
      });
    }
  });

  app.get('/web/admin/tasks/:id', webAuthMiddleware, async (req, res) => {
    if (!requireSuperadmin(req, res)) return;
    const task = await getAdminTask(req.params.id);
    if (!task) return res.status(404).json({ error: 'Tarea no encontrada' });
    res.json(task);
  });

  app.post('/web/admin/tasks/:id/control', webAuthMiddleware, async (req, res) => {
    if (!requireSuperadmin(req, res)) return;
    try {
      const task = await controlAdminTask(req.params.id, req.body?.action);
      if (!task) return res.status(404).json({ error: 'Tarea no encontrada' });
      res.json(task);
    } catch (error) {
      if (!error.status || error.status >= 500) {
        console.error('[ADMIN-TASK] No se pudo controlar la tarea:', error);
      }
      res.status(error.status || 500).json({ error: error.message || 'No se pudo controlar la tarea.' });
    }
  });

  app.post('/web/admin/tasks/uploads', webAuthMiddleware, measureRequest('upload', 'web'), (req, res, next) => {
    if (requireSuperadmin(req, res)) next();
  }, upload.array('audio', 20), async (req, res) => {
    const task = await startBatchUploadTask(req.files || []);
    if (!task) return res.status(400).json({ error: 'Selecciona entre 1 y 20 archivos de audio' });
    res.status(202).json(task);
  });

  app.post('/web/admin/tasks/mp3-renames', webAuthMiddleware, measureRequest('upload', 'web'), (req, res, next) => {
    if (requireSuperadmin(req, res)) next();
  }, uploadMemoryCsv.single('csv'), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'Selecciona un archivo CSV.' });
    let importData;
    try {
      importData = parseMp3RenameCsv(req.file.buffer);
    } catch (error) {
      return res.status(400).json({ error: error.message });
    }
    const task = await startMp3RenameImportTask(importData);
    if (!task) return res.status(400).json({ error: 'El CSV debe contener entre 1 y 10.000 operaciones.' });
    res.status(202).json(task);
  });

  app.post('/web/admin/tasks', webAuthMiddleware, async (req, res) => {
    if (!requireSuperadmin(req, res)) return;
    const type = req.body?.type;
    const options = type === 'wrapped-precompile-all'
      ? { year: Number(req.body?.year), trigger: 'manual' }
      : {};
    if (type === 'wrapped-precompile-all' && (!Number.isInteger(options.year) || options.year < 2000 || options.year > 2100)) {
      return res.status(400).json({ error: 'Año de Wrapped no válido' });
    }
    if (type === 'wrapped-precompile-all') {
      const schedule = await getWrappedReleaseSchedule(options.year);
      if (schedule.cancelled) {
        return res.status(409).json({ error: 'La publicación de Wrapped está cancelada.' });
      }
    }
    const task = await startAdminTask(type, options);
    if (!task) return res.status(400).json({ error: 'Tipo de tarea no válido' });
    res.status(202).json(task);
  });

  app.post('/web/login', async (req, res) => {
    const { username, password } = req.body;
    if (!username || !password) return res.status(400).json({ error: 'Faltan datos' });
    const users = await readUsers();
    const user = users.find(u => u.username === username);
    const verification = user ? await verifyPassword(password, user.password) : { valid: false };
    if (!verification.valid) return res.status(401).json({ error: 'Credenciales incorrectas' });
    if (await rejectUnavailableLogin(user, res)) return;
    if (verification.upgradedHash) {
      user.password = verification.upgradedHash;
      await writeUsers(users);
    }
    if (user.mustChangePassword) {
      return res.json({ mustChangePassword: true, username: user.username });
    }
    const role = getUserRole(user);
    const sessionId = await createDeviceSession(
      user.id,
      'web',
      normalizeDeviceName(req.body.deviceName, 'Web')
    );
    const token = jwt.sign(
      { username, id: user.id, role, authVersion: user.authVersion || 0, sessionId },
      WEB_JWT_SECRET,
      { expiresIn: '3d' }
    );
    res.cookie('web_token', token, { httpOnly: true, secure: false, maxAge: 3 * 24 * 60 * 60 * 1000, sameSite: 'lax' });
    res.json({ success: true, username, role });
  });

  app.post('/web/password/change', async (req, res) => {
    const { username, currentPassword, newPassword, confirmPassword } = req.body;
    if (![username, currentPassword, newPassword, confirmPassword].every(value => typeof value === 'string' && value)) {
      return res.status(400).json({ error: 'Faltan datos para cambiar la contraseña' });
    }
    const users = await readUsers();
    const user = users.find(item => item.username === username);
    if (!user) return res.status(401).json({ error: 'Usuario o contraseña temporal incorrectos' });
    if (await rejectUnavailableLogin(user, res)) return;
    const result = await changeRequiredPassword(users, user, currentPassword, newPassword, confirmPassword);
    if (result.error) return res.status(result.status).json({ error: result.error });
    const role = getUserRole(user);
    const sessionId = await createDeviceSession(
      user.id,
      'web',
      normalizeDeviceName(req.body.deviceName, 'Web')
    );
    const token = jwt.sign(
      { username: user.username, id: user.id, role, authVersion: user.authVersion, sessionId },
      WEB_JWT_SECRET,
      { expiresIn: '3d' }
    );
    res.cookie('web_token', token, { httpOnly: true, secure: false, maxAge: 3 * 24 * 60 * 60 * 1000, sameSite: 'lax' });
    res.json({ success: true, username: user.username, role });
  });

  app.post('/web/logout', (req, res) => {
    res.clearCookie('web_token');
    res.json({ success: true });
  });

  app.get('/web/public-config', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ contactEmail: CONTACTO });
  });

  app.get('/web/maintenance/status', async (_req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(await getMaintenanceStatus());
  });

  app.get('/web/admin/maintenance', webAuthMiddleware, async (req, res) => {
    if (!requireSuperadmin(req, res)) return;
    res.set('Cache-Control', 'no-store');
    res.json(await getMaintenanceStatus());
  });

  app.put('/web/admin/maintenance', webAuthMiddleware, async (req, res) => {
    if (!requireSuperadmin(req, res)) return;
    const validation = validateMaintenanceUpdate(req.body);
    if (validation.error) return res.status(400).json({ error: validation.error });
    res.json(await updateMaintenanceStatus(validation.value));
  });

  app.get('/web/me', webAuthMiddleware, async (req, res) => {
    try {
      const connection = await getConnection();
      res.set('Cache-Control', 'no-store');
      const [profileRows] = await connection.execute(
        'SELECT avatar_url FROM user_profiles WHERE user_id = ?',
        [req.webUser.id]
      );
      res.json({
        username: req.webUser.username,
        role: req.webUser.role,
        avatarUrl: profileRows[0]?.avatar_url || null,
      });
    } catch (error) {
      console.error('[WEB] Error cargando el perfil de sesión:', error.message);
      res.status(500).json({ error: 'No se pudo cargar el perfil' });
    }
  });

  app.get('/web/admin/playlists', webAuthMiddleware, async (req, res) => {
    if (!requireSuperadmin(req, res)) return;
    try {
      scanSongsOnStartup().catch(error => {
        console.error('[ADMIN] Error sincronizando el catálogo global:', error.message);
      });
      res.json(await readAdminPlaylists());
    } catch (error) {
      console.error('[ADMIN] Error obteniendo playlists:', error.message);
      res.status(500).json({ error: 'Error al obtener las playlists' });
    }
  });

  app.get('/web/admin/playlists/global/songs', webAuthMiddleware, async (req, res) => {
    if (!requireSuperadmin(req, res)) return;
    const rawOffset = req.query.offset === undefined ? '0' : String(req.query.offset);
    const rawLimit = req.query.limit === undefined ? '100' : String(req.query.limit);
    if (!/^\d+$/.test(rawOffset) || !/^\d+$/.test(rawLimit)) {
      return res.status(400).json({ error: 'La paginación solicitada no es válida' });
    }

    const offset = Number(rawOffset);
    const limit = Math.min(Number(rawLimit), 200);
    if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(limit) || limit < 1) {
      return res.status(400).json({ error: 'La paginación solicitada no es válida' });
    }
    const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 200) : '';
    const where = search ? 'WHERE title LIKE ? OR artist LIKE ? OR album LIKE ? OR filename LIKE ? OR genre LIKE ?' : '';
    const searchPattern = `%${search}%`;
    const pool = await getConnection();
    const [countRows] = await pool.query(
      `SELECT COUNT(*) AS total FROM songs ${where}`,
      search ? [searchPattern, searchPattern, searchPattern, searchPattern, searchPattern] : []
    );
    const [rows] = await pool.query(
      `SELECT id, title, artist, genre, album, duration, filename, url, cover_url, upload_date
       FROM songs ${where}
       ORDER BY title, id
       LIMIT ${limit} OFFSET ${offset}`,
      search
        ? [searchPattern, searchPattern, searchPattern, searchPattern, searchPattern]
        : []
    );
    res.set('Cache-Control', 'no-store');
    res.json({
      songs: rows.map(song => ({
        id: song.id,
        title: song.title,
        artist: song.artist,
        genre: song.genre || '',
        album: song.album,
        duration: song.duration,
        filename: song.filename,
        url: song.url,
        coverUrl: song.cover_url || null,
        uploadDate: song.upload_date,
      })),
      total: Number(countRows[0]?.total) || 0,
      offset,
      limit,
    });
  });

  app.get('/web/admin/playlists/:type/:playlistId/mp3-filenames.csv', webAuthMiddleware, async (req, res) => {
    if (!requireSuperadmin(req, res)) return;
    const type = playlistType(req.params.type);
    if (!type) return res.status(400).json({ error: 'Tipo de playlist inválido' });
    try {
      let playlistName;
      let songs;
      if (type === 'global') {
        if (req.params.playlistId !== 'global') return res.status(404).json({ error: 'Playlist no encontrada' });
        playlistName = 'Biblioteca global';
        const pool = await getConnection();
        const [rows] = await pool.query('SELECT artist, filename, genre FROM songs ORDER BY title, id');
        songs = rows;
      } else {
        const playlist = await findAdminPlaylist(type, req.params.playlistId);
        if (!playlist) return res.status(404).json({ error: 'Playlist no encontrada' });
        playlistName = playlist.name;
        songs = playlist.songs || [];
        if (type === 'folder') {
          const songIds = [...new Set(songs.map(song => song?.globalSongId ?? song?.id)
            .filter(id => id !== undefined && id !== null)
            .map(String))];
          const genresById = new Map();
          for (let offset = 0; offset < songIds.length; offset += 500) {
            const batch = songIds.slice(offset, offset + 500);
            const placeholders = batch.map(() => '?').join(', ');
            const pool = await getConnection();
            const [rows] = await pool.execute(
              `SELECT id, genre FROM songs WHERE id IN (${placeholders})`,
              batch
            );
            for (const row of rows) genresById.set(String(row.id), row.genre || '');
          }
          songs = songs.map(song => ({
            ...song,
            genre: song.genre || genresById.get(String(song?.globalSongId ?? song?.id)) || '',
          }));
        }
      }

      const mp3Songs = songs
        .filter(song => typeof song?.filename === 'string' && path.extname(song.filename).toLowerCase() === '.mp3')
        .map(song => [song.artist || '', path.basename(song.filename), song.genre || '']);
      const attachmentBase = String(playlistName || 'playlist')
        .normalize('NFC')
        .replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/[. ]+$/g, '')
        .slice(0, 100) || 'playlist';
      const csv = [['artista', 'nombre_mp3', 'generos'], ...mp3Songs]
        .map(row => row.map(csvField).join(';'))
        .join('\r\n');
      res.set('Content-Type', 'text/csv; charset=utf-8');
      res.attachment(`${attachmentBase}-mp3.csv`);
      res.send(`\uFEFF${csv}\r\n`);
    } catch (error) {
      console.error('[ADMIN] Error generando la lista de nombres MP3:', error.message);
      res.status(500).json({ error: 'No se pudo generar el archivo de nombres MP3' });
    }
  });

  app.get('/web/admin/playlists/scan-status', webAuthMiddleware, (req, res) => {
    if (!requireSuperadmin(req, res)) return;
    if (getSongScanStatus().status === 'idle') {
      scanSongsOnStartup().catch(error => {
        console.error('[ADMIN] Error sincronizando el catálogo global:', error.message);
      });
    }
    res.set('Cache-Control', 'no-store');
    res.json(getSongScanStatus());
  });

  app.get('/web/admin/playlists/folder/:id/link-status', webAuthMiddleware, (req, res) => {
    if (!requireSuperadmin(req, res)) return;
    res.set('Cache-Control', 'no-store');
    res.json(folderPlaylistLinkStatuses.get(String(req.params.id)) || {
      status: 'idle',
      phase: null,
      totalFiles: null,
      processedFiles: null,
      elapsedSeconds: 0,
      etaSeconds: null,
      error: null,
    });
  });

  app.post('/web/admin/playlists/folder/:id/link', webAuthMiddleware, async (req, res) => {
    if (!requireSuperadmin(req, res)) return;
    const scanStatus = getSongScanStatus();
    if (scanStatus.status !== 'complete') {
      return res.status(409).json({
        error: scanStatus.status === 'error'
          ? 'La sincronización de la biblioteca global falló. Revisa los registros del servidor antes de vincular.'
          : 'Espera a que termine la sincronización de la biblioteca global antes de vincular.',
      });
    }
    const progress = createFolderPlaylistLinkProgress(req.params.id);
    progress.publish({ phase: 'link-preparing', processed: 0, total: 1 });
    try {
      const result = await linkFolderPlaylistToUser({
        folderPlaylistId: req.params.id,
        userId: req.body?.userId,
        visibility: req.body?.visibility,
        onProgress: update => progress.publish({
          phase: `link-${update.phase}`,
          processed: update.processed,
          total: update.total,
        }),
      });
      progress.publish({ status: 'complete', phase: 'complete', processed: 1, total: 1 });
      res.status(result.created ? 201 : 200).json(result);
    } catch (error) {
      const current = progress.latest();
      progress.publish({
        status: 'error',
        phase: current.phase,
        processed: current.processedFiles,
        total: current.totalFiles,
        error: error.message,
      });
      const status = Number.isInteger(error.status) ? error.status : 500;
      if (status >= 500) console.error('[ADMIN] Error vinculando playlist antigua:', error.message);
      res.status(status).json({ error: error.message || 'No se pudo vincular la playlist' });
    }
  });

  app.delete('/web/admin/playlists/folder/:id/link', webAuthMiddleware, async (req, res) => {
    if (!requireSuperadmin(req, res)) return;
    let connection;
    try {
      const pool = await getConnection();
      connection = await pool.getConnection();
      await connection.beginTransaction();
      const [imports] = await connection.execute(
        'SELECT playlist_id FROM folder_playlist_imports WHERE folder_playlist_id = ? FOR UPDATE',
        [req.params.id]
      );
      if (!imports[0]) {
        await connection.rollback();
        return res.status(404).json({ error: 'Esta playlist de carpeta no tiene un vínculo que eliminar' });
      }

      const playlistId = imports[0].playlist_id;
      await connection.execute('DELETE FROM playlist_collaborators WHERE playlist_id = ?', [playlistId]);
      await connection.execute('DELETE FROM playlist_access WHERE playlist_id = ?', [playlistId]);
      await connection.execute('DELETE FROM folder_playlist_imports WHERE folder_playlist_id = ?', [req.params.id]);
      const [deletedPlaylists] = await connection.execute('DELETE FROM playlists WHERE id = ?', [playlistId]);
      if (deletedPlaylists.affectedRows !== 1) {
        throw new Error('No se encontró la playlist virtual asociada al vínculo');
      }
      await connection.execute(
        `UPDATE folder_playlists
         SET source = 'folder', updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [req.params.id]
      );
      await connection.commit();
      folderPlaylistLinkStatuses.delete(String(req.params.id));
      res.json({ success: true, sourceFolderPreserved: true });
    } catch (error) {
      if (connection) {
        await connection.rollback().catch(rollbackError => {
          console.error('[ADMIN] No se pudo revertir la eliminación del vínculo:', rollbackError.message);
        });
      }
      console.error('[ADMIN] Error eliminando el vínculo de playlist:', error.message);
      res.status(500).json({ error: 'No se pudo eliminar el vínculo de la playlist' });
    } finally {
      connection?.release();
    }
  });

  app.post('/web/admin/playlists/:type/:id/songs', webAuthMiddleware, (req, res, next) => {
    if (!requireSuperadmin(req, res)) return;
    const type = playlistType(req.params.type);
    if (!type) return res.status(400).json({ error: 'Tipo de playlist inválido' });
    if (type === 'folder') {
      return res.status(400).json({ error: 'Las colecciones antiguas solo pueden vincularse; sube canciones a la biblioteca global' });
    }
    next();
  }, measureRequest('upload', 'web'), upload.single('audio'), async (req, res) => {
    const type = playlistType(req.params.type);
    if (!type || !req.file) return res.status(400).json({ error: 'Archivo de audio requerido' });

    const audioPath = req.file.path || path.join(CANCIONES_DIR, req.file.filename);
    const suppliedMetadata = {};
    for (const [field, maxLength] of [['title', 500], ['artist', 255], ['album', 255], ['genre', 255]]) {
      if (!Object.prototype.hasOwnProperty.call(req.body || {}, field)) continue;
      const value = req.body[field];
      if (typeof value !== 'string') {
        await fsp.rm(audioPath, { force: true }).catch(error => {
          console.error('[ADMIN] No se pudo limpiar el audio rechazado:', error.message);
        });
        return res.status(400).json({ error: `El campo ${field} no es válido` });
      }
      suppliedMetadata[field] = value.trim();
      if (suppliedMetadata[field].length > maxLength || (field === 'title' && !suppliedMetadata[field])) {
        await fsp.rm(audioPath, { force: true }).catch(error => {
          console.error('[ADMIN] No se pudo limpiar el audio rechazado:', error.message);
        });
        return res.status(400).json({
          error: field === 'title'
            ? 'El título es obligatorio y no puede superar los 500 caracteres'
            : `El campo ${field} no puede superar los ${maxLength} caracteres`,
        });
      }
    }

    let currentAudioPath = audioPath;
    let song;
    let connection;
    let transactionStarted = false;
    let committed = false;
    try {
      const playlist = await findAdminPlaylist(type, req.params.id);
      if (!playlist) {
        await fsp.rm(audioPath, { force: true });
        return res.status(404).json({ error: 'Playlist no encontrada' });
      }
      song = await processAudioFile(req.file.filename);
      const hasField = field => Object.prototype.hasOwnProperty.call(suppliedMetadata, field);
      const pool = await getConnection();
      const updatedSong = {
        ...song,
        title: hasField('title') ? suppliedMetadata.title : song.title,
        artist: hasField('artist') ? suppliedMetadata.artist : song.artist,
        album: hasField('album')
          ? suppliedMetadata.album
          : type === 'global' ? song.album : song.album || playlist.name,
        genre: hasField('genre') ? suppliedMetadata.genre : song.genre || '',
      };
      const audioMetadataChanged = updatedSong.title !== song.title
        || updatedSong.artist !== song.artist
        || updatedSong.album !== song.album;
      if (path.extname(req.file.filename).toLowerCase() === '.mp3') {
        if (audioMetadataChanged) await writeMp3Metadata(currentAudioPath, updatedSong);
        const preferredFilename = buildMp3Filename(updatedSong, req.file.filename);
        const renamed = await renameFileToUniqueName(currentAudioPath, preferredFilename);
        currentAudioPath = renamed.path;
        updatedSong.filename = renamed.filename;
        updatedSong.url = `/canciones/${encodeURIComponent(renamed.filename)}`;
      }

      connection = await pool.getConnection();
      await connection.beginTransaction();
      transactionStarted = true;
      if (type === 'global') {
        await connection.execute(
          'INSERT INTO songs (id, title, artist, genre, album, duration, filename, url, cover_url, upload_date) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [updatedSong.id, updatedSong.title, updatedSong.artist, updatedSong.genre || '', updatedSong.album, updatedSong.duration, updatedSong.filename, updatedSong.url, updatedSong.coverUrl || null, formatDateForMySQL(updatedSong.uploadDate)]
        );
      } else {
        const [existing] = await connection.execute('SELECT id FROM songs WHERE id = ?', [song.id]);
        if (existing.length) {
          const error = new Error('La canción ya existe');
          error.status = 409;
          throw error;
        }
        await connection.execute(
          'INSERT INTO songs (id, title, artist, genre, album, duration, filename, url, cover_url, upload_date) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [updatedSong.id, updatedSong.title, updatedSong.artist, updatedSong.genre || '', updatedSong.album, updatedSong.duration, updatedSong.filename, updatedSong.url, updatedSong.coverUrl || null, formatDateForMySQL(updatedSong.uploadDate)]
        );
        const songs = [...playlist.songs, updatedSong];
        const storedSongs = songs.map(item => String(item.id));
        await connection.execute(
          'UPDATE playlists SET songs = ? WHERE id = ?',
          [JSON.stringify(storedSongs), playlist.id]
        );
      }
      await connection.commit();
      committed = true;
      transactionStarted = false;
      console.log(`[DB] Añadida "${updatedSong.title}" a playlist "${playlist.name}"`);
      res.status(201).json(updatedSong);
    } catch (error) {
      console.error('[ADMIN] Error subiendo canción a playlist:', error.message);
      if (transactionStarted && connection) {
        try {
          await connection.rollback();
        } catch (rollbackError) {
          console.error('[ADMIN] Error revirtiendo la subida de canción:', rollbackError.message);
        }
      }
      if (!committed) {
        await fsp.rm(currentAudioPath, { force: true }).catch(cleanupError => {
          console.error('[ADMIN] No se pudo limpiar el audio tras fallar la subida:', cleanupError.message);
        });
        if (song?.id) {
          await fsp.rm(path.join(CANCIONES_DIR, `${song.id}.jpg`), { force: true }).catch(cleanupError => {
            console.error('[ADMIN] No se pudo limpiar la portada incrustada tras fallar la subida:', cleanupError.message);
          });
        }
      }
      res.status(error.status || 500).json({
        error: error.status === 409 ? error.message : 'No se pudo añadir la canción',
      });
    } finally {
      connection?.release();
    }
  });

  app.put('/web/admin/playlists/:type/:id', webAuthMiddleware, async (req, res) => {
    if (!requireSuperadmin(req, res)) return;
    const type = playlistType(req.params.type);
    const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
    if (!type || type === 'global' || !name) return res.status(400).json({ error: 'Nombre de playlist inválido' });

    try {
      const playlist = await findAdminPlaylist(type, req.params.id);
      if (!playlist) return res.status(404).json({ error: 'Playlist no encontrada' });
      const pool = await getConnection();

      if (type === 'manual') {
        await pool.execute('UPDATE playlists SET name = ? WHERE id = ?', [name, playlist.id]);
      } else {
        const folderName = safeFileName(playlist.folderName);
        const nextFolderName = safeFileName(name);
        if (!folderName || !nextFolderName) return res.status(400).json({ error: 'Nombre de carpeta inválido' });
        if (folderName !== nextFolderName) {
          await fsp.rename(path.join(PLAYLIST_DIR, folderName), path.join(PLAYLIST_DIR, nextFolderName));
        }
        const songs = (playlist.songs || []).map(song => ({
          ...song,
          album: song.album === playlist.name ? name : song.album,
          url: `/playlist/${encodeURIComponent(nextFolderName)}/${encodeURIComponent(song.filename)}`,
          coverUrl: song.coverUrl?.startsWith(`/playlist/${encodeURIComponent(folderName)}/`)
            ? song.coverUrl.replace(`/playlist/${encodeURIComponent(folderName)}/`, `/playlist/${encodeURIComponent(nextFolderName)}/`)
            : song.coverUrl,
        }));
        const coverUrl = playlist.coverUrl?.startsWith(`/playlist/${encodeURIComponent(folderName)}/`)
          ? playlist.coverUrl.replace(`/playlist/${encodeURIComponent(folderName)}/`, `/playlist/${encodeURIComponent(nextFolderName)}/`)
          : playlist.coverUrl;
        await pool.execute(
          'UPDATE folder_playlists SET name = ?, folder_name = ?, songs = ?, cover_url = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
          [name, nextFolderName, JSON.stringify(songs), coverUrl || null, playlist.id]
        );
      }

      console.log(`[DB] Playlist ${type === 'folder' ? 'renombrada' : 'editada'}: "${playlist.name}" → "${name}"`);
      res.json(await findAdminPlaylist(type, playlist.id));
    } catch (error) {
      console.error('[ADMIN] Error actualizando playlist:', error.message);
      res.status(500).json({ error: 'No se pudo actualizar la playlist' });
    }
  });

  app.post('/web/admin/playlists/:type/:id/cover', webAuthMiddleware, uploadMemoryImage.single('cover'), async (req, res) => {
    if (!requireSuperadmin(req, res)) return;
    const type = playlistType(req.params.type);
    if (!type || type === 'global' || !req.file) return res.status(400).json({ error: 'Imagen requerida' });

    try {
      const playlist = await findAdminPlaylist(type, req.params.id);
      if (!playlist) return res.status(404).json({ error: 'Playlist no encontrada' });
      const previousCoverUrl = playlist.coverUrl;
      let coverUrl;
      let filePath;
      if (type === 'folder') {
        const folderName = safeFileName(playlist.folderName);
        if (!folderName) return res.status(400).json({ error: 'Carpeta inválida' });
        filePath = path.join(PLAYLIST_DIR, folderName, 'cover.webp');
        coverUrl = `/playlist/${encodeURIComponent(folderName)}/cover.webp`;
      } else {
        filePath = path.join(PORTADAS_DIR, 'admin-playlists', `${playlist.id}.webp`);
        coverUrl = `/portadas/admin-playlists/${encodeURIComponent(`${playlist.id}.webp`)}`;
      }
      await fsp.mkdir(path.dirname(filePath), { recursive: true });
      const webpBuffer = await convertImageToWebp(req.file.buffer, req.file.originalname);
      await fsp.writeFile(filePath, webpBuffer);
      const pool = await getConnection();
      await pool.execute(`UPDATE ${type === 'folder' ? 'folder_playlists' : 'playlists'} SET cover_url = ? WHERE id = ?`, [coverUrl, playlist.id]);
      await cleanupUnusedSongCovers(coverUrlForCleanup(previousCoverUrl));
      console.log(`[PORTADA] Actualizada para playlist "${playlist.name}" (${coverUrl})`);
      res.json(await findAdminPlaylist(type, playlist.id));
    } catch (error) {
      console.error('[ADMIN] Error convirtiendo/subiendo portada:', error.message);
      res.status(500).json({ error: 'No se pudo convertir la portada a WebP. Comprueba que ffmpeg esté instalado.' });
    }
  });

  app.put('/web/admin/playlists/:type/:playlistId/songs/:songId', webAuthMiddleware, async (req, res) => {
    if (!requireSuperadmin(req, res)) return;
    const type = playlistType(req.params.type);
    const hasTitle = typeof req.body.title === 'string';
    const hasArtist = typeof req.body.artist === 'string';
    const hasAlbum = typeof req.body.album === 'string';
    const hasGenre = typeof req.body.genre === 'string';
    if (!type || (!hasTitle && !hasArtist && !hasAlbum && !hasGenre)) {
      return res.status(400).json({ error: 'Debes proporcionar al menos un campo para editar' });
    }
    const title = hasTitle ? req.body.title.trim() : undefined;
    const artist = hasArtist ? req.body.artist.trim() : undefined;
    const album = hasAlbum ? req.body.album.trim() : undefined;
    const genre = hasGenre ? req.body.genre.trim() : undefined;
    if (title !== undefined && !title) return res.status(400).json({ error: 'El título no puede estar vacío' });
    if (title?.length > 500 || artist?.length > 255 || album?.length > 255 || genre?.length > 255) {
      return res.status(400).json({ error: 'El título, artista, álbum o género supera la longitud permitida' });
    }

    try {
      const playlist = await findAdminPlaylist(type, req.params.playlistId);
      const song = await findAdminPlaylistSong(type, playlist, req.params.songId);
      if (!song) return res.status(404).json({ error: 'Canción no encontrada' });
      const filename = safeFileName(song.filename);
      if (!filename) return res.status(400).json({ error: 'El archivo de la canción no es válido' });
      const migratedFolderSong = type === 'folder' && Boolean(song.globalSongId);
      const folderName = type === 'folder' ? safeFileName(playlist.folderName) : null;
      if (type === 'folder' && !folderName) {
        return res.status(400).json({ error: 'La carpeta de la canción no es válida' });
      }
      const updatedSong = {
        ...song,
        ...(title !== undefined ? { title } : {}),
        ...(artist !== undefined ? { artist } : {}),
        ...(album !== undefined ? { album } : {}),
        ...(genre !== undefined ? { genre } : {}),
      };
      const audioMetadataChanged = updatedSong.title !== song.title
        || updatedSong.artist !== song.artist
        || updatedSong.album !== song.album;
      const audioDirectory = type === 'folder' && !migratedFolderSong
        ? path.join(PLAYLIST_DIR, folderName)
        : CANCIONES_DIR;
      const audioFilePath = path.join(audioDirectory, filename);
      const updateMp3Tags = audioMetadataChanged && path.extname(filename).toLowerCase() === '.mp3';
      const preferredFilename = updateMp3Tags
        ? buildMp3Filename(updatedSong, filename)
        : filename;
      const renameMp3 = updateMp3Tags
        && preferredFilename.toLowerCase() !== filename.toLowerCase();
      const mediaUrlFor = fileName => type === 'folder' && !migratedFolderSong
        ? `/playlist/${encodeURIComponent(folderName)}/${encodeURIComponent(fileName)}`
        : `/canciones/${encodeURIComponent(fileName)}`;
      updatedSong.filename = renameMp3 ? preferredFilename : filename;
      updatedSong.url = mediaUrlFor(updatedSong.filename);
      if (audioMetadataChanged || !updatedSong.coverUrl) {
        try {
          const refreshedCover = await findOrDownloadCover(
            updatedSong.filename,
            updatedSong.title,
            updatedSong.artist || 'Desconocido',
            '',
            { refresh: audioMetadataChanged }
          );
          if (refreshedCover) updatedSong.coverUrl = refreshedCover;
        } catch (error) {
          console.error(`[PORTADA] Error buscando portada tras editar "${updatedSong.title}":`, error.message);
        }
      }
      const pool = await getConnection();
      const connection = await pool.getConnection();
      let tagsUpdated = false;
      let fileRenamed = false;
      let renamedAudioPath = null;
      try {
        await connection.beginTransaction();
        if (updateMp3Tags) {
          await writeMp3Metadata(audioFilePath, updatedSong);
          tagsUpdated = true;
        }
        if (renameMp3) {
          const renamed = await renameFileToUniqueName(audioFilePath, preferredFilename);
          renamedAudioPath = renamed.path;
          fileRenamed = true;
          updatedSong.filename = renamed.filename;
          updatedSong.url = mediaUrlFor(renamed.filename);
        }
        for (const { table, hasUpdatedAt } of [
          { table: 'playlists', hasUpdatedAt: false },
          { table: 'folder_playlists', hasUpdatedAt: true },
        ]) {
          const [rows] = await connection.execute(`SELECT id, songs FROM ${table}`);
          for (const row of rows) {
            const storedSongs = typeof row.songs === 'string' ? JSON.parse(row.songs || '[]') : row.songs;
            if (!Array.isArray(storedSongs)) {
              throw new Error(`La lista de canciones de ${table} ${row.id} no es válida`);
            }
            let found = false;
            const nextSongs = storedSongs.map(item => {
              if (String(item.id) !== String(song.id)) return item;
              found = true;
              return {
                ...item,
                title: updatedSong.title,
                artist: updatedSong.artist,
                genre: updatedSong.genre || '',
                album: updatedSong.album,
                coverUrl: updatedSong.coverUrl,
                filename: updatedSong.filename,
                url: updatedSong.url,
              };
            });
            if (found) {
              await connection.execute(
                `UPDATE ${table} SET songs = ?${hasUpdatedAt ? ', updated_at = CURRENT_TIMESTAMP' : ''} WHERE id = ?`,
                [JSON.stringify(nextSongs), row.id]
              );
            }
          }
        }
        if (type !== 'folder' || migratedFolderSong) {
          await connection.execute(
            'UPDATE songs SET title = ?, artist = ?, genre = ?, album = ?, cover_url = ?, filename = ?, url = ? WHERE id = ?',
            [updatedSong.title || '', updatedSong.artist || '', updatedSong.genre || '', updatedSong.album || '', updatedSong.coverUrl || null, updatedSong.filename, updatedSong.url, song.id]
          );
        }
        await connection.commit();
      } catch (error) {
        try {
          await connection.rollback();
        } catch (rollbackError) {
          console.error('[ADMIN] Error revirtiendo cambios de metadatos:', rollbackError.message);
        }
        if (tagsUpdated) {
          if (fileRenamed) {
            try {
              await fsp.link(renamedAudioPath, audioFilePath);
            } catch (restoreError) {
              console.error('[ADMIN] No se pudo restaurar el nombre original del MP3:', restoreError.message);
              throw new Error('Falló la actualización de la base de datos y no se pudo restaurar el nombre original del MP3.');
            }
          }
          try {
            await writeMp3Metadata(audioFilePath, song);
          } catch (restoreError) {
            console.error('[ADMIN] No se pudieron restaurar las etiquetas MP3 tras fallar la base de datos:', restoreError.message);
            throw new Error('Falló la actualización de la base de datos y no se pudieron restaurar las etiquetas MP3.');
          }
          if (fileRenamed) {
            try {
              await fsp.unlink(renamedAudioPath);
            } catch (restoreError) {
              console.error('[ADMIN] No se pudo retirar el nombre nuevo del MP3 tras revertir la base de datos:', restoreError.message);
              throw new Error('La base de datos se revirtió, pero no se pudo limpiar el nombre nuevo del MP3.');
            }
          }
        }
        throw error;
      } finally {
        connection.release();
      }
      console.log(`[DB] Metadatos editados para "${song.title}" en playlist "${playlist.name}"`);
      if (fileRenamed) {
        console.log(`[AUDIO] MP3 renombrado a "${updatedSong.filename}"`);
      }
      if (updatedSong.coverUrl && updatedSong.coverUrl !== song.coverUrl) {
        console.log(`[PORTADA] Asignada a "${updatedSong.title}" tras editar sus metadatos (${updatedSong.coverUrl})`);
      }
      res.json(updatedSong);
    } catch (error) {
      console.error('[ADMIN] Error editando metadatos de canción:', error.message);
      const message = error.code === 'EEXIST'
        ? 'Ya existe un archivo con ese nombre y no se pudo reservar un nombre alternativo.'
        : error.message.includes('etiquetas ID3')
          ? 'No se pudieron guardar las etiquetas internas del MP3; comprueba que ffmpeg esté instalado.'
          : error.message.includes('restaurar')
            ? error.message
            : 'No se pudieron editar los metadatos de la canción';
      res.status(500).json({ error: message });
    }
  });

  app.post('/web/admin/playlists/:type/:playlistId/songs/:songId/cover', webAuthMiddleware, uploadMemoryImage.single('cover'), async (req, res) => {
    if (!requireSuperadmin(req, res)) return;
    const type = playlistType(req.params.type);
    if (!type || !req.file) return res.status(400).json({ error: 'Imagen requerida' });

    try {
      const playlist = await findAdminPlaylist(type, req.params.playlistId);
      const song = await findAdminPlaylistSong(type, playlist, req.params.songId);
      if (!song) return res.status(404).json({ error: 'Canción no encontrada' });
      const previousCoverUrl = song.coverUrl;
      const filename = sharedCoverFilename(song.title, song.artist);
      const filePath = path.join(PORTADAS_DIR, filename);
      const coverUrl = `/portadas/${encodeURIComponent(filename)}`;
      const webpBuffer = await convertImageToWebp(req.file.buffer, req.file.originalname);
      await fsp.writeFile(filePath, webpBuffer);
      const migratedFolderSong = type === 'folder' && Boolean(song.globalSongId);
      if (type === 'global' || migratedFolderSong) {
        const pool = await getConnection();
        await pool.execute('UPDATE songs SET cover_url = ? WHERE id = ?', [coverUrl, song.id]);
        if (type === 'global') {
          await cleanupUnusedSongCovers(coverUrlForCleanup(previousCoverUrl));
          console.log(`[PORTADA] Actualizada para "${song.title}" (${coverUrl})`);
          return res.json({ ...song, coverUrl });
        }
      }
      if (type === 'manual') {
        const pool = await getConnection();
        await pool.execute('UPDATE songs SET cover_url = ? WHERE id = ?', [coverUrl, song.id]);
        await cleanupUnusedSongCovers(coverUrlForCleanup(previousCoverUrl));
        console.log(`[PORTADA] Actualizada para "${song.title}" (${coverUrl})`);
        return res.json({ ...song, coverUrl });
      }
      const songs = playlist.songs.map(item => item.id === song.id ? { ...item, coverUrl } : item);
      const pool = await getConnection();
      await pool.execute(
        `UPDATE ${type === 'folder' ? 'folder_playlists' : 'playlists'} SET songs = ?${type === 'folder' ? ', updated_at = CURRENT_TIMESTAMP' : ''} WHERE id = ?`,
        [JSON.stringify(songs), playlist.id]
      );
      if (migratedFolderSong) {
        await pool.execute('UPDATE songs SET cover_url = ? WHERE id = ?', [coverUrl, song.id]);
      }
      await cleanupUnusedSongCovers(coverUrlForCleanup(previousCoverUrl));
      console.log(`[PORTADA] Actualizada para "${song.title}" (${coverUrl})`);
      res.json(songs.find(item => item.id === song.id));
    } catch (error) {
      res.status(500).json({ error: 'No se pudo convertir la portada a WebP. Comprueba que ffmpeg esté instalado.' });
    }
  });

  app.delete('/web/admin/playlists/:type/:playlistId/songs/:songId', webAuthMiddleware, async (req, res) => {
    if (!requireSuperadmin(req, res)) return;
    const type = playlistType(req.params.type);
    try {
      const playlist = await findAdminPlaylist(type, req.params.playlistId);
      const song = await findAdminPlaylistSong(type, playlist, req.params.songId);
      if (!song) return res.status(404).json({ error: 'Canción no encontrada' });
      const pool = await getConnection();

      if (type === 'global') {
        const filename = safeFileName(song.filename);
        if (!filename) return res.status(400).json({ error: 'El archivo de la canción no es válido' });
        const connection = await pool.getConnection();
        try {
          await connection.beginTransaction();
          for (const table of ['playlists', 'folder_playlists']) {
            const [rows] = await connection.execute(`SELECT id, songs FROM ${table}`);
            for (const row of rows) {
              const storedSongs = typeof row.songs === 'string' ? JSON.parse(row.songs || '[]') : row.songs;
              if (!Array.isArray(storedSongs)) throw new Error(`La lista de canciones de ${table} ${row.id} no es válida`);
              const remainingSongs = storedSongs.filter(item => String(songReferenceId(item)) !== String(song.id));
              if (remainingSongs.length !== storedSongs.length) {
                await connection.execute(
                  `UPDATE ${table} SET songs = ?${table === 'folder_playlists' ? ', updated_at = CURRENT_TIMESTAMP' : ''} WHERE id = ?`,
                  [JSON.stringify(remainingSongs), row.id]
                );
              }
            }
          }
          await connection.execute('DELETE FROM songs WHERE id = ?', [song.id]);
          await connection.commit();
        } catch (error) {
          await connection.rollback();
          throw error;
        } finally {
          connection.release();
        }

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
        await fsp.unlink(path.join(CANCIONES_DIR, filename)).catch(error => {
          if (error.code !== 'ENOENT') throw error;
        });
        await cleanupUnusedSongCovers(songCoverUrls(song.id));
        console.log(`[DB] Eliminada canción global "${song.title}" (${song.filename})`);
        return res.json({ success: true });
      }

      const remaining = playlist.songs.filter(item => String(songReferenceId(item)) !== String(song.id));
      await pool.execute(
        `UPDATE ${type === 'folder' ? 'folder_playlists' : 'playlists'} SET songs = ?${type === 'folder' ? ', updated_at = CURRENT_TIMESTAMP' : ''} WHERE id = ?`,
        [JSON.stringify(remaining), playlist.id]
      );
      if (type === 'folder' && !song.globalSongId) {
        const baseDir = path.join(PLAYLIST_DIR, playlist.folderName);
        if (safeFileName(song.filename)) await fsp.unlink(path.join(baseDir, song.filename)).catch(() => {});
      }
      await cleanupUnusedSongCovers(songCoverUrls(song.id, type === 'folder' ? playlist.folderName : null));
      console.log(`[DB] Eliminado "${song.title}" (${song.filename}) de playlist "${playlist.name}"`);
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: 'No se pudo eliminar la canción' });
    }
  });

  app.get('/web/version', webAuthMiddleware, async (req, res) => {
    res.json(await readVersion());
  });

  app.get('/web/updates', webAuthMiddleware, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(await readUpdates());
  });

  app.get('/web/stats/me', webAuthMiddleware, async (req, res) => {
    res.status(403).json({ error: 'Las estadísticas personales solo están disponibles en YFitops Wrapped.' });
  });

  app.put('/web/version', webAuthMiddleware, async (req, res) => {
    if (!requireSuperadmin(req, res)) return;
    const v = await readVersion();
    if (req.body.version) v.version = req.body.version;
    await writeVersion(v);
    res.json(v);
  });

  app.put('/web/updates', webAuthMiddleware, async (req, res) => {
    if (!requireSuperadmin(req, res)) return;
    const body = req.body;
    const versionPattern = /^\d+\.\d+\.\d+$/;
    const isHttpsUrl = value => {
      if (typeof value !== 'string' || !value) return false;
      try { return new URL(value).protocol === 'https:'; } catch { return false; }
    };
    const isOptionalSha256 = value => value === '' || /^[a-f0-9]{64}$/i.test(value);
    if (
      !body
      || !versionPattern.test(body.version || '')
      || !Number.isInteger(body.versionCode)
      || body.versionCode < 1
      || body.packageName !== 'com.musicapp'
      || !isHttpsUrl(body.apkUrl)
      || !isOptionalSha256(body.apkSha256)
      || typeof body.notes !== 'string'
      || body.notes.length > 10000
      || !versionPattern.test(body.pc?.version || '')
      || !isHttpsUrl(body.pc?.exeUrl)
      || !isOptionalSha256(body.pc?.exeSha256)
      || typeof body.pc?.notes !== 'string'
      || body.pc.notes.length > 10000
      || (body.pc.buildNumber !== undefined && (!Number.isInteger(body.pc.buildNumber) || body.pc.buildNumber < 1))
      || (
        body.pc.legacyVersion !== undefined
        && body.pc.legacyVersion !== null
        && body.pc.legacyVersion !== ''
        && !versionPattern.test(body.pc.legacyVersion)
      )
    ) {
      return res.status(400).json({ error: 'Metadatos de actualización no válidos' });
    }
    const pcUpdates = {
      version: body.pc.version,
      exeUrl: body.pc.exeUrl,
      exeSha256: body.pc.exeSha256,
      notes: body.pc.notes,
    };
    if (body.pc.buildNumber !== undefined) pcUpdates.buildNumber = body.pc.buildNumber;
    if (body.pc.legacyVersion !== undefined) pcUpdates.legacyVersion = body.pc.legacyVersion;
    const updated = await writeUpdates({
      version: body.version,
      versionCode: body.versionCode,
      packageName: body.packageName,
      apkUrl: body.apkUrl,
      apkSha256: body.apkSha256,
      notes: body.notes,
      pc: pcUpdates,
    });
    res.json(updated);
  });

  app.get('/web/users', webAuthMiddleware, async (req, res) => {
    if (!requireSuperadmin(req, res)) return;
    const users = await readUsers();
    res.json(users.map(u => ({
      id: u.id,
      username: u.username,
      suspended: Boolean(u.suspendedAt),
      suspendedAt: u.suspendedAt,
    })));
  });

  app.post('/web/users/:id/suspend', webAuthMiddleware, async (req, res) => {
    if (!requireSuperadmin(req, res)) return;
    if (req.params.id === req.webUser.id) {
      return res.status(409).json({ error: 'No puedes suspender la cuenta de administración activa' });
    }
    const result = await setUserSuspended(req.params.id, true);
    if (result.notFound) return res.status(404).json({ error: 'Usuario no encontrado' });
    if (result.forbidden) return res.status(409).json({ error: 'No se puede suspender la cuenta de administración principal' });
    res.json(result);
  });

  app.post('/web/users/:id/unsuspend', webAuthMiddleware, async (req, res) => {
    if (!requireSuperadmin(req, res)) return;
    const result = await setUserSuspended(req.params.id, false);
    if (result.notFound) return res.status(404).json({ error: 'Usuario no encontrado' });
    res.json(result);
  });

  app.post('/web/users', webAuthMiddleware, async (req, res) => {
    if (!requireSuperadmin(req, res)) return;
    const username = typeof req.body.username === 'string' ? req.body.username.trim() : '';
    if (!username || username.length > 64 || /\s/.test(username)) {
      return res.status(400).json({ error: 'El usuario debe tener entre 1 y 64 caracteres y no contener espacios' });
    }
    const users = await readUsers();
    if (users.find(u => u.username.toLowerCase() === username.toLowerCase())) {
      return res.status(409).json({ error: 'Usuario ya existe' });
    }
    const temporaryPassword = generateTemporaryPassword();
    const newUser = {
      id: crypto.randomUUID(),
      username,
      password: await hashPassword(temporaryPassword),
      favorites: [],
      songs: [],
      mustChangePassword: true,
      authVersion: 0,
    };
    users.push(newUser);
    await writeUsers(users);
    res.status(201).json({ id: newUser.id, username: newUser.username, temporaryPassword });
  });

  app.post('/web/users/:id/reset-password', webAuthMiddleware, async (req, res) => {
    if (!requireSuperadmin(req, res)) return;
    const users = await readUsers();
    const user = users.find(item => item.id === req.params.id);
    if (!user) return res.status(404).json({ error: 'Usuario no encontrado' });
    const temporaryPassword = generateTemporaryPassword();
    user.password = await hashPassword(temporaryPassword);
    user.mustChangePassword = true;
    user.authVersion = (user.authVersion || 0) + 1;
    await writeUsers(users);
    res.json({ username: user.username, temporaryPassword });
  });

  app.delete('/web/users/:id', webAuthMiddleware, async (req, res) => {
    if (!requireSuperadmin(req, res)) return;
    if (req.webUser.id === req.params.id) {
      return res.status(409).json({ error: 'No puedes eliminar la cuenta con la que has iniciado sesión' });
    }
    try {
      const deleted = await deleteUserAccount(req.params.id);
      if (!deleted) return res.status(404).json({ error: 'Usuario no encontrado' });

      const cleanupWarnings = [];
      const filesToDelete = [
        path.join(PROFILE_COVERS_DIR, `${deleted.userId}.webp`),
        ...deleted.playlistIds
          .filter(safeFileName)
          .map(playlistId => path.join(PLAYLIST_COVERS_DIR, `${playlistId}.webp`)),
      ];
      for (const filePath of filesToDelete) {
        try {
          await fsp.rm(filePath, { force: true });
        } catch (error) {
          console.error('[ADMIN] No se pudo eliminar un archivo asociado a la cuenta:', error.message);
          cleanupWarnings.push(path.basename(filePath));
        }
      }

      res.json({ success: true, cleanupWarnings });
    } catch (error) {
      console.error('[ADMIN] Error eliminando la cuenta:', error.message);
      res.status(500).json({ error: 'No se pudo eliminar la cuenta y sus datos asociados' });
    }
  });

  app.get('/web/bot-keys', webAuthMiddleware, async (req, res) => {
    if (req.webUser.role !== 'superadmin') return res.status(403).json({ error: 'Sin permisos' });
    const keys = await readBotApiKeys();
    res.json(keys);
  });

  app.post('/web/bot-keys', webAuthMiddleware, async (req, res) => {
    if (req.webUser.role !== 'superadmin') return res.status(403).json({ error: 'Sin permisos' });
    const { name } = req.body;
    if (!name || !name.trim()) return res.status(400).json({ error: 'Nombre requerido' });
    const key = await createBotApiKey(name.trim());
    res.status(201).json(key);
  });

  app.put('/web/bot-keys/:id', webAuthMiddleware, async (req, res) => {
    if (req.webUser.role !== 'superadmin') return res.status(403).json({ error: 'Sin permisos' });
    const { name, active } = req.body;
    const updated = await updateBotApiKey(req.params.id, { name, active });
    if (!updated) return res.status(404).json({ error: 'Clave no encontrada' });
    res.json(updated);
  });

  app.post('/web/bot-keys/:id/reset', webAuthMiddleware, async (req, res) => {
    if (req.webUser.role !== 'superadmin') return res.status(403).json({ error: 'Sin permisos' });
    const key = await resetBotApiKey(req.params.id);
    if (!key) return res.status(404).json({ error: 'Clave no encontrada' });
    res.json(key);
  });

  app.delete('/web/bot-keys/:id', webAuthMiddleware, async (req, res) => {
    if (req.webUser.role !== 'superadmin') return res.status(403).json({ error: 'Sin permisos' });
    await deleteBotApiKey(req.params.id);
    res.json({ success: true });
  });

  // ── Logros (catálogo) ─────────────────────────────────────
  // Lectura disponible para cualquier usuario web autenticado;
  // crear/editar/borrar requiere superadmin (mismo patrón que
  // las claves de bot).
  app.get('/web/achievements', webAuthMiddleware, async (req, res) => {
    try {
      const achievements = await getFullCatalog();
      res.json(achievements);
    } catch (error) {
      res.status(500).json({ error: 'Error al obtener logros' });
    }
  });

  app.post('/web/achievements', webAuthMiddleware, async (req, res) => {
    if (req.webUser.role !== 'superadmin') return res.status(403).json({ error: 'Sin permisos' });
    const { icon, title, description, category, metric, threshold, clientReported, active, sortOrder, id } = req.body;
    if (!title || !metric) return res.status(400).json({ error: 'Faltan campos requeridos (title, metric)' });
    try {
      const achievement = await createAchievement({ id, icon, title, description, category, metric, threshold, clientReported, active, sortOrder });
      res.status(201).json(achievement);
    } catch (error) {
      res.status(500).json({ error: 'Error al crear el logro (¿id duplicado?)' });
    }
  });

  app.put('/web/achievements/:id', webAuthMiddleware, async (req, res) => {
    if (req.webUser.role !== 'superadmin') return res.status(403).json({ error: 'Sin permisos' });
    try {
      const achievement = await updateAchievement(req.params.id, req.body);
      if (!achievement) return res.status(404).json({ error: 'Logro no encontrado' });
      res.json(achievement);
    } catch (error) {
      res.status(500).json({ error: 'Error al actualizar el logro' });
    }
  });

  app.delete('/web/achievements/:id', webAuthMiddleware, async (req, res) => {
    if (req.webUser.role !== 'superadmin') return res.status(403).json({ error: 'Sin permisos' });
    try {
      await deleteAchievement(req.params.id);
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: 'Error al eliminar el logro' });
    }
  });

  // ── Estadísticas y logros de un usuario concreto (soporte/admin) ──
  app.get('/web/users/:id/stats', webAuthMiddleware, async (req, res) => {
    if (req.webUser.role !== 'superadmin') return res.status(403).json({ error: 'Sin permisos' });
    try {
      const [listening, mostPlayedSong, mostPlayedPlaylist, mostPlayedArtist, mostPlayedGenre, streak, achievements] = await Promise.all([
        getUserListeningStats(req.params.id),
        getMostPlayedSong(req.params.id),
        getMostPlayedPlaylist(req.params.id),
        getMostPlayedArtist(req.params.id),
        getMostPlayedGenre(req.params.id),
        getCurrentStreak(req.params.id),
        getUserAchievementsView(req.params.id),
      ]);
      const pool = await getConnection();
      const connection = await pool.getConnection();
      let favoriteRows;
      let yearlyRows;
      try {
        [favoriteRows] = await connection.execute(
          'SELECT JSON_LENGTH(favorites) AS favorites_count FROM users WHERE id = ?',
          [req.params.id]
        );
        [yearlyRows] = await connection.execute(
          'SELECT total_listening_seconds FROM user_yearly_listening_stats WHERE user_id = ? AND year = ?',
          [req.params.id, new Date().getUTCFullYear()]
        );
      } finally {
        connection.release();
      }
      res.json({
        year: new Date().getUTCFullYear(),
        totalListeningSeconds: listening.totalListeningSeconds,
        totalHours: Math.round((listening.totalListeningSeconds / 3600) * 10) / 10,
        yearListeningSeconds: Number(yearlyRows[0]?.total_listening_seconds) || 0,
        yearListeningHours: Math.round(((Number(yearlyRows[0]?.total_listening_seconds) || 0) / 3600) * 10) / 10,
        totalSongsPlayed: listening.totalSongsPlayed,
        favoritesCount: Number(favoriteRows[0]?.favorites_count) || 0,
        currentStreak: streak,
        mostPlayedSong,
        mostPlayedPlaylist,
        mostPlayedArtist,
        mostPlayedGenre,
        achievementsUnlocked: achievements.filter(a => a.unlocked).length,
        achievementsTotal: achievements.length,
      });
    } catch (error) {
      res.status(500).json({ error: 'Error al obtener estadísticas del usuario' });
    }
  });

  app.get('/app.apk', webAuthMiddleware, async (req, res) => {
    const apkPath = path.join(ROOT_DIR, 'app.apk');
    try {
      await fs.promises.access(apkPath);
      res.download(apkPath, 'YFitops.apk');
    } catch {
      res.status(404).json({ error: 'APK no disponible' });
    }
  });
}
