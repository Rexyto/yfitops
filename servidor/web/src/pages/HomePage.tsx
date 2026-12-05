import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { capitalizeFirstCharacter } from '../utils/formatUsername';

interface HomePageProps {
  user: { username: string; role: 'superadmin' | 'user' };
}

const destinations = [
  { to: '/achievements', icon: '✳', label: 'Logros', detail: 'Descubre lo que has conseguido escuchando.' },
  { to: '/spotify', icon: '◉', label: 'Spotify', detail: 'Vincula tu cuenta e importa playlists.' },
  { to: '/version', icon: '↓', label: 'Aplicaciones', detail: 'Descarga YFitops para móvil o escritorio.' },
];

export default function HomePage({ user }: HomePageProps) {
  const [canCreate, setCanCreate] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/web/creators/status', { credentials: 'include' })
      .then(response => response.ok ? response.json() : null)
      .then(result => {
        if (active) setCanCreate(result?.enabled === true);
      })
      .catch(() => {
        if (active) setCanCreate(false);
      });
    return () => { active = false; };
  }, []);

  return (
    <div className="page home-page">
      <section className="home-hero">
        <div className="home-hero-copy">
          <span className="home-eyebrow">TU ESPACIO PERSONAL</span>
          <h1>Qué gusto verte,<br /><span>{capitalizeFirstCharacter(user.username)}</span></h1>
          <p>Tu música, tus descubrimientos y los logros que has conseguido, reunidos en un solo lugar.</p>
          {canCreate && (
            <Link className="home-primary-link" to="/creators" style={{ marginTop: '0.75rem' }}>
              YFitops Creators <span aria-hidden="true">→</span>
            </Link>
          )}
        </div>
        <div className="home-hero-art" aria-hidden="true">
          <div className="home-record">
            <div className="home-record-label">Y</div>
          </div>
          <span className="home-art-note home-art-note-one">♪</span>
          <span className="home-art-note home-art-note-two">♫</span>
        </div>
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
