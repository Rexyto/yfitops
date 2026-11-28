import React, { useState, useEffect, useRef, useCallback } from 'react';
import { shallow } from 'zustand/shallow';
import useMusicStore from './store/MusicStore';
import useSettingsStore from './store/SettingsStore';
import { useT } from './i18n';
import { pcVersion, pcChangelog, pcVerify, pcImportSharedPlaylist, pcAcceptCollaboratorInvite, SERVER_URL } from './api';
import LoginScreen from './components/LoginScreen';
import Sidebar from './components/Sidebar';
import HomeView from './components/HomeView';
import SongsView from './components/SongsView';
import FavoritesView from './components/FavoritesView';
import PlaylistsView from './components/PlaylistsView';
import RadioView from './components/RadioView';
import ProfileView from './components/ProfileView';
import SettingsView from './components/SettingsView';
import PlayerBar from './components/PlayerBar';
import NowPlayingPanel from './components/NowPlayingPanel';
import AchievementToast from './components/AchievementToast';
import RateLimitWarningToast from './components/RateLimitWarningToast';
import './spotify.css';

function isNewerVersion(candidate, current) {
  const parse = value => String(value || '').split('.').map(part => Number.parseInt(part, 10));
  const next = parse(candidate);
  const installed = parse(current);
  if (next.length !== 3 || installed.length !== 3 || [...next, ...installed].some(Number.isNaN)) return false;
  for (let index = 0; index < 3; index++) {
    if (next[index] !== installed[index]) return next[index] > installed[index];
  }
  return false;
}

function getSharedLink(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'yfitops:' || !['playlist', 'collaborator'].includes(url.hostname)) return null;
    const token = url.pathname.slice(1);
    return /^[a-f\d]{64}$/i.test(token) ? { type: url.hostname, token } : null;
  } catch {
    return null;
  }
}

function ToolbarIcon({ name }) {
  const paths = {
    menu: <><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>,
    back: <path d="m15 18-6-6 6-6" />,
    forward: <path d="m9 18 6-6-6-6" />,
    home: <><path d="m3 10 9-7 9 7" /><path d="M5 9v11h14V9M9 20v-6h6v6" /></>,
    search: <><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.2 4.2" /></>,
    library: <><path d="M4 5.5h15a1.5 1.5 0 0 1 1.5 1.5v11.5H5.5A1.5 1.5 0 0 1 4 17V5.5Z" /><path d="M4 8.5h16M8 5.5v14" /></>,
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
  const { token, login, currentSong, remotePlayback, username, logout, activeListeners, profile } = useMusicStore(
    state => ({
      token: state.token,
      login: state.login,
      currentSong: state.currentSong,
      remotePlayback: state.remotePlayback,
      username: state.username,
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
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const accountMenuRef = useRef(null);
  const [checking, setChecking] = useState(true);
  const [appVersion, setAppVersion] = useState(null);
  const [serverVersion, setServerVersion] = useState(null);
  const [showUpdatePrompt, setShowUpdatePrompt] = useState(false);
  const [updateRelease, setUpdateRelease] = useState(null);
  const [updateProgress, setUpdateProgress] = useState(null);
  const [updateError, setUpdateError] = useState('');
  const [downloadingUpdate, setDownloadingUpdate] = useState(false);
  const [showChangelog, setShowChangelog] = useState(false);
  const [changelogNotes, setChangelogNotes] = useState('');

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

  const navigateBack = () => {
    if (historyIndex <= 0) return;
    const nextIndex = historyIndex - 1;
    setHistoryIndex(nextIndex);
    setTab(navigationHistory[nextIndex]);
  };

  const navigateForward = () => {
    if (historyIndex >= navigationHistory.length - 1) return;
    const nextIndex = historyIndex + 1;
    setHistoryIndex(nextIndex);
    setTab(navigationHistory[nextIndex]);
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

  useEffect(() => {
    if (!token || !incomingSharedLink) return undefined;
    let active = true;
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
  }, [token, incomingSharedLink, openPlaylist]);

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

  useEffect(() => window.electronAPI?.onUpdateDownloadProgress?.(setUpdateProgress), []);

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
              await useMusicStore.getState().login(cleanSaved, data.username || savedUser || '');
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
      if (localVersion) setAppVersion(localVersion);

      if (!token) return;

      try {
        const server = await pcVersion(token);
        if (!server?.version) return;

        setServerVersion(server.version);
        if (window.electronAPI?.platform === 'win32' && isNewerVersion(server.version, localVersion)) {
          setUpdateRelease(server);
          setShowUpdatePrompt(true);
          return;
        }
        const currentLocalVersion = localVersion || (await window.electronAPI?.getAppVersion().catch(() => null));
        const isFirstRun = !localStorage.getItem('yfitops_first_run');

        if (isFirstRun) {
          localStorage.setItem('yfitops_first_run', '1');
        }

        // ✅ Mostrar changelog solo en primera ejecución si versiones coinciden
        if (isFirstRun && currentLocalVersion && server.version && currentLocalVersion === server.version) {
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
    setUpdateProgress({ received: 0, total: null, percent: 0 });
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
    try {
      await window.electronAPI?.cancelUpdateDownload();
    } finally {
      setDownloadingUpdate(false);
      setUpdateProgress(null);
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

  if (!token) {
    return (
      <div className="desktop-app">
        <TitleBar />
        <div className="login-stage">
          <LoginScreen />
        </div>
      </div>
    );
  }

  const renderView = () => {
    if (tab === 'home')      return <HomeView navigate={navigate} onSelectPlaylist={openPlaylist} />;
    if (tab === 'songs')     return <SongsView search={searchQuery} />;
    if (tab === 'favorites') return <FavoritesView />;
    if (tab === 'playlists') return (
      <PlaylistsView
        initialPlaylist={playlistToOpen}
        onInitialPlaylistOpened={clearPlaylistToOpen}
      />
    );
    if (tab === 'radio') return <RadioView />;
    if (tab === 'profile')   return <ProfileView />;
    if (tab === 'settings')  return <SettingsView appVersion={appVersion} />;
    return null;
  };

  return (
    <div className="desktop-app">
      <TitleBar />
      <AchievementToast />
      <RateLimitWarningToast />
      {!isOnline && <OfflineBanner />}
      <header className="spotify-toolbar">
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
          <button type="button" className="toolbar-library-button" onClick={() => navigate('playlists')} aria-label={t('nav.playlists')} title={t('nav.playlists')}>
            <ToolbarIcon name="library" />
          </button>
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
      </header>
      <div className={`desktop-workspace${currentSong || remotePlayback ? ' has-player' : ''}`}>
        <Sidebar
          tab={tab}
          navigate={navigate}
          onSelectPlaylist={openPlaylist}
          onToggleCollapsed={() => setSidebarCollapsed(value => !value)}
          collapsed={sidebarCollapsed}
        />
        <main className="desktop-main">
          <div className={`desktop-content${currentSong || remotePlayback ? ' has-player' : ''}`}>
            {renderView()}
          </div>
        </main>
        {currentSong && !remotePlayback && <NowPlayingPanel />}
      </div>
      {(currentSong || remotePlayback) && <PlayerBar />}

      {showUpdatePrompt && (
        <div style={styles.modalOverlay}>
          <div style={styles.modalBox}>
            <h2 style={styles.modalTitle}>{t('update.available')}</h2>
            <p style={styles.modalText}>
              {t('update.localVersion')} {appVersion || '—'}<br />
              {t('update.serverVersion')} {serverVersion || '—'}
            </p>
            {downloadingUpdate && (
              <>
                <p style={styles.modalText}>
                  {t('update.downloading', updateProgress?.percent)}
                  {updateProgress?.total ? ` (${(updateProgress.received / 1024 / 1024).toFixed(1)} / ${(updateProgress.total / 1024 / 1024).toFixed(1)} MB)` : ''}
                </p>
                <div style={styles.progressTrack}>
                  <div style={{ ...styles.progressFill, width: `${updateProgress?.percent ?? 4}%` }} />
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
                <button style={styles.secondaryBtn} onClick={() => setShowUpdatePrompt(false)}>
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
  modalActions: { marginTop: 24, display: 'flex', gap: 12, flexWrap: 'wrap' },
  progressTrack: { width: '100%', height: 9, borderRadius: 5, background: 'var(--bg3)', overflow: 'hidden', margin: '0 0 16px' },
  progressFill: { height: '100%', borderRadius: 5, background: 'var(--accent)' },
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