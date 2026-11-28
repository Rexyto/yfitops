import React, { useState, useEffect } from 'react';
import useMusicStore from '../store/MusicStore';
import { useT } from '../i18n';
import { SERVER_URL } from '../api';
import { focusableProps } from '../tv/tvNavigation';
import { useTvBack } from '../tv/backStack';
import { fmtDuration as fmt } from '../tv/format';

function SearchIcon({ size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="10.8" cy="10.8" r="6.8" stroke="currentColor" strokeWidth="1.8" />
      <path d="m16 16 4.2 4.2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

function AddToPlaylistIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M4 6h12M4 10h12M4 14h7" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M18 14v7m-3.5-3.5h7" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

export default function SongsView() {
  const {
    songs, recentPlays, fetchSongs, fetchListeners, playSong, toggleFavorite, favorites,
    currentSong, activeListeners, updateSong, uploadCover, addToQueue,
    playlists, profile, updatePlaylist,
  } = useMusicStore();
  const t = useT();
  const [search, setSearch] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [editSong, setEditSong] = useState(null);
  const [editTitle, setEditTitle] = useState('');
  const [editArtist, setEditArtist] = useState('');
  const [editAlbum, setEditAlbum] = useState('');
  const [saving, setSaving] = useState(false);
  const [queuedId, setQueuedId] = useState(null);
  const [addingSong, setAddingSong] = useState(null);
  const [addingToPlaylist, setAddingToPlaylist] = useState(false);
  const editablePlaylists = playlists.filter(playlist =>
    playlist.userId === profile?.id
    || playlist.collaborators?.some(item => item.userId === profile?.id && item.permission === 'edit')
  );

  // Cierra el modal de edición con la tecla Atrás del mando.
  useTvBack(editSong ? () => setEditSong(null) : addingSong ? () => setAddingSong(null) : null);

  useEffect(() => {
    fetchListeners();
    const interval = setInterval(fetchListeners, 30000);
    return () => clearInterval(interval);
  }, []);

  const filtered = search.trim()
    ? songs.filter(s =>
        s.title.toLowerCase().includes(search.toLowerCase()) ||
        s.artist.toLowerCase().includes(search.toLowerCase()) ||
        (s.album || '').toLowerCase().includes(search.toLowerCase())
      )
    : songs;
  const recentSongs = recentPlays
    .map(play => songs.find(song => String(song.id) === String(play.id)))
    .filter(Boolean);

  const handleSync = async () => {
    setSyncing(true);
    await fetchSongs();
    setSyncing(false);
  };

  const handleAddToQueue = (song, e) => {
    e.stopPropagation();
    addToQueue(song);
    setQueuedId(song.id);
    setTimeout(() => setQueuedId(null), 900);
  };

  const handleAddToPlaylist = async playlist => {
    if (!addingSong || addingToPlaylist) return;
    const songIds = (playlist.songs || []).map(String);
    if (songIds.includes(String(addingSong.id))) return;
    setAddingToPlaylist(true);
    try {
      await updatePlaylist(playlist.id, { songs: [...songIds, String(addingSong.id)] });
      setAddingSong(null);
      window.alert(t('songs.addedToPlaylist', playlist.name));
    } catch (error) {
      window.alert(error.message || t('playlists.loadError'));
    } finally {
      setAddingToPlaylist(false);
    }
  };

  const openEdit = (song, e) => {
    e.stopPropagation();
    setEditSong(song);
    setEditTitle(song.title);
    setEditArtist(song.artist);
    setEditAlbum(song.album || '');
  };

  const handleSave = async () => {
    setSaving(true);
    await updateSong(editSong.id, { title: editTitle, artist: editArtist, album: editAlbum });
    setSaving(false);
    setEditSong(null);
  };

  const handleCoverChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file || !editSong) return;
    await uploadCover(editSong.id, file);
  };

  return (
    <div style={styles.container}>
      {/* Header */}
      <div style={styles.header}>
        <div>
          <h1 style={styles.title}>{t('songs.title')}</h1>
          {search.trim() ? <span style={styles.sub}>{t('songs.count', filtered.length)}</span> : null}
        </div>
        <div style={styles.headerRight}>
          {activeListeners > 0 && (
            <div style={styles.listenersTag}>
              🎧 {activeListeners}
            </div>
          )}
          <button style={styles.syncBtn} onClick={handleSync} disabled={syncing}>
            <span style={{ display: 'inline-block', animation: syncing ? 'spin 1s linear infinite' : 'none' }}>↻</span>
            {' ' + t('songs.sync')}
          </button>
        </div>
      </div>

      {recentSongs.length > 0 && (
        <section style={{ padding: '0 28px 14px' }}>
          <h2 style={{ color: 'var(--text-secondary)', fontSize: 16, margin: '0 0 8px' }}>{t('history.recent')}</h2>
          <div style={{ display: 'flex', gap: 10, overflowX: 'auto' }}>
            {recentSongs.map((song, index) => (
              <button
                key={`${song.id}-${index}`}
                type="button"
                {...focusableProps(() => playSong(song, recentSongs))}
                style={styles.recentCard}
              >
                {song.coverUrl
                  ? <img src={`${SERVER_URL}${song.coverUrl}`} style={styles.recentCover} alt="" loading="lazy" />
                  : <div style={{ ...styles.recentCover, ...styles.recentCoverEmpty }}>♪</div>
                }
                <span style={styles.recentMeta}>
                  <span style={styles.recentTitle}>{song.title}</span>
                  <span style={styles.recentArtist}>{song.artist}</span>
                </span>
                <span style={styles.recentPlay}>▶</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Search */}
      <div style={styles.searchBox}>
        <span style={styles.searchIcon}><SearchIcon /></span>
        <input
          style={styles.searchInput}
          placeholder={t('songs.searchPlaceholder')}
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
        {search && (
          <button style={styles.clearBtn} onClick={() => setSearch('')}>✕</button>
        )}
      </div>

      {/* Lista */}
      <div style={styles.list}>
        {search.trim() && filtered.map((song, index) => {
          const isActive = currentSong?.id === song.id;
          const isFav = favorites.includes(song.id);
          const cover = song.coverUrl ? `${SERVER_URL}${song.coverUrl}` : null;
          const justQueued = queuedId === song.id;

          return (
            <div
              key={song.id}
              {...focusableProps(() => playSong(song, filtered))}
              style={{ ...styles.row, ...(isActive ? styles.rowActive : {}) }}
            >
              <span style={{ ...styles.idx, ...(isActive ? { color: '#1ed760' } : {}) }}>
                {isActive ? '▶' : index + 1}
              </span>
              {cover
                ? <img src={cover} style={styles.cover} alt="" />
                : <div style={styles.coverEmpty}><span style={{ color: 'var(--text-faint)' }}>♪</span></div>
              }
              <div style={styles.meta}>
                <span style={styles.titleRow}>
                  <span style={{ ...styles.songTitle, ...(isActive ? { color: '#1ed760' } : {}) }}>
                    {song.title}
                  </span>
                </span>
                <span style={styles.songArtist}>{song.artist} · {fmt(song.duration)}</span>
              </div>
              <button
                style={{ ...styles.iconBtn, ...(justQueued ? { color: '#1ed760' } : {}) }}
                onClick={e => handleAddToQueue(song, e)}
                title={t('songs.addToQueue')}
              >{justQueued ? '✓' : '+'}</button>
              <button
                style={styles.iconBtn}
                title={t('songs.addToPlaylist')}
                aria-label={`${t('songs.addToPlaylist')}: ${song.title}`}
                {...focusableProps(event => { event?.stopPropagation(); setAddingSong(song); })}
              ><AddToPlaylistIcon /></button>
              <button
                style={styles.iconBtn}
                onClick={e => openEdit(song, e)}
                title={t('songs.edit')}
              >✎</button>
              <button
                style={styles.iconBtn}
                onClick={e => { e.stopPropagation(); toggleFavorite(song.id); }}
                title={t('songs.favorite')}
              >
                <span style={{ color: isFav ? '#1ed760' : 'var(--text-dim)', fontSize: 21 }}>
                  {isFav ? '♥' : '♡'}
                </span>
              </button>
            </div>
          );
        })}

        {search.trim() && filtered.length === 0 && (
          <div style={styles.empty}>
            <span style={{ fontSize: 60 }}>🎵</span>
            <p style={styles.emptyTitle}>{t('songs.empty')}</p>
            <p style={styles.emptySub}>{t('songs.emptyHint')}</p>
          </div>
        )}
        {!search.trim() && <p style={styles.searchHint}>{t('songs.searchHint')}</p>}
      </div>

      {/* Modal editar */}
      {editSong && (
        <div style={styles.overlay} onClick={() => setEditSong(null)}>
          <div style={styles.modal} onClick={e => e.stopPropagation()}>
            <h2 style={styles.modalTitle}>{t('songs.editModalTitle')}</h2>

            {/* Cover */}
            <label style={styles.coverEditBtn} tabIndex={0} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.querySelector('input')?.click(); }}>
              {editSong.coverUrl
                ? <img src={`${SERVER_URL}${editSong.coverUrl}`} style={styles.coverPreview} alt="" />
                : <div style={{ ...styles.coverPreview, background: 'var(--bg3)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 40 }}>♪</div>
              }
              <div style={styles.coverOverlay}>{t('songs.changeCover')}</div>
              <input type="file" accept="image/*" style={{ display: 'none' }} onChange={handleCoverChange} />
            </label>

            <input style={styles.input} value={editTitle} onChange={e => setEditTitle(e.target.value)} placeholder={t('songs.fieldTitle')} />
            <input style={styles.input} value={editArtist} onChange={e => setEditArtist(e.target.value)} placeholder={t('songs.fieldArtist')} />
            <input style={styles.input} value={editAlbum} onChange={e => setEditAlbum(e.target.value)} placeholder={t('songs.fieldAlbum')} />

            <div style={styles.modalActions}>
              <button style={styles.cancelBtn} onClick={() => setEditSong(null)}>{t('songs.cancel')}</button>
              <button style={styles.saveBtn} onClick={handleSave} disabled={saving}>
                {saving ? t('songs.saving') : t('songs.save')}
              </button>
            </div>
          </div>
        </div>
      )}

      {addingSong && (
        <div style={styles.overlay} onClick={() => !addingToPlaylist && setAddingSong(null)}>
          <div style={styles.playlistModal} onClick={event => event.stopPropagation()}>
            <h2 style={styles.modalTitle}>{t('songs.choosePlaylist')}</h2>
            <div style={styles.playlistChoices}>
              {editablePlaylists.map(playlist => {
                const alreadyAdded = (playlist.songs || []).some(id => String(id) === String(addingSong.id));
                return (
                  <button
                    key={playlist.id}
                    type="button"
                    {...focusableProps(() => handleAddToPlaylist(playlist))}
                    style={styles.playlistChoice}
                    onClick={() => handleAddToPlaylist(playlist)}
                    disabled={addingToPlaylist || alreadyAdded}
                  >
                    <span>{playlist.name}</span>
                    <span style={{ color: alreadyAdded ? '#1ed760' : 'var(--text-dim)' }}>
                      {alreadyAdded ? t('songs.alreadyInPlaylist') : '+'}
                    </span>
                  </button>
                );
              })}
              {editablePlaylists.length === 0 && <p style={styles.emptySub}>{t('playlists.emptyOverall')}</p>}
            </div>
            <button type="button" {...focusableProps(() => setAddingSong(null))} style={styles.cancelBtn} onClick={() => setAddingSong(null)} disabled={addingToPlaylist}>{t('songs.cancel')}</button>
          </div>
        </div>
      )}

      <style>{`
        @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
        button { transition: opacity 0.15s; }
        button:hover { opacity: 0.8; }
      `}</style>
    </div>
  );
}

const styles = {
  container: { padding: '0 0 24px 0' },
  header: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', padding: '36px 36px 20px' },
  title: { fontSize: 38, fontWeight: 800, color: 'var(--text)', letterSpacing: -0.5, margin: 0 },
  sub: { fontSize: 15, color: 'var(--text-dim)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: 1 },
  headerRight: { display: 'flex', alignItems: 'center', gap: 14 },
  listenersTag: {
    background: '#1ed76015', border: '1px solid #1ed76030',
    borderRadius: 24, padding: '9px 16px',
    color: '#1ed760', fontSize: 16, fontWeight: 700,
  },
  syncBtn: {
    display: 'flex', alignItems: 'center', gap: 8,
    background: 'var(--bg3)', border: '1px solid var(--border-strong)',
    borderRadius: 24, padding: '11px 18px',
    color: 'var(--text-muted)', fontSize: 16, fontWeight: 600, cursor: 'pointer',
  },
  searchBox: {
    display: 'flex', alignItems: 'center',
    background: 'var(--bg3)', borderRadius: 12,
    margin: '0 36px 16px', padding: '0 18px',
    border: '1px solid var(--border-strong)',
  },
  searchIcon: { display: 'flex', alignItems: 'center', marginRight: 12, flexShrink: 0, color: 'var(--text-dim)' },
  recentCard: { position: 'relative', display: 'flex', flexDirection: 'column', background: 'var(--bg2)', color: 'var(--text-secondary)', border: '1px solid var(--border)', borderRadius: 12, padding: 0, textAlign: 'left', cursor: 'pointer', width: 184, overflow: 'hidden' },
  recentCover: { width: '100%', height: 128, objectFit: 'cover' },
  recentCoverEmpty: { display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg3)', color: 'var(--text-faint)', fontSize: 38 },
  recentMeta: { display: 'flex', flexDirection: 'column', padding: '10px 42px 12px 12px', minWidth: 0 },
  recentTitle: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 700, fontSize: 14, color: 'var(--text)' },
  recentArtist: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginTop: 4, fontSize: 12, color: 'var(--text-dim)' },
  recentPlay: { position: 'absolute', right: 12, bottom: 13, display: 'flex', alignItems: 'center', justifyContent: 'center', width: 30, height: 30, borderRadius: 16, background: '#1ed760', color: '#06120a', fontSize: 12 },
  searchInput: {
    flex: 1, background: 'none', border: 'none', outline: 'none',
    color: 'var(--text)', fontSize: 18, padding: '16px 0',
  },
  clearBtn: { background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-dim)', fontSize: 19 },
  list: { paddingBottom: 24 },
  row: {
    display: 'flex', alignItems: 'center',
    padding: '14px 28px', margin: '2px 12px',
    borderRadius: 12, cursor: 'pointer',
    transition: 'background 0.1s',
  },
  rowActive: { background: 'var(--bg3)' },
  idx: { width: 40, color: 'var(--text-dim)', fontSize: 16, textAlign: 'center', fontWeight: 600, flexShrink: 0 },
  cover: { width: 60, height: 60, borderRadius: 8, marginRight: 16, objectFit: 'cover', flexShrink: 0 },
  coverEmpty: {
    width: 60, height: 60, borderRadius: 8, marginRight: 16,
    background: 'var(--bg3)', display: 'flex', alignItems: 'center', justifyContent: 'center',
    fontSize: 22, flexShrink: 0,
  },
  meta: { flex: 1, display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 },
  titleRow: { display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 },
  songTitle: { color: 'var(--text-secondary)', fontSize: 18, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  songArtist: { color: 'var(--text-dim)', fontSize: 15 },
  iconBtn: { background: 'none', border: 'none', cursor: 'pointer', padding: '10px 12px', color: 'var(--text-dim)', fontSize: 20 },
  empty: { display: 'flex', flexDirection: 'column', alignItems: 'center', paddingTop: 100, gap: 12 },
  emptyTitle: { color: 'var(--text)', fontSize: 24, fontWeight: 700, margin: 0 },
  emptySub: { color: 'var(--text-dim)', fontSize: 17, margin: 0 },
  searchHint: { color: 'var(--text-dim)', fontSize: 17, textAlign: 'center', margin: '48px 36px' },
  // Modal
  overlay: {
    position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)',
    display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000,
  },
  modal: {
    background: 'var(--bg2)', borderRadius: 24,
    padding: 36, width: 460, display: 'flex', flexDirection: 'column', gap: 16,
    border: '1px solid var(--border)',
  },
  playlistModal: {
    background: 'var(--bg2)', borderRadius: 24,
    padding: 32, width: 520, maxHeight: '75vh', display: 'flex', flexDirection: 'column', gap: 14,
    border: '1px solid var(--border)',
  },
  playlistChoices: { display: 'flex', flexDirection: 'column', gap: 8, overflowY: 'auto' },
  playlistChoice: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 14, padding: '16px 18px', background: 'var(--bg3)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 10, cursor: 'pointer', textAlign: 'left', fontSize: 18 },
  modalTitle: { color: 'var(--text)', fontSize: 24, fontWeight: 800, margin: 0, textAlign: 'center' },
  coverEditBtn: {
    alignSelf: 'center', position: 'relative',
    cursor: 'pointer', borderRadius: 14, overflow: 'hidden',
  },
  coverPreview: { width: 128, height: 128, borderRadius: 14, display: 'block', objectFit: 'cover' },
  coverOverlay: {
    position: 'absolute', bottom: 0, left: 0, right: 0,
    background: 'rgba(0,0,0,0.6)', padding: '7px 0',
    textAlign: 'center', color: '#ffffff', fontSize: 13, fontWeight: 700,
  },
  input: {
    background: 'var(--bg4)', border: '1px solid var(--border-strong)',
    borderRadius: 12, padding: 18, color: 'var(--text)', fontSize: 18,
    outline: 'none', width: '100%', boxSizing: 'border-box',
  },
  modalActions: { display: 'flex', gap: 14, marginTop: 6 },
  cancelBtn: {
    flex: 1, background: 'var(--bg4)', border: 'none',
    borderRadius: 12, padding: 18, color: 'var(--text-muted)', fontWeight: 600, cursor: 'pointer', fontSize: 16,
  },
  saveBtn: {
    flex: 1, background: '#1ed760', border: 'none',
    borderRadius: 12, padding: 18, color: '#000', fontWeight: 800, cursor: 'pointer', fontSize: 16,
  },
};
