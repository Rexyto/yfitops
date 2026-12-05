import React, { useState, useEffect } from 'react';
import useMusicStore from './store/MusicStore';
import useSettingsStore from './store/SettingsStore';
import { useT } from './i18n';
import { pcVerify, SERVER_URL } from './api';
import { useTvNavigation } from './tv/tvNavigation';
import LoginScreen from './components/LoginScreen';
import Sidebar from './components/Sidebar';
import SongsView from './components/SongsView';
import FavoritesView from './components/FavoritesView';
import PlaylistsView from './components/PlaylistsView';
import SettingsView from './components/SettingsView';
import PlayerBar from './components/PlayerBar';
import RadioView from './components/RadioView';

// La versión fija debe mantenerse sincronizada con package.json y config.xml.
const APP_VERSION = '1.4.1';

// Aviso de "sin conexión" — aparece y desaparece solo, sin recargar nada
function OfflineBanner() {
  const t = useT();
  return (
    <div style={styles.offlineBanner}>
      {t('offline.banner')}
    </div>
  );
}

export default function App() {
  const { token, currentSong, role } = useMusicStore();
  const { isOnline } = useSettingsStore();
  const t = useT();
  const [tab, setTab] = useState('songs');
  const [checking, setChecking] = useState(true);
  const [maintenanceStatus, setMaintenanceStatus] = useState(null);

  // Activa la navegación por mando (flechas + OK + Atrás) para toda la app.
  useTvNavigation();

  // Inicializar ajustes (tema, foto de perfil, conectividad)
  useEffect(() => {
    useSettingsStore.getState().init();
  }, []);

  useEffect(() => {
    let active = true;
    const loadMaintenanceStatus = async () => {
      try {
        const response = await fetch(`${SERVER_URL}/web/maintenance/status`, { cache: 'no-store' });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const status = await response.json();
        if (active) setMaintenanceStatus(status);
      } catch (error) {
        console.error('No se pudo consultar el estado de mantenimiento:', error);
      }
    };
    void loadMaintenanceStatus();
    const timer = window.setInterval(() => { void loadMaintenanceStatus(); }, 30000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  // Al arrancar: recuperar sesión guardada (localStorage en esta versión TV)
  useEffect(() => {
    (async () => {
      try {
        const { token: saved, username: savedUser } = await window.electronAPI?.getSession() || {};
        const cleanSaved = typeof saved === 'string' ? saved.trim() : '';
        if (cleanSaved) {
          // Verificar que el token siga siendo válido con la API PC.
          try {
            const data = await pcVerify(cleanSaved);
            if (data?.valid) {
              await useMusicStore.getState().login(cleanSaved, data.username || savedUser || '', data.role);
            } else {
              await window.electronAPI?.clearSession();
            }
          } catch {
            await window.electronAPI?.clearSession();
          }
        }
      } catch {
        // Sin conexión: intentar entrar igual con lo que hay guardado
        const { token: saved, username: savedUser } = await window.electronAPI?.getSession().catch(() => ({})) || {};
        const cleanSaved = typeof saved === 'string' ? saved.trim() : '';
        if (cleanSaved) await useMusicStore.getState().login(cleanSaved, savedUser || '');
      } finally {
        setChecking(false);
      }
    })();
  }, []);

  if (checking) {
    return (
      <div style={{ width: '100vw', height: '100vh', background: 'var(--bg0)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <span style={{ color: 'var(--text-dim)', fontSize: 22 }}>{t('app.loading')}</span>
      </div>
    );
  }

  const scheduledDate = maintenanceStatus?.scheduledAt ? new Date(maintenanceStatus.scheduledAt) : null;
  const showScheduledMaintenance = !maintenanceStatus?.active
    && scheduledDate
    && !Number.isNaN(scheduledDate.getTime())
    && scheduledDate.getTime() > Date.now();

  if (maintenanceStatus?.active && token && role !== 'superadmin') {
    return (
      <div style={styles.serviceBlocked}>
        <h1>{t('maintenance.active')}</h1>
        {maintenanceStatus.reason && <p>{maintenanceStatus.reason}</p>}
      </div>
    );
  }

  if (!token) {
    return (
      <div style={{ width: '100vw', height: '100vh', background: 'var(--bg0)' }}>
        {maintenanceStatus?.active && <div style={styles.maintenanceAnnouncement}>
          <strong>{t('maintenance.active')}</strong>
          {maintenanceStatus.reason && <span>{maintenanceStatus.reason}</span>}
        </div>}
        {showScheduledMaintenance && <div style={styles.maintenanceAnnouncement}>
          <strong>{t('maintenance.scheduled', scheduledDate.toLocaleString())}</strong>
          {maintenanceStatus.reason && <span>{maintenanceStatus.reason}</span>}
        </div>}
        <LoginScreen />
      </div>
    );
  }

  const renderView = () => {
    if (tab === 'songs')     return <SongsView />;
    if (tab === 'favorites') return <FavoritesView />;
    if (tab === 'playlists') return <PlaylistsView />;
    if (tab === 'radio') return <RadioView />;
    if (tab === 'settings')  return <SettingsView appVersion={APP_VERSION} />;
    return null;
  };

  return (
    <div style={styles.root}>
      {showScheduledMaintenance && <div style={styles.maintenanceAnnouncement}>
        <strong>{t('maintenance.scheduled', scheduledDate.toLocaleString())}</strong>
        {maintenanceStatus.reason && <span>{maintenanceStatus.reason}</span>}
      </div>}
      {!isOnline && <OfflineBanner />}
      <div style={styles.body}>
        <Sidebar tab={tab} setTab={setTab} />
        <div style={styles.main}>
          <div style={{ ...styles.content, paddingBottom: currentSong ? 128 : 0 }}>
            {renderView()}
          </div>
          {currentSong && <PlayerBar />}
        </div>
      </div>

    </div>
  );
}

const styles = {
  root: {
    display: 'flex', flexDirection: 'column',
    width: '100vw', height: '100vh',
    background: 'var(--bg0)', overflow: 'hidden',
  },
  offlineBanner: {
    flexShrink: 0, padding: '12px 26px',
    background: '#ff555518', borderBottom: '1px solid #ff555540',
    color: '#ff8080', fontSize: 16, fontWeight: 700, textAlign: 'center',
  },
  serviceBlocked: {
    width: '100vw', height: '100vh', padding: 48, display: 'flex',
    flexDirection: 'column', justifyContent: 'center', alignItems: 'center',
    gap: 20, background: 'var(--bg0)', color: 'var(--text)',
    textAlign: 'center',
  },
  maintenanceAnnouncement: {
    flexShrink: 0, display: 'flex', flexDirection: 'column', gap: 6,
    padding: '12px 26px', background: '#222b18', color: '#e7f2dc',
    fontSize: 16, fontWeight: 700, textAlign: 'center',
  },
  body: {
    flex: 1, display: 'flex', overflow: 'hidden',
  },
  main: {
    flex: 1, display: 'flex', flexDirection: 'column',
    overflow: 'hidden', position: 'relative',
  },
  content: {
    flex: 1, overflowY: 'auto', overflowX: 'hidden',
  },
};
