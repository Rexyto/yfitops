import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LinearGradient } from 'expo-linear-gradient';
import Icon from '../components/Icon';
import { ActivityIndicator, View, FlatList, StyleSheet, TouchableOpacity, Text, Image, StatusBar, TextInput, ScrollView, Modal, Alert, Share } from 'react-native';
import ProfileAvatarButton from '../components/ProfileAvatarButton';
import { MusicContext } from '../context/MusicContext';
import { useSettings } from '../context/SettingsContext';
import { useTheme } from '../theme';
import { useT } from '../i18n';
import { resolveMediaUrl } from '../utils/mediaUrl';

const SEARCH_HISTORY_KEY = 'yfitops.searchHistory';
const parseSongGenres = value => String(value || '')
  .split(/[,;|]/)
  .map(genre => genre.trim())
  .filter(Boolean);

const GENRE_TILE_PALETTES = [
  ['#a21caf', '#4a044e'],
  ['#dc2626', '#450a0a'],
  ['#0891b2', '#164e63'],
  ['#16a34a', '#14532d'],
  ['#ea580c', '#431407'],
  ['#4f46e5', '#1e1b4b'],
  ['#be123c', '#4c0519'],
  ['#ca8a04', '#422006'],
];

const getGenrePalette = name => {
  let hash = 0;
  for (const character of name) hash = (hash * 31 + character.charCodeAt(0)) | 0;
  return GENRE_TILE_PALETTES[Math.abs(hash) % GENRE_TILE_PALETTES.length];
};

export default function SongsScreen({ onOpenProfile, onOpenPlaylist }) {
  const { songs, playlists, profile, updatePlaylist, playSong, toggleFavorite, favorites, currentSong, SERVER_URL, loadPlaylists, addToQueue, shareSong, isRadioActive, radioLoading, radioError, startRadio, stopRadio } = useContext(MusicContext);
  const { downloadedSongIds } = useSettings();
  const { colors } = useTheme();
  const t = useT();
  const styles = makeStyles(colors);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [browseCategory, setBrowseCategory] = useState('songs');
  const [selectedArtist, setSelectedArtist] = useState(null);
  const [selectedGenre, setSelectedGenre] = useState(null);
  const [searchHistory, setSearchHistory] = useState([]);
  const searchHistoryRef = useRef([]);
  const searchInputRef = useRef(null);
  const [queuedId, setQueuedId] = useState(null);
  const [addingSong, setAddingSong] = useState(null);
  const [addingToPlaylist, setAddingToPlaylist] = useState(false);
  const editablePlaylists = playlists.filter(playlist =>
    playlist.userId === profile?.id
    || playlist.collaborators?.some(item => item.userId === profile?.id && item.permission === 'edit')
  );

  const normalizedSearch = debouncedSearch.trim().toLocaleLowerCase();
  const searchFieldsRef = useRef(new WeakMap());
  const getSearchFields = useCallback(song => {
    let fields = searchFieldsRef.current.get(song);
    if (!fields) {
      const title = String(song.title || '').trim().toLocaleLowerCase();
      const artist = String(song.artist || '').trim();
      const album = String(song.album || '');
      const genre = String(song.genre || '');
      fields = {
        title,
        artist: artist.toLocaleLowerCase(),
        searchable: `${title} ${artist} ${album} ${genre}`.toLocaleLowerCase(),
      };
      searchFieldsRef.current.set(song, fields);
    }
    return fields;
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 180);
    return () => clearTimeout(timer);
  }, [search]);

  const filteredSongs = useMemo(() => {
    if (!normalizedSearch) return songs;
    if (browseCategory === 'artists' && !selectedArtist) return [];
    const exactTitleMatches = [];
    const otherMatches = [];
    for (const song of songs) {
      const fields = getSearchFields(song);
      if (!fields.searchable.includes(normalizedSearch)) continue;
      if (fields.title === normalizedSearch) exactTitleMatches.push(song);
      else otherMatches.push(song);
    }
    return [...exactTitleMatches, ...otherMatches];
  }, [browseCategory, getSearchFields, normalizedSearch, selectedArtist, songs]);
  const allArtists = useMemo(() => {
    if (browseCategory !== 'artists') return [];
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
  }, [browseCategory, songs]);
  const allGenres = useMemo(() => {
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
  const groupedArtists = useMemo(() => {
    if (browseCategory === 'artists') {
      return normalizedSearch
        ? allArtists.filter(artist => artist.name.toLocaleLowerCase().includes(normalizedSearch))
        : allArtists;
    }
    if (!normalizedSearch) return allArtists;
    const exactTitleSongs = filteredSongs.filter(song => getSearchFields(song).title === normalizedSearch);
    const titleMatches = filteredSongs.filter(song => getSearchFields(song).title.includes(normalizedSearch));
    const sourceSongs = exactTitleSongs.length
      ? exactTitleSongs
      : titleMatches.length
        ? titleMatches
        : filteredSongs;
    const groups = new Map();
    for (const song of sourceSongs) {
      const name = String(song.artist || '').trim();
      const key = getSearchFields(song).artist;
      if (!key) continue;
      const group = groups.get(key) || { name, count: 0, coverUrl: song.coverUrl };
      group.count += 1;
      groups.set(key, group);
    }
    return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [allArtists, browseCategory, filteredSongs, getSearchFields, normalizedSearch]);
  const selectedArtistSongs = useMemo(() => {
    if (!selectedArtist) return [];
    const artistKey = selectedArtist.name.trim().toLocaleLowerCase();
    return songs.filter(song => String(song.artist || '').trim().toLocaleLowerCase() === artistKey);
  }, [selectedArtist, songs]);
  const selectedGenreSongs = useMemo(() => {
    if (!selectedGenre) return [];
    const genreKey = selectedGenre.toLocaleLowerCase();
    return songs.filter(song => parseSongGenres(song.genre)
      .some(genre => genre.toLocaleLowerCase() === genreKey))
      .filter(song => !normalizedSearch || getSearchFields(song).searchable.includes(normalizedSearch));
  }, [getSearchFields, normalizedSearch, selectedGenre, songs]);
  const artistResults = useMemo(() => {
    if (!normalizedSearch) return selectedArtistSongs;
    return selectedArtistSongs.filter(song => getSearchFields(song).searchable.includes(normalizedSearch));
  }, [getSearchFields, normalizedSearch, selectedArtistSongs]);
  const results = selectedArtist
    ? artistResults
    : selectedGenre
      ? selectedGenreSongs
    : browseCategory === 'artists'
      ? groupedArtists
      : browseCategory === 'genres'
        ? (normalizedSearch
          ? allGenres.filter(genre => genre.name.toLocaleLowerCase().includes(normalizedSearch))
          : allGenres)
        : (normalizedSearch ? filteredSongs : []);

  useEffect(() => {
    let cancelled = false;
    AsyncStorage.getItem('yfitops.searchHistory')
      .then(value => {
        if (cancelled || !value) return;
        const parsed = JSON.parse(value);
        if (!Array.isArray(parsed)) return;
        const history = parsed
          .map(item => typeof item === 'string' ? { type: 'query', query: item } : item)
          .filter(item => (
            (item?.type === 'query' && typeof item.query === 'string')
            || (item?.type === 'song' && item.song && item.song.id !== undefined)
          ))
          .slice(0, 10);
        searchHistoryRef.current = history;
        setSearchHistory(history);
      })
      .catch(error => console.warn('No se pudo cargar el historial de búsqueda:', error.message));
    return () => { cancelled = true; };
  }, []);

  const saveSearchHistory = nextHistory => {
    searchHistoryRef.current = nextHistory;
    setSearchHistory(nextHistory);
    AsyncStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(nextHistory))
      .catch(error => console.warn('No se pudo guardar el historial de búsqueda:', error.message));
  };

  const rememberSearch = value => {
    const query = String(value || '').trim();
    if (!query) return;
    const key = query.toLocaleLowerCase();
    const nextHistory = [
      { type: 'query', query },
      ...searchHistoryRef.current.filter(item => item.type !== 'query' || item.query.toLocaleLowerCase() !== key),
    ].slice(0, 10);
    saveSearchHistory(nextHistory);
  };

  const rememberSong = (song, query) => {
    const normalizedQuery = String(query || '').trim().toLocaleLowerCase();
    const historySong = {
      id: song.id,
      title: song.title,
      artist: song.artist,
      album: song.album,
      duration: song.duration,
      url: song.url,
      coverUrl: song.coverUrl,
    };
    const nextHistory = [
      { type: 'song', query: String(query || '').trim(), song: historySong },
      ...searchHistoryRef.current.filter(item => (
        item.type === 'song'
          ? String(item.song.id) !== String(song.id)
          : item.query.toLocaleLowerCase() !== normalizedQuery
      )),
    ].slice(0, 10);
    saveSearchHistory(nextHistory);
  };

  const clearSearchHistory = () => {
    searchHistoryRef.current = [];
    setSearchHistory([]);
    AsyncStorage.removeItem(SEARCH_HISTORY_KEY)
      .catch(error => console.warn('No se pudo borrar el historial de búsqueda:', error.message));
  };

  const handleRadioPress = () => {
    if (isRadioActive) {
      stopRadio();
      return;
    }
    startRadio().catch(error => Alert.alert(t('radio.title'), error.message || t('radio.start')));
  };

  const handleShareSong = async (song, event) => {
    event?.stopPropagation();
    try {
      const { shareUrl } = await shareSong(song.id);
      if (!shareUrl) throw new Error(t('songs.shareError'));
      await Share.share({ message: shareUrl, url: shareUrl });
    } catch (error) {
      Alert.alert(t('login.errorTitle'), error.message || t('songs.shareError'));
    }
  };

  const handlePlaylistUpdateError = (error, playlistId) => {
    if (error.code !== 'PLAYLIST_EDIT_CONFLICT') {
      Alert.alert(t('login.errorTitle'), error.message || t('playlists.loadError'));
      return;
    }
    Alert.alert('Conflicto de edición', error.message, [
      { text: 'Mantener cambios', style: 'cancel' },
      {
        text: 'Recargar última versión',
        onPress: async () => {
          await loadPlaylists();
          setAddingSong(null);
          if (playlistId) {
            Alert.alert('Playlist actualizada', 'Vuelve a abrir la playlist para revisar su contenido.');
          }
        },
      },
    ]);
  };

  const handleSearchChange = value => {
    setSearch(value);
    if (!selectedArtist && !selectedGenre && browseCategory !== 'artists' && browseCategory !== 'genres') {
      setBrowseCategory('songs');
    }
  };

  const handleAddToPlaylist = async playlist => {
    if (!addingSong || addingToPlaylist) return;
    const songIds = (playlist.songs || []).map(String);
    if (songIds.includes(String(addingSong.id))) {
      Alert.alert(t('login.errorTitle'), t('songs.alreadyInPlaylist'));
      return;
    }
    setAddingToPlaylist(true);
    try {
      await updatePlaylist(playlist.id, { songs: [...songIds, String(addingSong.id)] });
      setAddingSong(null);
      Alert.alert(t('songs.addedToPlaylist', playlist.name));
    } catch (error) {
      handlePlaylistUpdateError(error, playlist.id);
    } finally {
      setAddingToPlaylist(false);
    }
  };

  const fmt = (s) => {
    if (!s || s < 1) return '--:--';
    const m = Math.floor(s / 60), sec = Math.floor(s % 60);
    return `${m}:${sec.toString().padStart(2, '0')}`;
  };

  const renderSong = ({ item, index, queue = results }) => {
    const isActive = currentSong?.id === item.id;
    const isFav = favorites.some(id => String(id) === String(item.id));
    const isDownloaded = downloadedSongIds.includes(String(item.id));
    const cover = resolveMediaUrl(SERVER_URL, item.coverUrl);
    return (
      <TouchableOpacity
        style={[styles.songRow, isActive && styles.songRowActive]}
        onPress={() => {
          rememberSong(item, search);
          playSong(item, queue);
        }}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={`${item.title}, ${item.artist}, ${fmt(item.duration)}`}
        accessibilityState={{ selected: isActive }}
      >
        <Text style={[styles.songIndex, isActive && { color: '#1ed760' }]}>{isActive ? '▶' : index + 1}</Text>
        {cover
          ? <Image source={{ uri: cover }} style={styles.songCover} resizeMode="cover" resizeMethod="resize" fadeDuration={0} />
          : <View style={[styles.songCover, styles.songCoverEmpty]}><Icon name="musical-note" size={18} color={colors.textFaint} /></View>
        }
        <View style={styles.songMeta}>
          <View style={styles.titleRow}>
            <Text style={[styles.songTitle, isActive && styles.songTitleActive]} numberOfLines={1}>{item.title}</Text>
            {isDownloaded && <Icon name="download-outline" size={12} color="#1ed760" />}
          </View>
          <Text style={styles.songArtist} numberOfLines={1}>{item.artist} · {fmt(item.duration)}</Text>
        </View>
        <TouchableOpacity
          onPress={() => { addToQueue(item); setQueuedId(item.id); setTimeout(() => setQueuedId(null), 900); }}
          style={styles.favBtn}
          accessibilityRole="button"
          accessibilityLabel={t('songs.addToQueue')}
          accessibilityState={{ selected: queuedId === item.id }}
        >
          <Text style={{ color: queuedId === item.id ? '#1ed760' : colors.textFaint, fontSize: 17, fontWeight: '700' }}>
            {queuedId === item.id ? '✓' : '+'}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => setAddingSong(item)}
          style={styles.favBtn}
          accessibilityRole="button"
          accessibilityLabel={t('songs.addToPlaylist')}
        >
          <Icon name="list" size={18} color={colors.textDim} />
        </TouchableOpacity>
        <TouchableOpacity
          onPress={event => handleShareSong(item, event)}
          style={styles.favBtn}
          accessibilityRole="button"
          accessibilityLabel={t('songs.share')}
        >
          <Icon name="share-outline" size={18} color={colors.textDim} />
        </TouchableOpacity>
        <TouchableOpacity onPress={() => toggleFavorite(item.id)} style={styles.favBtn} accessibilityRole="button" accessibilityLabel={t(isFav ? 'player.removeFavorite' : 'player.addFavorite')} accessibilityState={{ selected: isFav }}>
          <Icon name={isFav ? 'heart' : 'heart-outline'} size={18} color={isFav ? '#1ed760' : colors.textDim} />
        </TouchableOpacity>
      </TouchableOpacity>
    );
  };

  const renderArtist = item => {
    const cover = resolveMediaUrl(SERVER_URL, item.coverUrl);
    return (
      <TouchableOpacity
        style={styles.browseRow}
        onPress={() => {
          rememberSearch(search);
          setSelectedArtist(item);
          setSearch('');
          setDebouncedSearch('');
          setBrowseCategory('songs');
        }}
        activeOpacity={0.75}
        accessibilityRole="button"
        accessibilityLabel={item.name}
      >
        {cover
          ? <Image source={{ uri: cover }} style={[styles.browseCover, styles.artistCover]} resizeMode="cover" />
          : <View style={[styles.browseCover, styles.emptyBrowseCover, styles.artistCover]}><Icon name="person-outline" size={22} color={colors.textMuted} /></View>
        }
        <View style={styles.browseMeta}>
          <Text style={styles.browseTitle} numberOfLines={1}>{item.name}</Text>
          <Text style={styles.browseSubtitle}>{t('search.artistSongCount', item.count)}</Text>
        </View>
        <Icon name="chevron-forward" size={18} color={colors.textDim} />
      </TouchableOpacity>
    );
  };

  const renderGenre = item => (
    <TouchableOpacity
      style={styles.genreTile}
      onPress={() => {
        setSelectedGenre(item.name);
        setSearch('');
        setDebouncedSearch('');
      }}
      activeOpacity={0.75}
      accessibilityRole="button"
      accessibilityLabel={item.name}
    >
      <LinearGradient colors={getGenrePalette(item.name)} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.genreTileSurface}>
        <View style={styles.genreTileText}>
          <Text style={styles.genreTileName} numberOfLines={2}>{item.name}</Text>
        </View>
        <Icon name="musical-notes" size={78} color="rgba(255,255,255,0.10)" style={styles.genreTileArtwork} />
      </LinearGradient>
    </TouchableOpacity>
  );

  const showExplore = !selectedArtist && !selectedGenre && !normalizedSearch && browseCategory === 'songs';
  const genreGrid = !selectedGenre && browseCategory === 'genres';

  return (
    <View style={styles.container}>
      <StatusBar barStyle={colors.statusBar === 'light' ? 'light-content' : 'dark-content'} backgroundColor={colors.bg0} />
      <View style={styles.header}>
        {selectedArtist || selectedGenre || browseCategory === 'artists' || browseCategory === 'genres' ? (
          <TouchableOpacity
            onPress={() => {
              if (selectedArtist) {
                setSelectedArtist(null);
                setBrowseCategory('artists');
              } else if (selectedGenre) {
                setSelectedGenre(null);
              } else {
                setBrowseCategory('songs');
                setSelectedGenre(null);
                setSearch('');
                setDebouncedSearch('');
                searchInputRef.current?.focus();
              }
            }}
            style={styles.artistBackButton}
            accessibilityRole="button"
            accessibilityLabel={t(selectedArtist ? 'search.backToArtists' : selectedGenre ? 'search.backToGenres' : 'search.backToSearch')}
          >
            <Icon name="chevron-back" size={24} color={colors.text} />
          </TouchableOpacity>
        ) : <ProfileAvatarButton onPress={onOpenProfile} />}
        <Text style={styles.headerTitle} numberOfLines={1}>
          {selectedArtist?.name || selectedGenre || (browseCategory === 'artists'
            ? t('search.categoryArtists')
            : browseCategory === 'genres' ? t('search.categoryGenres') : t('songs.title'))}
        </Text>
      </View>

      <View style={styles.searchBox}>
        <Icon name="search-outline" size={21} color="#121212" style={styles.searchGlyph} />
        <TextInput
          ref={searchInputRef}
          style={styles.searchInput}
          placeholder={t('songs.searchPlaceholder')}
          placeholderTextColor="#626262"
          value={search}
          onChangeText={handleSearchChange}
          onSubmitEditing={() => rememberSearch(search)}
          returnKeyType="search"
          accessibilityLabel={t('songs.searchPlaceholder')}
        />
        {search.length > 0 && (
          <TouchableOpacity onPress={() => handleSearchChange('')} accessibilityRole="button" accessibilityLabel={t('playlists.clearSearch')}>
            <Icon name="close-circle" size={18} color="#626262" />
          </TouchableOpacity>
        )}
      </View>

      <FlatList
        key={`search-results-${browseCategory}-${genreGrid ? 'genre-grid' : 'list'}`}
        data={results}
        numColumns={genreGrid ? 2 : 1}
        columnWrapperStyle={genreGrid ? styles.genreGridRow : undefined}
        keyExtractor={item => String(item.id || `${browseCategory === 'genres' ? 'genre' : 'artist'}-${item.name}`)}
        renderItem={({ item, index }) => (
          !selectedArtist && !selectedGenre && browseCategory === 'artists'
            ? renderArtist(item)
            : !selectedArtist && !selectedGenre && browseCategory === 'genres'
              ? renderGenre(item)
              : renderSong({ item, index })
        )}
        ListHeaderComponent={showExplore ? (
          <View style={{ paddingHorizontal: 18, paddingTop: 16, paddingBottom: 10 }}>
            <Text style={styles.exploreTitle}>{t('search.browse')}</Text>
            <View style={styles.exploreCategoryRow}>
              <TouchableOpacity
                style={styles.exploreCategoryTile}
                onPress={() => {
                  setSelectedArtist(null);
                  setBrowseCategory('artists');
                }}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel={t('search.categoryArtists')}
              >
                <LinearGradient colors={['#0f766e', '#064e3b']} style={styles.exploreCategorySurface}>
                  <View style={styles.exploreCategoryIcon}>
                    <Icon name="person-outline" size={19} color="#fff" />
                  </View>
                  <Text style={styles.exploreCategoryTitle} numberOfLines={1}>{t('search.categoryArtists')}</Text>
                </LinearGradient>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.exploreCategoryTile}
                onPress={() => {
                  setSelectedArtist(null);
                  setSelectedGenre(null);
                  setBrowseCategory('genres');
                }}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel={t('search.categoryGenres')}
              >
                <LinearGradient colors={['#7845c7', '#3c246e']} style={styles.exploreCategorySurface}>
                  <View style={styles.exploreCategoryIcon}>
                    <Icon name="musical-notes" size={19} color="#fff" />
                  </View>
                  <Text style={styles.exploreCategoryTitle} numberOfLines={1}>{t('search.categoryGenres')}</Text>
                </LinearGradient>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.exploreCategoryTile}
                onPress={handleRadioPress}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel={t(isRadioActive ? 'radio.stop' : 'radio.start')}
                accessibilityState={{ selected: isRadioActive, busy: radioLoading }}
              >
                <LinearGradient
                  colors={isRadioActive ? ['#15803d', '#052e16'] : ['#334155', '#0f172a']}
                  style={styles.exploreCategorySurface}
                >
                  <View style={[styles.exploreCategoryIcon, isRadioActive && styles.exploreCategoryIconActive]}>
                    {radioLoading
                      ? <ActivityIndicator size="small" color="#fff" />
                      : <Icon name={isRadioActive ? 'stop' : 'play'} size={19} color="#fff" />}
                  </View>
                  <Text style={styles.exploreCategoryTitle} numberOfLines={1}>{t('radio.title')}</Text>
                  <Text style={styles.exploreCategorySubtitle} numberOfLines={1}>
                    {radioError || (radioLoading
                      ? t('radio.loading')
                      : isRadioActive && currentSong
                        ? t('radio.playingTrack', currentSong.title)
                        : t('radio.startHint'))}
                  </Text>
                </LinearGradient>
              </TouchableOpacity>
            </View>
            <View style={styles.historyHeader}>
              <Text style={styles.historyTitle}>{t('search.history')}</Text>
              {searchHistory.length > 0 && (
                <TouchableOpacity onPress={clearSearchHistory} accessibilityRole="button" accessibilityLabel={t('search.clearHistory')}>
                  <Text style={styles.historyClear}>{t('search.clearHistory')}</Text>
                </TouchableOpacity>
              )}
            </View>
            {searchHistory.length > 0 ? searchHistory.map((entry, index) => entry.type === 'song' ? (
              <View key={`song-${entry.song.id}`} style={styles.historySongEntry}>
                <View style={styles.historySongHeader}>
                  <Icon name="time-outline" size={18} color={colors.textDim} />
                  <Text style={styles.historyQueryText} numberOfLines={1}>{entry.song.title}</Text>
                  <TouchableOpacity
                    onPress={() => saveSearchHistory(searchHistoryRef.current.filter((_, itemIndex) => itemIndex !== index))}
                    accessibilityRole="button"
                    accessibilityLabel={t('search.removeHistoryItem')}
                  >
                    <Icon name="close" size={18} color={colors.textDim} />
                  </TouchableOpacity>
                </View>
                {renderSong({ item: entry.song, index, queue: songs })}
              </View>
            ) : (
              <View key={`query-${entry.query}-${index}`} style={styles.historyRow}>
                <Icon name="time-outline" size={18} color={colors.textDim} />
                <TouchableOpacity
                  style={styles.historyQuery}
                  onPress={() => {
                    setSearch(entry.query);
                    setSelectedArtist(null);
                    setBrowseCategory('songs');
                    searchInputRef.current?.blur();
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={entry.query}
                >
                  <Text style={styles.historyQueryText} numberOfLines={1}>{entry.query}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => saveSearchHistory(searchHistoryRef.current.filter((_, itemIndex) => itemIndex !== index))}
                  accessibilityRole="button"
                  accessibilityLabel={t('search.removeHistoryItem')}
                >
                  <Icon name="close" size={18} color={colors.textDim} />
                </TouchableOpacity>
              </View>
            )) : (
              <Text style={styles.historyEmpty}>{t('search.historyEmpty')}</Text>
            )}
          </View>
        ) : !selectedArtist && browseCategory === 'songs' && normalizedSearch ? (
          <View style={styles.searchSectionHeading}>
            <Text style={styles.exploreTitle}>{t('search.categorySongs')}</Text>
          </View>
        ) : null}
        ListEmptyComponent={normalizedSearch || browseCategory === 'artists' || browseCategory === 'genres' ? (
          <View style={styles.emptySearch}>
            <Text style={[styles.countLabel, { textAlign: 'center' }]}>
              {selectedArtist
                ? t('search.artistSongCount', results.length)
                : browseCategory === 'genres'
                  ? selectedGenre ? t('search.noSongResults') : t('search.emptyGenreResults')
                  : browseCategory === 'artists' ? t('search.emptyResults') : t('search.noSongResults')}
            </Text>
          </View>
        ) : null}
        ListFooterComponent={!selectedArtist && browseCategory === 'songs' && normalizedSearch && groupedArtists.length > 0 ? (
          <View style={styles.searchArtistFooter}>
            <Text style={styles.exploreTitle}>{t('search.categoryArtists')}</Text>
            {groupedArtists.map((item, index) => (
              <View key={`artist-${item.name}`}>{renderArtist(item)}</View>
            ))}
          </View>
        ) : null}
        contentContainerStyle={{ paddingBottom: 140 }}
        showsVerticalScrollIndicator={false}
      />

      <Modal visible={Boolean(addingSong)} transparent animationType="slide" onRequestClose={() => setAddingSong(null)}>
        <TouchableOpacity style={styles.overlay} activeOpacity={1} onPress={() => setAddingSong(null)}>
          <View style={styles.menuBox} onStartShouldSetResponder={() => true}>
            <Text style={styles.menuTitle}>{t('songs.choosePlaylist')}</Text>
            <ScrollView keyboardShouldPersistTaps="handled">
              {editablePlaylists.map(playlist => {
                const alreadyAdded = (playlist.songs || []).some(id => String(id) === String(addingSong?.id));
                return (
                  <TouchableOpacity
                    key={playlist.id}
                    style={styles.menuItem}
                    onPress={() => handleAddToPlaylist(playlist)}
                    disabled={addingToPlaylist || alreadyAdded}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: addingToPlaylist || alreadyAdded }}
                  >
                    <Icon name={alreadyAdded ? 'checkmark-circle' : 'musical-notes'} size={19} color={alreadyAdded ? '#1ed760' : colors.textMuted} />
                    <Text style={[styles.menuItemText, { color: alreadyAdded ? colors.textDim : colors.text }]} numberOfLines={1}>
                      {playlist.name}{alreadyAdded ? ` · ${t('songs.alreadyInPlaylist')}` : ''}
                    </Text>
                  </TouchableOpacity>
                );
              })}
              {editablePlaylists.length === 0 && <Text style={styles.menuTitle}>{t('playlists.emptyOverall')}</Text>}
            </ScrollView>
          </View>
        </TouchableOpacity>
      </Modal>

    </View>
  );
}

const makeStyles = (c) => StyleSheet.create({
  container: { flex: 1, backgroundColor: c.bg0 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingTop: 52, paddingBottom: 16, gap: 12 },
  headerTitle: { flex: 1, fontSize: 28, fontWeight: '800', color: c.text, letterSpacing: -0.5 },
  artistBackButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', marginLeft: -8 },
  searchBox: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', marginHorizontal: 18, borderRadius: 7, paddingHorizontal: 13, minHeight: 54, marginBottom: 8 },
  searchGlyph: { marginRight: 9, flexShrink: 0 },
  searchInput: { flex: 1, color: '#121212', fontSize: 15, fontWeight: '500' },
  countLabel: { color: c.textDim, fontSize: 11, paddingHorizontal: 20, marginBottom: 8, fontWeight: '700', letterSpacing: 0.8 },
  searchSectionHeading: { paddingHorizontal: 18, paddingTop: 16, paddingBottom: 4 },
  searchArtistFooter: { paddingTop: 16, paddingBottom: 8 },
  exploreTitle: { color: c.text, fontSize: 20, fontWeight: '800', marginBottom: 14 },
  exploreCategoryRow: { flexDirection: 'row', gap: 8 },
  exploreCategoryTile: { flex: 1, minWidth: 0, minHeight: 104, borderRadius: 13, overflow: 'hidden' },
  exploreCategorySurface: { flex: 1, minHeight: 104, justifyContent: 'space-between', padding: 10, overflow: 'hidden' },
  exploreCategoryIcon: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.16)' },
  exploreCategoryIconActive: { backgroundColor: 'rgba(255,255,255,0.24)' },
  exploreCategoryTitle: { color: '#fff', fontSize: 12, fontWeight: '800' },
  exploreCategorySubtitle: { color: 'rgba(255,255,255,0.78)', fontSize: 9, fontWeight: '600' },
  historyHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 26, marginBottom: 4 },
  historyTitle: { color: c.text, fontSize: 20, fontWeight: '800' },
  historyClear: { color: c.textDim, fontSize: 12, fontWeight: '700' },
  historyRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12, borderBottomWidth: 1, borderBottomColor: c.border },
  historyQuery: { flex: 1, justifyContent: 'center', minHeight: 48 },
  historyQueryText: { color: c.textSecondary, fontSize: 14, fontWeight: '600' },
  historySongEntry: { borderBottomWidth: 1, borderBottomColor: c.border },
  historySongHeader: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 10 },
  historyEmpty: { color: c.textDim, fontSize: 13, paddingVertical: 12 },
  songRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 10, borderRadius: 8, marginHorizontal: 8, marginVertical: 1 },
  songRowActive: { backgroundColor: c.bg3 },
  songIndex: { width: 28, color: c.textDim, fontSize: 13, textAlign: 'center', fontWeight: '600' },
  songCover: { width: 44, height: 44, borderRadius: 6, marginRight: 12 },
  songCoverEmpty: { backgroundColor: c.bg3, justifyContent: 'center', alignItems: 'center' },
  songMeta: { flex: 1 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  songTitle: { color: c.textSecondary, fontSize: 15, fontWeight: '600', marginBottom: 2 },
  songTitleActive: { color: '#1ed760' },
  songArtist: { color: c.textDim, fontSize: 12 },
  favBtn: { padding: 8 },
  browseRow: { minHeight: 68, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingVertical: 7, gap: 12 },
  browseCover: { width: 52, height: 52, borderRadius: 5 },
  artistCover: { borderRadius: 26 },
  emptyBrowseCover: { alignItems: 'center', justifyContent: 'center', backgroundColor: c.bg3 },
  browseMeta: { flex: 1, minWidth: 0 },
  browseTitle: { color: c.text, fontSize: 14, fontWeight: '700' },
  browseSubtitle: { color: c.textMuted, fontSize: 12, marginTop: 4 },
  genreGridRow: { justifyContent: 'space-between', paddingHorizontal: 18 },
  genreTile: { width: '48%', aspectRatio: 1, marginBottom: 12, borderRadius: 15, overflow: 'hidden' },
  genreTileSurface: { flex: 1, justifyContent: 'flex-end', padding: 13, overflow: 'hidden' },
  genreTileText: { zIndex: 1 },
  genreTileName: { color: '#fff', fontSize: 16, lineHeight: 20, fontWeight: '800' },
  genreTileArtwork: { position: 'absolute', right: -9, top: 16, transform: [{ rotate: '-18deg' }] },
  emptySearch: { paddingHorizontal: 20, paddingTop: 28 },
  queueItem: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: c.border },
  queueName: { flex: 1, color: c.textMuted, fontSize: 13, marginRight: 10 },
  fabProgress: { width: 38, height: 38, borderRadius: 19, backgroundColor: '#1ed760', justifyContent: 'center', alignItems: 'center' },
  fabProgressText: { color: '#000', fontSize: 11, fontWeight: '800' },
  createBtn: { backgroundColor: '#1ed760', padding: 14, borderRadius: 10, alignItems: 'center', marginTop: 12 },
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'flex-end' },
  menuBox: { backgroundColor: c.bg2, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, paddingBottom: 36 },
  menuTitle: { color: c.textMuted, fontSize: 13, marginBottom: 16, fontWeight: '600' },
  fab: { position: 'absolute', right: 20, bottom: 100, width: 52, height: 52, borderRadius: 26, backgroundColor: '#1ed760', justifyContent: 'center', alignItems: 'center', elevation: 8 },
  menuItem: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, borderTopWidth: 1, borderTopColor: c.border },
  menuItemText: { fontSize: 15, fontWeight: '600' },
});
