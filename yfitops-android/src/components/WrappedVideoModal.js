import React, { useContext, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, Share, StyleSheet, Text, View } from 'react-native';
import { Audio, InterruptionModeAndroid, InterruptionModeIOS, Video, ResizeMode } from 'expo-av';
import * as FileSystem from 'expo-file-system/legacy';
import * as MediaLibrary from 'expo-media-library';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MusicContext } from '../context/MusicContext';
import { useT } from '../i18n';

export default function WrappedVideoModal({ visible, onClose, token, year, SERVER_URL, colors }) {
  const [videoUri, setVideoUri] = useState(null);
  const [error, setError] = useState('');
  const [summary, setSummary] = useState(null);
  const [summaryError, setSummaryError] = useState('');
  const [progress, setProgress] = useState(1);
  const [progressPhase, setProgressPhase] = useState('collecting');
  const [videoEnded, setVideoEnded] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const videoRef = useRef(null);
  const cachedVideoRef = useRef(null);
  const { pauseSong } = useContext(MusicContext);
  const pauseSongRef = useRef(pauseSong);
  pauseSongRef.current = pauseSong;
  const insets = useSafeAreaInsets();
  const t = useT();
  const tRef = useRef(t);
  tRef.current = t;

  useEffect(() => {
    if (!visible || !token) return undefined;
    let active = true;
    setSummary(null);
    setSummaryError('');
    fetch(`${SERVER_URL}/api/wrapped/${encodeURIComponent(year)}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    })
      .then(async response => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'No se pudieron cargar las estadísticas finales.');
        return result;
      })
      .then(result => { if (active) setSummary(result); })
      .catch(reason => {
        if (active) setSummaryError(reason.message || 'No se pudieron cargar las estadísticas finales.');
      });
    return () => { active = false; };
  }, [visible, token, year, SERVER_URL]);

  useEffect(() => {
    if (!visible || !token) return undefined;
    let active = true;
    let downloadTask = null;
    let progressTimer = null;
    let downloadedUri = null;
    const cacheKey = JSON.stringify([SERVER_URL, token, year]);

    setVideoUri(null);
    setError('');
    setProgress(1);
    setProgressPhase('collecting');
    setVideoEnded(false);
    setActionBusy(false);

    const loadVideo = async () => {
      try {
        try {
          await pauseSongRef.current?.();
        } catch (pauseError) {
          console.warn('[WRAPPED] No se pudo pausar la música antes del vídeo:', pauseError);
        }
        await Audio.setAudioModeAsync({
          playsInSilentModeIOS: true,
          staysActiveInBackground: false,
          interruptionModeIOS: InterruptionModeIOS.DoNotMix,
          interruptionModeAndroid: InterruptionModeAndroid.DoNotMix,
          shouldDuckAndroid: false,
          playThroughEarpieceAndroid: false,
        });
        const cachedVideo = cachedVideoRef.current;
        if (cachedVideo && cachedVideo.key !== cacheKey) {
          await FileSystem.deleteAsync(cachedVideo.uri, { idempotent: true }).catch(deleteError => {
            console.warn('[WRAPPED] No se pudo limpiar el vídeo de otra cuenta:', deleteError);
          });
          if (cachedVideoRef.current === cachedVideo) cachedVideoRef.current = null;
        }
        const currentCache = cachedVideoRef.current;
        if (currentCache && currentCache.key === cacheKey) {
          const cachedInfo = await FileSystem.getInfoAsync(currentCache.uri);
          if (cachedInfo.exists) {
            if (active) {
              setProgressPhase('ready');
              setProgress(100);
              setVideoUri(currentCache.uri);
            }
            return;
          }
          cachedVideoRef.current = null;
        }

        const directory = FileSystem.cacheDirectory || FileSystem.documentDirectory;
        if (!directory) throw new Error(tRef.current('wrapped.video.error'));
        const destination = `${directory}wrapped-${year}-${Date.now()}.mp4`;
        let downloadStarted = false;
        const updateProgress = async () => {
          try {
            const response = await fetch(`${SERVER_URL}/api/wrapped/${encodeURIComponent(year)}/video/status`, {
              headers: { Authorization: `Bearer ${token}` },
              cache: 'no-store',
            });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const status = await response.json();
            if (!active || downloadStarted || status.phase === 'idle') return;
            setProgressPhase(status.phase === 'ready' ? 'downloading' : status.phase);
            setProgress(value => Math.max(value, status.phase === 'ready' ? 90 : status.progress));
          } catch (reason) {
            if (active) console.warn('[WRAPPED] No se pudo consultar el progreso del vídeo:', reason);
          }
        };
        updateProgress();
        progressTimer = setInterval(updateProgress, 1500);
        downloadTask = FileSystem.createDownloadResumable(
          `${SERVER_URL}/api/wrapped/${encodeURIComponent(year)}/video`,
          destination,
          { headers: { Authorization: `Bearer ${token}` } },
          downloadProgress => {
            downloadStarted = true;
            const { totalBytesWritten, totalBytesExpectedToWrite } = downloadProgress;
            setProgressPhase('downloading');
            setProgress(value => Math.max(
              value,
              totalBytesExpectedToWrite > 0
                ? 90 + Math.floor(totalBytesWritten / totalBytesExpectedToWrite * 10)
                : 90,
            ));
          },
        );
        let result;
        try {
          result = await downloadTask.downloadAsync();
        } finally {
          clearInterval(progressTimer);
          progressTimer = null;
        }
        if (!result) throw new Error(tRef.current('wrapped.video.error'));
        downloadedUri = result.uri;
        if (!active) {
          await FileSystem.deleteAsync(downloadedUri, { idempotent: true });
          downloadedUri = null;
          return;
        }
        if (result.status < 200 || result.status >= 300) {
          let message = tRef.current('wrapped.video.error');
          try {
            const body = JSON.parse(await FileSystem.readAsStringAsync(result.uri));
            message = body.error || message;
          } catch (readError) {
            console.warn('[WRAPPED] No se pudo leer el error de descarga:', readError);
          }
          throw new Error(message);
        }
        cachedVideoRef.current = { key: cacheKey, uri: result.uri };
        downloadedUri = null;
        setProgressPhase('ready');
        setProgress(100);
        setVideoUri(result.uri);
      } catch (reason) {
        if (active) {
          setProgressPhase('failed');
          setError(reason.message || tRef.current('wrapped.video.error'));
        }
      }
    };

    loadVideo();
    return () => {
      active = false;
      if (downloadTask) {
        downloadTask.cancelAsync().catch(cancelError => {
          console.warn('[WRAPPED] No se pudo cancelar la descarga:', cancelError);
        });
      }
      if (progressTimer) clearInterval(progressTimer);
      if (downloadedUri) {
        FileSystem.deleteAsync(downloadedUri, { idempotent: true }).catch(deleteError => {
          console.warn('[WRAPPED] No se pudo limpiar el vídeo temporal:', deleteError);
        });
      }
      Audio.setAudioModeAsync({
        playsInSilentModeIOS: true,
        staysActiveInBackground: true,
        interruptionModeIOS: InterruptionModeIOS.DoNotMix,
        interruptionModeAndroid: InterruptionModeAndroid.DoNotMix,
        shouldDuckAndroid: false,
        playThroughEarpieceAndroid: false,
      }).catch(audioError => {
        console.warn('[WRAPPED] No se pudo restaurar el modo de audio:', audioError);
      });
    };
  }, [visible, token, year, SERVER_URL]);

  const shareWrapped = async () => {
    setActionBusy(true);
    setError('');
    try {
      const response = await fetch(`${SERVER_URL}/api/wrapped/${encodeURIComponent(year)}/share`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'No se pudo crear el enlace de Wrapped.');
      await Share.share({
        title: `YFitops Wrapped ${year}`,
        message: result.shareUrl,
        url: result.shareUrl,
      });
    } catch (reason) {
      const message = reason.message || 'No se pudo compartir Wrapped.';
      setError(message);
      Alert.alert('No se pudo compartir Wrapped', message);
    } finally {
      setActionBusy(false);
    }
  };

  const downloadWrapped = async () => {
    if (!videoUri) return;
    setActionBusy(true);
    setError('');
    try {
      const permission = await MediaLibrary.requestPermissionsAsync(true, ['video']);
      if (!permission.granted) throw new Error('Permite a YFitops guardar vídeos en la galería.');
      await MediaLibrary.saveToLibraryAsync(videoUri);
      Alert.alert('Descarga completada', `El vídeo de Wrapped ${year} se guardó en la galería.`);
    } catch (reason) {
      const message = reason.message || 'No se pudo guardar el vídeo en la galería.';
      setError(message);
      Alert.alert('No se pudo descargar el vídeo', message);
    } finally {
      setActionBusy(false);
    }
  };

  const skipScene = direction => {
    videoRef.current?.getStatusAsync()
      .then(status => {
        if (!status.isLoaded) return;
        const currentScene = Math.floor(status.positionMillis / 4000);
        const targetScene = Math.max(0, Math.min(7, currentScene + direction));
        return videoRef.current.setPositionAsync(targetScene * 4000);
      })
      .catch(reason => {
        setError(reason.message || 'No se pudo cambiar de escena.');
      });
  };

  return (
    <Modal visible={visible} animationType="fade" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <View style={styles.container}>
        <View style={styles.player}>
          {videoUri
            ? <Video
              ref={videoRef}
              source={{ uri: videoUri }}
              style={styles.video}
              resizeMode={ResizeMode.CONTAIN}
              useNativeControls={false}
              shouldPlay={!videoEnded}
              onPlaybackStatusUpdate={status => {
                if (status.isLoaded && status.didJustFinish) setVideoEnded(true);
              }}
              onError={reason => {
                setVideoUri(null);
                const cachedVideo = cachedVideoRef.current;
                if (cachedVideo?.uri === videoUri) {
                  cachedVideoRef.current = null;
                  FileSystem.deleteAsync(videoUri, { idempotent: true }).catch(deleteError => {
                    console.warn('[WRAPPED] No se pudo borrar un vídeo local inválido:', deleteError);
                  });
                }
                setError(reason?.message || String(reason || t('wrapped.video.error')));
              }}
            />
            : error
              ? <Text style={styles.error} accessibilityRole="alert">{error}</Text>
              : <View style={styles.loading} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: progress }}>
                <ActivityIndicator size="large" color={colors.accent} />
                <Text style={[styles.loadingText, { color: colors.textDim }]}>{t(`wrapped.video.progress.${progressPhase}`)}</Text>
                <View style={styles.progressTrack}>
                  <View style={[styles.progressFill, { width: `${progress}%`, backgroundColor: colors.accent }]} />
                </View>
                <Text style={[styles.loadingText, { color: colors.textDim }]}>{progress}%</Text>
              </View>}
          {videoUri && (
            <>
              {!videoEnded && <>
                <Pressable
                  onPress={() => skipScene(-1)}
                  style={[styles.sceneZone, styles.sceneZoneLeft]}
                  accessibilityRole="button"
                  accessibilityLabel="Escena anterior"
                />
                <Pressable
                  onPress={() => skipScene(1)}
                  style={[styles.sceneZone, styles.sceneZoneRight]}
                  accessibilityRole="button"
                  accessibilityLabel="Escena siguiente"
                />
              </>}
              <Pressable
                onPress={onClose}
                style={[styles.closeButton, { top: insets.top + 12, left: 16, backgroundColor: colors.bg3 }]}
                accessibilityRole="button"
                accessibilityLabel={t('wrapped.video.close')}
              >
                <Text style={[styles.closeText, { color: colors.text }]}>×</Text>
              </Pressable>
              {videoEnded && <View style={[styles.endOverlay, { paddingBottom: insets.bottom + 18 }]}>
                <View style={styles.endProfile}>
                  <View style={styles.avatar}><Text style={styles.avatarText}>{summary?.username?.charAt(0)?.toUpperCase() || 'Y'}</Text></View>
                  <View style={styles.profileHeading}>
                    <Text style={styles.endEyebrow}>YFITOPS WRAPPED {year} · TU PERFIL</Text>
                    <Text style={styles.endUsername} numberOfLines={1}>{summary?.username || (summaryError ? 'Tus estadísticas' : 'Cargando perfil…')}</Text>
                  </View>
                  {summary && <View style={styles.finalStats}>
                    <View style={styles.finalStat}>
                      <Text style={styles.finalStatValue}>{Number(summary.totalMinutes || 0).toLocaleString('es-ES')}</Text>
                      <Text style={styles.finalStatLabel}>minutos</Text>
                    </View>
                    <View style={styles.finalStat}>
                      <Text style={styles.finalStatValue}>{Number(summary.totalSongsPlayed || 0).toLocaleString('es-ES')}</Text>
                      <Text style={styles.finalStatLabel}>reproducciones</Text>
                    </View>
                    <View style={styles.finalStatSong}>
                      <Text style={styles.finalStatLabel}>CANCIÓN TOP</Text>
                      <Text style={styles.finalSongTitle} numberOfLines={1}>{summary.mostPlayedSong?.title || 'Aún por descubrir'}</Text>
                    </View>
                  </View>}
                  {!!summaryError && <Text style={styles.summaryError}>{summaryError}</Text>}
                </View>
                <View style={styles.endActions}>
                  <Pressable onPress={shareWrapped} disabled={actionBusy} style={[styles.actionButton, { backgroundColor: colors.bg3 }]}>
                    <Text style={[styles.actionText, { color: colors.text }]}>{actionBusy ? 'Preparando…' : 'Compartir'}</Text>
                  </Pressable>
                  <Pressable onPress={downloadWrapped} disabled={actionBusy} style={[styles.actionButton, styles.downloadButton]}>
                    <Text style={[styles.actionText, { color: '#07130b' }]}>{actionBusy ? 'Guardando…' : 'Descargar'}</Text>
                  </Pressable>
                </View>
              </View>}
            </>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000' },
  player: { flex: 1, minHeight: 0, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', backgroundColor: '#000' },
  video: { width: '100%', height: '100%' },
  closeButton: { position: 'absolute', zIndex: 2, width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  closeText: { fontSize: 28, lineHeight: 31 },
  sceneZone: { position: 'absolute', zIndex: 1, top: '18%', bottom: '24%', width: '18%' },
  sceneZoneLeft: { left: 0 },
  sceneZoneRight: { right: 0 },
  endOverlay: { position: 'absolute', right: 0, bottom: 0, left: 0, zIndex: 2, gap: 14, paddingHorizontal: 18, paddingTop: 22, backgroundColor: 'rgba(0,0,0,0.86)' },
  endProfile: { gap: 10 },
  avatar: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 21, backgroundColor: '#1ed760' },
  avatarText: { color: '#07130b', fontSize: 20, fontWeight: '900' },
  profileHeading: { position: 'absolute', left: 54, right: 0, top: 0, height: 42, justifyContent: 'center' },
  endEyebrow: { color: '#9fe8bb', fontSize: 9, fontWeight: '900', letterSpacing: 1 },
  endUsername: { color: '#fff', fontSize: 17, fontWeight: '900' },
  finalStats: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  finalStat: { minWidth: 82, flexGrow: 1, padding: 9, borderRadius: 10, backgroundColor: '#171d19' },
  finalStatSong: { minWidth: 120, flexGrow: 2, justifyContent: 'center', padding: 9, borderRadius: 10, backgroundColor: '#171d19' },
  finalStatValue: { color: '#1ed760', fontSize: 18, fontWeight: '900' },
  finalStatLabel: { color: '#aab8ae', fontSize: 9, fontWeight: '800' },
  finalSongTitle: { color: '#fff', fontSize: 13, fontWeight: '800' },
  summaryError: { color: '#ffb4b4', fontSize: 11 },
  endActions: { flexDirection: 'row', gap: 12 },
  actionButton: { minHeight: 50, flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 14 },
  downloadButton: { backgroundColor: '#1ed760' },
  actionText: { fontSize: 15, fontWeight: '900' },
  loading: { alignItems: 'center', gap: 16, padding: 24 },
  loadingText: { fontSize: 14, textAlign: 'center' },
  progressTrack: { width: '100%', maxWidth: 360, height: 10, borderRadius: 5, overflow: 'hidden', backgroundColor: '#29342f' },
  progressFill: { height: '100%', borderRadius: 5 },
  error: { padding: 24, color: '#ff8b8b', textAlign: 'center' },
});
