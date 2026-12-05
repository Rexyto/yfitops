import React, { useContext, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Image, ScrollView, Share, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import * as MediaLibrary from 'expo-media-library';
import { MusicContext } from '../context/MusicContext';
import { useTheme } from '../theme';
import { useT } from '../i18n';
import { resolveMediaUrl } from '../utils/mediaUrl';

const number = value => (Number(value) || 0).toLocaleString('es-ES');

export default function WrappedScreen({ sharedToken = null }) {
  const { token, SERVER_URL } = useContext(MusicContext);
  const { colors } = useTheme();
  const t = useT();
  const styles = makeStyles(colors);
  const year = new Date().getUTCFullYear();
  const [release, setRelease] = useState(null);
  const [wrapped, setWrapped] = useState(null);
  const [slide, setSlide] = useState(0);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [videoBusy, setVideoBusy] = useState(false);
  const [videoProgress, setVideoProgress] = useState(1);
  const [videoProgressPhase, setVideoProgressPhase] = useState('collecting');
  const [error, setError] = useState('');
  const [sharedUrl, setSharedUrl] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    const load = async () => {
      if (sharedToken) {
        const response = await fetch(`${SERVER_URL}/api/wrapped/shared/${encodeURIComponent(sharedToken)}`);
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'No se pudo abrir este Wrapped.');
        return { snapshot: data, schedule: null };
      }
      if (!token) throw new Error('Inicia sesión para ver tu Wrapped.');
      const releaseResponse = await fetch(`${SERVER_URL}/api/wrapped/release?year=${year}`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      const releaseData = await releaseResponse.json();
      if (!releaseResponse.ok) throw new Error(releaseData.error || 'No se pudo consultar la fecha de Wrapped.');
      if (!releaseData.available) return { snapshot: null, schedule: releaseData };
      const response = await fetch(`${SERVER_URL}/api/wrapped/${year}`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'No se pudo cargar Wrapped.');
      return { snapshot: data, schedule: releaseData };
    };
    load()
      .then(result => {
        if (!active) return;
        setWrapped(result.snapshot);
        setRelease(result.schedule);
      })
      .catch(reason => { if (active) setError(reason.message || 'No se pudo cargar Wrapped.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [SERVER_URL, sharedToken, token, year]);

  const topSong = wrapped?.mostPlayedSong || wrapped?.songRanking?.[0] || null;
  const shareLink = sharedToken ? `${SERVER_URL}/share/wrapped/${sharedToken}` : sharedUrl;

  const shareWrapped = async () => {
    setWorking(true);
    setError('');
    try {
      let url = shareLink;
      if (!url && token) {
        const response = await fetch(`${SERVER_URL}/api/wrapped/${year}/share`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'No se pudo crear el enlace.');
        url = result.shareUrl;
        setSharedUrl(url);
      }
      if (!url) throw new Error('No hay un enlace disponible para compartir.');
      await Share.share({ title: `YFitops Wrapped ${wrapped?.year || year}`, message: url, url });
    } catch (reason) {
      setError(reason.message || 'No se pudo compartir Wrapped.');
    } finally {
      setWorking(false);
    }
  };

  const downloadVideo = async () => {
    if ((!token && !sharedToken) || !wrapped) return;
    setWorking(true);
    setVideoBusy(true);
    setVideoProgress(1);
    setVideoProgressPhase('collecting');
    setError('');
    let localUri = null;
    let downloadStarted = false;
    let progressTimer = null;
    try {
      const directory = FileSystem.cacheDirectory || FileSystem.documentDirectory;
      if (!directory) throw new Error('No se encontró una carpeta local para guardar el vídeo.');
      const target = `${directory}yfitops-wrapped-${wrapped.year}-${Date.now()}.mp4`;
      const videoBaseUrl = sharedToken
        ? `${SERVER_URL}/api/wrapped/shared/${encodeURIComponent(sharedToken)}`
        : `${SERVER_URL}/api/wrapped/${encodeURIComponent(wrapped.year)}`;
      const headers = token && !sharedToken ? { Authorization: `Bearer ${token}` } : {};
      const updateProgress = async () => {
        try {
          const response = await fetch(`${videoBaseUrl}/video/status`, {
            headers,
            cache: 'no-store',
          });
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const status = await response.json();
          if (downloadStarted || status.phase === 'idle') return;
          setVideoProgressPhase(status.phase === 'ready' ? 'downloading' : status.phase);
          setVideoProgress(value => Math.max(value, status.phase === 'ready' ? 90 : status.progress));
        } catch (reason) {
          console.warn('[WRAPPED] No se pudo consultar el progreso del vídeo:', reason);
        }
      };
      updateProgress();
      progressTimer = setInterval(updateProgress, 1500);
      const task = FileSystem.createDownloadResumable(
        `${videoBaseUrl}/video`,
        target,
        { headers },
        downloadProgress => {
          downloadStarted = true;
          const { totalBytesWritten, totalBytesExpectedToWrite } = downloadProgress;
          setVideoProgressPhase('downloading');
          setVideoProgress(value => Math.max(
            value,
            totalBytesExpectedToWrite > 0
              ? 90 + Math.floor(totalBytesWritten / totalBytesExpectedToWrite * 10)
              : 90,
          ));
        },
      );
      const result = await task.downloadAsync();
      localUri = result.uri;
      if (result.status !== 200) throw new Error('No se pudo descargar el vídeo de Wrapped.');
      setVideoProgressPhase('ready');
      setVideoProgress(100);
      const permission = await MediaLibrary.requestPermissionsAsync(true, ['video']);
      if (!permission.granted) throw new Error('Permite a YFitops guardar vídeos en la galería.');
      await MediaLibrary.saveToLibraryAsync(result.uri);
      Alert.alert('Descarga completada', `El vídeo de Wrapped ${wrapped.year} se guardó en la galería.`);
    } catch (reason) {
      setError(reason.message || 'No se pudo descargar el vídeo.');
    } finally {
      if (progressTimer) clearInterval(progressTimer);
      if (localUri) await FileSystem.deleteAsync(localUri, { idempotent: true }).catch(cleanupError => {
        console.warn('[WRAPPED] No se pudo limpiar el vídeo temporal descargado:', cleanupError);
      });
      setVideoBusy(false);
      setWorking(false);
    }
  };

  const genreRows = useMemo(() => wrapped?.genres || [], [wrapped]);

  if (loading) return <View style={styles.center}><ActivityIndicator color={colors.accent || '#1ed760'} /><Text style={styles.body}>Cargando Wrapped…</Text></View>;
  if (error && !wrapped) return <View style={styles.center}><Text style={styles.title}>YFitops Wrapped</Text><Text style={styles.error}>{error}</Text></View>;
  if (!wrapped) return <View style={styles.center}>
    <Text style={styles.eyebrow}>YFITOPS WRAPPED {year}</Text>
    <Text style={styles.title}>{release?.cancelled ? 'Este Wrapped se ha cancelado' : release?.expired ? 'Este Wrapped ya ha terminado' : 'Tu año en música está en camino'}</Text>
    <Text style={styles.body}>{release?.cancelled
      ? 'La publicación de Wrapped de este año se ha cancelado.'
      : release?.expired
      ? 'El periodo para verlo terminó el 1 de enero siguiente.'
      : release?.releaseAt ? `Disponible el ${new Date(release.releaseAt).toLocaleString()}.` : 'La fecha de publicación todavía no se ha anunciado.'}</Text>
    {!!error && <Text style={styles.error}>{error}</Text>}
  </View>;

  return <View style={styles.container}>
    <View style={styles.header}>
      <Text style={styles.eyebrow}>YFITOPS WRAPPED {wrapped.year}</Text>
      <Text style={styles.counter}>{String(slide + 1).padStart(2, '0')} / 08</Text>
    </View>
    {slide === 0 && <View style={styles.slideContent}>
      <Text style={styles.title}>Tu año, {wrapped.username}</Text>
      <Text style={styles.body}>Ocho momentos. Una banda sonora que solo podía ser tuya.</Text>
    </View>}
    {slide === 1 && <View style={styles.flexContent}>
      <Text style={styles.title}>Tus canciones top</Text>
      <ScrollView style={styles.ranking} contentContainerStyle={styles.rankingContent}>
        {(wrapped.songRanking || []).map((song, index) => {
          const cover = resolveMediaUrl(SERVER_URL, song.coverUrl);
          return <View key={`${song.id}-${index}`} style={styles.songRow}>
            <Text style={styles.rank}>{String(index + 1).padStart(2, '0')}</Text>
            {cover ? <Image source={{ uri: cover }} style={styles.coverSmall} /> : <View style={styles.coverFallback}><Text style={styles.musicNote}>♫</Text></View>}
            <Text numberOfLines={2} style={styles.songTitle}>{song.title}</Text>
            <Text style={styles.playCount}>{number(song.playCount)} reproducciones</Text>
          </View>;
        })}
      </ScrollView>
    </View>}
    {slide === 2 && <View style={styles.slideContent}>
      <Text style={styles.title}>Pero ha habido una…</Text>
      <Text style={styles.body}>canción que siempre te ha llamado la atención.</Text>
    </View>}
    {slide === 3 && <View style={styles.slideContent}>
      {topSong?.coverUrl && <Image source={{ uri: resolveMediaUrl(SERVER_URL, topSong.coverUrl) }} style={styles.coverLarge} />}
      <Text style={styles.eyebrow}>TU CANCIÓN MÁS ESCUCHADA</Text>
      <Text style={styles.title}>{topSong?.title || 'Tu próxima favorita'}</Text>
      <Text style={styles.body}>{number(topSong?.playCount)} reproducciones</Text>
    </View>}
    {slide === 4 && <View style={styles.flexContent}>
      <Text style={styles.title}>Tus géneros</Text>
      <ScrollView style={styles.ranking} contentContainerStyle={styles.rankingContent}>
        {genreRows.map((genre, index) => <View key={`${genre.name}-${index}`} style={styles.genreRow}>
          <Text style={styles.rank}>{String(index + 1).padStart(2, '0')}</Text>
          <Text style={styles.genreName}>{genre.name}</Text>
          <Text style={styles.playCount}>{number(genre.playCount)} reproducciones</Text>
        </View>)}
      </ScrollView>
    </View>}
    {slide === 5 && <View style={styles.slideContent}>
      <Text style={styles.eyebrow}>TODO ESE TIEMPO CONTIGO</Text>
      <Text style={styles.number}>{number(wrapped.totalMinutes)}</Text>
      <Text style={styles.title}>minutos escuchados</Text>
    </View>}
    {slide === 6 && <View style={styles.slideContent}>
      <Text style={styles.eyebrow}>Y ESO SIGNIFICA</Text>
      <Text style={styles.number}>{number(wrapped.daysRounded)}</Text>
      <Text style={styles.title}>días, redondeando</Text>
    </View>}
    {slide === 7 && <View style={styles.slideContent}>
      <View style={styles.finalProfile}>
        <View style={styles.finalAvatar}><Text style={styles.finalAvatarText}>{wrapped.username?.charAt(0)?.toUpperCase() || 'Y'}</Text></View>
        <Text style={styles.eyebrow}>YFITOPS WRAPPED {wrapped.year} · TU PERFIL</Text>
        <Text style={styles.title}>{wrapped.username}</Text>
        <View style={styles.finalStats}>
          <View style={styles.finalStat}>
            <Text style={styles.finalStatValue}>{number(wrapped.totalMinutes)}</Text>
            <Text style={styles.finalStatLabel}>minutos escuchados</Text>
          </View>
          <View style={styles.finalStat}>
            <Text style={styles.finalStatValue}>{number(wrapped.totalSongsPlayed)}</Text>
            <Text style={styles.finalStatLabel}>reproducciones</Text>
          </View>
          <View style={styles.finalSong}>
            <Text style={styles.finalStatLabel}>CANCIÓN TOP</Text>
            <Text style={styles.finalSongTitle} numberOfLines={1}>{topSong?.title || 'Aún por descubrir'}</Text>
            <Text style={styles.finalStatLabel} numberOfLines={1}>{topSong?.artist || 'Sigue escuchando música'}</Text>
          </View>
        </View>
        <Text style={styles.body}>Nos vemos en tu próximo Wrapped.</Text>
      </View>
    </View>}

    {wrapped.estimated && <Text style={styles.note}>Las reproducciones iniciales son una estimación del historial disponible al empezar el Wrapped.</Text>}
    {slide < 7
      ? <View style={styles.actions}>
        <TouchableOpacity style={[styles.button, slide === 0 && styles.disabled]} disabled={slide === 0} onPress={() => setSlide(value => value - 1)}>
          <Text style={styles.buttonText}>Anterior</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.button, styles.primary]} onPress={() => setSlide(value => value + 1)}>
          <Text style={styles.primaryText}>Siguiente</Text>
        </TouchableOpacity>
      </View>
      : <View style={styles.actions}>
        <TouchableOpacity style={styles.button} disabled={working} onPress={shareWrapped}>
          <Text style={styles.buttonText}>{working ? 'Preparando…' : 'Compartir'}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.button, styles.primary]} disabled={working} onPress={downloadVideo}>
          <Text style={styles.primaryText}>{working ? 'Descargando…' : 'Descargar'}</Text>
        </TouchableOpacity>
      </View>}
    {videoBusy && <View style={styles.videoProgress} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: videoProgress }}>
      <Text style={styles.videoProgressText}>{t(`wrapped.video.progress.${videoProgressPhase}`)}</Text>
      <View style={styles.progressTrack}>
        <View style={[styles.progressFill, { width: `${videoProgress}%` }]} />
      </View>
      <Text style={styles.videoProgressText}>{videoProgress}%</Text>
    </View>}
    {!!error && <Text style={styles.error}>{error}</Text>}
  </View>;
}

const makeStyles = colors => StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8, backgroundColor: colors.bg0 },
  center: { flex: 1, padding: 28, justifyContent: 'center', alignItems: 'center', gap: 18, backgroundColor: colors.bg0 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  eyebrow: { color: '#9fe8bb', fontSize: 11, fontWeight: '900', letterSpacing: 1.5 },
  counter: { color: colors.textMuted, fontSize: 12, fontWeight: '800' },
  slideContent: { flex: 1, justifyContent: 'center', gap: 18, paddingVertical: 22 },
  flexContent: { flex: 1, paddingTop: 28, gap: 15 },
  title: { color: colors.text, fontSize: 34, lineHeight: 40, fontWeight: '900' },
  body: { color: colors.textMuted, fontSize: 18, lineHeight: 27 },
  number: { color: '#1ed760', fontSize: 76, fontWeight: '900' },
  ranking: { flex: 1 },
  rankingContent: { gap: 10, paddingBottom: 12 },
  songRow: { minHeight: 62, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 8, borderRadius: 12, backgroundColor: colors.bg2 },
  rank: { width: 30, color: '#1ed760', fontSize: 14, fontWeight: '900' },
  coverSmall: { width: 46, height: 46, borderRadius: 7, backgroundColor: colors.bg3 },
  coverFallback: { width: 46, height: 46, borderRadius: 7, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg3 },
  musicNote: { color: '#9fe8bb', fontSize: 22 },
  songTitle: { flex: 1, color: colors.text, fontSize: 14, fontWeight: '700' },
  playCount: { color: colors.textMuted, fontSize: 13, fontWeight: '800' },
  coverLarge: { width: 230, height: 230, maxWidth: '75%', alignSelf: 'center', borderRadius: 20, backgroundColor: colors.bg3 },
  finalProfile: { alignItems: 'center', gap: 12 },
  finalAvatar: { width: 68, height: 68, borderRadius: 34, alignItems: 'center', justifyContent: 'center', backgroundColor: '#1ed760' },
  finalAvatarText: { color: '#07130b', fontSize: 32, fontWeight: '900' },
  finalStats: { width: '100%', flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  finalStat: { minWidth: 110, flexGrow: 1, padding: 12, borderRadius: 12, backgroundColor: colors.bg2 },
  finalSong: { minWidth: 150, flexGrow: 2, justifyContent: 'center', gap: 3, padding: 12, borderRadius: 12, backgroundColor: colors.bg2 },
  finalStatValue: { color: '#1ed760', fontSize: 21, fontWeight: '900' },
  finalStatLabel: { color: colors.textMuted, fontSize: 10, fontWeight: '800' },
  finalSongTitle: { color: colors.text, fontSize: 14, fontWeight: '900' },
  genreRow: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  genreName: { flex: 1, color: colors.text, fontSize: 16, fontWeight: '700' },
  note: { color: colors.textMuted, fontSize: 11, marginVertical: 5 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 8 },
  button: { minHeight: 44, flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10, borderWidth: 1, borderColor: colors.border, borderRadius: 10, backgroundColor: colors.bg2 },
  primary: { borderColor: '#1ed760', backgroundColor: '#1ed760' },
  buttonText: { color: colors.text, fontWeight: '800', fontSize: 12, textAlign: 'center' },
  primaryText: { color: '#07130b', fontWeight: '900', fontSize: 12, textAlign: 'center' },
  disabled: { opacity: 0.4 },
  error: { color: '#ff8b8b', textAlign: 'center', paddingVertical: 6 },
  videoProgress: { gap: 8, marginTop: 10, paddingHorizontal: 8 },
  videoProgressText: { color: colors.textMuted, fontSize: 13, textAlign: 'center' },
  progressTrack: { height: 10, overflow: 'hidden', borderRadius: 5, backgroundColor: colors.bg3 },
  progressFill: { height: '100%', borderRadius: 5, backgroundColor: '#1ed760' },
});
