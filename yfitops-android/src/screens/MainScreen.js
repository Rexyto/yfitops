import React, { useState, useContext, useEffect, useCallback, useRef } from 'react';
import Icon from '../components/Icon';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Alert, Animated, Modal, Platform, View, StyleSheet, TouchableOpacity, Text, BackHandler, StatusBar } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as NavigationBar from 'expo-navigation-bar';
import HomeScreen from './HomeScreen';
import SongsScreen from './SongsScreen';
import FavoritesScreen from './FavoritesScreen';
import PlaylistsScreen from './PlaylistsScreen';
import SettingsScreen from './SettingsScreen';
import WrappedScreen from './WrappedScreen';
import PlayerBar from '../components/PlayerBar';
import WrappedVideoModal from '../components/WrappedVideoModal';
import { MusicContext } from '../context/MusicContext';
import { useTheme } from '../theme';
import { useT } from '../i18n';

const HomeTab = React.memo(HomeScreen);
const SearchTab = React.memo(SongsScreen);
const FavoritesTab = React.memo(FavoritesScreen);
const LibraryTab = React.memo(PlaylistsScreen);
const SettingsTab = React.memo(SettingsScreen);
const WrappedTab = React.memo(WrappedScreen);

function BottomTab({ active, label, icon, onPress, colors, styles, t }) {
  const scale = useRef(new Animated.Value(active ? 1.08 : 1)).current;

  useEffect(() => {
    Animated.spring(scale, {
      toValue: active ? 1.08 : 1,
      useNativeDriver: true,
      speed: 24,
      bounciness: 5,
    }).start();
  }, [active, scale]);

  return (
    <TouchableOpacity
      style={styles.navItem}
      onPress={onPress}
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      accessibilityLabel={t(label)}
    >
      <Animated.View style={[styles.navIconWrap, { transform: [{ scale }] }]}>
        <Icon name={icon} size={23} color={active ? colors.text : colors.textMuted} />
      </Animated.View>
      <Text style={[styles.navLabel, active && styles.navLabelActive]}>{t(label)}</Text>
    </TouchableOpacity>
  );
}

export default function MainScreen({ onLogout, onCheckUpdates, availableUpdate, sharedLink, onSharedLinkHandled }) {
  const [tab, setTab] = useState('home');
  const [visitedTabs, setVisitedTabs] = useState(['home']);
  const [createRequest, setCreateRequest] = useState(0);
  const [playlistRequest, setPlaylistRequest] = useState({ id: null, request: 0 });
  const [sharedPlaylist, setSharedPlaylist] = useState(null);
  const [sharedWrappedToken, setSharedWrappedToken] = useState(null);
  const [sharedPlaylistRequest, setSharedPlaylistRequest] = useState(0);
  const tabRef = useRef(tab);
  const {
    currentSong, remotePlayback, token, profile, loadPlaylists, onLogout: ctxLogout, SERVER_URL,
    playSong, toggleFavorite, favorites,
  } = useContext(MusicContext);
  const loadPlaylistsRef = useRef(loadPlaylists);
  const sharedSongActionsRef = useRef({});
  sharedSongActionsRef.current = { favorites, toggleFavorite, playSong };
  const doLogout = onLogout || ctxLogout;
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const t = useT();
  const styles = makeStyles(colors);
  const [wrappedAvailable, setWrappedAvailable] = useState(false);
  const [showWrappedAnnouncement, setShowWrappedAnnouncement] = useState(false);
  const [showWrappedVideo, setShowWrappedVideo] = useState(false);
  const [wrappedAnnouncementSeenKey, setWrappedAnnouncementSeenKey] = useState(null);
  const wrappedYear = new Date().getUTCFullYear();
  const wrappedAccount = profile?.username || profile?.id;
  const wrappedSeenPrefix = wrappedAccount ? `yfitops_wrapped_seen_android_${wrappedAccount}_${wrappedYear}` : null;

  const navigateToTab = useCallback((nextTab) => {
    tabRef.current = nextTab;
    setTab(nextTab);
    setVisitedTabs(previous => previous.includes(nextTab) ? previous : [...previous, nextTab]);
  }, []);
  const openHome = useCallback(() => navigateToTab('home'), [navigateToTab]);
  const openSearch = useCallback(() => navigateToTab('search'), [navigateToTab]);
  const openLibrary = useCallback(() => navigateToTab('library'), [navigateToTab]);
  const openFavorites = useCallback(() => navigateToTab('favorites'), [navigateToTab]);
  const openSettings = useCallback(() => navigateToTab('settings'), [navigateToTab]);

  const openPlaylist = useCallback((playlist) => {
    setPlaylistRequest(previous => ({ id: playlist.id, request: previous.request + 1 }));
    navigateToTab('library');
  }, [navigateToTab]);

  const openCreatePlaylist = useCallback(() => {
    navigateToTab('library');
    setCreateRequest(previous => previous + 1);
  }, [navigateToTab]);
  const clearCreateRequest = useCallback(() => setCreateRequest(0), []);
  const clearPlaylistRequest = useCallback(() => setPlaylistRequest({ id: null, request: 0 }), []);

  useEffect(() => {
    tabRef.current = tab;
  }, [tab]);
  useEffect(() => { loadPlaylistsRef.current = loadPlaylists; }, [loadPlaylists]);

  const immersiveWrapped = tab === 'wrapped' || showWrappedVideo;
  useEffect(() => {
    if (Platform.OS !== 'android') return undefined;
    NavigationBar.setVisibilityAsync(immersiveWrapped ? 'hidden' : 'visible')
      .catch(error => console.warn('[WRAPPED] No se pudo cambiar la barra de navegación:', error));
    return () => {
      if (immersiveWrapped) {
        NavigationBar.setVisibilityAsync('visible')
          .catch(error => console.warn('[WRAPPED] No se pudo restaurar la barra de navegación:', error));
      }
    };
  }, [immersiveWrapped]);

  useEffect(() => {
    if (!token || !wrappedSeenPrefix) {
      setWrappedAvailable(false);
      setShowWrappedAnnouncement(false);
      setWrappedAnnouncementSeenKey(null);
      return undefined;
    }

    let active = true;
    (async () => {
      const releaseResponse = await fetch(`${SERVER_URL}/api/wrapped/release?year=${encodeURIComponent(wrappedYear)}`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      const release = await releaseResponse.json().catch(() => ({}));
      if (!releaseResponse.ok) throw new Error(release.error || 'No se pudo comprobar Wrapped');
      if (!active) return;
      if (!release.available) {
        setWrappedAvailable(false);
        setShowWrappedAnnouncement(false);
        setWrappedAnnouncementSeenKey(null);
        return;
      }

      const summaryResponse = await fetch(`${SERVER_URL}/api/wrapped/${encodeURIComponent(wrappedYear)}`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      const summary = await summaryResponse.json().catch(() => ({}));
      if (!summaryResponse.ok) {
        if (summaryResponse.status === 404) {
          setWrappedAvailable(false);
          setShowWrappedAnnouncement(false);
          return;
        }
        throw new Error(summary.error || 'No se pudo cargar Wrapped');
      }
      if (!active) return;

      const releaseVersion = release.releaseAt || release.expiresAt || 'available';
      const seenKey = `${wrappedSeenPrefix}_${releaseVersion}`;
      let seen = false;
      try {
        seen = await AsyncStorage.getItem(seenKey) === '1';
      } catch (error) {
        console.warn('[WRAPPED] No se pudo consultar si el anuncio ya se vio:', error);
      }
      if (!active) return;
      setWrappedAnnouncementSeenKey(seenKey);
      setWrappedAvailable(true);
      setShowWrappedAnnouncement(!seen);
    })().catch(error => {
      if (active) console.warn('[WRAPPED] No se pudo comprobar la disponibilidad:', error);
    });

    return () => { active = false; };
  }, [token, wrappedSeenPrefix, wrappedYear, SERVER_URL]);

  const dismissWrappedAnnouncement = async () => {
    setShowWrappedAnnouncement(false);
    if (!wrappedAnnouncementSeenKey) return;
    try {
      await AsyncStorage.setItem(wrappedAnnouncementSeenKey, '1');
    } catch (error) {
      console.warn('[WRAPPED] No se pudo guardar que el anuncio ya se vio:', error);
    }
  };

  useEffect(() => {
    if (!sharedLink) return undefined;
    let cancelled = false;
    (async () => {
      try {
        if (sharedLink.type === 'wrapped') {
          if (!cancelled) {
            setSharedWrappedToken(sharedLink.token);
            navigateToTab('wrapped');
          }
          return;
        }
        if (sharedLink.type === 'song') {
          const response = await fetch(`${SERVER_URL}/api/songs/shared/${encodeURIComponent(sharedLink.token)}`);
          const song = await response.json();
          if (!response.ok) throw new Error(song.error || 'No se pudo abrir la canción compartida.');
          if (cancelled) return;
          Alert.alert(song.title || 'Canción compartida', song.artist || '', [
            {
              text: 'Añadir a favoritos',
              onPress: async () => {
                try {
                  const { favorites: currentFavorites, toggleFavorite: addFavorite } = sharedSongActionsRef.current;
                  const alreadyFavorite = currentFavorites.some(id => String(id) === String(song.id));
                  if (alreadyFavorite) {
                    Alert.alert('Favoritos', 'Esta canción ya está en tus favoritos.');
                  } else {
                    await addFavorite(song.id);
                    Alert.alert('Favoritos', 'Canción añadida a tus favoritos.');
                  }
                } catch (error) {
                  Alert.alert(t('login.errorTitle'), error.message || 'No se pudo guardar la canción.');
                }
              },
            },
            { text: 'Reproducir', onPress: () => sharedSongActionsRef.current.playSong(song, [song]) },
            { text: t('playlists.cancel'), style: 'cancel' },
          ]);
          return;
        }
        const isCollaboratorInvite = sharedLink.type === 'collaborator';
        const route = isCollaboratorInvite
          ? `/api/playlists/collaborator-invites/${encodeURIComponent(sharedLink.token)}/accept`
          : `/api/playlists/shared/${encodeURIComponent(sharedLink.token)}/import`;
        const response = await fetch(`${SERVER_URL}${route}`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'No se pudo añadir la playlist.');
        if (cancelled) return;
        const playlist = result.playlist || result;
        await loadPlaylistsRef.current();
        if (cancelled) return;
        setSharedPlaylist(playlist);
        setSharedPlaylistRequest(request => request + 1);
        navigateToTab('library');
        Alert.alert(
          t('playlists.title'),
          isCollaboratorInvite ? t('playlists.inviteAccepted') : result.created ? t('playlists.copyAdded') : t('playlists.copyAlreadyAdded')
        );
      } catch (error) {
        if (!cancelled) Alert.alert(t('login.errorTitle'), error.message || 'No se pudo añadir la playlist.');
      } finally {
        if (!cancelled) onSharedLinkHandled?.(null);
      }
    })();
    return () => { cancelled = true; };
  }, [sharedLink, token, SERVER_URL, navigateToTab, onSharedLinkHandled, t]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (tabRef.current === 'favorites') {
        navigateToTab('library');
        return true;
      }
      if (tabRef.current === 'home') return false;
      navigateToTab('home');
      return true;
    });
    return () => subscription.remove();
  }, [navigateToTab]);

  const TABS = [
    { key: 'home', labelKey: 'nav.home', icon: 'home-outline', iconActive: 'home' },
    { key: 'search', labelKey: 'nav.search', icon: 'search-outline', iconActive: 'search-outline' },
    { key: 'library', labelKey: 'nav.library', icon: 'library-outline', iconActive: 'library' },
    { key: 'settings', labelKey: 'nav.profile', icon: 'person-outline', iconActive: 'person' },
  ];

  const renderScreen = (screenTab) => {
    if (screenTab === 'home') {
      return (
        <HomeTab
          onOpenProfile={openSettings}
          onOpenLibrary={openLibrary}
          onOpenFavorites={openFavorites}
          onOpenPlaylist={openPlaylist}
        />
      );
    }
    if (screenTab === 'search') {
      return (
        <SearchTab
          onOpenProfile={openSettings}
          onOpenLibrary={openLibrary}
          onOpenPlaylist={openPlaylist}
        />
      );
    }
    if (screenTab === 'favorites') return <FavoritesTab onBack={openLibrary} />;
    if (screenTab === 'wrapped') return <WrappedTab sharedToken={sharedWrappedToken} />;
    if (screenTab === 'library') {
      return (
        <LibraryTab
          isActive={tab === 'library'}
          onOpenFavorites={openFavorites}
          onOpenSearch={openSearch}
          onOpenProfile={openSettings}
          onCreateRequestHandled={clearCreateRequest}
          onPlaylistRequestHandled={clearPlaylistRequest}
          createRequest={createRequest}
          openPlaylistId={playlistRequest.id}
          openPlaylistRequest={playlistRequest.request}
          sharedPlaylist={sharedPlaylist}
          sharedPlaylistRequest={sharedPlaylistRequest}
        />
      );
    }
    return (
      <SettingsTab
        isActive={tab === 'settings'}
        onLogout={doLogout}
        onCheckUpdates={onCheckUpdates}
        availableUpdate={availableUpdate}
        wrappedAvailable={wrappedAvailable}
        onOpenWrapped={() => setShowWrappedVideo(true)}
      />
    );
  };

  return (
    <View style={styles.container}>
      <StatusBar hidden={immersiveWrapped} barStyle={colors.statusBar === 'light' ? 'light-content' : 'dark-content'} backgroundColor={colors.bg0} />
      <View style={{ flex: 1 }}>
        {visitedTabs.map(screenTab => (
          <View
            key={screenTab}
            style={[styles.screenLayer, tab !== screenTab && styles.screenHidden]}
            pointerEvents={tab === screenTab ? 'auto' : 'none'}
          >
            {renderScreen(screenTab)}
          </View>
        ))}
      </View>

      {tab !== 'wrapped' && (currentSong || remotePlayback) && <PlayerBar />}

      {tab !== 'wrapped' && <View style={[styles.nav, { paddingBottom: insets.bottom }]}>
        <View style={styles.navInner}>
          {TABS.map(tabDef => {
            const active = tab === tabDef.key;
            return (
              <BottomTab
                key={tabDef.key}
                active={active}
                label={tabDef.labelKey}
                icon={active ? tabDef.iconActive : tabDef.icon}
                onPress={() => navigateToTab(tabDef.key)}
                colors={colors}
                styles={styles}
                t={t}
              />
            );
          })}
          <TouchableOpacity
            style={styles.navItem}
            onPress={openCreatePlaylist}
            accessibilityRole="button"
            accessibilityLabel={t('nav.create')}
          >
            <View style={styles.navIconWrap}>
              <Icon name="add" size={25} color={colors.textMuted} />
            </View>
            <Text style={styles.navLabel}>{t('nav.create')}</Text>
          </TouchableOpacity>
        </View>
      </View>}

      <Modal visible={showWrappedAnnouncement} transparent animationType="fade" onRequestClose={dismissWrappedAnnouncement}>
        <View style={styles.wrappedOverlay}>
          <View style={[styles.wrappedAnnouncement, { backgroundColor: colors.bg2, borderColor: colors.border }]}>
            <Text style={[styles.wrappedEyebrow, { color: '#8cffb5' }]}>{`YFITOPS · ${wrappedYear}`}</Text>
            <Text style={[styles.wrappedTitle, { color: colors.text }]}>{t('wrapped.announcement.title')}</Text>
            <Text style={[styles.wrappedMessage, { color: colors.textDim }]}>{t('wrapped.announcement.message')}</Text>
            <TouchableOpacity
              style={[styles.wrappedPrimary, { backgroundColor: '#1ed760' }]}
              onPress={() => {
                dismissWrappedAnnouncement();
                setShowWrappedVideo(true);
              }}
              accessibilityRole="button"
            >
              <Text style={styles.wrappedPrimaryText}>{t('wrapped.announcement.view')}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.wrappedCancel}
              onPress={dismissWrappedAnnouncement}
              accessibilityRole="button"
            >
              <Text style={[styles.wrappedCancelText, { color: colors.textDim }]}>{t('wrapped.announcement.cancel')}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
      <WrappedVideoModal
        visible={showWrappedVideo}
        onClose={() => setShowWrappedVideo(false)}
        token={token}
        year={wrappedYear}
        SERVER_URL={SERVER_URL}
        colors={colors}
      />
    </View>
  );
}

const makeStyles = (c) => StyleSheet.create({
  container: { flex: 1, backgroundColor: c.bg0 },
  screenLayer: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  screenHidden: { display: 'none' },
  nav: {
    backgroundColor: c.bg0,
  },
  navInner: {
    flexDirection: 'row',
    paddingHorizontal: 4,
    paddingTop: 5,
    paddingBottom: 2,
  },
  navItem: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 55, gap: 1 },
  navIconWrap: { width: 44, height: 30, alignItems: 'center', justifyContent: 'center' },
  navLabel: { fontSize: 10, color: c.textMuted, fontWeight: '500' },
  navLabelActive: { color: c.text, fontWeight: '700' },
  wrappedOverlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: 'rgba(0,0,0,0.82)' },
  wrappedAnnouncement: { width: '100%', maxWidth: 440, padding: 24, borderWidth: 1, borderRadius: 22 },
  wrappedEyebrow: { fontSize: 10, fontWeight: '800', letterSpacing: 1.4 },
  wrappedTitle: { marginTop: 10, fontSize: 25, fontWeight: '800' },
  wrappedMessage: { marginTop: 8, fontSize: 14, lineHeight: 21 },
  wrappedPrimary: { alignItems: 'center', justifyContent: 'center', minHeight: 48, marginTop: 22, borderRadius: 13, paddingHorizontal: 16 },
  wrappedPrimaryText: { color: '#061009', fontSize: 14, fontWeight: '800' },
  wrappedCancel: { alignItems: 'center', padding: 12, marginTop: 3 },
  wrappedCancelText: { fontSize: 13, fontWeight: '700' },
});
