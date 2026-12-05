import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useEffect, useState } from 'react';

import Layout from './components/Layout';
import PublicLayout from './components/PublicLayout';

import LandingPage from './pages/LandingPage';
import PrivacyPage from './pages/PrivacyPage';
import TermsPage from './pages/TermsPage';
import NotFoundPage from './pages/NotFoundPage';
import LoginPage from './pages/LoginPage';
import HomePage from './pages/HomePage';
import UsersPage from './pages/UsersPage';
import VersionPage from './pages/VersionPage';
import ApiKeysPage from './pages/ApiKeysPage';
import AchievementsPage from './pages/AchievementsPage';
import CreditsPage from './pages/CreditsPage';
import AdminPanelPage from './pages/AdminPanelPage';
import StatusPage from './pages/StatusPage';
import SpotifyPage from './pages/SpotifyPage';
import ShareSongPage from './pages/ShareSongPage';
import ShareWrappedPage from './pages/ShareWrappedPage';
import CreatorsPage from './pages/CreatorsPage';

interface User {
  username: string;
  role: 'superadmin' | 'user';
  avatarUrl?: string | null;
}

interface MaintenanceStatus {
  active: boolean;
  reason: string;
  scheduledAt: string | null;
}

function MaintenanceGate({
  status,
  user,
  children,
}: {
  status: MaintenanceStatus | null;
  user: User | null;
  children: JSX.Element;
}) {
  const location = useLocation();
  const isAdminRoute = location.pathname.startsWith('/panel-admin');
  const isAdmin = user?.role === 'superadmin';
  const scheduledDate = status?.scheduledAt ? new Date(status.scheduledAt) : null;
  const showSchedule = !status?.active && scheduledDate && !Number.isNaN(scheduledDate.getTime())
    && scheduledDate.getTime() > Date.now();

  if (status?.active && user && !isAdmin && !isAdminRoute) {
    return <main className="service-blocked-screen" role="status">
      <h1>El servicio está temporalmente en mantenimiento</h1>
      {status.reason && <p>{status.reason}</p>}
    </main>;
  }

  return <>
    {showSchedule && <div className="maintenance-announcement" role="status">
      <strong>Hay un mantenimiento programado para {scheduledDate.toLocaleString()}.</strong>
      {status?.reason && <span>{status.reason}</span>}
    </div>}
    {children}
  </>;
}

function ProtectedRoute({
  user,
  children
}: {
  user: User | null;
  children: JSX.Element;
}) {
  const location = useLocation();

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  return children;
}

function LoginRoute({
  user,
  onLogin,
  onMaintenance,
}: {
  user: User | null;
  onLogin: (user: User) => void;
  onMaintenance: (status: MaintenanceStatus) => void;
}) {
  const location = useLocation();
  const state = location.state as {
    from?: { pathname?: string; search?: string; hash?: string };
  } | null;
  const from = state?.from;
  const stateDestination = from?.pathname
    ? `${from.pathname}${from.search || ''}${from.hash || ''}`
    : null;
  const continueTo = new URLSearchParams(location.search).get('continue');
  const requestedDestination = stateDestination || continueTo;
  const destination = requestedDestination?.startsWith('/') && !requestedDestination.startsWith('//')
    ? requestedDestination
    : '/home';

  if (user) return <Navigate to={destination} replace />;
  return <LoginPage onLogin={onLogin} onMaintenance={onMaintenance} />;
}

function AdminOnlyRoute({
  user,
  children
}: {
  user: User | null;
  children: JSX.Element;
}) {
  if (!user) return <Navigate to="/login" replace />;
  if (user.role !== 'superadmin') return <Navigate to="/home" replace />;
  return children;
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [maintenance, setMaintenance] = useState<MaintenanceStatus | null>(null);

  useEffect(() => {
    const checkAuth = async () => {
      try {
        const res = await fetch('/web/me', {
          credentials: 'include'
        });

        if (res.ok) {
          const data = await res.json();
          setUser(data);
        } else {
          setUser(null);
        }
      } catch {
        setUser(null);
      } finally {
        setLoading(false);
      }
    };

    checkAuth();
  }, []);

  useEffect(() => {
    let active = true;
    const loadStatus = async () => {
      try {
        const response = await fetch('/web/maintenance/status', { cache: 'no-store' });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const status = await response.json() as MaintenanceStatus;
        if (active) setMaintenance(status);
      } catch (error) {
        console.error('No se pudo consultar el estado de mantenimiento:', error);
      }
    };
    void loadStatus();
    const timer = window.setInterval(() => { void loadStatus(); }, 30000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  const logout = async () => {
    await fetch('/web/logout', {
      method: 'POST',
      credentials: 'include'
    });

    setUser(null);
  };

  if (loading) {
    return (
      <div style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: '#0a0a0a',
        color: '#fff'
      }}>
        Cargando...
      </div>
    );
  }

  return (
    <BrowserRouter>
      <MaintenanceGate status={maintenance} user={user}>
      <Routes>

        {/* LOGIN */}
        <Route
          path="/login"
          element={<LoginRoute user={user} onLogin={setUser} onMaintenance={setMaintenance} />}
        />

        <Route path="/panel-admin/:section?" element={<AdminPanelPage user={user} onLogin={setUser} onLogout={logout} />} />

        {/*  PÁGINAS PÚBLICAS */}
        <Route element={<PublicLayout />}>
          <Route path="/" element={<LandingPage />} />
          <Route path="/status" element={<StatusPage />} />
          <Route path="/privacy" element={<PrivacyPage />} />
          <Route path="/terms" element={<TermsPage />} />
          <Route path="/share/song/:token" element={<ShareSongPage />} />
          <Route path="/share/wrapped/:token" element={<ShareWrappedPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>

        {/*  RUTAS PROTEGIDAS */}
        <Route
          element={
            <ProtectedRoute user={user}>
              <Layout user={user!} onLogout={logout} />
            </ProtectedRoute>
          }
        >

          <Route path="/home" element={<HomePage user={user!} />} />
          <Route path="/users" element={<AdminOnlyRoute user={user}><UsersPage user={user!} /></AdminOnlyRoute>} />
          <Route path="/stats" element={<Navigate to="/achievements" replace />} />
          <Route path="/version" element={<VersionPage />} />
          <Route path="/achievements" element={<AchievementsPage user={user!} />} />
          <Route path="/api-keys" element={<AdminOnlyRoute user={user}><ApiKeysPage user={user!} /></AdminOnlyRoute>} />
          <Route path="/credits" element={<CreditsPage user={user!} />} />
          <Route path="/spotify" element={<SpotifyPage />} />
          <Route path="/creators" element={<CreatorsPage />} />

        </Route>

      </Routes>
      </MaintenanceGate>
    </BrowserRouter>
  );
}
