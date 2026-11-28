import React, { useContext } from 'react';
import { Image, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Icon from '../components/Icon';
import { MusicContext } from '../context/MusicContext';
import { useTheme } from '../theme';
import { useT } from '../i18n';
import { resolveMediaUrl } from '../utils/mediaUrl';

export default function RadioScreen() {
  const { currentSong, isPlaying, isRadioActive, radioLoading, radioError, startRadio, stopRadio, SERVER_URL } = useContext(MusicContext);
  const { colors } = useTheme();
  const t = useT();
  const styles = makeStyles(colors);
  const cover = currentSong?.coverUrl ? resolveMediaUrl(SERVER_URL, currentSong.coverUrl) : null;

  const toggleRadio = () => {
    if (isRadioActive) stopRadio();
    else startRadio().catch(error => console.error('Could not start Radio:', error));
  };

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <View style={styles.hero}>
        <View style={styles.disc}><Text style={styles.discSymbol}>♫</Text></View>
        <Text style={styles.eyebrow}>{t('radio.eyebrow')}</Text>
        <Text style={styles.title}>{t('radio.title')}</Text>
        <Text style={styles.subtitle}>{t('radio.subtitle')}</Text>
        <TouchableOpacity style={[styles.button, isRadioActive && styles.stopButton]} onPress={toggleRadio} accessibilityRole="button" accessibilityState={{ selected: isRadioActive }}>
          <Icon name={isRadioActive ? 'stop' : 'play'} size={17} color={isRadioActive ? colors.text : colors.bg0} />
          <Text style={[styles.buttonText, isRadioActive && styles.stopText]}>{isRadioActive ? t('radio.stop') : t('radio.start')}</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.track}>
        <View style={styles.cover}>
          {cover ? <Image source={{ uri: cover }} style={styles.coverImage} /> : <Text style={styles.coverSymbol}>♫</Text>}
        </View>
        <View style={styles.trackInfo}>
          <Text style={styles.live}>{isRadioActive ? t('radio.live') : t('radio.ready')}</Text>
          <Text style={styles.trackTitle} numberOfLines={1}>{currentSong?.title || t('radio.noTrack')}</Text>
          {currentSong?.artist ? <Text style={styles.artist} numberOfLines={1}>{currentSong.artist}</Text> : null}
          {radioLoading ? <Text style={styles.artist}>{t('radio.loading')}</Text> : null}
          {isRadioActive && isPlaying ? <Text style={styles.playing}>{t('radio.playing')} · ● ● ●</Text> : null}
          {radioError ? <Text style={styles.error} accessibilityRole="alert">{radioError}</Text> : null}
        </View>
      </View>
      <Text style={styles.footnote}>{t('radio.footnote')}</Text>
    </ScrollView>
  );
}

function makeStyles(c) {
  return StyleSheet.create({
    page: { padding: 20, paddingBottom: 36 },
    hero: { alignItems: 'center', padding: 24, borderRadius: 28, backgroundColor: c.bg2, borderWidth: 1, borderColor: c.border },
    disc: { width: 124, height: 124, borderRadius: 62, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: `${c.accent}88`, backgroundColor: c.bg0, marginBottom: 22 },
    discSymbol: { color: c.accent, fontSize: 64, fontWeight: '700' },
    eyebrow: { color: c.accent, fontSize: 11, fontWeight: '800', letterSpacing: 2.2 },
    title: { color: c.text, fontSize: 38, fontWeight: '900', marginTop: 6 },
    subtitle: { color: c.textMuted, fontSize: 15, lineHeight: 22, textAlign: 'center', marginTop: 10, marginBottom: 22 },
    button: { minWidth: 190, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 14, paddingHorizontal: 22, borderRadius: 28, backgroundColor: c.accent },
    stopButton: { backgroundColor: c.bg4, borderWidth: 1, borderColor: `${c.accent}70` },
    buttonText: { color: c.bg0, fontSize: 16, fontWeight: '800' },
    stopText: { color: c.text },
    track: { flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 18, padding: 14, borderRadius: 18, backgroundColor: c.bg1, borderWidth: 1, borderColor: c.border },
    cover: { width: 66, height: 66, borderRadius: 12, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: c.bg3 },
    coverImage: { width: '100%', height: '100%' },
    coverSymbol: { color: c.accent, fontSize: 34 },
    trackInfo: { flex: 1, gap: 4 },
    live: { color: c.accent, fontSize: 10, fontWeight: '800', letterSpacing: 1.4 },
    trackTitle: { color: c.text, fontSize: 15, fontWeight: '800' },
    artist: { color: c.textMuted, fontSize: 12 },
    playing: { color: c.accent, fontSize: 12, fontWeight: '700' },
    error: { color: c.danger || '#ff7777', fontSize: 12 },
    footnote: { color: c.textMuted, fontSize: 11, lineHeight: 16, marginTop: 14, marginHorizontal: 2 },
  });
}
