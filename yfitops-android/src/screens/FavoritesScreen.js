import React, { useContext, useMemo, useState } from 'react';
import { View, FlatList, StyleSheet, Text, TouchableOpacity, Image } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MusicContext } from '../context/MusicContext';
import Icon from '../components/Icon';
import { useTheme } from '../theme';
import { useT } from '../i18n';
import { resolveMediaUrl } from '../utils/mediaUrl';

function LikedSongRow({ song, isActive, onPress, onQueue, onRemove, SERVER_URL, styles, colors, t }) {
  const [justQueued, setJustQueued] = useState(false);
  const cover = resolveMediaUrl(SERVER_URL, song.coverUrl);
  const handleQueuePress = () => {
    onQueue();
    setJustQueued(true);
    setTimeout(() => setJustQueued(false), 900);
  };

  return (
    <View style={styles.songRow}>
      <TouchableOpacity
        style={styles.songContent}
        onPress={onPress}
        activeOpacity={0.75}
        accessibilityRole="button"
        accessibilityLabel={`${song.title}, ${song.artist}`}
        accessibilityState={{ selected: isActive }}
      >
        {cover
          ? <Image source={{ uri: cover }} style={styles.songCover} resizeMode="cover" />
          : <View style={[styles.songCover, styles.emptyCover]}><Icon name="musical-note" size={19} color={colors.textMuted} /></View>
        }
        <View style={styles.songMeta}>
          <Text style={[styles.songTitle, isActive && styles.activeTitle]} numberOfLines={1}>{song.title}</Text>
          <Text style={styles.songArtist} numberOfLines={1}>{song.artist}</Text>
        </View>
        <Text style={styles.songDuration}>{formatDuration(song.duration)}</Text>
      </TouchableOpacity>
      <TouchableOpacity
        onPress={handleQueuePress}
        style={styles.queueSongButton}
        accessibilityRole="button"
        accessibilityLabel={t('songs.addToQueue')}
        accessibilityState={{ selected: justQueued }}
      >
        <Text style={[styles.queueSongLabel, justQueued && styles.queueSongAdded]}>{justQueued ? '✓' : '+'}</Text>
      </TouchableOpacity>
      <TouchableOpacity
        onPress={onRemove}
        style={styles.favoriteButton}
        accessibilityRole="button"
        accessibilityLabel={t('favorites.remove', song.title)}
      >
        <View style={styles.favoritePlus}>
          <Icon name="add" size={18} color="#07110a" />
        </View>
      </TouchableOpacity>
    </View>
  );
}

function formatDuration(seconds) {
  const value = Number(seconds);
  if (!Number.isFinite(value) || value < 1) return '--:--';
  return `${Math.floor(value / 60)}:${String(Math.floor(value % 60)).padStart(2, '0')}`;
}

export default function FavoritesScreen({ onBack }) {
  const {
    songs, favorites, playSong, toggleFavorite, currentSong, SERVER_URL,
    addToQueue,
    getAllSongs, addManyToQueue, profile,
  } = useContext(MusicContext);
  const allSongs = (getAllSongs ? getAllSongs() : songs) || [];
  const favoriteIds = useMemo(() => new Set(favorites.map(String)), [favorites]);
  const favSongs = useMemo(
    () => allSongs.filter(song => favoriteIds.has(String(song.id))),
    [allSongs, favoriteIds],
  );
  const { colors } = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  const styles = makeStyles(colors);

  const playAll = shouldShuffle => {
    if (!favSongs.length) return;
    const playlist = [...favSongs];
    if (shouldShuffle) {
      for (let index = playlist.length - 1; index > 0; index--) {
        const swapIndex = Math.floor(Math.random() * (index + 1));
        [playlist[index], playlist[swapIndex]] = [playlist[swapIndex], playlist[index]];
      }
    }
    playSong(playlist[0], playlist);
  };

  const renderItem = ({ item }) => (
    <LikedSongRow
      song={item}
      isActive={currentSong?.id === item.id}
      onPress={() => playSong(item, favSongs)}
      onQueue={() => addToQueue(item)}
      onRemove={() => toggleFavorite(item.id)}
      SERVER_URL={SERVER_URL}
      styles={styles}
      colors={colors}
      t={t}
    />
  );

  return (
    <View style={styles.container}>
      <FlatList
        data={favSongs}
        keyExtractor={item => String(item.id)}
        renderItem={renderItem}
        contentContainerStyle={styles.list}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={
          <View>
            <LinearGradient colors={['#5942c8', '#314c9b', colors.bg0]} locations={[0, 0.56, 1]} style={[styles.hero, { paddingTop: insets.top + 8 }]}>
              <TouchableOpacity onPress={onBack} style={styles.backButton} accessibilityRole="button" accessibilityLabel={t('playlists.back')}>
                <Icon name="chevron-back" size={25} color="#fff" />
              </TouchableOpacity>
              <View style={styles.coverWrap}>
                <LinearGradient colors={['#6d55e8', '#1ed760']} style={styles.cover}>
                  <Icon name="heart" size={56} color="#fff" />
                </LinearGradient>
              </View>
              <Text style={styles.eyebrow}>{t('favorites.private')}</Text>
              <Text style={styles.title}>{t('favorites.title')}</Text>
              <Text style={styles.meta}>
                {t('favorites.owner', profile?.username || '')} · {t('favorites.count', favSongs.length)}
              </Text>
            </LinearGradient>

            <View style={styles.controls}>
              <TouchableOpacity
                style={styles.shuffleButton}
                onPress={() => playAll(true)}
                disabled={!favSongs.length}
                accessibilityRole="button"
                accessibilityLabel={t('favorites.shuffle')}
                accessibilityState={{ disabled: !favSongs.length }}
              >
                <Icon name="shuffle" size={23} color="#1ed760" />
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.playButton}
                onPress={() => playAll(false)}
                disabled={!favSongs.length}
                accessibilityRole="button"
                accessibilityLabel={t('playlists.play')}
                accessibilityState={{ disabled: !favSongs.length }}
              >
                <Icon name="play" size={25} color="#07110a" />
              </TouchableOpacity>
              {favSongs.length > 0 && (
                <TouchableOpacity
                  style={styles.queueButton}
                  onPress={() => addManyToQueue(favSongs)}
                  accessibilityRole="button"
                  accessibilityLabel={t('player.queue')}
                >
                  <Icon name="add" size={25} color={colors.text} />
                </TouchableOpacity>
              )}
            </View>
            <Text style={styles.privateNote}>{t('favorites.privateHint')}</Text>
          </View>
        }
        ListEmptyComponent={
          <View style={styles.empty}>
            <Icon name="heart-outline" size={40} color={colors.textDim} />
            <Text style={styles.emptyTitle}>{t('favorites.empty')}</Text>
            <Text style={styles.emptySubtitle}>{t('favorites.emptyHint')}</Text>
          </View>
        }
      />
    </View>
  );
}

const makeStyles = c => StyleSheet.create({
  container: { flex: 1, backgroundColor: c.bg0 },
  list: { paddingBottom: 160 },
  hero: { paddingHorizontal: 20, paddingBottom: 24 },
  backButton: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.2)' },
  coverWrap: { alignItems: 'center', marginTop: 14, marginBottom: 20 },
  cover: { width: 184, height: 184, borderRadius: 5, alignItems: 'center', justifyContent: 'center', elevation: 10 },
  eyebrow: { color: '#fff', fontSize: 12, fontWeight: '700', marginBottom: 7 },
  title: { color: '#fff', fontSize: 30, lineHeight: 36, fontWeight: '900', letterSpacing: -0.5 },
  meta: { color: 'rgba(255,255,255,0.82)', fontSize: 13, marginTop: 9, fontWeight: '600' },
  controls: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 15, gap: 18 },
  shuffleButton: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  playButton: { width: 54, height: 54, borderRadius: 27, backgroundColor: '#1ed760', alignItems: 'center', justifyContent: 'center', elevation: 4 },
  queueButton: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center' },
  privateNote: { color: c.textDim, fontSize: 12, paddingHorizontal: 20, marginBottom: 8 },
  songRow: { minHeight: 66, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 7 },
  songContent: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center' },
  songCover: { width: 48, height: 48, borderRadius: 4, marginRight: 12 },
  emptyCover: { backgroundColor: c.bg3, alignItems: 'center', justifyContent: 'center' },
  songMeta: { flex: 1, minWidth: 0 },
  songTitle: { color: c.text, fontSize: 14, fontWeight: '600' },
  activeTitle: { color: '#1ed760' },
  songArtist: { color: c.textMuted, fontSize: 12, marginTop: 4 },
  songDuration: { color: c.textDim, fontSize: 12, marginHorizontal: 8 },
  queueSongButton: { width: 34, height: 44, alignItems: 'center', justifyContent: 'center' },
  queueSongLabel: { color: c.textFaint, fontSize: 17, fontWeight: '700' },
  queueSongAdded: { color: '#1ed760' },
  favoriteButton: { width: 38, height: 44, alignItems: 'center', justifyContent: 'center' },
  favoritePlus: { width: 26, height: 26, borderRadius: 13, backgroundColor: '#1ed760', alignItems: 'center', justifyContent: 'center' },
  empty: { alignItems: 'center', paddingTop: 48, paddingHorizontal: 30 },
  emptyTitle: { color: c.text, fontSize: 18, fontWeight: '700', marginTop: 12 },
  emptySubtitle: { color: c.textMuted, fontSize: 13, textAlign: 'center', lineHeight: 20, marginTop: 6 },
});
