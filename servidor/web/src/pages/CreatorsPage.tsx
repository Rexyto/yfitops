import { FormEvent, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

interface CreatorSong {
  id: string;
  title: string;
  artist: string;
  genre: string;
  duration: number;
  url: string;
  coverUrl: string | null;
  uploadDate: string;
}

function formatDuration(seconds: number) {
  const duration = Math.max(0, Math.floor(Number(seconds) || 0));
  return `${Math.floor(duration / 60)}:${String(duration % 60).padStart(2, '0')}`;
}

export default function CreatorsPage() {
  const formRef = useRef<HTMLFormElement>(null);
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [contactEmail, setContactEmail] = useState<string | null>(null);
  const [contactLoading, setContactLoading] = useState(true);
  const [contactError, setContactError] = useState(false);
  const [songs, setSongs] = useState<CreatorSong[]>([]);
  const [title, setTitle] = useState('');
  const [artists, setArtists] = useState('');
  const [genre, setGenre] = useState('');
  const [audio, setAudio] = useState<File | null>(null);
  const [cover, setCover] = useState<File | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const statusResponse = await fetch('/web/creators/status', { credentials: 'include' });
        if (!statusResponse.ok) throw new Error('No se pudo validar tu permiso de creador');
        const status = await statusResponse.json();
        if (!active) return;
        setEnabled(status.enabled === true);
        if (!status.enabled) return;

        const response = await fetch('/web/creators', { credentials: 'include' });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'No se pudieron cargar tus canciones');
        if (active) setSongs(data);
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : 'No se pudo cargar YFitops Creators');
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (enabled !== false) return;
    let active = true;

    fetch('/web/public-config', { cache: 'no-store' })
      .then(response => response.ok ? response.json() : Promise.reject(new Error('No se pudo cargar el contacto')))
      .then(data => {
        if (typeof data.contactEmail !== 'string' || !data.contactEmail.trim()) {
          throw new Error('No hay un contacto configurado');
        }
        if (active) setContactEmail(data.contactEmail.trim());
      })
      .catch(() => {
        if (active) setContactError(true);
      })
      .finally(() => {
        if (active) setContactLoading(false);
      });

    return () => { active = false; };
  }, [enabled]);

  const handleUpload = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setNotice('');
    if (!audio) {
      setError('Selecciona un archivo de audio');
      return;
    }
    if (audio.size > 100 * 1024 * 1024) {
      setError('El audio no puede superar los 100 MB');
      return;
    }
    if (cover && cover.size > 8 * 1024 * 1024) {
      setError('La portada no puede superar los 8 MB');
      return;
    }

    const formData = new FormData();
    formData.append('title', title);
    formData.append('artists', artists);
    formData.append('genre', genre);
    formData.append('audio', audio);
    if (cover) formData.append('cover', cover);
    setSubmitting(true);
    try {
      const response = await fetch('/web/creators', {
        method: 'POST',
        credentials: 'include',
        body: formData,
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'No se pudo subir la canción');
      setSongs(previous => [data, ...previous]);
      setTitle('');
      setArtists('');
      setGenre('');
      setAudio(null);
      setCover(null);
      formRef.current?.reset();
      setNotice('La canción se añadió a la biblioteca global y a tus subidas.');
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : 'No se pudo subir la canción');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <div className="loading"><div className="spinner" />Cargando YFitops Creators...</div>;

  if (enabled === false) {
    const contactUrl = contactEmail
      ? `mailto:${contactEmail}?subject=${encodeURIComponent('Solicitud de acceso a YFitops Creators')}`
      : null;

    return (
      <div className="page">
        <div className="page-header">
          <div className="page-title">YFitops Creators</div>
          <p className="page-subtitle">Tu cuenta no tiene permiso para subir canciones.</p>
        </div>
        <section className="card" style={{ maxWidth: 640, marginBottom: '1.5rem' }}>
          <h2 className="card-title">¿Quieres solicitar acceso?</h2>
          <p className="page-subtitle" style={{ margin: '0.75rem 0 1rem' }}>
            Contacta con un administrador para que revise tu solicitud.
          </p>
          {contactLoading ? (
            <p className="page-subtitle" role="status">Cargando contacto...</p>
          ) : contactUrl && contactEmail ? (
            <>
              <p style={{ marginBottom: '1rem' }}>
                Correo de contacto: <a href={contactUrl}>{contactEmail}</a>
              </p>
              <a className="btn btn-primary" href={contactUrl}>Contactar con el administrador</a>
            </>
          ) : (
            <p className="page-subtitle" role="status">
              {contactError
                ? 'No se pudo cargar el contacto configurado. Inténtalo de nuevo más tarde.'
                : 'No hay un contacto configurado para esta instalación.'}
            </p>
          )}
        </section>
        <Link className="home-text-link" to="/home">Volver al inicio <span aria-hidden="true">→</span></Link>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="page-header">
        <div className="page-title">YFitops Creators</div>
        <div className="page-subtitle">Sube tu música a la biblioteca global y consulta tus propias subidas.</div>
      </div>

      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {notice && <div className="alert" role="status">{notice}</div>}

      <section className="card" style={{ marginBottom: '1.5rem' }}>
        <h2 className="card-title">Subir una canción</h2>
        <form ref={formRef} onSubmit={handleUpload} style={{ display: 'grid', gap: '1rem', marginTop: '1rem' }}>
          <label>
            <span className="page-subtitle">Título</span>
            <input className="input" required maxLength={500} value={title} onChange={event => setTitle(event.target.value)} />
          </label>
          <label>
            <span className="page-subtitle">Artistas (separados por comas)</span>
            <input className="input" required maxLength={2000} value={artists} onChange={event => setArtists(event.target.value)} placeholder="Artista principal, artista invitado" />
          </label>
          <label>
            <span className="page-subtitle">Género</span>
            <input className="input" required maxLength={255} value={genre} onChange={event => setGenre(event.target.value)} />
          </label>
          <label>
            <span className="page-subtitle">Archivo de audio (MP3, M4A, WAV, FLAC u OGG; máximo 100 MB)</span>
            <input className="input" type="file" accept=".mp3,.m4a,.wav,.flac,.ogg,audio/*" required onChange={event => setAudio(event.target.files?.[0] || null)} />
          </label>
          <label>
            <span className="page-subtitle">Portada opcional (PNG, JPG o WebP; máximo 8 MB)</span>
            <input className="input" type="file" accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp" onChange={event => setCover(event.target.files?.[0] || null)} />
          </label>
          <button className="btn btn-primary" type="submit" disabled={submitting}>
            {submitting ? 'Subiendo y procesando...' : 'Subir canción'}
          </button>
        </form>
      </section>

      <section>
        <div className="page-header">
          <h2 className="card-title">Mis canciones</h2>
          <p className="page-subtitle">{songs.length} {songs.length === 1 ? 'canción subida' : 'canciones subidas'}</p>
        </div>
        {songs.length === 0 ? (
          <div className="empty">Todavía no has subido canciones.</div>
        ) : (
          <div style={{ display: 'grid', gap: '0.75rem' }}>
            {songs.map(song => (
              <article className="card" key={song.id} style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
                {song.coverUrl ? (
                  <img src={song.coverUrl} alt="" style={{ width: 64, height: 64, objectFit: 'cover', borderRadius: 8 }} />
                ) : (
                  <div aria-hidden="true" style={{ width: 64, height: 64, borderRadius: 8, display: 'grid', placeItems: 'center', background: 'var(--bg-3)', color: 'var(--accent)', fontSize: 24 }}>♫</div>
                )}
                <div style={{ flex: '1 1 220px', minWidth: 0 }}>
                  <strong>{song.title}</strong>
                  <div className="page-subtitle">{song.artist} · {song.genre} · {formatDuration(song.duration)}</div>
                  <audio controls preload="none" src={song.url} style={{ width: 'min(100%, 360px)', marginTop: '0.5rem' }}>
                    Tu navegador no puede reproducir este archivo.
                  </audio>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
