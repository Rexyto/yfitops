import React, { useState, useEffect } from 'react';
import useMusicStore from './store/MusicStore';
import useSettingsStore from './store/SettingsStore';
import { useT } from './i18n';
import { pcVerify } from './api';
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
const APP_VERSION = '1.3.0';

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
  const { token, currentSong } = useMusicStore();
  const { isOnline } = useSettingsStore();
  const t = useT();
  const [tab, setTab] = useState('songs');
  const [checking, setChecking] = useState(true);

  // Activa la navegación por mando (flechas + OK + Atrás) para toda la app.
  useTvNavigation();

  // Inicializar ajustes (tema, foto de perfil, conectividad)
  useEffect(() => {
    useSettingsStore.getState().init();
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
              await useMusicStore.getState().login(cleanSaved, data.username || savedUser || '');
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

  if (!token) {
    return (
      <div style={{ width: '100vw', height: '100vh', background: 'var(--bg0)' }}>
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
