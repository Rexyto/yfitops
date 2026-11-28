import React, { useState, useContext, useEffect, useCallback, useRef } from 'react';
import Icon from '../components/Icon';
import { Alert, Animated, View, StyleSheet, TouchableOpacity, Text, BackHandler, StatusBar } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import HomeScreen from './HomeScreen';
import SongsScreen from './SongsScreen';
import FavoritesScreen from './FavoritesScreen';
import PlaylistsScreen from './PlaylistsScreen';
import SettingsScreen from './SettingsScreen';
import PlayerBar from '../components/PlayerBar';
import { MusicContext } from '../context/MusicContext';
import { useTheme } from '../theme';
import { useT } from '../i18n';

const HomeTab = React.memo(HomeScreen);
const SearchTab = React.memo(SongsScreen);
const FavoritesTab = React.memo(FavoritesScreen);
const LibraryTab = React.memo(PlaylistsScreen);
const SettingsTab = React.memo(SettingsScreen);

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

export default function MainScreen({ onLogout, onCheckUpdates, sharedLink, onSharedLinkHandled }) {
  const [tab, setTab] = useState('home');
  const [visitedTabs, setVisitedTabs] = useState(['home']);
  const [createRequest, setCreateRequest] = useState(0);
  const [playlistRequest, setPlaylistRequest] = useState({ id: null, request: 0 });
  const [sharedPlaylist, setSharedPlaylist] = useState(null);
  const [sharedPlaylistRequest, setSharedPlaylistRequest] = useState(0);
  const tabRef = useRef(tab);
  const { currentSong, remotePlayback, token, loadPlaylists, onLogout: ctxLogout, SERVER_URL } = useContext(MusicContext);
  const loadPlaylistsRef = useRef(loadPlaylists);
  const doLogout = onLogout || ctxLogout;
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const t = useT();
  const styles = makeStyles(colors);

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

  useEffect(() => {
    if (!sharedLink) return undefined;
    let cancelled = false;
    (async () => {
      try {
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
    return <SettingsTab isActive={tab === 'settings'} onLogout={doLogout} onCheckUpdates={onCheckUpdates} />;
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle={colors.statusBar === 'light' ? 'light-content' : 'dark-content'} backgroundColor={colors.bg0} />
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

      {(currentSong || remotePlayback) && <PlayerBar />}

      <View style={[styles.nav, { paddingBottom: insets.bottom }]}>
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
      </View>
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
});
