import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

type SpotifyStatus = {
  enabled: boolean;
  configured: boolean;
  connected: boolean;
  spotifyDisplayName: string | null;
  contactEmail: string;
  message: string | null;
};

type SpotifyPlaylist = {
  id: string;
  name: string;
  imageUrl: string | null;
  trackCount: number;
  owner: string;
  collaborative: boolean;
};

type ImportResult = {
  playlistId: string;
  playlistName: string;
  importedSongs: number;
  totalTracks: number;
  truncated: boolean;
  missingSongs: Array<{ title: string; artist: string }>;
  contactEmail: string;
  created: boolean;
};

async function responseJson<T>(response: Response): Promise<T> {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'No se pudo completar la operación.');
  return data as T;
}

export default function SpotifyPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [status, setStatus] = useState<SpotifyStatus | null>(null);
  const [playlists, setPlaylists] = useState<SpotifyPlaylist[]>([]);
  const [importResult, setImportResult] = useState<ImportResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const refreshStatus = useCallback(async () => {
    const response = await fetch('/web/spotify/status', { credentials: 'include', cache: 'no-store' });
    const nextStatus = await responseJson<SpotifyStatus>(response);
    setStatus(nextStatus);
    return nextStatus;
  }, []);

  const loadPlaylists = useCallback(async () => {
    const response = await fetch('/web/spotify/playlists', { credentials: 'include', cache: 'no-store' });
    setPlaylists(await responseJson<SpotifyPlaylist[]>(response));
  }, []);

  useEffect(() => {
    const result = searchParams.get('spotify');
    if (result) {
      if (result === 'connected') setNotice('Cuenta de Spotify vinculada correctamente.');
      else if (result === 'disabled') setError(`Spotify está deshabilitado por el administrador. Contacta con ${status?.contactEmail || 'el administrador'}.`);
      else if (result === 'denied') setError('No se autorizó el acceso a Spotify.');
      else if (result === 'expired') setError('La solicitud de vinculación caducó. Inténtalo otra vez.');
      else setError('Spotify volvió al servidor, pero no se pudo completar la conexión. Vuelve a vincular la cuenta y acepta los permisos solicitados. Si continúa, revisa el log del servidor en «[SPOTIFY] Falló el callback OAuth».');
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams, status?.contactEmail]);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      try {
        const nextStatus = await refreshStatus();
        if (active && nextStatus.connected && nextStatus.configured) await loadPlaylists();
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : 'No se pudo consultar Spotify.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [refreshStatus, loadPlaylists]);

  const contactUrl = useMemo(() => {
    if (!importResult?.missingSongs.length) return '';
    const missingLines = importResult.missingSongs
      .map(song => `* ${song.title}${song.artist ? ` — ${song.artist}` : ''}`)
      .join('\n');
    const body = `Hola!\n\nNo pudimos encontrar estas canciones:\n${missingLines}\n\n¿Podrían agregarlas a YFitops, por favor?\n\nSaludos.`;
    const email = encodeURIComponent(importResult.contactEmail).replace(/%40/gi, '@');
    return `mailto:${email}?subject=${encodeURIComponent('Canciones no encontradas en YFitops')}&body=${encodeURIComponent(body)}`;
  }, [importResult]);

  const connect = async () => {
    setBusy('connect');
    setError('');
    try {
      const response = await fetch('/web/spotify/connect', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      const data = await responseJson<{ authorizationUrl: string }>(response);
      window.location.assign(data.authorizationUrl);
    } catch (connectError) {
      setError(connectError instanceof Error ? connectError.message : 'No se pudo iniciar la vinculación.');
      setBusy('');
    }
  };

  const importPlaylist = async (playlist: SpotifyPlaylist) => {
    setBusy(playlist.id);
    setError('');
    setNotice('');
    setImportResult(null);
    try {
      const response = await fetch('/web/spotify/import', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playlistId: playlist.id }),
      });
      const result = await responseJson<ImportResult>(response);
      setImportResult(result);
      setNotice(result.created
        ? `Se creó la playlist privada «${result.playlistName}» con ${result.importedSongs} canciones.`
        : `Se actualizó la playlist privada «${result.playlistName}» con ${result.importedSongs} canciones.`);
      if (result.truncated) setError('La playlist supera el límite de 5.000 canciones; se importó solo la primera parte.');
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : 'No se pudo importar la playlist.');
    } finally {
      setBusy('');
    }
  };

  const disconnect = async () => {
    if (!window.confirm('¿Desvincular Spotify? Las playlists de YFitops ya importadas se conservarán.')) return;
    setBusy('disconnect');
    setError('');
    try {
      const response = await fetch('/web/spotify/disconnect', { method: 'DELETE', credentials: 'include' });
      await responseJson<{ success: boolean }>(response);
      setPlaylists([]);
      setStatus(current => current ? { ...current, connected: false, spotifyDisplayName: null } : current);
      setNotice('Spotify se ha desvinculado. Tus playlists de YFitops se conservaron.');
    } catch (disconnectError) {
      setError(disconnectError instanceof Error ? disconnectError.message : 'No se pudo desvincular Spotify.');
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="page">
      <div className="page-header">
        <h1>Vincular Spotify</h1>
        <p>Importa tus playlists como listas privadas de YFitops. Solo se agregarán canciones que ya existan en la biblioteca global.</p>
      </div>
      {notice && <div className="alert alert-success" role="status">{notice}</div>}
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {loading ? <div className="card">Comprobando conexión...</div> : <>
        <section className="card spotify-connect-card">
          <div>
            <div className="card-title">Estado de la cuenta</div>
            <p>{status?.connected
              ? `Vinculada${status.spotifyDisplayName ? ` como ${status.spotifyDisplayName}` : ''}.`
              : 'No hay una cuenta de Spotify vinculada.'}</p>
            {!status?.enabled && <p>Spotify no está habilitado por el administrador. Contacta con <a href={`mailto:${status?.contactEmail}`}>{status?.contactEmail}</a>.</p>}
            {status?.enabled && !status.configured && <p>{status.message}</p>}
          </div>
          <div className="spotify-connect-actions">
            {!status?.connected
              ? <button className="btn btn-primary" onClick={connect} disabled={busy !== ''}>{busy === 'connect' ? 'Conectando...' : 'Vincular Spotify'}</button>
              : <button className="btn btn-secondary" onClick={disconnect} disabled={busy !== ''}>{busy === 'disconnect' ? 'Desvinculando...' : 'Desvincular Spotify'}</button>}
          </div>
        </section>

        {status?.connected && <section className="card spotify-playlists-card">
          <div className="card-title">Tus playlists de Spotify</div>
          <p>Al importar una playlist se crea una lista privada de YFitops. Si vuelves a importarla, se actualizan sus canciones.</p>
          {playlists.length ? <div className="spotify-playlist-list">
            {playlists.map(playlist => <div className="spotify-playlist-row" key={playlist.id}>
              {playlist.imageUrl
                ? <img src={playlist.imageUrl} alt="" className="spotify-playlist-image" />
                : <div className="spotify-playlist-image spotify-playlist-placeholder">♪</div>}
              <div className="spotify-playlist-info">
                <strong>{playlist.name}</strong>
                <span>{playlist.trackCount} canciones · {playlist.owner}{playlist.collaborative ? ' · compartida' : ''}</span>
              </div>
              <button className="btn btn-primary" onClick={() => importPlaylist(playlist)} disabled={busy !== ''}>
                {busy === playlist.id ? 'Importando...' : 'Importar'}
              </button>
            </div>)}
          </div> : <p>No se encontraron playlists en esta cuenta.</p>}
        </section>}

        {importResult && importResult.missingSongs.length > 0 && <section className="card spotify-missing-card">
          <div className="card-title">Canciones no encontradas ({importResult.missingSongs.length})</div>
          <p>Se omitieron de la playlist importada. Puedes pedir que las agregue el administrador:</p>
          <ul>{importResult.missingSongs.map((song, index) => <li key={`${song.title}-${song.artist}-${index}`}>
            {song.title}{song.artist ? ` — ${song.artist}` : ''}
          </li>)}</ul>
          <a className="btn btn-primary" href={contactUrl}>Contactar con el administrador</a>
        </section>}
      </>}
    </div>
  );
}
