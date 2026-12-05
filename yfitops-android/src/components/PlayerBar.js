import React, { useContext, useState } from 'react';
import { ActivityIndicator, Alert, View, StyleSheet, TouchableOpacity, Modal, Image, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from '../components/Icon';
import { MusicContext, usePlaybackProgress } from '../context/MusicContext';
import PlayerModal from './PlayerModal';
import { useTheme } from '../theme';
import { useT } from '../i18n';
import { resolveMediaUrl } from '../utils/mediaUrl';

export default function PlayerBar() {
  const {
    currentSong, isPlaying, isPlaybackPending, pauseSong, resumeSong, playNext, playPrevious, SERVER_URL,
    remotePlayback, requestRemotePlaybackControl, transferPlaybackHere,
  } = useContext(MusicContext);
  const { position, duration } = usePlaybackProgress();
  const [modalVisible, setModalVisible] = useState(false);
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const t = useT();
  const styles = makeStyles(colors);
  const playbackActive = isPlaying || isPlaybackPending;
  const NAV_HEIGHT = 59 + insets.bottom;
  const hasRemoteSong = remotePlayback?.song
    && remotePlayback.song.id !== null
    && remotePlayback.song.id !== undefined
    && typeof remotePlayback.song.title === 'string'
    && remotePlayback.song.title.trim().length > 0;
  const hasLocalSong = currentSong
    && currentSong.id !== null
    && currentSong.id !== undefined
    && typeof currentSong.title === 'string'
    && currentSong.title.trim().length > 0;
  const localPlaybackTakesPriority = hasLocalSong && (isPlaying || isPlaybackPending);

  if (remotePlayback && hasRemoteSong && !localPlaybackTakesPriority) {
    const remoteSong = remotePlayback.song;
    const remoteDevice = remotePlayback.deviceType === 'pc' ? t('player.device.pc') : t('player.device.mobile');
    const runRemoteAction = action => {
      const request = action === 'transfer' ? transferPlaybackHere() : requestRemotePlaybackControl(action);
      request.catch(error => Alert.alert(t('login.errorTitle'), error.message));
    };
    return (
      <View style={[styles.remoteContainer, { bottom: NAV_HEIGHT + 8 }]}>
        <View style={styles.remoteInfo}>
          <Text style={styles.remoteDevice}>{t('player.playingOnDevice', remoteDevice)}</Text>
          <Text style={styles.remoteTitle} numberOfLines={1}>{remoteSong?.title || t('player.remoteUnknownSong')}</Text>
          {!!remoteSong?.artist && <Text style={styles.remoteArtist} numberOfLines={1}>{remoteSong.artist}</Text>}
        </View>
        <TouchableOpacity
           onPress={() => runRemoteAction('previous')}
           style={styles.remoteButton}
           accessibilityRole="button"
           accessibilityLabel={t('player.previous')}
        >
           <Icon name="play-skip-back" size={19} color={colors.text} />
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => runRemoteAction(remotePlayback.isPlaying ? 'pause' : 'play')}
          style={styles.remoteButton}
          accessibilityRole="button"
          accessibilityLabel={t(remotePlayback.isPlaying ? 'player.pause' : 'player.play')}
        >
          <Icon name={remotePlayback.isPlaying ? 'pause' : 'play'} size={21} color={colors.text} />
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => runRemoteAction('next')}
          style={styles.remoteButton}
          accessibilityRole="button"
          accessibilityLabel={t('player.next')}
        >
          <Icon name="play-skip-forward" size={19} color={colors.text} />
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => runRemoteAction('transfer')}
          style={styles.remoteTransferButton}
          accessibilityRole="button"
          accessibilityLabel={t('player.transferHere')}
        >
          <Icon name="phone-portrait-outline" size={17} color={colors.text} />
          <Text style={styles.remoteTransferText}>{t('player.transferHere')}</Text>
        </TouchableOpacity>
      </View>
    );
  }
  if (!hasLocalSong) return null;

  const progress = duration > 0 ? position / duration : 0;
  const cover = resolveMediaUrl(SERVER_URL, currentSong.coverUrl);

  return (
    <>
      <View style={[styles.container, { bottom: NAV_HEIGHT + 8 }]}>
        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: `${progress * 100}%` }]} />
        </View>

        <View style={styles.row}>
          <TouchableOpacity
            style={styles.trackButton}
            onPress={() => setModalVisible(true)}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={t('player.open', currentSong.title)}
          >
            {cover
              ? <Image source={{ uri: cover }} style={styles.cover} resizeMethod="resize" fadeDuration={0} />
              : <View style={[styles.cover, styles.coverEmpty]}>
                  <Icon name="musical-note" size={20} color={colors.textFaint} />
                </View>
            }
            <View style={styles.info}>
              <Text style={styles.title} numberOfLines={1}>{currentSong.title}</Text>
              <Text style={styles.artist} numberOfLines={1}>{currentSong.artist}</Text>
            </View>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={playPrevious}
            style={styles.skipBtn}
            accessibilityRole="button"
            accessibilityLabel={t('player.previous')}
            hitSlop={6}
          >
            <Icon name="play-skip-back" size={20} color={colors.text} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={playbackActive ? pauseSong : resumeSong}
            style={styles.playBtn}
            accessibilityRole="button"
            accessibilityLabel={playbackActive ? t('player.pause') : t('player.play')}
            accessibilityState={{ busy: isPlaybackPending }}
            hitSlop={8}
          >
            {isPlaybackPending
              ? <ActivityIndicator size="small" color={colors.text} />
              : <Icon name={playbackActive ? 'pause' : 'play'} size={23} color={colors.text} />}
          </TouchableOpacity>
          <TouchableOpacity
            onPress={playNext}
            style={styles.skipBtn}
            accessibilityRole="button"
            accessibilityLabel={t('player.next')}
            hitSlop={6}
          >
            <Icon name="play-skip-forward" size={20} color={colors.text} />
          </TouchableOpacity>
        </View>
      </View>

      <Modal visible={modalVisible} animationType="slide" onRequestClose={() => setModalVisible(false)} statusBarTranslucent>
        <PlayerModal onClose={() => setModalVisible(false)} />
      </Modal>
    </>
  );
}

const makeStyles = (c) => StyleSheet.create({
  container: {
    position: 'absolute',
    left: 10,
    right: 10,
    backgroundColor: '#283a32',
    borderRadius: 9,
    elevation: 20,
    overflow: 'hidden',
  },
  remoteContainer: {
    position: 'absolute',
    left: 10,
    right: 10,
    minHeight: 66,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: c.borderStrong,
    backgroundColor: c.bg3,
    elevation: 20,
  },
  remoteInfo: { flex: 1, minWidth: 0 },
  remoteDevice: { color: '#1ed760', fontSize: 10, fontWeight: '700', marginBottom: 3 },
  remoteTitle: { color: c.text, fontSize: 12, fontWeight: '700' },
  remoteArtist: { color: c.textMuted, fontSize: 10, marginTop: 2 },
  remoteButton: { width: 38, height: 42, justifyContent: 'center', alignItems: 'center' },
  remoteTransferButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: c.borderStrong,
    borderRadius: 18,
  },
  remoteTransferText: { color: c.text, fontSize: 10, fontWeight: '700' },
  progressTrack: { height: 2, backgroundColor: 'rgba(255,255,255,0.2)' },
  progressFill: { height: 2, backgroundColor: '#1ed760' },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 64, paddingLeft: 8, paddingRight: 6 },
  trackButton: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', paddingVertical: 7 },
  cover: { width: 48, height: 48, borderRadius: 6, marginRight: 10 },
  coverEmpty: { backgroundColor: c.bg4, justifyContent: 'center', alignItems: 'center' },
  info: { flex: 1, minWidth: 0, marginRight: 8 },
  title: { color: c.text, fontSize: 13, fontWeight: '700' },
  artist: { color: c.textMuted, fontSize: 11, marginTop: 2 },
  skipBtn: { width: 34, height: 48, justifyContent: 'center', alignItems: 'center' },
  playBtn: { width: 40, height: 48, justifyContent: 'center', alignItems: 'center', borderRadius: 24 },
});
