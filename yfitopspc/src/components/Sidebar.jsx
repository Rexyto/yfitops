import React, { useEffect, useMemo, useState } from 'react';
import { shallow } from 'zustand/shallow';
import useMusicStore from '../store/MusicStore';
import useSettingsStore from '../store/SettingsStore';
import { useT } from '../i18n';
import { SERVER_URL } from '../api';

function Icon({ name }) {
  const paths = {
    home: <><path d="m3 10 9-7 9 7" /><path d="M5 9v11h14V9M9 20v-6h6v6" /></>,
    search: <><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.2 4.2" /></>,
    heart: <path d="M20.8 8.8c0 4.1-8.8 10-8.8 10s-8.8-5.9-8.8-10a4.8 4.8 0 0 1 8.8-2.6 4.8 4.8 0 0 1 8.8 2.6Z" />,
    radio: <><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="2" /><path d="M12 3.5v3M20.5 12h-3M12 20.5v-3M3.5 12h3" /></>,
    list: <><path d="M4 6h16M4 12h16M4 18h16" /><path d="M2 6h.01M2 12h.01M2 18h.01" /></>,
    plus: <><path d="M12 5v14M5 12h14" /></>,
    collapse: <><path d="M9 4H4v5M15 4h5v5M20 15v5h-5M9 20H4v-5" /></>,
  };
  return (
    <svg className="library-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[name]}
    </svg>
  );
}

function PlaylistArtwork({ playlist }) {
  const cover = playlist.coverUrl ? `${SERVER_URL}${playlist.coverUrl}` : null;
  return cover
    ? <img src={cover} alt="" loading="lazy" />
    : <span className="library-art-fallback" style={{ backgroundColor: playlist.coverColor || '#29352d' }} aria-hidden="true">♫</span>;
}

export default function Sidebar({ tab, navigate, onSelectPlaylist, onToggleCollapsed, collapsed }) {
  const { playlists, folderPlaylists, activeListeners } = useMusicStore(
    state => ({ playlists: state.playlists, folderPlaylists: state.folderPlaylists, activeListeners: state.activeListeners }),
    shallow
  );
  const { isOnline } = useSettingsStore(state => ({ isOnline: state.isOnline }), shallow);
  const t = useT();
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const [selectedCollectionKey, setSelectedCollectionKey] = useState('');

  useEffect(() => {
    setFilter(tab === 'favorites' ? 'favorites' : tab === 'playlists' ? 'playlists' : 'all');
  }, [tab]);

  const collections = useMemo(() => [
    ...playlists.map(playlist => ({ playlist, type: 'manual' })),
    ...folderPlaylists.map(playlist => ({ playlist, type: 'folder' })),
  ], [playlists, folderPlaylists]);
  const visibleCollections = collections.filter(({ playlist }) =>
    filter !== 'favorites' && playlist.name?.toLowerCase().includes(query.trim().toLowerCase())
  );
  const showFavorites = filter !== 'playlists' && t('favorites.title').toLowerCase().includes(query.trim().toLowerCase());

  const chooseFilter = (nextFilter, nextTab) => {
    setFilter(nextFilter);
    navigate(nextTab);
  };

  return (
    <aside className={`desktop-sidebar${collapsed ? ' collapsed' : ''}`}>
      <nav className="sidebar-primary-nav" aria-label={t('navigation.primary')}>
        <button type="button" className={`sidebar-primary-item${tab === 'home' ? ' active' : ''}`} onClick={() => navigate('home')} title={t('home.title')}>
          <Icon name="home" /><span>{t('home.title')}</span>
        </button>
        <button type="button" className={`sidebar-primary-item${tab === 'songs' ? ' active' : ''}`} onClick={() => navigate('songs')} title={t('nav.search')}>
          <Icon name="search" /><span>{t('nav.search')}</span>
        </button>
        <button type="button" className={`sidebar-primary-item${tab === 'radio' ? ' active' : ''}`} onClick={() => navigate('radio')} title={t('radio.title')}>
          <Icon name="radio" /><span>{t('radio.title')}</span>
        </button>
      </nav>

      <section className="library-panel">
        <header className="library-heading">
          <button type="button" className="library-title" onClick={() => chooseFilter('all', 'home')}>
            <Icon name="list" /><span>{t('library.title')}</span>
          </button>
          <div className="library-heading-actions">
            <button type="button" className="library-icon-button" onClick={() => setCreateMenuOpen(value => !value)} aria-label={t('library.create')} aria-expanded={createMenuOpen} title={t('library.create')}>
              <Icon name="plus" />
            </button>
            <button type="button" className="library-icon-button library-collapse-button" onClick={onToggleCollapsed} aria-label={t('navigation.toggleSidebar')} title={t('navigation.toggleSidebar')}>
              <Icon name="collapse" />
            </button>
          </div>
          {createMenuOpen && (
            <div className="library-create-menu" role="menu">
              <button type="button" role="menuitem" onClick={() => { setCreateMenuOpen(false); navigate('playlists'); }}>
                <span className="library-create-icon"><Icon name="plus" /></span>
                <span><strong>{t('library.create')}</strong><small>{t('library.createHint')}</small></span>
              </button>
            </div>
          )}
        </header>

        <div className="library-filters" role="group" aria-label={t('library.title')}>
          <button type="button" className={filter === 'all' ? 'active' : ''} onClick={() => chooseFilter('all', 'home')}>{t('library.all')}</button>
          <button type="button" className={filter === 'playlists' ? 'active' : ''} onClick={() => chooseFilter('playlists', 'playlists')}>{t('nav.playlists')}</button>
          <button type="button" className={filter === 'favorites' ? 'active' : ''} onClick={() => chooseFilter('favorites', 'favorites')}>{t('nav.favorites')}</button>
        </div>

        <label className="library-search">
          <Icon name="search" />
          <input value={query} onChange={event => setQuery(event.target.value)} placeholder={t('library.search')} />
          {query && <button type="button" onClick={() => setQuery('')} aria-label={t('library.clearSearch')}>×</button>}
        </label>

        <div className="library-list">
          {showFavorites && (
            <button type="button" className={`library-item${tab === 'favorites' ? ' active' : ''}`} onClick={() => navigate('favorites')}>
              <span className="library-item-art favorite-cover">♥</span>
              <span className="library-item-copy"><strong>{t('favorites.title')}</strong><small>{t('library.favoriteTracks')}</small></span>
            </button>
          )}
          {visibleCollections.map(({ playlist, type }) => (
            <button
              type="button"
              className={`library-item${tab === 'playlists' && selectedCollectionKey === `${type}-${playlist.id}` ? ' active' : ''}`}
              key={`${type}-${playlist.id}`}
              onClick={() => {
                setSelectedCollectionKey(`${type}-${playlist.id}`);
                onSelectPlaylist(playlist, type);
              }}
              title={playlist.name}
            >
              <span className="library-item-art"><PlaylistArtwork playlist={playlist} /></span>
              <span className="library-item-copy"><strong>{playlist.name}</strong><small>{type === 'folder' ? t('home.folderPlaylist') : t('home.playlist')}</small></span>
            </button>
          ))}
          {!showFavorites && visibleCollections.length === 0 && (
            <p className="library-empty">{query ? t('library.noResults') : t('library.empty')}</p>
          )}
        </div>
      </section>

      <footer className="sidebar-footer">
        {!isOnline && <span className="sidebar-status offline"><i />{t('sidebar.offline')}</span>}
        {activeListeners > 0 && <span className="sidebar-status"><i />{t('sidebar.listening', activeListeners)}</span>}
      </footer>
    </aside>
  );
}