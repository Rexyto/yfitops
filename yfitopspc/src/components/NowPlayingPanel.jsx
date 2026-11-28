import React from 'react';
import { shallow } from 'zustand/shallow';
import useMusicStore from '../store/MusicStore';
import { SERVER_URL } from '../api';
import { useT } from '../i18n';

export default function NowPlayingPanel() {
  const { currentSong, queue, favorites, toggleFavorite } = useMusicStore(
    state => ({
      currentSong: state.currentSong,
      queue: state.queue,
      favorites: state.favorites,
      toggleFavorite: state.toggleFavorite,
    }),
    shallow
  );
  const t = useT();

  if (!currentSong) return null;

  const cover = currentSong.coverUrl ? `${SERVER_URL}${currentSong.coverUrl}` : null;
  const isFavorite = favorites.includes(currentSong.id);

  return (
    <aside className="now-playing-panel" aria-label={t('player.nowPlaying')}>
      <div className="now-playing-heading">
        <span>{t('player.nowPlaying')}</span>
        <span className="now-playing-live" aria-hidden="true" />
      </div>
      <div className="now-playing-artwork">
        {cover
          ? <img src={cover} alt="" />
          : <div className="now-playing-artwork-empty" aria-hidden="true">♫</div>
        }
      </div>
      <div className="now-playing-track">
        <div className="now-playing-track-copy">
          <h2 title={currentSong.title}>{currentSong.title}</h2>
          <p title={currentSong.artist}>{currentSong.artist}</p>
        </div>
        <button
          type="button"
          className={`now-playing-favorite${isFavorite ? ' active' : ''}`}
          onClick={() => toggleFavorite(currentSong.id)}
          aria-label={`${isFavorite ? t('playlists.removeFavorite') : t('playlists.addFavorite')}: ${currentSong.title}`}
          aria-pressed={isFavorite}
        >
          {isFavorite ? '♥' : '♡'}
        </button>
      </div>

      {currentSong.album && currentSong.album !== 'Desconocido' && (
        <div className="now-playing-album">
          <span>{t('songs.album')}</span>
          <strong title={currentSong.album}>{currentSong.album}</strong>
        </div>
      )}

      <section className="now-playing-queue" aria-label={t('queue.title')}>
        <div className="now-playing-queue-heading">
          <h3>{t('queue.title')}</h3>
          <span>{t('queue.waiting', queue.length)}</span>
        </div>
        {queue.length > 0 ? (
          <div className="now-playing-queue-list">
            {queue.slice(0, 4).map((song, index) => {
              const songCover = song.coverUrl ? `${SERVER_URL}${song.coverUrl}` : null;
              return (
                <div className="now-playing-queue-item" key={`${song.id || song.title}-${index}`}>
                  {songCover
                    ? <img src={songCover} alt="" />
                    : <span className="now-playing-queue-empty" aria-hidden="true">♫</span>
                  }
                  <span className="now-playing-queue-copy">
                    <strong title={song.title}>{song.title}</strong>
                    <small title={song.artist}>{song.artist}</small>
                  </span>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="now-playing-queue-empty-copy">{t('queue.empty')}</p>
        )}
      </section>
    </aside>
  );
}
