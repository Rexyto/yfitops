import React, { useCallback, useEffect, useRef, useState } from 'react';
import { shallow } from 'zustand/shallow';
import useMusicStore from '../store/MusicStore';
import useSettingsStore from '../store/SettingsStore';
import { useT } from '../i18n';
import { writeClipboardText } from '../utils/clipboard';
import {
  pcCreateSmartPlaylist, pcDeleteSmartPlaylist, pcFetchAllFolderPlaylistSongs,
  pcFetchFolderPlaylistSongs, pcFetchSmartPlaylistSongs, pcFetchSmartPlaylists,
  pcUpdateSmartPlaylist, SERVER_URL,
} from '../api';

const fmt = (s) => {
  if (!s || s < 1) return '--:--';
  const m = Math.floor(s / 60), sec = Math.floor(s % 60);
  return `${m}:${sec.toString().padStart(2, '0')}`;
};

const fmtTotal = (secs) => {
  if (!secs) return '0 min';
  const h = Math.floor(secs / 3600), m = Math.floor((secs % 3600) / 60);
  return h > 0 ? `${h}h ${m}min` : `${m} min`;
};

function SharePlaylistDialog({ dialog, onClose, onCopy, t }) {
  const closeButtonRef = useRef(null);
  const cover = dialog.playlist.coverUrl ? `${SERVER_URL}${dialog.playlist.coverUrl}` : null;

  useEffect(() => {
    closeButtonRef.current?.focus();
    const handleKeyDown = event => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  return (
    <div
      className="share-playlist-overlay"
      onMouseDown={event => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="share-playlist-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="share-playlist-title"
        onMouseDown={event => event.stopPropagation()}
      >
        <header className="share-playlist-header">
          <h2 id="share-playlist-title">{dialog.kind === 'collaborator' ? t('playlists.collaboratorInviteTitle') : t('playlists.shareTitle')}</h2>
          <button
            ref={closeButtonRef}
            className="share-playlist-close"
            type="button"
            onClick={onClose}
            aria-label={t('playlists.closeShare')}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="m6 6 12 12M18 6 6 18" />
            </svg>
          </button>
        </header>

        <div className="share-playlist-summary">
          {cover
            ? <img src={cover} alt="" />
            : <div className="share-playlist-cover-placeholder" aria-hidden="true">♫</div>}
          <div className="share-playlist-summary-copy">
            <span>{t('playlists.playlistLabel')}</span>
            <strong title={dialog.playlist.name}>{dialog.playlist.name}</strong>
          </div>
        </div>

        <div className="share-playlist-link-section">
          <label htmlFor="share-playlist-url">{t('playlists.shareLinkLabel')}</label>
          <div className="share-playlist-link-row">
            <input
              id="share-playlist-url"
              type="text"
              value={dialog.url}
              placeholder={dialog.loading ? t('playlists.shareLoading') : ''}
              readOnly
              onFocus={event => event.currentTarget.select()}
              aria-busy={dialog.loading}
            />
            <button
              className={dialog.copied ? 'is-copied' : ''}
              type="button"
              onClick={onCopy}
              disabled={dialog.loading || !dialog.url}
            >
              {dialog.copied ? (
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="m5 12 4 4L19 6" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <rect x="8" y="8" width="12" height="12" rx="2" />
                  <path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" />
                </svg>
              )}
              {dialog.copied ? t('playlists.copied') : t('playlists.copyLink')}
            </button>
          </div>
          <p className="share-playlist-note">{t(dialog.kind === 'collaborator' ? 'playlists.inviteLinkNote' : 'playlists.shareNote')}</p>
          {dialog.loading && <p className="share-playlist-status" role="status">{t('playlists.shareLoading')}</p>}
          {dialog.error && <p className="share-playlist-error" role="alert">{dialog.error}</p>}
          {dialog.copied && <span className="share-playlist-sr-only" role="status">{t('playlists.copied')}</span>}
        </div>
      </section>
    </div>
  );
}

function SearchIcon({ size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="10.8" cy="10.8" r="6.8" stroke="currentColor" strokeWidth="1.8" />
      <path d="m16 16 4.2 4.2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

function PlaylistIcon({ name, size = 22 }) {
  const paths = {
    play: <path d="m8 5 12 7-12 7V5Z" fill="currentColor" stroke="none" />,
    shuffle: <><path d="m16 3 4 4-4 4M4 17l5-5M4 7l5 5m2 2 5 5m0-4 4 4-4 4" /><path d="M14 7h2a4 4 0 0 1 4 4M10 17H8a4 4 0 0 1-3-1" /></>,
    queue: <><path d="M4 6h12M4 11h12M4 16h8" /><path d="M18 14v7m-3.5-3.5h7" /></>,
    download: <><path d="M12 3v12m-5-5 5 5 5-5" /><path d="M5 17v3h14v-3" /></>,
    more: <><circle cx="5" cy="12" r="1" fill="currentColor" /><circle cx="12" cy="12" r="1" fill="currentColor" /><circle cx="19" cy="12" r="1" fill="currentColor" /></>,
  };
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[name]}
    </svg>
  );
}

const SMART_RULES = [
  { type: 'favorites' },
  { type: 'recentlyPlayed', days: 30 },
  { type: 'mostPlayed', minPlays: 1 },
  { type: 'notPlayedRecently', days: 90 },
];

const SMART_SORT_FIELDS = ['title', 'artist', 'addedAt', 'recentlyPlayed', 'playCount'];

function SmartPlaylistEditor({ playlist, onCancel, onSave, saving }) {
  const t = useT();
  const [name, setName] = useState(playlist?.name || '');
  const [rules, setRules] = useState(playlist?.rules?.length ? playlist.rules : [{ type: 'favorites' }]);
  const [sortBy, setSortBy] = useState(playlist?.sortBy || 'title');
  const [sortDirection, setSortDirection] = useState(playlist?.sortDirection || 'asc');
  const [resultLimit, setResultLimit] = useState(playlist?.resultLimit || 100);

  const updateRule = (index, updates) => {
    setRules(current => current.map((rule, ruleIndex) => ruleIndex === index ? { ...rule, ...updates } : rule));
  };

  const changeRuleType = (index, type) => {
    const defaults = SMART_RULES.find(rule => rule.type === type);
    setRules(current => current.map((rule, ruleIndex) => ruleIndex === index ? { ...defaults } : rule));
  };

  const handleSubmit = event => {
    event.preventDefault();
    onSave({
      name: name.trim(),
      rules,
      sortBy,
      sortDirection,
      resultLimit: Number(resultLimit),
    });
  };

  return (
    <form style={styles.smartForm} onSubmit={handleSubmit}>
      <h2 style={styles.smartFormTitle}>{playlist ? t('playlists.smartEdit') : t('playlists.smartCreate')}</h2>
      <label style={styles.smartLabel} htmlFor="smart-playlist-name">{t('playlists.smartName')}</label>
      <input
        id="smart-playlist-name"
        style={styles.smartInput}
        value={name}
        onChange={event => setName(event.target.value)}
        maxLength={100}
        required
      />

      <fieldset style={styles.smartFieldset}>
        <legend style={styles.smartLegend}>{t('playlists.smartConditionsAnd')}</legend>
        {rules.map((rule, index) => (
          <div style={styles.smartRule} key={`${index}-${rule.type}`}>
            <label style={styles.visuallyHidden} htmlFor={`smart-rule-${index}`}>{t('playlists.smartRule')}</label>
            <select
              id={`smart-rule-${index}`}
              style={styles.smartInput}
              value={rule.type}
              onChange={event => changeRuleType(index, event.target.value)}
            >
              {SMART_RULES.map(option => <option key={option.type} value={option.type}>{t(`playlists.smartRule.${option.type}`)}</option>)}
            </select>
            {rule.type === 'mostPlayed' ? (
              <label style={styles.smartValueLabel}>
                {t('playlists.smartMinPlays')}
                <input
                  type="number" min="1" max="1000000" required
                  style={styles.smartNumber}
                  value={rule.minPlays}
                  onChange={event => updateRule(index, { minPlays: Number(event.target.value) })}
                />
              </label>
            ) : rule.type !== 'favorites' ? (
              <label style={styles.smartValueLabel}>
                {t('playlists.smartDays')}
                <input
                  type="number" min="1" max="3650" required
                  style={styles.smartNumber}
                  value={rule.days}
                  onChange={event => updateRule(index, { days: Number(event.target.value) })}
                />
              </label>
            ) : null}
            <button
              type="button"
              style={styles.smartRemoveRule}
              onClick={() => setRules(current => current.filter((_, ruleIndex) => ruleIndex !== index))}
              disabled={rules.length === 1}
              aria-label={t('playlists.smartRemoveRule')}
            >✕</button>
          </div>
        ))}
        <button
          type="button"
          style={styles.smartSecondaryBtn}
          onClick={() => setRules(current => [...current, { type: 'favorites' }])}
          disabled={rules.length >= 4}
        >
          {t('playlists.smartAddRule')}
        </button>
      </fieldset>

      <div style={styles.smartOptions}>
        <label style={styles.smartLabel}>
          {t('playlists.smartSortBy')}
          <select style={styles.smartInput} value={sortBy} onChange={event => setSortBy(event.target.value)}>
            {SMART_SORT_FIELDS.map(field => <option key={field} value={field}>{t(`playlists.smartSort.${field}`)}</option>)}
          </select>
        </label>
        <label style={styles.smartLabel}>
          {t('playlists.smartSortDirection')}
          <select style={styles.smartInput} value={sortDirection} onChange={event => setSortDirection(event.target.value)}>
            <option value="asc">{t('playlists.smartAscending')}</option>
            <option value="desc">{t('playlists.smartDescending')}</option>
          </select>
        </label>
        <label style={styles.smartLabel}>
          {t('playlists.smartResultLimit')}
          <input
            type="number" min="1" max="500" required
            style={styles.smartInput}
            value={resultLimit}
            onChange={event => setResultLimit(Number(event.target.value))}
          />
        </label>
      </div>

      <div style={styles.smartFormActions}>
        <button type="button" style={styles.smartSecondaryBtn} onClick={onCancel}>{t('playlists.cancel')}</button>
        <button type="submit" style={styles.smartPrimaryBtn} disabled={saving || !name.trim()}>
          {saving ? t('playlists.loading') : t('playlists.smartSave')}
        </button>
      </div>
    </form>
  );
}

function SmartPlaylistCard({ playlist, onOpen, onEdit, onDelete }) {
  const t = useT();
  return (
    <article style={styles.smartCard}>
      <button type="button" style={styles.smartCardOpen} onClick={onOpen} aria-label={`${playlist.name}, ${t('playlists.smartOpen')}`}>
        <span style={styles.smartIcon} aria-hidden="true">✦</span>
        <span style={styles.smartCardInfo}>
          <span style={styles.cardName}>{playlist.name}</span>
          <span style={styles.cardMeta}>{t('playlists.smartDynamic')}</span>
        </span>
      </button>
      <div style={styles.smartCardActions}>
        <button type="button" style={styles.smartSecondaryBtn} onClick={onEdit} aria-label={`${t('playlists.smartEdit')}: ${playlist.name}`}>
          {t('playlists.smartEdit')}
        </button>
        <button type="button" style={styles.smartDangerBtn} onClick={onDelete} aria-label={`${t('playlists.smartDelete')}: ${playlist.name}`}>
          {t('playlists.smartDelete')}
        </button>
      </div>
    </article>
  );
}

// ── Tarjeta de playlist ─────────────────────────────────────
function PlaylistCard({ playlist, type, onClick, isDownloaded }) {
  const t = useT();
  const color = playlist.coverColor || '#1DB954';
  const cover = playlist.coverUrl ? `${SERVER_URL}${playlist.coverUrl}` : null;
  const count = type === 'folder' ? (playlist.songCount ?? 0) : (playlist.songs?.length ?? 0);

  return (
    <button type="button" style={styles.card} onClick={onClick} aria-label={`${playlist.name}, ${t('playlists.songCount', count)}`}>
      <div style={{ ...styles.cardCover, background: cover ? undefined : color + '22', border: `1px solid ${color}33` }}>
        {cover
          ? <img src={cover} style={{ width: '100%', height: '100%', objectFit: 'cover' }} alt="" loading="lazy" />
          : <span style={{ fontSize: 36, color }}>🎶</span>
        }
        {isDownloaded && (
          <span style={styles.cardDownloadBadge} title={t('playlists.downloadedForOffline')}>⬇</span>
        )}
      </div>
      <div style={styles.cardInfo}>
        <span style={styles.cardName}>{playlist.name}</span>
        <span style={styles.cardMeta}>
          {type === 'folder'
            ? t('playlists.songCountAndDuration', count, fmtTotal(playlist.totalDuration))
            : t('playlists.songCount', count)
          }
        </span>
      </div>
      {type === 'manual' && <div style={{ ...styles.cardAccent, background: color }} />}
    </button>
  );
}

function PlaylistCardMenu({ playlist, onAction }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const menuRef = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const closeOutside = event => {
      if (!menuRef.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [open]);
  const actions = [
    ['visibility', playlist.visibility === 'public' ? 'playlists.makePrivate' : 'playlists.makePublic'],
    ['share', 'playlists.share'],
    ['collaborators', 'playlists.collaborators'],
    ['invite', 'playlists.inviteLink'],
    ['removeCollaborator', 'playlists.removeCollaborator'],
    ['rename', 'playlists.rename'],
    ['cover', 'playlists.changeCover'],
    ['delete', 'playlists.delete'],
  ];
  return (
    <div className="playlist-card-menu" ref={menuRef}>
      <button
        type="button"
        className="playlist-card-more"
        aria-label={`${t('playlists.moreActions')}: ${playlist.name}`}
        aria-expanded={open}
        onClick={() => setOpen(value => !value)}
      >
        <PlaylistIcon name="more" />
      </button>
      {open && (
        <div className="playlist-card-menu-popover" role="menu">
          {actions.map(([action, label]) => (
            <button
              key={action}
              type="button"
              role="menuitem"
              className={action === 'delete' ? 'danger' : ''}
              onClick={() => {
                setOpen(false);
                onAction(action);
              }}
            >{t(label)}</button>
          ))}
        </div>
      )}
    </div>
  );
}

function SongOptionsMenu({ song, onQueue, onFavorite, onAddToPlaylist, onRemove, isFavorite, canRemove }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const menuRef = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const closeOutside = event => {
      if (!menuRef.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [open]);
  return (
    <div className="playlist-track-more-wrap" ref={menuRef}>
      <button
        type="button"
        className="playlist-track-more"
        aria-label={`${t('playlists.moreActions')}: ${song.title}`}
        aria-expanded={open}
        onClick={() => setOpen(value => !value)}
      ><PlaylistIcon name="more" size={18} /></button>
      {open && (
        <div className="playlist-track-menu" role="menu">
          <button type="button" role="menuitem" onClick={() => { setOpen(false); onQueue(); }}>
            <PlaylistIcon name="queue" size={18} />{t('playlists.addQueue')}
          </button>
          <button type="button" role="menuitem" onClick={() => { setOpen(false); onFavorite(); }}>
            <span aria-hidden="true">{isFavorite ? '✓' : '+'}</span>{t(isFavorite ? 'playlists.removeFavorite' : 'playlists.addFavorite')}
          </button>
          <button type="button" role="menuitem" onClick={() => { setOpen(false); onAddToPlaylist(); }}>
            <span aria-hidden="true">＋</span>{t('playlists.addToOther')}
          </button>
          {canRemove && (
            <button type="button" role="menuitem" className="danger" onClick={() => { setOpen(false); onRemove(); }}>
              <span aria-hidden="true">−</span>{t('playlists.removeSong')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function PlaylistArtwork({ cover, songs, style }) {
  if (cover) return <img src={cover} style={style} alt="" />;
  const covers = songs.filter(song => song.coverUrl).slice(0, 4);
  if (!covers.length) {
    return <div style={{ ...style, background: 'var(--bg3)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 80 }}>♪</div>;
  }
  const cellStyle = covers.length === 1
    ? { width: '100%', height: '100%' }
    : covers.length === 2
      ? { width: '50%', height: '100%' }
      : { width: '50%', height: '50%' };
  return (
    <div style={{ ...style, display: 'flex', flexWrap: 'wrap' }}>
      {covers.map(song => (
        <img key={song.id} src={`${SERVER_URL}${song.coverUrl}`} style={{ ...cellStyle, objectFit: 'cover' }} alt="" />
      ))}
    </div>
  );
}

// ── Vista detalle de playlist ────────────────────────────────
function PlaylistDetail({
  playlist, type, songs, isDownloaded, onBack, token, canEdit, isOwner, username,
  onUpdatePlaylist, onDeletePlaylist, onSharePlaylist, onAddCollaborator, onCreateCollaboratorInvite,
  onRemoveCollaborator, onUploadPlaylistCover,
}) {
  const { playSong, playShuffle, toggleFavorite, favorites, addToQueue, addManyToQueue, playlists, profile, updatePlaylist } = useMusicStore(
    state => ({
      playSong: state.playSong, playShuffle: state.playShuffle, toggleFavorite: state.toggleFavorite,
      favorites: state.favorites, addToQueue: state.addToQueue, addManyToQueue: state.addManyToQueue,
      playlists: state.playlists, updatePlaylist: state.updatePlaylist,
      profile: state.profile,
    }),
    shallow
  );
  const { downloadedSongIds, isOnline, downloadPlaylist, removeOfflinePlaylist, downloadingIds, downloadProgress } = useSettingsStore();
  const t = useT();
  const [search, setSearch] = useState('');
  const [addSearch, setAddSearch] = useState('');
  const [manualSongIds, setManualSongIds] = useState(playlist.songs || []);
  const [folderSearch, setFolderSearch] = useState('');
  const [searchVisible, setSearchVisible] = useState(false);
  const [queuedId, setQueuedId] = useState(null);
  const [songToAdd, setSongToAdd] = useState(null);
  const [folderSongs, setFolderSongs] = useState([]);
  const [total, setTotal] = useState(playlist.songCount || 0);
  const [nextOffset, setNextOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [smartSongs, setSmartSongs] = useState([]);
  const [loading, setLoading] = useState(type !== 'manual');
  const [loadingMore, setLoadingMore] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [retry, setRetry] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [draftName, setDraftName] = useState(playlist.name || '');
  const [draftVisibility, setDraftVisibility] = useState(playlist.visibility || 'private');
  const requestId = useRef(0);
  const menuRef = useRef(null);
  const coverInputRef = useRef(null);

  // Se manda al servidor en cada heartbeat mientras suena una canción de
  // esta playlist, para las estadísticas de "colección más escuchada".
  const playlistContext = { id: playlist.id, type, name: playlist.name };

  useEffect(() => {
    setManualSongIds(playlist.songs || []);
    setDraftName(playlist.name || '');
    setDraftVisibility(playlist.visibility || 'private');
    setEditMode(false);
    setMenuOpen(false);
  }, [playlist.id, playlist.songs, playlist.name, playlist.visibility]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const closeMenu = event => {
      if (!menuRef.current?.contains(event.target)) setMenuOpen(false);
    };
    document.addEventListener('pointerdown', closeMenu);
    return () => document.removeEventListener('pointerdown', closeMenu);
  }, [menuOpen]);

  useEffect(() => {
    if (type !== 'folder') return undefined;
    const timer = setTimeout(() => setFolderSearch(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [type, search]);

  useEffect(() => {
    if (type !== 'folder') return undefined;
    const request = ++requestId.current;
    setLoading(true);
    setLoadingMore(false);
    setLoadError('');
    setFolderSongs([]);
    pcFetchFolderPlaylistSongs(token, playlist.id, { offset: 0, limit: 100, search: folderSearch })
      .then(page => {
        if (request !== requestId.current) return;
        const pageSongs = page.songs || [];
        setFolderSongs(pageSongs);
        setTotal(page.total ?? playlist.songCount ?? pageSongs.length);
        setNextOffset(page.nextOffset ?? pageSongs.length);
        setHasMore(Boolean(page.hasMore));
      })
      .catch(() => {
        if (request === requestId.current) setLoadError('playlists.loadError');
      })
      .finally(() => {
        if (request === requestId.current) setLoading(false);
      });
    return () => { requestId.current += 1; };
  }, [type, playlist.id, playlist.songCount, token, folderSearch, retry]);

  useEffect(() => {
    if (type !== 'smart') return undefined;
    const request = ++requestId.current;
    setLoading(true);
    setLoadError('');
    setSmartSongs([]);
    pcFetchSmartPlaylistSongs(token, playlist.id)
      .then(result => {
        if (request !== requestId.current) return;
        const tracks = result.tracks || [];
        setSmartSongs(tracks);
        setTotal(tracks.length);
      })
      .catch(() => {
        if (request === requestId.current) setLoadError('playlists.loadError');
      })
      .finally(() => {
        if (request === requestId.current) setLoading(false);
      });
    return () => { requestId.current += 1; };
  }, [type, playlist.id, token, retry]);

  const manualSongs = type === 'manual'
    ? manualSongIds.map(id => songs.find(song => String(song.id) === String(id))).filter(Boolean)
    : [];
  const allSongs = type === 'folder' ? folderSongs : type === 'smart' ? smartSongs : manualSongs;
  const filtered = type !== 'folder' && search.trim()
    ? allSongs.filter(s =>
        s.title?.toLowerCase().includes(search.toLowerCase()) ||
        s.artist?.toLowerCase().includes(search.toLowerCase())
      )
    : allSongs;

  const color = playlist.coverColor || '#1ed760';
  const cover = playlist.coverUrl ? `${SERVER_URL}${playlist.coverUrl}` : null;
  const playlistCount = type === 'manual' ? manualSongIds.length : total;
  const totalDuration = playlist.totalDuration || (type === 'manual'
    ? manualSongs.reduce((duration, song) => duration + (Number(song.duration) || 0), 0)
    : 0);
  const isDownloading = downloadingIds.includes(playlist.id);
  const currentDownloadProgress = downloadProgress[playlist.id];
  const editableTargetPlaylists = playlists.filter(item => item.id !== playlist.id && (
    item.userId === profile?.id
    || item.collaborators?.some(collaborator => collaborator.userId === profile?.id && collaborator.permission === 'edit')
  ));

  const handleAddToQueue = (song, e) => {
    e?.stopPropagation();
    addToQueue(song);
    setQueuedId(song.id);
    setTimeout(() => setQueuedId(null), 900);
  };

  const addSongToPlaylist = async targetPlaylist => {
    if (!songToAdd) return;
    const ids = (targetPlaylist.songs || []).map(String);
    if (ids.includes(String(songToAdd.id))) return;
    setActionLoading(true);
    try {
      await updatePlaylist(targetPlaylist.id, { songs: [...ids, String(songToAdd.id)] });
      setSongToAdd(null);
    } catch (error) {
      setLoadError(error.message || 'playlists.loadError');
    } finally {
      setActionLoading(false);
    }
  };

  const changeManualSongs = async nextIds => {
    setActionLoading(true);
    setLoadError('');
    try {
      await onUpdatePlaylist(playlist.id, { songs: nextIds });
      setManualSongIds(nextIds);
    } catch (error) {
      setLoadError(error.message || 'playlists.loadError');
    } finally {
      setActionLoading(false);
    }
  };

  const loadMore = async () => {
    if (loadingMore || !hasMore) return;
    const request = requestId.current;
    setLoadingMore(true);
    setLoadError('');
    try {
      const page = await pcFetchFolderPlaylistSongs(token, playlist.id, { offset: nextOffset, limit: 100, search: folderSearch });
      if (request !== requestId.current) return;
      const pageSongs = page.songs || [];
      setFolderSongs(current => [...current, ...pageSongs]);
      setTotal(page.total ?? total);
      setNextOffset(page.nextOffset ?? nextOffset + pageSongs.length);
      setHasMore(Boolean(page.hasMore));
    } catch {
      if (request === requestId.current) setLoadError('playlists.loadError');
    } finally {
      if (request === requestId.current) setLoadingMore(false);
    }
  };

  const getActionSongs = async () => (
    type === 'folder'
      ? pcFetchAllFolderPlaylistSongs(token, playlist.id, { search })
      : filtered
  );

  const playSelectedSong = async (song) => {
    setActionLoading(true);
    try {
      const playlistSongs = await getActionSongs();
      const selected = playlistSongs.find(item => item.id === song.id) || song;
      playSong(selected, playlistSongs, playlistContext);
    } catch {
      setLoadError('playlists.loadError');
    } finally {
      setActionLoading(false);
    }
  };

  const getAllPlaylistSongs = async () => (
    type === 'folder'
      ? pcFetchAllFolderPlaylistSongs(token, playlist.id)
      : allSongs
  );

  const runPlaylistAction = async (action, includeSearch = true) => {
    setActionLoading(true);
    setLoadError('');
    try {
      const playlistSongs = includeSearch ? await getActionSongs() : await getAllPlaylistSongs();
      if (playlistSongs.length) action(playlistSongs);
    } catch (error) {
      setLoadError(error.message || 'playlists.loadError');
    } finally {
      setActionLoading(false);
    }
  };

  const handleDownload = async () => {
    if (type === 'smart' || isDownloading || (!isDownloaded && !isOnline)) return;
    if (isDownloaded && !window.confirm(t('playlists.removeDownloadConfirm', playlist.name))) return;
    setActionLoading(true);
    setLoadError('');
    try {
      if (isDownloaded) {
        await removeOfflinePlaylist(playlist.id);
      } else {
        const playlistSongs = await getAllPlaylistSongs();
        await downloadPlaylist(
          {
            id: playlist.id,
            name: playlist.name,
            type,
            coverColor: playlist.coverColor,
            coverUrl: playlist.coverUrl,
            totalDuration,
          },
          playlistSongs.map(song => ({ ...song, _fullUrl: `${SERVER_URL}${song.url}` }))
        );
      }
    } catch (error) {
      setLoadError(error.message || 'playlists.loadError');
    } finally {
      setActionLoading(false);
    }
  };

  const savePlaylistDetails = async event => {
    event.preventDefault();
    if (!isOwner) {
      setEditMode(false);
      return;
    }
    const name = draftName.trim();
    if (!name) {
      setLoadError('playlists.nameRequired');
      return;
    }
    const updates = {};
    if (name !== playlist.name) updates.name = name;
    if (draftVisibility !== playlist.visibility) updates.visibility = draftVisibility;
    if (!Object.keys(updates).length) {
      setEditMode(false);
      return;
    }
    setActionLoading(true);
    setLoadError('');
    try {
      await onUpdatePlaylist(playlist.id, updates);
      setEditMode(false);
    } catch (error) {
      setLoadError(error.message || 'playlists.loadError');
    } finally {
      setActionLoading(false);
    }
  };

  const handleCoverChange = async event => {
    const file = event.target.files?.[0];
    if (!file) return;
    setActionLoading(true);
    setLoadError('');
    try {
      await onUploadPlaylistCover(playlist.id, file);
    } catch (error) {
      setLoadError(error.message || 'playlists.loadError');
    } finally {
      setActionLoading(false);
      event.target.value = '';
    }
  };

  const deleteCurrentPlaylist = async () => {
    if (!window.confirm(t('playlists.deleteConfirm', playlist.name))) return;
    setActionLoading(true);
    setLoadError('');
    try {
      await onDeletePlaylist(playlist.id);
      onBack();
    } catch (error) {
      setLoadError(error.message || 'playlists.loadError');
    } finally {
      setActionLoading(false);
    }
  };

  const playlistLabel = type === 'folder'
    ? t('playlists.folderLabel')
    : type === 'smart'
      ? t('playlists.smartTitle')
      : t(playlist.visibility === 'public' ? 'playlists.publicLabel' : 'playlists.privateLabel');
  const ownerName = isOwner ? username : playlist.ownerUsername;

  return (
    <div className="playlist-detail-view">
      <section className="playlist-detail-hero" style={{ '--playlist-color': color }}>
        <button type="button" className="playlist-back-button" onClick={onBack}>{t('playlists.back')}</button>
        <div className="playlist-detail-cover">
          <PlaylistArtwork cover={cover} songs={allSongs} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        </div>
        <div className="playlist-detail-info">
          <span className="playlist-detail-kind">{playlistLabel}</span>
          <h1 title={playlist.name}>{playlist.name}</h1>
          {playlist.description && <p className="playlist-detail-description">{playlist.description}</p>}
          <div className="playlist-detail-meta">
            {ownerName && <span className="playlist-members">
              <span className="playlist-member">
                {playlist.ownerAvatarUrl
                  ? <img src={`${SERVER_URL}${playlist.ownerAvatarUrl}`} alt="" />
                  : <span className="playlist-member-fallback">{ownerName.slice(0, 1).toUpperCase()}</span>}
                <strong>{ownerName}</strong>
              </span>
              {(playlist.collaborators || []).map(collaborator => <span className="playlist-member" key={collaborator.userId} title={collaborator.username}>
                {collaborator.avatarUrl
                  ? <img src={`${SERVER_URL}${collaborator.avatarUrl}`} alt="" />
                  : <span className="playlist-member-fallback">{String(collaborator.username || '?').slice(0, 1).toUpperCase()}</span>}
                <strong>{collaborator.username}</strong>
              </span>)}
            </span>}
            <span>{t('playlists.songCount', playlistCount)}</span>
            {totalDuration > 0 && <span>{fmtTotal(totalDuration)}</span>}
            {isDownloaded && <span className="playlist-downloaded-label">✓ {t('playlists.downloaded')}</span>}
          </div>
        </div>
      </section>

      {/* Acciones */}
      {type === 'smart' && (
        <p className="playlist-smart-notice" role="note">
          {isOnline ? t('playlists.smartOfflineNotice') : t('playlists.smartUnavailableOffline')}
        </p>
      )}
      <div className="playlist-detail-toolbar">
        <button
          type="button"
          className="playlist-play-button"
          onClick={() => runPlaylistAction(list => playSong(list[0], list, playlistContext))}
          disabled={actionLoading || !playlistCount}
          aria-label={t('playlists.play')}
          title={t('playlists.play')}
        >
          <PlaylistIcon name="play" size={27} />
        </button>
        <button
          type="button"
          className="playlist-toolbar-icon"
          onClick={() => runPlaylistAction(list => playShuffle(list, playlistContext))}
          disabled={actionLoading || !playlistCount}
          aria-label={t('playlists.shuffle')}
          title={t('playlists.shuffle')}
        >
          <PlaylistIcon name="shuffle" />
        </button>
        <button
          type="button"
          className="playlist-toolbar-icon"
          onClick={() => runPlaylistAction(addManyToQueue, false)}
          disabled={actionLoading || !playlistCount}
          aria-label={t('playlists.addQueue')}
          title={t('playlists.addQueue')}
        >
          <PlaylistIcon name="queue" />
        </button>
        {type !== 'smart' && (
          <button
            type="button"
            className={`playlist-toolbar-icon${isDownloaded ? ' active' : ''}`}
            onClick={handleDownload}
            disabled={actionLoading || isDownloading || (!isDownloaded && !isOnline)}
            aria-label={t(isDownloaded ? 'playlists.removeDownload' : isDownloading ? 'playlists.downloading' : 'playlists.downloadOffline')}
            title={t(isDownloaded ? 'playlists.removeDownload' : isDownloading ? 'playlists.downloading' : 'playlists.downloadOffline')}
          >
            <PlaylistIcon name="download" />
          </button>
        )}
        {isOwner && (
          <span className="playlist-library-indicator" title={t('playlists.inLibrary')} aria-label={t('playlists.inLibrary')}>✓</span>
        )}
        <div className="playlist-more-wrap" ref={menuRef}>
          <button
            type="button"
            className="playlist-toolbar-icon"
            onClick={() => setMenuOpen(value => !value)}
            aria-label={t('playlists.moreActions')}
            aria-expanded={menuOpen}
            title={t('playlists.moreActions')}
          >
            <PlaylistIcon name="more" />
          </button>
          {menuOpen && (
            <div className="playlist-more-menu" role="menu">
              <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); runPlaylistAction(addManyToQueue, false); }}>
                <PlaylistIcon name="queue" size={18} />{t('playlists.addQueue')}
              </button>
              {canEdit && (
                <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); setEditMode(true); }}>
                  <span aria-hidden="true">✎</span>{t('playlists.editPlaylist')}
                </button>
              )}
              {isOwner && (
                <>
                  <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); onSharePlaylist(playlist).catch(error => setLoadError(error.message || 'playlists.loadError')); }}>
                    <span aria-hidden="true">↗</span>{t('playlists.share')}
                  </button>
                  <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); onAddCollaborator(playlist).catch(error => setLoadError(error.message || 'playlists.loadError')); }}>
                    <span aria-hidden="true">♧</span>{t('playlists.collaborators')}
                  </button>
                  <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); onCreateCollaboratorInvite(playlist).catch(error => setLoadError(error.message || 'playlists.loadError')); }}>
                    <span aria-hidden="true">↗</span>{t('playlists.inviteLink')}
                  </button>
                  <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); onRemoveCollaborator(playlist).catch(error => setLoadError(error.message || 'playlists.loadError')); }}>
                    <span aria-hidden="true">−</span>{t('playlists.removeCollaborator')}
                  </button>
                  <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); coverInputRef.current?.click(); }}>
                    <span aria-hidden="true">▧</span>{t('playlists.changeCover')}
                  </button>
                  <button type="button" className="danger" role="menuitem" onClick={() => { setMenuOpen(false); deleteCurrentPlaylist(); }}>
                    <span aria-hidden="true">⌫</span>{t('playlists.delete')}
                  </button>
                </>
              )}
            </div>
          )}
        </div>
        {searchVisible ? (
          <label className="playlist-search-toggle">
            <SearchIcon />
            <input
              value={search}
              onChange={event => setSearch(event.target.value)}
              placeholder={t('playlists.searchPlaceholder')}
              aria-label={t('playlists.searchPlaceholder')}
              autoFocus
            />
            <button type="button" onClick={() => { setSearch(''); setSearchVisible(false); }} aria-label={t('playlists.clearSearch')}>×</button>
          </label>
        ) : (
          <button type="button" className="playlist-toolbar-icon playlist-search-button" onClick={() => setSearchVisible(true)} aria-label={t('playlists.search')} title={t('playlists.search')}>
            <SearchIcon size={20} />
          </button>
        )}
      </div>

      <input
        ref={coverInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        hidden
        onChange={handleCoverChange}
      />

      {isDownloading && (
        <p className="playlist-download-progress" role="status">
          {t('playlists.downloading')}
          {currentDownloadProgress ? ` ${currentDownloadProgress.done}/${currentDownloadProgress.total}` : ''}
        </p>
      )}

      {editMode && type === 'manual' && canEdit && (
        <form className="playlist-edit-panel" onSubmit={savePlaylistDetails}>
          <div className="playlist-edit-heading">
            <strong>{t('playlists.editPlaylist')}</strong>
            <button type="button" onClick={() => setEditMode(false)} aria-label={t('playlists.cancel')}>×</button>
          </div>
          {isOwner && (
            <div className="playlist-edit-fields">
              <label>
                <span>{t('playlists.rename')}</span>
                <input value={draftName} onChange={event => setDraftName(event.target.value)} maxLength={255} />
              </label>
              <label>
                <span>{t('playlists.visibility')}</span>
                <select value={draftVisibility} onChange={event => setDraftVisibility(event.target.value)}>
                  <option value="private">{t('playlists.private')}</option>
                  <option value="public">{t('playlists.public')}</option>
                </select>
              </label>
            </div>
          )}
          <label className="playlist-add-song-search">
            <SearchIcon />
            <input
              placeholder={t('playlists.addSongs')}
              aria-label={t('playlists.addSongs')}
              value={addSearch}
              onChange={event => setAddSearch(event.target.value)}
            />
          </label>
          {addSearch.trim() && songs
            .filter(song => !manualSongIds.some(id => String(id) === String(song.id)))
            .filter(song => `${song.title} ${song.artist}`.toLowerCase().includes(addSearch.trim().toLowerCase()))
            .slice(0, 5)
            .map(song => (
              <button
                key={song.id}
                type="button"
                className="playlist-add-song-option"
                onClick={() => changeManualSongs([...manualSongIds, song.id])}
                disabled={actionLoading}
              >
                + {song.title} — {song.artist}
              </button>
            ))}
          <div className="playlist-edit-actions">
            <button type="button" onClick={() => setEditMode(false)}>{t('playlists.cancel')}</button>
            {isOwner && <button type="submit" disabled={actionLoading}>{t('playlists.saveChanges')}</button>}
          </div>
        </form>
      )}

      <div className="playlist-track-list" aria-busy={loading || actionLoading}>
        <div className="playlist-track-heading">
          <span># &nbsp; {t('playlists.trackTitle')}</span><span className="playlist-album-heading">{t('playlists.trackAlbum')}</span><span>{t('playlists.trackDuration')}</span><span />
        </div>
        {loading && <p className="playlist-status" role="status">{t('playlists.loading')}</p>}
        {loadError && (
          <p className="playlist-error" role="alert">
            {t(loadError)} <button type="button" onClick={() => setRetry(value => value + 1)}>{t('playlists.retry')}</button>
          </p>
        )}
        {filtered.map((song, index) => {
          const currentSong = useMusicStore.getState().currentSong;
          const isActive = String(currentSong?.id) === String(song.id);
          const isFav = favorites.some(id => String(id) === String(song.id));
          const songDownloaded = downloadedSongIds.includes(String(song.id));
          const songCover = song.coverUrl ? `${SERVER_URL}${song.coverUrl}` : null;
          const justQueued = queuedId === song.id;

          return (
            <div key={song.id || index} className={`playlist-track-row${isActive ? ' active' : ''}`}>
              <button type="button" className="playlist-track-main" onClick={() => playSelectedSong(song)} aria-label={`${t('playlists.playSong')}: ${song.title} — ${song.artist}`}>
                <span className="playlist-track-number" style={isActive ? { color } : undefined}>{isActive ? '▶' : index + 1}</span>
                {songCover
                  ? <img src={songCover} className="playlist-track-cover" alt="" loading="lazy" />
                  : <span className="playlist-track-cover playlist-track-cover-empty">♪</span>
                }
                <span className="playlist-track-copy">
                  <strong className={isActive ? 'active' : ''}>{song.title}</strong>
                  <small>{song.artist}</small>
                </span>
              </button>
              <span className="playlist-track-album" title={song.album || ''}>{song.album || '—'}</span>
              <span className="playlist-track-duration">
                {songDownloaded && <span title={t('songs.downloadedTooltip')}>⬇ </span>}
                {fmt(song.duration)}
              </span>
              <div className="playlist-track-actions">
                <button
                  type="button"
                  className={`playlist-track-action${justQueued ? ' active' : ''}`}
                  onClick={event => handleAddToQueue(song, event)}
                  title={t('playlists.addQueue')}
                  aria-label={`${t('playlists.addQueue')}: ${song.title}`}
                >
                  {justQueued ? '✓' : <PlaylistIcon name="queue" size={17} />}
                </button>
                <button
                  type="button"
                  className={`playlist-track-favorite${isFav ? ' active' : ''}`}
                  onClick={event => { event.stopPropagation(); toggleFavorite(song.id); }}
                  aria-label={`${isFav ? t('playlists.removeFavorite') : t('playlists.addFavorite')}: ${song.title}`}
                  aria-pressed={isFav}
                  title={isFav ? t('playlists.removeFavorite') : t('playlists.addFavorite')}
                >
                  {isFav ? '✓' : '+'}
                </button>
                {type === 'manual' && canEdit && editMode && (
                  <button
                    type="button"
                    className="playlist-track-action"
                    onClick={() => changeManualSongs(manualSongIds.filter(id => String(id) !== String(song.id)))}
                    aria-label={`${t('playlists.removeSong')}: ${song.title}`}
                    title={t('playlists.removeSong')}
                    disabled={actionLoading}
                  >
                    −
                  </button>
                )}
                <SongOptionsMenu
                  song={song}
                  isFavorite={isFav}
                  canRemove={type === 'manual' && canEdit}
                  onQueue={() => handleAddToQueue(song)}
                  onFavorite={() => toggleFavorite(song.id)}
                  onAddToPlaylist={() => setSongToAdd(song)}
                  onRemove={() => changeManualSongs(manualSongIds.filter(id => String(id) !== String(song.id)))}
                />
              </div>
            </div>
          );
        })}

        {!loading && filtered.length === 0 && (
          <div className="playlist-empty">
            <span>{search ? <SearchIcon size={40} /> : '♫'}</span>
            <p>
              {search ? t('playlists.noResults') : t('playlists.emptyList')}
            </p>
            <p className="hint">
              {search ? t('playlists.noResultsHint', search) : t('playlists.emptyListHint')}
            </p>
          </div>
        )}
        {type === 'folder' && hasMore && (
          <button type="button" className="playlist-load-more" onClick={loadMore} disabled={loadingMore}>
            {loadingMore ? t('playlists.loading') : t('playlists.loadMore')}
          </button>
        )}
        {actionLoading && <p className="playlist-status" role="status">{t('playlists.loading')}</p>}
      </div>
      {songToAdd && (
        <div className="playlist-add-target-overlay" onMouseDown={event => {
          if (event.target === event.currentTarget && !actionLoading) setSongToAdd(null);
        }}>
          <section className="playlist-add-target-dialog" role="dialog" aria-modal="true" aria-labelledby="playlist-add-target-title">
            <h2 id="playlist-add-target-title">{t('playlists.addToOther')}</h2>
            <div className="playlist-add-target-list">
              {editableTargetPlaylists.map(item => {
                const exists = (item.songs || []).some(id => String(id) === String(songToAdd.id));
                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={exists || actionLoading}
                    onClick={() => addSongToPlaylist(item)}
                  >
                    <span>{item.name}</span>
                    <span>{exists ? t('songs.alreadyInPlaylist') : '+'}</span>
                  </button>
                );
              })}
              {editableTargetPlaylists.length === 0 && (
                <p>{t('playlists.emptyOverall')}</p>
              )}
            </div>
            <button type="button" onClick={() => setSongToAdd(null)} disabled={actionLoading}>{t('playlists.cancel')}</button>
          </section>
        </div>
      )}
    </div>
  );
}

// ── Componente principal ─────────────────────────────────────
export default function PlaylistsView({ initialPlaylist, onInitialPlaylistOpened }) {
  const { playlists, songs, token } = useMusicStore(
    state => ({
      playlists: state.playlists, songs: state.songs,
      token: state.token,
    }),
    shallow
  );
  const { profile, createPlaylist, updatePlaylist, deletePlaylist, sharePlaylist, createCollaboratorInvite, addPlaylistCollaborator, removePlaylistCollaborator, uploadPlaylistCover } = useMusicStore(
    state => ({
      profile: state.profile, createPlaylist: state.createPlaylist, updatePlaylist: state.updatePlaylist,
      deletePlaylist: state.deletePlaylist, sharePlaylist: state.sharePlaylist,
      createCollaboratorInvite: state.createCollaboratorInvite,
      addPlaylistCollaborator: state.addPlaylistCollaborator, removePlaylistCollaborator: state.removePlaylistCollaborator,
      uploadPlaylistCover: state.uploadPlaylistCover,
    }),
    shallow
  );
  const { isPlaylistDownloaded } = useSettingsStore();
  const t = useT();
  const [detail, setDetail] = useState(null); // { type, playlist }
  const [smartPlaylists, setSmartPlaylists] = useState([]);
  const [smartLoading, setSmartLoading] = useState(true);
  const [smartSaving, setSmartSaving] = useState(false);
  const [smartError, setSmartError] = useState('');
  const [smartEditor, setSmartEditor] = useState(null);
  const [smartRetry, setSmartRetry] = useState(0);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [newPlaylistVisibility, setNewPlaylistVisibility] = useState('private');
  const [playlistError, setPlaylistError] = useState('');
  const [shareDialog, setShareDialog] = useState(null);
  const [coverPlaylistId, setCoverPlaylistId] = useState(null);
  const playlistCoverInputRef = useRef(null);
  const shareRequestId = useRef(0);

  const closeShareDialog = useCallback(() => {
    shareRequestId.current += 1;
    setShareDialog(null);
  }, []);

  useEffect(() => {
    if (!initialPlaylist) return;
    setDetail(initialPlaylist);
    onInitialPlaylistOpened?.();
  }, [initialPlaylist, onInitialPlaylistOpened]);

  useEffect(() => {
    if (detail?.type !== 'manual') return;
    const latest = playlists.find(playlist => playlist.id === detail.playlist.id);
    if (latest && latest !== detail.playlist) {
      setDetail(current => current?.playlist.id === latest.id ? { ...current, playlist: latest } : current);
    }
  }, [detail?.type, detail?.playlist?.id, detail?.playlist, playlists]);

  const createManualPlaylist = async event => {
    event.preventDefault();
    try {
      await createPlaylist(newPlaylistName.trim(), newPlaylistVisibility);
      setNewPlaylistName('');
      setPlaylistError('');
    } catch (error) {
      setPlaylistError(error.message || t('playlists.loadError'));
    }
  };

  const handlePlaylistCardAction = async (playlist, action) => {
    try {
      if (action === 'visibility') {
        await updatePlaylist(playlist.id, { visibility: playlist.visibility === 'public' ? 'private' : 'public' });
      } else if (action === 'share') {
        await shareManualPlaylist(playlist);
      } else if (action === 'collaborators') {
        await addCollaborator(playlist);
      } else if (action === 'invite') {
        await createInviteLink(playlist);
      } else if (action === 'removeCollaborator') {
        await removeCollaborator(playlist);
      } else if (action === 'rename') {
        const name = window.prompt(t('playlists.rename'), playlist.name);
        if (name?.trim()) await updatePlaylist(playlist.id, { name: name.trim() });
      } else if (action === 'cover') {
        setCoverPlaylistId(playlist.id);
        playlistCoverInputRef.current?.click();
      } else if (action === 'delete' && window.confirm(t('playlists.deleteConfirm', playlist.name))) {
        await deletePlaylist(playlist.id);
      }
      setPlaylistError('');
    } catch (error) {
      setPlaylistError(error.message || t('playlists.loadError'));
    }
  };

  const shareManualPlaylist = async playlist => {
    const requestId = ++shareRequestId.current;
    setShareDialog({ playlist, url: '', loading: true, copied: false, error: '' });
    try {
      const { shareUrl } = await sharePlaylist(playlist.id);
      if (requestId !== shareRequestId.current) return;
      if (typeof shareUrl !== 'string' || !shareUrl) throw new Error(t('playlists.loadError'));
      setShareDialog({ kind: 'copy', playlist, url: shareUrl, loading: false, copied: false, error: '' });
    } catch (error) {
      if (requestId !== shareRequestId.current) return;
      setShareDialog({
        playlist, url: '', loading: false, copied: false,
        error: error.message || t('playlists.loadError'),
      });
    }
  };

  const copyShareLink = async () => {
    if (!shareDialog?.url) return;
    const url = shareDialog.url;
    try {
      await writeClipboardText(url);
      setShareDialog(current => current?.url === url ? { ...current, copied: true, error: '' } : current);
    } catch (error) {
      setShareDialog(current => current?.url === url
        ? { ...current, copied: false, error: error.message || t('playlists.copyError') }
        : current);
    }
  };

  const addCollaborator = async playlist => {
    const username = window.prompt(t('playlists.collaboratorPrompt'));
    if (!username) return null;
    const permission = window.confirm(t('playlists.collaboratorEditPrompt')) ? 'edit' : 'view';
    return addPlaylistCollaborator(playlist.id, username, permission);
  };

  const createInviteLink = async playlist => {
    const permission = window.confirm(t('playlists.invitePermissionPrompt')) ? 'edit' : 'view';
    const requestId = ++shareRequestId.current;
    setShareDialog({ kind: 'collaborator', playlist, url: '', loading: true, copied: false, error: '' });
    try {
      const { inviteUrl } = await createCollaboratorInvite(playlist.id, permission);
      if (requestId !== shareRequestId.current) return;
      if (typeof inviteUrl !== 'string' || !inviteUrl) throw new Error(t('playlists.loadError'));
      setShareDialog({ kind: 'collaborator', playlist, url: inviteUrl, loading: false, copied: false, error: '' });
    } catch (error) {
      if (requestId !== shareRequestId.current) return;
      setShareDialog({ kind: 'collaborator', playlist, url: '', loading: false, copied: false, error: error.message || t('playlists.loadError') });
    }
  };

  const removeCollaborator = async playlist => {
    const username = window.prompt(t('playlists.removeCollaboratorPrompt'));
    if (!username) return null;
    return removePlaylistCollaborator(playlist.id, username.trim());
  };

  const updatePlaylistInDetail = async (playlistId, updates) => {
    const updated = await updatePlaylist(playlistId, updates);
    setDetail(current => current?.playlist.id === playlistId ? { ...current, playlist: updated } : current);
    return updated;
  };

  const uploadPlaylistCoverInDetail = async (playlistId, file) => {
    const result = await uploadPlaylistCover(playlistId, file);
    setDetail(current => current?.playlist.id === playlistId
      ? { ...current, playlist: { ...current.playlist, coverUrl: result.coverUrl } }
      : current);
    return result;
  };

  useEffect(() => {
    let cancelled = false;
    if (!token) return undefined;
    setSmartLoading(true);
    setSmartError('');
    pcFetchSmartPlaylists(token)
      .then(items => {
        if (!cancelled) setSmartPlaylists(Array.isArray(items) ? items : []);
      })
      .catch(error => {
        if (!cancelled) setSmartError(error.message || 'playlists.loadError');
      })
      .finally(() => {
        if (!cancelled) setSmartLoading(false);
      });
    return () => { cancelled = true; };
  }, [token, smartRetry]);

  const saveSmartPlaylist = async definition => {
    setSmartSaving(true);
    setSmartError('');
    try {
      const saved = smartEditor?.id
        ? await pcUpdateSmartPlaylist(token, smartEditor.id, definition)
        : await pcCreateSmartPlaylist(token, definition);
      setSmartPlaylists(current => (
        smartEditor?.id
          ? current.map(item => item.id === saved.id ? saved : item)
          : [saved, ...current]
      ));
      setSmartEditor(null);
    } catch (error) {
      setSmartError(error.message || 'playlists.loadError');
    } finally {
      setSmartSaving(false);
    }
  };

  const deleteSmartPlaylist = async playlist => {
    if (!window.confirm(t('playlists.smartDeleteConfirm', playlist.name))) return;
    setSmartError('');
    try {
      await pcDeleteSmartPlaylist(token, playlist.id);
      setSmartPlaylists(current => current.filter(item => item.id !== playlist.id));
    } catch (error) {
      setSmartError(error.message || 'playlists.loadError');
    }
  };

  if (detail) {
    return (
      <>
        <PlaylistDetail
          playlist={detail.playlist}
          type={detail.type}
          songs={songs}
          isDownloaded={detail.type !== 'smart' && isPlaylistDownloaded(detail.playlist.id)}
          token={token}
          username={profile?.username}
          canEdit={detail.type === 'manual' && (
            detail.playlist.userId === profile?.id ||
            detail.playlist.collaborators?.some(item => item.userId === profile?.id && item.permission === 'edit')
          )}
          isOwner={detail.type === 'manual' && detail.playlist.userId === profile?.id}
          onUpdatePlaylist={updatePlaylistInDetail}
          onDeletePlaylist={deletePlaylist}
          onSharePlaylist={shareManualPlaylist}
          onAddCollaborator={addCollaborator}
          onCreateCollaboratorInvite={createInviteLink}
          onRemoveCollaborator={removeCollaborator}
          onUploadPlaylistCover={uploadPlaylistCoverInDetail}
          onBack={() => setDetail(null)}
        />
        {shareDialog && <SharePlaylistDialog dialog={shareDialog} onClose={closeShareDialog} onCopy={copyShareLink} t={t} />}
      </>
    );
  }

  if (smartEditor) {
    return (
      <>
      <div style={styles.container}>
        <SmartPlaylistEditor
          key={smartEditor.id || 'new'}
          playlist={smartEditor.id ? smartEditor : null}
          saving={smartSaving}
          onCancel={() => { setSmartEditor(null); setSmartError(''); }}
          onSave={saveSmartPlaylist}
        />
        {smartError && <p style={styles.smartError} role="alert">{smartError}</p>}
      </div>
      {shareDialog && <SharePlaylistDialog dialog={shareDialog} onClose={closeShareDialog} onCopy={copyShareLink} t={t} />}
      </>
    );
  }

  return (
    <div style={styles.container}>
      <div style={styles.header}>
        <h1 style={styles.title}>{t('playlists.title')}</h1>
        <div style={styles.headerActions}>
          <span style={styles.sub}>{t('playlists.count', playlists.length)}</span>
        </div>
        <form onSubmit={createManualPlaylist} style={styles.createPlaylistForm}>
          <input
            value={newPlaylistName}
            onChange={event => setNewPlaylistName(event.target.value)}
            placeholder={t('playlists.newName')}
            maxLength={255}
            style={styles.smartInput}
          />
          <select value={newPlaylistVisibility} onChange={event => setNewPlaylistVisibility(event.target.value)} style={styles.smartInput}>
            <option value="private">{t('playlists.private')}</option>
            <option value="public">{t('playlists.public')}</option>
          </select>
          <button type="submit" style={styles.smartPrimaryBtn} disabled={!newPlaylistName.trim()}>{t('playlists.create')}</button>
        </form>
        <input
          ref={playlistCoverInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          hidden
          onChange={event => {
            const file = event.target.files?.[0];
            if (file && coverPlaylistId) {
              uploadPlaylistCover(coverPlaylistId, file)
                .catch(error => setPlaylistError(error.message || t('playlists.loadError')))
                .finally(() => setCoverPlaylistId(null));
            }
            event.target.value = '';
          }}
        />
        {playlistError && <p style={styles.smartError} role="alert">{playlistError}</p>}
      </div>

      {playlists.length > 0 && (
        <section style={styles.section}>
          <h3 style={styles.sectionTitle}>{t('playlists.mine')}</h3>
          <div style={styles.grid}>
            {playlists.map(pl => {
              const isOwner = pl.userId === profile?.id;
              return (
                <div key={pl.id} style={styles.managedPlaylist}>
                  <div className="playlist-card-shell">
                    <PlaylistCard playlist={pl} type="manual" isDownloaded={isPlaylistDownloaded(pl.id)} onClick={() => setDetail({ type: 'manual', playlist: pl })} />
                    {isOwner && <PlaylistCardMenu playlist={pl} onAction={action => handlePlaylistCardAction(pl, action)} />}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {playlists.length === 0 && (
        <div style={styles.empty}>
          <span style={{ fontSize: 56 }}>🎶</span>
          <p style={{ color: 'var(--text)', fontSize: 20, fontWeight: 700, margin: '16px 0 8px' }}>{t('playlists.emptyOverall')}</p>
          <p style={{ color: 'var(--text-dim)', fontSize: 14 }}>{t('playlists.emptyOverallHint')}</p>
        </div>
      )}
    </div>
  );
}

const styles = {
  container: { padding: '0 0 40px 0' },
  header: { padding: '28px 28px 8px' },
  title: { fontSize: 28, fontWeight: 800, color: 'var(--text)', letterSpacing: -0.5, margin: '0 0 4px' },
  sub: { fontSize: 13, color: 'var(--text-secondary)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: 1 },
  headerActions: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16 },
  createPlaylistForm: { display: 'flex', gap: 8, padding: '0 24px', margin: '12px 0', alignItems: 'center' },
  managedPlaylist: { display: 'flex', flexDirection: 'column', gap: 6 },
  playlistActions: { display: 'flex', flexWrap: 'wrap', gap: 4 },
  manageBtn: { background: 'var(--bg3)', color: 'var(--text-secondary)', border: '1px solid var(--border)', borderRadius: 6, padding: '5px 7px', cursor: 'pointer', fontSize: 11 },
  addSongsBox: { display: 'flex', flexDirection: 'column', gap: 6, padding: '10px 24px', background: 'var(--bg2)' },
  addSongOption: { padding: '8px 10px', textAlign: 'left', color: 'var(--text)', background: 'var(--bg3)', border: '1px solid var(--border)', borderRadius: 6, cursor: 'pointer' },
  section: { padding: '0 24px', marginBottom: 8 },
  sectionTitle: { color: 'var(--text-secondary)', fontSize: 14, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 1, margin: '20px 0 12px' },
  grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 18 },
  smartGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 12 },
  smartCard: { display: 'flex', alignItems: 'center', gap: 8, padding: 10, border: '1px solid var(--border-strong)', borderRadius: 12, background: 'var(--bg3)' },
  smartCardOpen: { display: 'flex', alignItems: 'center', gap: 12, flex: 1, minWidth: 0, padding: 6, color: 'inherit', textAlign: 'left', background: 'transparent', border: 0, cursor: 'pointer' },
  smartIcon: { display: 'flex', alignItems: 'center', justifyContent: 'center', width: 42, height: 42, flexShrink: 0, borderRadius: 10, background: '#1ed76022', color: '#1ed760', fontSize: 24 },
  smartCardInfo: { display: 'flex', flexDirection: 'column', minWidth: 0, gap: 4 },
  smartCardActions: { display: 'flex', gap: 6, flexShrink: 0 },
  smartEmpty: { color: 'var(--text-secondary)', fontSize: 14, margin: '4px 0' },
  smartOfflineNotice: { color: 'var(--text-secondary)', fontSize: 14, lineHeight: 1.5, margin: '0 0 12px', padding: '9px 12px', borderLeft: '3px solid #1ed760', background: 'var(--bg2)' },
  smartError: { color: 'var(--text)', fontSize: 14, margin: '8px 0', padding: 10, border: '1px solid #b42318', borderRadius: 8 },
  smartForm: { maxWidth: 720, margin: '24px auto', padding: 24, background: 'var(--bg2)', border: '1px solid var(--border-strong)', borderRadius: 14, display: 'flex', flexDirection: 'column', gap: 14 },
  smartFormTitle: { color: 'var(--text)', fontSize: 22, margin: 0 },
  smartLabel: { display: 'flex', flexDirection: 'column', gap: 6, color: 'var(--text-secondary)', fontSize: 14, fontWeight: 700 },
  smartInput: { width: '100%', minWidth: 0, padding: '9px 10px', color: 'var(--text)', background: 'var(--bg3)', border: '1px solid var(--border-strong)', borderRadius: 8, fontSize: 14 },
  smartFieldset: { display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0, padding: 14, border: '1px solid var(--border-strong)', borderRadius: 10 },
  smartLegend: { color: 'var(--text)', fontSize: 14, fontWeight: 700, padding: '0 5px' },
  smartRule: { display: 'flex', alignItems: 'center', gap: 8 },
  smartValueLabel: { display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-secondary)', fontSize: 13, whiteSpace: 'nowrap' },
  smartNumber: { width: 88, padding: '8px 9px', color: 'var(--text)', background: 'var(--bg3)', border: '1px solid var(--border-strong)', borderRadius: 8, fontSize: 14 },
  smartRemoveRule: { padding: '8px 10px', color: 'var(--text-secondary)', background: 'transparent', border: '1px solid var(--border-strong)', borderRadius: 8, cursor: 'pointer' },
  smartOptions: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 },
  smartFormActions: { display: 'flex', justifyContent: 'flex-end', gap: 8 },
  smartPrimaryBtn: { padding: '9px 14px', color: '#07130b', background: '#1ed760', border: 0, borderRadius: 18, fontSize: 13, fontWeight: 800, cursor: 'pointer' },
  smartSecondaryBtn: { padding: '8px 12px', color: 'var(--text-secondary)', background: 'var(--bg3)', border: '1px solid var(--border-strong)', borderRadius: 16, fontSize: 13, fontWeight: 700, cursor: 'pointer' },
  smartDangerBtn: { padding: '8px 12px', color: 'var(--text)', background: 'transparent', border: '1px solid #b42318', borderRadius: 16, fontSize: 12, fontWeight: 700, cursor: 'pointer' },
  visuallyHidden: { position: 'absolute', width: 1, height: 1, padding: 0, margin: -1, overflow: 'hidden', clip: 'rect(0, 0, 0, 0)', whiteSpace: 'nowrap', border: 0 },

  card: {
    background: 'var(--bg3)', borderRadius: 14,
    overflow: 'hidden', cursor: 'pointer',
    border: '1px solid var(--border-strong)', transition: 'transform 0.15s, background 0.15s',
    position: 'relative', padding: 0, color: 'inherit', font: 'inherit', textAlign: 'left', width: '100%',
  },
  cardCover: { height: 160, display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', position: 'relative' },
  cardDownloadBadge: {
    position: 'absolute', top: 8, right: 8,
    background: 'rgba(0,0,0,0.65)', color: '#1ed760',
    width: 24, height: 24, borderRadius: '50%',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    fontSize: 12, lineHeight: 1,
  },
  cardInfo: { padding: '12px 14px' },
  cardName: { display: 'block', color: 'var(--text)', fontSize: 14, fontWeight: 700, marginBottom: 3, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  cardMeta: { color: 'var(--text-secondary)', fontSize: 14 },
  cardAccent: { height: 3 },

  // Detail
  detailContainer: { display: 'flex', flexDirection: 'column' },
  hero: { position: 'relative', height: 220, overflow: 'hidden', flexShrink: 0 },
  heroCover: { width: '100%', height: '100%', objectFit: 'cover' },
  heroOverlay: {
    position: 'absolute', inset: 0,
    background: 'linear-gradient(to bottom, rgba(0,0,0,0.3) 0%, rgba(0,0,0,0.85) 100%)',
    display: 'flex', flexDirection: 'column', justifyContent: 'space-between',
    padding: 20,
  },
  backBtn: {
    alignSelf: 'flex-start', background: 'rgba(0,0,0,0.5)',
    border: 'none', borderRadius: 20, padding: '6px 14px',
    color: '#1ed760', fontSize: 14, fontWeight: 700, cursor: 'pointer',
  },
  heroInfo: {},
  heroTitle: { color: '#ffffff', fontSize: 24, fontWeight: 800, margin: '0 0 4px', letterSpacing: -0.5, textShadow: '0 1px 4px rgba(0,0,0,0.4)' },
  heroMeta: { color: '#ffffff', fontSize: 14 },

  actionRow: { display: 'flex', alignItems: 'center', gap: 10, padding: '14px 20px 6px', flexWrap: 'wrap' },
  shuffleBtn: {
    background: 'none', borderRadius: 20, padding: '8px 16px',
    fontSize: 13, fontWeight: 700, cursor: 'pointer', border: '1px solid',
  },
  playAllBtn: {
    border: 'none', borderRadius: 20, padding: '8px 20px',
    color: '#000', fontSize: 13, fontWeight: 800, cursor: 'pointer',
  },
  queueAllBtn: {
    background: 'none', border: '1px solid var(--border-strong)', borderRadius: 20,
    padding: '8px 16px', color: 'var(--text-muted)', fontSize: 13, fontWeight: 700, cursor: 'pointer',
  },
  searchToggleBtn: {
    border: '1px solid', borderRadius: 20, padding: '8px 12px',
    fontSize: 14, cursor: 'pointer', color: 'var(--text)',
  },

  searchBox: {
    display: 'flex', alignItems: 'center',
    background: 'var(--bg4)', borderRadius: 10,
    margin: '4px 20px', padding: '0 14px',
    border: '1px solid var(--border-strong)',
  },
  searchInput: {
    flex: 1, background: 'none', border: 'none', outline: 'none',
    color: 'var(--text)', fontSize: 15, padding: '12px 0',
  },
  status: { color: 'var(--text-secondary)', fontSize: 14, padding: '12px 20px' },
  error: { color: '#ff8b8b', fontSize: 14, padding: '12px 20px' },
  retryBtn: { color: 'var(--text)', background: 'transparent', border: '1px solid currentColor', borderRadius: 12, padding: '4px 10px', cursor: 'pointer' },
  clearBtn: { background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-dim)', fontSize: 14 },

  songList: { paddingBottom: 40 },
  songRow: {
    display: 'flex', alignItems: 'center',
    padding: '9px 20px', margin: '1px 8px',
    borderRadius: 8, cursor: 'pointer', transition: 'background 0.1s',
  },
  songPlay: {
    display: 'flex', alignItems: 'center', flex: 1, minWidth: 0,
    background: 'transparent', border: 0, color: 'inherit', font: 'inherit',
    textAlign: 'left', cursor: 'pointer', padding: 0,
  },
  songRowActive: { background: 'var(--bg3)' },
  idx: { width: 28, color: 'var(--text-dim)', fontSize: 13, textAlign: 'center', fontWeight: 600, flexShrink: 0 },
  songCover: { width: 44, height: 44, borderRadius: 6, marginRight: 12, objectFit: 'cover', flexShrink: 0 },
  songCoverEmpty: {
    width: 44, height: 44, borderRadius: 6, marginRight: 12,
    background: 'var(--bg3)', display: 'flex', alignItems: 'center', justifyContent: 'center',
    fontSize: 18, color: 'var(--text-faint)', flexShrink: 0,
  },
  songMeta: { flex: 1, display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 },
  titleRow: { display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 },
  songTitle: { color: 'var(--text-secondary)', fontSize: 15, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  songArtist: { color: 'var(--text-secondary)', fontSize: 13 },
  downloadedDot: { color: '#1ed760', fontSize: 11, flexShrink: 0 },
  favBtn: { background: 'none', border: 'none', cursor: 'pointer', padding: '6px 8px' },
  loadMoreBtn: {
    display: 'block', margin: '16px auto', padding: '10px 20px',
    color: 'var(--text)', background: 'var(--bg3)', border: '1px solid var(--border-strong)',
    borderRadius: 20, cursor: 'pointer', fontSize: 14, fontWeight: 700,
  },

  empty: { display: 'flex', flexDirection: 'column', alignItems: 'center', paddingTop: 80 },
};
