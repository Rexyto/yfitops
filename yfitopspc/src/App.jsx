import React, { useState, useEffect, useRef, useCallback } from 'react';
import { shallow } from 'zustand/shallow';
import useMusicStore from './store/MusicStore';
import useSettingsStore from './store/SettingsStore';
import { useT } from './i18n';
import { pcVersion, pcChangelog, pcVerify, pcImportSharedPlaylist, pcAcceptCollaboratorInvite, pcFetchSharedSong, pcFetchWrapped, pcFetchWrappedRelease, SERVER_URL } from './api';
import LoginScreen from './components/LoginScreen';
import Sidebar from './components/Sidebar';
import HomeView from './components/HomeView';
import SongsView from './components/SongsView';
import FavoritesView from './components/FavoritesView';
import PlaylistsView from './components/PlaylistsView';
import RadioView from './components/RadioView';
import WrappedView from './components/WrappedView';
import WrappedVideoModal from './components/WrappedVideoModal';
import ProfileView from './components/ProfileView';
import SettingsView from './components/SettingsView';
import PlayerBar from './components/PlayerBar';
import NowPlayingPanel from './components/NowPlayingPanel';
import AchievementToast from './components/AchievementToast';
import RateLimitWarningToast from './components/RateLimitWarningToast';
import './spotify.css';

function getVersionUpdatePolicy(candidate, current, candidateBuild = 1, currentBuild = 1) {
  const parse = value => {
    const text = String(value || '');
    return /^\d+\.\d+\.\d+$/.test(text) ? text.split('.').map(Number) : null;
  };
  const next = parse(candidate);
  const installed = parse(current);
  if (!next || !installed) return { available: false, forced: false };
  for (let index = 0; index < 3; index++) {
    if (next[index] !== installed[index]) {
      return {
        available: next[index] > installed[index],
        forced: next[index] > installed[index] && (index < 2),
      };
    }
  }
  const nextBuild = Number(candidateBuild);
  const installedBuild = Number(currentBuild);
  return {
    available: Number.isInteger(nextBuild) && Number.isInteger(installedBuild) && nextBuild > installedBuild,
    forced: false,
  };
}

function getUpdateReleaseId(release) {
  return `${release?.version || ''}+${Number(release?.buildNumber) || 1}`;
}

function formatFileSize(bytes) {
  const value = Math.max(0, Number(bytes) || 0);
  if (value >= 1024 ** 3) return `${(value / 1024 ** 3).toFixed(1)} GB`;
  if (value >= 1024 ** 2) return `${(value / 1024 ** 2).toFixed(1)} MB`;
  if (value >= 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${Math.round(value)} B`;
}

function formatDownloadRate(bytesPerSecond) {
  const value = Math.max(0, Number(bytesPerSecond) || 0);
  if (value >= 1024 ** 2) return `${(value / 1024 ** 2).toFixed(1)} MB/s`;
  if (value >= 1024) return `${(value / 1024).toFixed(1)} KB/s`;
  return `${Math.round(value)} B/s`;
}

function formatRemainingTime(seconds) {
  const totalSeconds = Math.max(0, Math.ceil(seconds));
  if (totalSeconds < 60) return `${totalSeconds} s`;
  if (totalSeconds < 3600) {
    return `${Math.floor(totalSeconds / 60)} min ${totalSeconds % 60} s`;
  }
  return `${Math.floor(totalSeconds / 3600)} h ${Math.floor((totalSeconds % 3600) / 60)} min`;
}

function getSharedLink(value) {
  try {
    const url = new URL(value);
    let type;
    let token;
    if (url.protocol === 'yfitops:' && ['playlist', 'collaborator', 'song', 'wrapped'].includes(url.hostname)) {
      type = url.hostname;
      token = url.pathname.slice(1);
    } else {
      if (url.origin !== new URL(SERVER_URL).origin) return null;
      const match = url.pathname.match(/^\/share\/(playlist|collaborator|song|wrapped)\/([A-Za-z0-9_-]+)\/?$/i);
      if (!match) return null;
      type = match[1].toLowerCase();
      token = match[2];
    }
    const valid = ['song', 'wrapped'].includes(type)
      ? /^[A-Za-z0-9_-]{43}$/.test(token)
      : /^[a-f\d]{64}$/i.test(token);
    return valid ? { type, token } : null;
  } catch {
    return null;
  }
}

const sharedSongStyles = {
  overlay: {
    position: 'fixed', inset: 0, zIndex: 3000, display: 'grid', placeItems: 'center',
    background: 'rgba(0,0,0,0.72)', padding: 20,
  },
  dialog: {
    width: 'min(100%, 380px)', display: 'flex', flexDirection: 'column', gap: 12,
    padding: 24, borderRadius: 16, border: '1px solid var(--border)',
    background: 'var(--bg2)', color: 'var(--text)',
  },
  title: { margin: 0, fontSize: 20, fontWeight: 800, textAlign: 'center' },
  artist: { margin: '0 0 8px', color: 'var(--text-dim)', textAlign: 'center' },
  action: {
    border: 0, borderRadius: 9, padding: 12, cursor: 'pointer',
    color: '#06120a', background: '#1ed760', fontWeight: 800,
  },
  cancel: {
    border: '1px solid var(--border)', borderRadius: 9, padding: 11,
    cursor: 'pointer', color: 'var(--text)', background: 'var(--bg3)',
  },
};

function ToolbarIcon({ name }) {
  const paths = {
    menu: <><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>,
    back: <path d="m15 18-6-6 6-6" />,
    forward: <path d="m9 18 6-6-6-6" />,
    home: <><path d="m3 10 9-7 9 7" /><path d="M5 9v11h14V9M9 20v-6h6v6" /></>,
    search: <><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.2 4.2" /></>,
    headphones: <><path d="M3 13v-1a9 9 0 0 1 18 0v1" /><path d="M3 13h4v7H5a2 2 0 0 1-2-2v-5Zm18 0h-4v7h2a2 2 0 0 0 2-2v-5Z" /></>,
    profile: <><circle cx="12" cy="8" r="3.5" /><path d="M4.5 20a7.5 7.5 0 0 1 15 0" /></>,
  };
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[name]}
    </svg>
  );
}

// Barra de título custom (frameless window)
function TitleBar() {
  const t = useT();
  return (
    <div style={titleStyles.bar}>
      {/* Región draggable — ocupa todo el espacio */}
      <div style={titleStyles.drag}>
        <span className="titlebar-brand">YFITOPS</span>
      </div>
      {/* Botones de ventana */}
      <div style={titleStyles.controls}>
        <button style={titleStyles.btn} onClick={() => window.electronAPI?.minimize()} title={t('title.minimize')}>─</button>
        <button style={titleStyles.btn} onClick={() => window.electronAPI?.maximize()} title={t('title.maximize')}>□</button>
        <button style={{ ...titleStyles.btn, ...titleStyles.closeBtn }} onClick={() => window.electronAPI?.close()} title={t('title.close')}>✕</button>
      </div>
    </div>
  );
}

const titleStyles = {
  bar: {
    height: 32, background: 'var(--bg0)',
    display: 'flex', alignItems: 'center',
    borderBottom: '1px solid var(--border)',
    flexShrink: 0,
    // Sin -webkit-app-region aquí — lo ponemos solo en el área de drag
  },
  drag: {
    flex: 1, height: '100%',
    WebkitAppRegion: 'drag',   // ← solo esta zona arrastra la ventana
  },
  controls: {
    display: 'flex', alignItems: 'center',
    WebkitAppRegion: 'no-drag', // ← botones NO arrastran
  },
  btn: {
    width: 46, height: 32,
    background: 'none', border: 'none',
    color: 'var(--text-muted)', fontSize: 14,
    cursor: 'pointer', display: 'flex',
    alignItems: 'center', justifyContent: 'center',
    transition: 'background 0.1s',
  },
  closeBtn: { color: 'var(--text)' },
};

// Aviso de "sin conexión" — aparece y desaparece solo, sin recargar nada
function OfflineBanner() {
  const t = useT();
  return (
    <div style={styles.offlineBanner}>
      {t('offline.banner')}
    </div>
  );
}

export default function App() {
  // Selector con comparación superficial para evitar renders por cambios
  // de progreso del reproductor que esta vista no necesita.
  const { token, login, currentSong, remotePlayback, username, role, logout, activeListeners, profile } = useMusicStore(
    state => ({
      token: state.token,
      login: state.login,
      currentSong: state.currentSong,
      remotePlayback: state.remotePlayback,
      username: state.username,
      role: state.role,
      logout: state.logout,
      activeListeners: state.activeListeners,
      profile: state.profile,
    }),
    shallow
  );
  const { isOnline, profilePicture } = useSettingsStore(
    state => ({ isOnline: state.isOnline, profilePicture: state.profilePicture }),
    shallow
  );
  const accountAvatarUrl = profile?.avatarUrl
    ? `${SERVER_URL}${profile.avatarUrl}`
    : profilePicture;
  const t = useT();
  const [tab, setTab] = useState('home');
  const [navigationHistory, setNavigationHistory] = useState(['home']);
  const [historyIndex, setHistoryIndex] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [playlistToOpen, setPlaylistToOpen] = useState(null);
  const [incomingSharedLink, setIncomingSharedLink] = useState(null);
  const [incomingSharedSong, setIncomingSharedSong] = useState(null);
  const [incomingSharedWrappedToken, setIncomingSharedWrappedToken] = useState(null);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const accountMenuRef = useRef(null);
  const [checking, setChecking] = useState(true);
  const [appVersion, setAppVersion] = useState(null);
  const [appBuild, setAppBuild] = useState(1);
  const [serverVersion, setServerVersion] = useState(null);
  const [showUpdatePrompt, setShowUpdatePrompt] = useState(false);
  const [updateRelease, setUpdateRelease] = useState(null);
  const [updateForced, setUpdateForced] = useState(false);
  const [updateProgress, setUpdateProgress] = useState(null);
  const updateProgressSampleRef = useRef(null);
  const [updateError, setUpdateError] = useState('');
  const [downloadingUpdate, setDownloadingUpdate] = useState(false);
  const [showChangelog, setShowChangelog] = useState(false);
  const [changelogNotes, setChangelogNotes] = useState('');
  const [maintenanceStatus, setMaintenanceStatus] = useState(null);
  const [wrappedAvailable, setWrappedAvailable] = useState(false);
  const [showWrappedAnnouncement, setShowWrappedAnnouncement] = useState(false);
  const [showWrappedVideo, setShowWrappedVideo] = useState(false);
  const [wrappedAnnouncementSeenKey, setWrappedAnnouncementSeenKey] = useState(null);
  const wrappedYear = new Date().getUTCFullYear();

  const navigate = useCallback((nextTab, { preserveSearch = false } = {}) => {
    if (nextTab !== tab) {
      const nextHistory = [...navigationHistory.slice(0, historyIndex + 1), nextTab];
      setNavigationHistory(nextHistory);
      setHistoryIndex(nextHistory.length - 1);
    }
    setTab(nextTab);
    if (nextTab !== 'songs' && !preserveSearch) setSearchQuery('');
    setAccountMenuOpen(false);
  }, [tab, navigationHistory, historyIndex]);

  const navigateBack = useCallback(() => {
    if (historyIndex <= 0) return;
    const nextIndex = historyIndex - 1;
    setHistoryIndex(nextIndex);
    setTab(navigationHistory[nextIndex]);
  }, [historyIndex, navigationHistory]);

  const navigateForward = () => {
    if (historyIndex >= navigationHistory.length - 1) return;
    const nextIndex = historyIndex + 1;
    setHistoryIndex(nextIndex);
    setTab(navigationHistory[nextIndex]);
  };

  useEffect(() => {
    if (tab !== 'wrapped' || showWrappedVideo) return undefined;
    const handleKeyDown = event => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      if (historyIndex > 0) navigateBack();
      else navigate('home');
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [tab, showWrappedVideo, historyIndex, navigateBack, navigate]);

  useEffect(() => {
    if (!token || !username) {
      setWrappedAvailable(false);
      setShowWrappedAnnouncement(false);
      setShowWrappedVideo(false);
      setWrappedAnnouncementSeenKey(null);
      return undefined;
    }

    let active = true;
    const seenKey = `yfitops_wrapped_seen_pc_${username}_${wrappedYear}`;
    (async () => {
      const release = await pcFetchWrappedRelease(token, wrappedYear);
      if (!active) return;
      if (!release.available) {
        setWrappedAvailable(false);
        setShowWrappedAnnouncement(false);
        setWrappedAnnouncementSeenKey(null);
        return;
      }

      await pcFetchWrapped(token, wrappedYear);
      if (!active) return;
      const releaseVersion = release.releaseAt || release.expiresAt || 'available';
      const seenKey = `yfitops_wrapped_seen_pc_${username}_${wrappedYear}_${releaseVersion}`;
      setWrappedAvailable(true);
      setWrappedAnnouncementSeenKey(seenKey);
      setShowWrappedAnnouncement(localStorage.getItem(seenKey) !== '1');
    })().catch(error => {
      if (active) console.warn('[WRAPPED] No se pudo comprobar la disponibilidad:', error);
    });

    return () => { active = false; };
  }, [token, username, wrappedYear]);

  const dismissWrappedAnnouncement = () => {
    setShowWrappedAnnouncement(false);
    if (!wrappedAnnouncementSeenKey) return;
    try {
      localStorage.setItem(wrappedAnnouncementSeenKey, '1');
    } catch (error) {
      console.warn('[WRAPPED] No se pudo guardar que el anuncio ya se vio:', error);
    }
  };

  const openPlaylist = useCallback((playlist, type) => {
    setPlaylistToOpen({ playlist, type });
    navigate('playlists');
  }, [navigate]);
  const clearPlaylistToOpen = useCallback(() => setPlaylistToOpen(null), []);

  useEffect(() => window.electronAPI?.onDeepLink?.(url => {
    const sharedLink = getSharedLink(url);
    if (sharedLink) setIncomingSharedLink(sharedLink);
  }), []);

  useEffect(() => window.electronAPI?.onGlobalPlaybackShortcut?.(action => {
    const music = useMusicStore.getState();
    if (action === 'playPause') {
      if (music.isPlaying) music.pauseSong();
      else music.resumeSong();
    } else if (action === 'next') {
      music.playNext();
    } else if (action === 'previous') {
      music.playPrevious();
    } else if (action === 'volumeUp') {
      music.setVolume(Math.min(1, music.volume + 0.05));
    } else if (action === 'volumeDown') {
      music.setVolume(Math.max(0, music.volume - 0.05));
    }
  }), []);

  useEffect(() => {
    if (!token || !incomingSharedLink) return undefined;
    let active = true;
    if (incomingSharedLink.type === 'wrapped') {
      setIncomingSharedWrappedToken(incomingSharedLink.token);
      navigate('wrapped');
      setIncomingSharedLink(null);
      return () => { active = false; };
    }
    if (incomingSharedLink.type === 'song') {
      pcFetchSharedSong(incomingSharedLink.token)
        .then(song => {
          if (!active) return;
          setIncomingSharedSong(song);
          setIncomingSharedLink(null);
        })
        .catch(error => {
          if (!active) return;
          window.alert(error.message || 'No se pudo abrir la canción compartida');
          setIncomingSharedLink(null);
        });
      return () => { active = false; };
    }
    const accept = incomingSharedLink.type === 'collaborator'
      ? pcAcceptCollaboratorInvite(token, incomingSharedLink.token).then(playlist => ({ playlist, created: false }))
      : pcImportSharedPlaylist(token, incomingSharedLink.token);
    accept
      .then(async result => {
        if (!active) return;
        await useMusicStore.getState().fetchAll(token);
        if (!active) return;
        openPlaylist(result.playlist, 'manual');
        setIncomingSharedLink(null);
      })
      .catch(error => {
        if (!active) return;
        window.alert(error.message || 'No se pudo abrir la playlist compartida');
        setIncomingSharedLink(null);
      });
    return () => { active = false; };
  }, [token, incomingSharedLink, openPlaylist, navigate]);

  useEffect(() => {
    if (!accountMenuOpen) return undefined;
    const closeOnOutsideClick = event => {
      if (!accountMenuRef.current?.contains(event.target)) setAccountMenuOpen(false);
    };
    document.addEventListener('pointerdown', closeOnOutsideClick);
    return () => document.removeEventListener('pointerdown', closeOnOutsideClick);
  }, [accountMenuOpen]);

  // Inicializar ajustes (tema, foto de perfil, descargas, conectividad)
  useEffect(() => {
    useSettingsStore.getState().init();
  }, []);

  useEffect(() => {
    let active = true;
    const loadMaintenanceStatus = async () => {
      try {
        const response = await fetch(`${SERVER_URL}/web/maintenance/status`, { cache: 'no-store' });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const status = await response.json();
        if (active) setMaintenanceStatus(status);
      } catch (error) {
        console.error('No se pudo consultar el estado de mantenimiento:', error);
      }
    };
    void loadMaintenanceStatus();
    const timer = window.setInterval(() => { void loadMaintenanceStatus(); }, 30000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  const handleUpdateDownloadProgress = useCallback(progress => {
    const now = Date.now();
    const previous = updateProgressSampleRef.current;
    let bytesPerSecond = previous?.bytesPerSecond || 0;
    if (previous && now > previous.timestamp && progress.received > previous.received) {
      const sampleRate = (progress.received - previous.received) * 1000 / (now - previous.timestamp);
      bytesPerSecond = bytesPerSecond > 0
        ? bytesPerSecond * 0.7 + sampleRate * 0.3
        : sampleRate;
    }

    updateProgressSampleRef.current = { received: progress.received, timestamp: now, bytesPerSecond };
    const remainingSeconds = progress.total && bytesPerSecond > 0
      ? Math.max(0, (progress.total - progress.received) / bytesPerSecond)
      : null;
    setUpdateProgress({ ...progress, bytesPerSecond, remainingSeconds });
  }, []);

  useEffect(() => window.electronAPI?.onUpdateDownloadProgress?.(handleUpdateDownloadProgress), [handleUpdateDownloadProgress]);

  // Al arrancar: recuperar sesión guardada en disco
  useEffect(() => {
    (async () => {
      try {
        const { token: saved, username: savedUser } = await window.electronAPI?.getSession() || {};
        const cleanSaved = typeof saved === 'string' ? saved.trim() : '';
        if (cleanSaved) {
          // Verificar que el token siga siendo válido con la API PC.
          try {
            const data = await pcVerify(cleanSaved);
            if (data?.valid) {
              await useMusicStore.getState().login(cleanSaved, data.username || savedUser || '', data.role);
            } else {
              await window.electronAPI?.clearSession();
            }
          } catch {
            await window.electronAPI?.clearSession();
          }
        }
      } catch {
        // Sin conexión: intentar entrar igual con lo que hay guardado
        const { token: saved, username: savedUser } = await window.electronAPI?.getSession().catch(() => ({})) || {};
        const cleanSaved = typeof saved === 'string' ? saved.trim() : '';
        if (cleanSaved) await useMusicStore.getState().login(cleanSaved, savedUser || '');
      } finally {
        setChecking(false);
      }
    })();
  }, []);

  useEffect(() => {
    async function checkAppVersion() {
      const localVersion = await window.electronAPI?.getAppVersion().catch(() => null);
      const localBuild = await window.electronAPI?.getAppBuildNumber?.().catch(() => 1) || 1;
      if (localVersion) setAppVersion(localVersion);
      setAppBuild(localBuild);

      if (!token) return;

      try {
        const server = await pcVersion(token, localBuild);
        if (!server?.version) return;

        setServerVersion(server.version);
        const updatePolicy = getVersionUpdatePolicy(server.version, localVersion, server.buildNumber, localBuild);
        if (window.electronAPI?.platform === 'win32' && updatePolicy.available) {
          setUpdateRelease(server);
          setUpdateForced(updatePolicy.forced);
          const releaseId = getUpdateReleaseId(server);
          const dismissedVersion = localStorage.getItem(`yfitops_skipped_update_pc_${releaseId}`);
          setShowUpdatePrompt(updatePolicy.forced || dismissedVersion !== releaseId);
          return;
        }
        const currentLocalVersion = localVersion || (await window.electronAPI?.getAppVersion().catch(() => null));
        const isFirstRun = !localStorage.getItem('yfitops_first_run');

        if (isFirstRun) {
          localStorage.setItem('yfitops_first_run', '1');
        }

        // ✅ Mostrar changelog solo en primera ejecución si versiones coinciden
        if (isFirstRun && currentLocalVersion && server.version && currentLocalVersion === server.version && localBuild === (server.buildNumber || 1)) {
          const changelog = await pcChangelog(token);
          if (changelog?.notes) {
            setChangelogNotes(changelog.notes);
            setShowChangelog(true);
          }
        }
      } catch {
        // No interrumpimos el arranque si falla la comprobación de versión.
      }
    }

    checkAppVersion();
  }, [token]);

  const startUpdate = async () => {
    setUpdateError('');
    updateProgressSampleRef.current = { received: 0, timestamp: Date.now(), bytesPerSecond: 0 };
    setUpdateProgress({ received: 0, total: null, percent: 0, bytesPerSecond: 0, remainingSeconds: null });
    setDownloadingUpdate(true);
    try {
      if (!updateRelease?.exeUrl || !updateRelease?.exeSha256) {
        throw new Error(t('update.error'));
      }
      await window.electronAPI.downloadInstallUpdate(updateRelease.exeUrl, updateRelease.exeSha256);
    } catch (error) {
      setUpdateError(error.message || t('update.error'));
      setDownloadingUpdate(false);
    }
  };

  const cancelUpdate = async () => {
    if (!updateForced && updateRelease?.version) {
      const releaseId = getUpdateReleaseId(updateRelease);
      localStorage.setItem(`yfitops_skipped_update_pc_${releaseId}`, releaseId);
    }
    try {
      await window.electronAPI?.cancelUpdateDownload();
    } finally {
      setDownloadingUpdate(false);
      setUpdateProgress(null);
      updateProgressSampleRef.current = null;
      if (!updateForced) setShowUpdatePrompt(false);
    }
  };

  if (checking) {
    return (
      <div className="desktop-app">
        <TitleBar />
        <div className="startup-loading">
          <span style={{ color: 'var(--text-dim)', fontSize: 14 }}>{t('app.loading')}</span>
        </div>
      </div>
    );
  }

  const scheduledMaintenanceDate = maintenanceStatus?.scheduledAt
    ? new Date(maintenanceStatus.scheduledAt)
    : null;
  const showScheduledMaintenance = !maintenanceStatus?.active
    && scheduledMaintenanceDate
    && !Number.isNaN(scheduledMaintenanceDate.getTime())
    && scheduledMaintenanceDate.getTime() > Date.now();

  if (maintenanceStatus?.active && role !== 'superadmin') {
    return (
      <div className="desktop-app">
        <TitleBar />
        <main className="service-blocked-screen" role="status">
          <h1>{t('maintenance.active')}</h1>
          {maintenanceStatus.reason && <p>{maintenanceStatus.reason}</p>}
        </main>
      </div>
    );
  }

  if (!token) {
    return (
      <div className="desktop-app">
        <TitleBar />
        {maintenanceStatus?.active && <div className="maintenance-announcement" role="status">
          <strong>{t('maintenance.active')}</strong>
          {maintenanceStatus.reason && <span>{maintenanceStatus.reason}</span>}
        </div>}
        {showScheduledMaintenance && <div className="maintenance-announcement" role="status">
          <strong>{t('maintenance.scheduled', scheduledMaintenanceDate.toLocaleString())}</strong>
          {maintenanceStatus.reason && <span>{maintenanceStatus.reason}</span>}
        </div>}
        <div className="login-stage">
          <LoginScreen />
        </div>
      </div>
    );
  }

  const updatePercent = Number.isFinite(updateProgress?.percent)
    ? Math.max(0, Math.min(100, updateProgress.percent))
    : null;

  const renderView = () => {
    if (tab === 'home')      return <HomeView onSelectPlaylist={openPlaylist} />;
    if (tab === 'songs')     return <SongsView search={searchQuery} />;
    if (tab === 'favorites') return <FavoritesView />;
    if (tab === 'playlists') return (
      <PlaylistsView
        initialPlaylist={playlistToOpen}
        onInitialPlaylistOpened={clearPlaylistToOpen}
        onExit={() => navigate('home')}
      />
    );
    if (tab === 'radio') return <RadioView />;
    if (tab === 'wrapped') return <WrappedView sharedToken={incomingSharedWrappedToken} fullscreen />;
    if (tab === 'profile')   return <ProfileView />;
    if (tab === 'settings') {
      return (
        <SettingsView
          appVersion={appVersion}
          appBuild={appBuild}
          updateRelease={updateRelease}
          updateForced={updateForced}
          onShowUpdate={() => setShowUpdatePrompt(true)}
          wrappedAvailable={wrappedAvailable}
          onOpenWrapped={() => setShowWrappedVideo(true)}
        />
      );
    }
    return null;
  };

  return (
    <div className={`desktop-app${tab === 'wrapped' ? ' wrapped-focus' : ''}`}>
      <TitleBar />
      {tab !== 'wrapped' && <AchievementToast />}
      {tab !== 'wrapped' && <RateLimitWarningToast />}
      {tab !== 'wrapped' && maintenanceStatus?.active && role === 'superadmin' && <div className="maintenance-announcement" role="status">
        <strong>{t('maintenance.active')}</strong>
        {maintenanceStatus.reason && <span>{maintenanceStatus.reason}</span>}
      </div>}
      {tab !== 'wrapped' && showScheduledMaintenance && <div className="maintenance-announcement" role="status">
        <strong>{t('maintenance.scheduled', scheduledMaintenanceDate.toLocaleString())}</strong>
        {maintenanceStatus.reason && <span>{maintenanceStatus.reason}</span>}
      </div>}
      {incomingSharedSong && (
        <div style={sharedSongStyles.overlay} role="dialog" aria-modal="true" aria-labelledby="shared-song-title">
          <section style={sharedSongStyles.dialog}>
            <h2 id="shared-song-title" style={sharedSongStyles.title}>{incomingSharedSong.title}</h2>
            <p style={sharedSongStyles.artist}>{incomingSharedSong.artist}</p>
            <button type="button" style={sharedSongStyles.action} onClick={() => {
              const music = useMusicStore.getState();
              if (music.favorites.some(id => String(id) === String(incomingSharedSong.id))) {
                window.alert('Esta canción ya está en tus favoritos.');
              } else {
                music.toggleFavorite(incomingSharedSong.id)
                  .then(() => window.alert('Canción añadida a tus favoritos.'))
                  .catch(error => window.alert(error.message || 'No se pudo guardar la canción.'));
              }
              setIncomingSharedSong(null);
            }}>Añadir a favoritos</button>
            <button type="button" style={sharedSongStyles.action} onClick={() => {
              useMusicStore.getState().playSong(incomingSharedSong, [incomingSharedSong]);
              setIncomingSharedSong(null);
            }}>Reproducir ahora</button>
            <button type="button" style={sharedSongStyles.cancel} onClick={() => setIncomingSharedSong(null)}>Cancelar</button>
          </section>
        </div>
      )}
      {!isOnline && tab !== 'wrapped' && <OfflineBanner />}
      {tab !== 'wrapped' && <header className="spotify-toolbar">
        <div className="toolbar-leading">
          <button type="button" className="toolbar-icon-button toolbar-menu-button" onClick={() => setSidebarCollapsed(value => !value)} aria-label={t('navigation.toggleSidebar')} title={t('navigation.toggleSidebar')}>
            <ToolbarIcon name="menu" />
          </button>
          <div className="toolbar-history">
            <button type="button" className="toolbar-icon-button" onClick={navigateBack} disabled={historyIndex === 0} aria-label={t('navigation.back')} title={t('navigation.back')}>
              <ToolbarIcon name="back" />
            </button>
            <button type="button" className="toolbar-icon-button" onClick={navigateForward} disabled={historyIndex >= navigationHistory.length - 1} aria-label={t('navigation.forward')} title={t('navigation.forward')}>
              <ToolbarIcon name="forward" />
            </button>
          </div>
        </div>

        <div className="toolbar-center">
          <button type="button" className={`toolbar-home-button${tab === 'home' ? ' active' : ''}`} onClick={() => navigate('home')} aria-label={t('home.title')} title={t('home.title')}>
            <ToolbarIcon name="home" />
          </button>
          <label className="global-search">
            <ToolbarIcon name="search" />
            <input
              value={searchQuery}
              onFocus={() => navigate('songs', { preserveSearch: true })}
              onChange={event => {
                const value = event.target.value;
                setSearchQuery(value);
                if (tab !== 'songs') navigate('songs', { preserveSearch: true });
              }}
              placeholder={t('globalSearch.placeholder')}
              aria-label={t('globalSearch.placeholder')}
            />
            {searchQuery && (
              <button type="button" onClick={() => setSearchQuery('')} aria-label={t('globalSearch.clear')}>×</button>
            )}
          </label>
        </div>

        <div className="toolbar-trailing">
          {activeListeners > 0 && (
            <span className="toolbar-listeners" title={t('sidebar.listening', activeListeners)}>
              <ToolbarIcon name="headphones" /><span>{activeListeners}</span>
            </span>
          )}
          <div className="account-menu-wrap" ref={accountMenuRef}>
            <button
              type="button"
              className="toolbar-account-button"
              onClick={() => setAccountMenuOpen(value => !value)}
              aria-label={t('account.openMenu')}
              aria-expanded={accountMenuOpen}
              title={username || t('nav.profile')}
            >
              {accountAvatarUrl
                ? <img src={accountAvatarUrl} alt="" />
                : <span>{username?.[0]?.toUpperCase() || <ToolbarIcon name="profile" />}</span>
              }
            </button>
            {accountMenuOpen && (
              <div className="account-menu" role="menu">
                <div className="account-menu-heading">
                  <strong>{username || t('nav.profile')}</strong>
                  <small>YFitops</small>
                </div>
                <button type="button" role="menuitem" onClick={() => navigate('profile')}>{t('nav.profile')}</button>
                <button type="button" role="menuitem" onClick={() => navigate('settings')}>{t('nav.settings')}</button>
                <div className="account-menu-divider" />
                <button type="button" role="menuitem" onClick={logout}>{t('sidebar.logout')}</button>
              </div>
            )}
          </div>
        </div>
      </header>}
      <div className={`desktop-workspace${tab !== 'wrapped' && (currentSong || remotePlayback) ? ' has-player' : ''}`}>
        {tab !== 'wrapped' && <Sidebar
          tab={tab}
          navigate={navigate}
          onSelectPlaylist={openPlaylist}
          onToggleCollapsed={() => setSidebarCollapsed(value => !value)}
          collapsed={sidebarCollapsed}
        />}
        <main className={`desktop-main${tab === 'wrapped' ? ' wrapped-focus' : ''}`}>
          <div className={`desktop-content${tab !== 'wrapped' && (currentSong || remotePlayback) ? ' has-player' : ''}`}>
            {renderView()}
          </div>
        </main>
        {tab !== 'wrapped' && currentSong && !remotePlayback && <NowPlayingPanel />}
      </div>
      {tab !== 'wrapped' && (currentSong || remotePlayback) && <PlayerBar />}

      {showWrappedAnnouncement && (
        <div style={wrappedAnnouncementStyles.overlay} role="dialog" aria-modal="true" aria-labelledby="wrapped-announcement-title">
          <section style={wrappedAnnouncementStyles.dialog}>
            <span style={wrappedAnnouncementStyles.eyebrow}>YFITOPS · {wrappedYear}</span>
            <h2 id="wrapped-announcement-title" style={wrappedAnnouncementStyles.title}>{t('wrapped.announcement.title')}</h2>
            <p style={wrappedAnnouncementStyles.body}>{t('wrapped.announcement.message')}</p>
            <div style={wrappedAnnouncementStyles.actions}>
              <button type="button" style={wrappedAnnouncementStyles.primary} onClick={() => {
                dismissWrappedAnnouncement();
                setShowWrappedVideo(true);
              }}>{t('wrapped.announcement.view')}</button>
              <button type="button" style={wrappedAnnouncementStyles.secondary} onClick={dismissWrappedAnnouncement}>
                {t('wrapped.announcement.cancel')}
              </button>
            </div>
          </section>
        </div>
      )}
      <WrappedVideoModal
        open={showWrappedVideo}
        onClose={() => setShowWrappedVideo(false)}
        onOpenSummary={() => {
          setShowWrappedVideo(false);
          setIncomingSharedWrappedToken(null);
          navigate('wrapped');
        }}
        token={token}
        year={wrappedYear}
      />

      {showUpdatePrompt && (
        <div style={styles.modalOverlay}>
          <div style={styles.modalBox}>
            <h2 style={styles.modalTitle}>{t('update.available')}</h2>
            <p style={styles.modalText}>
              {t('update.localVersion')} {appVersion || '—'} (build {appBuild})<br />
              {t('update.serverVersion')} {updateRelease?.version || serverVersion || '—'}
              {updateRelease?.buildNumber ? ` (build ${updateRelease.buildNumber})` : ''}
            </p>
            {downloadingUpdate && (
              <>
                <p style={styles.modalText}>
                  {t('update.downloading', updateProgress?.percent)}
                  {updateProgress?.total
                    ? ` (${formatFileSize(updateProgress.received)} / ${formatFileSize(updateProgress.total)})`
                    : ` (${formatFileSize(updateProgress?.received)})`}
                </p>
                <p style={styles.updateStats}>
                  {t('update.speed', updateProgress?.bytesPerSecond > 0
                    ? formatDownloadRate(updateProgress.bytesPerSecond)
                    : t('update.calculating'))}
                  {' · '}
                  {t('update.remaining', updateProgress?.remainingSeconds != null
                    ? formatRemainingTime(updateProgress.remainingSeconds)
                    : t('update.calculating'))}
                </p>
                <div
                  style={styles.progressTrack}
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={updatePercent == null ? undefined : updatePercent}
                  aria-valuetext={updatePercent == null ? t('update.calculating') : `${updatePercent}%`}
                >
                  <div
                    className={updatePercent == null ? 'update-progress-indeterminate' : undefined}
                    style={{
                      ...styles.progressFill,
                      width: updatePercent == null ? '35%' : '100%',
                      transform: updatePercent == null ? undefined : `scaleX(${updatePercent / 100})`,
                    }}
                  />
                </div>
              </>
            )}
            {updateError && <p style={styles.updateError}>{updateError}</p>}
            <div style={styles.modalActions}>
              {!downloadingUpdate && (
                <button style={styles.primaryBtn} onClick={startUpdate}>
                  {t('update.download')}
                </button>
              )}
              {downloadingUpdate ? (
                <button style={styles.secondaryBtn} onClick={cancelUpdate}>{t('update.cancelDownload')}</button>
              ) : (
                !updateForced && <button
                  style={styles.secondaryBtn}
                  onClick={() => {
                    if (updateRelease?.version) {
                      const releaseId = getUpdateReleaseId(updateRelease);
                      localStorage.setItem(`yfitops_skipped_update_pc_${releaseId}`, releaseId);
                    }
                    setShowUpdatePrompt(false);
                  }}
                >
                  {t('update.continueAnyway')}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {showChangelog && (
        <div style={styles.modalOverlay}>
          <div style={styles.modalBox}>
            <h2 style={styles.modalTitle}>{t('changelog.title', serverVersion || appVersion)}</h2>
            <p style={styles.modalText}>{t('changelog.upToDate')}</p>
            <div style={styles.changelogContent}>
              {changelogNotes.split('\n').map((line, index) => line.trim() ? (
                <p key={index} style={styles.changelogLine}>{line.trim()}</p>
              ) : null)}
            </div>
            <button style={styles.primaryBtn} onClick={() => setShowChangelog(false)}>
              {t('common.close')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

const styles = {
  offlineBanner: {
    flexShrink: 0, padding: '8px 20px',
    background: '#ff555518', borderBottom: '1px solid #ff555540',
    color: '#ff8080', fontSize: 12.5, fontWeight: 700, textAlign: 'center',
  },
  modalOverlay: {
    position: 'fixed', inset: 0, background: 'var(--overlay)',
    display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 999,
  },
  modalBox: {
    width: 520, maxWidth: '90%', background: 'var(--bg2)', border: '1px solid var(--border-strong)', borderRadius: 18,
    padding: 28, boxShadow: '0 24px 60px rgba(0,0,0,0.45)', color: 'var(--text)',
  },
  modalTitle: { margin: 0, fontSize: 22, color: 'var(--text)' },
  modalText: { marginTop: 16, lineHeight: 1.6, color: 'var(--text-secondary)', fontSize: 14 },
  updateStats: { margin: '-8px 0 12px', color: 'var(--text-secondary)', fontSize: 13, fontVariantNumeric: 'tabular-nums' },
  modalActions: { marginTop: 24, display: 'flex', gap: 12, flexWrap: 'wrap' },
  progressTrack: { width: '100%', height: 10, borderRadius: 5, background: 'var(--bg3)', overflow: 'hidden', margin: '0 0 16px' },
  progressFill: { display: 'block', height: '100%', borderRadius: 5, background: '#1ed760', transformOrigin: 'left center', transition: 'transform 120ms linear' },
  updateError: { color: '#ff8080', fontSize: 13, margin: '0 0 12px' },
  primaryBtn: {
    background: '#1ed760', color: '#000', border: 'none', borderRadius: 10,
    padding: '12px 18px', cursor: 'pointer', fontWeight: 700, minWidth: 180,
  },
  secondaryBtn: {
    background: 'var(--bg3)', color: 'var(--text)', border: '1px solid var(--border-strong)', borderRadius: 10,
    padding: '12px 18px', cursor: 'pointer', fontWeight: 700, minWidth: 180,
  },
  changelogContent: {
    marginTop: 18, padding: 16, background: 'var(--bg3)', borderRadius: 12, border: '1px solid var(--border)', maxHeight: 320,
    overflowY: 'auto', whiteSpace: 'pre-wrap', fontSize: 13, color: 'var(--text-secondary)',
  },
  changelogLine: { margin: '8px 0' },
};

const wrappedAnnouncementStyles = {
  overlay: {
    position: 'fixed', inset: 0, zIndex: 2500, display: 'grid', placeItems: 'center',
    padding: 24, background: 'rgba(0,0,0,0.82)', backdropFilter: 'blur(8px)',
  },
  dialog: {
    width: 'min(460px, 100%)', padding: 30, border: '1px solid #375340',
    borderRadius: 20, color: '#f5f5f5', background: 'linear-gradient(145deg, #14221a, #101411)',
    boxShadow: '0 24px 80px rgba(0,0,0,0.55)',
  },
  eyebrow: { color: '#91e6af', fontSize: 11, fontWeight: 800, letterSpacing: 1.5 },
  title: { margin: '12px 0 8px', fontSize: 27, fontWeight: 800 },
  body: { margin: 0, color: '#b8c5bc', fontSize: 14, lineHeight: 1.6 },
  actions: { display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 24 },
  primary: {
    flex: '1 1 160px', border: 0, borderRadius: 10, padding: '12px 16px',
    color: '#061009', background: '#1ed760', fontWeight: 800, cursor: 'pointer',
  },
  secondary: {
    flex: '1 1 120px', border: '1px solid #46574b', borderRadius: 10,
    padding: '12px 16px', color: '#eef3ef', background: '#1a211c', fontWeight: 700, cursor: 'pointer',
  },
};