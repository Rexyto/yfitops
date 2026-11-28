import React, { useContext, useMemo, useState } from 'react';
import { Image, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Icon from '../components/Icon';
import ProfileAvatarButton from '../components/ProfileAvatarButton';
import { MusicContext } from '../context/MusicContext';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme';
import { useT } from '../i18n';
import { resolveMediaUrl } from '../utils/mediaUrl';

function SectionTitle({ title, onPress, actionLabel, colors, styles }) {
  return (
    <View style={styles.sectionHeader}>
      <Text style={[styles.sectionTitle, { color: colors.text }]}>{title}</Text>
      {onPress && (
        <TouchableOpacity onPress={onPress} accessibilityRole="button" accessibilityLabel={actionLabel}>
          <Text style={[styles.sectionAction, { color: colors.textMuted }]}>{actionLabel}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

export default function HomeScreen({ onOpenProfile, onOpenLibrary, onOpenFavorites, onOpenPlaylist }) {
  const {
    songs, playlists, recentPlays, favorites, playSong, SERVER_URL, profile,
  } = useContext(MusicContext);
  const { colors } = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  const styles = makeStyles(colors);
  const [filter, setFilter] = useState('all');

  const recentSongs = useMemo(() => {
    const seen = new Set();
    return (recentPlays || [])
      .map(play => songs.find(song => String(song.id) === String(play.id)))
      .filter(song => {
        if (!song || seen.has(String(song.id))) return false;
        seen.add(String(song.id));
        return true;
      })
      .slice(0, 12);
  }, [recentPlays, songs]);

  const shortcuts = useMemo(() => playlists.slice(0, 5), [playlists]);

  const renderPlaylistCover = (playlist, size, style) => {
    const cover = resolveMediaUrl(SERVER_URL, playlist.coverUrl);
    if (cover) return <Image source={{ uri: cover }} style={style} resizeMode="cover" />;

    const coverSongs = (playlist.songs || [])
      .map(id => songs.find(song => String(song.id) === String(id)))
      .filter(Boolean)
      .slice(0, 4);
    if (!coverSongs.length) {
      return <View style={[style, styles.emptyCover]}><Icon name="musical-notes" size={23} color={colors.textMuted} /></View>;
    }

    return (
      <View style={[style, styles.playlistPreviewGrid]}>
        {Array.from({ length: 4 }, (_, index) => {
          const songCover = resolveMediaUrl(SERVER_URL, coverSongs[index]?.coverUrl);
          return songCover
            ? <Image key={index} source={{ uri: songCover }} style={styles.playlistPreviewCell} resizeMode="cover" />
            : <View key={index} style={[styles.playlistPreviewCell, styles.emptyCover]}>
                <Icon name="musical-note" size={Math.max(14, size * 0.3)} color={colors.textMuted} />
              </View>;
        })}
      </View>
    );
  };

  const renderRecentSong = song => {
    const cover = resolveMediaUrl(SERVER_URL, song.coverUrl);
    return (
      <TouchableOpacity
        key={song.id}
        style={styles.recentCard}
        onPress={() => playSong(song, recentSongs)}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel={`${t('songs.playHint')}: ${song.title}`}
      >
        {cover
          ? <Image source={{ uri: cover }} style={styles.recentCover} resizeMode="cover" />
          : <View style={[styles.recentCover, styles.emptyCover]}><Icon name="musical-note" size={32} color={colors.textMuted} /></View>
        }
        <Text style={[styles.recentTitle, { color: colors.text }]} numberOfLines={2}>{song.title}</Text>
        <Text style={[styles.recentArtist, { color: colors.textMuted }]} numberOfLines={1}>{song.artist}</Text>
      </TouchableOpacity>
    );
  };

  const renderPlaylist = playlist => {
    return (
      <TouchableOpacity
        key={playlist.id}
        style={styles.playlistRow}
        onPress={() => onOpenPlaylist?.(playlist)}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel={playlist.name}
      >
        {renderPlaylistCover(playlist, 54, styles.playlistCover)}
        <View style={styles.playlistMeta}>
          <Text style={[styles.playlistName, { color: colors.text }]} numberOfLines={1}>{playlist.name}</Text>
          <Text style={[styles.playlistSub, { color: colors.textMuted }]} numberOfLines={1}>
            {t('playlists.songCount', playlist.songCount ?? playlist.songs?.length ?? 0)}
          </Text>
        </View>
        <Icon name="play" size={18} color={colors.textMuted} />
      </TouchableOpacity>
    );
  };

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + 8 }]}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.topBar}>
        <ProfileAvatarButton onPress={onOpenProfile} />
        <View style={styles.filters}>
          {[
            ['all', t('home.filterAll')],
            ['music', t('home.filterMusic')],
            ['playlists', t('home.filterPlaylists')],
          ].map(([id, label]) => (
            <TouchableOpacity
              key={id}
              onPress={() => setFilter(id)}
              style={[styles.filterChip, filter === id && styles.filterChipActive]}
              accessibilityRole="button"
              accessibilityState={{ selected: filter === id }}
            >
              <Text style={[styles.filterText, filter === id && styles.filterTextActive]}>{label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      <Text style={[styles.greeting, { color: colors.text }]}>
        {t('home.greeting', profile?.username || '')}
      </Text>

      {filter !== 'music' && (
        <View style={styles.shortcutsGrid}>
          <TouchableOpacity
            style={styles.shortcut}
            onPress={onOpenFavorites}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={t('favorites.title')}
          >
            <LinearGradient colors={['#5433c7', '#1ed760']} style={styles.shortcutLiked}>
              <Icon name="heart" size={24} color="#fff" />
            </LinearGradient>
            <Text style={[styles.shortcutTitle, { color: colors.text }]} numberOfLines={2}>{t('favorites.title')}</Text>
          </TouchableOpacity>
          {shortcuts.slice(0, 5).map((playlist, index) => {
            return (
              <TouchableOpacity
                key={playlist.id}
                style={styles.shortcut}
                onPress={() => onOpenPlaylist?.(playlist)}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel={playlist.name}
              >
                {renderPlaylistCover(playlist, 66, styles.shortcutCover)}
                <Text style={[styles.shortcutTitle, { color: colors.text }]} numberOfLines={2}>{playlist.name}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      )}

      {filter !== 'playlists' && recentSongs.length > 0 && (
        <View style={styles.section}>
          <SectionTitle title={t('history.recent')} onPress={onOpenLibrary} actionLabel={t('home.showAll')} colors={colors} styles={styles} />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.horizontalList}>
            {recentSongs.slice(0, 10).map(renderRecentSong)}
          </ScrollView>
        </View>
      )}

      {filter !== 'music' && (
        <View style={styles.section}>
          <SectionTitle title={t('home.yourPlaylists')} onPress={onOpenLibrary} actionLabel={t('home.showAll')} colors={colors} styles={styles} />
          {playlists.length ? playlists.slice(0, 6).map(renderPlaylist) : (
            <TouchableOpacity style={styles.emptyState} onPress={onOpenLibrary} accessibilityRole="button">
              <Text style={[styles.emptyTitle, { color: colors.text }]}>{t('playlists.empty')}</Text>
              <Text style={[styles.emptyText, { color: colors.textMuted }]}>{t('playlists.emptyHint')}</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {filter !== 'playlists' && favorites.length === 0 && recentSongs.length === 0 && (
        <TouchableOpacity style={styles.discoverCard} onPress={onOpenLibrary} activeOpacity={0.8}>
          <Text style={styles.discoverEyebrow}>{t('home.startListening')}</Text>
          <Text style={[styles.discoverTitle, { color: colors.text }]}>{t('home.buildLibrary')}</Text>
          <Text style={[styles.discoverText, { color: colors.textMuted }]}>{t('home.searchCatalog')}</Text>
        </TouchableOpacity>
      )}
    </ScrollView>
  );
}

const makeStyles = c => StyleSheet.create({
  container: { flex: 1, backgroundColor: c.bg0 },
  content: { paddingBottom: 170 },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, marginBottom: 22 },
  filters: { flexDirection: 'row', flex: 1, gap: 8 },
  filterChip: { backgroundColor: c.bg3, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 22 },
  filterChipActive: { backgroundColor: '#1ed760' },
  filterText: { color: c.text, fontSize: 13, fontWeight: '600' },
  filterTextActive: { color: '#07110a' },
  greeting: { fontSize: 28, lineHeight: 34, fontWeight: '800', letterSpacing: -0.5, paddingHorizontal: 18, marginBottom: 18 },
  shortcutsGrid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 14, gap: 8, marginBottom: 28 },
  shortcut: { width: '48%', minHeight: 66, flexDirection: 'row', alignItems: 'center', backgroundColor: c.bg3, borderRadius: 6, overflow: 'hidden' },
  shortcutLiked: { width: 66, height: 66, alignItems: 'center', justifyContent: 'center' },
  shortcutCover: { width: 66, height: 66 },
  shortcutTitle: { flex: 1, fontSize: 13, lineHeight: 17, fontWeight: '700', paddingHorizontal: 9 },
  section: { marginBottom: 26 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18, marginBottom: 12 },
  sectionTitle: { fontSize: 21, fontWeight: '800', letterSpacing: -0.3 },
  sectionAction: { fontSize: 12, fontWeight: '700' },
  horizontalList: { paddingHorizontal: 18 },
  recentCard: { width: 140, marginRight: 14 },
  recentCover: { width: 140, height: 140, borderRadius: 6, marginBottom: 8 },
  emptyCover: { backgroundColor: c.bg3, alignItems: 'center', justifyContent: 'center' },
  recentTitle: { fontSize: 14, fontWeight: '700', lineHeight: 18 },
  recentArtist: { fontSize: 12, marginTop: 4 },
  playlistRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingVertical: 7 },
  playlistCover: { width: 54, height: 54, borderRadius: 4, marginRight: 12 },
  playlistPreviewGrid: { flexDirection: 'row', flexWrap: 'wrap', overflow: 'hidden' },
  playlistPreviewCell: { width: '50%', height: '50%' },
  playlistMeta: { flex: 1 },
  playlistName: { fontSize: 14, fontWeight: '700' },
  playlistSub: { fontSize: 12, marginTop: 4 },
  emptyState: { marginHorizontal: 18, padding: 18, backgroundColor: c.bg2, borderRadius: 8 },
  emptyTitle: { fontSize: 15, fontWeight: '700' },
  emptyText: { fontSize: 13, marginTop: 5, lineHeight: 18 },
  discoverCard: { marginHorizontal: 18, marginTop: 10, padding: 20, borderRadius: 10, backgroundColor: c.bg3 },
  discoverEyebrow: { color: '#1ed760', fontSize: 11, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 1 },
  discoverTitle: { fontSize: 20, fontWeight: '800', marginTop: 8 },
  discoverText: { fontSize: 13, marginTop: 6 },
});
