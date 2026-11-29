import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { capitalizeFirstCharacter } from '../utils/formatUsername';

interface HomePageProps {
  user: { username: string; role: 'superadmin' | 'user' };
}

interface PersonalStats {
  totalHours: number;
  totalSongsPlayed: number;
  currentStreak: number;
  mostPlayedArtist: { name: string; playCount: number } | null;
  mostPlayedGenre: { name: string; playCount: number } | null;
}

const destinations = [
  { to: '/stats', icon: '↗', label: 'Mis estadísticas', detail: 'Tu actividad, tus artistas y géneros favoritos.' },
  { to: '/achievements', icon: '✳', label: 'Logros', detail: 'Descubre lo que has conseguido escuchando.' },
  { to: '/spotify', icon: '◉', label: 'Spotify', detail: 'Vincula tu cuenta e importa playlists.' },
  { to: '/version', icon: '↓', label: 'Aplicaciones', detail: 'Descarga YFitops para móvil o escritorio.' },
];

export default function HomePage({ user }: HomePageProps) {
  const [stats, setStats] = useState<PersonalStats | null>(null);
  const [statsError, setStatsError] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/web/stats/me', { credentials: 'include' })
      .then(response => {
        if (!response.ok) throw new Error('No se pudieron cargar tus estadísticas');
        return response.json();
      })
      .then(data => {
        if (active) setStats(data);
      })
      .catch(() => {
        if (active) setStatsError(true);
      });
    return () => { active = false; };
  }, []);

  return (
    <div className="page home-page">
      <section className="home-hero">
        <div className="home-hero-copy">
          <span className="home-eyebrow">TU ESPACIO PERSONAL</span>
          <h1>Qué gusto verte,<br /><span>{capitalizeFirstCharacter(user.username)}</span></h1>
          <p>Tu música, tus descubrimientos y todo lo que has escuchado, reunido en un solo lugar.</p>
          <Link className="home-primary-link" to="/stats">
            Ver mis estadísticas <span aria-hidden="true">→</span>
          </Link>
        </div>
        <div className="home-hero-art" aria-hidden="true">
          <div className="home-record">
            <div className="home-record-label">Y</div>
          </div>
          <span className="home-art-note home-art-note-one">♪</span>
          <span className="home-art-note home-art-note-two">♫</span>
        </div>
      </section>

      <section className="home-overview" aria-label="Resumen de escucha">
        <article className="home-overview-card">
          <span>Tiempo de escucha</span>
          <strong>{stats ? `${stats.totalHours.toLocaleString('es')} h` : '—'}</strong>
          <small>En toda tu cuenta</small>
        </article>
        <article className="home-overview-card">
          <span>Canciones reproducidas</span>
          <strong>{stats ? stats.totalSongsPlayed.toLocaleString('es') : '—'}</strong>
          <small>Desde que empezaste</small>
        </article>
        <article className="home-overview-card">
          <span>Racha actual</span>
          <strong>{stats ? `${stats.currentStreak} días` : '—'}</strong>
          <small>Escuchando música</small>
        </article>
      </section>
      {statsError && <p className="home-stats-note" role="status">No se pudo actualizar el resumen. Puedes volver a intentarlo en Mis estadísticas.</p>}

      <section className="home-discoveries" aria-label="Tus descubrimientos">
        <div>
          <span className="home-section-kicker">TU HISTORIAL</span>
          <h2>Lo que más te acompaña</h2>
        </div>
        <div className="home-discovery-grid">
          <article>
            <span className="home-discovery-icon" aria-hidden="true">✦</span>
            <div>
              <small>ARTISTA MÁS ESCUCHADO</small>
              <strong>{stats?.mostPlayedArtist?.name || 'Aún por descubrir'}</strong>
            </div>
            <span className="home-discovery-count">{stats?.mostPlayedArtist?.playCount ?? 0}</span>
          </article>
          <article>
            <span className="home-discovery-icon home-discovery-icon-warm" aria-hidden="true">◈</span>
            <div>
              <small>GÉNERO MÁS ESCUCHADO</small>
              <strong>{stats?.mostPlayedGenre?.name || 'Aún por descubrir'}</strong>
            </div>
            <span className="home-discovery-count">{stats?.mostPlayedGenre?.playCount ?? 0}</span>
          </article>
        </div>
        <Link className="home-text-link" to="/stats">Explorar todas mis estadísticas <span aria-hidden="true">→</span></Link>
      </section>

      <section className="home-shortcuts">
        <div className="home-shortcuts-heading">
          <div>
            <span className="home-section-kicker">A TU MANERA</span>
            <h2>Accesos rápidos</h2>
          </div>
          <span className="home-account-role">{user.role === 'superadmin' ? 'Cuenta administradora' : 'Tu cuenta YFitops'}</span>
        </div>
        <div className="home-destinations">
          {destinations.map(destination => (
            <Link to={destination.to} key={destination.to}>
              <span className="home-destination-icon" aria-hidden="true">{destination.icon}</span>
              <span className="home-destination-copy">
                <strong>{destination.label}</strong>
                <small>{destination.detail}</small>
              </span>
              <span className="home-destination-arrow" aria-hidden="true">↗</span>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
