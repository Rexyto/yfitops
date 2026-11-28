import React, { useEffect, useRef, useState } from 'react';
import useMusicStore from '../store/MusicStore';
import { useT } from '../i18n';
import { pcFetchAllFolderPlaylistSongs, pcFetchFolderPlaylistSongs, SERVER_URL } from '../api';
import { useTvBack } from '../tv/backStack';
import { fmtDuration as fmt, fmtTotalDuration as fmtTotal } from '../tv/format';

// Ancho/alto fijo de tarjeta (se usa tanto en el layout como en la portada).
const CARD_WIDTH = 300;

function SearchIcon({ size = 20 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="10.8" cy="10.8" r="6.8" stroke="currentColor" strokeWidth="1.8" />
      <path d="m16 16 4.2 4.2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

// ── Tarjeta de playlist ─────────────────────────────────────
// IMPORTANTE — dos cosas a propósito, por compatibilidad con la TV real:
//  1) El contenedor de la rejilla es un FLEXBOX con "flex-wrap", NO un
//     CSS Grid. El navegador de una Tizen 4.x es un Chromium ~56, y el
//     soporte de "display: grid" en Chromium llegó en la versión 57 —
//     justo la siguiente. En la TV de verdad, un grid así puede caer a
//     bloque normal y las tarjetas se apilan una debajo de otra (aunque
//     en un navegador de PC moderno se vea perfecto). Flexbox lleva
//     soportado desde mucho antes, así que es la opción segura aquí.
//  2) La portada usa un alto FIJO en vez de "aspect-ratio: 1" — esa
//     propiedad tampoco existe hasta Chrome 88, muy por encima de lo que
//     trae la TV. Con ancho y alto fijos la portada es cuadrada siempre,
//     sin depender de ninguna propiedad CSS moderna.
function PlaylistCard({ playlist, type, onClick }) {
  const color = playlist.coverColor || '#1DB954';
  const cover = playlist.coverUrl ? `${SERVER_URL}${playlist.coverUrl}` : null;
  const count = type === 'folder' ? (playlist.songCount ?? 0) : (playlist.songs?.length ?? 0);
  const t = useT();

  return (
    <button type="button" style={styles.card} onClick={onClick} aria-label={`${playlist.name}, ${t('playlists.songCount', count)}`}>
      <div style={{ ...styles.cardCover, background: cover ? undefined : color + '22', border: `1px solid ${color}33` }}>
        {cover
          ? <img src={cover} style={{ width: '100%', height: '100%', objectFit: 'cover' }} alt="" loading="lazy" />
          : <span style={{ fontSize: 64, color }}>🎶</span>
        }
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

function PlaylistArtwork({ cover, songs, style }) {
  if (cover) return <img src={cover} style={style} alt="" />;
  const covers = songs.filter(song => song.coverUrl).slice(0, 4);
  if (!covers.length) {
    return <div style={{ ...style, background: 'var(--bg3)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 110 }}>♪</div>;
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
function PlaylistDetail({ playlist, type, songs, onBack, token, canEdit, onUpdatePlaylist }) {
  const { playSong, playShuffle, toggleFavorite, favorites, addToQueue, addManyToQueue, currentSong } = useMusicStore();
  const t = useT();
  const [search, setSearch] = useState('');
  const [addSearch, setAddSearch] = useState('');
  const [manualSongIds, setManualSongIds] = useState(playlist.songs || []);
  const [searchVisible, setSearchVisible] = useState(false);
  const [queuedId, setQueuedId] = useState(null);
  const [folderSongs, setFolderSongs] = useState([]);
  const [total, setTotal] = useState(playlist.songCount || 0);
  const [nextOffset, setNextOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(type === 'folder');
  const [loadingMore, setLoadingMore] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [folderSearch, setFolderSearch] = useState('');
  const [retry, setRetry] = useState(0);
  const requestId = useRef(0);

  // Atrás en el mando vuelve a la lista de colecciones.
  useTvBack(onBack);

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

  const manualSongs = type === 'manual'
    ? manualSongIds.map(id => songs.find(song => String(song.id) === String(id))).filter(Boolean)
    : [];
  const allSongs = type === 'folder' ? folderSongs : manualSongs;
  const filtered = type !== 'folder' && search.trim()
    ? allSongs.filter(s =>
        s.title?.toLowerCase().includes(search.toLowerCase()) ||
        s.artist?.toLowerCase().includes(search.toLowerCase())
      )
    : allSongs;

  const color = playlist.coverColor || '#1ed760';
  const cover = playlist.coverUrl ? `${SERVER_URL}${playlist.coverUrl}` : null;

  const handleAddToQueue = (song, e) => {
    e.stopPropagation();
    addToQueue(song);
    setQueuedId(song.id);
    setTimeout(() => setQueuedId(null), 900);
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
      playSong(playlistSongs.find(item => item.id === song.id) || song, playlistSongs);
    } catch {
      setLoadError('playlists.loadError');
    } finally {
      setActionLoading(false);
    }
  };

  const runPlaylistAction = async (action) => {
    setActionLoading(true);
    try {
      const playlistSongs = await getActionSongs();
      if (playlistSongs.length) action(playlistSongs);
    } catch {
      setLoadError('playlists.loadError');
    } finally {
      setActionLoading(false);
    }
  };

  return (
    <div style={styles.detailContainer}>
      {/* Hero */}
      <div style={styles.hero}>
        <PlaylistArtwork cover={cover} songs={allSongs} style={styles.heroCover} />
        <div style={styles.heroOverlay}>
          <button style={styles.backBtn} onClick={onBack} autoFocus>{t('playlists.back')}</button>
          <div style={styles.heroInfo}>
            <h2 style={styles.heroTitle}>{playlist.name}</h2>
            <div style={styles.ownerRow}>
              {playlist.ownerAvatarUrl
                ? <img src={`${SERVER_URL}${playlist.ownerAvatarUrl}`} alt="" style={styles.memberAvatar} />
                : <span style={styles.memberFallback}>{String(playlist.ownerUsername || 'Y').slice(0, 1).toUpperCase()}</span>}
              <strong style={styles.ownerName}>{playlist.ownerUsername || 'YFitops'}</strong>
              {(playlist.collaborators || []).map(collaborator => (
                <span key={collaborator.userId} style={styles.member}>
                  {collaborator.avatarUrl
                    ? <img src={`${SERVER_URL}${collaborator.avatarUrl}`} alt="" style={styles.memberAvatar} />
                    : <span style={styles.memberFallback}>{String(collaborator.username || '?').slice(0, 1).toUpperCase()}</span>}
                  <strong style={styles.ownerName}>{collaborator.username}</strong>
                </span>
              ))}
            </div>
            <span style={styles.heroMeta}>
              {t('playlists.songCount', type === 'folder' ? total : filtered.length)}
              {playlist.totalDuration ? ` · ${fmtTotal(playlist.totalDuration)}` : ''}
            </span>
          </div>
        </div>
      </div>

      {/* Acciones */}
      <div style={styles.actionRow}>
        <button style={{ ...styles.shuffleBtn, borderColor: color + '66', color }} onClick={() => runPlaylistAction(playShuffle)} disabled={actionLoading}>
          {t('playlists.shuffle')}
        </button>
        <button style={{ ...styles.playAllBtn, background: color }} onClick={() => runPlaylistAction(list => playSong(list[0], list))} disabled={actionLoading}>
          {t('playlists.play')}
        </button>
        <button
          style={styles.queueAllBtn}
          onClick={() => runPlaylistAction(addManyToQueue)}
          disabled={actionLoading}
        >
          {t('playlists.addQueue')}
        </button>
        <button
          style={{ ...styles.searchToggleBtn, background: searchVisible ? color + '22' : 'transparent', borderColor: color + '44' }}
          onClick={() => { setSearchVisible(v => !v); setSearch(''); }}
          title={t('playlists.search')}
          aria-label={t('playlists.search')}
          aria-pressed={searchVisible}
        >
          <SearchIcon />
        </button>
      </div>

      {/* Barra de búsqueda */}
      {searchVisible && (
        <div style={styles.searchBox}>
          <span style={{ display: 'flex', color: 'var(--text-dim)', marginRight: 14 }}><SearchIcon /></span>
          <input
            style={styles.searchInput}
            placeholder={t('playlists.searchPlaceholder')}
            aria-label={t('playlists.searchPlaceholder')}
            value={search}
            onChange={e => setSearch(e.target.value)}
            autoFocus
          />
          {search && <button type="button" style={styles.clearBtn} onClick={() => setSearch('')} aria-label={t('playlists.clearSearch')}>✕</button>}
        </div>
      )}

      {type === 'manual' && canEdit && (
        <div style={styles.addSongsBox}>
          <input
            style={styles.searchInput}
            placeholder={t('playlists.addSongs')}
            aria-label={t('playlists.addSongs')}
            value={addSearch}
            onChange={event => setAddSearch(event.target.value)}
          />
          {addSearch.trim() && songs
            .filter(song => !manualSongIds.some(id => String(id) === String(song.id)))
            .filter(song => `${song.title} ${song.artist}`.toLowerCase().includes(addSearch.trim().toLowerCase()))
            .slice(0, 5)
            .map(song => (
              <button
                key={song.id}
                type="button"
                style={styles.addSongOption}
                onClick={() => changeManualSongs([...manualSongIds, song.id])}
                disabled={actionLoading}
              >
                + {song.title} — {song.artist}
              </button>
            ))}
        </div>
      )}

      {/* Canciones */}
      <div style={styles.songList} aria-busy={loading || actionLoading}>
        {loading && <p style={styles.status} role="status">{t('playlists.loading')}</p>}
        {loadError && (
          <p style={styles.error} role="alert">
            {t(loadError)} <button type="button" style={styles.retryBtn} onClick={() => setRetry(value => value + 1)}>{t('playlists.retry')}</button>
          </p>
        )}
        {filtered.map((song, index) => {
          const isActive = currentSong?.id === song.id;
          const isFav = favorites.includes(song.id);
          const songCover = song.coverUrl ? `${SERVER_URL}${song.coverUrl}` : null;
          const justQueued = queuedId === song.id;

          return (
            <div
              key={song.id || index}
              style={{ ...styles.songRow, ...(isActive ? styles.songRowActive : {}) }}
            >
              <button type="button" style={styles.songPlay} onClick={() => playSelectedSong(song)} aria-label={`${t('playlists.playSong')}: ${song.title} — ${song.artist}`}>
                <span style={{ ...styles.idx, ...(isActive ? { color } : {}) }}>{isActive ? '▶' : index + 1}</span>
                {songCover
                  ? <img src={songCover} style={styles.songCover} alt="" loading="lazy" />
                  : <div style={styles.songCoverEmpty}>♪</div>
                }
                <span style={styles.songMeta}>
                  <span style={styles.titleRow}>
                    <span style={{ ...styles.songTitle, ...(isActive ? { color } : {}) }}>{song.title}</span>
                  </span>
                  <span style={styles.songArtist}>{song.artist} · {fmt(song.duration)}</span>
                </span>
              </button>
              <button
                type="button"
                style={styles.favBtn}
                onClick={e => handleAddToQueue(song, e)}
                title={t('playlists.addQueue')}
                aria-label={`${t('playlists.addQueue')}: ${song.title}`}
              >
                <span style={{ color: justQueued ? '#1ed760' : 'var(--text-dim)', fontSize: 26 }}>
                  {justQueued ? '✓' : '+'}
                </span>
              </button>
              {type === 'manual' && canEdit && (
                <button
                  type="button"
                  style={styles.favBtn}
                  onClick={() => changeManualSongs(manualSongIds.filter(id => String(id) !== String(song.id)))}
                  aria-label={`${t('playlists.removeSong')}: ${song.title}`}
                  disabled={actionLoading}
                >
                  <span style={{ color: 'var(--text-dim)', fontSize: 20 }}>✕</span>
                </button>
              )}
              <button
                type="button"
                style={styles.favBtn}
                onClick={e => { e.stopPropagation(); toggleFavorite(song.id); }}
                aria-label={`${isFav ? t('playlists.removeFavorite') : t('playlists.addFavorite')}: ${song.title}`}
                aria-pressed={isFav}
              >
                <span style={{ color: isFav ? '#1ed760' : 'var(--text-dim)', fontSize: 26 }}>{isFav ? '♥' : '♡'}</span>
              </button>
            </div>
          );
        })}

        {!loading && filtered.length === 0 && (
          <div style={styles.empty}>
            <span style={{ display: 'flex', fontSize: 56, color: 'var(--text-dim)' }}>{search ? <SearchIcon size={56} /> : '📭'}</span>
            <p style={{ color: 'var(--text)', fontWeight: 700, margin: '16px 0 4px', fontSize: 21 }}>
              {search ? t('playlists.noResults') : t('playlists.emptyList')}
            </p>
            <p style={{ color: 'var(--text-dim)', fontSize: 17 }}>
              {search ? t('playlists.noResultsHint', search) : t('playlists.emptyListHint')}
            </p>
          </div>
        )}
        {type === 'folder' && hasMore && (
          <button type="button" style={styles.loadMoreBtn} onClick={loadMore} disabled={loadingMore}>
            {loadingMore ? t('playlists.loading') : t('playlists.loadMore')}
          </button>
        )}
        {actionLoading && <p style={styles.status} role="status">{t('playlists.loading')}</p>}
      </div>
    </div>
  );
}

// ── Componente principal ─────────────────────────────────────
export default function PlaylistsView() {
  const {
    playlists, songs, token, profile, createPlaylist, updatePlaylist,
    deletePlaylist, sharePlaylist, createCollaboratorInvite, addPlaylistCollaborator, removePlaylistCollaborator, uploadPlaylistCover,
  } = useMusicStore();
  const t = useT();
  const [detail, setDetail] = useState(null); // { type, playlist }
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [newPlaylistVisibility, setNewPlaylistVisibility] = useState('private');
  const [playlistError, setPlaylistError] = useState('');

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

  const addCollaborator = async playlist => {
    const username = window.prompt(t('playlists.collaboratorPrompt'));
    if (!username) return;
    const permission = window.confirm(t('playlists.collaboratorEditPrompt')) ? 'edit' : 'view';
    try {
      await addPlaylistCollaborator(playlist.id, username, permission);
      setPlaylistError('');
    } catch (error) {
      setPlaylistError(error.message || t('playlists.loadError'));
    }
  };

  const removeCollaborator = async playlist => {
    const username = window.prompt(t('playlists.removeCollaboratorPrompt'));
    if (!username) return;
    try {
      await removePlaylistCollaborator(playlist.id, username.trim());
      setPlaylistError('');
    } catch (error) {
      setPlaylistError(error.message || t('playlists.loadError'));
    }
  };

  const shareManualPlaylist = async playlist => {
    try {
      const { shareUrl } = await sharePlaylist(playlist.id);
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        window.alert(t('playlists.linkCopied', shareUrl));
      } else {
        window.prompt(t('playlists.linkCopied', shareUrl), shareUrl);
      }
    } catch (error) {
      setPlaylistError(error.message || t('playlists.loadError'));
    }
  };

  const shareCollaboratorInvite = async playlist => {
    try {
      const permission = window.confirm(t('playlists.invitePermissionPrompt')) ? 'edit' : 'view';
      const { inviteUrl } = await createCollaboratorInvite(playlist.id, permission);
      if (!inviteUrl) throw new Error(t('playlists.loadError'));
      try {
        await navigator.clipboard.writeText(inviteUrl);
        window.alert(t('playlists.linkCopied', inviteUrl));
      } catch {
        window.prompt(t('playlists.linkCopied', inviteUrl), inviteUrl);
      }
    } catch (error) {
      setPlaylistError(error.message || t('playlists.loadError'));
    }
  };

  if (detail) {
    const canEdit = detail.type === 'manual' && (
      detail.playlist.userId === profile?.id ||
      detail.playlist.collaborators?.some(item => item.userId === profile?.id && item.permission === 'edit')
    );
    return (
      <PlaylistDetail
        playlist={detail.playlist}
        type={detail.type}
        songs={songs}
        onBack={() => setDetail(null)}
        token={token}
        canEdit={canEdit}
        onUpdatePlaylist={updatePlaylist}
      />
    );
  }

  return (
    <div style={styles.container}>
      <div style={styles.header}>
        <h1 style={styles.title}>{t('playlists.title')}</h1>
        <span style={styles.sub}>{t('playlists.count', playlists.length)}</span>
        <form onSubmit={createManualPlaylist} style={styles.createPlaylistForm}>
          <input
            value={newPlaylistName}
            onChange={event => setNewPlaylistName(event.target.value)}
            placeholder={t('playlists.newName')}
            maxLength={255}
            style={styles.createInput}
          />
          <select value={newPlaylistVisibility} onChange={event => setNewPlaylistVisibility(event.target.value)} style={styles.createInput}>
            <option value="private">{t('playlists.private')}</option>
            <option value="public">{t('playlists.public')}</option>
          </select>
          <button type="submit" style={styles.createButton} disabled={!newPlaylistName.trim()}>{t('playlists.create')}</button>
        </form>
        {playlistError && <p style={styles.error} role="alert">{playlistError}</p>}
      </div>

      {playlists.length > 0 && (
        <section style={styles.section}>
          <h3 style={styles.sectionTitle}>{t('playlists.mine')}</h3>
          <div style={styles.grid}>
            {playlists.map(pl => {
              const isOwner = pl.userId === profile?.id;
              return (
                <div key={pl.id} style={styles.managedPlaylist}>
                  <PlaylistCard playlist={pl} type="manual" onClick={() => setDetail({ type: 'manual', playlist: pl })} />
                  {isOwner && (
                    <div style={styles.playlistActions}>
                      <button type="button" style={styles.manageButton} onClick={() => updatePlaylist(pl.id, { visibility: pl.visibility === 'public' ? 'private' : 'public' }).catch(error => setPlaylistError(error.message))}>
                        {pl.visibility === 'public' ? t('playlists.makePrivate') : t('playlists.makePublic')}
                      </button>
                      <button type="button" style={styles.manageButton} onClick={() => shareManualPlaylist(pl)}>{t('playlists.share')}</button>
                      <button type="button" style={styles.manageButton} onClick={() => addCollaborator(pl)}>{t('playlists.collaborators')}</button>
                      <button type="button" style={styles.manageButton} onClick={() => shareCollaboratorInvite(pl)}>{t('playlists.inviteLink')}</button>
                      <button type="button" style={styles.manageButton} onClick={() => removeCollaborator(pl)}>{t('playlists.removeCollaborator')}</button>
                      <button type="button" style={styles.manageButton} onClick={() => {
                        const name = window.prompt(t('playlists.rename'), pl.name);
                        if (name?.trim()) updatePlaylist(pl.id, { name: name.trim() }).catch(error => setPlaylistError(error.message));
                      }}>{t('playlists.rename')}</button>
                      <label style={styles.manageButton}>
                        {t('playlists.changeCover')}
                        <input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={event => {
                          const file = event.target.files?.[0];
                          if (file) uploadPlaylistCover(pl.id, file).catch(error => setPlaylistError(error.message));
                          event.target.value = '';
                        }} />
                      </label>
                      <button type="button" style={styles.manageButton} onClick={() => {
                        if (window.confirm(t('playlists.deleteConfirm', pl.name))) deletePlaylist(pl.id).catch(error => setPlaylistError(error.message));
                      }}>{t('playlists.delete')}</button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {playlists.length === 0 && (
        <div style={styles.empty}>
          <span style={{ fontSize: 72 }}>🎶</span>
          <p style={{ color: 'var(--text)', fontSize: 26, fontWeight: 700, margin: '22px 0 8px' }}>{t('playlists.emptyOverall')}</p>
          <p style={{ color: 'var(--text-dim)', fontSize: 17 }}>{t('playlists.emptyOverallHint')}</p>
        </div>
      )}
    </div>
  );
}

const styles = {
  container: { padding: '0 0 48px 0' },
  header: { padding: '36px 36px 10px' },
  createPlaylistForm: { display: 'flex', alignItems: 'center', gap: 12, marginTop: 18, flexWrap: 'wrap' },
  createInput: { minWidth: 250, padding: '13px 15px', color: 'var(--text)', background: 'var(--bg3)', border: '1px solid var(--border-strong)', borderRadius: 8, fontSize: 17 },
  createButton: { padding: '13px 20px', color: '#000', background: '#1ed760', border: 0, borderRadius: 8, fontSize: 17, fontWeight: 700, cursor: 'pointer' },
  managedPlaylist: { display: 'flex', flexDirection: 'column', gap: 8, width: CARD_WIDTH },
  playlistActions: { display: 'flex', flexWrap: 'wrap', gap: 6 },
  manageButton: { background: 'var(--bg3)', color: 'var(--text-secondary)', border: '1px solid var(--border)', borderRadius: 8, padding: '8px 10px', cursor: 'pointer', fontSize: 14 },
  addSongsBox: { display: 'flex', flexDirection: 'column', gap: 8, padding: '12px 32px', background: 'var(--bg2)' },
  addSongOption: { padding: '12px 14px', textAlign: 'left', color: 'var(--text)', background: 'var(--bg3)', border: '1px solid var(--border)', borderRadius: 8, cursor: 'pointer', fontSize: 17 },
  title: { fontSize: 40, fontWeight: 800, color: 'var(--text)', letterSpacing: -0.5, margin: '0 0 6px' },
  sub: { fontSize: 16, color: 'var(--text-dim)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: 1 },
  section: { padding: '0 32px', marginBottom: 12 },
  sectionTitle: { color: 'var(--text-dim)', fontSize: 17, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 1, margin: '28px 0 18px' },
  // Flexbox con salto de línea: las tarjetas se colocan de izquierda a
  // derecha, ocupando todo el ancho disponible, y cuando no cabe una más
  // en la fila, pasa a la siguiente — SIN estirarse nunca (ancho fijo en
  // la tarjeta) y sin depender de "display: grid".
  grid: { display: 'flex', flexWrap: 'wrap', gap: 28 },

  card: {
    width: CARD_WIDTH,
    background: 'var(--bg3)', borderRadius: 20,
    overflow: 'hidden', cursor: 'pointer',
    border: '1px solid var(--border-strong)', transition: 'transform 0.15s, background 0.15s',
    position: 'relative', flexShrink: 0, padding: 0, color: 'inherit',
    font: 'inherit', textAlign: 'left',
  },
  // Portada cuadrada con ANCHO Y ALTO FIJOS (nada de aspect-ratio).
  cardCover: { width: CARD_WIDTH, height: CARD_WIDTH, display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', position: 'relative' },
  cardInfo: { padding: '18px 20px' },
  cardName: { display: 'block', color: 'var(--text)', fontSize: 19, fontWeight: 700, marginBottom: 6, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  cardMeta: { color: 'var(--text-secondary)', fontSize: 16 },
  cardAccent: { height: 5 },

  // Detail
  detailContainer: { display: 'flex', flexDirection: 'column' },
  hero: { position: 'relative', height: 360, overflow: 'hidden', flexShrink: 0 },
  heroCover: { width: '100%', height: '100%', objectFit: 'cover' },
  heroOverlay: {
    position: 'absolute', inset: 0,
    background: 'linear-gradient(to bottom, rgba(0,0,0,0.3) 0%, rgba(0,0,0,0.85) 100%)',
    display: 'flex', flexDirection: 'column', justifyContent: 'space-between',
    padding: 36,
  },
  backBtn: {
    alignSelf: 'flex-start', background: 'rgba(0,0,0,0.5)',
    border: 'none', borderRadius: 30, padding: '13px 24px',
    color: '#1ed760', fontSize: 18, fontWeight: 700, cursor: 'pointer',
  },
  heroInfo: {},
  heroTitle: { color: '#ffffff', fontSize: 38, fontWeight: 800, margin: '0 0 8px', letterSpacing: -0.5, textShadow: '0 1px 4px rgba(0,0,0,0.4)' },
  ownerRow: { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8, margin: '8px 0 12px' },
  member: { display: 'inline-flex', alignItems: 'center', gap: 6 },
  memberAvatar: { width: 26, height: 26, borderRadius: '50%', objectFit: 'cover', border: '1px solid #ffffff50' },
  memberFallback: { width: 26, height: 26, borderRadius: '50%', display: 'grid', placeItems: 'center', background: '#1ed76038', color: '#1ed760', fontWeight: 800 },
  ownerName: { color: '#fff', fontSize: 13, fontWeight: 700 },
  heroMeta: { color: '#ffffff', fontSize: 18 },

  actionRow: { display: 'flex', alignItems: 'center', gap: 16, padding: '24px 36px 12px', flexWrap: 'wrap' },
  shuffleBtn: {
    background: 'none', borderRadius: 30, padding: '15px 24px',
    fontSize: 17, fontWeight: 700, cursor: 'pointer', border: '1px solid',
  },
  playAllBtn: {
    border: 'none', borderRadius: 30, padding: '15px 28px',
    color: '#000', fontSize: 17, fontWeight: 800, cursor: 'pointer',
  },
  queueAllBtn: {
    background: 'none', border: '1px solid var(--border-strong)', borderRadius: 30,
    padding: '15px 24px', color: 'var(--text-muted)', fontSize: 17, fontWeight: 700, cursor: 'pointer',
  },
  searchToggleBtn: {
    border: '1px solid', borderRadius: 30, padding: '15px 20px',
    fontSize: 19, cursor: 'pointer', color: 'var(--text)',
  },

  searchBox: {
    display: 'flex', alignItems: 'center',
    background: 'var(--bg4)', borderRadius: 14,
    margin: '8px 36px', padding: '0 20px',
    border: '1px solid var(--border-strong)',
  },
  searchInput: {
    flex: 1, background: 'none', border: 'none', outline: 'none',
    color: 'var(--text)', fontSize: 19, padding: '18px 0',
  },
  status: { color: 'var(--text-secondary)', fontSize: 19, padding: '16px 32px' },
  error: { color: 'var(--text)', fontSize: 19, padding: '16px 32px', border: '1px solid #b42318', margin: 12 },
  retryBtn: { color: 'var(--text)', background: 'var(--bg3)', border: '1px solid var(--border-strong)', borderRadius: 16, padding: '8px 14px', cursor: 'pointer', fontSize: 18 },
  clearBtn: { background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-dim)', fontSize: 19 },

  songList: { paddingBottom: 56, paddingTop: 8 },
  songRow: {
    display: 'flex', alignItems: 'center',
    padding: '18px 32px', margin: '3px 14px',
    borderRadius: 14, cursor: 'pointer', transition: 'background 0.1s',
  },
  songPlay: {
    display: 'flex', alignItems: 'center', flex: 1, minWidth: 0,
    background: 'transparent', border: 0, color: 'inherit', font: 'inherit',
    textAlign: 'left', cursor: 'pointer', padding: 0,
  },
  songRowActive: { background: 'var(--bg3)' },
  idx: { width: 46, color: 'var(--text-dim)', fontSize: 18, textAlign: 'center', fontWeight: 600, flexShrink: 0 },
  songCover: { width: 72, height: 72, borderRadius: 10, marginRight: 20, objectFit: 'cover', flexShrink: 0 },
  songCoverEmpty: {
    width: 72, height: 72, borderRadius: 10, marginRight: 20,
    background: 'var(--bg3)', display: 'flex', alignItems: 'center', justifyContent: 'center',
    fontSize: 26, color: 'var(--text-faint)', flexShrink: 0,
  },
  songMeta: { flex: 1, display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 },
  titleRow: { display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 },
  songTitle: { color: 'var(--text-secondary)', fontSize: 21, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  songArtist: { color: 'var(--text-secondary)', fontSize: 17 },
  favBtn: { background: 'none', border: 'none', cursor: 'pointer', padding: '12px 14px' },
  loadMoreBtn: {
    display: 'block', margin: '20px auto', padding: '14px 28px',
    color: 'var(--text)', background: 'var(--bg3)', border: '1px solid var(--border-strong)',
    borderRadius: 28, cursor: 'pointer', fontSize: 19, fontWeight: 700,
  },

  empty: { display: 'flex', flexDirection: 'column', alignItems: 'center', paddingTop: 110 },
};
