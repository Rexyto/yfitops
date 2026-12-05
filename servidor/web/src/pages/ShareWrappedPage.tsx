import type { CSSProperties } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';

type WrappedSong = { id: string; title: string; artist: string; coverUrl?: string | null; playCount: number };
type WrappedGenre = { name: string; playCount: number };
type WrappedSnapshot = {
  year: number;
  username: string;
  estimated: boolean;
  totalMinutes: number;
  daysRounded: number;
  songRanking: WrappedSong[];
  genres: WrappedGenre[];
  mostPlayedSong: WrappedSong | null;
};

const number = (value: number) => value.toLocaleString('es-ES');
function localCoverUrl(value: string | null | undefined) {
  if (!value) return null;
  try {
    const url = new URL(value, window.location.origin);
    return url.origin === window.location.origin ? url.href : null;
  } catch {
    return null;
  }
}

export default function ShareWrappedPage() {
  const { token = '' } = useParams();
  const [snapshot, setSnapshot] = useState<WrappedSnapshot | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [slide, setSlide] = useState(0);
  const [videoUrl, setVideoUrl] = useState('');
  const [videoError, setVideoError] = useState('');
  const [videoBusy, setVideoBusy] = useState(false);
  const [videoProgress, setVideoProgress] = useState(1);
  const [videoPhase, setVideoPhase] = useState('collecting');
  const videoController = useRef<AbortController | null>(null);
  const posterUrl = useMemo(() => `/api/wrapped/shared/${encodeURIComponent(token)}/poster.svg`, [token]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    fetch(`/api/wrapped/shared/${encodeURIComponent(token)}`, { cache: 'no-store' })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'No se pudo abrir este Wrapped.');
        return data as WrappedSnapshot;
      })
      .then(data => { if (active) setSnapshot(data); })
      .catch(reason => {
        if (active) setError(reason instanceof Error ? reason.message : 'El enlace no es válido.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [token]);

  useEffect(() => () => {
    videoController.current?.abort();
    if (videoUrl) URL.revokeObjectURL(videoUrl);
  }, [videoUrl]);

  if (loading) return <main style={styles.page}><p>Abriendo Wrapped…</p></main>;
  if (error || !snapshot) return <main style={styles.page}><article style={styles.card}><h1>Wrapped no disponible</h1><p>{error || 'Este enlace ya no está disponible.'}</p></article></main>;

  const topSong = snapshot.mostPlayedSong || snapshot.songRanking[0];
  const slides = [
    { eyebrow: `YFITOPS WRAPPED ${snapshot.year}`, title: `Tu año, ${snapshot.username}`, body: 'Ocho momentos. Una banda sonora que solo podía ser tuya.' },
    { eyebrow: 'CADA CANCIÓN CUENTA', title: 'Tu ranking musical', body: snapshot.songRanking.length
      ? <div style={styles.ranking}>{snapshot.songRanking.map((song, index) => <div style={styles.row} key={`${song.id}-${index}`}><strong>{String(index + 1).padStart(2, '0')}</strong>{localCoverUrl(song.coverUrl) ? <img style={styles.cover} src={localCoverUrl(song.coverUrl) || undefined} alt="" /> : <span style={styles.coverFallback}>♫</span>}<span>{song.title}</span><b>{number(song.playCount)}×</b></div>)}</div>
      : 'Tu ranking empieza con la próxima canción.' },
    { eyebrow: 'UN MOMENTO ESPECIAL', title: 'Pero ha habido una…', body: 'canción que siempre te ha llamado la atención.' },
    { eyebrow: 'LA CANCIÓN DEL AÑO', title: topSong?.title || 'Tu próxima favorita', body: topSong ? `${number(topSong.playCount)} reproducciones` : 'Sigue escuchando y descubre cuál será.' },
    { eyebrow: 'TU AÑO SONÓ ASÍ', title: 'Tus géneros', body: snapshot.genres.length ? <div style={styles.ranking}>{snapshot.genres.slice(0, 8).map((genre, index) => <div style={styles.row} key={genre.name}><strong>{String(index + 1).padStart(2, '0')}</strong><span>{genre.name}</span><b>{number(genre.playCount)}×</b></div>)}</div> : 'Todo un mundo de música por descubrir.' },
    { eyebrow: 'TODO ESE TIEMPO CONTIGO', title: `${number(snapshot.totalMinutes)} minutos`, body: 'de música escuchada este año.' },
    { eyebrow: 'Y ESO SIGNIFICA', title: `${number(snapshot.daysRounded)} días`, body: 'de música, redondeando.' },
    { eyebrow: 'GRACIAS POR ESCUCHAR', title: 'Esta historia es tuya', body: `Nos vemos en tu próximo Wrapped, ${snapshot.username}.` },
  ];
  const current = slides[slide];
  const shareUrl = window.location.href;

  const share = async () => {
    try {
      if (navigator.share) await navigator.share({ title: `YFitops Wrapped ${snapshot.year}`, url: shareUrl });
      else {
        await navigator.clipboard.writeText(shareUrl);
        window.alert('Enlace copiado.');
      }
    } catch (reason) {
      if (reason instanceof Error && reason.name !== 'AbortError') setError('No se pudo compartir el enlace.');
    }
  };

  const openVideo = async () => {
    const controller = new AbortController();
    videoController.current = controller;
    let downloadStarted = false;
    setVideoBusy(true);
    setVideoProgress(1);
    setVideoPhase('collecting');
    setVideoError('');
    const updateProgress = async () => {
      try {
        const response = await fetch(`/api/wrapped/shared/${encodeURIComponent(token)}/video/status`, {
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const status = await response.json() as { phase: string; progress: number };
        if (downloadStarted || status.phase === 'idle') return;
        setVideoPhase(status.phase === 'ready' ? 'downloading' : status.phase);
        setVideoProgress(value => Math.max(value, status.phase === 'ready' ? 90 : status.progress));
      } catch (reason) {
        if (!controller.signal.aborted) console.warn('[WRAPPED] No se pudo consultar el progreso del vídeo compartido:', reason);
      }
    };
    updateProgress();
    const progressTimer = window.setInterval(updateProgress, 1000);
    try {
      const response = await fetch(`/api/wrapped/shared/${encodeURIComponent(token)}/video`, {
        signal: controller.signal,
      });
      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || 'No se pudo generar el vídeo compartido.');
      }
      const total = Number(response.headers.get('content-length')) || 0;
      const reader = response.body?.getReader();
      const chunks: ArrayBuffer[] = [];
      if (reader) {
        let received = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(Uint8Array.from(value).buffer);
          received += value.byteLength;
          downloadStarted = true;
          setVideoPhase('downloading');
          setVideoProgress(value => Math.max(value, total > 0 ? 90 + Math.floor(received / total * 10) : 90));
        }
      } else {
        chunks.push(await response.arrayBuffer());
        setVideoPhase('downloading');
        setVideoProgress(100);
      }
      const url = URL.createObjectURL(new Blob(chunks, { type: 'video/mp4' }));
      if (videoUrl) URL.revokeObjectURL(videoUrl);
      setVideoUrl(url);
      setVideoPhase('ready');
      setVideoProgress(100);
    } catch (reason) {
      if (!controller.signal.aborted) {
        setVideoError(reason instanceof Error ? reason.message : 'No se pudo generar el vídeo compartido.');
      }
    } finally {
      window.clearInterval(progressTimer);
      if (videoController.current === controller) videoController.current = null;
      setVideoBusy(false);
    }
  };

  return (
    <main style={styles.page}>
      <article style={styles.card}>
        <div style={styles.counter}>0{slide + 1} <span>/ 08</span></div>
        <p style={styles.eyebrow}>{current.eyebrow}</p>
        <h1 style={styles.title}>{current.title}</h1>
        {slide === 3 && localCoverUrl(topSong?.coverUrl) && <img style={styles.featuredCover} src={localCoverUrl(topSong?.coverUrl) || undefined} alt="" />}
        <div style={styles.body}>{current.body}</div>
        {videoUrl && <video src={videoUrl} controls autoPlay playsInline style={styles.video} />}
        {snapshot.estimated && <p style={styles.note}>Las cifras de reproducciones son una estimación basada en el historial disponible al inicio del Wrapped.</p>}
        <div style={styles.controls}>
          <button type="button" style={styles.secondary} disabled={slide === 0} onClick={() => setSlide(value => value - 1)}>Anterior</button>
          <button type="button" style={styles.primary} onClick={() => setSlide(value => (value + 1) % slides.length)}>{slide === slides.length - 1 ? 'Ver otra vez' : 'Siguiente'}</button>
        </div>
        <div style={styles.actions}>
          <button type="button" style={styles.secondary} onClick={share}>Compartir enlace</button>
          <a style={styles.secondary} href={posterUrl}>Descargar tarjeta</a>
          <button type="button" style={styles.secondary} disabled={videoBusy || !!videoUrl} onClick={openVideo}>
            {videoBusy ? 'Generando vídeo…' : videoUrl ? 'Vídeo listo' : 'Ver Wrapped con música'}
          </button>
        </div>
        {videoBusy && <div role="status" aria-live="polite" style={styles.videoProgress}>
          <span>{({
            collecting: 'Recopilando tus canciones y portadas…',
            rendering: 'Montando las escenas de tu Wrapped…',
            finalizing: 'Sincronizando la música y terminando el vídeo…',
            downloading: 'Descargando el vídeo generado…',
            ready: 'Vídeo listo.',
          } as Record<string, string>)[videoPhase] || 'Preparando tu Wrapped…'}</span>
          <div style={styles.progressTrack} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={videoProgress}>
            <span style={{ ...styles.progressFill, width: `${videoProgress}%` }} />
          </div>
          <span>{videoProgress}%</span>
        </div>}
        {videoError && <p role="alert" style={styles.note}>{videoError}</p>}
        {error && <p role="alert" style={styles.note}>{error}</p>}
      </article>
    </main>
  );
}

const styles: Record<string, CSSProperties> = {
  page: { minHeight: '65vh', display: 'grid', placeItems: 'center', padding: 24, color: '#f5f5f5', background: '#0a0a0a' },
  card: { width: 'min(100%, 680px)', minHeight: 560, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 16, padding: 36, borderRadius: 22, border: '1px solid #29342f', background: 'radial-gradient(circle at 90% 5%, #193c2a 0, #15151c 38%, #101113 100%)' },
  counter: { alignSelf: 'flex-end', color: '#1ed760', fontWeight: 900, fontSize: 14 },
  eyebrow: { margin: '22px 0 0', color: '#9fe8bb', fontSize: 12, fontWeight: 900, letterSpacing: 2 },
  title: { margin: 0, fontSize: 'clamp(34px, 7vw, 60px)', lineHeight: 1.05, overflowWrap: 'anywhere' },
  featuredCover: { width: 220, height: 220, maxWidth: '75%', alignSelf: 'center', borderRadius: 18, objectFit: 'cover' },
  body: { color: '#c5d2ca', fontSize: 20, lineHeight: 1.55, whiteSpace: 'pre-wrap' },
  video: { width: '100%', maxHeight: '55vh', background: '#050706', borderRadius: 12 },
  videoProgress: { display: 'grid', gap: 8, maxWidth: 420, width: '100%', alignSelf: 'center', color: '#b5c3b9', textAlign: 'center', fontSize: 13 },
  progressTrack: { height: 10, overflow: 'hidden', borderRadius: 5, background: '#29342f' },
  progressFill: { display: 'block', height: '100%', borderRadius: 5, background: '#1ed760', transition: 'width 250ms ease' },
  ranking: { maxHeight: 310, overflowY: 'auto', display: 'grid', gap: 9, paddingRight: 8 },
  row: { display: 'grid', gridTemplateColumns: '38px 44px 1fr auto', alignItems: 'center', gap: 12, fontSize: 16 },
  cover: { width: 44, height: 44, borderRadius: 7, objectFit: 'cover' },
  coverFallback: { width: 44, height: 44, display: 'grid', placeItems: 'center', borderRadius: 7, background: '#26332b', color: '#9fe8bb' },
  note: { margin: 0, color: '#a8b0aa', fontSize: 12 },
  controls: { display: 'flex', justifyContent: 'space-between', gap: 10, marginTop: 'auto' },
  actions: { display: 'flex', gap: 10 },
  primary: { border: 0, borderRadius: 10, padding: '12px 18px', background: '#1ed760', color: '#07130b', fontWeight: 900, cursor: 'pointer' },
  secondary: { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', border: '1px solid #3b4640', borderRadius: 10, padding: '11px 15px', background: '#202622', color: '#f5f5f5', fontWeight: 700, textDecoration: 'none', cursor: 'pointer' },
};
