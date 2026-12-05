import { create } from 'zustand';
import {
  pcFetchSongs, pcFetchFavorites, pcToggleFavorite,
  pcFetchPlaylists, pcFetchFolderPlaylists, pcFetchRecentHistory, pcFetchProfile, pcUpdateSong,
  pcCreatePlaylist, pcUpdatePlaylist, pcDeletePlaylist, pcSharePlaylist,
  pcAddPlaylistCollaborator, pcCreateCollaboratorInvite, pcRemovePlaylistCollaborator, pcUploadPlaylistCover,
  pcUploadCover, pcFetchListeners, pcHeartbeat, pcFetchRadioSong, SERVER_URL, pcReportPlaybackStart,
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
let _radioSession = 0;
let _radioPrefetch = null;

function prefetchRadioSong(token, excludeSongId, session) {
  const record = {
    session,
    excludeSongId: String(excludeSongId),
    promise: pcFetchRadioSong(token, excludeSongId),
  };
  record.promise.catch(() => {});
  _radioPrefetch = record;
}

// ── Heartbeat ────────────────────────────────────────────────
// Llama al servidor cada 30s mientras hay canción reproduciéndose.
// Envía: songId, isPlaying, elapsedMs (tiempo real escuchado desde el último beat)
function startHeartbeat(getState) {
  stopHeartbeat();
  _heartbeatStart = Date.now();

  _heartbeatInterval = setInterval(async () => {
    const { token, currentSong, isPlaying } = getState();
    if (!token) return;

    const now = Date.now();
    const elapsedMs = isPlaying ? (now - (_heartbeatStart || now)) : 0;
    _heartbeatStart = now;

    try {
      const data = await pcHeartbeat(token, {
        songId: currentSong?.id || null,
        isPlaying,
        elapsedMs,
      });
      if (typeof data.activeListeners === 'number') {
        useMusicStore.setState({ activeListeners: data.activeListeners });
      }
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

// Envía un heartbeat inmediato (al cambiar canción o estado play/pause)
async function sendHeartbeatNow(token, songId, isPlaying, elapsedMs = 0) {
  if (!token) return;
  try {
    const data = await pcHeartbeat(token, { songId, isPlaying, elapsedMs });
    if (typeof data.activeListeners === 'number') {
      useMusicStore.setState({ activeListeners: data.activeListeners });
    }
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

  login: async (token, username, role = 'user') => {
    const cleanToken = typeof token === 'string' ? token.trim() : '';
    if (!cleanToken) {
      throw new Error('Token inválido recibido del servidor');
    }
    set({ token: cleanToken, username, role: role === 'superadmin' ? 'superadmin' : 'user' });
    await window.electronAPI?.setSession(cleanToken, username);
    await get().fetchAll(cleanToken);
    // Arrancar heartbeat al iniciar sesión
    startHeartbeat(get);
    startPlaylistRefresh(get);
  },

  logout: () => {
    _radioSession += 1;
    _radioPrefetch = null;
    stopHeartbeat();
    if (_playlistRefreshInterval) clearInterval(_playlistRefreshInterval);
    _playlistRefreshInterval = null;
    get().stopAudio();
    window.electronAPI?.clearSession();
    set({
      token: null, username: null, role: 'user',
      songs: [], favorites: [], playlists: [], folderPlaylists: [], recentPlays: [], profile: null,
      currentSong: null, isPlaying: false, position: 0, duration: 0,
      queue: [],
      isRadioActive: false, radioLoading: false, radioError: null,
    });
  },

  fetchAll: async (token) => {
    const t = token || get().token;
    if (!t) return;
    const [songs, favorites, playlists, folderPlaylists, recentPlays, profile] = await Promise.all([
      pcFetchSongs(t),
      pcFetchFavorites(t),
      pcFetchPlaylists(t),
      pcFetchFolderPlaylists(t),
      pcFetchRecentHistory(t),
      pcFetchProfile(t),
    ]);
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
    const playlist = await pcUpdatePlaylist(get().token, playlistId, updates);
    if (!playlist?.id) throw new Error(playlist?.error || 'No se pudo actualizar la playlist');
    set(state => ({ playlists: state.playlists.map(item => item.id === playlistId ? playlist : item) }));
    return playlist;
  },

  deletePlaylist: async (playlistId) => {
    await pcDeletePlaylist(get().token, playlistId);
    set(state => ({ playlists: state.playlists.filter(item => item.id !== playlistId) }));
  },

  sharePlaylist: (playlistId) => pcSharePlaylist(get().token, playlistId),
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
    const result = await pcUploadPlaylistCover(get().token, playlistId, file);
    set(state => ({
      playlists: state.playlists.map(item => item.id === playlistId ? { ...item, coverUrl: result.coverUrl } : item),
    }));
    return result;
  },

  fetchListeners: async () => {
    const count = await pcFetchListeners(get().token);
    set({ activeListeners: count });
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
    }
  },

  stopAudio: () => {
    if (_audio) { _audio.pause(); _audio.src = ''; _audio = null; }
    set({ isPlaying: false, position: 0 });
  },

  playSong: async (song, playlist = [], { fromRadio = false } = {}) => {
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

    // La TV siempre está conectada por red: reproducimos siempre en
    // streaming desde el servidor (no hay copia local descargada aquí).
    const streamingUrl = `${SERVER_URL}${song.url}`;
    const markedStreamingUrl = streamingUrl.includes('?')
      ? `${streamingUrl}&yfitops_client=tv`
      : `${streamingUrl}?yfitops_client=tv`;
    _audio = new Audio(markedStreamingUrl);
    _audio.volume = get().volume;
    let startupRecorded = false;

    _audio.addEventListener('timeupdate',     () => set({ position: _audio.currentTime * 1000 }));
    _audio.addEventListener('loadedmetadata', () => set({ duration: _audio.duration * 1000 }));
    _audio.addEventListener('playing', () => {
      if (startupRecorded) return;
      startupRecorded = true;
      pcReportPlaybackStart(get().token, Math.round(performance.now() - playbackRequestedAt), 'tv')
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
        return;
      }
      // playNext ya mira primero la cola de reproducción; si está vacía,
      // sigue con la playlist/contexto actual.
      get().playNext();
    });
    _audio.addEventListener('play',  () => {
      set({ isPlaying: true });
      _heartbeatStart = Date.now();
      sendHeartbeatNow(get().token, get().currentSong?.id, true, 0);
    });
    _audio.addEventListener('pause', () => {
      const elapsed = _heartbeatStart ? Date.now() - _heartbeatStart : 0;
      _heartbeatStart = null;
      set({ isPlaying: false });
      sendHeartbeatNow(get().token, get().currentSong?.id, false, elapsed);
    });

    _audio.play().catch(() => {});

    set({
      currentSong: song,
      currentPlaylist: pl,
      currentIndex: idx >= 0 ? idx : 0,
      isPlaying: true,
      position: 0,
    });

    // Heartbeat inmediato al cambiar canción
    sendHeartbeatNow(token, song.id, true, elapsedMs);
  },

  pauseSong: () => {
    const elapsed = _heartbeatStart ? Date.now() - _heartbeatStart : 0;
    _heartbeatStart = null;
    _audio?.pause();
    sendHeartbeatNow(get().token, get().currentSong?.id, false, elapsed);
  },

  resumeSong: () => {
    _heartbeatStart = Date.now();
    _audio?.play();
    sendHeartbeatNow(get().token, get().currentSong?.id, true, 0);
  },

  playNext: () => {
    if (get().isRadioActive) {
      get().playRadioNext();
      return;
    }
    const { queue, currentPlaylist, currentIndex } = get();

    // Si hay canciones en la cola, tienen prioridad sobre la playlist actual
    if (queue.length > 0) {
      const [next, ...rest] = queue;
      set({ queue: rest });
      get().playSong(next, currentPlaylist.length ? currentPlaylist : [next]);
      return;
    }

    if (!currentPlaylist.length) return;
    get().playSong(currentPlaylist[(currentIndex + 1) % currentPlaylist.length], currentPlaylist);
  },

  playPrevious: () => {
    if (get().isRadioActive) {
      get().playRadioNext();
      return;
    }
    const { currentPlaylist, currentIndex } = get();
    if (!currentPlaylist.length) return;
    const prev = currentIndex === 0 ? currentPlaylist.length - 1 : currentIndex - 1;
    get().playSong(currentPlaylist[prev], currentPlaylist);
  },

  seekTo:      (ms) => { if (_audio) _audio.currentTime = ms / 1000; set({ position: ms }); },
  setPosition: (ms) => set({ position: ms }),
  toggleLoop:  () => set(s => ({ isLooping: !s.isLooping })),

  setVolume: (v) => {
    set({ volume: v });
    if (_audio) _audio.volume = v;
  },

  playShuffle: (songs) => {
    if (!songs.length) return;
    const shuffled = shuffle(songs);
    get().playSong(shuffled[0], shuffled);
  },

  startRadio: async () => {
    const { token, currentSong } = get();
    if (!token) throw new Error('Inicia sesión para escuchar Radio');
    const session = ++_radioSession;
    _radioPrefetch = null;
    set({ isRadioActive: true, radioLoading: true, radioError: null, isLooping: false, queue: [] });
    try {
      const song = await pcFetchRadioSong(token, currentSong?.id);
      if (session !== _radioSession) return;
      await get().playSong(song, [song], { fromRadio: true });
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
    set({ isRadioActive: false, radioLoading: false, radioError: null, currentPlaylist: [], currentIndex: 0 });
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
      await get().playSong(song, [song], { fromRadio: true });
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
    get().playSong(song, currentPlaylist.length ? currentPlaylist : [song]);
  },
}));

export default useMusicStore;
