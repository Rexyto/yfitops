import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import Icon from '../components/Icon';
import {
  View, FlatList, StyleSheet, Alert, Share, Text, TouchableOpacity, BackHandler, InteractionManager,
  Image, Modal, TextInput, ScrollView,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MusicContext } from '../context/MusicContext';
import { useSettings } from '../context/SettingsContext';
import { useTheme } from '../theme';
import { useT } from '../i18n';
import { resolveMediaUrl } from '../utils/mediaUrl';
import ProfileAvatarButton from '../components/ProfileAvatarButton';

const COLORS = ['#1DB954','#E91E63','#9C27B0','#2196F3','#FF5722','#FF9800','#009688','#607D8B'];
const songTitleCollator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
const PLAYLIST_PLAYBACK_PAGE_SIZE = 200;
const PLAYLIST_LIST_PERFORMANCE = {
  initialNumToRender: 12,
  maxToRenderPerBatch: 8,
  updateCellsBatchingPeriod: 50,
  windowSize: 7,
};

function sortPlaylistsByName(items) {
  const normalizedName = item => String(item?.name || '').trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  return [...items].sort((a, b) => {
    const aName = normalizedName(a);
    const bName = normalizedName(b);
    const aStartsWithLetter = /^[a-z]/.test(aName);
    const bStartsWithLetter = /^[a-z]/.test(bName);
    if (aStartsWithLetter !== bStartsWithLetter) return aStartsWithLetter ? -1 : 1;
    return aName < bName ? -1 : aName > bName ? 1 : 0;
  });
}

function sortSongsByTitle(items) {
  const normalizeTitle = song => String(song?.title || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
  const leadingGroup = value => /^\d/.test(value) ? 0 : /^[a-z]/.test(value) ? 1 : 2;

  return [...items].sort((a, b) => {
    const aTitle = normalizeTitle(a);
    const bTitle = normalizeTitle(b);
    const groupDifference = leadingGroup(aTitle) - leadingGroup(bTitle);
    if (groupDifference) return groupDifference;
    const titleDifference = songTitleCollator.compare(aTitle, bTitle);
    if (titleDifference) return titleDifference;
    return String(a?.id || '').localeCompare(String(b?.id || ''));
  });
}

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const fmtDur = (s) => {
  if (!s || s < 1) return '--:--';
  const m = Math.floor(s / 60), sec = Math.floor(s % 60);
  return `${m}:${sec.toString().padStart(2, '0')}`;
};

const fmtTotal = (secs) => {
  if (!secs) return '0 min';
  const h = Math.floor(secs / 3600), m = Math.floor((secs % 3600) / 60);
  return h > 0 ? `${h}h ${m}min` : `${m} min`;
};

function getKnownSongCount(playlist) {
  const count = Number(playlist?.songCount);
  return Number.isInteger(count) && count >= 0 ? count : null;
}

// ── Fila de canción en playlist ───────────────────────────────
function PlaylistSongRow({ item, index, isActive, onPress, onFavoritePress, isFavorite, SERVER_URL, color = '#1ed760', onQueuePress, onMenuPress }) {
  const { colors } = useTheme();
  const { downloadedSongIds } = useSettings();
  const t = useT();
  const styles = makeStyles(colors);
  const cover = resolveMediaUrl(SERVER_URL, item.coverUrl);
  const isDownloaded = downloadedSongIds.includes(String(item.id));
  const [justQueued, setJustQueued] = useState(false);

  const handleQueuePress = () => {
    onQueuePress?.();
    setJustQueued(true);
    setTimeout(() => setJustQueued(false), 900);
  };

  return (
    <View style={[styles.songRow, isActive && { backgroundColor: color + '18' }]}>
      {isActive && <View style={[styles.activeBar, { backgroundColor: color }]} />}

      <TouchableOpacity
        style={styles.songRowContent}
        onPress={onPress}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={`${item.title}, ${item.artist}, ${fmtDur(item.duration)}`}
        accessibilityState={{ selected: isActive }}
      >
        <View style={styles.songIdxWrap}>
          <Text style={[styles.songIdx, isActive && { color, fontWeight: '700' }]}>
            {index + 1}
          </Text>
        </View>

        {cover
          ? <Image source={{ uri: cover }} style={[styles.songThumb, isActive && { borderColor: color, borderWidth: 2 }]} resizeMode="cover" fadeDuration={0} />
          : <View style={[styles.songThumb, styles.songThumbEmpty, isActive && { borderColor: color, borderWidth: 2 }]}>
              <Icon name="musical-note" size={16} color={isActive ? color : colors.textFaint} />
            </View>
        }

        <View style={styles.songRowText}>
          <View style={styles.titleRow}>
            <Text
              style={[styles.songTitle, isActive && { color, fontWeight: '700' }]}
              numberOfLines={1}
            >
              {item.title}
            </Text>
            {isDownloaded && <Icon name="download-outline" size={12} color="#1ed760" />}
          </View>
          <Text style={styles.songArtist} numberOfLines={1}>
            {item.artist} · {fmtDur(item.duration)}
          </Text>
        </View>
      </TouchableOpacity>

      {onMenuPress && (
        <TouchableOpacity
          onPress={onFavoritePress}
          style={styles.songFavoriteBtn}
          accessibilityRole="button"
          accessibilityLabel={t(isFavorite ? 'player.removeFavorite' : 'player.addFavorite')}
          accessibilityState={{ selected: isFavorite }}
        >
          <View style={[styles.songFavoritePlus, isFavorite && styles.songFavoritePlusActive]}>
            <Icon name="add" size={18} color={isFavorite ? '#07110a' : colors.textDim} />
          </View>
        </TouchableOpacity>
      )}

      {onMenuPress ? (
        <TouchableOpacity
          onPress={onMenuPress}
          style={styles.songMenuBtn}
          accessibilityRole="button"
          accessibilityLabel={t('playlists.songOptions', item.title)}
        >
          <Icon name="ellipsis-vertical" size={19} color={colors.textDim} />
        </TouchableOpacity>
      ) : onQueuePress && (
        <TouchableOpacity onPress={handleQueuePress} style={{ padding: 8 }} accessibilityRole="button" accessibilityLabel={t('songs.addToQueue')} accessibilityState={{ selected: justQueued }}>
          <Text style={{ color: justQueued ? '#1ed760' : colors.textFaint, fontSize: 17, fontWeight: '700' }}>
            {justQueued ? '✓' : '+'}
          </Text>
        </TouchableOpacity>
      )}

      {!onMenuPress && onFavoritePress && (
        <TouchableOpacity
          onPress={onFavoritePress}
          style={styles.songMenuBtn}
          accessibilityRole="button"
          accessibilityLabel={t(isFavorite ? 'player.removeFavorite' : 'player.addFavorite')}
          accessibilityState={{ selected: isFavorite }}
        >
          <Icon name={isFavorite ? 'heart' : 'heart-outline'} size={18} color={isFavorite ? '#1ed760' : colors.textDim} />
        </TouchableOpacity>
      )}
    </View>
  );
}

// ── Barra de búsqueda ─────────────────────────────────────────
function SearchBar({ value, onChange, placeholder }) {
  const { colors } = useTheme();
  const t = useT();
  const styles = makeStyles(colors);
  return (
    <View style={styles.searchBox}>
      <Icon name="search-outline" size={16} color={colors.textDim} style={styles.searchIcon} />
      <TextInput
        style={styles.searchInput}
        placeholder={placeholder || t('playlists.searchPlaceholder')}
        placeholderTextColor={colors.textDim}
        value={value}
        onChangeText={onChange}
        autoCorrect={false}
        autoCapitalize="none"
        returnKeyType="search"
        accessibilityLabel={placeholder || t('playlists.searchPlaceholder')}
      />
      {value.length > 0 && (
        <TouchableOpacity onPress={() => onChange('')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityRole="button" accessibilityLabel={t('playlists.clearSearch')}>
          <Text style={{ color: colors.textDim, fontSize: 16 }}>✕</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

function PlaylistArtwork({ playlist, coverSongs, SERVER_URL, styles, color }) {
  const cover = resolveMediaUrl(SERVER_URL, playlist.coverUrl);
  if (cover) {
    return <Image source={{ uri: cover }} style={styles.detailArtwork} resizeMode="cover" fadeDuration={0} />;
  }
  if (coverSongs.length) {
    return (
      <View style={styles.detailArtwork}>
        {Array.from({ length: 4 }, (_, index) => {
          const songCover = resolveMediaUrl(SERVER_URL, coverSongs[index]?.coverUrl);
          return songCover
            ? <Image key={index} source={{ uri: songCover }} style={styles.detailArtworkCell} resizeMode="cover" fadeDuration={0} />
            : <View key={index} style={[styles.detailArtworkCell, styles.detailArtworkEmpty, { backgroundColor: `${color}33` }]}>
                <Icon name="musical-note" size={24} color={color} />
              </View>;
        })}
      </View>
    );
  }
  return (
    <View style={[styles.detailArtwork, styles.detailArtworkEmpty, { backgroundColor: `${color}33` }]}>
      <Icon name="musical-notes" size={60} color={color} />
    </View>
  );
}

// ── Cabecera de playlist ──────────────────────────────────────
function PlaylistDetailHeader({
  playlist, coverSongs, SERVER_URL, songCount, totalDuration, username, color,
  onBack, onPlayAll, onShuffle, onEdit, onAddSongs, onRename, onManage,
  onDownload, onShare, searchVisible, onToggleSearch, searchQuery, onSearchChange,
  isDownloaded, topInset, isShuffling,
}) {
  const { colors } = useTheme();
  const t = useT();
  const styles = makeStyles(colors);
  const ownerName = playlist.ownerUsername || (playlist.userId ? username : '') || 'YFitops';
  const miniCover = resolveMediaUrl(SERVER_URL, playlist.coverUrl)
    || resolveMediaUrl(SERVER_URL, coverSongs.find(song => song.coverUrl)?.coverUrl);
  return (
    <View>
      <LinearGradient colors={[`${color}99`, `${color}38`, colors.bg0]} locations={[0, 0.58, 1]} style={[styles.detailHero, { paddingTop: topInset }]}>
        <View style={styles.detailTopBar}>
          <TouchableOpacity onPress={onBack} style={styles.detailRoundBtn} accessibilityRole="button" accessibilityLabel={t('playlists.back')}>
            <Icon name="chevron-back" size={24} color={colors.text} />
          </TouchableOpacity>
          {onManage
            ? <TouchableOpacity onPress={onManage} style={styles.detailRoundBtn} accessibilityRole="button" accessibilityLabel={t('playlists.manage')}>
                <Icon name="ellipsis-vertical" size={22} color={colors.text} />
              </TouchableOpacity>
            : <View style={styles.detailRoundBtn} />
          }
        </View>
        <View style={styles.detailHeroContent}>
          <PlaylistArtwork playlist={playlist} coverSongs={coverSongs} SERVER_URL={SERVER_URL} styles={styles} color={color} />
          <View style={styles.detailInfo}>
            <Text style={styles.detailTitle} numberOfLines={2}>{playlist.name}</Text>
            <View style={styles.detailOwnerRow}>
              <View style={styles.detailOwnerAvatar}>
                {resolveMediaUrl(SERVER_URL, playlist.ownerAvatarUrl)
                  ? <Image source={{ uri: resolveMediaUrl(SERVER_URL, playlist.ownerAvatarUrl) }} style={styles.detailOwnerAvatarImage} />
                  : <Text style={styles.detailOwnerInitial}>{ownerName.slice(0, 1).toUpperCase()}</Text>
                }
              </View>
              <Text style={styles.detailOwnerName} numberOfLines={1}>{ownerName}</Text>
              {(playlist.collaborators || []).slice(0, 3).map(collaborator => {
                const avatarUrl = resolveMediaUrl(SERVER_URL, collaborator.avatarUrl);
                return (
                  <View key={collaborator.userId} style={styles.detailCollaboratorAvatar} accessibilityLabel={collaborator.username}>
                    {avatarUrl
                      ? <Image source={{ uri: avatarUrl }} style={styles.detailCollaboratorAvatarImage} />
                      : <Text style={styles.detailCollaboratorInitial}>{String(collaborator.username || '?').slice(0, 1).toUpperCase()}</Text>}
                  </View>
                );
              })}
            </View>
            <View style={styles.detailMetaRow}>
              <Icon name={playlist.visibility === 'public' ? 'globe-outline' : 'lock-closed-outline'} size={15} color={colors.textMuted} />
              <Text style={styles.detailMeta}>
                {playlist.visibility === 'public' ? t('playlists.public') : t('playlists.private')}
                {` · ${t('playlists.songCount', songCount)}`}
                {totalDuration ? ` · ${fmtTotal(totalDuration)}` : ''}
                {isDownloaded ? ` · ${t('playlists.downloaded')}` : ''}
              </Text>
            </View>
          </View>
        </View>
      </LinearGradient>
      <View style={styles.detailControls}>
        <View style={styles.detailControlActions}>
          {miniCover
            ? <Image source={{ uri: miniCover }} style={styles.detailMiniCover} resizeMode="cover" />
            : <View style={[styles.detailMiniCover, styles.detailMiniCoverEmpty]}><Icon name="musical-note" size={18} color={colors.textMuted} /></View>
          }
          {onDownload && (
            <TouchableOpacity onPress={onDownload} style={styles.detailUtilityBtn} accessibilityRole="button" accessibilityLabel={isDownloaded ? t('settings.downloads.remove') : t('settings.downloads.download')}>
              <Icon name={isDownloaded ? 'checkmark-circle' : 'download-outline'} size={23} color={isDownloaded ? '#1ed760' : colors.textMuted} />
            </TouchableOpacity>
          )}
          {onShare && (
            <TouchableOpacity onPress={onShare} style={styles.detailUtilityBtn} accessibilityRole="button" accessibilityLabel={t('playlists.share')}>
              <Icon name="share-outline" size={23} color={colors.textMuted} />
            </TouchableOpacity>
          )}
          {onToggleSearch && (
            <TouchableOpacity onPress={onToggleSearch} style={[styles.detailUtilityBtn, searchVisible && { backgroundColor: `${color}55` }]} accessibilityRole="button" accessibilityLabel={t('playlists.searchInList')} accessibilityState={{ selected: searchVisible }}>
              <Icon name="search-outline" size={21} color={colors.textMuted} />
            </TouchableOpacity>
          )}
          <View style={styles.detailControlsSpacer} />
          <TouchableOpacity
            onPress={onShuffle}
            style={styles.detailShuffleBtn}
            accessibilityRole="button"
            accessibilityLabel={isShuffling ? t('playlists.shuffleModeOn') : t('playlists.shuffleModeOff')}
            accessibilityState={{ selected: isShuffling }}
          >
            <Icon name="shuffle" size={25} color={isShuffling ? '#1ed760' : colors.textMuted} />
          </TouchableOpacity>
          <TouchableOpacity onPress={onPlayAll} style={styles.detailPlayBtn} accessibilityRole="button" accessibilityLabel={t('playlists.play')}>
            <Icon name="play" size={23} color="#07110A" />
          </TouchableOpacity>
        </View>
      </View>
      {(onAddSongs || onEdit || onRename) && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.detailQuickActions}>
          {onAddSongs && (
            <TouchableOpacity onPress={onAddSongs} style={styles.detailActionChip} accessibilityRole="button" accessibilityLabel={t('playlists.addSongs')}>
              <Icon name="add" size={19} color={colors.text} />
              <Text style={styles.detailActionText}>{t('playlists.addSongsShort')}</Text>
            </TouchableOpacity>
          )}
          {onEdit && (
            <TouchableOpacity onPress={onEdit} style={styles.detailActionChip} accessibilityRole="button" accessibilityLabel={t('playlists.edit')}>
              <Icon name="list" size={18} color={colors.text} />
              <Text style={styles.detailActionText}>{t('playlists.edit')}</Text>
            </TouchableOpacity>
          )}
          {onRename && (
            <TouchableOpacity onPress={onRename} style={styles.detailActionChip} accessibilityRole="button" accessibilityLabel={t('playlists.rename')}>
              <Icon name="create-outline" size={18} color={colors.text} />
              <Text style={styles.detailActionText}>{t('playlists.nameAndInfo')}</Text>
            </TouchableOpacity>
          )}
        </ScrollView>
      )}
      {searchVisible && <SearchBar value={searchQuery} onChange={onSearchChange} placeholder={t('playlists.searchInList')} />}
    </View>
  );
}

// ── Tarjeta carpeta ───────────────────────────────────────────
function FolderPlaylistCard({ playlist, onPress, SERVER_URL, isDownloaded }) {
  const { colors } = useTheme();
  const t = useT();
  const styles = makeStyles(colors);
  const cover = resolveMediaUrl(SERVER_URL, playlist.coverUrl);
  return (
    <TouchableOpacity style={styles.card} onPress={onPress} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={`${playlist.name}, ${t('playlists.songCount', playlist.songCount ?? playlist.songs?.length ?? 0)}`}>
      <View style={{ position: 'relative' }}>
        {cover
          ? <Image source={{ uri: cover }} style={styles.cardCoverImg} resizeMode="cover" resizeMethod="resize" fadeDuration={0} />
          : <View style={[styles.cardCover, { backgroundColor: '#1ed76022', borderColor: '#1ed76044' }]}>
              <Icon name="musical-notes" size={36} color="#1ed760" />
            </View>
        }
        {isDownloaded && (
          <View style={styles.cardDownloadBadge}>
            <Icon name="download-outline" size={12} color="#1ed760" />
          </View>
        )}
      </View>
      <View style={styles.cardInfo}>
        <Text style={styles.cardName} numberOfLines={2}>{playlist.name}</Text>
        <Text style={styles.cardMeta}>{t('playlists.songCount', playlist.songCount ?? playlist.songs?.length ?? 0)} · {fmtTotal(playlist.totalDuration)}</Text>
      </View>
    </TouchableOpacity>
  );
}

// ── Tarjeta colección manual ──────────────────────────────────
function CollectionCard({ playlist, coverSongs, onPress, onLongPress, isDownloaded, SERVER_URL }) {
  const { colors } = useTheme();
  const t = useT();
  const styles = makeStyles(colors);
  const color = playlist.coverColor || '#1DB954';
  const cover = resolveMediaUrl(SERVER_URL, playlist.coverUrl);
  return (
    <TouchableOpacity style={styles.card} onPress={onPress} onLongPress={onLongPress} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={`${playlist.name}, ${t('playlists.songCount', (playlist.songs || []).length)}`} accessibilityHint={t('playlists.manageHint')}>
      <View style={{ position: 'relative' }}>
        <View style={[styles.cardCover, { backgroundColor: color + '22', borderColor: color + '44' }]}>
          {cover ? (
            <Image source={{ uri: cover }} style={styles.cardCoverImg} resizeMode="cover" resizeMethod="resize" fadeDuration={0} />
          ) : coverSongs.length > 0 ? (
            <View style={styles.cardGrid}>
              {coverSongs.map((s, i) =>
                s.coverUrl
                  ? <Image key={`img-${i}`} source={{ uri: resolveMediaUrl(SERVER_URL, s.coverUrl) }} style={styles.gridCell} resizeMode="cover" resizeMethod="resize" fadeDuration={0} />
                  : <View key={i} style={[styles.gridCell, { backgroundColor: color + '33' }]}>
                      <Text style={styles.gridEmoji}>🎵</Text>
                    </View>
              )}
            </View>
          ) : (
            <Text style={[styles.cardEmoji, { color }]}>🎶</Text>
          )}
        </View>
        {isDownloaded && (
          <View style={styles.cardDownloadBadge}>
            <Icon name="download-outline" size={12} color="#1ed760" />
          </View>
        )}
      </View>
      <View style={styles.cardInfo}>
        <Text style={styles.cardName} numberOfLines={1}>{playlist.name}</Text>
        <Text style={styles.cardCount}>{t('playlists.songCount', (playlist.songs || []).length)}</Text>
      </View>
      <View style={[styles.cardAccent, { backgroundColor: color }]} />
    </TouchableOpacity>
  );
}

function LikedSongsRow({ count, onPress, styles, t }) {
  return (
    <TouchableOpacity style={styles.libraryRow} onPress={onPress} activeOpacity={0.75} accessibilityRole="button" accessibilityLabel={t('favorites.title')}>
      <LinearGradient colors={['#5942c8', '#1ed760']} style={styles.likedCover}>
        <Icon name="heart" size={27} color="#fff" />
      </LinearGradient>
      <View style={styles.libraryRowMeta}>
        <Text style={styles.libraryRowTitle} numberOfLines={1}>{t('favorites.title')}</Text>
        <Text style={styles.libraryRowSubtitle} numberOfLines={1}>{t('library.privateList')} · {t('favorites.count', count)}</Text>
      </View>
      <Icon name="pin" size={18} color="#1ed760" />
    </TouchableOpacity>
  );
}

function LibraryPlaylistRow({ playlist, coverSongs, onPress, onLongPress, isDownloaded, SERVER_URL, username, styles, t }) {
  const cover = resolveMediaUrl(SERVER_URL, playlist.coverUrl);
  const fallbackCover = coverSongs.find(song => song.coverUrl)?.coverUrl;
  const resolvedFallback = resolveMediaUrl(SERVER_URL, fallbackCover);
  return (
    <TouchableOpacity
      style={styles.libraryRow}
      onPress={onPress}
      onLongPress={onLongPress}
      activeOpacity={0.75}
      accessibilityRole="button"
      accessibilityLabel={`${playlist.name}, ${t('playlists.songCount', playlist.songs?.length || 0)}`}
      accessibilityHint={t('playlists.manageHint')}
    >
      {cover || resolvedFallback
        ? <Image source={{ uri: cover || resolvedFallback }} style={styles.libraryCover} resizeMode="cover" resizeMethod="resize" fadeDuration={0} />
        : <View style={[styles.libraryCover, styles.libraryCoverEmpty]}><Icon name="musical-notes" size={22} color="#b3b3b3" /></View>
      }
      <View style={styles.libraryRowMeta}>
        <Text style={styles.libraryRowTitle} numberOfLines={1}>{playlist.name}</Text>
        <Text style={styles.libraryRowSubtitle} numberOfLines={1}>
          {t('library.playlistOwner', username || 'YFitops')} · {t('playlists.songCount', playlist.songCount ?? playlist.songs?.length ?? 0)}
        </Text>
      </View>
      {isDownloaded ? <Icon name="download-outline" size={17} color="#1ed760" /> : <Icon name="ellipsis-horizontal" size={18} color="#b3b3b3" />}
    </TouchableOpacity>
  );
}

function SmartPlaylistCard({ playlist, onPress, onLongPress, onManage, t }) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  return (
    <TouchableOpacity
      style={styles.card}
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityRole="button"
      accessibilityLabel={`${playlist.name}, ${t('playlists.smartPlaylist')}`}
      accessibilityHint={t('playlists.manageHint')}
    >
      <View style={[styles.cardCover, styles.smartCardCover]}>
        <Icon name="settings-outline" size={38} color="#1ed760" />
        <TouchableOpacity style={styles.smartManageButton} onPress={onManage} accessibilityRole="button" accessibilityLabel={t('playlists.manageSmart', playlist.name)}>
          <Text style={styles.smartManageText}>•••</Text>
        </TouchableOpacity>
      </View>
      <View style={styles.cardInfo}>
        <Text style={styles.cardName} numberOfLines={1}>{playlist.name}</Text>
        <Text style={styles.cardCount}>{t('playlists.smartPlaylist')}</Text>
      </View>
      <View style={[styles.cardAccent, { backgroundColor: '#1ed760' }]} />
    </TouchableOpacity>
  );
}

// ── Componente principal ──────────────────────────────────────
export default function PlaylistsScreen({
  isActive = true,
  onOpenFavorites,
  onOpenSearch,
  onOpenProfile,
  onCreateRequestHandled,
  onPlaylistRequestHandled,
  createRequest = 0,
  openPlaylistId = null,
  openPlaylistRequest = 0,
  sharedPlaylist = null,
  sharedPlaylistRequest = 0,
}) {
  const {
    playlists, songs, profile, createPlaylist, deletePlaylist, updatePlaylist,
    sharePlaylist, shareSong, createCollaboratorInvite, addPlaylistCollaborator, removePlaylistCollaborator, uploadPlaylistCover,
    playSong, favorites, toggleFavorite, SERVER_URL, isShuffling, toggleShuffle,
    currentSong, isPlaying, addToQueue, fetchFolderPlaylistSongs, extendCurrentFolderPlayback,
    smartPlaylists, fetchSmartPlaylistSongs, saveSmartPlaylist, deleteSmartPlaylist,
    cacheSmartPlaylistSongs, loadCachedSmartPlaylistSongs,
  } = useContext(MusicContext);
  const {
    isPlaylistDownloaded, isOnline, offlinePlaylists,
    downloadPlaylist, removeOfflinePlaylist, downloadingIds, downloadProgress,
  } = useSettings();
  const { colors } = useTheme();
  const t = useT();
  const styles = makeStyles(colors);
  const insets = useSafeAreaInsets();

  const [view, setView]                         = useState('list');
  const [selectedPlaylist, setSelectedPlaylist] = useState(null);
  const [selectedFolder, setSelectedFolder]     = useState(null);
  const [createVisible, setCreateVisible]       = useState(false);
  const [menuPlaylist, setMenuPlaylist]           = useState(null);
  const [menuSong, setMenuSong]                   = useState(null);
  const [addToPlaylistSource, setAddToPlaylistSource] = useState(null);
  const [libraryFilter, setLibraryFilter]       = useState('all');
  const [libraryLayout, setLibraryLayout]       = useState('list');
  const [sortDescending, setSortDescending]     = useState(false);
  const [newName, setNewName]                   = useState('');
  const [selectedColor, setSelectedColor]       = useState(COLORS[0]);
  const [newVisibility, setNewVisibility]       = useState('private');
  const [renameVisible, setRenameVisible]       = useState(false);
  const [renamingPlaylist, setRenamingPlaylist] = useState(null);
  const [renameValue, setRenameValue]           = useState('');
  const [collaboratorVisible, setCollaboratorVisible] = useState(false);
  const [collaboratorPlaylist, setCollaboratorPlaylist] = useState(null);
  const [collaboratorName, setCollaboratorName] = useState('');
  const [collaboratorPermission, setCollaboratorPermission] = useState('view');
  const [editSongs, setEditSongs]               = useState([]);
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
          const currentPlaylists = await loadPlaylists();
          const latest = (currentPlaylists || []).find(item => String(item.id) === String(playlistId))
            || error.latestPlaylist;
          if (!latest) return;
          if (String(selectedPlaylist?.id) === String(playlistId)) {
            setSelectedPlaylist(latest);
            setEditSongs(latest.songs || []);
          }
          if (String(renamingPlaylist?.id) === String(playlistId)) {
            setRenamingPlaylist(latest);
            setRenameValue(latest.name);
          }
        },
      },
    ]);
  };
  const [searchVisible, setSearchVisible]       = useState(false);
  const [searchQuery, setSearchQuery]           = useState('');
  const [folderSongs, setFolderSongs] = useState([]);
  const [folderTotal, setFolderTotal] = useState(null);
  const [folderHasMore, setFolderHasMore] = useState(false);
  const [folderLoading, setFolderLoading] = useState(false);
  const [folderLoadError, setFolderLoadError] = useState(false);
  const [folderRetry, setFolderRetry] = useState(0);
  const [smartSongs, setSmartSongs] = useState([]);
  const [smartTotal, setSmartTotal] = useState(null);
  const [smartHasMore, setSmartHasMore] = useState(false);
  const [smartLoading, setSmartLoading] = useState(false);
  const [smartLoadError, setSmartLoadError] = useState(false);
  const [smartRetry, setSmartRetry] = useState(0);
  const [smartOfflineSnapshot, setSmartOfflineSnapshot] = useState(false);
  const [selectedSmartPlaylist, setSelectedSmartPlaylist] = useState(null);
  const [smartEditorVisible, setSmartEditorVisible] = useState(false);
  const [smartEditorSaving, setSmartEditorSaving] = useState(false);
  const [smartEditorError, setSmartEditorError] = useState('');
  const [smartName, setSmartName] = useState('');
  const [smartRules, setSmartRules] = useState({});
  const [smartSortBy, setSmartSortBy] = useState('title');
  const [smartSortDirection, setSmartSortDirection] = useState('asc');
  const [smartResultLimit, setSmartResultLimit] = useState('100');
  const [coverSongsReady, setCoverSongsReady] = useState(false);
  const folderRequestId = useRef(0);
  const folderLoadingRef = useRef(false);
  const smartRequestId = useRef(0);
  const smartLoadingRef = useRef(false);
  const previousCreateRequest = useRef(0);

  useEffect(() => {
    if (!isActive) {
      setCoverSongsReady(false);
      return undefined;
    }
    const task = InteractionManager.runAfterInteractions(() => setCoverSongsReady(true));
    return () => task.cancel();
  }, [isActive]);

  useEffect(() => {
    if (!createRequest || createRequest === previousCreateRequest.current) return;
    previousCreateRequest.current = createRequest;
    setView('list');
    setCreateVisible(true);
    onCreateRequestHandled?.();
  }, [createRequest, onCreateRequestHandled]);

  const orderedPlaylists = useMemo(() => {
    const ordered = sortPlaylistsByName(playlists);
    return sortDescending ? ordered.reverse() : ordered;
  }, [playlists, sortDescending]);
  const orderedSmartPlaylists = useMemo(() => sortPlaylistsByName(smartPlaylists), [smartPlaylists]);
  const visiblePlaylists = useMemo(() => {
    if (libraryFilter !== 'downloads') return orderedPlaylists;
    const downloadedIds = new Set((offlinePlaylists || []).map(item => String(item.id)));
    return orderedPlaylists.filter(playlist => downloadedIds.has(String(playlist.id)));
  }, [libraryFilter, offlinePlaylists, orderedPlaylists]);
  const collectionCoverSongs = useMemo(() => {
    if (!coverSongsReady) return new Map();
    const songsById = new Map(songs.map(song => [String(song.id), song]));
    return new Map(playlists.map(playlist => [
      String(playlist.id),
      (playlist.songs || [])
        .map(songId => songsById.get(String(songId)))
        .filter(Boolean)
        .slice(0, 4),
    ]));
  }, [coverSongsReady, playlists, songs]);

  useEffect(() => {
    if (!selectedPlaylist) return;
    const updated = playlists.find(item => String(item.id) === String(selectedPlaylist.id));
    if (updated && updated !== selectedPlaylist) setSelectedPlaylist(updated);
  }, [playlists, selectedPlaylist]);

  const selectedPlaylistSongs = useMemo(() => {
    if (!selectedPlaylist) return [];
    const playlistSongIds = new Set((selectedPlaylist.songs || []).map(String));
    return sortSongsByTitle(songs.filter(song => playlistSongIds.has(String(song.id))));
  }, [selectedPlaylist, songs]);
  const selectedFolderSongs = folderSongs;
  const selectedSmartSongs = smartSongs;
  const normalizedSearchQuery = searchQuery.trim().toLowerCase();
  const filteredPlaylistSongs = useMemo(() => {
    if (!normalizedSearchQuery) return selectedPlaylistSongs;
    return selectedPlaylistSongs.filter(song =>
      `${song.title || ''} ${song.artist || ''}`.toLowerCase().includes(normalizedSearchQuery)
    );
  }, [normalizedSearchQuery, selectedPlaylistSongs]);
  const filteredFolderSongs = selectedFolderSongs;
  const filteredSmartSongs = selectedSmartSongs;
  const playlistListRows = useMemo(() => {
    const rows = [];
    if (libraryFilter === 'all') rows.push({ type: 'liked-songs', key: 'liked-songs' });
    const addGroup = (type, title, items) => {
      if (!items.length) return;
      rows.push({ type: 'section', key: `section-${type}`, title });
      if (libraryLayout === 'grid') {
        for (let index = 0; index < items.length; index += 2) {
          rows.push({ type: 'cards', key: `cards-${type}-${index}`, cards: items.slice(index, index + 2).map(item => ({ type, item })) });
        }
      } else {
        for (const item of items) rows.push({ type: 'playlist-row', key: `${type}-${item.id}`, item });
      }
    };
    addGroup('manual', t('playlists.mine'), visiblePlaylists);
    return rows;
  }, [libraryFilter, libraryLayout, t, visiblePlaylists]);

  useEffect(() => {
    if (!isActive || view !== 'folderDetail' || !selectedFolder) return undefined;
    const requestId = ++folderRequestId.current;
    folderLoadingRef.current = false;
    setFolderSongs([]);
    setFolderTotal(null);
    setFolderHasMore(false);
    setFolderLoadError(false);
    const timer = setTimeout(async () => {
      folderLoadingRef.current = true;
      setFolderLoading(true);
      try {
        const page = await fetchFolderPlaylistSongs(selectedFolder.id, { offset: 0, limit: 50, search: normalizedSearchQuery });
        if (requestId !== folderRequestId.current) return;
        setFolderSongs(sortSongsByTitle(page.songs));
        const total = page.total ?? (normalizedSearchQuery ? null : getKnownSongCount(selectedFolder));
        setFolderTotal(total);
        setFolderHasMore(total !== null ? page.songs.length < total : page.songs.length === 50);
      } catch {
        if (requestId === folderRequestId.current) {
          setFolderSongs([]);
          setFolderLoadError(true);
        }
      } finally {
        if (requestId === folderRequestId.current) {
          folderLoadingRef.current = false;
          setFolderLoading(false);
        }
      }
    }, normalizedSearchQuery ? 300 : 0);
    return () => {
      clearTimeout(timer);
      folderRequestId.current += 1;
    };
  }, [isActive, view, selectedFolder?.id, normalizedSearchQuery, folderRetry]);

  useEffect(() => {
    if (!isActive || view !== 'smartDetail' || !selectedSmartPlaylist) return undefined;
    const requestId = ++smartRequestId.current;
    smartLoadingRef.current = false;
    setSmartSongs([]);
    setSmartTotal(null);
    setSmartHasMore(false);
    setSmartOfflineSnapshot(false);
    setSmartLoadError(false);
    const timer = setTimeout(async () => {
      smartLoadingRef.current = true;
      setSmartLoading(true);
      try {
        if (!isOnline) {
          const cached = await loadCachedSmartPlaylistSongs(selectedSmartPlaylist.id, normalizedSearchQuery);
          if (requestId !== smartRequestId.current) return;
          setSmartSongs(cached);
          setSmartTotal(cached.length);
          setSmartHasMore(false);
          setSmartOfflineSnapshot(cached.length > 0);
          setSmartLoadError(false);
          return;
        }
        const page = await fetchSmartPlaylistSongs(selectedSmartPlaylist.id, { offset: 0, limit: 50, search: normalizedSearchQuery });
        if (requestId !== smartRequestId.current) return;
        setSmartSongs(page.songs);
        setSmartTotal(page.total);
        setSmartHasMore(page.total !== null ? page.songs.length < page.total : page.songs.length === 50);
        setSmartOfflineSnapshot(false);
        setSmartLoadError(false);
        await cacheSmartPlaylistSongs(selectedSmartPlaylist.id, page.songs, normalizedSearchQuery);
      } catch {
        if (requestId === smartRequestId.current) {
          const cached = await loadCachedSmartPlaylistSongs(selectedSmartPlaylist.id, normalizedSearchQuery);
          setSmartSongs(cached);
          setSmartTotal(cached.length);
          setSmartHasMore(false);
          setSmartOfflineSnapshot(cached.length > 0);
          setSmartLoadError(isOnline && cached.length === 0);
        }
      } finally {
        if (requestId === smartRequestId.current) {
          smartLoadingRef.current = false;
          setSmartLoading(false);
        }
      }
    }, normalizedSearchQuery ? 300 : 0);
    return () => {
      clearTimeout(timer);
      smartRequestId.current += 1;
    };
  }, [isActive, view, selectedSmartPlaylist?.id, normalizedSearchQuery, isOnline, smartRetry]);

  const loadMoreFolderSongs = async () => {
    if (!selectedFolder || folderLoadingRef.current || folderLoading) return;
    if (!folderHasMore) return;
    folderLoadingRef.current = true;
    setFolderLoading(true);
    const requestId = folderRequestId.current;
    try {
      const page = await fetchFolderPlaylistSongs(selectedFolder.id, {
        offset: folderSongs.length, limit: 50, search: normalizedSearchQuery,
      });
      if (requestId !== folderRequestId.current) return;
      setFolderSongs(previous => {
        const ids = new Set(previous.map(song => String(song.id)));
        return sortSongsByTitle([...previous, ...page.songs.filter(song => !ids.has(String(song.id)))]);
      });
      const total = page.total ?? folderTotal ?? (normalizedSearchQuery ? null : getKnownSongCount(selectedFolder));
      setFolderTotal(total);
      setFolderHasMore(total !== null ? folderSongs.length + page.songs.length < total : page.songs.length === 50);
    } catch {
      Alert.alert(t('login.errorTitle'), t('playlists.loadError'));
    } finally {
      if (requestId === folderRequestId.current) {
        folderLoadingRef.current = false;
        setFolderLoading(false);
      }
    }
  };

  const loadMoreSmartSongs = async () => {
    if (!selectedSmartPlaylist || !isOnline || smartLoadingRef.current || smartLoading) return;
    if (!smartHasMore) return;
    smartLoadingRef.current = true;
    setSmartLoading(true);
    const requestId = smartRequestId.current;
    try {
      const page = await fetchSmartPlaylistSongs(selectedSmartPlaylist.id, {
        offset: smartSongs.length, limit: 50, search: normalizedSearchQuery,
      });
      if (requestId !== smartRequestId.current) return;
      const next = [...smartSongs, ...page.songs];
      setSmartSongs(next);
      setSmartTotal(page.total);
      setSmartHasMore(page.total !== null ? next.length < page.total : page.songs.length === 50);
      await cacheSmartPlaylistSongs(selectedSmartPlaylist.id, next, normalizedSearchQuery);
    } catch {
      Alert.alert(t('login.errorTitle'), t('playlists.loadError'));
    } finally {
      if (requestId === smartRequestId.current) {
        smartLoadingRef.current = false;
        setSmartLoading(false);
      }
    }
  };

  useEffect(() => {
    if (!isActive) return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (view === 'edit') {
        setView(selectedPlaylist ? 'songs' : 'list');
        return true;
      }
      if (view === 'songs') {
        setSelectedPlaylist(null);
        setView('list');
        setSearchVisible(false);
        setSearchQuery('');
        return true;
      }
      if (view === 'folderDetail') {
        setSelectedFolder(null);
        setView('list');
        setSearchVisible(false);
        setSearchQuery('');
        return true;
      }
      if (view === 'smartDetail') {
        setSelectedSmartPlaylist(null);
        setView('list');
        setSearchVisible(false);
        setSearchQuery('');
        return true;
      }
      return false;
    });
    return () => subscription.remove();
  }, [isActive, view, selectedPlaylist]);

  const handleCreate = async () => {
    if (!newName.trim()) return;
    try {
      await createPlaylist(newName.trim(), [], selectedColor, newVisibility);
      setNewName('');
      setNewVisibility('private');
      setCreateVisible(false);
    } catch (error) {
      Alert.alert(t('login.errorTitle'), error.message || t('playlists.loadError'));
    }
  };

  const handleLongPress = playlist => setMenuPlaylist(playlist);

  const openPlaylistEditor = playlist => {
    setMenuPlaylist(null);
    setSelectedPlaylist(playlist);
    setEditSongs(playlist.songs || []);
    setView('edit');
  };

  const openPlaylistRename = playlist => {
    setMenuPlaylist(null);
    if (view === 'songs') setView('list');
    setRenamingPlaylist(playlist);
    setRenameValue(playlist.name);
    setRenameVisible(true);
  };

  const openPlaylistCollaborators = playlist => {
    setMenuPlaylist(null);
    if (view === 'songs') setView('list');
    setCollaboratorPlaylist(playlist);
    setCollaboratorName('');
    setCollaboratorPermission('view');
    setCollaboratorVisible(true);
  };

  const handlePlaylistDownload = async playlist => {
    setMenuPlaylist(null);
    try {
      if (isPlaylistDownloaded(playlist.id)) {
        await removeOfflinePlaylist(playlist.id);
        return;
      }

      const songIds = new Set((playlist.songs || []).map(String));
      const playlistSongs = songs
        .filter(song => songIds.has(String(song.id)))
        .map(song => {
          const url = resolveMediaUrl(SERVER_URL, song.url);
          if (!url) throw new Error(`Missing audio URL for song ${song.id}`);
          return { ...song, _fullUrl: url };
        });
      await downloadPlaylist(playlist, playlistSongs);
    } catch (error) {
      Alert.alert(t('login.errorTitle'), error.message || t('playlists.loadError'));
    }
  };

  const handleAddPlaylistToAnother = async target => {
    if (!addToPlaylistSource) return;
    const sourceIds = (addToPlaylistSource.songs || []).map(String);
    const targetIds = new Set((target.songs || []).map(String));
    const merged = [...(target.songs || []), ...sourceIds.filter(id => !targetIds.has(id))];
    try {
      await updatePlaylist(target.id, { songs: merged });
      setAddToPlaylistSource(null);
    } catch (error) {
      handlePlaylistUpdateError(error, target.id);
    }
  };

  const removeSongFromPlaylist = async song => {
    if (!selectedPlaylist) return;
    const nextSongs = (selectedPlaylist.songs || []).filter(id => String(id) !== String(song.id));
    try {
      const updated = await updatePlaylist(selectedPlaylist.id, { songs: nextSongs });
      setSelectedPlaylist(updated);
      setMenuSong(null);
    } catch (error) {
      handlePlaylistUpdateError(error, selectedPlaylist.id);
    }
  };

  const deletePlaylistWithConfirmation = playlist => {
    setMenuPlaylist(null);
    Alert.alert(t('playlists.deleteConfirm', playlist.name), '', [
      { text: t('playlists.cancel'), style: 'cancel' },
      {
        text: t('settings.downloads.remove'),
        style: 'destructive',
        onPress: async () => {
          try {
            await deletePlaylist(playlist.id);
            if (String(selectedPlaylist?.id) === String(playlist.id)) {
              setSelectedPlaylist(null);
              setView('list');
            }
          }
          catch (error) { Alert.alert(t('login.errorTitle'), error.message || t('playlists.loadError')); }
        },
      },
    ]);
  };

  const handleSharePlaylist = async playlist => {
    try {
      const { shareUrl } = await sharePlaylist(playlist.id);
      await Share.share({ message: shareUrl, url: shareUrl });
    } catch (error) {
      Alert.alert(t('login.errorTitle'), error.message || t('playlists.loadError'));
    }
  };

  const handleShareSong = async song => {
    setMenuSong(null);
    try {
      const { shareUrl } = await shareSong(song.id);
      if (!shareUrl) throw new Error(t('songs.shareError'));
      await Share.share({ message: shareUrl, url: shareUrl });
    } catch (error) {
      Alert.alert(t('login.errorTitle'), error.message || t('songs.shareError'));
    }
  };

  const handleUploadPlaylistCover = async playlist => {
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (permission.status !== 'granted') throw new Error('no-permission');
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.85,
      });
      if (!result.canceled && result.assets?.[0]?.uri) {
        await uploadPlaylistCover(playlist.id, result.assets[0].uri);
      }
    } catch (error) {
      if (error.code === 'PLAYLIST_EDIT_CONFLICT') {
        handlePlaylistUpdateError(error, playlist.id);
      } else {
        Alert.alert(t('login.errorTitle'), error.message === 'no-permission' ? t('settings.profile.noPermission') : error.message || t('playlists.loadError'));
      }
    }
  };

  const savePlaylistName = async () => {
    const name = renameValue.trim();
    if (!name || !renamingPlaylist) return;
    try {
      await updatePlaylist(renamingPlaylist.id, { name });
      setRenameVisible(false);
      setRenamingPlaylist(null);
    } catch (error) {
      Alert.alert(t('login.errorTitle'), error.message || t('playlists.loadError'));
    }
  };

  const saveCollaborator = async () => {
    if (!collaboratorPlaylist || !collaboratorName.trim()) return;
    try {
      await addPlaylistCollaborator(collaboratorPlaylist.id, collaboratorName.trim(), collaboratorPermission);
      setCollaboratorVisible(false);
      setCollaboratorPlaylist(null);
    } catch (error) {
      Alert.alert(t('login.errorTitle'), error.message || t('playlists.loadError'));
    }
  };

  const shareCollaboratorInvite = async () => {
    if (!collaboratorPlaylist) return;
    try {
      const { inviteUrl } = await createCollaboratorInvite(collaboratorPlaylist.id, collaboratorPermission);
      if (!inviteUrl) throw new Error(t('playlists.loadError'));
      await Share.share({ message: inviteUrl, url: inviteUrl });
    } catch (error) {
      Alert.alert(t('login.errorTitle'), error.message || t('playlists.loadError'));
    }
  };

  const handleRemoveCollaborator = collaborator => {
    if (!collaboratorPlaylist) return;
    Alert.alert(t('playlists.removeCollaborator'), collaborator.username, [
      { text: t('playlists.cancel'), style: 'cancel' },
      {
        text: t('settings.downloads.remove'),
        style: 'destructive',
        onPress: async () => {
          try {
            const collaborators = await removePlaylistCollaborator(collaboratorPlaylist.id, collaborator.username);
            setCollaboratorPlaylist(current => current ? { ...current, collaborators } : current);
          } catch (error) {
            Alert.alert(t('login.errorTitle'), error.message || t('playlists.loadError'));
          }
        },
      },
    ]);
  };

  const renderPlaylistOptions = () => {
    if (!menuPlaylist) return null;
    const playlist = menuPlaylist;
    const isOwner = String(playlist.userId) === String(profile?.id);
    const canEdit = isOwner || playlist.collaborators?.some(item =>
      String(item.userId) === String(profile?.id) && item.permission === 'edit'
    );
    const canDownload = !downloadingIds.includes(playlist.id);
    const addAction = (label, icon, onPress, destructive = false) => ({
      label, icon, destructive,
      onPress: () => { setMenuPlaylist(null); onPress(); },
    });
    const actions = [
      addAction(
        isPlaylistDownloaded(playlist.id) ? t('settings.downloads.remove') : t('settings.downloads.download'),
        isPlaylistDownloaded(playlist.id) ? 'checkmark-circle' : 'download-outline',
        () => handlePlaylistDownload(playlist),
      ),
      addAction(t('playlists.addSongs'), 'add', () => openPlaylistEditor(playlist)),
    ];
    if (isOwner || playlist.visibility === 'public') {
      actions.unshift(addAction(t('playlists.share'), 'share-outline', () => handleSharePlaylist(playlist)));
    }
    if (canEdit) {
      actions.push(addAction(t('playlists.edit'), 'list', () => openPlaylistEditor(playlist)));
    }
    if (isOwner) {
      actions.push(addAction(t('playlists.nameAndInfo'), 'create-outline', () => openPlaylistRename(playlist)));
      actions.push(addAction(t('playlists.changeCover'), 'image-outline', () => handleUploadPlaylistCover(playlist)));
      actions.push(addAction(
        playlist.visibility === 'public' ? t('playlists.makePrivate') : t('playlists.makePublic'),
        playlist.visibility === 'public' ? 'lock-closed-outline' : 'globe-outline',
        async () => {
          try {
            await updatePlaylist(playlist.id, { visibility: playlist.visibility === 'public' ? 'private' : 'public' });
          } catch (error) {
            handlePlaylistUpdateError(error, playlist.id);
          }
        },
      ));
      actions.push(addAction(t('playlists.collaborators'), 'people-outline', () => openPlaylistCollaborators(playlist)));
      actions.push(addAction(t('playlists.deletePlaylist'), 'trash-outline', () => deletePlaylistWithConfirmation(playlist), true));
    }
    actions.push(addAction(t('playlists.addToOther'), 'add-circle-outline', () => setAddToPlaylistSource(playlist)));
    const cover = resolveMediaUrl(SERVER_URL, playlist.coverUrl);
    const coverSongs = collectionCoverSongs.get(String(playlist.id)) || [];
    const isDownloading = downloadingIds.includes(playlist.id);
    const progress = downloadProgress[playlist.id];

    return (
      <Modal
        visible
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => setMenuPlaylist(null)}
      >
        <View style={styles.optionsOverlay}>
          <TouchableOpacity style={StyleSheet.absoluteFill} onPress={() => setMenuPlaylist(null)} accessibilityRole="button" accessibilityLabel={t('playlists.cancel')} />
          <View style={[styles.optionsSheet, { paddingBottom: Math.max(insets.bottom, 14) }]} accessibilityViewIsModal>
            <View style={styles.optionsHandle} />
            <View style={styles.optionsSummary}>
              {cover
                ? <Image source={{ uri: cover }} style={styles.optionsCover} resizeMode="cover" />
                : <View style={[styles.optionsCover, styles.optionsCoverGrid]}>
                    {Array.from({ length: 4 }, (_, index) => {
                      const songCover = resolveMediaUrl(SERVER_URL, coverSongs[index]?.coverUrl);
                      return songCover
                        ? <Image key={index} source={{ uri: songCover }} style={styles.optionsCoverCell} resizeMode="cover" />
                        : <View key={index} style={[styles.optionsCoverCell, styles.optionsCoverFallback]}>
                            <Icon name="musical-note" size={15} color={colors.textMuted} />
                          </View>;
                    })}
                  </View>
              }
              <View style={styles.optionsSummaryText}>
                <Text style={styles.optionsPlaylistName} numberOfLines={1}>{playlist.name}</Text>
                <Text style={styles.optionsSubtitle} numberOfLines={1}>
                  {t('library.playlistOwner', isOwner ? profile?.username || 'YFitops' : 'YFitops')} · {playlist.visibility === 'public' ? t('playlists.public') : t('playlists.private')}
                </Text>
                {isDownloading && progress && (
                  <Text style={styles.optionsProgress}>
                    {t('settings.downloads.downloading', progress.done, progress.total)}
                  </Text>
                )}
              </View>
            </View>
            <ScrollView showsVerticalScrollIndicator={false} style={styles.optionsActions}>
              {actions.map(action => (
                <TouchableOpacity
                  key={action.label}
                  style={styles.optionsAction}
                  onPress={action.onPress}
                  disabled={action.label === t('settings.downloads.download') && !canDownload}
                  accessibilityRole="button"
                  accessibilityLabel={action.label}
                >
                  <View style={styles.optionsActionIcon}>
                    <Icon name={action.icon} size={22} color={action.destructive ? '#f26b6b' : colors.textMuted} />
                  </View>
                  <Text style={[styles.optionsActionText, action.destructive && styles.optionsActionDestructive]}>{action.label}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>
    );
  };

  const renderAddToPlaylistModal = () => {
    if (!addToPlaylistSource) return null;
    const editablePlaylists = playlists.filter(playlist =>
      String(playlist.id) !== String(addToPlaylistSource.id)
      && (
        String(playlist.userId) === String(profile?.id)
        || playlist.collaborators?.some(item =>
          String(item.userId) === String(profile?.id) && item.permission === 'edit'
        )
      )
    );
    return (
      <Modal
        visible
        transparent
        animationType="slide"
        onRequestClose={() => setAddToPlaylistSource(null)}
      >
        <View style={styles.optionsOverlay}>
          <TouchableOpacity style={StyleSheet.absoluteFill} onPress={() => setAddToPlaylistSource(null)} accessibilityRole="button" accessibilityLabel={t('playlists.cancel')} />
          <View style={[styles.optionsSheet, { paddingBottom: Math.max(insets.bottom, 14) }]} accessibilityViewIsModal>
            <View style={styles.optionsHandle} />
            <Text style={styles.addToPlaylistTitle}>{t('songs.choosePlaylist')}</Text>
            <ScrollView showsVerticalScrollIndicator={false}>
              {editablePlaylists.map(playlist => (
                <TouchableOpacity
                  key={playlist.id}
                  style={styles.optionsAction}
                  onPress={() => handleAddPlaylistToAnother(playlist)}
                  accessibilityRole="button"
                  accessibilityLabel={playlist.name}
                >
                  <View style={styles.optionsActionIcon}>
                    <Icon name="musical-notes" size={22} color={colors.textMuted} />
                  </View>
                  <View style={styles.optionsSummaryText}>
                    <Text style={styles.optionsActionText} numberOfLines={1}>{playlist.name}</Text>
                    <Text style={styles.optionsSubtitle}>{t('playlists.songCount', playlist.songs?.length || 0)}</Text>
                  </View>
                </TouchableOpacity>
              ))}
              {editablePlaylists.length === 0 && (
                <Text style={styles.addToPlaylistEmpty}>{t('playlists.emptyHint')}</Text>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    );
  };

  const renderSongOptions = () => {
    if (!menuSong) return null;
    const isFavorite = favorites.some(id => String(id) === String(menuSong.id));
    const canEdit = selectedPlaylist && (
      String(selectedPlaylist.userId) === String(profile?.id)
      || selectedPlaylist.collaborators?.some(item =>
        String(item.userId) === String(profile?.id) && item.permission === 'edit'
      )
    );
    return (
      <Modal visible transparent animationType="slide" onRequestClose={() => setMenuSong(null)}>
        <View style={styles.optionsOverlay}>
          <TouchableOpacity style={StyleSheet.absoluteFill} onPress={() => setMenuSong(null)} accessibilityRole="button" accessibilityLabel={t('playlists.cancel')} />
          <View style={[styles.optionsSheet, { paddingBottom: Math.max(insets.bottom, 14) }]} accessibilityViewIsModal>
            <View style={styles.optionsHandle} />
            <View style={styles.songOptionsHeader}>
              <Text style={styles.optionsPlaylistName} numberOfLines={1}>{menuSong.title}</Text>
              <Text style={styles.optionsSubtitle} numberOfLines={1}>{menuSong.artist}</Text>
            </View>
            <TouchableOpacity
              style={styles.optionsAction}
              onPress={() => { addToQueue(menuSong); setMenuSong(null); }}
              accessibilityRole="button"
              accessibilityLabel={t('songs.addToQueue')}
            >
              <View style={styles.optionsActionIcon}><Icon name="add" size={22} color={colors.textMuted} /></View>
              <Text style={styles.optionsActionText}>{t('songs.addToQueue')}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.optionsAction}
              onPress={() => { toggleFavorite(menuSong.id); setMenuSong(null); }}
              accessibilityRole="button"
              accessibilityLabel={t(isFavorite ? 'player.removeFavorite' : 'player.addFavorite')}
            >
              <View style={styles.optionsActionIcon}>
                <Icon name={isFavorite ? 'heart' : 'heart-outline'} size={22} color={isFavorite ? '#1ed760' : colors.textMuted} />
              </View>
              <Text style={styles.optionsActionText}>{t(isFavorite ? 'player.removeFavorite' : 'player.addFavorite')}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.optionsAction}
              onPress={() => handleShareSong(menuSong)}
              accessibilityRole="button"
              accessibilityLabel={t('songs.share')}
            >
              <View style={styles.optionsActionIcon}><Icon name="share-outline" size={22} color={colors.textMuted} /></View>
              <Text style={styles.optionsActionText}>{t('songs.share')}</Text>
            </TouchableOpacity>
            {canEdit && (
              <TouchableOpacity
                style={styles.optionsAction}
                onPress={() => removeSongFromPlaylist(menuSong)}
                accessibilityRole="button"
                accessibilityLabel={t('playlists.removeSong')}
              >
                <View style={styles.optionsActionIcon}><Icon name="remove-circle-outline" size={22} color="#f26b6b" /></View>
                <Text style={[styles.optionsActionText, styles.optionsActionDestructive]}>{t('playlists.removeSong')}</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      </Modal>
    );
  };

  const openSmartEditor = playlist => {
    setSmartEditorError('');
    setSelectedSmartPlaylist(playlist || null);
    setSmartName(playlist?.name || '');
    setSmartRules({
      favorites: Boolean(playlist?.rules?.favorites),
      recentlyPlayed: playlist?.rules?.recentlyPlayed ? String(playlist.rules.recentlyPlayed.days || 30) : '',
      mostPlayed: playlist?.rules?.mostPlayed ? String(playlist.rules.mostPlayed.minPlays || 5) : '',
      notPlayedRecently: playlist?.rules?.notPlayedRecently ? String(playlist.rules.notPlayedRecently.days || 30) : '',
    });
    setSmartSortBy(playlist?.sortBy || 'title');
    setSmartSortDirection(playlist?.sortDirection || 'asc');
    setSmartResultLimit(String(playlist?.resultLimit || 100));
    setSmartEditorVisible(true);
  };

  const handleSmartLongPress = playlist => {
    Alert.alert(playlist.name, '', [
      { text: t('playlists.editSmart'), onPress: () => openSmartEditor(playlist) },
      {
        text: t('playlists.deleteSmart'),
        style: 'destructive',
        onPress: () => Alert.alert(t('playlists.deleteSmartTitle'), t('playlists.deleteSmartConfirm', playlist.name), [
          { text: t('playlists.cancel'), style: 'cancel' },
          {
            text: t('playlists.deleteSmart'),
            style: 'destructive',
            onPress: async () => {
              try { await deleteSmartPlaylist(playlist.id); }
              catch { Alert.alert(t('login.errorTitle'), t('playlists.saveError')); }
            },
          },
        ]),
      },
      { text: t('playlists.cancel'), style: 'cancel' },
    ]);
  };

  const saveSmartPlaylistForm = async () => {
    const name = smartName.trim();
    const resultLimit = Number(smartResultLimit);
    if (!name || !Number.isInteger(resultLimit) || resultLimit < 1 || resultLimit > 500) {
      setSmartEditorError(t('playlists.smartValidation'));
      return;
    }
    const rules = {};
    if (smartRules.favorites) rules.favorites = true;
    for (const [key, property] of [['recentlyPlayed', 'days'], ['mostPlayed', 'minPlays'], ['notPlayedRecently', 'days']]) {
      const rawValue = smartRules[key];
      if (rawValue !== undefined && rawValue !== '') {
        const value = Number(rawValue);
        if (!Number.isInteger(value) || value < 1) {
          setSmartEditorError(t('playlists.smartValidation'));
          return;
        }
        rules[key] = { [property]: value };
      }
    }
    setSmartEditorSaving(true);
    setSmartEditorError('');
    try {
      const saved = await saveSmartPlaylist(selectedSmartPlaylist?.id, {
        name, rules, sortBy: smartSortBy, sortDirection: smartSortDirection, resultLimit,
      });
      setSmartEditorVisible(false);
      setSelectedSmartPlaylist(saved);
    } catch {
      setSmartEditorError(t('playlists.saveError'));
    } finally {
      setSmartEditorSaving(false);
    }
  };

  const saveEdit = async () => {
    try {
      await updatePlaylist(selectedPlaylist.id, { songs: editSongs });
      setView('songs');
    } catch (error) {
      handlePlaylistUpdateError(error, selectedPlaylist.id);
    }
  };

  const openPlaylist = (pl) => { setSelectedPlaylist(pl); setSearchVisible(false); setSearchQuery(''); setView('songs'); };
  const openFolder   = (pl) => { setSelectedFolder(pl); setFolderSongs([]); setFolderTotal(null); setFolderHasMore(false); setSearchVisible(false); setSearchQuery(''); setView('folderDetail'); };
  useEffect(() => {
    if (!openPlaylistId || !openPlaylistRequest) return;
    const playlist = playlists.find(item => String(item.id) === String(openPlaylistId));
    if (playlist) {
      openPlaylist(playlist);
      onPlaylistRequestHandled?.();
    }
  }, [openPlaylistId, openPlaylistRequest, playlists, onPlaylistRequestHandled]);

  useEffect(() => {
    if (!sharedPlaylist || !sharedPlaylistRequest) return;
    setSelectedPlaylist(sharedPlaylist);
    setSearchVisible(false);
    setSearchQuery('');
    setView('songs');
  }, [sharedPlaylist, sharedPlaylistRequest]);

  const openSmartPlaylist = playlist => {
    setSelectedSmartPlaylist(playlist);
    setSmartSongs([]);
    setSmartTotal(null);
    setSmartHasMore(false);
    setSmartOfflineSnapshot(false);
    setSearchVisible(false);
    setSearchQuery('');
    setView('smartDetail');
  };

  const fetchAllFolderSongs = async () => {
    if (!selectedFolder) return [];
    const all = [];
    let offset = 0;
    let total = normalizedSearchQuery ? null : getKnownSongCount(selectedFolder);
    do {
      const page = await fetchFolderPlaylistSongs(selectedFolder.id, {
        offset, limit: PLAYLIST_PLAYBACK_PAGE_SIZE, search: normalizedSearchQuery,
      });
      all.push(...page.songs);
      offset += page.songs.length;
      total = page.total ?? total;
      if (!page.songs.length) break;
    } while (total === null ? offset % PLAYLIST_PLAYBACK_PAGE_SIZE === 0 : offset < total);
    return all;
  };

  const playPlaylistFromStart = (playlist, playlistContext) => {
    if (!playlist.length) return;
    const firstSong = isShuffling ? shuffle(playlist)[0] : playlist[0];
    playSong(firstSong, playlist, playlistContext, isShuffling);
  };

  const playFolderSongs = async (shouldShuffle, startSong = null) => {
    const playlistContext = {
      id: selectedFolder.id, type: 'folder', name: selectedFolder.name,
    };
    if (startSong && !shouldShuffle) {
      const initialSongs = filteredFolderSongs;
      const startIndex = initialSongs.findIndex(song => String(song.id) === String(startSong.id));
      if (startIndex >= 0) {
        const playbackStarted = playSong(initialSongs[startIndex], initialSongs, playlistContext, false);
        fetchAllFolderSongs()
          .then(allSongs => playbackStarted.then(() =>
            extendCurrentFolderPlayback(sortSongsByTitle(allSongs), playlistContext, startSong.id)
          ))
          .catch(error => console.error('Could not load the rest of the folder playlist:', error));
        return;
      }
    }

    try {
      const allSongs = await fetchAllFolderSongs();
      const ordered = sortSongsByTitle(allSongs);
      const selectedSong = startSong
        ? ordered.find(song => String(song.id) === String(startSong.id))
        : null;
      const firstSong = selectedSong || (shouldShuffle ? shuffle(ordered)[0] : ordered[0]);
      if (firstSong) playSong(firstSong, ordered, playlistContext, shouldShuffle);
    } catch {
      Alert.alert(t('login.errorTitle'), t('playlists.loadError'));
    }
  };

  const playSmartSongs = async (shouldShuffle, startSong = null) => {
    let allSongs = smartSongs;
    if (isOnline && smartHasMore) {
      allSongs = [...smartSongs];
      let offset = allSongs.length;
      let hasMore = true;
      while (hasMore && offset < 500) {
        const page = await fetchSmartPlaylistSongs(selectedSmartPlaylist.id, {
          offset, limit: 50, search: normalizedSearchQuery,
        });
        allSongs.push(...page.songs);
        if (!page.songs.length) break;
        offset += page.songs.length;
        hasMore = page.total !== null ? offset < page.total : page.songs.length === 50;
      }
      setSmartSongs(allSongs);
      setSmartHasMore(false);
      await cacheSmartPlaylistSongs(selectedSmartPlaylist.id, allSongs, normalizedSearchQuery);
    }
    const selectedSong = startSong
      ? allSongs.find(song => String(song.id) === String(startSong.id))
      : null;
    const firstSong = selectedSong || (shouldShuffle ? shuffle(allSongs)[0] : allSongs[0]);
    if (firstSong) playSong(firstSong, allSongs, null, shouldShuffle);
  };

  const renderPlaylistListRow = ({ item }) => {
    if (item.type === 'section') {
      return <Text style={styles.sectionTitle}>{item.title}</Text>;
    }
    if (item.type === 'liked-songs') {
      return <LikedSongsRow count={favorites.length} onPress={onOpenFavorites} styles={styles} t={t} />;
    }
    if (item.type === 'playlist-row') {
      return (
        <LibraryPlaylistRow
          playlist={item.item}
          coverSongs={collectionCoverSongs.get(String(item.item.id)) || []}
          onPress={() => openPlaylist(item.item)}
          onLongPress={() => handleLongPress(item.item)}
          isDownloaded={isPlaylistDownloaded(item.item.id)}
          SERVER_URL={SERVER_URL}
          username={String(item.item.userId) === String(profile?.id) ? profile?.username : ''}
          styles={styles}
          t={t}
        />
      );
    }
    return (
      <View style={styles.cardGrid2}>
        {item.cards.map(card => {
          if (card.type === 'folder') {
            return (
              <FolderPlaylistCard
                key={`${card.type}-${card.item.id}`}
                playlist={card.item}
                SERVER_URL={SERVER_URL}
                onPress={() => openFolder(card.item)}
                isDownloaded={isPlaylistDownloaded(card.item.id)}
              />
            );
          }
          if (card.type === 'manual') {
            return (
              <CollectionCard
                key={`${card.type}-${card.item.id}`}
                playlist={card.item}
                coverSongs={collectionCoverSongs.get(String(card.item.id)) || []}
                onPress={() => openPlaylist(card.item)}
                onLongPress={() => handleLongPress(card.item)}
                isDownloaded={isPlaylistDownloaded(card.item.id)}
                SERVER_URL={SERVER_URL}
              />
            );
          }
          return (
            <SmartPlaylistCard
              key={`${card.type}-${card.item.id}`}
              playlist={card.item}
              onPress={() => openSmartPlaylist(card.item)}
              onLongPress={() => handleSmartLongPress(card.item)}
              onManage={() => handleSmartLongPress(card.item)}
              t={t}
            />
          );
        })}
      </View>
    );
  };

  // ── Vista: editar canciones ───────────────────────────────────
  if (view === 'edit') {
    return (
      <View style={styles.container}>
        <View style={[styles.editHeader, { paddingTop: insets.top + 8 }]}>
          <TouchableOpacity onPress={() => setView('songs')} style={styles.backBtn} accessibilityRole="button" accessibilityLabel={t('playlists.back')}>
            <Text style={styles.backText}>{t('playlists.back')}</Text>
          </TouchableOpacity>
          <Text style={styles.headerTitle}>{t('playlists.edit')}</Text>
          <TouchableOpacity onPress={saveEdit} style={styles.saveBtn} accessibilityRole="button" accessibilityLabel={t('song.save')}>
            <Text style={styles.saveText}>{t('song.save')}</Text>
          </TouchableOpacity>
        </View>
        <Text style={styles.editHint}>{t('playlists.songCount', editSongs.length)}</Text>
        <FlatList
          data={songs}
          keyExtractor={item => item.id}
          renderItem={({ item }) => {
            const sel = editSongs.includes(item.id);
            return (
              <TouchableOpacity
                style={[styles.editRow, sel && styles.editRowSelected]}
                onPress={() => setEditSongs(prev => prev.includes(item.id) ? prev.filter(x => x !== item.id) : [...prev, item.id])}
                activeOpacity={0.7}
                accessibilityRole="checkbox"
                accessibilityLabel={`${item.title}, ${item.artist}`}
                accessibilityState={{ checked: sel }}
              >
                <View style={[styles.checkbox, sel && styles.checkboxSelected]}>
                  {sel && <Text style={styles.checkmark}>✓</Text>}
                </View>
                <View style={styles.editInfo}>
                  <Text style={[styles.editTitle, sel && styles.editTitleSelected]} numberOfLines={1}>{item.title}</Text>
                  <Text style={styles.editArtist} numberOfLines={1}>{item.artist}</Text>
                </View>
              </TouchableOpacity>
            );
          }}
          contentContainerStyle={{ paddingBottom: 40 }}
        />
      </View>
    );
  }

  // ── Vista: colección manual ───────────────────────────────────
  if (view === 'songs' && selectedPlaylist) {
    const color = selectedPlaylist.coverColor || '#1DB954';
    const allPlSongs = selectedPlaylistSongs;
    const filteredSongs = filteredPlaylistSongs;
    const totalDuration = allPlSongs.reduce((total, song) => total + (Number(song.duration) || 0), 0);
    const isOwner = String(selectedPlaylist.userId) === String(profile?.id);
    const canEditPlaylist = isOwner
      || selectedPlaylist.collaborators?.some(item => String(item.userId) === String(profile?.id) && item.permission === 'edit');

    // Se manda al servidor en cada heartbeat mientras suena una canción de
    // esta colección, para la estadística de "colección más escuchada".
    const playlistContext = { id: selectedPlaylist.id, type: 'manual', name: selectedPlaylist.name };

    return (
      <View style={styles.container}>
        <FlatList
          data={filteredSongs}
          keyExtractor={item => item.id}
          ListHeaderComponent={
            <PlaylistDetailHeader
              playlist={selectedPlaylist}
              coverSongs={collectionCoverSongs.get(String(selectedPlaylist.id)) || []}
              SERVER_URL={SERVER_URL}
              songCount={allPlSongs.length}
              totalDuration={totalDuration}
              username={isOwner ? profile?.username : ''}
              color={color}
              topInset={insets.top + 8}
              onBack={() => setView('list')}
              onEdit={canEditPlaylist ? () => openPlaylistEditor(selectedPlaylist) : null}
              onAddSongs={canEditPlaylist ? () => openPlaylistEditor(selectedPlaylist) : null}
              onRename={isOwner ? () => openPlaylistRename(selectedPlaylist) : null}
              onManage={() => handleLongPress(selectedPlaylist)}
              onDownload={() => handlePlaylistDownload(selectedPlaylist)}
              onShare={() => handleSharePlaylist(selectedPlaylist)}
              onPlayAll={() => playPlaylistFromStart(allPlSongs, playlistContext)}
              onShuffle={toggleShuffle}
              isShuffling={isShuffling}
              searchVisible={searchVisible}
              onToggleSearch={() => { setSearchVisible(v => !v); setSearchQuery(''); }}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              isDownloaded={isPlaylistDownloaded(selectedPlaylist.id)}
            />
          }
          renderItem={({ item, index }) => {
            const isActive = currentSong?.id === item.id;
            return (
              <PlaylistSongRow
                item={item} index={index}
                isActive={isActive} isPlaying={isPlaying && isActive}
                onPress={() => playSong(item, filteredSongs.length > 0 ? filteredSongs : allPlSongs, playlistContext)}
                onFavoritePress={() => toggleFavorite(item.id)}
                onMenuPress={() => setMenuSong(item)}
                isFavorite={favorites.includes(item.id)}
                SERVER_URL={SERVER_URL} color={color}
              />
            );
          }}
          contentContainerStyle={styles.songList}
          showsVerticalScrollIndicator={true}
          ListEmptyComponent={
            <View style={styles.empty}>
              {searchQuery ? <Icon name="search-outline" size={28} color={colors.textDim} /> : <Text style={styles.emptyIcon}>📭</Text>}
              <Text style={styles.emptyTitle}>{searchQuery ? t('playlists.noResults') : t('playlists.emptyList')}</Text>
              <Text style={styles.emptySubtitle}>{searchQuery ? t('playlists.noResultsHint', searchQuery) : t('playlists.emptyListHint')}</Text>
            </View>
          }
        />
        {renderPlaylistOptions()}
        {renderAddToPlaylistModal()}
        {renderSongOptions()}
      </View>
    );
  }

  // ── Vista: carpeta ────────────────────────────────────────────
  if (view === 'folderDetail' && selectedFolder) {
    const cover = resolveMediaUrl(SERVER_URL, selectedFolder.coverUrl);

    return (
      <View style={styles.container}>
        {/* Hero */}
        <View style={{ height: 200, position: 'relative' }}>
          {cover
            ? <Image source={{ uri: cover }} style={{ width: '100%', height: '100%' }} resizeMode="cover" resizeMethod="resize" fadeDuration={0} />
            : <View style={{ width: '100%', height: '100%', backgroundColor: colors.bg3, justifyContent: 'center', alignItems: 'center' }}>
                <Icon name="musical-notes" size={80} color="#1ed760" />
              </View>
          }
          <TouchableOpacity style={[styles.heroBack, { top: insets.top + 12 }]} onPress={() => { setSelectedFolder(null); setView('list'); setSearchQuery(''); setSearchVisible(false); }} accessibilityRole="button" accessibilityLabel={t('playlists.back')}>
            <Icon name="chevron-back" size={22} color="#fff" />
          </TouchableOpacity>
          <TouchableOpacity style={[styles.heroSearch, { top: insets.top + 12 }, searchVisible && { backgroundColor: '#1ed76055' }]} onPress={() => { setSearchVisible(v => !v); setSearchQuery(''); }} accessibilityRole="button" accessibilityLabel={t('playlists.searchInList')} accessibilityState={{ selected: searchVisible }}>
            <Text style={{ fontSize: 16 }}>🔍</Text>
          </TouchableOpacity>
        </View>

        {/* Info + botones */}
        <View style={styles.folderMeta}>
          <View style={{ flex: 1 }}>
            <View style={styles.titleRow}>
              <Text style={styles.folderName}>{selectedFolder.name}</Text>
              {isPlaylistDownloaded(selectedFolder.id) && <Icon name="download-outline" size={14} color="#1ed760" />}
            </View>
            <Text style={styles.folderStats}>{t('playlists.songCount', folderTotal ?? (normalizedSearchQuery ? filteredFolderSongs.length : selectedFolder.songCount ?? filteredFolderSongs.length))} · {fmtTotal(selectedFolder.totalDuration)}</Text>
          </View>
          <View style={styles.headerActions}>
            <TouchableOpacity onPress={() => playFolderSongs(true)} style={[styles.actionBtn, { borderColor: '#1ed76066' }]} accessibilityRole="button" accessibilityLabel={t('playlists.shuffle')}>
              <Text style={[styles.actionBtnText, { color: '#1ed760' }]}>{t('playlists.shuffle')}</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => playFolderSongs(false)} style={[styles.actionBtn, { backgroundColor: '#1ed760', borderColor: '#1ed760' }]} accessibilityRole="button" accessibilityLabel={t('playlists.play')}>
              <Text style={[styles.actionBtnText, { color: '#000' }]}>{t('playlists.play')}</Text>
            </TouchableOpacity>
          </View>
        </View>

        {searchVisible && <SearchBar value={searchQuery} onChange={setSearchQuery} placeholder={t('playlists.searchInList')} />}

        <FlatList
          data={filteredFolderSongs}
          {...PLAYLIST_LIST_PERFORMANCE}
          keyExtractor={item => item.id || String(item.title)}
          showsVerticalScrollIndicator={true}
          renderItem={({ item, index }) => {
            const isActive = currentSong?.id === item.id;
            return (
              <PlaylistSongRow
                item={item} index={index}
                isActive={isActive} isPlaying={isPlaying && isActive}
                onPress={() => playFolderSongs(isShuffling, item)}
                onFavoritePress={() => toggleFavorite(item.id)}
                onQueuePress={() => addToQueue(item)}
                isFavorite={favorites.includes(item.id)}
                SERVER_URL={SERVER_URL} color="#1ed760"
              />
            );
          }}
          onEndReached={loadMoreFolderSongs}
          onEndReachedThreshold={0.4}
          ListFooterComponent={folderLoading ? <Text style={styles.loadingMore}>{t('playlists.loading')}</Text> : null}
          contentContainerStyle={styles.songList}
          ListEmptyComponent={
            <View style={styles.empty}>
              {folderLoading ? <Text style={styles.emptyIcon}>…</Text> : folderLoadError ? <Text style={styles.emptyIcon}>⚠️</Text> : searchQuery ? <Icon name="search-outline" size={28} color={colors.textDim} /> : <Text style={styles.emptyIcon}>📭</Text>}
              <Text style={styles.emptyTitle}>{folderLoading ? t('playlists.loading') : folderLoadError ? t('playlists.loadError') : searchQuery ? t('playlists.noResults') : t('playlists.emptyList')}</Text>
              {!folderLoading && searchQuery && !folderLoadError ? <Text style={styles.emptySubtitle}>{t('playlists.noResultsHint', searchQuery)}</Text> : null}
              {folderLoadError && (
                <TouchableOpacity style={styles.retryButton} onPress={() => setFolderRetry(value => value + 1)} accessibilityRole="button" accessibilityLabel={t('playlists.retry')}>
                  <Text style={styles.retryButtonText}>{t('playlists.retry')}</Text>
                </TouchableOpacity>
              )}
            </View>
          }
        />
      </View>
    );
  }

  if (view === 'smartDetail' && selectedSmartPlaylist) {
    const playVisibleSmartSongs = async (shouldShuffle, startSong = null) => {
      try { await playSmartSongs(shouldShuffle, startSong); }
      catch { Alert.alert(t('login.errorTitle'), t('playlists.loadError')); }
    };
    return (
      <View style={styles.container}>
        <PlaylistDetailHeader
          playlist={selectedSmartPlaylist}
          songCount={smartTotal ?? filteredSmartSongs.length}
          color="#1ed760"
          topInset={insets.top + 8}
          onBack={() => { setView('list'); setSelectedSmartPlaylist(null); setSearchVisible(false); setSearchQuery(''); }}
          onPlayAll={() => playVisibleSmartSongs(isShuffling)}
          onShuffle={toggleShuffle}
          isShuffling={isShuffling}
          searchVisible={searchVisible}
          onToggleSearch={() => { setSearchVisible(value => !value); setSearchQuery(''); }}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          isDownloaded={false}
        />
        {smartOfflineSnapshot && <Text style={styles.snapshotNotice}>{t('playlists.smartSnapshot')}</Text>}
        {!isOnline && !smartOfflineSnapshot && <Text style={styles.snapshotNotice}>{t('playlists.smartOfflineEmpty')}</Text>}
        <FlatList
          data={filteredSmartSongs}
          {...PLAYLIST_LIST_PERFORMANCE}
          keyExtractor={item => String(item.id)}
          showsVerticalScrollIndicator
          onEndReached={loadMoreSmartSongs}
          onEndReachedThreshold={0.4}
          ListFooterComponent={smartLoading ? <Text style={styles.loadingMore}>{t('playlists.loading')}</Text> : null}
          renderItem={({ item, index }) => (
            <PlaylistSongRow
              item={item}
              index={index}
              isActive={currentSong?.id === item.id}
              onPress={() => playVisibleSmartSongs(isShuffling, item)}
              onFavoritePress={() => toggleFavorite(item.id)}
              onQueuePress={() => addToQueue(item)}
              isFavorite={favorites.includes(item.id)}
              SERVER_URL={SERVER_URL}
            />
          )}
          contentContainerStyle={styles.songList}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Text style={styles.emptyIcon}>{smartLoading ? '…' : '🎶'}</Text>
              <Text style={styles.emptyTitle}>{smartLoading ? t('playlists.loading') : smartLoadError ? t('playlists.loadError') : t('playlists.emptyList')}</Text>
              {smartLoadError && (
                <TouchableOpacity style={styles.retryButton} onPress={() => setSmartRetry(value => value + 1)} accessibilityRole="button" accessibilityLabel={t('playlists.retry')}>
                  <Text style={styles.retryButtonText}>{t('playlists.retry')}</Text>
                </TouchableOpacity>
              )}
            </View>
          }
        />
      </View>
    );
  }

  // ── Vista: lista principal ────────────────────────────────────
  return (
    <View style={styles.container}>
      <FlatList
        data={playlistListRows}
        keyExtractor={item => item.key}
        renderItem={renderPlaylistListRow}
        initialNumToRender={8}
        maxToRenderPerBatch={6}
        windowSize={5}
        removeClippedSubviews
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.mainScrollContent}
        showsVerticalScrollIndicator
        ListHeaderComponent={
          <View>
            <View style={[styles.libraryHeader, { paddingTop: insets.top + 10 }]}>
              <ProfileAvatarButton onPress={onOpenProfile} />
              <Text style={styles.libraryTitle} numberOfLines={1}>{t('library.title')}</Text>
              <TouchableOpacity onPress={onOpenSearch} style={styles.libraryHeaderButton} accessibilityRole="button" accessibilityLabel={t('library.search')}>
                <Icon name="search-outline" size={24} color={colors.text} />
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setCreateVisible(true)} style={styles.libraryHeaderButton} accessibilityRole="button" accessibilityLabel={t('library.create')}>
                <Icon name="add" size={28} color={colors.text} />
              </TouchableOpacity>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.libraryFilters}>
              {[
                ['all', t('library.filterAll')],
                ['playlists', t('library.filterPlaylists')],
                ['downloads', t('library.filterDownloads')],
              ].map(([filter, label]) => (
                <TouchableOpacity
                  key={filter}
                  onPress={() => setLibraryFilter(filter)}
                  style={[styles.libraryFilter, libraryFilter === filter && styles.libraryFilterActive]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: libraryFilter === filter }}
                >
                  <Text style={[styles.libraryFilterText, libraryFilter === filter && styles.libraryFilterTextActive]}>{label}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
            <View style={styles.libraryToolbar}>
              <TouchableOpacity onPress={() => setSortDescending(value => !value)} style={styles.librarySortButton} accessibilityRole="button" accessibilityLabel={t('library.sort')}>
                <Icon name="swap-vertical-outline" size={17} color={colors.text} />
                <Text style={styles.librarySortText}>{sortDescending ? t('library.sortZA') : t('library.sortAZ')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setLibraryLayout(value => value === 'list' ? 'grid' : 'list')}
                style={styles.libraryLayoutButton}
                accessibilityRole="button"
                accessibilityLabel={libraryLayout === 'list' ? t('library.showGrid') : t('library.showList')}
              >
                <Icon name={libraryLayout === 'list' ? 'grid-outline' : 'list-outline'} size={20} color={colors.text} />
              </TouchableOpacity>
            </View>
          </View>
        }
        ListEmptyComponent={
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>{libraryFilter === 'downloads' ? t('library.emptyDownloads') : t('playlists.empty')}</Text>
            <Text style={styles.emptySubtitle}>{libraryFilter === 'downloads' ? t('library.emptyDownloadsHint') : t('playlists.emptyHint')}</Text>
          </View>
        }
      />

      <Modal visible={createVisible} transparent animationType="slide" onRequestClose={() => setCreateVisible(false)}>
        <TouchableOpacity style={styles.overlay} activeOpacity={1} onPress={() => setCreateVisible(false)}>
          <View style={styles.modalBox} onStartShouldSetResponder={() => true}>
            <Text style={styles.modalTitle}>{t('playlists.newCollection')}</Text>
            <TextInput style={styles.input} placeholder={t('playlists.name')} placeholderTextColor={colors.textDim} value={newName} onChangeText={setNewName} autoFocus accessibilityLabel={t('playlists.name')} />
            <Text style={styles.colorLabel}>{t('playlists.color')}</Text>
            <View style={styles.colorRow}>
              {COLORS.map(c => (
                <TouchableOpacity key={c} onPress={() => setSelectedColor(c)} style={[styles.colorDot, { backgroundColor: c }, selectedColor === c && styles.colorDotSelected]} accessibilityRole="button" accessibilityLabel={`${t('playlists.color')} ${c}`} accessibilityState={{ selected: selectedColor === c }} />
              ))}
            </View>
            <Text style={[styles.colorLabel, { marginTop: 16 }]}>{t('playlists.visibility')}</Text>
            <View style={styles.smartOptions}>
              {['private', 'public'].map(visibility => (
                <TouchableOpacity
                  key={visibility}
                  style={[styles.optionChip, newVisibility === visibility && styles.optionChipSelected]}
                  onPress={() => setNewVisibility(visibility)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: newVisibility === visibility }}
                >
                  <Text style={[styles.optionChipText, newVisibility === visibility && styles.optionChipTextSelected]}>
                    {t(`playlists.${visibility}`)}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.cancelBtn} onPress={() => setCreateVisible(false)} accessibilityRole="button" accessibilityLabel={t('playlists.cancel')}>
                <Text style={{ color: colors.textMuted, fontWeight: '600' }}>{t('playlists.cancel')}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.createBtn} onPress={handleCreate} accessibilityRole="button" accessibilityLabel={t('playlists.create')} disabled={!newName.trim()} accessibilityState={{ disabled: !newName.trim() }}>
                <Text style={{ color: '#000', fontWeight: '700' }}>{t('playlists.create')}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </TouchableOpacity>
      </Modal>

      <Modal visible={renameVisible} transparent animationType="slide" onRequestClose={() => setRenameVisible(false)}>
        <View style={styles.overlay}>
          <View style={styles.modalBox} accessibilityViewIsModal>
            <Text style={styles.modalTitle}>{t('playlists.rename')}</Text>
            <TextInput
              style={styles.input}
              value={renameValue}
              onChangeText={setRenameValue}
              maxLength={255}
              autoFocus
              accessibilityLabel={t('playlists.rename')}
            />
            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.cancelBtn} onPress={() => setRenameVisible(false)}>
                <Text style={{ color: colors.textMuted, fontWeight: '600' }}>{t('playlists.cancel')}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.createBtn} onPress={savePlaylistName} disabled={!renameValue.trim()}>
                <Text style={{ color: '#000', fontWeight: '700' }}>{t('song.save')}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={collaboratorVisible} transparent animationType="slide" onRequestClose={() => setCollaboratorVisible(false)}>
        <View style={styles.overlay}>
          <View style={styles.modalBox} accessibilityViewIsModal>
            <Text style={styles.modalTitle}>{t('playlists.collaborators')}</Text>
            <TextInput
              style={styles.input}
              placeholder={t('playlists.collaboratorPrompt')}
              placeholderTextColor={colors.textDim}
              value={collaboratorName}
              onChangeText={setCollaboratorName}
              autoCapitalize="none"
              accessibilityLabel={t('playlists.collaboratorPrompt')}
            />
            <View style={styles.smartOptions}>
              {['view', 'edit'].map(permission => (
                <TouchableOpacity
                  key={permission}
                  style={[styles.optionChip, collaboratorPermission === permission && styles.optionChipSelected]}
                  onPress={() => setCollaboratorPermission(permission)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: collaboratorPermission === permission }}
                >
                  <Text style={[styles.optionChipText, collaboratorPermission === permission && styles.optionChipTextSelected]}>
                    {permission === 'edit' ? t('playlists.collaboratorCanEdit') : t('playlists.collaboratorCanView')}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <ScrollView style={styles.collaboratorsList} nestedScrollEnabled keyboardShouldPersistTaps="handled">
              {(collaboratorPlaylist?.collaborators || []).map(collaborator => (
                <View key={collaborator.userId} style={styles.collaboratorRow}>
                  {collaborator.avatarUrl
                    ? <Image source={{ uri: resolveMediaUrl(SERVER_URL, collaborator.avatarUrl) }} style={styles.collaboratorAvatar} />
                    : <View style={styles.collaboratorAvatarFallback}>
                        <Text style={styles.detailOwnerInitial}>{String(collaborator.username || '?').slice(0, 1).toUpperCase()}</Text>
                      </View>
                  }
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: colors.text, fontWeight: '600' }}>{collaborator.username}</Text>
                    <Text style={{ color: colors.textDim, fontSize: 12 }}>
                      {collaborator.permission === 'edit' ? t('playlists.collaboratorCanEdit') : t('playlists.collaboratorCanView')}
                    </Text>
                  </View>
                  <TouchableOpacity onPress={() => handleRemoveCollaborator(collaborator)} accessibilityRole="button" accessibilityLabel={`${t('playlists.removeCollaborator')}: ${collaborator.username}`}>
                    <Text style={{ color: '#ff6666', fontWeight: '700' }}>{t('playlists.removeCollaborator')}</Text>
                  </TouchableOpacity>
                </View>
              ))}
            </ScrollView>
            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.cancelBtn} onPress={shareCollaboratorInvite}>
                <Text style={{ color: colors.accent, fontWeight: '700' }}>{t('playlists.inviteLink')}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.cancelBtn} onPress={() => setCollaboratorVisible(false)}>
                <Text style={{ color: colors.textMuted, fontWeight: '600' }}>{t('playlists.cancel')}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.createBtn} onPress={saveCollaborator} disabled={!collaboratorName.trim()}>
                <Text style={{ color: '#000', fontWeight: '700' }}>{t('playlists.create')}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={smartEditorVisible} transparent animationType="slide" onRequestClose={() => setSmartEditorVisible(false)}>
        <View style={styles.overlay}>
          <View style={styles.smartEditor} accessibilityViewIsModal>
            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              <Text style={styles.modalTitle}>{selectedSmartPlaylist ? t('playlists.editSmart') : t('playlists.newSmart')}</Text>
              <TextInput
                style={styles.input}
                placeholder={t('playlists.name')}
                placeholderTextColor={colors.textDim}
                value={smartName}
                onChangeText={setSmartName}
                accessibilityLabel={t('playlists.name')}
              />
              <Text style={styles.colorLabel}>{t('playlists.smartRules')}</Text>
              <TouchableOpacity
                style={styles.ruleToggle}
                onPress={() => setSmartRules(previous => ({ ...previous, favorites: !previous.favorites }))}
                accessibilityRole="checkbox"
                accessibilityLabel={t('playlists.ruleFavorites')}
                accessibilityState={{ checked: Boolean(smartRules.favorites) }}
              >
                <Text style={styles.ruleText}>{smartRules.favorites ? '☑' : '☐'}  {t('playlists.ruleFavorites')}</Text>
              </TouchableOpacity>
              {[
                ['recentlyPlayed', t('playlists.ruleRecentlyPlayed'), t('playlists.days')],
                ['mostPlayed', t('playlists.ruleMostPlayed'), t('playlists.minPlays')],
                ['notPlayedRecently', t('playlists.ruleNotRecentlyPlayed'), t('playlists.days')],
              ].map(([key, label, inputLabel]) => {
                const enabled = smartRules[key] !== undefined && smartRules[key] !== '';
                const defaultValue = key === 'mostPlayed' ? '5' : '30';
                return (
                  <View key={key} style={styles.smartRuleBlock}>
                    <TouchableOpacity
                      style={styles.ruleToggle}
                      onPress={() => setSmartRules(previous => ({
                        ...previous,
                        [key]: previous[key] ? '' : defaultValue,
                      }))}
                      accessibilityRole="checkbox"
                      accessibilityLabel={label}
                      accessibilityState={{ checked: enabled }}
                    >
                      <Text style={styles.ruleText}>{enabled ? '☑' : '☐'}  {label}</Text>
                    </TouchableOpacity>
                    {enabled && (
                      <TextInput
                        style={styles.ruleInput}
                        value={String(smartRules[key])}
                        onChangeText={value => setSmartRules(previous => ({ ...previous, [key]: value.replace(/\D/g, '') }))}
                        keyboardType="number-pad"
                        accessibilityLabel={inputLabel}
                      />
                    )}
                  </View>
                );
              })}
              <Text style={styles.colorLabel}>{t('playlists.smartSort')}</Text>
              <View style={styles.smartOptions}>
                {['title', 'artist', 'addedAt', 'recentlyPlayed', 'playCount'].map(option => (
                  <TouchableOpacity
                    key={option}
                    style={[styles.optionChip, smartSortBy === option && styles.optionChipSelected]}
                    onPress={() => setSmartSortBy(option)}
                    accessibilityRole="radio"
                    accessibilityLabel={t(`playlists.sort.${option}`)}
                    accessibilityState={{ selected: smartSortBy === option }}
                  >
                    <Text style={[styles.optionChipText, smartSortBy === option && styles.optionChipTextSelected]}>{t(`playlists.sort.${option}`)}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <View style={styles.smartOptions}>
                {['asc', 'desc'].map(direction => (
                  <TouchableOpacity
                    key={direction}
                    style={[styles.optionChip, smartSortDirection === direction && styles.optionChipSelected]}
                    onPress={() => setSmartSortDirection(direction)}
                    accessibilityRole="radio"
                    accessibilityLabel={t(`playlists.sortDirection.${direction}`)}
                    accessibilityState={{ selected: smartSortDirection === direction }}
                  >
                    <Text style={[styles.optionChipText, smartSortDirection === direction && styles.optionChipTextSelected]}>{t(`playlists.sortDirection.${direction}`)}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <TextInput
                style={styles.input}
                value={smartResultLimit}
                onChangeText={value => setSmartResultLimit(value.replace(/\D/g, ''))}
                keyboardType="number-pad"
                placeholder={t('playlists.resultLimit')}
                placeholderTextColor={colors.textDim}
                accessibilityLabel={t('playlists.resultLimit')}
              />
              {smartEditorError ? <Text style={styles.formError}>{smartEditorError}</Text> : null}
              <View style={styles.modalActions}>
                <TouchableOpacity style={styles.cancelBtn} onPress={() => setSmartEditorVisible(false)} accessibilityRole="button" accessibilityLabel={t('playlists.cancel')}>
                  <Text style={{ color: colors.textMuted, fontWeight: '600' }}>{t('playlists.cancel')}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.createBtn} onPress={saveSmartPlaylistForm} disabled={smartEditorSaving} accessibilityRole="button" accessibilityLabel={t('song.save')} accessibilityState={{ disabled: smartEditorSaving }}>
                  <Text style={{ color: '#000', fontWeight: '700' }}>{smartEditorSaving ? t('playlists.loading') : t('song.save')}</Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>
      {renderPlaylistOptions()}
      {renderAddToPlaylistModal()}
    </View>
  );
}

const makeStyles = (c) => StyleSheet.create({
  container: { flex: 1, backgroundColor: c.bg0 },
  mainScrollContent: { paddingBottom: 160 },
  section: { marginBottom: 8 },
  sectionTitle: { fontSize: 13, fontWeight: '700', color: c.textDim, textTransform: 'uppercase', letterSpacing: 0.8, paddingHorizontal: 16, marginTop: 16, marginBottom: 10 },
  cardGrid2: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', paddingHorizontal: 12, rowGap: 12 },
  cardCoverImg: { width: '100%', aspectRatio: 1, borderRadius: 10 },
  card: { width: '48%', backgroundColor: c.bg3, borderRadius: 14, overflow: 'hidden', borderWidth: 1, borderColor: c.borderStrong },
  cardCover: { width: '100%', aspectRatio: 1, justifyContent: 'center', alignItems: 'center', borderBottomWidth: 1 },
  smartCardCover: { backgroundColor: '#1ed76012', borderColor: '#1ed76044' },
  smartManageButton: { position: 'absolute', top: 5, right: 5, minWidth: 32, minHeight: 32, borderRadius: 16, backgroundColor: c.bg0, alignItems: 'center', justifyContent: 'center' },
  smartManageText: { color: c.text, fontSize: 15, fontWeight: '800', letterSpacing: 1 },
  cardDownloadBadge: {
    position: 'absolute', top: 8, right: 8, width: 22, height: 22, borderRadius: 11,
    backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'center', alignItems: 'center',
  },
  cardGrid: { flexDirection: 'row', flexWrap: 'wrap', width: '100%', height: '100%' },
  gridCell: { width: '50%', height: '50%', justifyContent: 'center', alignItems: 'center' },
  gridEmoji: { fontSize: 20 },
  cardEmoji: { fontSize: 40 },
  cardInfo: { padding: 12 },
  cardName: { fontSize: 14, fontWeight: '700', color: c.text, marginBottom: 2 },
  cardCount: { fontSize: 12, color: c.textMuted },
  cardMeta: { fontSize: 12, color: c.textMuted, marginTop: 2 },
  cardAccent: { height: 3, width: '100%' },
  loadingMore: { color: c.textDim, textAlign: 'center', padding: 18, fontSize: 13 },
  snapshotNotice: { color: c.textDim, backgroundColor: c.bg2, paddingHorizontal: 16, paddingVertical: 8, fontSize: 12, textAlign: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingBottom: 8, gap: 12 },
  headerText: { flex: 1, minWidth: 0 },
  headerTitle: { fontSize: 28, fontWeight: '800', color: c.text, letterSpacing: -0.5, flex: 1 },
  headerSub: { fontSize: 12, color: c.textDim, marginTop: 4, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 1 },
  libraryHeader: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingBottom: 14, gap: 12 },
  libraryTitle: { flex: 1, color: c.text, fontSize: 25, fontWeight: '800', letterSpacing: -0.5 },
  libraryHeaderButton: { width: 34, height: 40, alignItems: 'center', justifyContent: 'center' },
  libraryFilters: { paddingHorizontal: 16, paddingBottom: 14, gap: 8 },
  libraryFilter: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 20, backgroundColor: c.bg3 },
  libraryFilterActive: { backgroundColor: '#1ed760' },
  libraryFilterText: { color: c.text, fontSize: 13, fontWeight: '600' },
  libraryFilterTextActive: { color: '#07110a' },
  libraryToolbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18, paddingVertical: 3, marginBottom: 4 },
  librarySortButton: { flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 34 },
  librarySortText: { color: c.text, fontSize: 12, fontWeight: '600' },
  libraryLayoutButton: { width: 38, height: 36, alignItems: 'center', justifyContent: 'center' },
  libraryRow: { minHeight: 76, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 7, gap: 12 },
  likedCover: { width: 64, height: 64, borderRadius: 4, alignItems: 'center', justifyContent: 'center' },
  libraryCover: { width: 64, height: 64, borderRadius: 4 },
  libraryCoverEmpty: { backgroundColor: c.bg3, alignItems: 'center', justifyContent: 'center' },
  libraryRowMeta: { flex: 1, minWidth: 0, gap: 5 },
  libraryRowTitle: { color: c.text, fontSize: 14, fontWeight: '700' },
  libraryRowSubtitle: { color: c.textMuted, fontSize: 12 },
  headerAddBtn: { width: 46, height: 46, borderRadius: 23, backgroundColor: '#1DB954', alignItems: 'center', justifyContent: 'center' },
  headerSmartBtn: { width: 46, height: 46, borderRadius: 23, backgroundColor: c.bg3, borderWidth: 1, borderColor: '#1ed76066', alignItems: 'center', justifyContent: 'center' },
  playlistHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingBottom: 10, borderBottomWidth: 1 },
  detailHero: { paddingHorizontal: 20, paddingBottom: 15 },
  detailTopBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 },
  detailRoundBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(0,0,0,0.28)', alignItems: 'center', justifyContent: 'center' },
  detailBackBtn: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6, paddingRight: 10 },
  detailBackText: { color: c.text, fontSize: 14, fontWeight: '700' },
  detailHeroContent: { alignItems: 'center', paddingTop: 8 },
  detailArtwork: { width: 160, height: 160, borderRadius: 4, marginBottom: 18, overflow: 'hidden', flexDirection: 'row', flexWrap: 'wrap', backgroundColor: c.bg3, elevation: 8, shadowColor: '#000', shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.3, shadowRadius: 10 },
  detailArtworkCell: { width: '50%', height: '50%' },
  detailArtworkEmpty: { justifyContent: 'center', alignItems: 'center' },
  detailEyebrow: { color: c.textMuted, fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 1 },
  detailInfo: { width: '100%', alignItems: 'flex-start' },
  detailTitle: { color: c.text, fontSize: 27, lineHeight: 33, fontWeight: '900', letterSpacing: -0.5, marginTop: 1 },
  detailOwnerRow: { flexDirection: 'row', alignItems: 'center', marginTop: 8, gap: 8 },
  detailOwnerAvatar: { width: 24, height: 24, borderRadius: 12, backgroundColor: c.bg4, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  detailOwnerAvatarImage: { width: 24, height: 24, borderRadius: 12 },
  detailCollaboratorAvatar: { width: 24, height: 24, borderRadius: 12, borderWidth: 1, borderColor: c.bg1, marginLeft: -5, backgroundColor: c.bg4, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  detailCollaboratorAvatarImage: { width: 24, height: 24, borderRadius: 12 },
  detailCollaboratorInitial: { color: c.text, fontSize: 10, fontWeight: '800' },
  detailOwnerInitial: { color: c.text, fontSize: 12, fontWeight: '800' },
  detailOwnerName: { color: c.text, fontSize: 13, fontWeight: '700', flexShrink: 1 },
  detailMetaRow: { flexDirection: 'row', alignItems: 'center', marginTop: 8, gap: 6 },
  detailMeta: { color: c.textMuted, fontSize: 12, fontWeight: '500', flexShrink: 1 },
  detailControls: { paddingHorizontal: 18, paddingVertical: 8 },
  detailControlActions: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  detailMiniCover: { width: 38, height: 38, borderRadius: 4 },
  detailMiniCoverEmpty: { backgroundColor: c.bg3, alignItems: 'center', justifyContent: 'center' },
  detailUtilityBtn: { width: 38, height: 42, alignItems: 'center', justifyContent: 'center' },
  detailControlsSpacer: { flex: 1 },
  detailShuffleBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  detailPlayBtn: { width: 56, height: 56, borderRadius: 28, backgroundColor: '#1ed760', alignItems: 'center', justifyContent: 'center', elevation: 4 },
  detailQuickActions: { paddingHorizontal: 18, paddingBottom: 13, gap: 9 },
  detailActionChip: { flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 38, paddingHorizontal: 14, borderRadius: 20, backgroundColor: c.bg3 },
  detailActionText: { color: c.text, fontSize: 13, fontWeight: '700' },
  playlistHeaderInfo: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, marginHorizontal: 4 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  playlistDot: { fontSize: 10 },
  backBtn: { padding: 8 },
  backText: { color: '#1DB954', fontSize: 16, fontWeight: '600' },
  iconBtn: { width: 36, height: 36, borderRadius: 18, justifyContent: 'center', alignItems: 'center' },
  subHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 10 },
  headerActions: { flexDirection: 'row', gap: 8 },
  actionBtn: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, borderWidth: 1, borderColor: c.borderStrong },
  actionBtnText: { fontSize: 13, fontWeight: '700' },
  searchBox: { flexDirection: 'row', alignItems: 'center', backgroundColor: c.bg3, marginHorizontal: 16, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, marginBottom: 4 },
  searchIcon: { marginRight: 8 },
  managePlaylistBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 6, borderRadius: 16, backgroundColor: c.bg3 },
  managePlaylistText: { color: c.text, fontSize: 12, fontWeight: '700' },
  searchInput: { flex: 1, color: c.text, fontSize: 15 },
  songRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10, marginVertical: 1, borderRadius: 8, position: 'relative' },
  songRowContent: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center' },
  songRowText: { flex: 1, minWidth: 0 },
  songFavoriteBtn: { width: 36, height: 44, alignItems: 'center', justifyContent: 'center' },
  songFavoritePlus: { width: 26, height: 26, borderRadius: 13, borderWidth: 1.5, borderColor: c.textDim, alignItems: 'center', justifyContent: 'center' },
  songFavoritePlusActive: { backgroundColor: '#1ed760', borderColor: '#1ed760' },
  songMenuBtn: { width: 36, height: 44, alignItems: 'center', justifyContent: 'center' },
  activeBar: { position: 'absolute', left: 0, top: 6, bottom: 6, width: 3, borderRadius: 2 },
  songIdxWrap: { width: 32, alignItems: 'center', justifyContent: 'center', marginRight: 4 },
  songIdx: { width: 28, color: c.textDim, fontSize: 13, textAlign: 'center', fontWeight: '600' },
  songThumb: { width: 44, height: 44, borderRadius: 6, marginRight: 12 },
  songThumbEmpty: { backgroundColor: c.bg3, justifyContent: 'center', alignItems: 'center' },
  songTitle: { color: c.textSecondary, fontSize: 15, fontWeight: '600', marginBottom: 2 },
  songArtist: { color: c.textDim, fontSize: 12 },
  songList: { paddingBottom: 160 },
  heroBack: { position: 'absolute', top: 48, left: 16, width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', alignItems: 'center' },
  heroSearch: { position: 'absolute', top: 48, right: 16, width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', alignItems: 'center' },
  folderMeta: { flexDirection: 'row', alignItems: 'center', padding: 16, gap: 8 },
  folderName: { fontSize: 22, fontWeight: '800', color: c.text, marginBottom: 2 },
  folderStats: { color: c.textMuted, fontSize: 13 },
  editHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 8 },
  editHint: { color: c.textDim, fontSize: 12, fontWeight: '600', letterSpacing: 1, textTransform: 'uppercase', paddingHorizontal: 20, paddingVertical: 10 },
  editRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, marginHorizontal: 8, marginVertical: 1, borderRadius: 10 },
  editRowSelected: { backgroundColor: '#1DB95415' },
  checkbox: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: c.borderStrong, marginRight: 14, justifyContent: 'center', alignItems: 'center' },
  checkboxSelected: { backgroundColor: '#1DB954', borderColor: '#1DB954' },
  checkmark: { color: '#000', fontWeight: '800', fontSize: 14 },
  editInfo: { flex: 1 },
  editTitle: { fontSize: 15, fontWeight: '600', color: c.textMuted },
  editTitleSelected: { color: c.text },
  editArtist: { fontSize: 12, color: c.textFaint, marginTop: 2 },
  saveBtn: { backgroundColor: '#1DB954', paddingHorizontal: 14, paddingVertical: 7, borderRadius: 20 },
  saveText: { color: '#000', fontWeight: '700', fontSize: 13 },
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'flex-end' },
  optionsOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.54)', justifyContent: 'flex-end' },
  optionsSheet: { maxHeight: '88%', backgroundColor: '#202020', borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingTop: 9 },
  optionsHandle: { width: 36, height: 4, borderRadius: 2, alignSelf: 'center', backgroundColor: '#777', marginBottom: 15 },
  optionsSummary: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingBottom: 16, gap: 13, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.borderStrong },
  optionsCover: { width: 56, height: 56, borderRadius: 4 },
  optionsCoverGrid: { flexDirection: 'row', flexWrap: 'wrap', overflow: 'hidden' },
  optionsCoverCell: { width: '50%', height: '50%' },
  optionsCoverFallback: { backgroundColor: c.bg3, alignItems: 'center', justifyContent: 'center' },
  optionsSummaryText: { flex: 1, minWidth: 0 },
  optionsPlaylistName: { color: c.text, fontSize: 16, fontWeight: '700' },
  optionsSubtitle: { color: c.textMuted, fontSize: 12, marginTop: 4 },
  optionsProgress: { color: '#1ed760', fontSize: 11, marginTop: 4 },
  optionsActions: { paddingTop: 6, paddingHorizontal: 8, maxHeight: 530 },
  optionsAction: { minHeight: 58, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 11, gap: 13 },
  optionsActionIcon: { width: 30, alignItems: 'center', justifyContent: 'center' },
  optionsActionText: { color: c.text, fontSize: 15, fontWeight: '500' },
  optionsActionDestructive: { color: '#f26b6b' },
  addToPlaylistTitle: { color: c.text, fontSize: 18, fontWeight: '800', paddingHorizontal: 20, paddingBottom: 12 },
  addToPlaylistEmpty: { color: c.textMuted, fontSize: 14, textAlign: 'center', paddingHorizontal: 24, paddingVertical: 28 },
  modalBox: { backgroundColor: c.bg2, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 24, paddingBottom: 40 },
  smartEditor: { maxHeight: '90%', backgroundColor: c.bg2, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingHorizontal: 22, paddingTop: 24, paddingBottom: 30 },
  modalTitle: { color: c.text, fontSize: 20, fontWeight: '800', marginBottom: 16 },
  modalActions: { flexDirection: 'row', gap: 10, marginTop: 16 },
  cancelBtn: { flex: 1, backgroundColor: c.bg4, padding: 14, borderRadius: 10, alignItems: 'center' },
  createBtn: { flex: 1, backgroundColor: '#1ed760', padding: 14, borderRadius: 10, alignItems: 'center' },
  input: { marginBottom: 16, backgroundColor: c.bg4, color: c.text, borderRadius: 10, padding: 14, fontSize: 15 },
  colorLabel: { color: c.textMuted, fontSize: 12, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 10 },
  colorRow: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
  colorDot: { width: 32, height: 32, borderRadius: 16 },
  colorDotSelected: { borderWidth: 3, borderColor: c.text, transform: [{ scale: 1.15 }] },
  smartRuleBlock: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  ruleToggle: { flex: 1, minHeight: 42, justifyContent: 'center' },
  ruleText: { color: c.text, fontSize: 14, fontWeight: '600' },
  ruleInput: { minWidth: 72, color: c.text, backgroundColor: c.bg4, borderRadius: 9, paddingHorizontal: 12, paddingVertical: 8, textAlign: 'center' },
  smartOptions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 },
  optionChip: { borderWidth: 1, borderColor: c.borderStrong, borderRadius: 16, paddingHorizontal: 11, paddingVertical: 8 },
  optionChipSelected: { borderColor: '#1ed760', backgroundColor: '#1ed76020' },
  optionChipText: { color: c.textDim, fontSize: 12, fontWeight: '600' },
  optionChipTextSelected: { color: '#1ed760' },
  collaboratorRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.border },
  collaboratorsList: { maxHeight: 220, marginTop: 8 },
  collaboratorAvatar: { width: 36, height: 36, borderRadius: 18 },
  collaboratorAvatarFallback: { width: 36, height: 36, borderRadius: 18, backgroundColor: c.bg4, alignItems: 'center', justifyContent: 'center' },
  formError: { color: '#ff6666', fontSize: 13, marginTop: 4 },
  retryButton: { backgroundColor: c.bg3, borderWidth: 1, borderColor: c.borderStrong, borderRadius: 18, paddingHorizontal: 16, paddingVertical: 9, marginTop: 12 },
  retryButtonText: { color: '#1ed760', fontSize: 13, fontWeight: '700' },
  empty: { alignItems: 'center', paddingTop: 60 },
  emptyIcon: { fontSize: 48, marginBottom: 16 },
  emptyTitle: { fontSize: 20, fontWeight: '700', color: c.text, marginBottom: 8 },
  emptySubtitle: { fontSize: 14, color: c.textDim, textAlign: 'center', lineHeight: 22 },
});