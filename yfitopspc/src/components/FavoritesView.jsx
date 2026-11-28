import React, { useState, useMemo, useEffect, useRef } from 'react';
import { shallow } from 'zustand/shallow';
import useMusicStore from '../store/MusicStore';
import useSettingsStore from '../store/SettingsStore';
import { useT } from '../i18n';
import { pcFetchFolderPlaylistSongs, SERVER_URL } from '../api';

const fmt = (s) => {
  if (!s || s < 1) return '--:--';
  const m = Math.floor(s / 60), sec = Math.floor(s % 60);
  return `${m}:${sec.toString().padStart(2, '0')}`;
};

export default function FavoritesView() {
  const { songs, folderPlaylists, favorites, token, playSong, toggleFavorite, currentSong, playShuffle, addToQueue, addManyToQueue } = useMusicStore(
    state => ({
      songs: state.songs, folderPlaylists: state.folderPlaylists, favorites: state.favorites, token: state.token,
      playSong: state.playSong, toggleFavorite: state.toggleFavorite, currentSong: state.currentSong,
      playShuffle: state.playShuffle, addToQueue: state.addToQueue, addManyToQueue: state.addManyToQueue,
    }),
    shallow
  );
  const { downloadedSongIds } = useSettingsStore();
  const t = useT();
  const [folderFavoriteSongs, setFolderFavoriteSongs] = useState([]);
  const [loadingFolderFavorites, setLoadingFolderFavorites] = useState(false);
  const resolvedFolderFavoriteIds = useRef(new Set());

  useEffect(() => {
    let cancelled = false;
    const knownIds = new Set(songs.map(song => String(song.id)));
    resolvedFolderFavoriteIds.current.forEach(id => knownIds.add(id));
    const wanted = new Set(favorites.map(String).filter(id => !knownIds.has(id)));
    if (!wanted.size || !folderPlaylists.length || !token) return undefined;

    const loadMissingFavorites = async () => {
      setLoadingFolderFavorites(true);
      try {
        for (const playlist of folderPlaylists) {
          let offset = 0;
          let hasMore = true;
          while (hasMore && wanted.size && !cancelled) {
            const page = await pcFetchFolderPlaylistSongs(token, playlist.id, { offset, limit: 100 });
            const pageSongs = page.songs || [];
            const matches = pageSongs.filter(song => wanted.has(String(song.id)));
            if (matches.length) {
              matches.forEach(song => {
                const id = String(song.id);
                wanted.delete(id);
                resolvedFolderFavoriteIds.current.add(id);
              });
              setFolderFavoriteSongs(current => {
                const byId = new Map(current.map(song => [String(song.id), song]));
                matches.forEach(song => byId.set(String(song.id), song));
                return [...byId.values()];
              });
            }
            const previousOffset = offset;
            offset = page.nextOffset ?? offset + pageSongs.length;
            hasMore = Boolean(page.hasMore) && offset > previousOffset;
          }
          if (!wanted.size || cancelled) break;
        }
      } catch {
        if (!cancelled) console.warn('[Favoritos] No se pudieron resolver todos los favoritos de colecciones.');
      } finally {
        if (!cancelled) setLoadingFolderFavorites(false);
      }
    };

    loadMissingFavorites();
    return () => { cancelled = true; };
  }, [songs, folderPlaylists, favorites, token]);

  // Folder playlists now load metadata only. Resolve favorites absent from
  // the library using their paged song endpoints when this view opens.
  const allSongsById = useMemo(() => {
    const map = new Map(songs.map(s => [String(s.id), s]));
    folderFavoriteSongs.forEach(song => {
      if (!map.has(String(song.id))) map.set(String(song.id), song);
    });
    return map;
  }, [songs, folderFavoriteSongs]);

  const favSongs = favorites.map(id => allSongsById.get(String(id))).filter(Boolean);
  const [queuedId, setQueuedId] = useState(null);

  // Diagnóstico: si algún favorito no se ha podido resolver a una canción
  // real, se avisa por consola con el id exacto. Si esto aparece en la
  // consola de la app (F12 / DevTools), significa que ese id de favorito
  // no existe ni en la biblioteca ni en ninguna colección de carpeta
  // (canción borrada, o los datos no se han recargado todavía). Si NO
  // aparece nada aquí y aun así la lista sale vacía, es que esta versión
  // de FavoritesView.jsx no es la que se está ejecutando de verdad
  // (falta recompilar la app o el archivo no se reemplazó del todo).
  if (favorites.length > 0 && favSongs.length < favorites.length) {
    const missing = favorites.filter(id => !allSongsById.has(String(id)));
    if (missing.length > 0) {
      console.warn('[Favoritos] IDs guardados como favoritos que no se encuentran en ninguna canción cargada:', missing);
    }
  }

  const handleAddToQueue = (song, e) => {
    e.stopPropagation();
    addToQueue(song);
    setQueuedId(song.id);
    setTimeout(() => setQueuedId(null), 900);
  };

  return (
    <div style={styles.container}>
      <div style={styles.header}>
        <div>
          <h1 style={styles.title}>{t('favorites.title')}</h1>
          <span style={styles.sub}>{t('favorites.count', favSongs.length)}</span>
        </div>
        {favSongs.length > 0 && (
          <div style={styles.headerActions}>
            <button style={styles.queueAllBtn} onClick={() => addManyToQueue(favSongs)}>
              {t('favorites.addAllToQueue')}
            </button>
            <button style={styles.shuffleBtn} onClick={() => playShuffle(favSongs)}>
              {t('favorites.shuffle')}
            </button>
            <button style={styles.playBtn} onClick={() => playSong(favSongs[0], favSongs)}>
              {t('favorites.play')}
            </button>
          </div>
        )}
      </div>

      <div style={styles.list}>
        {loadingFolderFavorites && favSongs.length < favorites.length && (
          <p role="status" style={styles.sub}>{t('favorites.loading')}</p>
        )}
        {favSongs.map((song, index) => {
          const isActive = currentSong?.id === song.id;
          const isDownloaded = downloadedSongIds.includes(String(song.id));
          const cover = song.coverUrl ? `${SERVER_URL}${song.coverUrl}` : null;
          const justQueued = queuedId === song.id;
          return (
            <div
              key={song.id}
              style={{ ...styles.row, ...(isActive ? styles.rowActive : {}) }}
              onClick={() => playSong(song, favSongs)}
            >
              <span style={{ ...styles.idx, ...(isActive ? { color: '#1ed760' } : {}) }}>
                {isActive ? '▶' : index + 1}
              </span>
              {cover
                ? <img src={cover} style={styles.cover} alt="" loading="lazy" />
                : <div style={styles.coverEmpty}>♪</div>
              }
              <div style={styles.meta}>
                <span style={styles.titleRow}>
                  <span style={{ ...styles.songTitle, ...(isActive ? { color: '#1ed760' } : {}) }}>
                    {song.title}
                  </span>
                  {isDownloaded && <span style={styles.downloadedDot} title={t('songs.downloadedTooltip')}>⬇</span>}
                </span>
                <span style={styles.songArtist}>{song.artist} · {fmt(song.duration)}</span>
              </div>
              <button
                style={{ ...styles.favBtn, ...(justQueued ? { color: '#1ed760' } : {}) }}
                onClick={e => handleAddToQueue(song, e)}
                title={t('favorites.addToQueue')}
              >
                <span style={{ color: justQueued ? '#1ed760' : 'var(--text-dim)', fontSize: 18 }}>
                  {justQueued ? '✓' : '+'}
                </span>
              </button>
              <button
                style={styles.favBtn}
                onClick={e => { e.stopPropagation(); toggleFavorite(song.id); }}
              >
                <span style={{ color: '#1ed760', fontSize: 18 }}>♥</span>
              </button>
            </div>
          );
        })}

        {favSongs.length === 0 && (
          <div style={styles.empty}>
            <span style={{ fontSize: 56 }}>🤍</span>
            <p style={styles.emptyTitle}>{t('favorites.empty')}</p>
            <p style={styles.emptySub}>{t('favorites.emptyHint')}</p>
          </div>
        )}
      </div>
    </div>
  );
}

const styles = {
  container: { padding: '0 0 20px 0' },
  header: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', padding: '28px 28px 16px' },
  title: { fontSize: 28, fontWeight: 800, color: 'var(--text)', letterSpacing: -0.5, margin: 0 },
  sub: { fontSize: 12, color: 'var(--text-dim)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: 1 },
  headerActions: { display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' },
  queueAllBtn: {
    background: 'none', border: '1px solid var(--border-strong)',
    borderRadius: 20, padding: '8px 14px',
    color: 'var(--text-muted)', fontSize: 12, fontWeight: 700, cursor: 'pointer',
  },
  shuffleBtn: {
    background: 'none', border: '1px solid #1ed76055',
    borderRadius: 20, padding: '8px 16px',
    color: '#1ed760', fontSize: 13, fontWeight: 700, cursor: 'pointer',
  },
  playBtn: {
    background: '#1ed760', border: 'none',
    borderRadius: 20, padding: '8px 18px',
    color: '#000', fontSize: 13, fontWeight: 800, cursor: 'pointer',
  },
  list: {},
  row: {
    display: 'flex', alignItems: 'center',
    padding: '9px 20px', margin: '1px 8px',
    borderRadius: 8, cursor: 'pointer', transition: 'background 0.1s',
  },
  rowActive: { background: 'var(--bg3)' },
  idx: { width: 28, color: 'var(--text-dim)', fontSize: 13, textAlign: 'center', fontWeight: 600, flexShrink: 0 },
  cover: { width: 44, height: 44, borderRadius: 6, marginRight: 12, objectFit: 'cover', flexShrink: 0 },
  coverEmpty: {
    width: 44, height: 44, borderRadius: 6, marginRight: 12,
    background: 'var(--bg3)', display: 'flex', alignItems: 'center', justifyContent: 'center',
    fontSize: 18, color: 'var(--text-faint)', flexShrink: 0,
  },
  meta: { flex: 1, display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 },
  titleRow: { display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 },
  songTitle: { color: 'var(--text-secondary)', fontSize: 15, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  songArtist: { color: 'var(--text-dim)', fontSize: 12 },
  downloadedDot: { color: '#1ed760', fontSize: 11, flexShrink: 0 },
  favBtn: { background: 'none', border: 'none', cursor: 'pointer', padding: '6px 8px' },
  empty: { display: 'flex', flexDirection: 'column', alignItems: 'center', paddingTop: 100, gap: 12 },
  emptyTitle: { color: 'var(--text)', fontSize: 20, fontWeight: 700, margin: 0 },
  emptySub: { color: 'var(--text-dim)', fontSize: 14, margin: 0, textAlign: 'center' },
};