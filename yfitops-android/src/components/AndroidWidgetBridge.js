import { useContext, useEffect, useRef } from 'react';
import { Linking, NativeModules, Platform } from 'react-native';
import { MusicContext } from '../context/MusicContext';
import { useT } from '../i18n';

export default function AndroidWidgetBridge({ online }) {
  const music = useContext(MusicContext);
  const musicRef = useRef(music);
  const updater = NativeModules.YfitopsUpdater;
  const t = useT();
  musicRef.current = music;

  useEffect(() => {
    if (Platform.OS !== 'android' || !updater?.updateWidget) return;
    updater.updateWidget(
      music?.currentSong?.title || '',
      music?.currentSong?.artist || '',
      music?.isPlaying === true,
      Boolean(music?.token),
      online,
      {
        signedOut: t('widget.signedOut'),
        signedOutHint: t('widget.signedOutHint'),
        offline: t('widget.offline'),
        offlineHint: t('widget.offlineHint'),
        nothingPlaying: t('widget.nothingPlaying'),
      },
    ).catch(error => console.error('No se pudo actualizar el widget de YFitops:', error));
  }, [music?.currentSong?.title, music?.currentSong?.artist, music?.isPlaying, music?.token, online, updater, t]);

  useEffect(() => {
    if (Platform.OS !== 'android') return undefined;
    const handleUrl = url => {
      if (typeof url !== 'string' || !url.startsWith('yfitops://widget/')) return;
      const action = url.slice('yfitops://widget/'.length).split(/[?#]/, 1)[0];
      const currentMusic = musicRef.current;
      if (action === 'previous') void currentMusic?.playPrevious?.();
      else if (action === 'next') void currentMusic?.playNext?.();
      else if (action === 'toggle') {
        if (currentMusic?.isPlaying) void currentMusic.pauseSong?.();
        else void currentMusic?.resumeSong?.();
      }
    };

    const subscription = Linking.addEventListener('url', event => handleUrl(event.url));
    Linking.getInitialURL()
      .then(handleUrl)
      .catch(error => console.error('No se pudo leer la acción del widget de YFitops:', error));
    return () => subscription.remove();
  }, []);

  useEffect(() => () => {
    if (Platform.OS === 'android' && updater?.updateWidget) {
      updater.updateWidget('', '', false, false, true)
        .catch(error => console.error('No se pudo limpiar el widget de YFitops:', error));
    }
  }, [updater]);

  return null;
}
