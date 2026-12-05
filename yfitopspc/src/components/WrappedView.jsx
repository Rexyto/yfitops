import React, { useEffect, useMemo, useState } from 'react';
import useMusicStore from '../store/MusicStore';
import {
  pcDownloadSharedWrappedVideo,
  pcDownloadWrappedVideo,
  pcFetchSharedWrappedVideoStatus,
  pcFetchWrapped,
  pcFetchWrappedRelease,
  pcFetchWrappedVideoStatus,
  pcShareWrapped,
  PUBLIC_WEB_URL,
  SERVER_URL,
} from '../api';
import { useT } from '../i18n';

const number = value => (Number(value) || 0).toLocaleString('es-ES');
const coverSource = value => {
  if (!value) return null;
  try {
    const url = new URL(value, SERVER_URL);
    return url.origin === new URL(SERVER_URL).origin ? url.href : null;
  } catch {
    return null;
  }
};

export default function WrappedView({ sharedToken = null, fullscreen = false }) {
  const { token } = useMusicStore(state => ({ token: state.token }));
  const t = useT();
  const year = new Date().getUTCFullYear();
  const [release, setRelease] = useState(null);
  const [wrapped, setWrapped] = useState(null);
  const [slide, setSlide] = useState(0);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [shareBusy, setShareBusy] = useState(false);
  const [videoBusy, setVideoBusy] = useState(false);
  const [videoProgress, setVideoProgress] = useState(1);
  const [videoProgressPhase, setVideoProgressPhase] = useState('collecting');
  const shellStyle = fullscreen ? { ...styles.shell, ...styles.fullscreen } : styles.shell;

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    (async () => {
      if (sharedToken) {
        const response = await fetch(`${SERVER_URL}/api/wrapped/shared/${encodeURIComponent(sharedToken)}`);
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'No se pudo abrir este Wrapped.');
        if (active) {
          setRelease({ available: true, released: true });
          setWrapped(data);
        }
        return;
      }
      const releaseData = await pcFetchWrappedRelease(token, year);
      if (active) setRelease(releaseData);
      if (!releaseData.available) return;
      const data = await pcFetchWrapped(token, year);
      if (active) setWrapped(data);
    })()
      .catch(reason => { if (active) setError(reason.message || 'No se pudo cargar Wrapped.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [token, year, sharedToken]);

  const slides = useMemo(() => {
    if (!wrapped) return [];
    const topSong = wrapped.mostPlayedSong || wrapped.songRanking?.[0];
    return [
      { eyebrow: `YFITOPS WRAPPED ${year}`, title: `Tu año, ${wrapped.username}`, body: 'Ocho momentos. Una banda sonora que solo podía ser tuya.' },
      { eyebrow: 'CADA CANCIÓN CUENTA', title: 'Tu ranking musical', body: wrapped.songRanking?.length
        ? wrapped.songRanking.map((song, index) => `${String(index + 1).padStart(2, '0')}  ${song.title} · ${number(song.playCount)} reproducciones`).join('\n')
        : 'Tu ranking empieza con la próxima canción.' },
      { eyebrow: 'UN MOMENTO ESPECIAL', title: 'Pero ha habido una…', body: 'canción que siempre te ha llamado la atención.' },
      { eyebrow: 'LA CANCIÓN DEL AÑO', title: topSong?.title || 'Tu próxima favorita', body: topSong ? `${number(topSong.playCount)} reproducciones` : 'Sigue escuchando y descubre cuál será.' },
      { eyebrow: 'TU AÑO SONÓ ASÍ', title: 'Tus géneros', body: wrapped.genres?.length ? wrapped.genres.slice(0, 5).map((genre, index) => `${index + 1}. ${genre.name} · ${number(genre.playCount)} reproducciones`).join('\n') : 'Todo un mundo de música por descubrir.' },
      { eyebrow: 'TODO ESE TIEMPO CONTIGO', title: `${number(wrapped.totalMinutes)} minutos`, body: 'de música escuchada este año.' },
      { eyebrow: 'Y ESO SIGNIFICA', title: `${number(wrapped.daysRounded)} días`, body: 'de música, redondeando.' },
      { eyebrow: 'YFITOPS WRAPPED', title: `Tu perfil, ${wrapped.username}`, body: 'Tus estadísticas finales de este año.' },
    ];
  }, [wrapped, year]);

  const share = async () => {
    setShareBusy(true);
    setError('');
    try {
      const shareUrl = sharedToken
        ? `${PUBLIC_WEB_URL}/share/wrapped/${sharedToken}`
        : (await pcShareWrapped(token, year)).shareUrl;
      await navigator.clipboard.writeText(shareUrl);
      window.alert('Enlace de Wrapped copiado.');
    } catch (reason) {
      setError(reason.message || 'No se pudo compartir Wrapped.');
    } finally {
      setShareBusy(false);
    }
  };

  const downloadVideo = async () => {
    const controller = new AbortController();
    let downloadStarted = false;
    setVideoBusy(true);
    setVideoProgress(1);
    setVideoProgressPhase('collecting');
    const updateProgress = async () => {
      try {
        const status = sharedToken
          ? await pcFetchSharedWrappedVideoStatus(sharedToken)
          : await pcFetchWrappedVideoStatus(token, year);
        if (downloadStarted || status.phase === 'idle') return;
        setVideoProgressPhase(status.phase === 'ready' ? 'downloading' : status.phase);
        setVideoProgress(value => Math.max(value, status.phase === 'ready' ? 90 : status.progress));
      } catch (reason) {
        console.warn('[WRAPPED] No se pudo consultar el progreso del vídeo:', reason);
      }
    };
    updateProgress();
    const progressTimer = window.setInterval(updateProgress, 1500);
    try {
      const onProgress = percent => {
        downloadStarted = true;
        setVideoProgressPhase('downloading');
        setVideoProgress(value => Math.max(value, percent == null ? 90 : 90 + Math.floor(percent * 0.1)));
      };
      const blob = sharedToken
        ? await pcDownloadSharedWrappedVideo(sharedToken, onProgress, controller.signal)
        : await pcDownloadWrappedVideo(token, year, onProgress, controller.signal);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `YFitops-Wrapped-${year}.mp4`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setVideoProgressPhase('ready');
      setVideoProgress(100);
    } catch (reason) {
      setError(reason.message || 'No se pudo descargar el vídeo.');
    } finally {
      window.clearInterval(progressTimer);
      setVideoBusy(false);
    }
  };

  if (loading) return <section style={shellStyle}><p>Cargando tu Wrapped…</p></section>;
  if (error && !release) return <section style={shellStyle}><h1>YFitops Wrapped</h1><p role="alert">{error}</p></section>;
  if (!release?.available || !wrapped) {
    return <section style={shellStyle}>
      <p style={styles.eyebrow}>YFITOPS WRAPPED {year}</p>
      <h1 style={styles.title}>{release?.cancelled ? 'Este Wrapped se ha cancelado' : release?.expired ? 'Este Wrapped ya ha terminado' : 'Tu año en música está en camino'}</h1>
      <p style={styles.body}>{release?.cancelled
        ? 'La publicación de Wrapped de este año se ha cancelado.'
        : release?.expired
        ? 'El periodo para ver este Wrapped terminó el 1 de enero siguiente.'
        : release?.releaseAt ? `Disponible el ${new Date(release.releaseAt).toLocaleString()}.` : 'La fecha de publicación todavía no se ha anunciado.'}</p>
      {error && <p role="alert">{error}</p>}
    </section>;
  }

  const current = slides[slide];
  const topSong = wrapped.mostPlayedSong || wrapped.songRanking?.[0];
  return <section style={shellStyle}>
    <div style={styles.topline}><span>YFITOPS WRAPPED {year}</span><span>{String(slide + 1).padStart(2, '0')} / 08</span></div>
    <p style={styles.eyebrow}>{current.eyebrow}</p>
    <h1 style={styles.title}>{current.title}</h1>
    {slide === 3 && coverSource(topSong?.coverUrl) && <img style={styles.featuredCover} src={coverSource(topSong?.coverUrl)} alt="" />}
    {slide === 7
      ? <div style={styles.finalProfile}>
        <div style={styles.finalAvatar}>{wrapped.username?.charAt(0)?.toUpperCase() || 'Y'}</div>
        <h2 style={styles.finalUsername}>{wrapped.username}</h2>
        <div style={styles.finalStats}>
          <article><strong>{number(wrapped.totalMinutes)}</strong><span>minutos escuchados</span></article>
          <article><strong>{number(wrapped.totalSongsPlayed)}</strong><span>reproducciones</span></article>
          <article><small>CANCIÓN TOP</small><strong title={topSong?.title}>{topSong?.title || 'Aún por descubrir'}</strong><span>{topSong?.artist || 'Sigue escuchando música'}</span></article>
        </div>
      </div>
      : slide === 1
      ? <div style={styles.ranking}>{wrapped.songRanking?.map((song, index) => <div style={styles.row} key={`${song.id}-${index}`}>
        <strong>{String(index + 1).padStart(2, '0')}</strong>
        {coverSource(song.coverUrl) ? <img style={styles.cover} src={coverSource(song.coverUrl)} alt="" /> : <span style={styles.coverFallback}>♫</span>}
        <span>{song.title}</span><b>{number(song.playCount)} reproducciones</b>
      </div>)}</div>
      : <pre style={styles.body}>{current.body}</pre>}
    {wrapped.estimated && <p style={styles.note}>Las reproducciones iniciales son una estimación del historial disponible al empezar el Wrapped.</p>}
    {slide < 7
      ? <div style={styles.actions}>
        <button type="button" style={styles.secondary} disabled={slide === 0} onClick={() => setSlide(value => value - 1)}>Anterior</button>
        <button type="button" style={styles.primary} onClick={() => setSlide(value => value + 1)}>Siguiente</button>
      </div>
      : <div style={styles.actions}>
        <button type="button" style={styles.secondary} disabled={shareBusy} onClick={share}>{shareBusy ? 'Preparando…' : 'Compartir'}</button>
        <button type="button" style={styles.primary} disabled={videoBusy} onClick={downloadVideo}>{videoBusy ? 'Descargando…' : 'Descargar'}</button>
      </div>}
    {videoBusy && <div role="status" aria-live="polite" style={styles.videoProgress}>
      <span>{t(`wrapped.video.progress.${videoProgressPhase}`)}</span>
      <div style={styles.progressTrack} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={videoProgress}>
        <span style={{ ...styles.progressFill, width: `${videoProgress}%` }} />
      </div>
      <span>{videoProgress}%</span>
    </div>}
    {error && <p role="alert">{error}</p>}
  </section>;
}

const styles = {
  shell: { minHeight: 450, maxWidth: 850, margin: '40px auto', padding: 'clamp(24px, 6vw, 56px)', border: '1px solid #29342f', borderRadius: 22, color: '#f5f5f5', background: 'radial-gradient(circle at 90% 5%, #193c2a 0, #15151c 38%, #101113 100%)', display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 16 },
  fullscreen: { width: '100%', height: '100%', minHeight: 0, maxWidth: 'none', margin: 0, padding: 'clamp(20px, 5vw, 64px)', border: 0, borderRadius: 0, background: 'radial-gradient(circle at 90% 5%, #193c2a 0, #15151c 38%, #101113 100%)' },
  topline: { display: 'flex', justifyContent: 'space-between', color: '#91dca8', fontWeight: 900, fontSize: 12, letterSpacing: 1.5 },
  eyebrow: { margin: '22px 0 0', color: '#9fe8bb', fontSize: 12, fontWeight: 900, letterSpacing: 2 },
  title: { margin: 0, fontSize: 'clamp(34px, 7vw, 62px)', lineHeight: 1.05, overflowWrap: 'anywhere' },
  featuredCover: { width: 220, height: 220, maxWidth: '75%', alignSelf: 'center', borderRadius: 18, objectFit: 'cover' },
  body: { margin: 0, whiteSpace: 'pre-wrap', overflowY: 'auto', maxHeight: 310, color: '#c5d2ca', font: 'inherit', fontSize: 19, lineHeight: 1.6 },
  ranking: { maxHeight: 310, overflowY: 'auto', display: 'grid', gap: 9, color: '#c5d2ca' },
  row: { display: 'grid', gridTemplateColumns: '38px 44px 1fr auto', alignItems: 'center', gap: 10, fontSize: 15 },
  cover: { width: 44, height: 44, borderRadius: 7, objectFit: 'cover' },
  coverFallback: { width: 44, height: 44, display: 'grid', placeItems: 'center', borderRadius: 7, background: '#26332b', color: '#9fe8bb' },
  finalProfile: { display: 'grid', justifyItems: 'center', gap: 16 },
  finalAvatar: { width: 68, height: 68, display: 'grid', placeItems: 'center', borderRadius: '50%', color: '#07130b', background: '#1ed760', fontSize: 32, fontWeight: 900 },
  finalUsername: { margin: 0, textAlign: 'center', fontSize: 28, fontWeight: 800, overflowWrap: 'anywhere' },
  finalStats: { width: '100%', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10 },
  finalStat: { padding: 12, borderRadius: 12, background: '#171d19' },
  finalSong: { gridColumn: '1 / -1', display: 'grid', gap: 4, padding: 12, borderRadius: 12, background: '#171d19' },
  finalStatValue: { color: '#1ed760', fontSize: 21, fontWeight: 900 },
  note: { margin: 0, color: '#a8b0aa', fontSize: 12 },
  actions: { display: 'flex', gap: 10, flexWrap: 'wrap' },
  primary: { border: 0, borderRadius: 10, padding: '12px 18px', background: '#1ed760', color: '#07130b', fontWeight: 900, cursor: 'pointer' },
  secondary: { border: '1px solid #3b4640', borderRadius: 10, padding: '11px 15px', background: '#202622', color: '#f5f5f5', fontWeight: 700, cursor: 'pointer' },
  videoProgress: { display: 'grid', gap: 8, maxWidth: 420, width: '100%', alignSelf: 'center', color: '#b5c3b9', textAlign: 'center', fontSize: 13 },
  progressTrack: { height: 10, overflow: 'hidden', borderRadius: 5, background: '#29342f' },
  progressFill: { display: 'block', height: '100%', borderRadius: 5, background: '#1ed760', transition: 'width 250ms ease' },
};
