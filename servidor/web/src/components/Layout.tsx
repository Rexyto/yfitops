import { Link, useLocation, useNavigate, Outlet } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { capitalizeFirstCharacter } from '../utils/formatUsername';

interface User {
  username: string;
  role: 'superadmin' | 'user';
  avatarUrl?: string | null;
}

const HomeIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>
    <polyline points="9 22 9 12 15 12 15 22"/>
  </svg>
);

const UsersIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/>
    <circle cx="9" cy="7" r="4"/>
    <path d="M23 21v-2a4 4 0 0 0-3-3.87"/>
    <path d="M16 3.13a4 4 0 0 1 0 7.75"/>
  </svg>
);

const VersionIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <path d="M12 2v20m-7-5h14M5 9h14M9 14h6"/>
  </svg>
);

const ApiIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d="M7 8h10M7 12h4M7 16h6" />
  </svg>
);

const CreditsIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21l7.8-7.8 1-1a5.5 5.5 0 0 0 0-7.8z" />
  </svg>
);

const SpotifyIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm4.59 14.42a.75.75 0 0 1-1.03.24c-2.8-1.72-6.32-2.1-10.47-1.15a.75.75 0 1 1-.34-1.46c4.54-1.04 8.44-.59 11.6 1.34.35.22.46.68.24 1.03Zm1.47-3.27a.94.94 0 0 1-1.29.31c-3.2-1.97-8.08-2.54-11.87-1.39a.94.94 0 1 1-.55-1.8c4.33-1.32 9.7-.68 13.4 1.6.44.27.58.84.31 1.28Zm.13-3.4c-3.84-2.28-10.17-2.49-13.84-1.37a1.13 1.13 0 1 1-.66-2.16c4.21-1.28 11.2-1.03 15.62 1.59a1.13 1.13 0 0 1-1.12 1.94Z"/>
  </svg>
);

const CreatorsIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 3v18M3 12h18" />
    <circle cx="12" cy="12" r="9" />
  </svg>
);

const LogoutIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4m7 14l5-5-5-5m5 5H9"/>
  </svg>
);

const MenuIcon = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <line x1="3" y1="12" x2="21" y2="12"/>
    <line x1="3" y1="6" x2="21" y2="6"/>
    <line x1="3" y1="18" x2="21" y2="18"/>
  </svg>
);

export default function Layout({
  user,
  onLogout
}: {
  user: User;
  onLogout: () => void;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState(user.avatarUrl ?? null);
  const [canCreate, setCanCreate] = useState(false);

  useEffect(() => {
    setAvatarUrl(user.avatarUrl ?? null);
    if (user.avatarUrl !== undefined) return;

    let active = true;
    fetch('/web/me', { credentials: 'include' })
      .then(response => response.ok ? response.json() : Promise.reject(new Error('No se pudo cargar el perfil')))
      .then(profile => {
        if (active) setAvatarUrl(typeof profile.avatarUrl === 'string' ? profile.avatarUrl : null);
      })
      .catch(error => {
        if (active) console.error('[WEB] No se pudo cargar la foto de perfil:', error);
      });
    return () => { active = false; };
  }, [user.username, user.avatarUrl]);

  useEffect(() => {
    let active = true;
    fetch('/web/creators/status', { credentials: 'include' })
      .then(response => response.ok ? response.json() : null)
      .then(status => {
        if (active) setCanCreate(status?.enabled === true);
      })
      .catch(error => {
        if (active) console.error('[WEB] No se pudo consultar el permiso de Creators:', error);
      });
    return () => { active = false; };
  }, [user.username]);

  const nav = [
    { path: '/home', label: 'Inicio', icon: HomeIcon },
    { path: '/spotify', label: 'Vincular Spotify', icon: SpotifyIcon },
    ...(canCreate ? [{ path: '/creators', label: 'YFitops Creators', icon: CreatorsIcon }] : []),
    { path: '/version', label: 'Descargas', icon: VersionIcon },
    { path: '/credits', label: 'Créditos', icon: CreditsIcon }
  ];

  return (
    <div className="layout">
      {/* OVERLAY PARA MÓVIL */}
      {sidebarOpen && <div className="sidebar-overlay" onClick={() => setSidebarOpen(false)} />}

      {/* SIDEBAR */}
      <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`}>
        <div className="sidebar-header">
          <Link to="/" className="sidebar-logo" onClick={() => setSidebarOpen(false)}>
            <img src="/logo.png" alt="YFitops Logo" style={{ height: '28px', width: 'auto', marginRight: '8px' }} />
            YFitops
          </Link>
        </div>

        <nav className="sidebar-nav">
          {nav.map(item => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.path}
                  to={item.path}
                  className={`nav-btn ${location.pathname === item.path ? 'active' : ''}`}
                  style={{ textDecoration: 'none' }}
                  onClick={() => setSidebarOpen(false)}
                >
                  <Icon />
                  {item.label}
                </Link>
              );
          })}

          <div className="sidebar-account">
            {avatarUrl ? (
              <img className="sidebar-account-avatar" src={avatarUrl} alt={`Foto de perfil de ${capitalizeFirstCharacter(user.username)}`} />
            ) : (
              <span className="sidebar-account-avatar" aria-hidden="true">{Array.from(user.username)[0] || ''}</span>
            )}
            <span className="sidebar-account-copy">
              <strong>{capitalizeFirstCharacter(user.username)}</strong>
              <small>{user.role === 'superadmin' ? 'Administrador' : 'Cuenta personal'}</small>
            </span>
          </div>
          <button
            className="nav-btn logout"
            onClick={() => {
              onLogout();
              navigate('/login');
              setSidebarOpen(false);
            }}
            style={{ textDecoration: 'none' }}
          >
            <LogoutIcon />
            Salir
          </button>
        </nav>
      </aside>

      {/* CONTENIDO */}
      <main className="main">
        {/* HEADER MÓVIL */}
        <header className="mobile-header">
          <button className="menu-btn" onClick={() => setSidebarOpen(true)}>
            <MenuIcon />
          </button>
          <div className="mobile-title">YFitops</div>
        </header>

        {/* 👇 ESTO ES CLAVE */}
        <Outlet />
        <footer className="public-footer layout-footer">
          <div className="public-footer-links">
            <Link to="/">YFitops</Link>
            <Link to="/privacy">Política de Privacidad</Link>
            <Link to="/terms">Términos de Uso</Link>
          </div>
          <div>
            Creado por{' '}
            <a className="credit-link" href="https://github.com/Rexyto" target="_blank" rel="noreferrer">
              Rexy
            </a>
          </div>
        </footer>
      </main>

    </div>
  );
}