import React from 'react';
import { shallow } from 'zustand/shallow';
import useMusicStore from '../store/MusicStore';
import { SERVER_URL } from '../api';
import { useT } from '../i18n';

function Cover({ coverUrl, name }) {
  return coverUrl
    ? <img src={`${SERVER_URL}${coverUrl}`} alt="" loading="lazy" />
    : <span className="home-cover-fallback" aria-label={name}>♫</span>;
}

export default function HomeView({ navigate, onSelectPlaylist }) {
  const { username, songs, recentPlays, playlists, folderPlaylists, favorites, playSong } = useMusicStore(
    state => ({
      username: state.username,
      songs: state.songs,
      recentPlays: state.recentPlays,
      playlists: state.playlists,
      folderPlaylists: state.folderPlaylists,
      favorites: state.favorites,
      playSong: state.playSong,
    }),
    shallow
  );
  const t = useT();
  const recentSongs = [];
  const seenRecentSongIds = new Set();
  recentPlays.forEach(play => {
    const song = songs.find(item => String(item.id) === String(play.id));
    if (!song || seenRecentSongIds.has(String(song.id))) return;
    seenRecentSongIds.add(String(song.id));
    recentSongs.push(song);
  });
  const featuredSong = recentSongs[0] || songs.find(song => favorites.some(id => String(id) === String(song.id)));
  const featuredQueue = recentSongs.length ? recentSongs : featuredSong ? [featuredSong] : [];
  const collections = [
    ...playlists.map(playlist => ({ playlist, type: 'manual' })),
    ...folderPlaylists.map(playlist => ({ playlist, type: 'folder' })),
  ];

  const openCollection = item => onSelectPlaylist(item.playlist, item.type);

  return (
    <div className="home-view">
      <section className="home-hero">
        <div className="home-hero-cover">
          {featuredSong?.coverUrl
            ? <img src={`${SERVER_URL}${featuredSong.coverUrl}`} alt="" />
            : <div className="home-hero-art-fallback" aria-hidden="true">♫</div>
          }
          <div className="home-hero-art-shade" />
        </div>
        <div className="home-hero-content">
          <span className="home-eyebrow">{t('home.eyebrow')}</span>
          <h1>{t('home.greeting', username || t('home.listener'))}</h1>
          <p>{featuredSong ? t('home.continueWith', featuredSong.title) : t('home.subtitle')}</p>
          <div className="home-hero-actions">
            {featuredSong && (
              <button
                type="button"
                className="home-play-button"
                onClick={() => playSong(featuredSong, featuredQueue)}
                aria-label={`${t('home.play')}: ${featuredSong.title}`}
              >
                <span aria-hidden="true">▶</span>
                {t('home.play')}
              </button>
            )}
            <button type="button" className="home-browse-button" onClick={() => navigate('songs')}>
              {t('home.browse')}
            </button>
          </div>
        </div>
        <div className="home-hero-orbit" aria-hidden="true" />
      </section>

      <section className="home-section">
        <div className="home-section-heading">
          <h2>{t('home.quickAccess')}</h2>
        </div>
        <div className="home-quick-grid">
          <button type="button" className="home-quick-card home-favorites-card" onClick={() => navigate('favorites')}>
            <span className="home-quick-cover favorite-cover" aria-hidden="true">♥</span>
            <span>{t('favorites.title')}</span>
            <span className="home-quick-play" aria-hidden="true">▶</span>
          </button>
          {collections.slice(0, 5).map(({ playlist, type }) => (
            <button
              type="button"
              className="home-quick-card"
              key={`${type}-${playlist.id}`}
              onClick={() => openCollection({ playlist, type })}
              title={playlist.name}
            >
              <span className="home-quick-cover" style={{ backgroundColor: playlist.coverColor || '#29352d' }}>
                <Cover coverUrl={playlist.coverUrl} name={playlist.name} />
              </span>
              <span>{playlist.name}</span>
              <span className="home-quick-play" aria-hidden="true">▶</span>
            </button>
          ))}
        </div>
      </section>

      {recentSongs.length > 0 && (
        <section className="home-section">
          <div className="home-section-heading">
            <div>
              <h2>{t('home.recentlyPlayed')}</h2>
              <p>{t('home.recentlyPlayedHint')}</p>
            </div>
            <button type="button" onClick={() => navigate('songs')}>{t('home.showSongs')}</button>
          </div>
          <div className="home-card-grid">
            {recentSongs.slice(0, 6).map((song, index) => (
              <button
                type="button"
                className="home-media-card"
                key={`${song.id}-${index}`}
                onClick={() => playSong(song, recentSongs)}
              >
                <span className="home-media-cover"><Cover coverUrl={song.coverUrl} name={song.title} /></span>
                <strong title={song.title}>{song.title}</strong>
                <span title={song.artist}>{song.artist}</span>
                <i className="home-media-play" aria-hidden="true">▶</i>
              </button>
            ))}
          </div>
        </section>
      )}

      {collections.length > 0 && (
        <section className="home-section">
          <div className="home-section-heading">
            <div>
              <h2>{t('home.yourPlaylists')}</h2>
              <p>{t('home.yourPlaylistsHint')}</p>
            </div>
            <button type="button" onClick={() => navigate('playlists')}>{t('home.showAll')}</button>
          </div>
          <div className="home-card-grid">
            {collections.slice(0, 6).map(({ playlist, type }) => (
              <button
                type="button"
                className="home-media-card"
                key={`${type}-${playlist.id}`}
                onClick={() => openCollection({ playlist, type })}
              >
                <span className="home-media-cover" style={{ backgroundColor: playlist.coverColor || '#29352d' }}>
                  <Cover coverUrl={playlist.coverUrl} name={playlist.name} />
                </span>
                <strong title={playlist.name}>{playlist.name}</strong>
                <span>{type === 'folder' ? t('home.folderPlaylist') : t('home.playlist')}</span>
                <i className="home-media-play" aria-hidden="true">▶</i>
              </button>
            ))}
          </div>
        </section>
      )}

      {!collections.length && !recentSongs.length && (
        <section className="home-empty">
          <span aria-hidden="true">♫</span>
          <h2>{t('home.emptyTitle')}</h2>
          <p>{t('home.emptyHint')}</p>
          <button type="button" className="home-play-button" onClick={() => navigate('songs')}>{t('home.browse')}</button>
        </section>
      )}
    </div>
  );
}
