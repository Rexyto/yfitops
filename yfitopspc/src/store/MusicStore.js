import { create } from 'zustand';
import {
  pcFetchSongs, pcFetchFavorites, pcToggleFavorite,
  pcFetchPlaylists, pcFetchFolderPlaylists, pcFetchRecentHistory, pcFetchProfile, pcUpdateSong,
  pcCreatePlaylist, pcUpdatePlaylist, pcDeletePlaylist, pcSharePlaylist, pcCreateSongShare,
  pcAddPlaylistCollaborator, pcCreateCollaboratorInvite, pcRemovePlaylistCollaborator, pcUploadPlaylistCover,
  pcUploadCover, pcFetchListeners, pcHeartbeat, pcFetchPlayback, pcControlPlayback, pcFetchRadioSong, SERVER_URL,
  pcFetchAchievements, pcClaimAchievement, pcReportPlaybackStart,
} from '../api';

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

let _audio = null;
let _heartbeatInterval = null;  // intervalo del heartbeat
let _heartbeatStart = null;     // timestamp del último heartbeat, para calcular elapsedMs
let _playlistRefreshInterval = null;
let _playbackSyncInterval = null;
let _radioSession = 0;
let _radioPrefetch = null;
const PLAYBACK_DEVICE_KEY = 'yfitops.playbackDeviceId';
const PLAYBACK_DEVICE_ID = (() => {
  const existing = localStorage.getItem(PLAYBACK_DEVICE_KEY);
  if (existing) return existing;
  const id = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  localStorage.setItem(PLAYBACK_DEVICE_KEY, id);
  return id;
})();

function prefetchRadioSong(token, excludeSongId, session) {
  const record = {
    session,
    excludeSongId: String(excludeSongId),
    promise: pcFetchRadioSong(token, excludeSongId),
  };
  record.promise.catch(() => {});
  _radioPrefetch = record;
}

// playSong ya manda su propio heartbeat explícito (con el tiempo escuchado
// de la canción anterior incluido). El audio nuevo dispara igualmente su
// evento 'play' justo después, y sin este flag ese evento mandaría UN
// SEGUNDO heartbeat casi al mismo tiempo para el mismo cambio de canción:
// dos peticiones concurrentes que, si el servidor las procesaba a la vez,
// podían contarse las dos como "nueva reproducción" (canción/logro
// duplicados). Con el flag, el próximo evento 'play' de un audio recién
// creado por playSong se ignora (el estado sí se actualiza, solo se omite
// el heartbeat) porque ya se mandó explícitamente. Un resume normal
// (resumeSong) no toca este flag, así que sigue mandando su heartbeat
// desde el propio evento 'play', como siempre.
let _suppressNextPlayHeartbeat = false;

// ── Discord Rich Presence ───────────────────────────────────
function sanitizeForDiscord(text, maxLen = 128) {
  if (!text) return null;
  // Corta cualquier cosa después de | (suele ser texto de descripción pegado al título de YouTube)
  let clean = text.split('|')[0].trim();
  // Quita coletillas comunes de YouTube
  clean = clean.replace(/\(Visualizer\)|\(Official.*?\)|\(Lyric.*?\)|\(Audio\)/gi, '').trim();
  if (clean.length > maxLen) clean = clean.slice(0, maxLen - 1).trim() + '…';
  return clean || null;
}

function updateDiscordPresence(song, { paused = false } = {}) {
  if (!song) return;

  const cleanTitle = sanitizeForDiscord(song.title, 128);
  const hasRealArtist = song.artist && song.artist.trim() && song.artist !== 'Desconocido';
  const cleanArtist = hasRealArtist ? sanitizeForDiscord(song.artist, 128) : null;

  window.electronAPI?.discordUpdate({
    title: cleanTitle || 'Canción sin título',
    artist: cleanArtist, // null si no hay artista real; discordRpc.js lo maneja
    coverUrl: song.coverUrl ? `${SERVER_URL}${song.coverUrl}` : null,
    paused,
  });
}

// ── Heartbeat ────────────────────────────────────────────────
// Llama al servidor cada 30s mientras hay canción reproduciéndose.
// Envía: songId, isPlaying, elapsedMs (tiempo real escuchado desde el último beat)
// Cuando el servidor detecta que se están mandando peticiones muy seguido
// (sin llegar todavía al bloqueo de verdad) manda un aviso amistoso en la
// propia respuesta del heartbeat. Se muestra como un toast normal, sin
// cortar nada: es solo un "oye, más despacio" antes de que el rate limit
// real entre en acción.
function handleRateLimitWarning(warning) {
  if (!warning) return;
  useMusicStore.setState({ rateLimitWarning: { message: warning, _toastId: `warn-${Date.now()}` } });
}

function startHeartbeat(getState) {
  stopHeartbeat();
  _heartbeatStart = Date.now();

  _heartbeatInterval = setInterval(async () => {
    const { token, currentSong, isPlaying, currentPlaylistContext } = getState();
    if (!token) return;

    const now = Date.now();
    const elapsedMs = isPlaying ? (now - (_heartbeatStart || now)) : 0;
    _heartbeatStart = now;

    try {
      const data = await pcHeartbeat(token, {
        songId: currentSong?.id || null,
        isPlaying,
        elapsedMs,
        playlistId: currentPlaylistContext?.id || null,
        playlistType: currentPlaylistContext?.type || null,
        deviceId: PLAYBACK_DEVICE_ID,
        positionMs: useMusicStore.getState().position,
        durationMs: useMusicStore.getState().duration,
        song: currentSong,
      });
      if (typeof data.activeListeners === 'number') {
        useMusicStore.setState({ activeListeners: data.activeListeners });
      }
      handleNewAchievements(data.newAchievements);
      handleRateLimitWarning(data.warning);
    } catch {} // Sin conexión: ignorar silenciosamente
  }, 30000); // cada 30 segundos
}

function stopHeartbeat() {
  if (_heartbeatInterval) {
    clearInterval(_heartbeatInterval);
    _heartbeatInterval = null;
  }
  _heartbeatStart = null;
}

async function syncPlayback(getState) {
  const { token } = getState();
  if (!token) return;
  try {
    const data = await pcFetchPlayback(token, PLAYBACK_DEVICE_ID);
    const session = data.session?.deviceId === PLAYBACK_DEVICE_ID ? null : data.session;
    const state = useMusicStore.getState();
    if (session || state.remotePlayback || state.playbackControlError) {
      useMusicStore.setState({ remotePlayback: session, playbackControlError: '' });
    }
    const command = data.command;
    if (!command) return;
    const store = useMusicStore.getState();
    if (command.action === 'pause') store.pauseSong();
    else if (command.action === 'play') store.resumeSong();
    else if (command.action === 'next') store.playNext();
    else if (command.action === 'previous') store.playPrevious();
    else if (command.action === 'transfer') {
      if (!command.song) throw new Error('No se recibió la canción para transferir');
      await store.playSong(command.song, [command.song], null, { startPositionMs: command.positionMs });
    }
  } catch (error) {
    if (error.status === 401 && getState().token === token) {
      getState().logout();
      return;
    }
    useMusicStore.setState({ playbackControlError: error.message || 'No se pudo sincronizar la reproducción' });
  }
}

function startPlaybackSync(getState) {
  if (_playbackSyncInterval) clearInterval(_playbackSyncInterval);
  syncPlayback(getState);
  _playbackSyncInterval = setInterval(() => syncPlayback(getState), 2000);
}

function startPlaylistRefresh(getState) {
  if (_playlistRefreshInterval) clearInterval(_playlistRefreshInterval);
  _playlistRefreshInterval = setInterval(async () => {
    const { token } = getState();
    if (!token) return;
    try {
      const playlists = await pcFetchPlaylists(token);
      useMusicStore.setState({ playlists });
    } catch (error) {
      console.warn('No se pudieron sincronizar las playlists colaborativas:', error.message);
    }
  }, 15000);
}

// Cuando el servidor avisa (en la respuesta del heartbeat) de que se ha
// desbloqueado algún logro nuevo: lo marcamos como desbloqueado en la
// lista local (sin tener que recargar todo el catálogo) y lo metemos en
// la cola de notificaciones para que la UI muestre un toast.
function handleNewAchievements(newAchievements) {
  if (!Array.isArray(newAchievements) || newAchievements.length === 0) return;
  useMusicStore.setState(state => ({
    achievements: state.achievements.map(a => {
      const unlocked = newAchievements.find(n => n.id === a.id);
      return unlocked ? { ...a, unlocked: true, unlockedAt: new Date().toISOString(), progress: a.threshold } : a;
    }),
    achievementToasts: [...state.achievementToasts, ...newAchievements.map(a => ({ ...a, _toastId: `${a.id}-${Date.now()}-${Math.random()}` }))],
  }));
}

// Envía un heartbeat inmediato (al cambiar canción o estado play/pause)
async function sendHeartbeatNow(token, songId, isPlaying, elapsedMs = 0) {
  if (!token) return;
  try {
    const { currentPlaylistContext } = useMusicStore.getState();
    const data = await pcHeartbeat(token, {
      songId, isPlaying, elapsedMs,
      playlistId: currentPlaylistContext?.id || null,
      playlistType: currentPlaylistContext?.type || null,
      deviceId: PLAYBACK_DEVICE_ID,
      positionMs: useMusicStore.getState().position,
      durationMs: useMusicStore.getState().duration,
      song: useMusicStore.getState().currentSong,
    });
    if (typeof data.activeListeners === 'number') {
      useMusicStore.setState({ activeListeners: data.activeListeners });
    }
    handleNewAchievements(data.newAchievements);
    handleRateLimitWarning(data.warning);
    if (isPlaying && songId) {
      useMusicStore.setState({ recentPlays: await pcFetchRecentHistory(token) });
    }
  } catch {}
}

const useMusicStore = create((set, get) => ({
  token: null,
  username: null,
  role: 'user',
  songs: [],
  favorites: [],
  playlists: [],
  recentPlays: [],
  profile: null,
  folderPlaylists: [],
  activeListeners: 0,
  currentSong: null,
  remotePlayback: null,
  playbackControlError: '',
  isPlaying: false,
  position: 0,
  duration: 0,
  isLooping: false,
  currentPlaylist: [],
  currentIndex: 0,
  volume: 1,
  queue: [], // ── Cola de reproducción (independiente de currentPlaylist) ──
  isRadioActive: false,
  radioLoading: false,
  radioError: null,

  // ── Logros del usuario ──
  achievements: [],          // catálogo completo con { unlocked, progress, ... } para este usuario
  achievementsLoading: false,
  achievementToasts: [],     // cola de logros recién desbloqueados, para mostrar notificaciones
  rateLimitWarning: null,    // aviso amistoso de "vas muy rápido" antes del bloqueo real

  // Qué playlist/colección está sonando ahora mismo (si la hay), para que
  // el servidor pueda contar reproducciones por playlist.
  currentPlaylistContext: null, // { id, type: 'manual' | 'folder', name }

  login: async (token, username, role = 'user') => {
    console.log('🔑 Iniciando login...', { token: token?.substring(0, 20) + '...', username });
    const cleanToken = typeof token === 'string' ? token.trim() : '';
    if (!cleanToken) {
      console.error('❌ Token vacío recibido');
      throw new Error('Token inválido recibido del servidor');
    }
    set({ token: cleanToken, username, role: role === 'superadmin' ? 'superadmin' : 'user' });
    await window.electronAPI?.setSession(cleanToken, username);
    console.log('✅ Token guardado, cargando datos...');
    await get().fetchAll(cleanToken);
    // Arrancar heartbeat al iniciar sesión
    startHeartbeat(get);
    startPlaybackSync(get);
    startPlaylistRefresh(get);
    // Los logros no son críticos para poder usar la app: se cargan sin bloquear el login.
    get().fetchAchievements();
  },

  requestRemotePlaybackControl: async action => {
    const session = get().remotePlayback;
    if (!session) throw new Error('No hay otro dispositivo reproduciendo');
    await pcControlPlayback(get().token, {
      sourceDeviceId: PLAYBACK_DEVICE_ID,
      targetDeviceId: session.deviceId,
      action,
    });
  },

  transferPlaybackHere: async () => {
    const session = get().remotePlayback;
    if (!session) throw new Error('No hay otro dispositivo reproduciendo');
    await pcControlPlayback(get().token, {
      sourceDeviceId: PLAYBACK_DEVICE_ID,
      targetDeviceId: session.deviceId,
      action: 'transfer',
    });
  },

  logout: () => {
    _radioSession += 1;
    _radioPrefetch = null;
    stopHeartbeat();
    if (_playbackSyncInterval) clearInterval(_playbackSyncInterval);
    _playbackSyncInterval = null;
    if (_playlistRefreshInterval) clearInterval(_playlistRefreshInterval);
    _playlistRefreshInterval = null;
    get().stopAudio();
    window.electronAPI?.clearSession();
    set({
      token: null, username: null, role: 'user',
      songs: [], favorites: [], playlists: [], folderPlaylists: [], recentPlays: [], profile: null,
      currentSong: null, isPlaying: false, position: 0, duration: 0,
      remotePlayback: null, playbackControlError: '',
      queue: [], currentPlaylistContext: null,
      isRadioActive: false, radioLoading: false, radioError: null,
      achievements: [], achievementToasts: [], rateLimitWarning: null,
    });
  },

  fetchAll: async (token) => {
    console.log('📥 fetchAll iniciado con token:', token?.substring(0, 20) + '...');
    const t = token || get().token;
    if (!t) {
      console.error('❌ No hay token para fetchAll');
      return;
    }
    console.log('📥 Cargando: songs, favorites, playlists, folderPlaylists, recentPlays...');
    const [songs, favorites, playlists, folderPlaylists, recentPlays, profile] = await Promise.all([
      pcFetchSongs(t),
      pcFetchFavorites(t),
      pcFetchPlaylists(t),
      pcFetchFolderPlaylists(t),
      pcFetchRecentHistory(t),
      pcFetchProfile(t),
    ]);
    console.log('✅ Datos cargados:', { songs: songs?.length, favorites: favorites?.length, playlists: playlists?.length, folderPlaylists: folderPlaylists?.length, recentPlays: recentPlays?.length });
    set({ songs, favorites, playlists, folderPlaylists, recentPlays, profile });
  },

  fetchSongs: async () => {
    const songs = await pcFetchSongs(get().token);
    set({ songs });
  },

  createPlaylist: async (name, visibility = 'private') => {
    const playlist = await pcCreatePlaylist(get().token, name, [], '#1DB954', visibility);
    set(state => ({ playlists: [playlist, ...state.playlists] }));
    return playlist;
  },

  updatePlaylist: async (playlistId, updates) => {
    const previousPlaylist = get().playlists.find(item => String(item.id) === String(playlistId));
    const playlist = await pcUpdatePlaylist(get().token, playlistId, {
      ...updates,
      revision: updates.revision || previousPlaylist?.revision,
    });
    if (!playlist?.id) throw new Error(playlist?.error || 'No se pudo actualizar la playlist');
    set(state => ({ playlists: state.playlists.map(item => item.id === playlistId ? playlist : item) }));

    const previousSongIds = new Set((previousPlaylist?.songs || []).map(String));
    const addedSongIds = (playlist.songs || []).map(String).filter(id => !previousSongIds.has(id));
    if (addedSongIds.length) {
      const { default: useSettingsStore } = await import('./SettingsStore');
      const settings = useSettingsStore.getState();
      const isDownloaded = settings.offlinePlaylists.some(item => String(item.id) === String(playlistId));
      if (isDownloaded && settings.downloadRules.autoSaveNewTracks) {
        try {
          const songsById = new Map(get().songs.map(song => [String(song.id), song]));
          const songsForPlaylist = (playlist.songs || []).map(id => songsById.get(String(id)));
          if (songsForPlaylist.some(song => !song)) {
            throw new Error('No se pudieron cargar todas las canciones de la playlist para guardarlas offline.');
          }
          const songsWithUrls = songsForPlaylist.map(song => {
            const url = `${SERVER_URL}${song.url}`;
            const markedUrl = url.includes('?') ? `${url}&yfitops_client=pc` : `${url}?yfitops_client=pc`;
            return { ...song, _fullUrl: markedUrl };
          });
          await settings.downloadPlaylist({
            id: playlist.id,
            name: playlist.name,
            type: 'manual',
            coverColor: playlist.coverColor,
            coverUrl: playlist.coverUrl,
            totalDuration: playlist.totalDuration,
          }, songsWithUrls);
        } catch (error) {
          settings.setOfflineDownloadNotice(error.message || 'No se pudieron guardar automáticamente las nuevas canciones.');
          console.error('[OFFLINE] No se pudieron guardar automáticamente las nuevas canciones:', error);
        }
      }
    }
    return playlist;
  },

  deletePlaylist: async (playlistId) => {
    await pcDeletePlaylist(get().token, playlistId);
    set(state => ({ playlists: state.playlists.filter(item => item.id !== playlistId) }));
  },

  sharePlaylist: (playlistId) => pcSharePlaylist(get().token, playlistId),
  shareSong: (songId) => pcCreateSongShare(get().token, songId),
  createCollaboratorInvite: (playlistId, permission) => pcCreateCollaboratorInvite(get().token, playlistId, permission),

  addPlaylistCollaborator: async (playlistId, username, permission) => {
    const collaborators = await pcAddPlaylistCollaborator(get().token, playlistId, username, permission);
    set(state => ({
      playlists: state.playlists.map(item => item.id === playlistId ? { ...item, collaborators } : item),
    }));
    return collaborators;
  },

  removePlaylistCollaborator: async (playlistId, username) => {
    const collaborators = await pcRemovePlaylistCollaborator(get().token, playlistId, username);
    set(state => ({
      playlists: state.playlists.map(item => item.id === playlistId ? { ...item, collaborators } : item),
    }));
    return collaborators;
  },

  uploadPlaylistCover: async (playlistId, file) => {
    const currentPlaylist = get().playlists.find(item => String(item.id) === String(playlistId));
    const result = await pcUploadPlaylistCover(get().token, playlistId, file, currentPlaylist?.revision);
    set(state => ({
      playlists: state.playlists.map(item => item.id === playlistId
        ? { ...item, coverUrl: result.coverUrl, revision: result.revision || item.revision }
        : item),
    }));
    return result;
  },

  fetchListeners: async () => {
    const count = await pcFetchListeners(get().token);
    set({ activeListeners: count });
  },

  // ── Logros y estadísticas ─────────────────────────────────
  // Todo viene del servidor: el catálogo (incluidos logros que un admin
  // haya añadido desde el panel web) y el progreso real de este usuario.
  fetchAchievements: async () => {
    const { token } = get();
    if (!token) return;
    set({ achievementsLoading: true });
    try {
      const achievements = await pcFetchAchievements(token);
      set({ achievements, achievementsLoading: false });
    } catch {
      set({ achievementsLoading: false });
    }
  },

  // Reclama un logro "clientReported" (ej. primera descarga offline).
  // Si el servidor lo confirma, se refleja al momento en la lista local.
  claimAchievement: async (achievementId) => {
    const { token } = get();
    if (!token) return;
    try {
      const result = await pcClaimAchievement(token, achievementId);
      if (result?.ok && !result.alreadyUnlocked) {
        set(state => ({
          achievements: state.achievements.map(a =>
            a.id === achievementId ? { ...a, unlocked: true, unlockedAt: new Date().toISOString(), progress: a.threshold } : a
          ),
          achievementToasts: [...state.achievementToasts, { ...result.achievement, _toastId: `${achievementId}-${Date.now()}` }],
        }));
      }
    } catch {}
  },

  dismissAchievementToast: (toastId) => {
    set(state => ({ achievementToasts: state.achievementToasts.filter(t => t._toastId !== toastId) }));
  },

  dismissRateLimitWarning: () => {
    set({ rateLimitWarning: null });
  },

  toggleFavorite: async (songId) => {
    const isFav = get().favorites.includes(songId);
    set({ favorites: isFav ? get().favorites.filter(id => id !== songId) : [...get().favorites, songId] });
    const updated = await pcToggleFavorite(get().token, songId, isFav);
    set({ favorites: updated });
  },

  updateSong: async (songId, updates) => {
    const updated = await pcUpdateSong(get().token, songId, updates);
    set({ songs: get().songs.map(s => s.id === songId ? updated : s) });
    if (get().currentSong?.id === songId) set({ currentSong: updated });
  },

  uploadCover: async (songId, file) => {
    const updated = await pcUploadCover(get().token, songId, file);
    set({ songs: get().songs.map(s => s.id === songId ? updated : s) });
    if (get().currentSong?.id === songId) {
      set({ currentSong: updated });
      // La carátula cambió en la canción que está sonando: refrescar presencia
      updateDiscordPresence(updated, { paused: !get().isPlaying });
    }
  },

  stopAudio: () => {
    if (_audio) { _audio.pause(); _audio.src = ''; _audio = null; }
    set({ isPlaying: false, position: 0 });
    window.electronAPI?.discordClear();
  },

  playSong: async (song, playlist = [], playlistContext = null, { fromRadio = false, startPositionMs = 0 } = {}) => {
    if (!fromRadio && get().isRadioActive) {
      _radioSession += 1;
      _radioPrefetch = null;
      set({ isRadioActive: false, radioLoading: false, radioError: null });
    }
    const { token } = get();
    const playbackRequestedAt = performance.now();

    // Calcular tiempo escuchado antes de cambiar de canción
    const elapsedMs = _heartbeatStart ? Date.now() - _heartbeatStart : 0;
    _heartbeatStart = Date.now();

    if (_audio) { _audio.pause(); _audio.src = ''; _audio = null; }

    const pl = playlist.length > 0 ? playlist : [song];
    const idx = pl.findIndex(s => s.id === song.id);

    // Si la canción está descargada, se reproduce desde disco (offline);
    // si no, se hace streaming desde el servidor como siempre.
    let localPath = null;
    try { localPath = await window.electronAPI?.getLocalSongPath(song.id); } catch {}
    const streamingUrl = `${SERVER_URL}${song.url}`;
    const markedStreamingUrl = streamingUrl.includes('?')
      ? `${streamingUrl}&yfitops_client=pc`
      : `${streamingUrl}?yfitops_client=pc`;
    _audio = new Audio(localPath || markedStreamingUrl);
    _audio.volume = get().volume;
    let startupRecorded = false;

    _audio.addEventListener('timeupdate',     () => set({ position: _audio.currentTime * 1000 }));
    _audio.addEventListener('loadedmetadata', () => {
      set({ duration: _audio.duration * 1000 });
      if (startPositionMs > 0) {
        _audio.currentTime = Math.min(startPositionMs / 1000, _audio.duration || startPositionMs / 1000);
        set({ position: _audio.currentTime * 1000 });
      }
    });
    _audio.addEventListener('playing', () => {
      if (startupRecorded) return;
      startupRecorded = true;
      pcReportPlaybackStart(get().token, Math.round(performance.now() - playbackRequestedAt), 'pc')
        .catch(error => console.warn('No se pudo registrar el tiempo de inicio de reproducción:', error.message));
    });
    _audio.addEventListener('ended', () => {
      if (get().isRadioActive) {
        get().playRadioNext();
        return;
      }
      const { isLooping } = get();
      if (isLooping) { _audio.currentTime = 0; _audio.play(); return; }
      if (!get().queue.length && !get().currentPlaylist.length) {
        set({ isPlaying: false, position: 0 });
        sendHeartbeatNow(get().token, get().currentSong?.id || null, false);
        return;
      }
      // playNext ya mira primero la cola de reproducción; si está vacía,
      // sigue con la playlist/contexto actual.
      get().playNext();
    });
    _audio.addEventListener('play',  () => {
      set({ isPlaying: true });
      _heartbeatStart = Date.now();
      if (_suppressNextPlayHeartbeat) {
        // Este 'play' es el de una canción que playSong acaba de arrancar:
        // el heartbeat de este cambio ya lo manda playSong explícitamente
        // más abajo, así que aquí solo se actualiza el estado.
        _suppressNextPlayHeartbeat = false;
      } else {
        sendHeartbeatNow(get().token, get().currentSong?.id, true, 0);
      }
      updateDiscordPresence(get().currentSong, { paused: false });
    });
    _audio.addEventListener('pause', () => {
      const elapsed = _heartbeatStart ? Date.now() - _heartbeatStart : 0;
      _heartbeatStart = null;
      set({ isPlaying: false });
      sendHeartbeatNow(get().token, get().currentSong?.id, false, elapsed);
      updateDiscordPresence(get().currentSong, { paused: true });
    });

    // Se activa justo antes de arrancar esta canción nueva (ver comentario
    // en la declaración de la variable, arriba del todo del archivo). Con
    // un pequeño margen de seguridad por si el audio nunca llega a disparar
    // 'play' (autoplay bloqueado, error de red, etc.), para que el flag no
    // se quede pegado en `true` y trague por error el heartbeat de una
    // reproducción futura que no tenga nada que ver con esta.
    _suppressNextPlayHeartbeat = true;
    setTimeout(() => { _suppressNextPlayHeartbeat = false; }, 2000);
    _audio.play().catch(() => {});

    set({
      currentSong: song,
      currentPlaylist: pl,
      currentIndex: idx >= 0 ? idx : 0,
      currentPlaylistContext: playlistContext,
      isPlaying: true,
      position: 0,
    });

    // Heartbeat inmediato al cambiar canción
    sendHeartbeatNow(token, song.id, true, elapsedMs);

    // Presencia de Discord para la nueva canción
    updateDiscordPresence(song, { paused: false });
  },

  // pauseSong/resumeSong ya NO mandan el heartbeat aquí directamente: los
  // listeners 'pause'/'play' del elemento <audio> (registrados en
  // playSong) ya lo hacen. Mandarlo aquí también duplicaba cada pausa/
  // reanudación en dos peticiones al servidor — con uso normal no pasaba
  // nada grave, pero al probar pausando/reanudando varias veces seguidas
  // podía agotar el límite de peticiones (rate limit) sin motivo real.
  pauseSong: () => {
    _audio?.pause();
  },

  resumeSong: () => {
    _audio?.play();
  },

  playNext: () => {
    if (get().isRadioActive) {
      get().playRadioNext();
      return;
    }
    const { queue, currentPlaylist, currentIndex, currentPlaylistContext } = get();

    // Si hay canciones en la cola, tienen prioridad sobre la playlist actual.
    // Al reproducirse desde la cola se pierde el contexto de playlist (no
    // pertenecen a ninguna en concreto).
    if (queue.length > 0) {
      const [next, ...rest] = queue;
      set({ queue: rest });
      get().playSong(next, currentPlaylist.length ? currentPlaylist : [next], null);
      return;
    }

    if (!currentPlaylist.length) return;
    get().playSong(currentPlaylist[(currentIndex + 1) % currentPlaylist.length], currentPlaylist, currentPlaylistContext);
  },

  playPrevious: () => {
    if (get().isRadioActive) {
      get().playRadioNext();
      return;
    }
    const { currentPlaylist, currentIndex, currentPlaylistContext } = get();
    if (!currentPlaylist.length) return;
    const prev = currentIndex === 0 ? currentPlaylist.length - 1 : currentIndex - 1;
    get().playSong(currentPlaylist[prev], currentPlaylist, currentPlaylistContext);
  },

  seekTo:      (ms) => { if (_audio) _audio.currentTime = ms / 1000; set({ position: ms }); },
  setPosition: (ms) => set({ position: ms }),
  toggleLoop:  () => set(s => ({ isLooping: !s.isLooping })),

  setVolume: (v) => {
    set({ volume: v });
    if (_audio) _audio.volume = v;
  },

  playShuffle: (songs, playlistContext = null) => {
    if (!songs.length) return;
    const shuffled = shuffle(songs);
    get().playSong(shuffled[0], shuffled, playlistContext);
  },

  startRadio: async () => {
    const { token, currentSong } = get();
    if (!token) throw new Error('Inicia sesión para escuchar Radio');
    const session = ++_radioSession;
    _radioPrefetch = null;
    set({
      isRadioActive: true,
      radioLoading: true,
      radioError: null,
      isLooping: false,
      queue: [],
    });
    try {
      const song = await pcFetchRadioSong(token, currentSong?.id);
      if (session !== _radioSession) return;
      await get().playSong(song, [song], null, { fromRadio: true });
      if (session !== _radioSession) return;
      set({ radioLoading: false });
      prefetchRadioSong(token, song.id, session);
    } catch (error) {
      if (session !== _radioSession) return;
      _radioSession += 1;
      _radioPrefetch = null;
      set({
        isRadioActive: false,
        radioLoading: false,
        radioError: error.message || 'No se pudo iniciar Radio',
        currentPlaylist: [],
        currentIndex: 0,
      });
    }
  },

  stopRadio: () => {
    _radioSession += 1;
    _radioPrefetch = null;
    set({
      isRadioActive: false,
      radioLoading: false,
      radioError: null,
      currentPlaylist: [],
      currentIndex: 0,
    });
  },

  playRadioNext: async () => {
    const { isRadioActive, token, currentSong, radioLoading } = get();
    if (!isRadioActive || !token || radioLoading) return;
    const session = _radioSession;
    const prefetch = _radioPrefetch;
    _radioPrefetch = null;
    set({ radioLoading: true, radioError: null });
    try {
      const expectedId = String(currentSong?.id);
      const song = prefetch?.session === session && prefetch.excludeSongId === expectedId
        ? await prefetch.promise
        : await pcFetchRadioSong(token, currentSong?.id);
      if (session !== _radioSession || !get().isRadioActive) return;
      await get().playSong(song, [song], null, { fromRadio: true });
      if (session !== _radioSession || !get().isRadioActive) return;
      set({ radioLoading: false });
      prefetchRadioSong(token, song.id, session);
    } catch (error) {
      if (session !== _radioSession) return;
      _radioPrefetch = null;
      set({
        isRadioActive: false,
        radioLoading: false,
        radioError: error.message || 'Radio no pudo cargar otra canción',
        currentPlaylist: [],
        currentIndex: 0,
      });
    }
  },

  // ── Cola de reproducción ──────────────────────────────────

  // Añade una canción al final de la cola
  addToQueue: (song) => {
    set(state => ({ queue: [...state.queue, song] }));
  },

  // Añade varias canciones de golpe (ej. "añadir toda la playlist a la cola")
  addManyToQueue: (songs) => {
    set(state => ({ queue: [...state.queue, ...songs] }));
  },

  // Quita una canción de la cola por posición
  removeFromQueue: (index) => {
    set(state => ({ queue: state.queue.filter((_, i) => i !== index) }));
  },

  // Vacía la cola entera
  clearQueue: () => set({ queue: [] }),

  // Reordena la cola (drag&drop o botones ↑/↓)
  moveQueueItem: (fromIndex, toIndex) => {
    set(state => {
      if (toIndex < 0 || toIndex >= state.queue.length) return {};
      const q = [...state.queue];
      const [item] = q.splice(fromIndex, 1);
      q.splice(toIndex, 0, item);
      return { queue: q };
    });
  },

  // Reproduce inmediatamente una canción concreta de la cola y la quita de ahí
  playFromQueue: (index) => {
    const { queue, currentPlaylist } = get();
    const song = queue[index];
    if (!song) return;
    set({ queue: queue.filter((_, i) => i !== index) });
    get().playSong(song, currentPlaylist.length ? currentPlaylist : [song], null);
  },
}));

export default useMusicStore;