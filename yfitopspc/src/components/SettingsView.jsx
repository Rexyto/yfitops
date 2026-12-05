import React, { useEffect, useState } from 'react';
import { shallow } from 'zustand/shallow';
import useMusicStore from '../store/MusicStore';
import useSettingsStore, { THEMES } from '../store/SettingsStore';
import { useT } from '../i18n';
import { writeClipboardText } from '../utils/clipboard';

function SpotifyLogo({ size = 20 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="12" fill="#1ED760" />
      <path d="M5.2 8.8c4.4-1.3 9.5-.8 13.5 1.3M6.3 12c3.6-1 7.9-.6 11.1 1.1M7.2 15.1c2.8-.7 5.8-.4 8.2.9" fill="none" stroke="#07110A" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}
import { pcFetchAllFolderPlaylistSongs, PUBLIC_WEB_URL, SERVER_URL } from '../api';

const fmtTotal = (secs) => {
  if (!secs) return null;
  const h = Math.floor(secs / 3600), m = Math.floor((secs % 3600) / 60);
  return h > 0 ? `${h}h ${m}min` : `${m} min`;
};

const SECTION_IDS = ['appearance', 'system', 'downloads', 'storage', 'credits', 'version'];
const PLAYBACK_SHORTCUT_ACTIONS = [
  ['playPause', 'settings.shortcuts.playPause'],
  ['next', 'settings.shortcuts.next'],
  ['previous', 'settings.shortcuts.previous'],
  ['volumeUp', 'settings.shortcuts.volumeUp'],
  ['volumeDown', 'settings.shortcuts.volumeDown'],
];

function displayAccelerator(shortcut) {
  return shortcut
    ? shortcut.replace('CommandOrControl', 'Ctrl/Cmd').replaceAll('+', ' + ')
    : '—';
}

// ── Sección genérica reutilizable ───────────────────────────
const Section = React.forwardRef(function Section({ title, subtitle, children }, ref) {
  return (
    <section ref={ref} style={styles.section}>
      <div style={styles.sectionHead}>
        <h3 style={styles.sectionTitle}>{title}</h3>
        {subtitle && <span style={styles.sectionSubtitle}>{subtitle}</span>}
      </div>
      <div style={styles.sectionBody}>{children}</div>
    </section>
  );
});

// ── Fila de descarga de una playlist ────────────────────────
function DownloadableRow({ playlist, type, allSongs, isOnline, token }) {
  const t = useT();
  const {
    isPlaylistDownloaded, downloadPlaylist, removeOfflinePlaylist,
    downloadingIds, downloadProgress,
  } = useSettingsStore();

  const downloaded = isPlaylistDownloaded(playlist.id);
  const downloading = downloadingIds.includes(playlist.id);
  const progress = downloadProgress[playlist.id];
  const count = type === 'folder' ? (playlist.songCount ?? 0) : (playlist.songs?.length ?? 0);
  const [loadingSongs, setLoadingSongs] = useState(false);
  const [loadError, setLoadError] = useState('');
  const color = playlist.coverColor || '#1ed760';
  const cover = playlist.coverUrl ? `${SERVER_URL}${playlist.coverUrl}` : null;

  const handleDownload = async () => {
    setLoadingSongs(true);
    setLoadError('');
    try {
      const songs = type === 'folder'
        ? await pcFetchAllFolderPlaylistSongs(token, playlist.id)
        : allSongs.filter(song => playlist.songs?.includes(song.id));
      const resolved = songs.map(song => {
        const url = `${SERVER_URL}${song.url}`;
        const markedUrl = url.includes('?') ? `${url}&yfitops_client=pc` : `${url}?yfitops_client=pc`;
        return { ...song, _fullUrl: markedUrl };
      });
      if (resolved.length === 0) return;
      await downloadPlaylist(
        { id: playlist.id, name: playlist.name, type, coverColor: playlist.coverColor, coverUrl: playlist.coverUrl, totalDuration: playlist.totalDuration },
        resolved,
      );
    } catch (error) {
      setLoadError(error.message || t('playlists.loadError'));
    } finally {
      setLoadingSongs(false);
    }
  };

  return (
    <div style={styles.row}>
      <div style={{ ...styles.rowCover, background: cover ? undefined : color + '22', border: `1px solid ${color}33` }}>
        {cover ? <img src={cover} style={styles.rowCoverImg} alt="" /> : <span style={{ fontSize: 18, color }}>🎶</span>}
      </div>
      <div style={styles.rowMeta}>
        <span style={styles.rowName}>{playlist.name}</span>
        <span style={styles.rowSub}>{t('settings.downloads.songCount', count)}</span>
      </div>

      {downloading ? (
        <span style={styles.progressTag}>
          {progress ? t('settings.downloads.downloading', progress.done, progress.total) : t('settings.downloads.downloadingGeneric')}
        </span>
      ) : downloaded ? (
        <div style={styles.rowActions}>
          <span style={styles.downloadedTag}>{t('settings.downloads.downloaded')}</span>
          <button style={styles.dangerBtn} onClick={() => removeOfflinePlaylist(playlist.id)}>
            {t('settings.downloads.remove')}
          </button>
        </div>
      ) : (
        <>
          <button
            type="button"
            style={{ ...styles.downloadBtn, ...(isOnline ? {} : styles.downloadBtnDisabled) }}
            onClick={handleDownload}
            disabled={!isOnline || count === 0 || loadingSongs}
            title={!isOnline ? t('settings.downloads.offlineTooltip') : undefined}
          >
            {loadingSongs ? t('playlists.loading') : t('settings.downloads.download')}
          </button>
          {loadError && <span role="alert" style={styles.rowSub}>{loadError}</span>}
        </>
      )}
    </div>
  );
}

export default function SettingsView({ appVersion, appBuild, updateRelease, updateForced, onShowUpdate, wrappedAvailable = false, onOpenWrapped }) {
  const { playlists, folderPlaylists, songs, token, profile } = useMusicStore(
    state => ({ playlists: state.playlists, folderPlaylists: state.folderPlaylists, songs: state.songs, token: state.token, profile: state.profile }),
    shallow
  );
  const {
    theme, setTheme, language, setLanguage,
    isOnline, cacheBytes, cacheSizeLabel, clearCache, offlinePlaylists,
    launchOnStartup, setLaunchOnStartup, playbackShortcuts,
    playbackShortcutError, setPlaybackShortcuts, downloadRules, setDownloadRules,
    isWifi, offlineDownloadNotice,
  } = useSettingsStore();
  const t = useT();

  const [clearing, setClearing] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [spotifyStatus, setSpotifyStatus] = useState(null);
  const [spotifyPlaylists, setSpotifyPlaylists] = useState([]);
  const [spotifyImportResult, setSpotifyImportResult] = useState(null);
  const [spotifyBusy, setSpotifyBusy] = useState(false);
  const [spotifyError, setSpotifyError] = useState('');
  const [profilePrivacy, setProfilePrivacy] = useState({ bio: '', isPublic: false });
  const [privacyError, setPrivacyError] = useState('');
  const [privacyBusy, setPrivacyBusy] = useState(false);
  const [recordingShortcut, setRecordingShortcut] = useState(null);
  const [shortcutCaptureError, setShortcutCaptureError] = useState('');

  useEffect(() => {
    if (!recordingShortcut) return undefined;
    const handleShortcutKey = event => {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Escape') {
        setRecordingShortcut(null);
        setShortcutCaptureError('');
        return;
      }

      const keyNames = {
        ' ': 'Space',
        ArrowLeft: 'Left',
        ArrowRight: 'Right',
        ArrowUp: 'Up',
        ArrowDown: 'Down',
      };
      const key = keyNames[event.key] || (/^[a-z0-9]$/i.test(event.key) ? event.key.toUpperCase() : null);
      if (!key) return;

      const modifiers = [];
      if (event.ctrlKey || event.metaKey) modifiers.push('CommandOrControl');
      if (event.altKey) modifiers.push('Alt');
      if (event.shiftKey) modifiers.push('Shift');
      if (!modifiers.some(modifier => modifier !== 'Shift')) {
        setShortcutCaptureError('settings.shortcuts.modifierRequired');
        return;
      }

      const next = { ...playbackShortcuts, [recordingShortcut]: [...modifiers, key].join('+') };
      setPlaybackShortcuts(next).catch(() => {});
      setRecordingShortcut(null);
      setShortcutCaptureError('');
    };

    window.addEventListener('keydown', handleShortcutKey, true);
    return () => window.removeEventListener('keydown', handleShortcutKey, true);
  }, [recordingShortcut, playbackShortcuts, setPlaybackShortcuts]);

  const spotifyRequest = async (endpoint, options = {}) => {
    const response = await fetch(`${SERVER_URL}/pc/spotify/${endpoint}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        ...(options.headers || {}),
      },
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'No se pudo completar la operación de Spotify');
    return data;
  };

  useEffect(() => {
    if (!token) return undefined;
    let cancelled = false;
    fetch(`${SERVER_URL}/pc/profile`, { headers: { Authorization: `Bearer ${token}` } })
      .then(async response => {
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || t('settings.privacy.loadError'));
        if (!cancelled) setProfilePrivacy({
          bio: data.bio || '',
          isPublic: Boolean(data.isPublic),
        });
      })
      .catch(error => { if (!cancelled) setPrivacyError(error.message); });
    return () => { cancelled = true; };
  }, [token, t]);

  const saveProfilePrivacy = async () => {
    setPrivacyBusy(true);
    setPrivacyError('');
    try {
      const response = await fetch(`${SERVER_URL}/pc/profile`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(profilePrivacy),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || t('settings.privacy.saveError'));
      setProfilePrivacy(current => ({ ...current, ...data }));
      useMusicStore.setState(state => ({ profile: { ...(state.profile || {}), ...data } }));
    } catch (error) {
      setPrivacyError(error.message || t('settings.privacy.saveError'));
    } finally {
      setPrivacyBusy(false);
    }
  };

  const shareProfile = async () => {
    if (!profile?.username || !profilePrivacy.isPublic) return;
    const url = `${PUBLIC_WEB_URL}/profile/${encodeURIComponent(profile.username)}`;
    try {
      await writeClipboardText(url);
      window.alert(t('settings.privacy.copied', url));
    } catch (error) {
      setPrivacyError(error.message || t('settings.privacy.shareError'));
    }
  };

  const refreshSpotify = async () => {
    const status = await spotifyRequest('status');
    setSpotifyStatus(status);
    setSpotifyPlaylists(status.connected && status.configured ? await spotifyRequest('playlists') : []);
  };

  useEffect(() => {
    if (!token) return;
    refreshSpotify().catch(error => setSpotifyError(error.message));
  }, [token]);

  const connectSpotify = async () => {
    setSpotifyBusy(true);
    setSpotifyError('');
    try {
      const { authorizationUrl } = await spotifyRequest('connect', { method: 'POST', body: '{}' });
      await window.electronAPI?.openExternal(authorizationUrl);
      setSpotifyError('Autoriza YFitops en el navegador; después vuelve aquí y pulsa «Actualizar estado».');
    } catch (error) {
      setSpotifyError(error.message);
    } finally {
      setSpotifyBusy(false);
    }
  };

  const importSpotifyPlaylist = async playlist => {
    setSpotifyBusy(true);
    setSpotifyError('');
    setSpotifyImportResult(null);
    try {
      const result = await spotifyRequest('import', {
        method: 'POST',
        body: JSON.stringify({ playlistId: playlist.id }),
      });
      setSpotifyImportResult(result);
      await useMusicStore.getState().fetchAll(token);
      setSpotifyError(`«${result.playlistName}» importada como playlist privada (${result.importedSongs} canciones).`);
      if (result.truncated) setSpotifyError('La playlist supera el límite de 5.000 canciones; se importó solo la primera parte.');
    } catch (error) {
      setSpotifyError(error.message);
    } finally {
      setSpotifyBusy(false);
    }
  };

  const disconnectSpotify = async () => {
    if (!window.confirm('¿Desvincular Spotify? Las playlists ya importadas se conservarán.')) return;
    setSpotifyBusy(true);
    try {
      await spotifyRequest('disconnect', { method: 'DELETE' });
      setSpotifyStatus(current => ({ ...current, connected: false, spotifyDisplayName: null }));
      setSpotifyPlaylists([]);
      setSpotifyError('Spotify desvinculado. Las playlists de YFitops se conservaron.');
    } catch (error) {
      setSpotifyError(error.message);
    } finally {
      setSpotifyBusy(false);
    }
  };

  const contactMissingSpotifySongs = async () => {
    if (!spotifyImportResult?.missingSongs?.length) return;
    const missingLines = spotifyImportResult.missingSongs
      .map(song => `* ${song.title}${song.artist ? ` — ${song.artist}` : ''}`)
      .join('\n');
    const body = `Hola!\n\nNo pudimos encontrar estas canciones:\n${missingLines}\n\n¿Podrían agregarlas a YFitops, por favor?\n\nSaludos.`;
    const email = encodeURIComponent(spotifyImportResult.contactEmail).replace(/%40/gi, '@');
    const url = `mailto:${email}?subject=${encodeURIComponent('Canciones no encontradas en YFitops')}&body=${encodeURIComponent(body)}`;
    await window.electronAPI?.openExternal(url);
  };

  const sectionRefs = React.useRef({});
  const scrollTo = (id) => sectionRefs.current[id]?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  const handleClearCache = async () => {
    if (!confirmClear) { setConfirmClear(true); return; }
    setClearing(true);
    try { await clearCache(); } finally { setClearing(false); setConfirmClear(false); }
  };

  const totalOfflineCount = offlinePlaylists.length;

  const INDEX = [
    { id: 'appearance', icon: '🎨', label: t('settings.index.appearance') },
    ...(wrappedAvailable ? [{ id: 'wrapped', icon: '🎞️', label: t('wrapped.title') }] : []),
    { id: 'spotify', icon: 'spotify', label: 'Vincular Spotify' },
    { id: 'privacy', icon: '🔒', label: t('settings.index.privacy') },
    { id: 'system', icon: '🖥️', label: t('settings.index.system') },
    { id: 'shortcuts', icon: '⌨️', label: t('settings.shortcuts.title') },
    { id: 'downloads', icon: '⬇️', label: t('settings.index.downloads') },
    { id: 'storage', icon: '💾', label: t('settings.index.storage') },
    { id: 'credits', icon: '✨', label: t('settings.index.credits') },
    { id: 'version', icon: 'ℹ️', label: t('settings.index.version') },
  ];

  return (
    <div style={styles.container}>
      <div style={styles.header}>
        <h1 style={styles.title}>{t('settings.title')}</h1>
        <span style={styles.sub}>{t('settings.subtitle')}</span>
      </div>

      {!isOnline && (
        <div style={styles.offlineNotice}>{t('offline.banner')}</div>
      )}

      <div style={styles.layout}>
        {/* Índice de navegación */}
        <nav style={styles.indexNav}>
          {INDEX.map(item => (
            <button key={item.id} style={styles.indexItem} onClick={() => item.id === 'wrapped' ? onOpenWrapped?.() : scrollTo(item.id)}>
              <span style={styles.indexIcon}>{item.id === 'spotify' ? <SpotifyLogo /> : item.icon}</span>
              <span>{item.label}</span>
            </button>
          ))}
        </nav>

        <div style={styles.sectionsCol}>
          <Section
            ref={el => (sectionRefs.current.spotify = el)}
            title="Vincular Spotify"
            subtitle="Importa playlists como listas privadas de YFitops; solo se añaden canciones de la biblioteca global."
          >
            <div style={styles.toggleRow}>
              <div>
                <span style={styles.toggleLabel}>
                  {spotifyStatus?.connected
                    ? `Cuenta vinculada${spotifyStatus.spotifyDisplayName ? ` como ${spotifyStatus.spotifyDisplayName}` : ''}`
                    : 'No hay una cuenta de Spotify vinculada'}
                </span>
                {!spotifyStatus?.enabled && spotifyStatus?.message && <p style={styles.toggleHint}>{spotifyStatus.message}</p>}
              </div>
              {!spotifyStatus?.connected
                ? <div style={styles.rowActions}>
                  <button style={styles.downloadBtn} onClick={connectSpotify} disabled={spotifyBusy}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}><SpotifyLogo size={17} />{spotifyBusy ? 'Abriendo…' : 'Vincular'}</span>
                  </button>
                  <button style={styles.downloadBtn} onClick={() => {
                    setSpotifyBusy(true);
                    refreshSpotify().catch(error => setSpotifyError(error.message)).finally(() => setSpotifyBusy(false));
                  }} disabled={spotifyBusy}>Actualizar estado</button>
                </div>
                : <div style={styles.rowActions}>
                  <button style={styles.downloadBtn} onClick={() => {
                    setSpotifyBusy(true);
                    refreshSpotify().catch(error => setSpotifyError(error.message)).finally(() => setSpotifyBusy(false));
                  }} disabled={spotifyBusy}>Actualizar estado</button>
                  <button style={styles.dangerBtn} onClick={disconnectSpotify} disabled={spotifyBusy}>Desvincular</button>
                </div>}
            </div>
            {spotifyError && <p role="status" style={styles.toggleHint}>{spotifyError}</p>}
            {spotifyStatus?.connected && spotifyPlaylists.map(playlist => (
              <div key={playlist.id} style={styles.row}>
                {playlist.imageUrl && <img src={playlist.imageUrl} alt="" style={styles.rowCoverImg} />}
                <div style={styles.rowMeta}>
                  <span style={styles.rowName}>{playlist.name}</span>
                  <span style={styles.rowSub}>{playlist.trackCount} canciones · {playlist.owner}</span>
                </div>
                <button
                  style={styles.downloadBtn}
                  onClick={() => importSpotifyPlaylist(playlist)}
                  disabled={spotifyBusy}
                >
                  {spotifyBusy ? 'Importando…' : 'Importar'}
                </button>
              </div>
            ))}
            {spotifyImportResult?.missingSongs?.length > 0 && <>
              <p style={styles.toggleHint}>No encontradas ({spotifyImportResult.missingSongs.length}):</p>
              <ul style={{ maxHeight: 220, overflow: 'auto', color: 'var(--text-dim)', paddingLeft: 22 }}>
                {spotifyImportResult.missingSongs.slice(0, 40).map((song, index) => (
                  <li key={`${song.title}-${index}`}>{song.title}{song.artist ? ` — ${song.artist}` : ''}</li>
                ))}
              </ul>
              <button style={styles.downloadBtn} onClick={contactMissingSpotifySongs}>Contactar con el administrador</button>
            </>}
          </Section>

          <Section
            ref={el => (sectionRefs.current.privacy = el)}
            title={t('settings.privacy.title')}
            subtitle={t('settings.privacy.subtitle')}
          >
            <textarea
              style={styles.privacyBio}
              value={profilePrivacy.bio}
              onChange={event => setProfilePrivacy(current => ({ ...current, bio: event.target.value }))}
              placeholder={t('settings.privacy.bio')}
              maxLength={500}
              rows={4}
            />
            <label style={styles.privacyToggle}>
              <input
                type="checkbox"
                checked={profilePrivacy.isPublic}
                onChange={event => setProfilePrivacy(current => ({
                  ...current,
                  isPublic: event.target.checked,
                }))}
              />
              {profilePrivacy.isPublic ? t('settings.privacy.public') : t('settings.privacy.private')}
            </label>
            {privacyError && <p role="alert" style={styles.toggleHint}>{privacyError}</p>}
            <div style={styles.rowActions}>
              <button style={styles.downloadBtn} onClick={saveProfilePrivacy} disabled={privacyBusy}>
                {privacyBusy ? t('settings.privacy.saving') : t('settings.privacy.save')}
              </button>
              {profilePrivacy.isPublic && <button style={styles.downloadBtn} onClick={shareProfile}>{t('settings.privacy.shareProfile')}</button>}
            </div>
          </Section>

          {/* Apariencia */}
          <Section
            ref={el => (sectionRefs.current.appearance = el)}
            title={t('settings.appearance.title')}
            subtitle={t('settings.appearance.subtitle')}
          >
            <div style={styles.themeBlock}>
              <div>
                <span style={styles.toggleLabel}>{t('settings.appearance.themeLabel', t(`theme.${theme}`))}</span>
                <p style={styles.toggleHint}>{t('settings.appearance.themeHint')}</p>
              </div>
              <div style={styles.themePicker}>
                {THEMES.map(themeDef => {
                  const isActive = theme === themeDef.id;
                  return (
                    <button
                      key={themeDef.id}
                      style={styles.themeSwatchBtn}
                      onClick={() => setTheme(themeDef.id)}
                      title={t(`theme.${themeDef.id}`)}
                      aria-label={t(`theme.${themeDef.id}`)}
                      aria-pressed={isActive}
                    >
                      <span
                        style={{
                          ...styles.themeSwatch,
                          background: `linear-gradient(135deg, ${themeDef.swatch[0]} 50%, ${themeDef.swatch[1]} 50%)`,
                          ...(isActive ? styles.themeSwatchActive : {}),
                        }}
                      >
                        {isActive && <span style={styles.themeSwatchCheck}>✓</span>}
                      </span>
                      <span style={styles.themeSwatchLabel}>{t(`theme.${themeDef.id}`)}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div style={styles.toggleRow}>
              <div>
                <span style={styles.toggleLabel}>{t('settings.appearance.languageLabel')}</span>
                <p style={styles.toggleHint}>{t('settings.appearance.languageHint')}</p>
              </div>
              <select style={styles.select} value={language} onChange={e => setLanguage(e.target.value)}>
                <option value="es">Español</option>
                <option value="en">English</option>
              </select>
            </div>
          </Section>

          {/* Sistema */}
          <Section
            ref={el => (sectionRefs.current.system = el)}
            title={t('settings.system.title')}
            subtitle={t('settings.system.subtitle')}
          >
            <div style={styles.toggleRow}>
              <div>
                <span style={styles.toggleLabel}>{t('settings.system.startupLabel')}</span>
                <p style={styles.toggleHint}>{t('settings.system.startupHint')}</p>
              </div>
              <button
                style={{ ...styles.switch, ...(launchOnStartup ? styles.switchOn : {}) }}
                onClick={() => setLaunchOnStartup(!launchOnStartup)}
                role="switch"
                aria-checked={launchOnStartup}
              >
                <span style={{ ...styles.switchDot, ...(launchOnStartup ? styles.switchDotOn : {}) }} />
              </button>
            </div>
          </Section>

          <Section
            ref={el => (sectionRefs.current.shortcuts = el)}
            title={t('settings.shortcuts.title')}
            subtitle={t('settings.shortcuts.subtitle')}
          >
            {PLAYBACK_SHORTCUT_ACTIONS.map(([action, label]) => (
              <div key={action} style={styles.toggleRow}>
                <div>
                  <span style={styles.toggleLabel}>{t(label)}</span>
                  <p style={styles.toggleHint}>{displayAccelerator(playbackShortcuts?.[action])}</p>
                </div>
                <div style={styles.rowActions}>
                  <button
                    type="button"
                    style={styles.downloadBtn}
                    onClick={() => {
                      setShortcutCaptureError('');
                      setRecordingShortcut(action);
                    }}
                  >
                    {recordingShortcut === action ? t('settings.shortcuts.pressKeys') : t('settings.shortcuts.change')}
                  </button>
                  <button
                    type="button"
                    style={styles.dangerBtn}
                    disabled={!playbackShortcuts?.[action]}
                    onClick={() => setPlaybackShortcuts({ ...playbackShortcuts, [action]: null }).catch(() => {})}
                  >
                    {t('settings.shortcuts.disable')}
                  </button>
                </div>
              </div>
            ))}
            {(playbackShortcutError || shortcutCaptureError) && (
              <p role="alert" style={styles.shortcutError}>
                {shortcutCaptureError ? t(shortcutCaptureError) : playbackShortcutError}
              </p>
            )}
          </Section>

          {/* Descargas offline */}
          <Section
            ref={el => (sectionRefs.current.downloads = el)}
            title={t('settings.downloads.title')}
            subtitle={t('settings.downloads.subtitle')}
          >
            <label style={styles.privacyToggle}>
              <input
                type="checkbox"
                checked={downloadRules.wifiOnly}
                onChange={event => setDownloadRules({ ...downloadRules, wifiOnly: event.target.checked })}
              />
              {t('settings.downloads.wifiOnly')}
            </label>
            {downloadRules.wifiOnly && (
              <p style={styles.toggleHint}>
                {isWifi ? t('settings.downloads.wifiDetected') : t('settings.downloads.wifiRequired')}
              </p>
            )}
            <div style={styles.toggleRow}>
              <div>
                <span style={styles.toggleLabel}>{t('settings.downloads.maxSongs')}</span>
                <p style={styles.toggleHint}>{t('settings.downloads.maxSongsHint')}</p>
              </div>
              <select
                style={styles.select}
                value={downloadRules.maxSongsPerPlaylist}
                onChange={event => setDownloadRules({ ...downloadRules, maxSongsPerPlaylist: Number(event.target.value) })}
              >
                <option value={0}>{t('settings.downloads.unlimited')}</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
                <option value={250}>250</option>
              </select>
            </div>
            <label style={styles.privacyToggle}>
              <input
                type="checkbox"
                checked={downloadRules.autoSaveNewTracks}
                onChange={event => setDownloadRules({ ...downloadRules, autoSaveNewTracks: event.target.checked })}
              />
              {t('settings.downloads.autoSave')}
            </label>
            {offlineDownloadNotice && <p role="status" style={styles.toggleHint}>{offlineDownloadNotice}</p>}
            {folderPlaylists.length === 0 && playlists.length === 0 && (
              <p style={styles.emptyHint}>{t('settings.downloads.none')}</p>
            )}
            {folderPlaylists.map(pl => (
              <DownloadableRow key={`f-${pl.id}`} playlist={pl} type="folder" allSongs={songs} isOnline={isOnline} token={token} />
            ))}
            {playlists.map(pl => (
              <DownloadableRow key={`m-${pl.id}`} playlist={pl} type="manual" allSongs={songs} isOnline={isOnline} token={token} />
            ))}
          </Section>

          {/* Almacenamiento / caché */}
          <Section
            ref={el => (sectionRefs.current.storage = el)}
            title={t('settings.storage.title')}
            subtitle={t('settings.storage.subtitle')}
          >
            <div style={styles.storageRow}>
              <div>
                <span style={styles.storageSize}>{cacheSizeLabel()}</span>
                <p style={styles.toggleHint}>
                  {totalOfflineCount > 0
                    ? t('settings.storage.collectionsCount', totalOfflineCount)
                    : t('settings.storage.none')}
                </p>
              </div>
              <button
                style={{ ...styles.dangerBtnLg, ...(cacheBytes === 0 ? styles.disabledBtn : {}) }}
                onClick={handleClearCache}
                disabled={cacheBytes === 0 || clearing}
              >
                {clearing ? t('settings.storage.clearing') : confirmClear ? t('settings.storage.confirm') : t('settings.storage.clear')}
              </button>
            </div>
            {confirmClear && (
              <button style={styles.linkBtn} onClick={() => setConfirmClear(false)}>{t('settings.storage.cancel')}</button>
            )}
          </Section>

          {/* Créditos */}
          <Section ref={el => (sectionRefs.current.credits = el)} title={t('settings.credits.title')}>
            <p style={styles.creditsText}>
              {t('settings.credits.text')} <strong style={{ color: 'var(--text)' }}>Rexy</strong>.
            </p>
            <div style={styles.creditsLinks}>
              <button style={styles.linkChip} onClick={() => window.electronAPI?.openExternal('https://github.com/Rexyto/yfitops')}>
                {t('settings.credits.source')}
              </button>
              <button style={styles.linkChip} onClick={() => window.electronAPI?.openExternal('https://github.com/Rexyto')}>
                {t('settings.credits.author')}
              </button>
            </div>
          </Section>

          {/* Versión */}
          <Section ref={el => (sectionRefs.current.version = el)} title={t('settings.version.title')}>
            <span style={styles.versionTag}>YFitops v{appVersion || '...'} (build {appBuild || 1})</span>
            {updateRelease && (
              <div role="status" style={styles.updateNotice}>
                <span>{t(
                  updateForced ? 'settings.version.updateRequired' : 'settings.version.updateAvailable',
                  `${updateRelease.version}${updateRelease.buildNumber ? ` (build ${updateRelease.buildNumber})` : ''}`,
                )}</span>
                <button type="button" style={styles.downloadBtn} onClick={onShowUpdate}>
                  {t('settings.version.openUpdate')}
                </button>
              </div>
            )}
          </Section>
        </div>
      </div>
    </div>
  );
}

const styles = {
  container: { padding: '0 0 40px 0' },
  header: { padding: '28px 28px 8px' },
  title: { fontSize: 28, fontWeight: 800, color: 'var(--text)', letterSpacing: -0.5, margin: '0 0 4px' },
  sub: { fontSize: 12, color: 'var(--text-dim)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: 1 },

  offlineNotice: {
    margin: '4px 24px 8px', padding: '12px 16px',
    background: '#ff555515', border: '1px solid #ff555540', borderRadius: 10,
    color: '#ff8080', fontSize: 13, fontWeight: 600, lineHeight: 1.5,
  },

  layout: { display: 'flex', alignItems: 'flex-start', gap: 8, padding: '0 24px' },
  indexNav: {
    width: 176, flexShrink: 0, position: 'sticky', top: 0,
    display: 'flex', flexDirection: 'column', gap: 2, paddingTop: 4,
  },
  indexItem: {
    display: 'flex', alignItems: 'center', gap: 10,
    background: 'none', border: 'none', borderRadius: 8,
    padding: '9px 10px', cursor: 'pointer',
    color: 'var(--text-muted)', fontSize: 13, fontWeight: 600, textAlign: 'left',
  },
  indexIcon: { fontSize: 14, width: 18, textAlign: 'center', flexShrink: 0 },

  sectionsCol: { flex: 1, minWidth: 0 },
  section: { margin: '0 0 14px', background: 'var(--bg2)', border: '1px solid var(--border)', borderRadius: 14, padding: 20, scrollMarginTop: 12 },
  sectionHead: { marginBottom: 14 },
  sectionTitle: { color: 'var(--text)', fontSize: 15, fontWeight: 800, margin: 0 },
  sectionSubtitle: { color: 'var(--text-dim)', fontSize: 12, display: 'block', marginTop: 4 },
  sectionBody: { display: 'flex', flexDirection: 'column', gap: 12 },

  toggleRow: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16 },
  toggleLabel: { color: 'var(--text)', fontSize: 14, fontWeight: 700 },
  toggleHint: { color: 'var(--text-dim)', fontSize: 12, margin: '2px 0 0' },
  shortcutError: { color: '#ff8080', fontSize: 12, margin: '0' },
  privacyBio: { width: '100%', resize: 'vertical', boxSizing: 'border-box', minHeight: 100, padding: 12, color: 'var(--text)', background: 'var(--bg3)', border: '1px solid var(--border-strong)', borderRadius: 10, font: 'inherit' },
  privacyToggle: { display: 'flex', alignItems: 'center', gap: 10, color: 'var(--text)', fontSize: 14 },
  switch: {
    width: 46, height: 26, borderRadius: 20, background: 'var(--bg4)', border: '1px solid var(--border-strong)',
    position: 'relative', cursor: 'pointer', flexShrink: 0, padding: 0,
  },
  switchOn: { background: '#1ed76040', borderColor: '#1ed76070' },
  switchDot: {
    position: 'absolute', top: 2, left: 2, width: 20, height: 20, borderRadius: '50%',
    background: '#fff', transition: 'transform 0.15s', boxShadow: '0 1px 3px rgba(0,0,0,0.3)',
  },
  switchDotOn: { transform: 'translateX(20px)', background: '#1ed760' },
  select: {
    background: 'var(--bg3)', border: '1px solid var(--border-strong)', borderRadius: 8,
    padding: '8px 12px', color: 'var(--text-secondary)', fontSize: 13, cursor: 'pointer',
  },

  themeBlock: { display: 'flex', flexDirection: 'column', gap: 12 },
  themePicker: { display: 'flex', flexWrap: 'wrap', gap: 14, paddingTop: 2 },
  themeSwatchBtn: {
    display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6,
    background: 'none', border: 'none', cursor: 'pointer', padding: 2, width: 60,
  },
  themeSwatch: {
    width: 40, height: 40, borderRadius: '50%', display: 'flex',
    alignItems: 'center', justifyContent: 'center',
    border: '2px solid var(--border-strong)', boxSizing: 'border-box',
    transition: 'transform 0.12s, border-color 0.12s, box-shadow 0.12s',
  },
  themeSwatchActive: {
    border: '2px solid #1ed760',
    boxShadow: '0 0 0 3px #1ed76030',
    transform: 'scale(1.06)',
  },
  themeSwatchCheck: {
    color: '#1ed760', fontSize: 15, fontWeight: 900,
    textShadow: '0 1px 3px rgba(0,0,0,0.6), 0 0 4px rgba(255,255,255,0.5)',
  },
  themeSwatchLabel: {
    color: 'var(--text-dim)', fontSize: 10.5, fontWeight: 700,
    textAlign: 'center', lineHeight: 1.2,
  },

  emptyHint: { color: 'var(--text-dim)', fontSize: 13, margin: 0 },
  row: { display: 'flex', alignItems: 'center', gap: 12, padding: '8px 0', borderBottom: '1px solid var(--border)' },
  rowCover: { width: 40, height: 40, borderRadius: 8, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, overflow: 'hidden' },
  rowCoverImg: { width: '100%', height: '100%', objectFit: 'cover' },
  rowMeta: { flex: 1, display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 },
  rowName: { color: 'var(--text-secondary)', fontSize: 14, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  rowSub: { color: 'var(--text-dim)', fontSize: 12 },
  rowActions: { display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 },
  downloadedTag: { color: '#1ed760', fontSize: 12, fontWeight: 700 },
  progressTag: { color: 'var(--text-dim)', fontSize: 12, fontWeight: 700, flexShrink: 0 },

  downloadBtn: {
    background: 'none', border: '1px solid #1ed76055', borderRadius: 20,
    padding: '7px 14px', color: '#1ed760', fontSize: 12, fontWeight: 700, cursor: 'pointer', flexShrink: 0,
  },
  downloadBtnDisabled: { opacity: 0.4, cursor: 'not-allowed' },
  dangerBtn: {
    background: 'none', border: '1px solid #ff555540', borderRadius: 20,
    padding: '6px 12px', color: '#ff5555', fontSize: 12, fontWeight: 700, cursor: 'pointer',
  },

  storageRow: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' },
  storageSize: { color: 'var(--text)', fontSize: 22, fontWeight: 800 },
  dangerBtnLg: {
    background: '#ff555515', border: '1px solid #ff555550', borderRadius: 10,
    padding: '10px 16px', color: '#ff5555', fontSize: 13, fontWeight: 700, cursor: 'pointer',
  },
  disabledBtn: { opacity: 0.4, cursor: 'not-allowed' },
  linkBtn: { alignSelf: 'flex-start', background: 'none', border: 'none', color: 'var(--text-dim)', fontSize: 12, textDecoration: 'underline', cursor: 'pointer', padding: 0 },

  creditsText: { color: 'var(--text-secondary)', fontSize: 14, margin: 0, lineHeight: 1.6 },
  creditsLinks: { display: 'flex', gap: 10, flexWrap: 'wrap' },
  linkChip: {
    background: 'var(--bg3)', border: '1px solid var(--border-strong)', borderRadius: 20,
    padding: '9px 16px', color: 'var(--text-secondary)', fontSize: 13, fontWeight: 600, cursor: 'pointer',
  },

  versionTag: {
    display: 'inline-block', background: 'var(--bg3)', border: '1px solid var(--border-strong)',
    borderRadius: 8, padding: '8px 14px', color: 'var(--text-muted)', fontSize: 13, fontWeight: 600,
  },
  updateNotice: {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12,
    padding: 12, background: '#1ed76012', border: '1px solid #1ed76044', borderRadius: 10,
    color: 'var(--text-secondary)', fontSize: 13, fontWeight: 600,
  },
};