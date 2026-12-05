import React, { useMemo, useState, useEffect } from 'react';
import { shallow } from 'zustand/shallow';
import useMusicStore from '../store/MusicStore';
import useSettingsStore from '../store/SettingsStore';
import { useT } from '../i18n';
import { SERVER_URL } from '../api';

const fmt = (s) => {
  if (!s || s < 1) return '--:--';
  const m = Math.floor(s / 60), sec = Math.floor(s % 60);
  return `${m}:${sec.toString().padStart(2, '0')}`;
};

const parseSongGenres = value => String(value || '')
  .split(/[,;|]/)
  .map(genre => genre.trim())
  .filter(Boolean);

function AddToPlaylistIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M4 6h12M4 10h12M4 14h7" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M18 14v7m-3.5-3.5h7" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

export default function SongsView({ search: searchValue = '' }) {
  // Selector superficial: esta vista pinta la lista completa de canciones
  // (con sus portadas) en cada render. Sin selector, useMusicStore()
  // suscribe al store entero, así que la lista entera se volvía a pintar
  // 4 veces por segundo mientras sonaba música (por "position", que ni
  // siquiera se usa aquí) — con librerías grandes esto era el mayor
  // consumidor de CPU de la app.
  const {
    songs, recentPlays, fetchSongs, fetchListeners, playSong, toggleFavorite, favorites,
    currentSong, activeListeners, addToQueue, playlists, profile, updatePlaylist, shareSong,
  } = useMusicStore(
    state => ({
      songs: state.songs, recentPlays: state.recentPlays, fetchSongs: state.fetchSongs, fetchListeners: state.fetchListeners,
      playSong: state.playSong, toggleFavorite: state.toggleFavorite, favorites: state.favorites,
      currentSong: state.currentSong, activeListeners: state.activeListeners,
      addToQueue: state.addToQueue, playlists: state.playlists, profile: state.profile,
      updatePlaylist: state.updatePlaylist,
      shareSong: state.shareSong,
    }),
    shallow
  );
  const { downloadedSongIds } = useSettingsStore();
  const t = useT();
  const search = searchValue;
  const [syncing, setSyncing] = useState(false);
  const [browseCategory, setBrowseCategory] = useState('songs');
  const [selectedArtist, setSelectedArtist] = useState(null);
  const [selectedGenre, setSelectedGenre] = useState(null);
  const [queuedId, setQueuedId] = useState(null);
  const [addingSong, setAddingSong] = useState(null);
  const [addingToPlaylist, setAddingToPlaylist] = useState(false);
  const editablePlaylists = playlists.filter(playlist =>
    playlist.userId === profile?.id
    || playlist.collaborators?.some(item => item.userId === profile?.id && item.permission === 'edit')
  );

  useEffect(() => {
    fetchListeners();
    const interval = setInterval(fetchListeners, 30000);
    return () => clearInterval(interval);
  }, []);

  const searchTerm = search.trim().toLocaleLowerCase();
  const genres = useMemo(() => {
    const groups = new Map();
    for (const song of songs) {
      const seen = new Set();
      for (const name of parseSongGenres(song.genre)) {
        const key = name.toLocaleLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        const group = groups.get(key) || { name, count: 0 };
        group.count += 1;
        groups.set(key, group);
      }
    }
    return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [songs]);
  const artists = useMemo(() => {
    const groups = new Map();
    for (const song of songs) {
      const name = String(song.artist || '').trim();
      if (!name) continue;
      const key = name.toLocaleLowerCase();
      const group = groups.get(key) || { name, count: 0, coverUrl: song.coverUrl };
      group.count += 1;
      groups.set(key, group);
    }
    return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [songs]);
  const filtered = useMemo(() => songs.filter(song => {
    if (selectedArtist && String(song.artist || '').trim().toLocaleLowerCase() !== selectedArtist.toLocaleLowerCase()) {
      return false;
    }
    if (selectedGenre && !parseSongGenres(song.genre).some(genre => genre.toLocaleLowerCase() === selectedGenre.toLocaleLowerCase())) {
      return false;
    }
    if (!searchTerm) return true;
    return `${song.title || ''} ${song.artist || ''} ${song.album || ''} ${song.genre || ''}`
      .toLocaleLowerCase()
      .includes(searchTerm);
  }), [searchTerm, selectedArtist, selectedGenre, songs]);
  const filteredArtists = useMemo(
    () => artists.filter(artist => artist.name.toLocaleLowerCase().includes(searchTerm)),
    [artists, searchTerm]
  );
  const filteredGenres = useMemo(
    () => genres.filter(genre => genre.name.toLocaleLowerCase().includes(searchTerm)),
    [genres, searchTerm]
  );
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
      if (error.code === 'PLAYLIST_EDIT_CONFLICT') {
        const reload = window.confirm(`${error.message}\n\n¿Recargar la versión más reciente?`);
        if (reload) await useMusicStore.getState().fetchAll(useMusicStore.getState().token);
        return;
      }
      window.alert(error.message || t('playlists.loadError'));
    } finally {
      setAddingToPlaylist(false);
    }
  };

  const handleShareSong = async (song, event) => {
    event.stopPropagation();
    try {
      const { shareUrl } = await shareSong(song.id);
      if (navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(shareUrl);
          window.alert('Enlace de canción copiado.');
          return;
        } catch {
          // Use the manual copy prompt if Electron/browser clipboard access is unavailable.
        }
      }
      window.prompt('Copia este enlace para compartir la canción:', shareUrl);
    } catch (error) {
      window.alert(error.message || 'No se pudo compartir la canción.');
    }
  };

  return (
    <div style={styles.container}>
      {/* Header */}
      <div style={styles.header}>
        <div>
          <h1 style={styles.title}>{t('songs.title')}</h1>
          {searchTerm && (browseCategory === 'songs' || selectedGenre || selectedArtist)
            ? <span style={styles.sub}>{t('songs.count', filtered.length)}</span>
            : null}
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

      <div style={styles.categoryTabs} role="tablist" aria-label={t('songs.title')}>
        <button
          type="button"
          role="tab"
          aria-selected={browseCategory === 'songs'}
          style={{ ...styles.categoryTab, ...(browseCategory === 'songs' ? styles.categoryTabActive : {}) }}
          onClick={() => { setBrowseCategory('songs'); setSelectedGenre(null); setSelectedArtist(null); }}
        >{t('songs.categorySongs')}</button>
        <button
          type="button"
          role="tab"
          aria-selected={browseCategory === 'artists'}
          style={{ ...styles.categoryTab, ...(browseCategory === 'artists' ? styles.categoryTabActive : {}) }}
          onClick={() => { setBrowseCategory('artists'); setSelectedArtist(null); setSelectedGenre(null); }}
        >{t('songs.categoryArtists')}</button>
        <button
          type="button"
          role="tab"
          aria-selected={browseCategory === 'genres'}
          style={{ ...styles.categoryTab, ...(browseCategory === 'genres' ? styles.categoryTabActive : {}) }}
          onClick={() => { setBrowseCategory('genres'); setSelectedGenre(null); setSelectedArtist(null); }}
        >{t('songs.categoryGenres')}</button>
      </div>

      {browseCategory === 'artists' && !selectedArtist && (
        <section style={styles.genreSection}>
          <div style={styles.genreGrid}>
            {filteredArtists.map(artist => (
              <button
                type="button"
                key={artist.name}
                style={styles.artistCard}
                onClick={() => setSelectedArtist(artist.name)}
                aria-label={`${artist.name}, ${t('songs.artistCount', artist.count)}`}
              >
                {artist.coverUrl
                  ? <img src={`${SERVER_URL}${artist.coverUrl}`} style={styles.artistCover} alt="" loading="lazy" />
                  : <span style={styles.genreIcon} aria-hidden="true">♫</span>}
                <span style={styles.genreMeta}>
                  <strong style={styles.genreName}>{artist.name}</strong>
                  <small style={styles.genreCount}>{t('songs.artistCount', artist.count)}</small>
                </span>
                <span style={styles.genreArrow}>›</span>
              </button>
            ))}
          </div>
          {artists.length === 0 && <p style={styles.emptySub}>{t('songs.artistEmpty')}</p>}
          {artists.length > 0 && filteredArtists.length === 0 && <p style={styles.emptySub}>{t('songs.emptyHint')}</p>}
        </section>
      )}

      {browseCategory === 'artists' && selectedArtist && (
        <div style={styles.genreHeading}>
          <button type="button" style={styles.genreBack} onClick={() => setSelectedArtist(null)}>
            ← {t('songs.backToArtists')}
          </button>
          <strong>{selectedArtist}</strong>
          <span>{t('songs.count', filtered.length)}</span>
        </div>
      )}

      {browseCategory === 'genres' && !selectedGenre && (
        <section style={styles.genreSection}>
          <div style={styles.genreGrid}>
            {filteredGenres.map(genre => (
              <button
                type="button"
                key={genre.name}
                style={styles.genreCard}
                onClick={() => setSelectedGenre(genre.name)}
                aria-label={`${genre.name}, ${t('songs.genreCount', genre.count)}`}
              >
                <span style={styles.genreIcon}>♫</span>
                <span style={styles.genreMeta}>
                  <strong style={styles.genreName}>{genre.name}</strong>
                  <small style={styles.genreCount}>{t('songs.genreCount', genre.count)}</small>
                </span>
                <span style={styles.genreArrow}>›</span>
              </button>
            ))}
          </div>
          {genres.length === 0 && <p style={styles.emptySub}>{t('songs.genreEmpty')}</p>}
          {genres.length > 0 && filteredGenres.length === 0 && <p style={styles.emptySub}>{t('songs.emptyHint')}</p>}
        </section>
      )}

      {browseCategory === 'genres' && selectedGenre && (
        <div style={styles.genreHeading}>
          <button type="button" style={styles.genreBack} onClick={() => setSelectedGenre(null)}>
            ← {t('songs.backToGenres')}
          </button>
          <strong>{selectedGenre}</strong>
          <span>{t('songs.count', filtered.length)}</span>
        </div>
      )}

      {browseCategory === 'songs' && recentSongs.length > 0 && (
        <section style={{ padding: '0 28px 14px' }}>
          <h2 style={{ color: 'var(--text-secondary)', fontSize: 14, margin: '0 0 8px' }}>{t('history.recent')}</h2>
          <div style={{ display: 'flex', gap: 8, overflowX: 'auto' }}>
            {recentSongs.map((song, index) => (
              <button
                key={`${song.id}-${index}`}
                type="button"
                onClick={() => playSong(song, recentSongs)}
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

      {/* Lista */}
      <div style={styles.list}>
        {((browseCategory === 'songs' && searchTerm) || (browseCategory === 'genres' && selectedGenre) || (browseCategory === 'artists' && selectedArtist)) && filtered.map((song, index) => {
          const isActive = currentSong?.id === song.id;
          const isFav = favorites.includes(song.id);
          const isDownloaded = downloadedSongIds.includes(String(song.id));
          const cover = song.coverUrl ? `${SERVER_URL}${song.coverUrl}` : null;
          const justQueued = queuedId === song.id;

          return (
            <div
              key={song.id}
              style={{ ...styles.row, ...(isActive ? styles.rowActive : {}) }}
              onClick={() => playSong(song, filtered)}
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
                  {isDownloaded && <span style={styles.downloadedDot} title={t('songs.downloadedTooltip')}>⬇</span>}
                </span>
                <span style={styles.songArtist}>{song.artist} · {fmt(song.duration)}{song.genre ? ` · ${song.genre}` : ''}</span>
              </div>
              <button
                style={{ ...styles.iconBtn, ...(justQueued ? { color: '#1ed760' } : {}) }}
                onClick={e => handleAddToQueue(song, e)}
                title={t('songs.addToQueue')}
              >{justQueued ? '✓' : '+'}</button>
              <button
                style={styles.iconBtn}
                onClick={e => { e.stopPropagation(); setAddingSong(song); }}
                title={t('songs.addToPlaylist')}
                aria-label={`${t('songs.addToPlaylist')}: ${song.title}`}
              ><AddToPlaylistIcon /></button>
              <button
                style={styles.iconBtn}
                onClick={e => handleShareSong(song, e)}
                title="Compartir canción"
                aria-label={`Compartir canción: ${song.title}`}
              >↗</button>
              <button
                style={styles.iconBtn}
                onClick={e => { e.stopPropagation(); toggleFavorite(song.id); }}
                title={t('songs.favorite')}
              >
                <span style={{ color: isFav ? '#1ed760' : 'var(--text-dim)', fontSize: 16 }}>
                  {isFav ? '♥' : '♡'}
                </span>
              </button>
            </div>
          );
        })}

        {((browseCategory === 'songs' && searchTerm) || (browseCategory === 'genres' && selectedGenre) || (browseCategory === 'artists' && selectedArtist)) && filtered.length === 0 && (
          <div style={styles.empty}>
            <span style={{ fontSize: 48 }}>🎵</span>
            <p style={styles.emptyTitle}>{t('songs.empty')}</p>
            <p style={styles.emptySub}>{t('songs.emptyHint')}</p>
          </div>
        )}
        {browseCategory === 'songs' && !searchTerm && <p style={styles.searchHint}>{t('songs.searchHint')}</p>}
      </div>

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
            <button type="button" style={styles.cancelBtn} onClick={() => setAddingSong(null)} disabled={addingToPlaylist}>{t('songs.cancel')}</button>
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
  container: { padding: '0 0 20px 0' },
  header: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', padding: '28px 28px 16px' },
  title: { fontSize: 28, fontWeight: 800, color: 'var(--text)', letterSpacing: -0.5, margin: 0 },
  sub: { fontSize: 12, color: 'var(--text-dim)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: 1 },
  headerRight: { display: 'flex', alignItems: 'center', gap: 10 },
  categoryTabs: { display: 'flex', gap: 8, padding: '0 28px 16px' },
  categoryTab: { border: '1px solid var(--border-strong)', borderRadius: 18, padding: '8px 15px', background: 'var(--bg3)', color: 'var(--text-muted)', fontSize: 12, fontWeight: 700, cursor: 'pointer' },
  categoryTabActive: { background: '#1ed760', borderColor: '#1ed760', color: '#06120a' },
  genreSection: { padding: '0 28px 16px' },
  genreGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: 10 },
  genreCard: { display: 'flex', alignItems: 'center', gap: 12, minHeight: 66, padding: '10px 13px', border: '1px solid var(--border)', borderRadius: 10, background: 'var(--bg2)', color: 'var(--text)', textAlign: 'left', cursor: 'pointer' },
  artistCard: { display: 'flex', alignItems: 'center', gap: 12, minHeight: 66, padding: '10px 13px', border: '1px solid var(--border)', borderRadius: 10, background: 'var(--bg2)', color: 'var(--text)', textAlign: 'left', cursor: 'pointer' },
  artistCover: { width: 38, height: 38, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 },
  genreIcon: { display: 'grid', placeItems: 'center', flexShrink: 0, width: 38, height: 38, borderRadius: 10, background: '#1ed76018', color: '#1ed760', fontSize: 22 },
  genreMeta: { display: 'flex', flex: 1, flexDirection: 'column', minWidth: 0, gap: 3 },
  genreName: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 13 },
  genreCount: { color: 'var(--text-dim)', fontSize: 11 },
  genreArrow: { color: 'var(--text-dim)', fontSize: 22 },
  genreHeading: { display: 'flex', alignItems: 'center', gap: 14, padding: '0 28px 14px', color: 'var(--text)' },
  genreBack: { border: 'none', background: 'none', color: '#1ed760', fontWeight: 700, cursor: 'pointer' },
  listenersTag: {
    background: '#1ed76015', border: '1px solid #1ed76030',
    borderRadius: 20, padding: '6px 12px',
    color: '#1ed760', fontSize: 13, fontWeight: 700,
  },
  syncBtn: {
    display: 'flex', alignItems: 'center', gap: 6,
    background: 'var(--bg3)', border: '1px solid var(--border-strong)',
    borderRadius: 20, padding: '8px 14px',
    color: 'var(--text-muted)', fontSize: 13, fontWeight: 600, cursor: 'pointer',
  },
  searchBox: {
    display: 'flex', alignItems: 'center',
    background: 'var(--bg3)', borderRadius: 10,
    margin: '0 28px 12px', padding: '0 14px',
    border: '1px solid var(--border-strong)',
  },
  searchIcon: { display: 'flex', alignItems: 'center', marginRight: 10, flexShrink: 0, color: 'var(--text-dim)' },
  recentCard: { position: 'relative', display: 'flex', flexDirection: 'column', background: 'var(--bg2)', color: 'var(--text-secondary)', border: '1px solid var(--border)', borderRadius: 12, padding: 0, textAlign: 'left', cursor: 'pointer', width: 168, overflow: 'hidden' },
  recentCover: { width: '100%', height: 118, objectFit: 'cover' },
  recentCoverEmpty: { display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg3)', color: 'var(--text-faint)', fontSize: 34 },
  recentMeta: { display: 'flex', flexDirection: 'column', padding: '9px 36px 10px 10px', minWidth: 0 },
  recentTitle: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 700, fontSize: 12, color: 'var(--text)' },
  recentArtist: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginTop: 3, fontSize: 11, color: 'var(--text-dim)' },
  recentPlay: { position: 'absolute', right: 10, bottom: 11, display: 'grid', placeItems: 'center', width: 27, height: 27, borderRadius: 14, background: '#1ed760', color: '#06120a', fontSize: 11 },
  searchInput: {
    flex: 1, background: 'none', border: 'none', outline: 'none',
    color: 'var(--text)', fontSize: 15, padding: '12px 0',
  },
  clearBtn: { background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-dim)', fontSize: 16 },
  list: { paddingBottom: 20 },
  row: {
    display: 'flex', alignItems: 'center',
    padding: '9px 20px', margin: '1px 8px',
    borderRadius: 8, cursor: 'pointer',
    transition: 'background 0.1s',
  },
  rowActive: { background: 'var(--bg3)' },
  idx: { width: 28, color: 'var(--text-dim)', fontSize: 13, textAlign: 'center', fontWeight: 600, flexShrink: 0 },
  cover: { width: 44, height: 44, borderRadius: 6, marginRight: 12, objectFit: 'cover', flexShrink: 0 },
  coverEmpty: {
    width: 44, height: 44, borderRadius: 6, marginRight: 12,
    background: 'var(--bg3)', display: 'flex', alignItems: 'center', justifyContent: 'center',
    fontSize: 18, flexShrink: 0,
  },
  meta: { flex: 1, display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 },
  titleRow: { display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 },
  songTitle: { color: 'var(--text-secondary)', fontSize: 15, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  songArtist: { color: 'var(--text-dim)', fontSize: 12 },
  downloadedDot: { color: '#1ed760', fontSize: 11, flexShrink: 0 },
  iconBtn: { background: 'none', border: 'none', cursor: 'pointer', padding: '6px 8px', color: 'var(--text-dim)', fontSize: 16 },
  empty: { display: 'flex', flexDirection: 'column', alignItems: 'center', paddingTop: 80, gap: 10 },
  emptyTitle: { color: 'var(--text)', fontSize: 20, fontWeight: 700, margin: 0 },
  emptySub: { color: 'var(--text-dim)', fontSize: 14, margin: 0 },
  searchHint: { color: 'var(--text-dim)', fontSize: 14, textAlign: 'center', margin: '48px 28px' },
  // Modal
  overlay: {
    position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)',
    display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000,
  },
  modal: {
    background: 'var(--bg2)', borderRadius: 20,
    padding: 28, width: 380, display: 'flex', flexDirection: 'column', gap: 12,
    border: '1px solid var(--border)',
  },
  playlistModal: {
    background: 'var(--bg2)', borderRadius: 20,
    padding: 24, width: 420, maxHeight: '75vh', display: 'flex', flexDirection: 'column', gap: 12,
    border: '1px solid var(--border)',
  },
  playlistChoices: { display: 'flex', flexDirection: 'column', gap: 6, overflowY: 'auto' },
  playlistChoice: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: '12px 14px', background: 'var(--bg3)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 9, cursor: 'pointer', textAlign: 'left' },
  modalTitle: { color: 'var(--text)', fontSize: 20, fontWeight: 800, margin: 0, textAlign: 'center' },
  coverEditBtn: {
    alignSelf: 'center', position: 'relative',
    cursor: 'pointer', borderRadius: 12, overflow: 'hidden',
  },
  coverPreview: { width: 100, height: 100, borderRadius: 12, display: 'block', objectFit: 'cover' },
  coverOverlay: {
    position: 'absolute', bottom: 0, left: 0, right: 0,
    background: 'rgba(0,0,0,0.6)', padding: '5px 0',
    textAlign: 'center', color: '#ffffff', fontSize: 11, fontWeight: 700,
  },
  input: {
    background: 'var(--bg4)', border: '1px solid var(--border-strong)',
    borderRadius: 10, padding: 14, color: 'var(--text)', fontSize: 15,
    outline: 'none', width: '100%', boxSizing: 'border-box',
  },
  modalActions: { display: 'flex', gap: 10, marginTop: 4 },
  cancelBtn: {
    flex: 1, background: 'var(--bg4)', border: 'none',
    borderRadius: 10, padding: 14, color: 'var(--text-muted)', fontWeight: 600, cursor: 'pointer',
  },
  saveBtn: {
    flex: 1, background: '#1ed760', border: 'none',
    borderRadius: 10, padding: 14, color: '#000', fontWeight: 800, cursor: 'pointer',
  },
};
