const PLAYBACK_SESSION_TTL_MS = 120000;
const playbackSessions = new Map();
const pendingCommands = new Map();

function commandKey(userId, deviceId) {
  return `${userId}:${deviceId}`;
}

function queueCommand(userId, deviceId, command) {
  pendingCommands.set(commandKey(userId, deviceId), { ...command, createdAt: Date.now() });
}

function normalizeSong(song, songId) {
  if (!song || String(song.id) !== String(songId)) return null;
  return {
    id: String(song.id),
    title: String(song.title || '').slice(0, 500),
    artist: String(song.artist || '').slice(0, 255),
    album: String(song.album || '').slice(0, 255),
    genre: String(song.genre || '').slice(0, 255),
    duration: Number(song.duration) || 0,
    url: String(song.url || '').slice(0, 700),
    coverUrl: song.coverUrl ? String(song.coverUrl).slice(0, 700) : null,
  };
}

function currentPosition(session, now = Date.now()) {
  const elapsed = session.isPlaying ? Math.max(0, now - session.updatedAt) : 0;
  return Math.min(session.durationMs || Number.MAX_SAFE_INTEGER, session.positionMs + elapsed);
}

export function updatePlaybackSession(userId, body, deviceType) {
  const deviceId = typeof body.deviceId === 'string' ? body.deviceId.trim() : '';
  if (!deviceId || deviceId.length > 128) return;

  const now = Date.now();
  const previous = playbackSessions.get(userId);
  const previousIsFresh = previous && now - previous.updatedAt < PLAYBACK_SESSION_TTL_MS;
  const isPlaying = body.isPlaying === true;
  const songId = body.songId === null || body.songId === undefined ? null : String(body.songId);
  const incomingSong = songId ? normalizeSong(body.song, songId) : null;

  if (previousIsFresh && previous.deviceId !== deviceId && !isPlaying) return;

  if (previousIsFresh && previous.deviceId !== deviceId && isPlaying) {
    queueCommand(userId, previous.deviceId, {
      id: `${now}-${Math.random()}`,
      action: 'pause',
    });
  }

  playbackSessions.set(userId, {
    deviceId,
    deviceType: deviceType === 'pc' ? 'pc' : 'android',
    songId,
    song: incomingSong || (previous?.songId === songId ? previous.song : null),
    isPlaying,
    positionMs: Math.max(0, Number(body.positionMs) || 0),
    durationMs: Math.max(0, Number(body.durationMs) || 0),
    updatedAt: now,
  });
}

export function registerPlaybackRoutes(app, prefix, authMiddleware, getUser) {
  app.get(`${prefix}/playback`, authMiddleware, (req, res) => {
    const deviceId = typeof req.query.deviceId === 'string' ? req.query.deviceId.trim() : '';
    if (!deviceId || deviceId.length > 128) {
      return res.status(400).json({ error: 'Dispositivo no válido' });
    }

    const userId = getUser(req).id;
    const now = Date.now();
    const session = playbackSessions.get(userId);
    if (session && now - session.updatedAt >= PLAYBACK_SESSION_TTL_MS) {
      playbackSessions.delete(userId);
    }
    const activeSession = playbackSessions.get(userId);
    const commandId = commandKey(userId, deviceId);
    const queuedCommand = pendingCommands.get(commandId);
    const command = queuedCommand && now - queuedCommand.createdAt < PLAYBACK_SESSION_TTL_MS
      ? queuedCommand
      : null;
    pendingCommands.delete(commandId);

    res.json({
      session: activeSession ? {
        ...activeSession,
        positionMs: currentPosition(activeSession, now),
      } : null,
      command,
    });
  });

  app.post(`${prefix}/playback/control`, authMiddleware, (req, res) => {
    const { sourceDeviceId, targetDeviceId, action } = req.body;
    if (
      typeof sourceDeviceId !== 'string'
      || sourceDeviceId.length > 128
      || typeof targetDeviceId !== 'string'
      || targetDeviceId.length > 128
      || !['pause', 'play', 'next', 'previous', 'transfer'].includes(action)
    ) {
      return res.status(400).json({ error: 'Control de reproducción no válido' });
    }

    const userId = getUser(req).id;
    const session = playbackSessions.get(userId);
    if (
      !session
      || Date.now() - session.updatedAt >= PLAYBACK_SESSION_TTL_MS
      || session.deviceId !== targetDeviceId
    ) {
      return res.status(409).json({ error: 'El dispositivo ya no está reproduciendo' });
    }
    if (action === 'transfer' && sourceDeviceId === targetDeviceId) {
      return res.status(400).json({ error: 'La reproducción ya está en este dispositivo' });
    }
    if (action === 'transfer' && !session.song) {
      return res.status(409).json({ error: 'No hay información de la canción para transferir' });
    }

    const id = `${Date.now()}-${Math.random()}`;
    if (action === 'transfer') {
      queueCommand(userId, targetDeviceId, { id, action: 'pause' });
      queueCommand(userId, sourceDeviceId, {
        id,
        action: 'transfer',
        song: session.song,
        positionMs: currentPosition(session),
      });
    } else {
      queueCommand(userId, targetDeviceId, { id, action });
    }
    res.json({ accepted: true });
  });
}
