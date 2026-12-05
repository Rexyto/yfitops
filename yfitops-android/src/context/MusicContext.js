import React, { createContext, useState, useEffect, useRef, useSyncExternalStore } from 'react';
import { Audio, InterruptionModeIOS, InterruptionModeAndroid } from 'expo-av';
import * as Notifications from 'expo-notifications';
import { Alert, Platform, AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import TrackPlayer, {
  AppKilledPlaybackBehavior,
  Capability,
  Event,
  RepeatMode,
  State as TrackPlayerState,
} from 'react-native-track-player';
import { useSettings } from './SettingsContext';
import { resolveMediaUrl } from '../utils/mediaUrl';
import { useT } from '../i18n';

export const MusicContext = createContext();
let playbackProgress = { position: 0, duration: 0 };
const playbackProgressListeners = new Set();

function subscribeToPlaybackProgress(listener) {
  playbackProgressListeners.add(listener);
  return () => playbackProgressListeners.delete(listener);
}

function getPlaybackProgress() {
  return playbackProgress;
}

function updatePlaybackProgress(update) {
  const next = { ...playbackProgress, ...update };
  if (next.position === playbackProgress.position && next.duration === playbackProgress.duration) return;
  playbackProgress = next;
  playbackProgressListeners.forEach(listener => listener());
}

function shuffleSongs(songs) {
  const shuffled = [...songs];
  for (let index = shuffled.length - 1; index > 0; index--) {
    const randomIndex = Math.floor(Math.random() * (index + 1));
    [shuffled[index], shuffled[randomIndex]] = [shuffled[randomIndex], shuffled[index]];
  }
  return shuffled;
}

export function usePlaybackProgress() {
  return useSyncExternalStore(subscribeToPlaybackProgress, getPlaybackProgress, getPlaybackProgress);
}

const SERVER_URL = process.env.EXPO_PUBLIC_SERVER_URL || 'https://yfitops.duckdns.org';
const PLAYLIST_PAGE_SIZE = 50;
const PLAYLIST_MAX_PAGE_SIZE = 200;
const NATIVE_QUEUE_AHEAD = 3;

// Caché en disco de la última respuesta buena del servidor. Sin esto, si
// abres la app sin conexión, la biblioteca/colecciones aparecen vacías
// aunque tengas canciones descargadas para escuchar sin conexión: la
// pantalla de canciones/colecciones/favoritos lee de este estado, no
// directamente de lo descargado.
const CACHE_SONGS = 'yfitops_cache_songs';
const CACHE_PLAYLISTS = 'yfitops_cache_playlists';
const CACHE_FOLDER_PLAYLISTS = 'yfitops_cache_folder_playlists';
const CACHE_SMART_PLAYLISTS = 'yfitops_cache_smart_playlists';
const CACHE_SMART_SONGS_PREFIX = 'yfitops_cache_smart_songs_';
const CACHE_FAVORITES = 'yfitops_cache_favorites';
const CACHE_RECENT_PLAYS = 'yfitops_cache_recent_plays';
const PLAYBACK_DEVICE_KEY = 'yfitops.playbackDeviceId';
let playbackDeviceIdPromise;

function getPlaybackDeviceId() {
  if (!playbackDeviceIdPromise) {
    playbackDeviceIdPromise = AsyncStorage.getItem(PLAYBACK_DEVICE_KEY).then(async storedId => {
      if (storedId) return storedId;
      const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      await AsyncStorage.setItem(PLAYBACK_DEVICE_KEY, id);
      return id;
    });
  }
  return playbackDeviceIdPromise;
}

function getTrackPlayerOptions(progressUpdateEventInterval = 1) {
  return {
    android: {
      appKilledPlaybackBehavior: AppKilledPlaybackBehavior.ContinuePlayback,
      alwaysPauseOnInterruption: true,
    },
    capabilities: [
      Capability.Play,
      Capability.Pause,
      Capability.SkipToNext,
      Capability.SkipToPrevious,
      Capability.SeekTo,
    ],
    notificationCapabilities: [
      Capability.Play,
      Capability.Pause,
      Capability.SkipToNext,
      Capability.SkipToPrevious,
      Capability.SeekTo,
    ],
    compactCapabilities: [
      Capability.SkipToPrevious,
      Capability.Play,
      Capability.SkipToNext,
    ],
    progressUpdateEventInterval,
  };
}

let trackPlayerReadyPromise;

async function ensureTrackPlayer() {
  if (!trackPlayerReadyPromise) {
    trackPlayerReadyPromise = (async () => {
      await TrackPlayer.setupPlayer({
        autoHandleInterruptions: true,
        minBuffer: 2,
        maxBuffer: 30,
        playBuffer: 0.75,
      });
      await TrackPlayer.updateOptions(getTrackPlayerOptions());
    })().catch((error) => {
      trackPlayerReadyPromise = null;
      throw error;
    });
  }
  await trackPlayerReadyPromise;
}

async function readCache(key, fallback) {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch { return fallback; }
}
async function writeCache(key, value) {
  try { await AsyncStorage.setItem(key, JSON.stringify(value)); } catch {}
}

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: false, shouldPlaySound: false, shouldSetBadge: false,
  }),
});

let notificationReady = false;
// Si se pide actualizar la notificación antes de tener permiso/canal listos,
// la guardamos y la aplicamos en cuanto esté todo listo — así la primera
// canción reproducida nunca se queda sin notificación silenciosamente.
let pendingNotification = null;

async function setupNotifications() {
  if (Platform.OS === 'android') {
    try {
      await Notifications.requestPermissionsAsync();
      await Notifications.dismissNotificationAsync('music-player');
    } catch (e) {
      console.log('notifications:', e.message);
    }
    return;
  }

  if (isRadioActiveRef.current) {
    advancedRef.current = false;
    await playRadioNext();
    return;
  }

  try {
    const { status } = await Notifications.requestPermissionsAsync();
    if (status !== 'granted') return;
    notificationReady = true;
    if (pendingNotification) {
      const { song, playing } = pendingNotification;
      pendingNotification = null;
      updateNotification(song, playing);
    }
  } catch (e) { console.log('notifications:', e.message); }
}

async function updateNotification(song, playing) {
  if (Platform.OS === 'android') return;
  if (!song) return;
  if (!notificationReady) { pendingNotification = { song, playing }; return; }
  try {
    await Notifications.scheduleNotificationAsync({
      identifier: 'music-player',
      content: {
        title: song.title,
        body: `${song.artist}  ${playing ? '▶' : '⏸'}`,
        categoryIdentifier: 'music-controls',
        data: { type: 'music' },
        sticky: true, autoDismiss: false, color: '#1ed760',
      },
      trigger: null,
    });
  } catch {}
}

async function dismissNotification() {
  pendingNotification = null;
  if (Platform.OS === 'android') return;
  try { await Notifications.dismissAllNotificationsAsync(); } catch {}
}

export const MusicProvider = ({ children, token, onLogout }) => {
  const { getLocalSongPath, offlinePlaylists, downloadRules, downloadPlaylist } = useSettings();
  const t = useT();
  const safeLocalPath = async (songId) => {
    try { return getLocalSongPath ? await getLocalSongPath(songId) : null; } catch { return null; }
  };
  const setPosition = value => updatePlaybackProgress({ position: value });
  const setDuration = value => updatePlaybackProgress({ duration: value });
  const [songs, setSongs]                     = useState([]);
  const [currentSong, setCurrentSong]         = useState(null);
  const [isPlaying, setIsPlaying]             = useState(false);
  const [isPlaybackPending, setIsPlaybackPending] = useState(false);
  const [favorites, setFavorites]             = useState([]);
  const [recentPlays, setRecentPlays]         = useState([]);
  const [profile, setProfile]                 = useState(null);
  const [playlists, setPlaylists]             = useState([]);
  const [isLooping, setIsLooping]             = useState(false);
  const [isShuffling, setIsShuffling]         = useState(true);
  const [searchQuery, setSearchQuery]         = useState('');
  const [folderPlaylists, setFolderPlaylists] = useState([]);
  const [smartPlaylists, setSmartPlaylists] = useState([]);
  const [currentIndex, setCurrentIndex]       = useState(0);
  const [currentPlaylist, setCurrentPlaylist] = useState([]);
  const [queue, setQueue]                     = useState([]); // Cola de reproducción, independiente de currentPlaylist
  const [isRadioActive, setIsRadioActive] = useState(false);
  const [radioLoading, setRadioLoading] = useState(false);
  const [radioError, setRadioError] = useState(null);
  const [remotePlayback, setRemotePlayback] = useState(null);

  const songsRef = useRef(songs);
  const folderPlaylistsRef = useRef(folderPlaylists);

  // ── Logros y estadísticas (datos reales del servidor) ──────────
  const [achievements, setAchievements]               = useState([]);
  const [achievementsLoading, setAchievementsLoading] = useState(false);
  const [achievementToasts, setAchievementToasts]     = useState([]);
  const [rateLimitWarning, setRateLimitWarning]       = useState(null);

  const sound              = useRef(null);
  const nextSound          = useRef(null);
  const nextSongMeta       = useRef(null);
  const isPreloading       = useRef(false);

  const currentIndexRef    = useRef(0);
  const currentPlaylistRef = useRef([]);
  const sourcePlaylistRef  = useRef([]);
  const isLoopingRef       = useRef(false);
  const isShufflingRef     = useRef(true);
  const nativeQueueSessionRef = useRef(null);
  const nativeRepeatModeRef = useRef(null);
  const currentSongRef     = useRef(null);
  const currentNativeTrackIdRef = useRef(null);
  const isPlayingRef       = useRef(false);
  const positionRef        = useRef(0);
  const playStartTimeRef   = useRef(null);
  const durationRef        = useRef(0);
  const endTimerRef        = useRef(null);
  const advancedRef        = useRef(false);
  const queueRef           = useRef([]);
  const isRadioActiveRef   = useRef(false);
  const radioLoadingRef    = useRef(false);
  const radioSessionRef    = useRef(0);
  const radioPrefetchRef   = useRef(null);
  const nativeQueueReadyRef = useRef(null);
  const nativeQueueRebuildRef = useRef(Promise.resolve());
  const previousPressAtRef = useRef(0);
  const playbackStartingRef = useRef(false);
  const playbackPendingRef = useRef(false);
  const pendingPlaybackRequestRef = useRef(null);
  const cancelledPendingPlaybackRef = useRef(null);
  const playbackRequestedAtRef = useRef(null);
  const playbackMetricRecordedRef = useRef(false);
  const lastPlaybackErrorRef = useRef({ message: '', timestamp: 0 });

  const reportPlaybackError = error => {
    const message = error?.message || String(error || '');
    const now = Date.now();
    if (
      lastPlaybackErrorRef.current.message === message
      && now - lastPlaybackErrorRef.current.timestamp < 2000
    ) return;
    lastPlaybackErrorRef.current = { message, timestamp: now };
    Alert.alert(
      'No se pudo reproducir',
      message || 'Comprueba tu conexión e inténtalo de nuevo.'
    );
  };

  // Qué playlist/colección está sonando ahora mismo (si la hay), para que
  // el servidor pueda contar reproducciones por playlist (estadística de
  // "colección más escuchada"). Se lee en cada heartbeat.
  const currentPlaylistContextRef = useRef(null); // { id, type: 'manual' | 'folder', name }

  // ── Guard anti doble-play ─────────────────────────────────────
  // Cada llamada a playSong recibe un token único.
  // Si mientras está cargando llega otra llamada, el token sube
  // y la carga antigua descarta su resultado al terminar.
  const loadTokenRef       = useRef(0);

  useEffect(() => { isLoopingRef.current = isLooping; }, [isLooping]);
  useEffect(() => { isShufflingRef.current = isShuffling; }, [isShuffling]);
  useEffect(() => { currentSongRef.current = currentSong; }, [currentSong]);
  useEffect(() => { songsRef.current = songs; }, [songs]);
  useEffect(() => { folderPlaylistsRef.current = folderPlaylists; }, [folderPlaylists]);
  useEffect(() => { isPlayingRef.current = isPlaying; }, [isPlaying]);
  useEffect(() => { queueRef.current = queue; }, [queue]);

  const tokenRef = useRef(token);
  useEffect(() => { tokenRef.current = token; }, [token]);

  const authHeaders = () => ({
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${tokenRef.current}`,
  });

  const sendPlaybackHeartbeat = async payload => {
    const deviceId = await getPlaybackDeviceId();
    const response = await fetch(`${SERVER_URL}/api/heartbeat`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        ...payload,
        deviceId,
        deviceType: 'android',
        positionMs: positionRef.current,
        durationMs: durationRef.current,
        song: currentSongRef.current,
      }),
    });
    const data = await response.json();
    handleHeartbeatExtras(data);
    return data;
  };

  const requestRemotePlaybackControl = async action => {
    if (!remotePlayback) throw new Error('No hay otro dispositivo reproduciendo');
    const deviceId = await getPlaybackDeviceId();
    const response = await fetch(`${SERVER_URL}/api/playback/control`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        sourceDeviceId: deviceId,
        targetDeviceId: remotePlayback.deviceId,
        action,
      }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'No se pudo controlar la reproducción');
    return result;
  };

  const transferPlaybackHere = () => requestRemotePlaybackControl('transfer');

  const fetchRadioSong = async excludeSongId => {
    const query = excludeSongId === null || excludeSongId === undefined
      ? ''
      : `?excludeId=${encodeURIComponent(String(excludeSongId))}`;
    const response = await fetch(`${SERVER_URL}/api/radio/next${query}`, { headers: authHeaders() });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'No se pudo obtener una canción para Radio.');
    return data;
  };

  const prefetchRadioSong = (excludeSongId, session) => {
    const record = {
      session,
      excludeSongId: String(excludeSongId),
      promise: fetchRadioSong(excludeSongId),
    };
    record.promise.catch(() => {});
    radioPrefetchRef.current = record;
  };

  const stopRadio = () => {
    radioSessionRef.current += 1;
    radioPrefetchRef.current = null;
    radioLoadingRef.current = false;
    isRadioActiveRef.current = false;
    setIsRadioActive(false);
    setRadioLoading(false);
    setRadioError(null);
    currentPlaylistRef.current = [];
    sourcePlaylistRef.current = [];
    setCurrentPlaylist([]);
    currentIndexRef.current = 0;
    setCurrentIndex(0);
  };

  const startRadio = async () => {
    if (!tokenRef.current) throw new Error('Inicia sesión para escuchar Radio.');
    const session = ++radioSessionRef.current;
    radioPrefetchRef.current = null;
    isRadioActiveRef.current = true;
    radioLoadingRef.current = true;
    setIsRadioActive(true);
    setRadioLoading(true);
    setRadioError(null);
    isLoopingRef.current = false;
    setIsLooping(false);
    queueRef.current = [];
    setQueue([]);
    try {
      const song = await fetchRadioSong(currentSongRef.current?.id);
      if (session !== radioSessionRef.current) return;
      await playSong(song, [song], null, false, false, true);
      if (session !== radioSessionRef.current) return;
      radioLoadingRef.current = false;
      setRadioLoading(false);
      prefetchRadioSong(song.id, session);
    } catch (error) {
      if (session !== radioSessionRef.current) return;
      radioSessionRef.current += 1;
      radioPrefetchRef.current = null;
      radioLoadingRef.current = false;
      isRadioActiveRef.current = false;
      setIsRadioActive(false);
      setRadioLoading(false);
      setRadioError(error.message || 'No se pudo iniciar Radio.');
    }
  };

  const playRadioNext = async () => {
    if (!isRadioActiveRef.current || radioLoadingRef.current || !tokenRef.current) return;
    const session = radioSessionRef.current;
    const currentId = currentSongRef.current?.id;
    const prefetch = radioPrefetchRef.current;
    radioPrefetchRef.current = null;
    radioLoadingRef.current = true;
    setRadioLoading(true);
    setRadioError(null);
    try {
      const song = prefetch?.session === session && prefetch.excludeSongId === String(currentId)
        ? await prefetch.promise
        : await fetchRadioSong(currentId);
      if (session !== radioSessionRef.current || !isRadioActiveRef.current) return;
      await playSong(song, [song], null, false, false, true);
      if (session !== radioSessionRef.current || !isRadioActiveRef.current) return;
      radioLoadingRef.current = false;
      setRadioLoading(false);
      prefetchRadioSong(song.id, session);
    } catch (error) {
      if (session !== radioSessionRef.current) return;
      radioPrefetchRef.current = null;
      radioLoadingRef.current = false;
      isRadioActiveRef.current = false;
      setIsRadioActive(false);
      setRadioLoading(false);
      setRadioError(error.message || 'Radio no pudo cargar otra canción.');
    }
  };

  // Procesa los extras del heartbeat: logros nuevos desbloqueados (para la
  // cola de notificaciones) y el aviso amistoso del rate limiter (ver
  // servidor/lib/rateLimit.js). Se llama desde cualquier punto que mande
  // un heartbeat, así que centralizarlo aquí evita tener esta lógica
  // repetida en tres sitios distintos.
  const handleHeartbeatExtras = (data) => {
    if (!data) return;
    if (Array.isArray(data.recentPlays)) {
      setRecentPlays(data.recentPlays);
      writeCache(CACHE_RECENT_PLAYS, data.recentPlays);
    }
    if (Array.isArray(data.newAchievements) && data.newAchievements.length > 0) {
      setAchievements(prev => prev.map(a => {
        const unlocked = data.newAchievements.find(n => n.id === a.id);
        return unlocked ? { ...a, unlocked: true, unlockedAt: new Date().toISOString(), progress: a.threshold } : a;
      }));
      setAchievementToasts(prev => [
        ...prev,
        ...data.newAchievements.map(a => ({ ...a, _toastId: `${a.id}-${Date.now()}-${Math.random()}` })),
      ]);
    }
    if (data.warning) {
      setRateLimitWarning({ message: data.warning, _toastId: `warn-${Date.now()}` });
    }
  };

  const flushPlayTime = (songId) => {
    if (!playStartTimeRef.current || !isPlayingRef.current) return;
    const elapsedMs = Date.now() - playStartTimeRef.current;
    playStartTimeRef.current = null;
    if (elapsedMs < 1000) return;
    sendPlaybackHeartbeat({
        songId: songId || currentSongRef.current?.id, isPlaying: false, elapsedMs,
        playlistId: currentPlaylistContextRef.current?.id || null,
        playlistType: currentPlaylistContextRef.current?.type || null,
      }).catch(error => console.warn('Could not send playback status:', error.message));
  };

  // ── Fuente única de verdad para "está sonando" ────────────────
  // Se llama tanto desde acciones del usuario (pausar/reanudar) como
  // desde el estado real que reporta expo-av (status.isPlaying). Esto es
  // clave: si el sistema pausa el audio por una llamada, por otra app
  // (TikTok, etc.) o por desconectar los auriculares, ese cambio también
  // pasa por aquí y mantiene el estado, la notificación y el temporizador
  // de fin de canción sincronizados con la realidad — no con lo que
  // nosotros creemos que está pasando.
  const syncPlayingState = (playingNow) => {
    if (isPlayingRef.current === playingNow) return;

    if (!playingNow) {
      // Aún con isPlayingRef en true: permite que flushPlayTime calcule
      // el tiempo escuchado antes de marcar la pausa.
      flushPlayTime(currentSongRef.current?.id);
      if (endTimerRef.current) { clearTimeout(endTimerRef.current); endTimerRef.current = null; }
    }

    isPlayingRef.current = playingNow;
    setIsPlaying(playingNow);

    if (Platform.OS === 'android') {
      if (playingNow) {
        playStartTimeRef.current = Date.now();
        if (playbackRequestedAtRef.current !== null && !playbackMetricRecordedRef.current) {
          playbackMetricRecordedRef.current = true;
          const durationMs = Math.max(0, Date.now() - playbackRequestedAtRef.current);
          fetch(`${SERVER_URL}/api/performance`, {
            method: 'POST',
            headers: authHeaders(),
            body: JSON.stringify({ metricType: 'playback_start', durationMs }),
          }).catch(error => console.warn('No se pudo registrar el tiempo de inicio de reproducción:', error.message));
        }
      }
      updateNotification(currentSongRef.current, playingNow);
      return;
    }

    if (playingNow) {
      playStartTimeRef.current = Date.now();
      // Reprograma el temporizador de seguridad según la posición real,
      // no según cuánto tiempo de reloj ha pasado (eso es lo que causaba
      // saltos de canción al pausar/interrumpir la reproducción).
      if (durationRef.current > 0 && positionRef.current < durationRef.current - 300) {
        scheduleEndTimer(durationRef.current, positionRef.current);
      }
    }

    updateNotification(currentSongRef.current, playingNow);
  };

  // ── Precargar siguiente canción ──────────────────────────────
  const preloadNext = async () => {
    if (isPreloading.current) return;
    const pl  = currentPlaylistRef.current;
    if (pl.length <= 1) return;
    const nextIdx = currentIndexRef.current + 1;
    if (nextIdx >= pl.length) return;
    const nextSong = pl[nextIdx];
    if (nextSongMeta.current?.id === nextSong.id && nextSound.current) return;
    isPreloading.current = true;
    try {
      if (nextSound.current) {
        const old = nextSound.current;
        nextSound.current = null;
        nextSongMeta.current = null;
        old.unloadAsync().catch(() => {});
      }
      const { sound: pre } = await Audio.Sound.createAsync(
        { uri: (await safeLocalPath(nextSong.id)) || resolveMediaUrl(SERVER_URL, nextSong.url) },
        { shouldPlay: false, progressUpdateIntervalMillis: 0 },
        null, false
      );
      nextSound.current    = pre;
      nextSongMeta.current = nextSong;
    } catch (e) {
      console.log('preload error:', e.message);
    } finally {
      isPreloading.current = false;
    }
  };

  // ── Timer de fin ─────────────────────────────────────────────
  const scheduleEndTimer = (durationMs, positionMs = 0) => {
    if (endTimerRef.current) { clearTimeout(endTimerRef.current); endTimerRef.current = null; }
    const remaining = durationMs - positionMs;
    if (remaining < 300) { doAdvance(); return; }
    endTimerRef.current = setTimeout(doAdvance, remaining + 1500);
  };

  // ── Avanzar a la siguiente ───────────────────────────────────
  const doAdvance = async () => {
    if (advancedRef.current) return;
    advancedRef.current = true;
    if (endTimerRef.current) { clearTimeout(endTimerRef.current); endTimerRef.current = null; }

    if (isLoopingRef.current) {
      advancedRef.current = false;
      sound.current?.replayAsync().catch(() => {});
      return;
    }

    const pl = currentPlaylistRef.current;

    // La cola de reproducción tiene prioridad sobre la playlist actual,
    // igual que en la app de PC: si hay algo en cola, se reproduce eso.
    if (queueRef.current.length > 0) {
      const [next, ...rest] = queueRef.current;
      setQueue(rest);
      queueRef.current = rest;
      advancedRef.current = false;
      await playSong(next, pl.length ? pl : [next]);
      return;
    }

    // At the end of a playlist, start another cycle in the selected order.
    if (pl.length <= 1 || currentIndexRef.current + 1 >= pl.length) {
      if (sourcePlaylistRef.current.length > 0) {
        advancedRef.current = false;
        await startNextPlaylistCycle();
        return;
      }
      advancedRef.current = false;
      flushPlayTime(currentSongRef.current?.id);
      isPlayingRef.current = false;
      setIsPlaying(false);
      playStartTimeRef.current = null;
      setPosition(0);
      updateNotification(currentSongRef.current, false);
      return;
    }
    const nextIdx = currentIndexRef.current + 1;
    const nextSong = pl[nextIdx];

    flushPlayTime(currentSongRef.current?.id);

    const oldSound = sound.current;
    sound.current = null;
    if (oldSound) oldSound.stopAsync().catch(() => {}).finally(() => oldSound.unloadAsync().catch(() => {}));

    currentIndexRef.current = nextIdx;
    setCurrentIndex(nextIdx);
    advancedRef.current = false;
    endTimerRef.current = null;

    // ── Usar precarga si está disponible ────────────────────────
    const preloaded     = nextSound.current;
    const preloadedMeta = nextSongMeta.current;

    if (preloaded && preloadedMeta?.id === nextSong.id) {
      nextSound.current    = null;
      nextSongMeta.current = null;

      preloaded.setOnPlaybackStatusUpdate((status) => {
        if (!status.isLoaded) return;
        setPosition(status.positionMillis);
        positionRef.current = status.positionMillis;
        if (status.durationMillis > 0) { setDuration(status.durationMillis); durationRef.current = status.durationMillis; }
        if (typeof status.isPlaying === 'boolean') syncPlayingState(status.isPlaying);
        if (status.didJustFinish) doAdvance();
      });

      try {
        await preloaded.playAsync();
        sound.current = preloaded;

        playStartTimeRef.current = Date.now();
        isPlayingRef.current = true;
        positionRef.current = 0;
        setCurrentSong(nextSong);
        currentSongRef.current = nextSong;
        setIsPlaying(true);
        updateNotification(nextSong, true);

        // Mismo heartbeat inmediato que en playSong (ver el comentario allí):
        // este camino rápido con audio precargado no pasa por esa función,
        // así que hay que mandarlo aquí también para no perder el aviso al
        // instante de un logro nuevo al avanzar de canción en automático.
        // El contexto de playlist no cambia (seguimos en la misma), así
        // que se reutiliza el que ya había.
        sendPlaybackHeartbeat({
            songId: nextSong.id, isPlaying: true, elapsedMs: 0,
            playlistId: currentPlaylistContextRef.current?.id || null,
            playlistType: currentPlaylistContextRef.current?.type || null,
          }).catch(error => console.warn('Could not send playback status:', error.message));

        const durMs = (nextSong.duration || 0) * 1000;
        durationRef.current = durMs;
        if (durMs > 1000) scheduleEndTimer(durMs, 0);

        preloadNext();
      } catch (e) {
        console.log('advance play error:', e.message);
        await playSong(nextSong, pl);
      }
    } else {
      await playSong(nextSong, pl);
    }
  };

  useEffect(() => {
    setupNotifications();

    const sub = Platform.OS === 'android'
      ? null
      : Notifications.addNotificationResponseReceivedListener((response) => {
      const action = response.actionIdentifier;
      if (action === 'prev')        playPrevious();
      else if (action === 'next')   playNext();
      else if (action === 'toggle') { if (isPlayingRef.current) pauseSong(); else resumeSong(); }
    });

    let trackPlayerSubscriptions = [];
    if (Platform.OS === 'android') {
      trackPlayerSubscriptions = [
        TrackPlayer.addEventListener(Event.PlaybackActiveTrackChanged, async ({ track }) => {
          if (!track?.appSong) return;
          const song = track.appSong;

          const changedTrack = currentNativeTrackIdRef.current !== track.id;
          if (changedTrack) {
            flushPlayTime(currentSongRef.current?.id);
            currentNativeTrackIdRef.current = track.id;
            playStartTimeRef.current = Date.now();
            positionRef.current = 0;
            setPosition(0);
          }

          currentSongRef.current = song;
          setCurrentSong(song);
          if (
            song.title !== track.appSong.title
            || song.artist !== track.appSong.artist
            || song.album !== track.appSong.album
            || song.coverUrl !== track.appSong.coverUrl
          ) {
            updateNativeMetadata(song).catch(error => {
              console.error('Could not refresh active track metadata:', error);
            });
          }
          if (Number.isFinite(track.duration)) {
            durationRef.current = track.duration * 1000;
            setDuration(durationRef.current);
          }
          if (!track.queueEntryId) {
            const playlistIndex = currentPlaylistRef.current.findIndex(item =>
              String(item.id) === String(song.id)
            );
            if (playlistIndex >= 0) {
              currentIndexRef.current = playlistIndex;
              setCurrentIndex(playlistIndex);
            }
          }

          if (changedTrack) {
            const session = nativeQueueSessionRef.current;
            if (session?.token === loadTokenRef.current) {
              if (track.queueEntryId) {
                session.queuedManualIds.delete(track.queueEntryId);
                const nextQueue = queueRef.current.filter(item =>
                  item._queueEntryId !== track.queueEntryId
                );
                if (nextQueue.length !== queueRef.current.length) {
                  queueRef.current = nextQueue;
                  setQueue(nextQueue);
                }
              } else {
                session.queuedPlaylistIds.delete(track.id);
              }
              const maintainQueue = async () => {
                await waitForNativeQueueFill(session);
                if (
                  session.token !== loadTokenRef.current
                  || nativeQueueSessionRef.current !== session
                ) return;
                await pruneNativeQueueHistory(session);
                await fillNativeQueue(session);
              };
              maintainQueue().catch(error => {
                console.error('Could not maintain the upcoming playback queue:', error);
              });
            }
          }

          if (changedTrack) {
            sendPlaybackHeartbeat({
                songId: song.id, isPlaying: true, elapsedMs: 0,
                playlistId: currentPlaylistContextRef.current?.id || null,
                playlistType: currentPlaylistContextRef.current?.type || null,
              }).catch(error => console.warn('Could not send playback status:', error.message));
          }
        }),
        TrackPlayer.addEventListener(Event.PlaybackState, ({ state }) => {
          if (state === TrackPlayerState.Playing) {
            playbackStartingRef.current = false;
            playbackPendingRef.current = false;
            pendingPlaybackRequestRef.current = null;
            cancelledPendingPlaybackRef.current = null;
            setIsPlaybackPending(false);
            syncPlayingState(true);
          } else if (
            state === TrackPlayerState.Paused
            && !playbackStartingRef.current
          ) {
            playbackPendingRef.current = false;
            pendingPlaybackRequestRef.current = null;
            setIsPlaybackPending(false);
            syncPlayingState(false);
          } else if (state === TrackPlayerState.Error) {
            playbackStartingRef.current = false;
            playbackPendingRef.current = false;
            pendingPlaybackRequestRef.current = null;
            setIsPlaybackPending(false);
            syncPlayingState(false);
          } else if (
            (state === TrackPlayerState.Stopped || state === TrackPlayerState.Ended)
            && !playbackStartingRef.current
          ) {
            setIsPlaybackPending(false);
            syncPlayingState(false);
          }
        }),
        TrackPlayer.addEventListener(Event.PlaybackError, error => {
          playbackStartingRef.current = false;
          playbackPendingRef.current = false;
          pendingPlaybackRequestRef.current = null;
          setIsPlaybackPending(false);
          syncPlayingState(false);
          console.error('Android playback failed:', error);
          reportPlaybackError(error);
        }),
        TrackPlayer.addEventListener(Event.PlaybackProgressUpdated, ({ position: currentPosition, duration: trackDuration }) => {
          positionRef.current = currentPosition * 1000;
          setPosition(positionRef.current);
          if (trackDuration > 0) {
            durationRef.current = trackDuration * 1000;
            setDuration(durationRef.current);
          }
        }),
        TrackPlayer.addEventListener(Event.PlaybackQueueEnded, async () => {
          flushPlayTime(currentSongRef.current?.id);
          playStartTimeRef.current = null;
          if (isRadioActiveRef.current) {
            await playRadioNext();
            return;
          }
          if (queueRef.current.length) {
            const [nextSong, ...remainingQueue] = queueRef.current;
            queueRef.current = remainingQueue;
            setQueue(remainingQueue);
            const playlist = currentPlaylistRef.current;
            await playSong(nextSong, playlist.length ? playlist : [nextSong], null);
            return;
          }
          if (await startNextPlaylistCycle()) return;
          isPlayingRef.current = false;
          setIsPlaying(false);
          setIsPlaybackPending(false);
          setPosition(0);
        }),
      ];

      ensureTrackPlayer().catch(error => {
        console.error('Could not initialize the Android music player:', error);
      });
    }

    // Primero pintamos lo último que sabíamos (funciona sin conexión),
    // y luego intentamos refrescar desde el servidor si hay red.
    (async () => {
      const [cachedSongs, cachedFavorites, cachedPlaylists, cachedFolders, cachedSmartPlaylists, cachedRecentPlays] = await Promise.all([
        readCache(CACHE_SONGS, []),
        readCache(CACHE_FAVORITES, []),
        readCache(CACHE_PLAYLISTS, []),
        readCache(CACHE_FOLDER_PLAYLISTS, []),
        readCache(CACHE_SMART_PLAYLISTS, []),
        readCache(CACHE_RECENT_PLAYS, []),
      ]);
      setSongs(cachedSongs);
      setFavorites(cachedFavorites);
      setPlaylists(cachedPlaylists);
      setFolderPlaylists(cachedFolders);
      setSmartPlaylists(cachedSmartPlaylists);
      setRecentPlays(cachedRecentPlays);
    })();

    loadFavorites(); loadPlaylists(); fetchSongs(); fetchFolderPlaylists(); fetchSmartPlaylists(); loadRecentPlays(); loadProfile();
    fetchAchievements();

    const syncInterval = setInterval(() => {
      if (AppState.currentState !== 'active') return;
      fetchSongs(); loadPlaylists(); fetchFolderPlaylists(); fetchSmartPlaylists(); loadRecentPlays(); loadProfile();
    }, 30000);

    const heartbeatInterval = setInterval(async () => {
      if (AppState.currentState !== 'active' && !isPlayingRef.current) return;
      try {
        let elapsedMs = 0;
        if (isPlayingRef.current && playStartTimeRef.current) {
          elapsedMs = Date.now() - playStartTimeRef.current;
          playStartTimeRef.current = Date.now();
        }
        await sendPlaybackHeartbeat({
            songId: currentSongRef.current?.id || null, isPlaying: isPlayingRef.current, elapsedMs,
            playlistId: currentPlaylistContextRef.current?.id || null,
            playlistType: currentPlaylistContextRef.current?.type || null,
          });
      } catch {}
    }, 30000);

    let lastRemotePlaybackPoll = 0;
    let lastRemoteSyncWarning = 0;
    const syncRemotePlayback = async () => {
      if (
        AppState.currentState !== 'active'
        && !isPlayingRef.current
        && Date.now() - lastRemotePlaybackPoll < 10000
      ) return;
      lastRemotePlaybackPoll = Date.now();
      try {
        const deviceId = await getPlaybackDeviceId();
        const response = await fetch(`${SERVER_URL}/api/playback?deviceId=${encodeURIComponent(deviceId)}`, {
          headers: authHeaders(),
        });
        if (!response.ok) return;
        const data = await response.json();
        const remoteSession = data.session?.deviceId === deviceId ? null : data.session;
        const remoteSong = remoteSession?.song;
        setRemotePlayback(
          remoteSong?.id !== null
          && remoteSong?.id !== undefined
          && typeof remoteSong.title === 'string'
          && remoteSong.title.trim().length > 0
            ? remoteSession
            : null
        );
        const command = data.command;
        if (!command) return;
        try {
          if (command.action === 'pause') await pauseSong();
          else if (command.action === 'play') await resumeSong();
          else if (command.action === 'next') await playNext();
          else if (command.action === 'previous') await playPrevious();
          else if (command.action === 'transfer') {
            if (!command.song) throw new Error('No se recibió la canción para transferir');
            await playSong(command.song, [command.song], null, false, false);
            if (command.positionMs > 0) await seekTo(command.positionMs);
          }
        } catch (error) {
          reportPlaybackError(error);
        }
      } catch (error) {
        if (Date.now() - lastRemoteSyncWarning >= 30000) {
          lastRemoteSyncWarning = Date.now();
          console.warn('Could not refresh playback from other devices:', error.message);
        }
      }
    };
    syncRemotePlayback();
    const remotePlaybackInterval = setInterval(syncRemotePlayback, 2000);

    // Vigilante de fin de canción: además del evento nativo "didJustFinish"
    // y del temporizador de seguridad, comprobamos el estado real cada 10s.
    // Con la pantalla apagada, a veces el aviso de fin de canción no llega
    // a tiempo (o nada) — este intervalo sigue corriendo igualmente y coge
    // esos casos, en vez de dejar la canción "colgada" hasta que alguien
    // desbloquee el móvil.
    const watchdogInterval = Platform.OS === 'android' ? null : setInterval(async () => {
      if (!sound.current || advancedRef.current) return;
      try {
        const status = await sound.current.getStatusAsync();
        if (!status.isLoaded) return;
        const reachedEnd = status.didJustFinish
          || (status.durationMillis > 0 && status.positionMillis >= status.durationMillis - 400 && !status.isPlaying);
        if (reachedEnd) doAdvance();
      } catch {}
    }, 10000);

    // Al minimizar o volver a abrir la app, resincroniza la notificación
    // con el estado real — antes esto no pasaba nunca de forma explícita,
    // así que si algo se había desincronizado (p.ej. tras una interrupción
    // de audio) la notificación se quedaba con datos obsoletos.
    const appStateSub = AppState.addEventListener('change', async (nextState) => {
      if (Platform.OS === 'android') {
        try {
          await ensureTrackPlayer();
          await TrackPlayer.updateOptions(
            getTrackPlayerOptions(nextState === 'active' ? 1 : 0),
          );
          if (nextState === 'active') {
            const progress = await TrackPlayer.getProgress();
            positionRef.current = progress.position * 1000;
            setPosition(positionRef.current);
            if (progress.duration > 0) {
              durationRef.current = progress.duration * 1000;
              setDuration(durationRef.current);
            }
          }
        } catch (error) {
          console.error('Could not synchronize Android playback progress:', error);
        }
      }

      if (nextState === 'active' || nextState === 'background') {
        if (currentSongRef.current) {
          updateNotification(currentSongRef.current, isPlayingRef.current);
        } else {
          dismissNotification();
        }
      }

      // Al volver a primer plano (pantalla desbloqueada, app reabierta):
      // con la pantalla apagada, Android puede llegar a congelar los
      // temporizadores JS y no entregar el último "didJustFinish" a tiempo,
      // así que la canción se queda "colgada" en el final aunque el audio
      // nativo ya haya terminado. Al volver, comprobamos el estado real del
      // sonido directamente y forzamos el avance si hace falta, en vez de
      // fiarnos de que el aviso nos llegara mientras estaba en segundo plano.
      if (Platform.OS !== 'android' && nextState === 'active' && sound.current) {
        try {
          const status = await sound.current.getStatusAsync();
          if (status.isLoaded) {
            const reachedEnd = status.didJustFinish
              || (status.durationMillis > 0 && status.positionMillis >= status.durationMillis - 400 && !status.isPlaying);
            if (reachedEnd && !advancedRef.current) {
              doAdvance();
            }
          }
        } catch {}
      }
    });

    return () => {
      sub?.remove();
      trackPlayerSubscriptions.forEach(subscription => subscription.remove());
      appStateSub.remove();
      clearInterval(syncInterval);
      clearInterval(heartbeatInterval);
      clearInterval(remotePlaybackInterval);
      if (watchdogInterval) clearInterval(watchdogInterval);
      if (endTimerRef.current) clearTimeout(endTimerRef.current);
      flushPlayTime(currentSongRef.current?.id);
      sound.current?.unloadAsync().catch(() => {});
      nextSound.current?.unloadAsync().catch(() => {});
      if (Platform.OS === 'android') {
        TrackPlayer.reset().catch(error => {
          console.error('Could not stop the Android music player:', error);
        });
      }
      dismissNotification();
    };
  }, []);

  const refreshActiveSongMetadata = (librarySongs) => {
    const previousSong = currentSongRef.current;
    if (!previousSong) return;
    const activeSong = librarySongs.find(song => String(song.id) === String(previousSong.id));
    if (!activeSong || (
      activeSong.title === previousSong.title
      && activeSong.artist === previousSong.artist
      && activeSong.album === previousSong.album
      && activeSong.coverUrl === previousSong.coverUrl
    )) return;
    currentSongRef.current = activeSong;
    setCurrentSong(activeSong);
    updateNativeMetadata(activeSong).catch(error => {
      console.error('Could not refresh active track metadata:', error);
    });
  };

  const fetchSongs = async () => {
    try {
      const r = await fetch(`${SERVER_URL}/api/songs`, { headers: authHeaders() });
      const d = await r.json();
      if (!Array.isArray(d)) return;
      songsRef.current = d;
      setSongs(d);
      writeCache(CACHE_SONGS, d);
      refreshActiveSongMetadata(d);
    } catch {}
  };
  const loadRecentPlays = async () => {
    try {
      const r = await fetch(`${SERVER_URL}/api/history`, { headers: authHeaders() });
      if (!r.ok) return;
      const plays = await r.json();
      if (!Array.isArray(plays)) return;
      setRecentPlays(plays);
      writeCache(CACHE_RECENT_PLAYS, plays);
    } catch {}
  };
  const loadProfile = async () => {
    try {
      const r = await fetch(`${SERVER_URL}/api/profile`, { headers: authHeaders() });
      if (r.ok) setProfile(await r.json());
    } catch {}
  };
  const uploadProfileAvatar = async (uri) => {
    const extension = (uri.split('.').pop() || 'jpg').split('?')[0].toLowerCase();
    const isPng = extension === 'png';
    const formData = new FormData();
    formData.append('avatar', {
      uri,
      type: isPng ? 'image/png' : 'image/jpeg',
      name: isPng ? 'avatar.png' : 'avatar.jpg',
    });
    const response = await fetch(`${SERVER_URL}/api/profile/avatar`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenRef.current}` },
      body: formData,
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'No se pudo subir la foto');
    setProfile(current => ({ ...(current || {}), ...result }));
  };
  const deleteProfileAvatar = async () => {
    const response = await fetch(`${SERVER_URL}/api/profile/avatar`, {
      method: 'DELETE',
      headers: authHeaders(),
    });
    if (!response.ok) throw new Error('No se pudo eliminar la foto de perfil');
    setProfile(current => ({ ...(current || {}), avatarUrl: null }));
  };
  const loadFavorites = async () => {
    try {
      const r = await fetch(`${SERVER_URL}/api/favorites`, { headers: authHeaders() });
      const d = await r.json();
      setFavorites(d);
      writeCache(CACHE_FAVORITES, d);
    } catch {}
  };
  const loadPlaylists = async () => {
    try {
      const r = await fetch(`${SERVER_URL}/api/playlists`, { headers: authHeaders() });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const d = await r.json();
      if (!Array.isArray(d)) throw new Error('Respuesta de playlists no válida');
      setPlaylists(d);
      writeCache(CACHE_PLAYLISTS, d);
      return d;
    } catch (error) {
      console.warn('No se pudieron sincronizar las playlists colaborativas:', error.message);
      return null;
    }
  };
  useEffect(() => {
    if (!token) return undefined;
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') loadPlaylists();
    }, 15000);
    return () => clearInterval(timer);
  }, [token]);
  const fetchFolderPlaylists = async () => {
    try {
      const r = await fetch(`${SERVER_URL}/api/folderplaylists?includeSongs=false`, { headers: authHeaders() });
      if (!r.ok) return;
      const d = await r.json();
      const source = Array.isArray(d) ? d : Array.isArray(d?.playlists) ? d.playlists : [];
      const arr = source.map(playlist => ({
        ...playlist,
        songCount: playlist.songCount ?? playlist.song_count ?? playlist.totalSongs ?? playlist.count ??
          (Array.isArray(playlist.songs) ? playlist.songs.length : undefined),
      }));
      folderPlaylistsRef.current = arr;
      setFolderPlaylists(arr);
      writeCache(CACHE_FOLDER_PLAYLISTS, arr);
    } catch {}
  };

  const fetchFolderPlaylistSongs = async (playlistId, { offset = 0, limit = PLAYLIST_PAGE_SIZE, search = '' } = {}) => {
    const boundedLimit = Math.min(PLAYLIST_MAX_PAGE_SIZE, Math.max(1, Math.floor(Number(limit) || PLAYLIST_PAGE_SIZE)));
    const query = new URLSearchParams({ offset: String(offset), limit: String(boundedLimit) });
    if (search) query.set('search', search);
    const response = await fetch(
      `${SERVER_URL}/api/folderplaylists/${encodeURIComponent(playlistId)}/songs?${query.toString()}`,
      { headers: authHeaders() }
    );
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    return Array.isArray(data) ? { songs: data, total: null } : {
      songs: Array.isArray(data?.songs) ? data.songs : Array.isArray(data?.items) ? data.items : [],
      total: Number.isFinite(Number(data?.total ?? data?.totalCount)) ? Number(data?.total ?? data?.totalCount) : null,
    };
  };

  const fetchSmartPlaylists = async () => {
    try {
      const response = await fetch(`${SERVER_URL}/api/smart-playlists`, { headers: authHeaders() });
      if (!response.ok) return null;
      const data = await response.json();
      const items = Array.isArray(data) ? data :
        Array.isArray(data?.playlists) ? data.playlists :
          Array.isArray(data?.smartPlaylists) ? data.smartPlaylists : [];
      setSmartPlaylists(items);
      writeCache(CACHE_SMART_PLAYLISTS, items);
      return items;
    } catch { return null; }
  };

  const fetchSmartPlaylistSongs = async (playlistId, { offset = 0, limit = PLAYLIST_PAGE_SIZE, search = '' } = {}) => {
    const boundedLimit = Math.min(PLAYLIST_PAGE_SIZE, Math.max(1, Math.floor(Number(limit) || PLAYLIST_PAGE_SIZE)));
    const query = new URLSearchParams({ offset: String(offset), limit: String(boundedLimit) });
    if (search) query.set('search', search);
    const response = await fetch(
      `${SERVER_URL}/api/smart-playlists/${encodeURIComponent(playlistId)}/songs?${query.toString()}`,
      { headers: authHeaders() }
    );
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    return Array.isArray(data) ? { songs: data, total: null } : {
      songs: Array.isArray(data?.songs) ? data.songs : Array.isArray(data?.items) ? data.items : [],
      total: Number.isFinite(Number(data?.total ?? data?.totalCount)) ? Number(data?.total ?? data?.totalCount) : null,
    };
  };

  const saveSmartPlaylist = async (playlistId, payload) => {
    const response = await fetch(
      playlistId
        ? `${SERVER_URL}/api/smart-playlists/${encodeURIComponent(playlistId)}`
        : `${SERVER_URL}/api/smart-playlists`,
      {
        method: playlistId ? 'PUT' : 'POST',
        headers: authHeaders(),
        body: JSON.stringify(payload),
      }
    );
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    const saved = data?.smartPlaylist || data?.playlist || data;
    const next = playlistId
      ? smartPlaylists.map(item => String(item.id) === String(playlistId) ? saved : item)
      : [...smartPlaylists, saved];
    setSmartPlaylists(next);
    writeCache(CACHE_SMART_PLAYLISTS, next);
    if (playlistId) await clearCachedSmartPlaylistSongs(playlistId);
    return saved;
  };

  const deleteSmartPlaylist = async playlistId => {
    const response = await fetch(`${SERVER_URL}/api/smart-playlists/${encodeURIComponent(playlistId)}`, {
      method: 'DELETE', headers: authHeaders(),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const next = smartPlaylists.filter(item => String(item.id) !== String(playlistId));
    setSmartPlaylists(next);
    writeCache(CACHE_SMART_PLAYLISTS, next);
    await clearCachedSmartPlaylistSongs(playlistId);
  };

  const cacheSmartPlaylistSongs = (playlistId, items, search = '') =>
    writeCache(`${CACHE_SMART_SONGS_PREFIX}${playlistId}_${encodeURIComponent(search || 'all')}`, items);

  const loadCachedSmartPlaylistSongs = (playlistId, search = '') =>
    readCache(`${CACHE_SMART_SONGS_PREFIX}${playlistId}_${encodeURIComponent(search || 'all')}`, []);

  const clearCachedSmartPlaylistSongs = async playlistId => {
    try {
      const prefix = `${CACHE_SMART_SONGS_PREFIX}${playlistId}_`;
      const keys = await AsyncStorage.getAllKeys();
      await AsyncStorage.multiRemove(keys.filter(key => key.startsWith(prefix)));
    } catch {}
  };

  // ── Logros y estadísticas ─────────────────────────────────────
  // Todo viene del servidor: el catálogo (incluidos logros que un admin
  // haya añadido desde el panel web) y el progreso real de este usuario.
  // Nada hardcodeado en el cliente.
  const fetchAchievements = async () => {
    setAchievementsLoading(true);
    try {
      const r = await fetch(`${SERVER_URL}/api/achievements`, { headers: authHeaders() });
      const d = await r.json();
      setAchievements(Array.isArray(d) ? d : []);
    } catch {} finally {
      setAchievementsLoading(false);
    }
  };

  // Reclama un logro "clientReported" (cosas que solo sabe el cliente,
  // como una descarga offline). El servidor valida que sea reclamable;
  // no sirve para desbloquear logros normales a mano.
  const claimAchievement = async (achievementId) => {
    try {
      const r = await fetch(`${SERVER_URL}/api/achievements/${achievementId}/claim`, {
        method: 'POST', headers: authHeaders(),
      });
      const result = await r.json();
      if (result?.ok && !result.alreadyUnlocked) {
        setAchievements(prev => prev.map(a =>
          a.id === achievementId ? { ...a, unlocked: true, unlockedAt: new Date().toISOString(), progress: a.threshold } : a
        ));
        setAchievementToasts(prev => [...prev, { ...result.achievement, _toastId: `${achievementId}-${Date.now()}` }]);
      }
      return result;
    } catch {
      return null;
    }
  };

  const dismissAchievementToast = (toastId) => {
    setAchievementToasts(prev => prev.filter(t => t._toastId !== toastId));
  };

  const dismissRateLimitWarning = () => {
    setRateLimitWarning(null);
  };

  const makeNativeTrack = async (song, trackId, queueEntryId = null) => {
    const artwork = resolveMediaUrl(SERVER_URL, song.coverUrl) || undefined;
    return {
      id: trackId,
      url: (await safeLocalPath(song.id)) || resolveMediaUrl(SERVER_URL, song.url),
      title: song.title || 'YFitops',
      artist: song.artist || '',
      album: song.album || 'YFitops',
      duration: Number(song.duration) || undefined,
      artwork,
      appSong: song,
      queueEntryId,
    };
  };

  const updateNativeMetadata = async (song) => {
    if (Platform.OS !== 'android') return;
    const activeIndex = await TrackPlayer.getActiveTrackIndex();
    if (activeIndex === undefined) return;
    await TrackPlayer.updateMetadataForTrack(activeIndex, {
      title: song.title || 'YFitops',
      artist: song.artist || '',
      album: song.album || 'YFitops',
      artwork: resolveMediaUrl(SERVER_URL, song.coverUrl) || undefined,
    });
  };

  const fillNativeQueue = (session = nativeQueueSessionRef.current) => {
    if (!session || session.token !== loadTokenRef.current) return Promise.resolve();
    if (session.fillPromise) return session.fillPromise;

    const queuedCount = session.queuedManualIds.size + session.queuedPlaylistIds.size;
    const availableSlots = NATIVE_QUEUE_AHEAD - queuedCount;
    if (availableSlots <= 0) return Promise.resolve();

    const batch = [];
    for (const queuedSong of queueRef.current) {
      if (batch.length >= availableSlots) break;
      if (!queuedSong._queueEntryId || session.queuedManualIds.has(queuedSong._queueEntryId)) continue;
      batch.push({
        song: queuedSong,
        id: `queued-${queuedSong._queueEntryId}`,
        queueEntryId: queuedSong._queueEntryId,
      });
    }

    let nextPlaylistIndex = session.nextPlaylistIndex;
    while (batch.length < availableSlots && nextPlaylistIndex < session.playlist.length) {
      const playlistSong = session.playlist[nextPlaylistIndex];
      batch.push({
        song: playlistSong,
        id: `playlist-${nextPlaylistIndex}-${playlistSong.id}-${session.token}`,
        queueEntryId: null,
      });
      nextPlaylistIndex += 1;
    }
    if (!batch.length) return Promise.resolve();

    const generation = session.generation;
    let filledSuccessfully = false;
    const fillPromise = (async () => {
      try {
        const nativeTracks = await Promise.all(batch.map(item =>
          makeNativeTrack(item.song, item.id, item.queueEntryId)
        ));
        if (
          session.token !== loadTokenRef.current
          || nativeQueueSessionRef.current !== session
          || session.generation !== generation
        ) return;

        const validItems = batch.filter(item =>
          !item.queueEntryId
          || queueRef.current.some(song => song._queueEntryId === item.queueEntryId)
        );
        const validTracks = nativeTracks.filter((_, index) => validItems.includes(batch[index]));
        if (validTracks.length) await TrackPlayer.add(validTracks);

        if (
          session.token !== loadTokenRef.current
          || nativeQueueSessionRef.current !== session
          || session.generation !== generation
        ) return;

        for (const item of validItems) {
          if (item.queueEntryId) {
            session.queuedManualIds.add(item.queueEntryId);
          } else {
            session.queuedPlaylistIds.add(item.id);
          }
        }
        session.nextPlaylistIndex = nextPlaylistIndex;
        filledSuccessfully = true;
      } catch (error) {
        console.error('Could not prepare the upcoming playback queue:', error);
      }
    })();

    session.fillPromise = fillPromise;
    nativeQueueReadyRef.current = fillPromise;
    const clearFillState = () => {
      if (session.fillPromise === fillPromise) session.fillPromise = null;
      if (nativeQueueReadyRef.current === fillPromise) nativeQueueReadyRef.current = null;
    };
    fillPromise.then(() => {
      clearFillState();
      if (
        session.token === loadTokenRef.current
        && nativeQueueSessionRef.current === session
        && filledSuccessfully
        && session.queuedManualIds.size + session.queuedPlaylistIds.size < NATIVE_QUEUE_AHEAD
      ) {
        fillNativeQueue(session);
      }
    }, clearFillState);
    return fillPromise;
  };

  const waitForNativeQueueFill = async session => {
    while (session.fillPromise) {
      await session.fillPromise.catch(() => {});
    }
  };

  const pruneNativeQueueHistory = async session => {
    if (session !== nativeQueueSessionRef.current || session.token !== loadTokenRef.current) return;
    const [tracks, activeIndex] = await Promise.all([
      TrackPlayer.getQueue(),
      TrackPlayer.getActiveTrackIndex(),
    ]);
    if (
      activeIndex === undefined
      || session !== nativeQueueSessionRef.current
      || session.token !== loadTokenRef.current
    ) return;
    const removableIndexes = tracks
      .map((_, index) => index)
      .filter(index => index < activeIndex - 1);
    if (removableIndexes.length) await TrackPlayer.remove(removableIndexes);
  };

  const rebuildNativeUpcomingQueue = () => {
    const rebuildPromise = nativeQueueRebuildRef.current
      .catch(() => {})
      .then(async () => {
        const session = nativeQueueSessionRef.current;
        if (Platform.OS !== 'android' || !session || session.token !== loadTokenRef.current) return;
        await waitForNativeQueueFill(session);
        if (session.token !== loadTokenRef.current || nativeQueueSessionRef.current !== session) return;

        const [tracks, activeIndex] = await Promise.all([
          TrackPlayer.getQueue(),
          TrackPlayer.getActiveTrackIndex(),
        ]);
        if (activeIndex === undefined) return;
        const keepIndexes = new Set([activeIndex]);
        if (activeIndex > 0) keepIndexes.add(activeIndex - 1);
        const removableIndexes = tracks
          .map((_, index) => index)
          .filter(index => !keepIndexes.has(index));
        if (removableIndexes.length) await TrackPlayer.remove(removableIndexes);

        session.queuedManualIds.clear();
        session.queuedPlaylistIds.clear();
        session.nextPlaylistIndex = currentIndexRef.current + 1;
        session.generation += 1;
        await fillNativeQueue(session);
      });
    nativeQueueRebuildRef.current = rebuildPromise;
    return rebuildPromise;
  };

  const playSong = async (
    song,
    playlist = [],
    playlistContext = null,
    shuffleMode = isShufflingRef.current,
    preserveSourcePlaylist = false,
    fromRadio = false
  ) => {
    if (!fromRadio && isRadioActiveRef.current) {
      radioSessionRef.current += 1;
      radioPrefetchRef.current = null;
      radioLoadingRef.current = false;
      isRadioActiveRef.current = false;
      setIsRadioActive(false);
      setRadioLoading(false);
      setRadioError(null);
    }
    const sourcePlaylist = Array.isArray(playlist) ? playlist : [];
    const continuingCurrentPlayback = sourcePlaylist === currentPlaylistRef.current;
    if (
      !continuingCurrentPlayback
      && !preserveSourcePlaylist
      && sourcePlaylist.length > 0
      && isShufflingRef.current !== shuffleMode
    ) {
      isShufflingRef.current = shuffleMode;
      setIsShuffling(shuffleMode);
    }
    if (!preserveSourcePlaylist && sourcePlaylist !== currentPlaylistRef.current) {
      sourcePlaylistRef.current = sourcePlaylist;
    }
    const sourceIndex = sourcePlaylist.findIndex(item =>
      String(item.id) === String(song.id)
    );
    const startIndex = sourceIndex >= 0
      ? sourceIndex
      : Math.max(-1, Math.min(currentIndexRef.current, sourcePlaylist.length - 1));
    const upcomingSongs = (shuffleMode && !continuingCurrentPlayback && sourceIndex >= 0
      ? sourcePlaylist.filter(item => String(item.id) !== String(song.id))
      : sourcePlaylist.slice(startIndex + 1)
    ).filter(item => String(item.id) !== String(song.id));
    const playbackPlaylist = sourcePlaylist.length
      ? [song, ...(shuffleMode ? shuffleSongs(upcomingSongs) : upcomingSongs)]
      : [song];

    if (Platform.OS === 'android') {
      previousPressAtRef.current = 0;
      const myToken = ++loadTokenRef.current;
      nativeQueueSessionRef.current = null;
      nativeQueueReadyRef.current = null;
      try {
        playbackRequestedAtRef.current = Date.now();
        playbackMetricRecordedRef.current = false;
        const wasPlaying = isPlayingRef.current;
        flushPlayTime(currentSongRef.current?.id);
        if (endTimerRef.current) { clearTimeout(endTimerRef.current); endTimerRef.current = null; }
        advancedRef.current = false;
        playbackStartingRef.current = true;
        playbackPendingRef.current = true;
        pendingPlaybackRequestRef.current = {
          song, playlist: playbackPlaylist, playlistContext, shuffleMode,
          preserveSourcePlaylist, wasPlaying,
        };
        cancelledPendingPlaybackRef.current = null;
        setCurrentSong(song);
        currentSongRef.current = song;
        isPlayingRef.current = false;
        setIsPlaying(false);
        setIsPlaybackPending(true);
        setPosition(0);
        positionRef.current = 0;
        const songDuration = Math.max(0, Number(song.duration) || 0) * 1000;
        setDuration(songDuration);
        durationRef.current = songDuration;

        if (loadTokenRef.current !== myToken || !playbackStartingRef.current) return;
        await ensureTrackPlayer();
        if (loadTokenRef.current !== myToken || !playbackStartingRef.current) return;

        const currentTrack = await makeNativeTrack(
          song,
          `current-${myToken}-${Date.now()}`
        );
        if (loadTokenRef.current !== myToken || !playbackStartingRef.current) return;
        await TrackPlayer.setQueue([currentTrack]);
        if (loadTokenRef.current !== myToken || !playbackStartingRef.current) return;
        const repeatMode = isLoopingRef.current ? RepeatMode.Track : RepeatMode.Off;
        if (nativeRepeatModeRef.current !== repeatMode) {
          await TrackPlayer.setRepeatMode(repeatMode);
          nativeRepeatModeRef.current = repeatMode;
        }
        if (loadTokenRef.current !== myToken || !playbackStartingRef.current) return;
        currentNativeTrackIdRef.current = currentTrack.id;
        currentPlaylistContextRef.current = playlistContext;

        if (sourcePlaylist.length > 0) {
          setCurrentPlaylist(playbackPlaylist);
          currentIndexRef.current = 0;
          setCurrentIndex(0);
          currentPlaylistRef.current = playbackPlaylist;
        } else {
          currentPlaylistRef.current = [song];
          currentIndexRef.current = 0;
          setCurrentPlaylist([]);
        }

        const nativeQueueSession = {
          token: myToken,
          playlist: playbackPlaylist,
          nextPlaylistIndex: 1,
          queuedManualIds: new Set(),
          queuedPlaylistIds: new Set(),
          fillPromise: null,
          generation: 0,
        };
        nativeQueueSessionRef.current = nativeQueueSession;

        if (loadTokenRef.current !== myToken || !playbackStartingRef.current) return;
        playbackPendingRef.current = false;
        pendingPlaybackRequestRef.current = null;
        playStartTimeRef.current = Date.now();
        isPlayingRef.current = true;
        setIsPlaying(true);
        setIsPlaybackPending(false);
        const playback = TrackPlayer.play();
        updateNotification(song, true);
        await playback;
        fillNativeQueue(nativeQueueSession);

        sendPlaybackHeartbeat({
            songId: song.id, isPlaying: true, elapsedMs: 0,
            playlistId: playlistContext?.id || null,
            playlistType: playlistContext?.type || null,
          }).catch(error => console.warn('Could not send playback status:', error.message));

      } catch (e) {
        if (loadTokenRef.current !== myToken) return;
        playbackStartingRef.current = false;
        playbackPendingRef.current = false;
        pendingPlaybackRequestRef.current = null;
        setIsPlaybackPending(false);
        syncPlayingState(false);
        console.error('playSong error:', e);
        reportPlaybackError(e);
      }
      return;
    }

    // ── Token de carga ───────────────────────────────────────────
    // Incrementamos el token al inicio. Si una segunda llamada llega
    // mientras estamos haciendo createAsync, nuestro token ya no coincide
    // con loadTokenRef y descartamos el sonido sin asignarlo.
    // Esto evita que dos taps rápidos reproduzcan dos canciones a la vez
    // sin necesidad de un flag de bloqueo que cause cuelgues.
    const myToken = ++loadTokenRef.current;

    try {
      flushPlayTime(currentSongRef.current?.id);
      if (endTimerRef.current) { clearTimeout(endTimerRef.current); endTimerRef.current = null; }
      advancedRef.current = false;

      setIsPlaying(false); setPosition(0); setDuration(0);
      positionRef.current = 0; durationRef.current = 0;

      if (!playSong._audioModeSet) {
        await Audio.setAudioModeAsync({
          playsInSilentModeIOS: true, staysActiveInBackground: true,
          interruptionModeIOS: InterruptionModeIOS.DoNotMix,
          interruptionModeAndroid: InterruptionModeAndroid.DoNotMix,
          shouldDuckAndroid: false, playThroughEarpieceAndroid: false,
        });
        playSong._audioModeSet = true;
      }

      const oldSound = sound.current;
      sound.current = null;
      if (oldSound) oldSound.stopAsync().catch(() => {}).finally(() => oldSound.unloadAsync().catch(() => {}));

      const _loadStart = Date.now();

      const onStatus = (status) => {
        if (!status.isLoaded) return;
        setPosition(status.positionMillis);
        positionRef.current = status.positionMillis;
        if (status.durationMillis > 0) { setDuration(status.durationMillis); durationRef.current = status.durationMillis; }
        if (typeof status.isPlaying === 'boolean') syncPlayingState(status.isPlaying);
        if (status.didJustFinish) doAdvance();
      };

      const { sound: newSound } = await Audio.Sound.createAsync(
        { uri: (await safeLocalPath(song.id)) || resolveMediaUrl(SERVER_URL, song.url) },
        { shouldPlay: true, progressUpdateIntervalMillis: 1000 },
        onStatus, true
      );

      // ── Comprobar si seguimos siendo la llamada más reciente ────
      // Si el usuario pulsó otra canción mientras cargábamos, descartamos
      // este sonido silenciosamente y dejamos que la otra carga proceda.
      if (loadTokenRef.current !== myToken) {
        newSound.stopAsync().catch(() => {});
        newSound.unloadAsync().catch(() => {});
        return;
      }

      sound.current = newSound;

      fetch(`${SERVER_URL}/api/latency`, {
        method: 'POST', headers: authHeaders(),
        body: JSON.stringify({ latencyMs: Date.now() - _loadStart }),
      }).catch(() => {});

      const durMs = (song.duration || 0) * 1000;
      if (durMs > 1000) {
        scheduleEndTimer(durMs, 0);
      } else {
        try {
          const st = await newSound.getStatusAsync();
          if (st.durationMillis > 0) scheduleEndTimer(st.durationMillis, 0);
        } catch {}
      }

      playStartTimeRef.current = Date.now();
      isPlayingRef.current = true;
      setCurrentSong(song);
      currentSongRef.current = song;
      setIsPlaying(true);
      updateNotification(song, true);
      currentPlaylistContextRef.current = playlistContext;

      // Heartbeat inmediato al arrancar la canción: sin esto, un logro
      // (o el contador de "canción más escuchada") tardaría hasta 30s en
      // reflejarse, porque si no el primer aviso de "esto está sonando"
      // no llegaría hasta el siguiente heartbeat periódico. Es una única
      // llamada (no hay ningún listener duplicado que la repita, a
      // diferencia de la app de PC), así que no hay riesgo de contar la
      // misma reproducción dos veces.
      sendPlaybackHeartbeat({
          songId: song.id, isPlaying: true, elapsedMs: 0,
          playlistId: playlistContext?.id || null,
          playlistType: playlistContext?.type || null,
        }).catch(error => console.warn('Could not send playback status:', error.message));

      if (sourcePlaylist.length > 0) {
        setCurrentPlaylist(playbackPlaylist);
        setCurrentIndex(0);
        currentIndexRef.current = 0;
        currentPlaylistRef.current = playbackPlaylist;
      } else {
        currentPlaylistRef.current = [song]; currentIndexRef.current = 0;
      }

      preloadNext();

    } catch (e) {
      console.error('playSong error:', e);
    }
  };

  const startNextPlaylistCycle = async () => {
    const sourcePlaylist = sourcePlaylistRef.current;
    if (!sourcePlaylist.length) return false;

    if (isShufflingRef.current) {
      const previousSongId = currentSongRef.current?.id;
      const firstCandidates = sourcePlaylist.filter(song =>
        String(song.id) !== String(previousSongId)
      );
      const firstSong = shuffleSongs(firstCandidates.length ? firstCandidates : sourcePlaylist)[0];
      const nextSongs = shuffleSongs(sourcePlaylist.filter(song =>
        String(song.id) !== String(firstSong.id)
      ));
      await playSong(firstSong, [firstSong, ...nextSongs], currentPlaylistContextRef.current, false, true);
    } else {
      await playSong(sourcePlaylist[0], sourcePlaylist, currentPlaylistContextRef.current, false, true);
    }
    return true;
  };

  const extendCurrentFolderPlayback = async (playlist, playlistContext, activeSongId) => {
    if (!Array.isArray(playlist) || !playlist.length) return;
    if (String(currentSongRef.current?.id) !== String(activeSongId)) return;
    if (currentPlaylistContextRef.current?.id !== playlistContext?.id) return;

    const activeIndex = playlist.findIndex(song => String(song.id) === String(activeSongId));
    if (activeIndex < 0) return;

    currentPlaylistRef.current = playlist;
    sourcePlaylistRef.current = playlist;
    setCurrentPlaylist(playlist);
    currentIndexRef.current = activeIndex;
    setCurrentIndex(activeIndex);

    if (Platform.OS !== 'android') return;

    const session = nativeQueueSessionRef.current;
    if (session?.token === loadTokenRef.current) session.playlist = playlist;
    await rebuildNativeUpcomingQueue();
  };

  const pauseSong = async () => {
    if (Platform.OS === 'android') {
      previousPressAtRef.current = 0;
      if (playbackPendingRef.current) {
        playbackStartingRef.current = false;
        playbackPendingRef.current = false;
        cancelledPendingPlaybackRef.current = pendingPlaybackRequestRef.current;
        pendingPlaybackRequestRef.current = null;
        setIsPlaybackPending(false);
        syncPlayingState(false);
        if (cancelledPendingPlaybackRef.current?.wasPlaying && trackPlayerReadyPromise) {
          try { await TrackPlayer.pause(); } catch (error) {
            console.error('Could not pause the music player while cancelling a track:', error);
          }
        }
        return;
      }
      playbackStartingRef.current = false;
      setIsPlaybackPending(false);
      syncPlayingState(false);
      try { await TrackPlayer.pause(); } catch (error) {
        console.error('Could not pause the Android music player:', error);
        try {
          const state = await TrackPlayer.getPlaybackState();
          syncPlayingState(state.state === TrackPlayerState.Playing);
        } catch (stateError) {
          console.error('Could not refresh Android playback state after pausing:', stateError);
        }
      }
      return;
    }
    if (sound.current) try { await sound.current.pauseAsync(); } catch {}
    syncPlayingState(false);
  };

  const resumeSong = async () => {
    if (Platform.OS === 'android') {
      previousPressAtRef.current = 0;
      if (cancelledPendingPlaybackRef.current) {
        const request = cancelledPendingPlaybackRef.current;
        cancelledPendingPlaybackRef.current = null;
        await playSong(
          request.song, request.playlist, request.playlistContext,
          request.shuffleMode, request.preserveSourcePlaylist
        );
        return;
      }
      playbackStartingRef.current = true;
      syncPlayingState(true);
      try { await TrackPlayer.play(); } catch (error) {
        playbackStartingRef.current = false;
        console.error('Could not resume the Android music player:', error);
        try {
          const state = await TrackPlayer.getPlaybackState();
          syncPlayingState(state.state === TrackPlayerState.Playing);
        } catch (stateError) {
          console.error('Could not refresh Android playback state after resuming:', stateError);
        }
      }
      return;
    }
    if (sound.current) try { await sound.current.playAsync(); } catch {}
    syncPlayingState(true);
  };

  const playNext = async () => {
    if (isRadioActiveRef.current) {
      await playRadioNext();
      return;
    }
    if (Platform.OS === 'android') {
      previousPressAtRef.current = 0;
      playbackStartingRef.current = true;
      try {
        let skipped = false;
        const queueReady = nativeQueueReadyRef.current;
        try {
          await TrackPlayer.skipToNext();
          skipped = true;
        } catch {
          if (queueReady) {
            try {
              await queueReady;
              await TrackPlayer.skipToNext();
              skipped = true;
            } catch {}
          }
        }
        if (skipped) {
          await TrackPlayer.play();
          playbackStartingRef.current = false;
          syncPlayingState(true);
          return;
        }

        const [queuedSong] = queueRef.current;
        const playlist = currentPlaylistRef.current;
        const playlistIndex = currentIndexRef.current;
        const nextSong = queuedSong
          || (playlistIndex + 1 < playlist.length ? playlist[playlistIndex + 1] : null);
        if (nextSong) {
          if (queuedSong) {
            const remainingQueue = queueRef.current.slice(1);
            queueRef.current = remainingQueue;
            setQueue(remainingQueue);
          }
          await playSong(nextSong, playlist.length ? playlist : [nextSong], queuedSong ? null : currentPlaylistContextRef.current);
        } else {
          await startNextPlaylistCycle();
        }
        playbackStartingRef.current = false;
      } catch (error) {
        playbackStartingRef.current = false;
        console.error('Could not skip to the next track:', error);
      }
      return;
    }
    // La cola tiene prioridad, igual que al terminar una canción sola.
    // Las canciones de la cola no pertenecen a ninguna playlist en
    // concreto, así que se limpia el contexto.
    if (queueRef.current.length > 0) {
      const [next, ...rest] = queueRef.current;
      setQueue(rest);
      queueRef.current = rest;
      const pl = currentPlaylistRef.current;
      await playSong(next, pl.length ? pl : [next], null);
      return;
    }
    const pl = currentPlaylistRef.current;
    const nextIndex = currentIndexRef.current + 1;
    if (nextIndex < pl.length) {
      currentIndexRef.current = nextIndex;
      setCurrentIndex(nextIndex);
      await playSong(pl[nextIndex], pl, currentPlaylistContextRef.current);
    }
  };

  const playPrevious = async () => {
    if (isRadioActiveRef.current) {
      await playRadioNext();
      return;
    }
    if (Platform.OS === 'android') {
      const now = Date.now();
      const isDoublePress = now - previousPressAtRef.current <= 700;
      previousPressAtRef.current = isDoublePress ? 0 : now;
      if (isDoublePress) playbackStartingRef.current = true;
      try {
        if (isDoublePress) {
          const activeIndex = await TrackPlayer.getActiveTrackIndex();
          if (activeIndex !== undefined && activeIndex > 0) {
            await TrackPlayer.skipToPrevious();
            await TrackPlayer.play();
            syncPlayingState(true);
          } else {
            playbackStartingRef.current = false;
            await TrackPlayer.seekTo(0);
            setPosition(0);
            positionRef.current = 0;
          }
        } else {
          await TrackPlayer.seekTo(0);
          setPosition(0);
          positionRef.current = 0;
        }
      } catch (error) {
        playbackStartingRef.current = false;
        console.error('Could not skip to the previous track:', error);
      }
      return;
    }
    const pl = currentPlaylistRef.current;
    if (pl.length > 0) { const p = currentIndexRef.current === 0 ? pl.length - 1 : currentIndexRef.current - 1; currentIndexRef.current = p; setCurrentIndex(p); await playSong(pl[p], pl, currentPlaylistContextRef.current); }
  };

  // ── Cola de reproducción ──────────────────────────────────────
  const addToQueue = (song) => {
    const queuedSong = { ...song, _queueEntryId: `${Date.now()}-${Math.random()}` };
    const nextQueue = [...queueRef.current, queuedSong];
    queueRef.current = nextQueue;
    setQueue(nextQueue);

    if (Platform.OS === 'android' && currentSongRef.current) {
      rebuildNativeUpcomingQueue().catch(error => {
        console.error('Could not add the track to playback:', error);
      });
    }
  };

  const addManyToQueue = (songsToAdd) => {
    const addedSongs = songsToAdd.map((song, index) => ({
      ...song,
      _queueEntryId: `${Date.now()}-${index}-${Math.random()}`,
    }));
    const nextQueue = [...queueRef.current, ...addedSongs];
    queueRef.current = nextQueue;
    setQueue(nextQueue);

    if (Platform.OS === 'android' && currentSongRef.current && addedSongs.length) {
      rebuildNativeUpcomingQueue().catch(error => {
        console.error('Could not add tracks to playback:', error);
      });
    }
  };

  const removeFromQueue = (index) => {
    const removedSong = queueRef.current[index];
    const nextQueue = queueRef.current.filter((_, i) => i !== index);
    queueRef.current = nextQueue;
    setQueue(nextQueue);

    if (Platform.OS === 'android' && removedSong?._queueEntryId) {
      rebuildNativeUpcomingQueue().catch(error => {
        console.error('Could not remove the queued track:', error);
      });
    }
  };

  const clearQueue = () => {
    const queueToClear = queueRef.current;
    queueRef.current = [];
    setQueue([]);

    if (Platform.OS === 'android' && queueToClear.length) {
      rebuildNativeUpcomingQueue().catch(error => {
        console.error('Could not clear the playback queue:', error);
      });
    }
  };

  const moveQueueItem = (fromIndex, toIndex) => {
    const nextQueue = (() => {
      const prev = queueRef.current;
      if (toIndex < 0 || toIndex >= prev.length) return prev;
      const q = [...prev];
      const [item] = q.splice(fromIndex, 1);
      q.splice(toIndex, 0, item);
      return q;
    })();
    queueRef.current = nextQueue;
    setQueue(nextQueue);

    if (Platform.OS === 'android' && currentSongRef.current) {
      rebuildNativeUpcomingQueue().catch(error => {
        console.error('Could not reorder the playback queue:', error);
      });
    }
  };

  // Reproduce inmediatamente una canción concreta de la cola y la quita de ahí
  const playFromQueue = async (index) => {
    const current = queueRef.current;
    const song = current[index];
    if (!song) return;
    const rest = current.filter((_, i) => i !== index);
    setQueue(rest);
    queueRef.current = rest;
    const pl = currentPlaylistRef.current;
    await playSong(song, pl.length ? pl : [song]);
  };

  const seekTo = async (value) => {
    const requestedPosition = Number.isFinite(value) ? Math.max(0, value) : 0;
    const targetPosition = durationRef.current > 0
      ? Math.min(requestedPosition, durationRef.current)
      : requestedPosition;
    setPosition(targetPosition);
    positionRef.current = targetPosition;
    if (Platform.OS === 'android') {
      try {
        await ensureTrackPlayer();
        await TrackPlayer.seekTo(targetPosition / 1000);
        const progress = await TrackPlayer.getProgress();
        positionRef.current = progress.position * 1000;
        setPosition(positionRef.current);
        if (progress.duration > 0) {
          durationRef.current = progress.duration * 1000;
          setDuration(durationRef.current);
        }
      } catch (error) {
        console.error('Could not seek in the Android music player:', error);
      }
      return;
    }
    if (sound.current) {
      try { await sound.current.setPositionAsync(targetPosition); } catch {}
      advancedRef.current = false;
      if (isPlayingRef.current && durationRef.current > 0) {
        scheduleEndTimer(durationRef.current, targetPosition);
      } else if (endTimerRef.current) {
        clearTimeout(endTimerRef.current);
        endTimerRef.current = null;
      }
    }
  };

  const toggleLoop = () => {
    const nextValue = !isLoopingRef.current;
    isLoopingRef.current = nextValue;
    setIsLooping(nextValue);
    if (Platform.OS === 'android') {
      const mode = nextValue ? RepeatMode.Track : RepeatMode.Off;
      if (nativeRepeatModeRef.current !== mode) {
        nativeRepeatModeRef.current = mode;
        TrackPlayer.setRepeatMode(mode).catch(error => {
          nativeRepeatModeRef.current = null;
          console.error('Could not update repeat mode:', error);
        });
      }
    }
  };

  const toggleShuffle = () => {
    const nextValue = !isShufflingRef.current;
    isShufflingRef.current = nextValue;
    setIsShuffling(nextValue);
  };

  const toggleFavorite = async (songId) => {
    const wasFav = favorites.includes(songId);
    setFavorites(prev => wasFav ? prev.filter(id => id !== songId) : [...prev, songId]);
    try {
      await fetch(`${SERVER_URL}/api/favorites/${songId}`, { method: wasFav ? 'DELETE' : 'POST', headers: authHeaders() });
      const r = await fetch(`${SERVER_URL}/api/favorites`, { headers: authHeaders() });
      if (r.ok) setFavorites(await r.json());
    } catch { setFavorites(prev => wasFav ? [...prev, songId] : prev.filter(id => id !== songId)); }
  };

  const createPlaylist = async (name, songIds = [], coverColor = '#1DB954', visibility = 'private') => {
    const response = await fetch(`${SERVER_URL}/api/playlists`, {
      method: 'POST', headers: authHeaders(),
      body: JSON.stringify({ name, songs: songIds, coverColor, visibility }),
    });
    const playlist = await response.json();
    if (!response.ok) throw new Error(playlist.error || 'No se pudo crear la playlist');
    setPlaylists(previous => [...previous, playlist]);
    return playlist;
  };

  const updatePlaylist = async (playlistId, updates) => {
    const currentPlaylist = playlists.find(item => String(item.id) === String(playlistId));
    const response = await fetch(`${SERVER_URL}/api/playlists/${encodeURIComponent(playlistId)}`, {
      method: 'PUT',
      headers: authHeaders(),
      body: JSON.stringify({ ...updates, revision: updates.revision || currentPlaylist?.revision }),
    });
    const playlist = await response.json();
    if (!response.ok) {
      const error = new Error(playlist.error || 'No se pudo actualizar la playlist');
      error.status = response.status;
      error.code = playlist.code;
      error.latestPlaylist = playlist.latestPlaylist;
      throw error;
    }
    setPlaylists(previous => previous.map(item => item.id === playlistId ? playlist : item));
    const savedOffline = offlinePlaylists.find(item => String(item.id) === String(playlistId));
    const previousSongIds = new Set((currentPlaylist?.songs || []).map(String));
    const addedSongIds = (playlist.songs || []).filter(id => !previousSongIds.has(String(id)));
    if (savedOffline && downloadRules.autoSaveNewTracks && addedSongIds.length) {
      try {
        const availableSongs = new Map(
          [...(savedOffline.songs || []), ...songs].map(song => [String(song.id), song])
        );
        const songsToSave = (playlist.songs || []).map(id => availableSongs.get(String(id)));
        if (songsToSave.some(song => !song)) throw new Error(t('settings.downloads.autoSaveMissingSong'));
        await downloadPlaylist({
          id: playlist.id,
          name: playlist.name,
          type: 'manual',
          coverColor: playlist.coverColor,
          coverUrl: playlist.coverUrl,
          totalDuration: playlist.totalDuration,
        }, songsToSave.map(song => ({ ...song, _fullUrl: resolveMediaUrl(SERVER_URL, song.url) })));
      } catch (error) {
        Alert.alert(t('settings.downloads.autoSaveTitle'), t('settings.downloads.autoSaveError', error.message));
      }
    }
    return playlist;
  };

  const deletePlaylist = async playlistId => {
    const response = await fetch(`${SERVER_URL}/api/playlists/${encodeURIComponent(playlistId)}`, {
      method: 'DELETE', headers: authHeaders(),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'No se pudo borrar la playlist');
    setPlaylists(previous => previous.filter(item => item.id !== playlistId));
  };

  const sharePlaylist = async playlistId => {
    const response = await fetch(`${SERVER_URL}/api/playlists/${encodeURIComponent(playlistId)}/share`, {
      method: 'POST', headers: authHeaders(),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'No se pudo compartir la playlist');
    return result;
  };

  const shareSong = async songId => {
    const response = await fetch(`${SERVER_URL}/api/songs/${encodeURIComponent(songId)}/share`, {
      method: 'POST',
      headers: authHeaders(),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'No se pudo compartir la canción');
    return result;
  };

  const createCollaboratorInvite = async (playlistId, permission) => {
    const response = await fetch(`${SERVER_URL}/api/playlists/${encodeURIComponent(playlistId)}/collaborator-invites`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ permission }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'No se pudo crear el enlace de invitación');
    return result;
  };

  const addPlaylistCollaborator = async (playlistId, username, permission = 'view') => {
    const response = await fetch(`${SERVER_URL}/api/playlists/${encodeURIComponent(playlistId)}/collaborators`, {
      method: 'POST', headers: authHeaders(),
      body: JSON.stringify({ username, permission }),
    });
    const collaborators = await response.json();
    if (!response.ok) throw new Error(collaborators.error || 'No se pudo añadir al colaborador');
    setPlaylists(previous => previous.map(item => item.id === playlistId ? { ...item, collaborators } : item));
    return collaborators;
  };

  const removePlaylistCollaborator = async (playlistId, username) => {
    const response = await fetch(`${SERVER_URL}/api/playlists/${encodeURIComponent(playlistId)}/collaborators/${encodeURIComponent(username)}`, {
      method: 'DELETE', headers: authHeaders(),
    });
    const collaborators = await response.json();
    if (!response.ok) throw new Error(collaborators.error || 'No se pudo quitar al colaborador');
    setPlaylists(previous => previous.map(item => item.id === playlistId ? { ...item, collaborators } : item));
    return collaborators;
  };

  const uploadPlaylistCover = (playlistId, uri) => new Promise((resolve, reject) => {
    const currentPlaylist = playlists.find(item => String(item.id) === String(playlistId));
    const formData = new FormData();
    formData.append('cover', { uri: decodeURIComponent(uri), type: 'image/jpeg', name: 'playlist-cover.jpg' });
    formData.append('revision', currentPlaylist?.revision || '');
    const request = new XMLHttpRequest();
    request.open('POST', `${SERVER_URL}/api/playlists/${encodeURIComponent(playlistId)}/cover`);
    request.setRequestHeader('Authorization', `Bearer ${token}`);
    request.onload = () => {
      let result;
      try { result = JSON.parse(request.responseText); }
      catch { reject(new Error('Respuesta inválida')); return; }
      if (request.status < 200 || request.status >= 300) {
        const error = new Error(result.error || `Error al subir la portada: ${request.status}`);
        error.status = request.status;
        error.code = result.code;
        error.latestPlaylist = result.latestPlaylist;
        reject(error);
        return;
      }
      setPlaylists(previous => previous.map(item => item.id === playlistId
        ? { ...item, coverUrl: result.coverUrl, revision: result.revision || item.revision }
        : item));
      resolve(result);
    };
    request.onerror = () => reject(new Error('Error de red al subir la portada'));
    request.ontimeout = () => reject(new Error('Tiempo agotado al subir la portada'));
    request.timeout = 60000;
    request.send(formData);
  });

  const uploadSong = (uri, filename) => new Promise((resolve, reject) => {
    const ext = filename.split('.').pop().toLowerCase();
    const mimeTypes = { mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', flac: 'audio/flac', ogg: 'audio/ogg' };
    const formData = new FormData();
    formData.append('audio', { uri: decodeURIComponent(uri), type: mimeTypes[ext] || 'audio/mpeg', name: filename });
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${SERVER_URL}/api/upload`);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) { try { const s = JSON.parse(xhr.responseText); setSongs(prev => [...prev, s]); resolve(s); } catch { reject(new Error('Respuesta inválida')); } }
      else reject(new Error('Error: ' + xhr.status));
    };
    xhr.onerror = () => reject(new Error('Error de red'));
    xhr.ontimeout = () => reject(new Error('Timeout'));
    xhr.timeout = 60000; xhr.send(formData);
  });

  const deleteSong = async (songId) => {
    try {
      await fetch(`${SERVER_URL}/api/songs/${songId}`, { method: 'DELETE', headers: authHeaders() });
      setSongs(prev => prev.filter(s => s.id !== songId));
      setFavorites(prev => prev.filter(id => id !== songId));
      if (currentSong?.id === songId) {
        setCurrentSong(null);
        currentSongRef.current = null;
        if (endTimerRef.current) { clearTimeout(endTimerRef.current); endTimerRef.current = null; }
        if (Platform.OS === 'android') {
          await TrackPlayer.reset();
          nativeQueueSessionRef.current = null;
          nativeQueueReadyRef.current = null;
          nativeRepeatModeRef.current = null;
          currentNativeTrackIdRef.current = null;
          queueRef.current = [];
          setQueue([]);
          isPlayingRef.current = false;
          setIsPlaying(false);
          setPosition(0);
          setDuration(0);
          await dismissNotification();
          return;
        }
        if (sound.current) { try { await sound.current.stopAsync(); await sound.current.unloadAsync(); } catch {} sound.current = null; }
        isPlayingRef.current = false;
        setIsPlaying(false);
        await dismissNotification();
      }
    } catch {}
  };

  const updateSong = async (songId, updates) => {
    try {
      const r = await fetch(`${SERVER_URL}/api/songs/${songId}`, { method: 'PUT', headers: authHeaders(), body: JSON.stringify(updates) });
      const u = await r.json(); setSongs(prev => prev.map(s => s.id === songId ? u : s));
      if (currentSong?.id === songId) {
        setCurrentSong(u);
        currentSongRef.current = u;
        await updateNativeMetadata(u);
      }
      return u;
    } catch {}
  };

  const uploadCover = (songId, uri) => new Promise((resolve, reject) => {
    const formData = new FormData();
    formData.append('cover', { uri, type: 'image/jpeg', name: `${songId}.jpg` });
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${SERVER_URL}/api/songs/${songId}/cover`);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const u = JSON.parse(xhr.responseText);
          setSongs(prev => prev.map(s => s.id === songId ? u : s));
          setCurrentSong(prev => {
            if (prev?.id !== songId) return prev;
            return u;
          });
          if (currentSongRef.current?.id === songId) {
            currentSongRef.current = u;
            updateNativeMetadata(u).catch(error => {
              console.error('Could not update playback artwork:', error);
            });
          }
          resolve(u);
        } catch { reject(new Error('Respuesta inválida')); }
      }
      else reject(new Error('Error: ' + xhr.status));
    };
    xhr.onerror = () => reject(new Error('Error de red'));
    xhr.ontimeout = () => reject(new Error('Timeout'));
    xhr.timeout = 30000; xhr.send(formData);
  });

  const syncSongs = async () => {
    try { const r = await fetch(`${SERVER_URL}/api/sync`, { method: 'POST', headers: authHeaders() }); const result = await r.json(); await fetchSongs(); return result; } catch {}
  };

  const getAllSongs = () => {
    const fs = folderPlaylists.flatMap(pl => pl.songs || []);
    const ids = new Set(songs.map(s => s.id));
    return [...songs, ...fs.filter(s => !ids.has(s.id))];
  };

  const getFilteredSongs = () => {
    if (!searchQuery.trim()) return songs;
    const q = searchQuery.toLowerCase();
    return songs.filter(s => s.title.toLowerCase().includes(q) || s.artist.toLowerCase().includes(q) || s.album?.toLowerCase().includes(q));
  };

  return (
    <MusicContext.Provider value={{
      songs, currentSong, isPlaying, isPlaybackPending, remotePlayback, favorites, recentPlays, profile, playlists, token,
      isLooping, isShuffling, toggleShuffle, searchQuery, setSearchQuery, setPosition, currentPlaylist, currentIndex,
      playSong, pauseSong, resumeSong, playNext, playPrevious, seekTo, toggleLoop,
      requestRemotePlaybackControl, transferPlaybackHere,
      isRadioActive, radioLoading, radioError, startRadio, stopRadio,
      extendCurrentFolderPlayback,
      toggleFavorite, createPlaylist, updatePlaylist, deletePlaylist, sharePlaylist, shareSong, createCollaboratorInvite,
      addPlaylistCollaborator, removePlaylistCollaborator, uploadPlaylistCover,
      uploadSong, deleteSong, updateSong, uploadCover, fetchSongs, loadPlaylists, loadRecentPlays, syncSongs,
      loadProfile, uploadProfileAvatar, deleteProfileAvatar,
      getFilteredSongs, getAllSongs, SERVER_URL, onLogout,
      folderPlaylists, fetchFolderPlaylists, fetchFolderPlaylistSongs,
      smartPlaylists, fetchSmartPlaylists, fetchSmartPlaylistSongs,
      saveSmartPlaylist, deleteSmartPlaylist, cacheSmartPlaylistSongs,
      loadCachedSmartPlaylistSongs, clearCachedSmartPlaylistSongs,
      queue, addToQueue, addManyToQueue, removeFromQueue, clearQueue, moveQueueItem, playFromQueue,
      achievements, achievementsLoading, fetchAchievements, claimAchievement,
      achievementToasts, dismissAchievementToast, rateLimitWarning, dismissRateLimitWarning,
    }}>
      {children}
    </MusicContext.Provider>
  );
};