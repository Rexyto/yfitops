import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';
import NetInfo from '@react-native-community/netinfo';
import { Directory, File, Paths } from 'expo-file-system';

const LANG_KEY = 'yfitops_language';
const PROFILE_PIC_KEY = 'yfitops_profile_picture_uri';
const OFFLINE_PLAYLISTS_KEY = 'yfitops_offline_playlists';
const DOWNLOAD_RULES_KEY = 'yfitops_download_rules';
const DEFAULT_DOWNLOAD_RULES = { wifiOnly: false, maxSongsPerPlaylist: 0, autoSaveNewTracks: false };

const downloadsDir = new Directory(Paths.document, 'yfitops-downloads');
let downloadedFilesBySongId = new Map();
let downloadedFilesIndexed = false;

function ensureDownloadsDir() {
  try { if (!downloadsDir.exists) downloadsDir.create(); } catch {}
}

function fmtBytes(bytes) {
  if (!bytes) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

async function readOfflinePlaylists() {
  try {
    const raw = await AsyncStorage.getItem(OFFLINE_PLAYLISTS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch { return []; }
}
async function writeOfflinePlaylists(list) {
  try { await AsyncStorage.setItem(OFFLINE_PLAYLISTS_KEY, JSON.stringify(list)); } catch {}
}

async function readDownloadRules() {
  try {
    const saved = JSON.parse(await AsyncStorage.getItem(DOWNLOAD_RULES_KEY) || 'null');
    const maxSongs = Number(saved?.maxSongsPerPlaylist);
    return {
      wifiOnly: saved?.wifiOnly === true,
      maxSongsPerPlaylist: [0, 50, 100, 250].includes(maxSongs) ? maxSongs : DEFAULT_DOWNLOAD_RULES.maxSongsPerPlaylist,
      autoSaveNewTracks: saved?.autoSaveNewTracks === true,
    };
  } catch {
    return DEFAULT_DOWNLOAD_RULES;
  }
}

function findDownloadedFile(songId) {
  ensureDownloadsDir();
  const id = String(songId);
  if (downloadedFilesIndexed) return downloadedFilesBySongId.get(id) || null;
  try {
    const entries = downloadsDir.list();
    downloadedFilesBySongId = new Map(entries
      .filter(entry => entry.name?.includes('.'))
      .map(entry => [entry.name.slice(0, entry.name.lastIndexOf('.')), entry]));
    downloadedFilesIndexed = true;
    return downloadedFilesBySongId.get(id) || null;
  } catch { return null; }
}

const SettingsContext = createContext(null);

export function SettingsProvider({ children }) {
  const [language, setLanguageState] = useState('es');
  const [profilePicture, setProfilePicture] = useState(null);
  const [isOnline, setIsOnline] = useState(true);
  const [isWifi, setIsWifi] = useState(false);
  const [downloadRules, setDownloadRulesState] = useState(DEFAULT_DOWNLOAD_RULES);
  const [offlinePlaylists, setOfflinePlaylists] = useState([]);
  const [downloadedSongIds, setDownloadedSongIds] = useState([]);
  const [cacheBytes, setCacheBytes] = useState(0);
  const [downloadingIds, setDownloadingIds] = useState([]);
  const [downloadProgress, setDownloadProgress] = useState({});

  const initedRef = useRef(false);

  useEffect(() => {
    if (initedRef.current) return;
    initedRef.current = true;
    (async () => {
      try {
        const savedLang = await AsyncStorage.getItem(LANG_KEY);
        if (savedLang === 'en' || savedLang === 'es') setLanguageState(savedLang);
      } catch {}
      setDownloadRulesState(await readDownloadRules());
      try {
        const savedPic = await AsyncStorage.getItem(PROFILE_PIC_KEY);
        if (savedPic) {
          const f = new File(savedPic);
          if (f.exists) setProfilePicture(savedPic);
          else await AsyncStorage.removeItem(PROFILE_PIC_KEY);
        }
      } catch {}
      await refreshDownloads();
    })();

    const unsubscribeNet = NetInfo.addEventListener(state => {
      setIsOnline(!!(state.isConnected && state.isInternetReachable !== false));
      setIsWifi(state.type === 'wifi');
    });
    NetInfo.fetch().then(state => setIsWifi(state.type === 'wifi')).catch(error => {
      console.warn('No se pudo detectar el tipo de conexión:', error.message);
    });

    return () => unsubscribeNet();
  }, []);

  const setLanguage = async (lang) => {
    setLanguageState(lang);
    try { await AsyncStorage.setItem(LANG_KEY, lang); } catch {}
  };

  const setDownloadRules = async (rules) => {
    const next = {
      wifiOnly: rules?.wifiOnly === true,
      maxSongsPerPlaylist: [0, 50, 100, 250].includes(Number(rules?.maxSongsPerPlaylist))
        ? Number(rules.maxSongsPerPlaylist)
        : DEFAULT_DOWNLOAD_RULES.maxSongsPerPlaylist,
      autoSaveNewTracks: rules?.autoSaveNewTracks === true,
    };
    await AsyncStorage.setItem(DOWNLOAD_RULES_KEY, JSON.stringify(next));
    setDownloadRulesState(next);
  };

  // ── Foto de perfil ────────────────────────────────────────────
  const uploadProfilePicture = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (perm.status !== 'granted') throw new Error('no-permission');
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true, aspect: [1, 1], quality: 0.8,
    });
    if (result.canceled || !result.assets?.[0]) return;

    const picked = result.assets[0];
    const ext = (picked.uri.split('.').pop() || 'jpg').split('?')[0];
    const dest = new File(Paths.document, `profile-picture.${ext}`);
    try {
      // Sustituye cualquier foto anterior
      const existing = await AsyncStorage.getItem(PROFILE_PIC_KEY);
      if (existing) { try { new File(existing).delete(); } catch {} }
      const src = new File(picked.uri);
      if (dest.exists) dest.delete();
      src.copy(dest);
      await AsyncStorage.setItem(PROFILE_PIC_KEY, dest.uri);
      setProfilePicture(dest.uri);
      return dest.uri;
    } catch (e) {
      throw new Error('save-failed');
    }
  };

  const removeProfilePicture = async () => {
    try {
      const existing = await AsyncStorage.getItem(PROFILE_PIC_KEY);
      if (existing) { try { new File(existing).delete(); } catch {} }
      await AsyncStorage.removeItem(PROFILE_PIC_KEY);
    } catch {}
    setProfilePicture(null);
  };

  // ── Descargas offline ────────────────────────────────────────
  const refreshDownloads = async () => {
    ensureDownloadsDir();
    try {
      const list = await readOfflinePlaylists();
      setOfflinePlaylists(list);
      const entries = downloadsDir.list();
      downloadedFilesBySongId = new Map(entries
        .filter(entry => entry.name?.includes('.'))
        .map(entry => [entry.name.slice(0, entry.name.lastIndexOf('.')), entry]));
      downloadedFilesIndexed = true;
      let total = 0;
      const ids = [];
      for (const e of entries) {
        try {
          total += e.size || 0;
          const base = e.name.includes('.') ? e.name.slice(0, e.name.lastIndexOf('.')) : e.name;
          ids.push(base);
        } catch {}
      }
      setDownloadedSongIds(ids);
      setCacheBytes(total);
    } catch {}
  };

  const isPlaylistDownloaded = (playlistId) => offlinePlaylists.some(p => p.id === playlistId);

  const getLocalSongPath = async (songId) => {
    const f = findDownloadedFile(songId);
    return f ? f.uri : null;
  };

  // songsForPlaylist: array de Song completos, cada uno con `_fullUrl` (URL absoluta)
  const downloadPlaylist = async (meta, songsForPlaylist) => {
    const { id } = meta;
    if (downloadingIds.includes(id)) return;
    const network = await NetInfo.fetch();
    const connectedToWifi = network.type === 'wifi' && network.isConnected !== false;
    setIsWifi(connectedToWifi);
    if (downloadRules.wifiOnly && !connectedToWifi) {
      throw new Error('wifi-required');
    }
    const selectedSongs = downloadRules.maxSongsPerPlaylist
      ? songsForPlaylist.slice(0, downloadRules.maxSongsPerPlaylist)
      : songsForPlaylist;
    ensureDownloadsDir();
    setDownloadingIds(prev => [...prev, id]);
    setDownloadProgress(prev => ({ ...prev, [id]: { done: 0, total: selectedSongs.length } }));

    try {
      for (let i = 0; i < selectedSongs.length; i++) {
        const song = selectedSongs[i];
        const already = findDownloadedFile(song.id);
        if (!already) {
          const ext = (song.url?.split('.').pop() || 'mp3').split('?')[0];
          const target = new File(downloadsDir, `${song.id}.${ext}`);
          await File.downloadFileAsync(song._fullUrl, target, { idempotent: true });
        }
        setDownloadProgress(prev => ({ ...prev, [id]: { done: i + 1, total: selectedSongs.length } }));
      }

      const list = await readOfflinePlaylists();
      const next = [
        ...list.filter(p => p.id !== id),
        {
          id: meta.id, name: meta.name, type: meta.type,
          coverColor: meta.coverColor || null, coverUrl: meta.coverUrl || null,
          totalDuration: meta.totalDuration || null,
          songs: selectedSongs.map(s => ({ id: s.id, title: s.title, artist: s.artist, duration: s.duration, coverUrl: s.coverUrl || null })),
          downloadedAt: Date.now(),
        },
      ];
      await writeOfflinePlaylists(next);
    } finally {
      setDownloadingIds(prev => prev.filter(x => x !== id));
      await refreshDownloads();
    }
  };

  const removeOfflinePlaylist = async (playlistId) => {
    const list = await readOfflinePlaylists();
    const target = list.find(p => p.id === playlistId);
    if (target) {
      const others = list.filter(p => p.id !== playlistId);
      const stillUsed = new Set(others.flatMap(p => (p.songs || []).map(s => s.id)));
      for (const song of target.songs || []) {
        if (!stillUsed.has(song.id)) {
          const f = findDownloadedFile(song.id);
          if (f) { try { f.delete(); } catch {} }
        }
      }
      await writeOfflinePlaylists(others);
    }
    await refreshDownloads();
  };

  const clearCache = async () => {
    ensureDownloadsDir();
    try {
      for (const e of downloadsDir.list()) { try { e.delete(); } catch {} }
    } catch {}
    await writeOfflinePlaylists([]);
    await refreshDownloads();
  };

  const cacheSizeLabel = () => fmtBytes(cacheBytes);

  return (
    <SettingsContext.Provider value={{
      language, setLanguage,
      profilePicture, uploadProfilePicture, removeProfilePicture,
      isOnline, isWifi, downloadRules, setDownloadRules,
      offlinePlaylists, downloadedSongIds, cacheBytes, cacheSizeLabel,
      downloadingIds, downloadProgress,
      isPlaylistDownloaded, downloadPlaylist, removeOfflinePlaylist, clearCache,
      refreshDownloads, getLocalSongPath,
    }}>
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings() {
  return useContext(SettingsContext);
}
