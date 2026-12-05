import type { CSSProperties } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';

interface SharedSong {
  id: string;
  title: string;
  artist: string;
  album?: string;
  duration?: number;
  url: string;
  coverUrl?: string | null;
}

export default function ShareSongPage() {
  const { token } = useParams();
  const [song, setSong] = useState<SharedSong | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    fetch(`/api/songs/shared/${encodeURIComponent(token || '')}`)
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'No se pudo abrir la canción compartida.');
        return data as SharedSong;
      })
      .then(data => {
        if (active) setSong(data);
      })
      .catch(reason => {
        if (active) setError(reason instanceof Error ? reason.message : 'Enlace de canción no válido.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [token]);

  const audioUrl = useMemo(() => {
    if (!song?.url) return null;
    try {
      const url = new URL(song.url, window.location.origin);
      return url.origin === window.location.origin ? url.href : null;
    } catch {
      return null;
    }
  }, [song]);

  const coverUrl = useMemo(() => {
    if (!song?.coverUrl) return null;
    try {
      const url = new URL(song.coverUrl, window.location.origin);
      return url.origin === window.location.origin ? url.href : null;
    } catch {
      return null;
    }
  }, [song]);

  if (loading) return <main style={styles.page}><p>Abriendo canción…</p></main>;
  if (error || !song || !audioUrl) {
    return <main style={styles.page}><h1>Enlace no disponible</h1><p>{error || 'La canción pública ya no está disponible.'}</p></main>;
  }

  const appLink = `yfitops://song/${encodeURIComponent(token || '')}`;

  return (
    <main style={styles.page}>
      <article style={styles.card}>
        {coverUrl && <img src={coverUrl} alt="" style={styles.cover} />}
        <p style={styles.brand}>YFITOPS · CANCIÓN COMPARTIDA</p>
        <h1 style={styles.title}>{song.title}</h1>
        <p style={styles.artist}>{song.artist}{song.album ? ` · ${song.album}` : ''}</p>
        <audio controls preload="none" src={audioUrl} style={styles.audio}>
          Tu navegador no permite reproducir este audio.
        </audio>
        <a href={appLink} style={styles.button}>Abrir en YFitops para guardar en Favoritos</a>
        <p style={styles.note}>Este enlace solo muestra canciones disponibles en la biblioteca global.</p>
      </article>
    </main>
  );
}

const styles: Record<string, CSSProperties> = {
  page: {
    minHeight: '65vh', display: 'grid', placeItems: 'center', padding: 24,
    color: '#f5f5f5', background: '#0a0a0a',
  },
  card: {
    width: 'min(100%, 520px)', display: 'flex', flexDirection: 'column',
    alignItems: 'center', gap: 12, padding: 28, borderRadius: 18,
    border: '1px solid #292929', background: '#151515', textAlign: 'center',
  },
  cover: { width: 180, height: 180, borderRadius: 12, objectFit: 'cover' },
  brand: { margin: '8px 0 0', color: '#1ed760', fontSize: 11, fontWeight: 800, letterSpacing: 1.5 },
  title: { margin: 0, fontSize: 28, lineHeight: 1.2 },
  artist: { margin: 0, color: '#b5b5b5' },
  audio: { width: '100%', margin: '12px 0' },
  button: {
    display: 'inline-flex', justifyContent: 'center', padding: '12px 16px',
    borderRadius: 9, background: '#1ed760', color: '#07130b',
    fontWeight: 800, textDecoration: 'none',
  },
  note: { margin: 0, color: '#858585', fontSize: 12 },
};
