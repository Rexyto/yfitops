import fs from 'fs';
import path from 'path';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import {
  changeRequiredPassword,
  pcAuthMiddleware,
  verifyPassword,
} from '../lib/auth.js';
import { readUsers, writeUsers, readVersion, readChangelog, readData, writeData, readDataPl, readFolderPlaylistMetadata, readFolderPlaylistSongPage, readStats, writeStats } from '../lib/storage.js';
import { listPortadaFiles, matchCustomCover } from '../lib/audio.js';
import { CANCIONES_DIR, PLAYLIST_DIR, AUDIO_EXTS, PC_JWT_SECRET } from '../lib/config.js';
import { activeListeners } from '../lib/activeListeners.js';
import { syncPlaylistDir } from '../lib/watchers.js';
import { addListeningSeconds, recordSongPlay, recordPlaylistPlay, getRecentSongPlays, getUserDailyListening, getMostPlayedSong, getMostPlayedPlaylist, getMostPlayedArtist, getMostPlayedGenre, getCurrentStreak, getUserListeningStats } from '../lib/userStats.js';
import { evaluateUserAchievements, getUserAchievementsView, claimClientAchievement } from '../lib/achievements.js';
import { registerSmartPlaylistRoutes } from '../lib/smartPlaylists.js';
import { registerUserPlaylistRoutes } from '../lib/userPlaylistRoutes.js';
import { registerUserAccountRoutes } from '../lib/userAccountRoutes.js';
import { parsePlaylistPageQuery } from '../lib/pagination.js';
import { recordPerformanceMetric } from '../lib/performanceMetrics.js';
import { registerSpotifyRoutes } from '../lib/spotify.js';
import { registerRadioRoutes } from '../lib/radio.js';
import { registerPlaybackRoutes, updatePlaybackSession } from '../lib/playbackSessions.js';
import { createDeviceSession, normalizeDeviceName } from '../lib/deviceSessions.js';
import { registerSecurityRoutes } from '../lib/securityRoutes.js';
import { getUserRole, rejectUnavailableLogin } from '../lib/serviceState.js';
import { registerWrappedUserRoutes } from '../lib/wrappedRoutes.js';

// Busca una canción por id tanto en la biblioteca principal (data.songs)
// como en las canciones de las playlists de carpeta (dataPl.playlists[].songs).
// Sin esto, cualquier reproducción de una canción que sólo vive dentro de
// una colección de carpeta (que puede ser la inmensa mayoría de la
// biblioteca) no encontraba título/artista y se guardaba como "Desconocido".
function findSongMeta(songId, data, dataPl) {
  const inLibrary = data.songs.find(s => s.id === songId);
  if (inLibrary) return inLibrary;
  for (const playlist of dataPl.playlists || []) {
    const found = (playlist.songs || []).find(s => s.id === songId);
    if (found) return found;
  }
  return null;
}

export default function pcRoutes(app) {
  registerSecurityRoutes(app, '/pc', pcAuthMiddleware, req => req.pcUser);
  registerSmartPlaylistRoutes(app, '/pc', pcAuthMiddleware, req => req.pcUser);
  registerUserPlaylistRoutes(app, '/pc', pcAuthMiddleware, req => req.pcUser);
  registerUserAccountRoutes(app, '/pc', pcAuthMiddleware, req => req.pcUser);
  registerSpotifyRoutes(app, '/pc', pcAuthMiddleware, req => req.pcUser);
  registerRadioRoutes(app, '/pc', pcAuthMiddleware);
  registerPlaybackRoutes(app, '/pc', pcAuthMiddleware, req => req.pcUser);
  registerWrappedUserRoutes(app, '/pc', pcAuthMiddleware, req => req.pcUser.id);
  const adminOnly = (_req, res) => res.status(403).json({ error: 'La biblioteca solo se modifica desde el panel de administración' });
  app.post('/pc/folderplaylists/sync', pcAuthMiddleware, adminOnly);
  app.post('/pc/refresh-covers', pcAuthMiddleware, adminOnly);
  /**
   * LOGIN - Autenticación para PC
   */
  app.post('/pc/login', async (req, res) => {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ error: 'Faltan datos' });
    }

    try {
      const users = await readUsers();
      const user = users.find(u => u.username === username);

      const verification = user ? await verifyPassword(password, user.password) : { valid: false };
      if (!verification.valid) {
        return res.status(401).json({ error: 'Credenciales incorrectas' });
      }
      if (await rejectUnavailableLogin(user, res)) return;
      if (verification.upgradedHash) {
        user.password = verification.upgradedHash;
        await writeUsers(users);
      }
      if (user.mustChangePassword) {
        return res.json({ mustChangePassword: true, username: user.username });
      }

      const deviceType = req.body.deviceType === undefined ? 'pc' : req.body.deviceType;
      if (!['pc', 'tv'].includes(deviceType)) {
        return res.status(400).json({ error: "deviceType debe ser 'pc' o 'tv'" });
      }
      const sessionId = await createDeviceSession(
        user.id,
        deviceType,
        normalizeDeviceName(req.body.deviceName, deviceType === 'tv' ? 'TV' : 'PC')
      );
      const role = getUserRole(user);
      const token = jwt.sign(
        { username: user.username, id: user.id, role, authVersion: user.authVersion || 0, sessionId },
        PC_JWT_SECRET,
        { expiresIn: '30d' }
      );

      activeListeners.set(user.id, { songId: null, isPlaying: false, timestamp: Date.now() });
      evaluateUserAchievements(user.id).catch(() => {});

      res.json({ token, username: user.username, id: user.id, sessionId, role });
    } catch (error) {
      res.status(500).json({ error: 'Error en el servidor' });
    }
  });

  app.post('/pc/password/change', async (req, res) => {
    const { username, currentPassword, newPassword, confirmPassword } = req.body;
    if (![username, currentPassword, newPassword, confirmPassword].every(value => typeof value === 'string' && value)) {
      return res.status(400).json({ error: 'Faltan datos para cambiar la contraseña' });
    }
    const users = await readUsers();
    const user = users.find(item => item.username === username);
    if (!user) return res.status(401).json({ error: 'Usuario o contraseña temporal incorrectos' });
    const deviceType = req.body.deviceType === undefined ? 'pc' : req.body.deviceType;
    if (!['pc', 'tv'].includes(deviceType)) {
      return res.status(400).json({ error: "deviceType debe ser 'pc' o 'tv'" });
    }
    if (await rejectUnavailableLogin(user, res)) return;
    const result = await changeRequiredPassword(users, user, currentPassword, newPassword, confirmPassword);
    if (result.error) return res.status(result.status).json({ error: result.error });
    const sessionId = await createDeviceSession(
      user.id,
      deviceType,
      normalizeDeviceName(req.body.deviceName, deviceType === 'tv' ? 'TV' : 'PC')
    );
    const role = getUserRole(user);
    const token = jwt.sign(
      { username: user.username, id: user.id, role, authVersion: user.authVersion, sessionId },
      PC_JWT_SECRET,
      { expiresIn: '30d' }
    );
    res.json({ token, username: user.username, id: user.id, sessionId, role });
  });

  /**
   * VERIFICACIÓN - Verifica que el token sea válido
   */
  app.get('/pc/verify', pcAuthMiddleware, (req, res) => {
    res.json({ valid: true, username: req.pcUser.username, id: req.pcUser.id, role: getUserRole(req.pcUser) });
  });

  app.post('/pc/performance', pcAuthMiddleware, async (req, res) => {
    const durationMs = Number(req.body.durationMs);
    const platform = req.body.platform;
    if (
      req.body.metricType !== 'playback_start'
      || !['pc', 'tv'].includes(platform)
      || !Number.isInteger(durationMs)
      || durationMs < 0
      || durationMs > 300000
    ) {
      return res.status(400).json({ error: 'Medición de rendimiento no válida' });
    }
    await recordPerformanceMetric({ metricType: 'playback_start', platform, durationMs });
    res.status(202).json({ recorded: true });
  });

  /**
   * VERSIÓN - Obtiene versión de PC
   */
  app.get('/pc/version', pcAuthMiddleware, async (req, res) => {
    try {
      const release = await readVersion();
      const version = { ...(release.pc || { version: '1.0.0', exeUrl: '' }) };
      if (req.query.buildNumber === undefined && version.legacyVersion) {
        version.version = version.legacyVersion;
      }
      delete version.legacyVersion;
      res.json(version);
    } catch (error) {
      res.status(500).json({ error: 'Error al leer versión' });
    }
  });

  /**
   * CHANGELOG/NOTAS - Obtiene actualizaciones de PC
   */
  app.get('/pc/changelog', pcAuthMiddleware, async (req, res) => {
    try {
      const changelog = await readChangelog();
      res.json(changelog.pc || { version: '1.0.0', notes: '' });
    } catch (error) {
      res.status(500).json({ error: 'Error al leer actualizaciones' });
    }
  });

  /**
   * CANCIONES - Lista todas las canciones disponibles
   */
  app.get('/pc/songs', pcAuthMiddleware, async (req, res) => {
    try {
      const data = await readData();
      const { search } = req.query;
      let songs = data.songs;

      if (search) {
        const s = String(search).toLowerCase();
        songs = songs.filter(song =>
          String(song.title || '').toLowerCase().includes(s) ||
          String(song.artist || '').toLowerCase().includes(s) ||
          String(song.album || '').toLowerCase().includes(s) ||
          String(song.genre || '').toLowerCase().includes(s)
        );
      }

      res.json(songs);
    } catch (error) {
      res.status(500).json({ error: 'Error al obtener canciones' });
    }
  });

  /**
   * MIS CANCIONES - Canciones del usuario actual
   */
  app.get('/pc/mysongs', pcAuthMiddleware, async (req, res) => {
    try {
      const users = await readUsers();
      const user = users.find(u => u.id === req.pcUser.id);

      if (!user) {
        return res.status(404).json({ error: 'Usuario no encontrado' });
      }

      const data = await readData();
      const mySongIds = new Set(user.songs || []);

      res.json(data.songs.filter(s => mySongIds.has(s.id)));
    } catch (error) {
      res.status(500).json({ error: 'Error al obtener tus canciones' });
    }
  });

  /**
   * FAVORITOS - Obtener favoritos
   */
  app.get('/pc/favorites', pcAuthMiddleware, async (req, res) => {
    try {
      const users = await readUsers();
      const user = users.find(u => u.id === req.pcUser.id);
      res.json(user?.favorites || []);
    } catch (error) {
      res.status(500).json({ error: 'Error al obtener favoritos' });
    }
  });

  /**
   * AGREGAR FAVORITO
   */
  app.post('/pc/favorites/:id', pcAuthMiddleware, async (req, res) => {
    try {
      const users = await readUsers();
      const idx = users.findIndex(u => u.id === req.pcUser.id);

      if (idx === -1) {
        return res.status(404).json({ error: 'Usuario no encontrado' });
      }

      if (!users[idx].favorites) users[idx].favorites = [];
      if (!users[idx].favorites.includes(req.params.id)) {
        users[idx].favorites.push(req.params.id);
        await writeUsers(users);
        evaluateUserAchievements(req.pcUser.id).catch(() => {});
      }

      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: 'Error al agregar favorito' });
    }
  });

  /**
   * ELIMINAR FAVORITO
   */
  app.delete('/pc/favorites/:id', pcAuthMiddleware, async (req, res) => {
    try {
      const users = await readUsers();
      const idx = users.findIndex(u => u.id === req.pcUser.id);

      if (idx === -1) {
        return res.status(404).json({ error: 'Usuario no encontrado' });
      }

      users[idx].favorites = (users[idx].favorites || []).filter(id => id !== req.params.id);
      await writeUsers(users);

      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: 'Error al eliminar favorito' });
    }
  });

  /**
   * FOLDER PLAYLISTS - Playlists automáticas desde carpetas
   */
  app.get('/pc/folderplaylists', pcAuthMiddleware, async (req, res) => {
    try {
      if (req.query.includeSongs === 'false') {
        return res.json(await readFolderPlaylistMetadata());
      }
      const data = await readDataPl({ throwOnError: true });
      res.json(data.playlists || []);
    } catch (error) {
      res.status(500).json({ error: 'Error al obtener folder playlists' });
    }
  });

  app.get('/pc/folderplaylists/:id/songs', pcAuthMiddleware, async (req, res) => {
    const page = parsePlaylistPageQuery(req.query);
    if (!page) return res.status(400).json({ error: 'Paginación no válida' });
    const result = await readFolderPlaylistSongPage(req.params.id, page);
    if (!result) return res.status(404).json({ error: 'Playlist no encontrada' });
    res.json(result);
  });

  app.post('/pc/folderplaylists/sync', pcAuthMiddleware, async (req, res) => {
    try {
      await syncPlaylistDir({ fetchMissingCovers: false });
      const data = await readDataPl();
      res.json({ success: true, count: data.playlists.length });
    } catch (error) {
      res.status(500).json({ error: 'Error al sincronizar folder playlists' });
    }
  });

  /**
   * HEARTBEAT - Actualiza el estado de reproducción
   */
  app.post('/pc/heartbeat', pcAuthMiddleware, async (req, res) => {
    try {
      // playlistId/playlistType son opcionales (compatibles con clientes viejos).
      const { songId, isPlaying, elapsedMs, playlistId, playlistType } = req.body;
      updatePlaybackSession(req.pcUser.id, req.body, 'pc');
      const prev = activeListeners.get(req.pcUser.id);
      const now = Date.now();
      // Sólo cuenta como "nueva reproducción" si cambia la canción (o es la
      // primera vez que vemos a este usuario reproducir algo). Antes
      // también se disparaba con "!prev.isPlaying", lo que hacía que pausar
      // y reanudar la MISMA canción se contara como una reproducción nueva
      // (inflaba "canciones reproducidas", el contador de "misma canción
      // repetida" y disparaba logros de golpe). Un simple resume ya NO cuenta.
      const isNewPlay = !!(songId && isPlaying && (!prev || songId !== prev.songId));
      let recentPlays;

      // IMPORTANTE: actualizar activeListeners AQUÍ, de forma síncrona y
      // ANTES de cualquier `await` (misma razón que en /api/heartbeat: evita
      // que dos heartbeats casi simultáneos del mismo usuario lean el mismo
      // `prev` desactualizado y ambos se cuenten como "nueva reproducción").
      activeListeners.set(req.pcUser.id, { songId, isPlaying: !!isPlaying, timestamp: now });

      // Registrar tiempo escuchado
      if (typeof elapsedMs === 'number' && elapsedMs > 0 && elapsedMs < 7200000) {
        const elapsedSecs = Math.round(elapsedMs / 1000);
        const stats = await readStats();
        stats.totalListeningSeconds += elapsedSecs;

        const today = new Date().toISOString().slice(0, 10);
        stats.dailyListening[today] = (stats.dailyListening[today] || 0) + elapsedSecs;

        await writeStats(stats);
        addListeningSeconds(req.pcUser.id, elapsedSecs).catch(() => {});
      }

      // Contar canción reproducida
      if (isNewPlay) {
        const stats = await readStats();
        stats.totalSongsPlayed++;
        await writeStats(stats);

        try {
          const data = await readData();
          const dataPl = await readDataPl();
          const song = findSongMeta(songId, data, dataPl);
          await recordSongPlay(req.pcUser.id, { id: songId, title: song?.title, artist: song?.artist });
          recentPlays = await getRecentSongPlays(req.pcUser.id);

          if (playlistId) {
            const type = playlistType === 'folder' ? 'folder' : 'manual';
            let name;
            if (type === 'folder') {
              name = dataPl.playlists.find(p => p.id === playlistId)?.name;
            } else {
              name = (data.playlists || []).find(p => p.id === playlistId)?.name;
            }
            await recordPlaylistPlay(req.pcUser.id, { id: playlistId, type, name });
          }
        } catch (e) {
          console.error('[HEARTBEAT PC] Error registrando estadísticas de usuario:', e.message);
        }
      }

      // Limpiar oyentes inactivos
      for (const [uid, data] of activeListeners.entries()) {
        if (now - data.timestamp > 180000) activeListeners.delete(uid);
      }

      const count = [...activeListeners.values()]
        .filter(d => d.songId && now - d.timestamp < 180000)
        .length;

      // evaluateUserAchievements ya se protege sola contra llamadas
      // concurrentes para el mismo usuario (ver lib/achievements.js).
      let newAchievements = [];
      if (isNewPlay) {
        try { newAchievements = await evaluateUserAchievements(req.pcUser.id); } catch {}
      }

      const response = {
        activeListeners: count,
        newAchievements: newAchievements.map(a => ({ id: a.id, icon: a.icon, title: a.title, description: a.description })),
        ...(recentPlays ? { recentPlays } : {}),
      };
      if (req.rateLimitWarning) response.warning = req.rateLimitWarning;
      res.json(response);
    } catch (error) {
      res.status(500).json({ error: 'Error en heartbeat' });
    }
  });

  /**
   * LATENCIA - Registra latencia de conexión
   */
  app.post('/pc/latency', pcAuthMiddleware, async (req, res) => {
    try {
      const { latencyMs } = req.body;

      if (typeof latencyMs === 'number' && latencyMs > 0 && latencyMs < 30000) {
        const stats = await readStats();
        stats.latencySamples.push(latencyMs);
        if (stats.latencySamples.length > 100) stats.latencySamples.shift();
        await writeStats(stats);
      }

      res.json({ ok: true });
    } catch (error) {
      res.status(500).json({ error: 'Error al registrar latencia' });
    }
  });

  /**
   * ESTADO - Obtiene estado general del servidor
   */
  app.get('/pc/status', pcAuthMiddleware, async (req, res) => {
    try {
      const data = await readData();
      const dataPl = await readDataPl();
      const users = await readUsers();
      const now = Date.now();

      const activeCount = [...activeListeners.values()]
        .filter(d => d.songId && now - d.timestamp < 120000)
        .length;

      const folderSongCount = dataPl.playlists.reduce(
        (acc, p) => acc + (p.songs?.length || 0),
        0
      );

      res.json({
        songs: data.songs.length + folderSongCount,
        playlists: (data.playlists || []).length + dataPl.playlists.length,
        users: users.length,
        activeListeners: activeCount,
        status: 'OK'
      });
    } catch (error) {
      res.status(500).json({ error: 'Error al obtener estado' });
    }
  });

  /**
   * REFRESH COVERS - Recoge carátulas .webp de la carpeta portadas/
   * para canciones que ya existían en la base de datos.
   */
  app.post('/pc/refresh-covers', pcAuthMiddleware, async (req, res) => {
    try {
      const portadaFiles = await listPortadaFiles();
      const data = await readData();
      let updatedLibrary = 0;
      for (const song of data.songs) {
        const customCover = matchCustomCover(song.filename, portadaFiles);
        if (customCover && song.coverUrl !== customCover) {
          song.coverUrl = customCover;
          updatedLibrary++;
        }
      }
      await writeData(data);
      await syncPlaylistDir({ fetchMissingCovers: false });

      const dataPl = await readDataPl();
      const matchedInPlaylists = dataPl.playlists.reduce(
        (acc, p) => acc + (p.songs || []).filter(s => matchCustomCover(s.filename, portadaFiles)).length,
        0
      );

      res.json({ success: true, updatedLibrary, matchedInPlaylists, updated: updatedLibrary + matchedInPlaylists });
    } catch (error) {
      res.status(500).json({ error: 'Error al actualizar carátulas' });
    }
  });

  /**
   * PING - Verifica conectividad
   */
  app.get('/pc/ping', pcAuthMiddleware, (req, res) => {
    res.json({ pong: Date.now() });
  });

  /**
   * LOGROS - Catálogo con estado de desbloqueo/progreso del usuario
   */
  app.get('/pc/achievements', pcAuthMiddleware, async (req, res) => {
    try {
      const achievements = await getUserAchievementsView(req.pcUser.id);
      res.json(achievements);
    } catch (error) {
      res.status(500).json({ error: 'Error al obtener logros' });
    }
  });

  /**
   * RECLAMAR LOGRO - Sólo válido para logros "client_reported"
   */
  app.post('/pc/achievements/:id/claim', pcAuthMiddleware, async (req, res) => {
    try {
      const result = await claimClientAchievement(req.pcUser.id, req.params.id);
      if (!result.ok) return res.status(400).json(result);
      res.json(result);
    } catch (error) {
      res.status(500).json({ error: 'Error al reclamar logro' });
    }
  });

  app.get('/pc/stats/me', pcAuthMiddleware, (_req, res) => {
    res.status(403).json({ error: 'Las estadísticas personales solo están disponibles en YFitops Wrapped.' });
  });
}