import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { DIST_DIR, PORTADAS_DIR, PUBLIC_WEB_URL, ROOT_DIR } from './config.js';
import { getConnection } from './mysql.js';
import {
  createWrappedPosterSvg,
  getSharedWrapped,
  getSharedWrappedVideoSnapshot,
  hasWrappedActivity,
  getPrecompiledWrapped,
  getPublishedWrappedForUser,
  getWrappedVideoSnapshotFromSummary,
  getWrappedReleaseSchedule,
  publishWrappedForUser,
} from './wrapped.js';
import { generateWrappedSummaryPreview, generateWrappedVideo } from './wrappedVideo.js';

const currentYear = () => new Date().getUTCFullYear();
const wrappedVideoCacheDir = path.join(PORTADAS_DIR, 'wrapped-cache');
const wrappedVideoRenderVersion = 2;
const wrappedPreviewCacheLimit = 32;
const maxTimerDelay = 2 ** 31 - 1;
const maxConcurrentWrappedRenders = 1;
const wrappedVideoRenders = new Map();
const wrappedVideoStatuses = new Map();
const wrappedVideoExpiryTimers = new Map();
const wrappedVideoAccessKeys = new Map();
const wrappedVideoRenderQueue = [];
const wrappedPreviewCache = new Map();
const wrappedPreviewRenders = new Map();
let activeWrappedRenders = 0;
let wrappedVideoCacheInitialization;

function wrappedPreviewKey(snapshot) {
  return crypto.createHash('sha256')
    .update(`${wrappedVideoRenderVersion}:${JSON.stringify(snapshot)}`)
    .digest('hex');
}

async function getWrappedPreview(snapshot) {
  const key = wrappedPreviewKey(snapshot);
  const cached = wrappedPreviewCache.get(key);
  if (cached) {
    wrappedPreviewCache.delete(key);
    wrappedPreviewCache.set(key, cached);
    return { key, image: cached };
  }

  let render = wrappedPreviewRenders.get(key);
  if (!render) {
    render = generateWrappedSummaryPreview(snapshot)
      .then(image => {
        wrappedPreviewCache.set(key, image);
        while (wrappedPreviewCache.size > wrappedPreviewCacheLimit) {
          wrappedPreviewCache.delete(wrappedPreviewCache.keys().next().value);
        }
        return image;
      })
      .finally(() => wrappedPreviewRenders.delete(key));
    wrappedPreviewRenders.set(key, render);
  }
  return { key, image: await render };
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]);
}

async function readWebIndex() {
  for (const filePath of [path.join(DIST_DIR, 'index.html'), path.join(ROOT_DIR, 'index.html')]) {
    try {
      return await fs.readFile(filePath, 'utf8');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  throw new Error('No se encontró el HTML de la web para mostrar el Wrapped compartido');
}

function addWrappedShareMetadata(html, snapshot, token, previewKey) {
  const title = `YFitops Wrapped ${snapshot.year} · ${snapshot.username}`;
  const topSong = snapshot.mostPlayedSong || snapshot.songRanking?.[0] || null;
  const topGenre = snapshot.genres?.[0]?.name || '';
  const description = [
    `${snapshot.username} escuchó ${Number(snapshot.totalMinutes) || 0} minutos de música en ${snapshot.year}.`,
    topSong?.title ? `Su canción más escuchada fue ${topSong.title}.` : '',
    topGenre ? `Su género principal fue ${topGenre}.` : '',
  ].filter(Boolean).join(' ');
  const publicUrl = new URL(PUBLIC_WEB_URL);
  const shareUrl = new URL(`/share/wrapped/${encodeURIComponent(token)}`, publicUrl).href;
  const imageUrl = new URL(
    `/api/wrapped/shared/${encodeURIComponent(token)}/preview.png?v=${previewKey}`,
    publicUrl,
  ).href;
  const safeTitle = escapeHtml(title);
  const safeDescription = escapeHtml(description);
  const safeShareUrl = escapeHtml(shareUrl);
  const safeImageUrl = escapeHtml(imageUrl);
  const metadata = `
    <title>${safeTitle}</title>
    <meta name="description" content="${safeDescription}">
    <link rel="canonical" href="${safeShareUrl}">
    <meta property="og:type" content="website">
    <meta property="og:site_name" content="YFitops">
    <meta property="og:title" content="${safeTitle}">
    <meta property="og:description" content="${safeDescription}">
    <meta property="og:url" content="${safeShareUrl}">
    <meta property="og:image" content="${safeImageUrl}">
    <meta property="og:image:secure_url" content="${safeImageUrl}">
    <meta property="og:image:type" content="image/png">
    <meta property="og:image:width" content="720">
    <meta property="og:image:height" content="1280">
    <meta property="og:image:alt" content="Resumen de Wrapped ${escapeHtml(snapshot.year)} de ${escapeHtml(snapshot.username)}">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="${safeTitle}">
    <meta name="twitter:description" content="${safeDescription}">
    <meta name="twitter:image" content="${safeImageUrl}">
  `;
  const withoutOldTitle = html.replace(/<title>[\s\S]*?<\/title>/i, '');
  if (!/<\/head>/i.test(withoutOldTitle)) {
    throw new Error('El HTML de la web no contiene una etiqueta head');
  }
  return withoutOldTitle.replace(/<\/head>/i, `${metadata}</head>`);
}

function videoCachePaths(snapshot) {
  const key = crypto.createHash('sha256')
    .update(`${wrappedVideoRenderVersion}:${JSON.stringify(snapshot)}`)
    .digest('hex');
  const basePath = path.join(wrappedVideoCacheDir, `${snapshot.year}-${key}`);
  return { videoPath: `${basePath}.mp4`, metadataPath: `${basePath}.json` };
}

function setVideoStatus(job, phase, progress) {
  job.phase = phase;
  job.progress = progress;
  job.updatedAt = Date.now();
  if (typeof job.onStatus === 'function') job.onStatus(phase, progress);
}

async function withWrappedVideoRenderSlot(job, render) {
  if (activeWrappedRenders >= maxConcurrentWrappedRenders) {
    setVideoStatus(job, 'queued', 1);
    await new Promise(resolve => wrappedVideoRenderQueue.push(resolve));
  }
  activeWrappedRenders += 1;
  try {
    return await render();
  } finally {
    activeWrappedRenders -= 1;
    const next = wrappedVideoRenderQueue.shift();
    if (next) next();
  }
}

function setAccessVideoStatus(cacheKey, accessKey, status) {
  wrappedVideoStatuses.set(accessKey, status);
  let accessKeys = wrappedVideoAccessKeys.get(cacheKey);
  if (!accessKeys) {
    accessKeys = new Set();
    wrappedVideoAccessKeys.set(cacheKey, accessKeys);
  }
  accessKeys.add(accessKey);
}

function getVideoStatus(accessKey) {
  const status = wrappedVideoStatuses.get(accessKey);
  if (!status) return { phase: 'idle', progress: 0 };
  if (status.phase === 'failed' && Date.now() - status.updatedAt > 60_000) {
    wrappedVideoStatuses.delete(accessKey);
    return { phase: 'idle', progress: 0 };
  }
  return { phase: status.phase, progress: status.progress };
}

async function removeCacheFile(videoPath, metadataPath) {
  for (const filePath of [videoPath, metadataPath]) {
    await fs.unlink(filePath).catch(error => {
      if (error.code !== 'ENOENT') throw error;
    });
  }
}

async function removeEmptyCacheDirectory() {
  try {
    await fs.rmdir(wrappedVideoCacheDir);
  } catch (error) {
    if (error.code !== 'ENOENT' && error.code !== 'ENOTEMPTY' && error.code !== 'EEXIST') throw error;
  }
}

function scheduleWrappedVideoExpiry(videoPath, metadataPath, expiresAt, cacheKey) {
  const previous = wrappedVideoExpiryTimers.get(cacheKey);
  if (previous) clearTimeout(previous);
  const expiresAtMs = Date.parse(expiresAt);
  const removeWhenExpired = async () => {
    const remaining = expiresAtMs - Date.now();
    if (remaining > 0) {
      const timer = setTimeout(removeWhenExpired, Math.min(remaining, maxTimerDelay));
      timer.unref();
      wrappedVideoExpiryTimers.set(cacheKey, timer);
      return;
    }
    try {
      await removeCacheFile(videoPath, metadataPath);
      await removeEmptyCacheDirectory();
      wrappedVideoExpiryTimers.delete(cacheKey);
      for (const accessKey of wrappedVideoAccessKeys.get(cacheKey) || []) wrappedVideoStatuses.delete(accessKey);
      wrappedVideoAccessKeys.delete(cacheKey);
    } catch (error) {
      console.error('[WRAPPED] No se pudo eliminar un MP4 caducado:', error.message);
      const retryTimer = setTimeout(removeWhenExpired, 60 * 60 * 1000);
      retryTimer.unref();
      wrappedVideoExpiryTimers.set(cacheKey, retryTimer);
    }
  };
  const timer = setTimeout(removeWhenExpired, Math.min(Math.max(0, expiresAtMs - Date.now()), maxTimerDelay));
  timer.unref();
  wrappedVideoExpiryTimers.set(cacheKey, timer);
}

async function writeWrappedVideoMetadata(metadataPath, videoPath, expiresAt) {
  const temporaryMetadataPath = `${metadataPath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  try {
    await fs.writeFile(temporaryMetadataPath, JSON.stringify({
      videoPath: path.basename(videoPath),
      expiresAt,
      renderVersion: wrappedVideoRenderVersion,
    }), 'utf8');
    await fs.rename(temporaryMetadataPath, metadataPath).catch(async error => {
      if (error.code !== 'EEXIST' && error.code !== 'EPERM') throw error;
      await fs.unlink(metadataPath).catch(unlinkError => {
        if (unlinkError.code !== 'ENOENT') throw unlinkError;
      });
      await fs.rename(temporaryMetadataPath, metadataPath);
    });
  } catch (error) {
    await fs.unlink(temporaryMetadataPath).catch(cleanupError => {
      if (cleanupError.code !== 'ENOENT') console.error('[WRAPPED] No se pudo limpiar metadatos temporales:', cleanupError.message);
    });
    throw error;
  }
}

async function initializeWrappedVideoCache() {
  if (!wrappedVideoCacheInitialization) {
    wrappedVideoCacheInitialization = (async () => {
      await fs.mkdir(wrappedVideoCacheDir, { recursive: true });
      const entries = await fs.readdir(wrappedVideoCacheDir, { withFileTypes: true });
      const metadataNames = new Set(entries.filter(entry => entry.isFile()).map(entry => entry.name));
      await Promise.all(entries.filter(entry => entry.isFile() && entry.name.endsWith('.json')).map(async entry => {
        const metadataPath = path.join(wrappedVideoCacheDir, entry.name);
        try {
          const metadata = JSON.parse(await fs.readFile(metadataPath, 'utf8'));
          if (typeof metadata.videoPath !== 'string' || path.basename(metadata.videoPath) !== metadata.videoPath ||
              !metadata.videoPath.endsWith('.mp4') || !Number.isFinite(Date.parse(metadata.expiresAt))) {
            throw new Error('Metadatos de caché de Wrapped no válidos');
          }
          const videoPath = path.join(wrappedVideoCacheDir, metadata.videoPath);
          if (Date.parse(metadata.expiresAt) <= Date.now()) {
            await removeCacheFile(videoPath, metadataPath);
            return;
          }
          const stat = await fs.stat(videoPath);
          if (!stat.isFile()) throw new Error('El MP4 de Wrapped no es un archivo');
          const key = path.basename(videoPath, '.mp4');
          scheduleWrappedVideoExpiry(videoPath, metadataPath, metadata.expiresAt, key);
        } catch (error) {
          console.error('[WRAPPED] No se pudo restaurar una entrada de caché:', error.message);
        }
      }));
      await Promise.all(entries.filter(entry => entry.isFile() && (entry.name.endsWith('.tmp') || entry.name.endsWith('.tmp.mp4'))).map(entry =>
        fs.unlink(path.join(wrappedVideoCacheDir, entry.name)).catch(error => {
          if (error.code !== 'ENOENT') console.error('[WRAPPED] No se pudo limpiar un temporal de caché:', error.message);
        })
      ));
      await Promise.all(entries.filter(entry => entry.isFile() && entry.name.endsWith('.mp4') && !metadataNames.has(`${entry.name}.json`)).map(entry =>
        fs.unlink(path.join(wrappedVideoCacheDir, entry.name)).catch(error => {
          if (error.code !== 'ENOENT') console.error('[WRAPPED] No se pudo limpiar un MP4 sin metadatos:', error.message);
        })
      ));
      await removeEmptyCacheDirectory();
    })();
  }
  return wrappedVideoCacheInitialization;
}

async function getCachedWrappedVideo(snapshot, expiresAt, accessKey = null) {
  await initializeWrappedVideoCache();
  const { videoPath, metadataPath } = videoCachePaths(snapshot);
  const cacheKey = path.basename(videoPath, '.mp4');
  let cached = false;
  try {
    const stat = await fs.stat(videoPath);
    cached = stat.isFile() && stat.size > 0;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  if (cached) {
    if (accessKey) {
      const cachedJob = { phase: 'ready', progress: 100, updatedAt: Date.now(), accessKeys: new Set([accessKey]) };
      setAccessVideoStatus(cacheKey, accessKey, cachedJob);
    }
    await writeWrappedVideoMetadata(metadataPath, videoPath, expiresAt);
    scheduleWrappedVideoExpiry(videoPath, metadataPath, expiresAt, cacheKey);
    return { videoPath, cached: true };
  }

  let render = wrappedVideoRenders.get(cacheKey);
  const alreadyRendering = Boolean(render);
  if (!render) {
    render = {
      phase: 'collecting',
      progress: 2,
      updatedAt: Date.now(),
      accessKeys: new Set(),
      promise: null,
    };
    render.promise = (async () => {
      const temporaryPath = path.join(wrappedVideoCacheDir, `${cacheKey}-${crypto.randomBytes(8).toString('hex')}.tmp.mp4`);
      try {
        await fs.mkdir(wrappedVideoCacheDir, { recursive: true });
        return await withWrappedVideoRenderSlot(render, async () => {
          await generateWrappedVideo(
            snapshot,
            temporaryPath,
            progress => setVideoStatus(render, 'rendering', 3 + Math.floor(progress * 0.9)),
            phase => setVideoStatus(render, phase, phase === 'collecting' ? 2 : phase === 'finalizing' ? 96 : 3),
          );
          if (Date.now() >= Date.parse(expiresAt)) throw new Error('El periodo de disponibilidad de Wrapped ha terminado.');
          await fs.rename(temporaryPath, videoPath);
          try {
            await writeWrappedVideoMetadata(metadataPath, videoPath, expiresAt);
          } catch (error) {
            await fs.unlink(videoPath).catch(cleanupError => {
              if (cleanupError.code !== 'ENOENT') console.error('[WRAPPED] No se pudo limpiar el MP4 sin metadatos:', cleanupError.message);
            });
            throw error;
          }
          setVideoStatus(render, 'ready', 100);
          scheduleWrappedVideoExpiry(videoPath, metadataPath, expiresAt, cacheKey);
          return videoPath;
        });
      } catch (error) {
        setVideoStatus(render, 'failed', render.progress);
        await fs.unlink(temporaryPath).catch(cleanupError => {
          if (cleanupError.code !== 'ENOENT') console.error('[WRAPPED] No se pudo limpiar el MP4 incompleto:', cleanupError.message);
        });
        throw error;
      } finally {
        if (wrappedVideoRenders.get(cacheKey) === render) wrappedVideoRenders.delete(cacheKey);
      }
    })();
    wrappedVideoRenders.set(cacheKey, render);
  }
  if (accessKey) {
    render.accessKeys.add(accessKey);
    setAccessVideoStatus(cacheKey, accessKey, render);
  }
  const renderedVideoPath = await render.promise;
  return { videoPath: renderedVideoPath, cached: alreadyRendering };
}

export async function precompileWrappedVideo(snapshot, expiresAt, accessKey = null) {
  const result = await getCachedWrappedVideo(snapshot, expiresAt, accessKey);
  return { cached: result.cached, videoFilename: path.basename(result.videoPath) };
}

export function getWrappedRenderStatus(accessKey) {
  return getVideoStatus(accessKey);
}

export function clearWrappedRenderStatus(accessKey) {
  wrappedVideoStatuses.delete(accessKey);
  for (const [cacheKey, accessKeys] of wrappedVideoAccessKeys) {
    if (!accessKeys.delete(accessKey)) continue;
    if (accessKeys.size === 0) wrappedVideoAccessKeys.delete(cacheKey);
  }
}

export async function generateWrappedVideoWithLimit(snapshot, outputPath, onProgress, onStage, onStatus) {
  const job = {
    phase: 'queued',
    progress: 0,
    updatedAt: Date.now(),
    onStatus,
  };
  return withWrappedVideoRenderSlot(job, () => generateWrappedVideo(snapshot, outputPath, onProgress, onStage));
}

export async function getPrecompiledWrappedVideoFile(videoFilename, expiresAt) {
  if (path.basename(videoFilename) !== videoFilename || !videoFilename.endsWith('.mp4')) return null;
  const expiryTime = Date.parse(expiresAt);
  if (!Number.isFinite(expiryTime) || expiryTime <= Date.now()) return null;
  await initializeWrappedVideoCache();
  const videoPath = path.join(wrappedVideoCacheDir, videoFilename);
  const metadataPath = `${videoPath.slice(0, -4)}.json`;
  try {
    const [metadata, stat] = await Promise.all([
      fs.readFile(metadataPath, 'utf8').then(JSON.parse),
      fs.stat(videoPath),
    ]);
    if (
      metadata.videoPath !== videoFilename
      || metadata.expiresAt !== expiresAt
      || metadata.renderVersion !== wrappedVideoRenderVersion
      || !stat.isFile()
      || stat.size === 0
    ) {
      return null;
    }
    const cacheKey = path.basename(videoPath, '.mp4');
    scheduleWrappedVideoExpiry(videoPath, metadataPath, expiresAt, cacheKey);
    return videoPath;
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

export async function removeUnusedPrecompiledWrappedVideo(videoFilename) {
  if (path.basename(videoFilename) !== videoFilename || !videoFilename.endsWith('.mp4')) return false;
  const pool = await getConnection();
  const [rows] = await pool.execute(
    `SELECT COUNT(*) AS referencesCount
     FROM wrapped_precompilations
     WHERE video_filename = ? AND expires_at > UTC_TIMESTAMP()`,
    [videoFilename]
  );
  if (Number(rows[0]?.referencesCount) > 0) return false;

  const videoPath = path.join(wrappedVideoCacheDir, videoFilename);
  const metadataPath = `${videoPath.slice(0, -4)}.json`;
  const cacheKey = path.basename(videoPath, '.mp4');
  const timer = wrappedVideoExpiryTimers.get(cacheKey);
  if (timer) clearTimeout(timer);
  wrappedVideoExpiryTimers.delete(cacheKey);
  await removeCacheFile(videoPath, metadataPath);
  for (const accessKey of wrappedVideoAccessKeys.get(cacheKey) || []) wrappedVideoStatuses.delete(accessKey);
  wrappedVideoAccessKeys.delete(cacheKey);
  await removeEmptyCacheDirectory();
  return true;
}

export async function removeExpiredPrecompiledWrappedVideos(videoFilenames) {
  let removed = 0;
  for (const filename of new Set(videoFilenames)) {
    if (await removeUnusedPrecompiledWrappedVideo(filename)) removed += 1;
  }
  return removed;
}

function parseYear(value) {
  const year = Number(value);
  return Number.isInteger(year) && year >= 2000 && year <= 2100 ? year : null;
}

async function ensureReleased(year, res) {
  const release = await getWrappedReleaseSchedule(year);
  if (release.available) return release;
  res.status(423).json({
    error: release.expired ? 'El periodo de disponibilidad de este Wrapped ha terminado.' : 'YFitops Wrapped todavía no está disponible.',
    ...release,
  });
  return null;
}

export function registerWrappedUserRoutes(app, prefix, middleware, getUserId) {
  initializeWrappedVideoCache().catch(error => {
    console.error('[WRAPPED] No se pudo inicializar la caché de vídeos:', error.message);
  });

  app.get(`${prefix}/wrapped/release`, middleware, async (req, res) => {
    const year = req.query.year === undefined ? currentYear() : parseYear(req.query.year);
    if (year === null) return res.status(400).json({ error: 'Año no válido' });
    try {
      res.set('Cache-Control', 'no-store');
      res.json(await getWrappedReleaseSchedule(year));
    } catch (error) {
      console.error('[WRAPPED] No se pudo consultar la fecha de lanzamiento:', error.message);
      res.status(500).json({ error: 'No se pudo consultar el lanzamiento de Wrapped' });
    }
  });

  app.get(`${prefix}/wrapped/:year`, middleware, async (req, res) => {
    const year = parseYear(req.params.year);
    if (year === null) return res.status(400).json({ error: 'Año no válido' });
    try {
      if (!await ensureReleased(year, res)) return;
      const snapshot = await getPublishedWrappedForUser(getUserId(req), year);
      if (!snapshot || !hasWrappedActivity(snapshot)) return res.status(404).json({ error: 'Esta cuenta no tiene actividad en Wrapped durante ese año' });
      res.set('Cache-Control', 'no-store');
      res.json(snapshot);
    } catch (error) {
      console.error('[WRAPPED] No se pudo cargar el resumen:', error.message);
      res.status(500).json({ error: 'No se pudo cargar YFitops Wrapped' });
    }
  });

  app.post(`${prefix}/wrapped/:year/share`, middleware, async (req, res) => {
    const year = parseYear(req.params.year);
    if (year === null) return res.status(400).json({ error: 'Año no válido' });
    try {
      if (!await ensureReleased(year, res)) return;
      const snapshot = await publishWrappedForUser(getUserId(req), year);
      if (!snapshot) return res.status(404).json({ error: 'Todavía no hay datos de Wrapped para esta cuenta' });
      res.set('Cache-Control', 'no-store');
      res.json(snapshot);
    } catch (error) {
      console.error('[WRAPPED] No se pudo publicar el resumen:', error.message);
      res.status(500).json({ error: 'No se pudo crear el enlace de Wrapped' });
    }
  });

  app.get(`${prefix}/wrapped/:year/video`, middleware, async (req, res) => {
    const year = parseYear(req.params.year);
    if (year === null) return res.status(400).json({ error: 'Año no válido' });
    try {
      const release = await ensureReleased(year, res);
      if (!release) return;
      const userId = getUserId(req);
      const accessKey = `user:${userId}:${year}`;
      wrappedVideoStatuses.set(accessKey, { phase: 'collecting', progress: 1, updatedAt: Date.now() });
      const precompiled = await getPrecompiledWrapped(userId, year);
      const publishedSnapshot = precompiled?.expiresAt === release.expiresAt
        ? precompiled.snapshot
        : await getPublishedWrappedForUser(userId, year);
      if (!publishedSnapshot || !hasWrappedActivity(publishedSnapshot)) {
        wrappedVideoStatuses.delete(accessKey);
        return res.status(404).json({ error: 'Esta cuenta no tiene actividad en Wrapped durante ese año' });
      }
      let videoPath = null;
      if (precompiled?.expiresAt === release.expiresAt) {
        videoPath = await getPrecompiledWrappedVideoFile(precompiled.videoFilename, release.expiresAt);
      }
      if (videoPath) {
        const cacheKey = path.basename(videoPath, '.mp4');
        setAccessVideoStatus(cacheKey, accessKey, {
          phase: 'ready',
          progress: 100,
          updatedAt: Date.now(),
          accessKeys: new Set([accessKey]),
        });
      } else {
        const snapshot = await getWrappedVideoSnapshotFromSummary(publishedSnapshot);
        ({ videoPath } = await getCachedWrappedVideo(snapshot, release.expiresAt, accessKey));
      }
      res.set({
        'Cache-Control': 'private, no-store',
        'Content-Type': 'video/mp4',
        'Content-Disposition': `attachment; filename="YFitops-Wrapped-${year}.mp4"`,
      });
      res.sendFile(videoPath, error => {
        if (error) {
          console.error('[WRAPPED] No se pudo enviar el vídeo del usuario:', error.message);
          if (!res.headersSent) res.status(500).json({ error: 'No se pudo enviar el vídeo de Wrapped' });
          else res.destroy(error);
        }
      });
    } catch (error) {
      console.error('[WRAPPED] No se pudo generar el vídeo del usuario:', error.message);
      const accessKey = `user:${getUserId(req)}:${year}`;
      const status = wrappedVideoStatuses.get(accessKey);
      if (status && status.phase !== 'ready') setVideoStatus(status, 'failed', status.progress);
      if (!res.headersSent) res.status(500).json({ error: error.message || 'No se pudo generar el vídeo de Wrapped' });
    }
  });

  app.get(`${prefix}/wrapped/:year/video/status`, middleware, (req, res) => {
    const year = parseYear(req.params.year);
    if (year === null) return res.status(400).json({ error: 'Año no válido' });
    res.set('Cache-Control', 'no-store');
    res.json(getVideoStatus(`user:${getUserId(req)}:${year}`));
  });
}

export function registerWrappedPublicRoutes(app) {
  const tokenIsValid = token => /^[A-Za-z0-9_-]{43}$/.test(token);
  initializeWrappedVideoCache().catch(error => {
    console.error('[WRAPPED] No se pudo inicializar la caché de vídeos:', error.message);
  });

  app.get('/share/wrapped/:token', async (req, res, next) => {
    if (!tokenIsValid(req.params.token)) return next();
    try {
      const snapshot = await getSharedWrapped(req.params.token);
      if (!snapshot) return next();
      const html = addWrappedShareMetadata(
        await readWebIndex(),
        snapshot,
        req.params.token,
        wrappedPreviewKey(snapshot),
      );
      res.set('Cache-Control', 'no-store').type('html').send(html);
    } catch (error) {
      console.error('[WRAPPED] No se pudieron añadir metadatos al enlace compartido:', error.message);
      res.status(500).send('No se pudo abrir este Wrapped.');
    }
  });

  app.get('/api/wrapped/shared/:token/preview.png', async (req, res) => {
    if (!tokenIsValid(req.params.token)) return res.status(404).send('Wrapped no encontrado');
    try {
      const snapshot = await getSharedWrapped(req.params.token);
      if (!snapshot) return res.status(404).send('Wrapped no encontrado');
      const { key, image } = await getWrappedPreview(snapshot);
      if (req.query.v && req.query.v !== key) {
        return res.redirect(302, `/api/wrapped/shared/${encodeURIComponent(req.params.token)}/preview.png?v=${key}`);
      }
      res.set({
        'Cache-Control': 'public, max-age=300',
        'Content-Disposition': 'inline',
      });
      res.type('png').send(image);
    } catch (error) {
      console.error('[WRAPPED] No se pudo generar la miniatura compartida:', error.message);
      res.status(500).send('No se pudo generar la miniatura de Wrapped.');
    }
  });

  app.get('/api/wrapped/shared/:token/video/status', (req, res) => {
    if (!tokenIsValid(req.params.token)) return res.status(404).json({ error: 'Wrapped no encontrado' });
    res.set('Cache-Control', 'no-store');
    res.json(getVideoStatus(`share:${req.params.token}`));
  });

  app.get('/api/wrapped/shared/:token/video', async (req, res) => {
    if (!tokenIsValid(req.params.token)) return res.status(404).json({ error: 'Wrapped no encontrado' });
    const accessKey = `share:${req.params.token}`;
    wrappedVideoStatuses.set(accessKey, { phase: 'collecting', progress: 1, updatedAt: Date.now() });
    try {
      const snapshot = await getSharedWrappedVideoSnapshot(req.params.token);
      if (!snapshot) {
        wrappedVideoStatuses.delete(accessKey);
        return res.status(404).json({ error: 'Wrapped no encontrado' });
      }
      const release = await ensureReleased(snapshot.year, res);
      if (!release) return;
      const { videoPath } = await getCachedWrappedVideo(snapshot, release.expiresAt, accessKey);
      res.set({
        'Cache-Control': 'private, no-store',
        'Content-Type': 'video/mp4',
        'Content-Disposition': `inline; filename="YFitops-Wrapped-${snapshot.year}.mp4"`,
      });
      res.sendFile(videoPath, error => {
        if (error) {
          console.error('[WRAPPED] No se pudo enviar el vídeo compartido:', error.message);
          if (!res.headersSent) res.status(500).json({ error: 'No se pudo enviar el vídeo de Wrapped' });
          else res.destroy(error);
        }
      });
    } catch (error) {
      console.error('[WRAPPED] No se pudo generar el vídeo compartido:', error.message);
      const status = wrappedVideoStatuses.get(accessKey);
      if (status && status.phase !== 'ready') setVideoStatus(status, 'failed', status.progress);
      if (!res.headersSent) res.status(500).json({ error: error.message || 'No se pudo generar el vídeo de Wrapped' });
    }
  });

  app.get('/api/wrapped/shared/:token/poster.svg', async (req, res) => {
    if (!tokenIsValid(req.params.token)) return res.status(404).json({ error: 'Wrapped no encontrado' });
    try {
      const snapshot = await getSharedWrapped(req.params.token);
      if (!snapshot) return res.status(404).json({ error: 'Wrapped no encontrado' });
      res.set({
        'Cache-Control': 'private, no-store',
        'Content-Disposition': `attachment; filename="YFitops-Wrapped-${snapshot.year}.svg"`,
      });
      res.type('image/svg+xml').send(createWrappedPosterSvg(snapshot));
    } catch (error) {
      console.error('[WRAPPED] No se pudo generar la tarjeta descargable:', error.message);
      res.status(500).json({ error: 'No se pudo descargar la tarjeta de Wrapped' });
    }
  });

  app.get('/api/wrapped/shared/:token', async (req, res) => {
    if (!tokenIsValid(req.params.token)) return res.status(404).json({ error: 'Wrapped no encontrado' });
    try {
      const snapshot = await getSharedWrapped(req.params.token);
      if (!snapshot) return res.status(404).json({ error: 'Wrapped no encontrado' });
      res.set('Cache-Control', 'private, no-store');
      res.json(snapshot);
    } catch (error) {
      console.error('[WRAPPED] No se pudo abrir el Wrapped compartido:', error.message);
      res.status(500).json({ error: 'No se pudo abrir este Wrapped' });
    }
  });
}
