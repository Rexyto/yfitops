import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import StatsPage from './StatsPage';
import UsersPage from './UsersPage';
import ApiKeysPage from './ApiKeysPage';
import AchievementsPage from './AchievementsPage';
import VersionPage from './VersionPage';
import { NoticeManager, TaskManager } from './AdminOperationsPage';
import WrappedAdminPage from './WrappedAdminPage';

type AdminUser = { username: string; role: 'superadmin' | 'user' };
type Section = 'overview' | 'playlists' | 'stats' | 'users' | 'apis' | 'achievements' | 'version' | 'notices' | 'tasks' | 'wrapped';

type Song = {
  id: string;
  title: string;
  artist?: string;
  album?: string;
  genre?: string;
  filename: string;
  coverUrl?: string | null;
};

type Playlist = {
  id: string;
  type: 'global' | 'manual' | 'folder';
  name: string;
  folderName?: string;
  coverUrl?: string | null;
  songs: Song[];
  songCount?: number;
  userId?: string | null;
  visibility?: 'private' | 'public';
  importedPlaylistId?: string | null;
  importedUserId?: string | null;
};

type UserOption = { id: string; username: string };
type SongScanStatus = {
  status: 'idle' | 'running' | 'complete' | 'error';
  phase: string | null;
  totalFiles: number | null;
  processedFiles: number | null;
  elapsedSeconds: number;
  etaSeconds: number | null;
  totalSongs: number | null;
  error?: string | null;
};
type FolderLinkProgress = {
  status: 'idle' | 'running' | 'complete' | 'error';
  phase: string | null;
  totalFiles: number | null;
  processedFiles: number | null;
  elapsedSeconds: number;
  etaSeconds: number | null;
  error?: string | null;
};

const scanPhaseLabels: Record<string, string> = {
  preparing: 'Preparando sincronización',
  'playlist-metadata': 'Leyendo metadatos de playlists antiguas',
  'playlist-records': 'Actualizando playlists antiguas',
  'dedup-enumerate': 'Preparando archivos para comparar',
  'dedup-index-global': 'Leyendo archivos globales',
  'dedup-global': 'Analizando muestras de la biblioteca global',
  'dedup-source-hash': 'Analizando muestras de carpetas',
  'dedup-verify': 'Verificando coincidencias exactas',
  'dedup-source-map': 'Consolidando canciones duplicadas',
  'dedup-copy': 'Copiando canciones nuevas a global',
  'dedup-cleanup': 'Retirando duplicados ya vinculados',
  'index-migrated': 'Indexando canciones migradas',
  'save-migrated': 'Guardando catálogo migrado',
  'index-global': 'Indexando biblioteca global',
  'save-global': 'Guardando biblioteca global',
  'verify-global': 'Verificando biblioteca global',
  'link-preparing': 'Preparando playlist',
  'link-index-global': 'Comprobando canciones de la biblioteca global',
  'link-match-songs': 'Vinculando canciones',
  'link-restore-backups': 'Verificando y conservando los MP3 de respaldo',
  'link-cover': 'Preparando la portada',
  'link-save-playlist': 'Guardando playlist virtual',
};

function formatDuration(seconds: number | null) {
  if (seconds === null) return 'calculando…';
  const safeSeconds = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const remainingSeconds = safeSeconds % 60;
  return hours > 0
    ? `${hours} h ${minutes} min`
    : minutes > 0 ? `${minutes} min ${remainingSeconds} s` : `${remainingSeconds} s`;
}

function AdminLogin({ onLogin }: { onLogin: (user: AdminUser) => void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [temporaryPassword, setTemporaryPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [mustChangePassword, setMustChangePassword] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setLoading(true);
    setError('');
    try {
      const login = await fetch('/web/login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      if (!login.ok) throw new Error('Credenciales incorrectas');
      const loginData = await login.json();
      if (loginData.mustChangePassword) {
        setTemporaryPassword(password);
        setPassword('');
        setMustChangePassword(true);
        return;
      }
      const me = await fetch('/web/me', { credentials: 'include' }).then(response => response.json());
      if (me.role !== 'superadmin') throw new Error('Esta zona está reservada al super administrador');
      onLogin(me);
    } catch (loginError) {
      setError(loginError instanceof Error ? loginError.message : 'No se pudo iniciar sesión');
    } finally {
      setLoading(false);
    }
  };

  const changePassword = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    if (newPassword !== confirmPassword) {
      setError('Las contraseñas nuevas no coinciden');
      return;
    }
    setLoading(true);
    try {
      const response = await fetch('/web/password/change', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, currentPassword: temporaryPassword, newPassword, confirmPassword }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'No se pudo cambiar la contraseña');
      setTemporaryPassword('');
      const meResponse = await fetch('/web/me', { credentials: 'include' });
      if (!meResponse.ok) throw new Error('No se pudo validar la sesión');
      const me = await meResponse.json();
      if (me.role !== 'superadmin') throw new Error('Esta zona está reservada al super administrador');
      onLogin(me);
    } catch (changeError) {
      setError(changeError instanceof Error ? changeError.message : 'No se pudo cambiar la contraseña');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="admin-login-shell">
      <div className="admin-login-visual">
        <h1>Administrar YFitops</h1>
        <p>Gestiona la biblioteca, las cuentas y la configuración del servicio.</p>
      </div>
      <form className="admin-login-card" onSubmit={mustChangePassword ? changePassword : submit} aria-labelledby="admin-login-title">
        <img className="admin-brand-mark" src="/logo.png" alt="YFitops" />
        <h2 id="admin-login-title">Panel de administración</h2>
        <p className="admin-muted">
          {mustChangePassword ? 'Tu contraseña es temporal. Crea una nueva para continuar.' : 'Usa tu cuenta habitual de YFitops.'}
        </p>
        {mustChangePassword && <p className="admin-muted">Entre 8 y 20 caracteres, sin espacios y con 3 tipos de caracteres.</p>}
        <label htmlFor="admin-login-username">Usuario</label>
        <input id="admin-login-username" className="input" autoComplete="username" value={username} onChange={event => setUsername(event.target.value)} disabled={loading || mustChangePassword} />
        {!mustChangePassword ? <>
          <label htmlFor="admin-login-password">Contraseña</label>
          <input id="admin-login-password" className="input" type={showPassword ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} disabled={loading} />
          <button type="button" className="btn btn-secondary" onClick={() => setShowPassword(value => !value)}>{showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}</button>
        </> : <>
          <label htmlFor="admin-new-password">Nueva contraseña</label>
          <input id="admin-new-password" className="input" type={showPassword ? 'text' : 'password'} autoComplete="new-password" minLength={8} maxLength={20} value={newPassword} onChange={event => setNewPassword(event.target.value)} disabled={loading} />
          <label htmlFor="admin-confirm-password">Confirmar contraseña</label>
          <input id="admin-confirm-password" className="input" type={showPassword ? 'text' : 'password'} autoComplete="new-password" minLength={8} maxLength={20} value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} disabled={loading} />
          <button type="button" className="btn btn-secondary" onClick={() => setShowPassword(value => !value)}>{showPassword ? 'Ocultar contraseñas' : 'Mostrar contraseñas'}</button>
        </>}
        {error && <div className="alert alert-error" role="alert">{error}</div>}
        <button className="btn btn-primary admin-login-button" type="submit" disabled={loading}>{loading ? 'Verificando...' : mustChangePassword ? 'Guardar contraseña nueva' : 'Entrar al panel'}</button>
      </form>
    </div>
  );
}

function PlaylistManager() {
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [users, setUsers] = useState<UserOption[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [targetUserId, setTargetUserId] = useState('');
  const [visibility, setVisibility] = useState<'private' | 'public'>('private');
  const [name, setName] = useState('');
  const [editingSong, setEditingSong] = useState<Song | null>(null);
  const [songMetadata, setSongMetadata] = useState({ title: '', artist: '', album: '', genre: '' });
  const [pendingUpload, setPendingUpload] = useState<{
    file: File;
    playlistId: string;
    playlistType: 'global' | 'manual';
  } | null>(null);
  const [uploadSongMetadata, setUploadSongMetadata] = useState({ title: '', artist: '', album: '', genre: '' });
  const [uploadingSong, setUploadingSong] = useState(false);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [scanStatus, setScanStatus] = useState<SongScanStatus | null>(null);
  const [linkProgress, setLinkProgress] = useState<FolderLinkProgress | null>(null);
  const [globalSongs, setGlobalSongs] = useState<Song[]>([]);
  const [globalResultCount, setGlobalResultCount] = useState(0);
  const [globalPage, setGlobalPage] = useState(0);
  const [globalSongsLoading, setGlobalSongsLoading] = useState(false);
  const [globalRefreshKey, setGlobalRefreshKey] = useState(0);
  const [saving, setSaving] = useState(false);
  const [exportingFilenames, setExportingFilenames] = useState(false);
  const [linking, setLinking] = useState(false);
  const [unlinking, setUnlinking] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const selected = playlists.find(playlist => `${playlist.type}:${playlist.id}` === selectedId) || null;
  const filteredSongs = useMemo(() => selected && selected.type !== 'global'
    ? selected.songs.filter(song => `${song.title} ${song.artist || ''} ${song.album || ''} ${song.genre || ''}`.toLowerCase().includes(search.toLowerCase()))
    : [], [selected, search]);
  const visibleSongs = selected?.type === 'global' ? globalSongs : filteredSongs;
  const selectedSongCount = selected?.type === 'global'
    ? selected.songCount || 0
    : selected?.songs.length || 0;
  const globalPageSize = 100;
  const scanPercent = scanStatus?.totalFiles && scanStatus.processedFiles !== null
    ? Math.min(100, Math.round((scanStatus.processedFiles / scanStatus.totalFiles) * 100))
    : null;
  const linkPercent = linkProgress?.totalFiles && linkProgress.processedFiles !== null
    ? Math.min(100, Math.round((linkProgress.processedFiles / linkProgress.totalFiles) * 100))
    : null;

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const [playlistsResponse, usersResponse, scanResponse] = await Promise.all([
        fetch('/web/admin/playlists', { credentials: 'include' }),
        fetch('/web/users', { credentials: 'include' }),
        fetch('/web/admin/playlists/scan-status', { credentials: 'include' }),
      ]);
      if (!playlistsResponse.ok) throw new Error('No se pudieron cargar las playlists');
      if (!usersResponse.ok) throw new Error('No se pudieron cargar los usuarios');
      if (!scanResponse.ok) throw new Error('No se pudo consultar el estado del catálogo');
      const [playlistData, userData, currentScanStatus]: [Playlist[], UserOption[], SongScanStatus] = await Promise.all([
        playlistsResponse.json(),
        usersResponse.json(),
        scanResponse.json(),
      ]);
      setPlaylists(playlistData);
      setUsers(userData);
      setScanStatus(currentScanStatus);
      if (!targetUserId && userData[0]) setTargetUserId(userData[0].id);
      if (!selectedId && playlistData[0]) {
        setSelectedId(`${playlistData[0].type}:${playlistData[0].id}`);
        setName(playlistData[0].name);
      }
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Error cargando playlists');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);
  useEffect(() => {
    if (!linking || selected?.type !== 'folder') return;
    const folderId = selected.id;
    let active = true;
    let timer: number | undefined;
    const poll = async () => {
      try {
        const response = await fetch(`/web/admin/playlists/folder/${folderId}/link-status`, { credentials: 'include' });
        const progress: FolderLinkProgress = await response.json();
        if (!response.ok) throw new Error(progress.error || 'No se pudo consultar el progreso de vinculación');
        if (!active) return;
        if (progress.status !== 'idle') setLinkProgress(progress);
        if (progress.status === 'running' || progress.status === 'idle') {
          timer = window.setTimeout(poll, 1000);
        }
      } catch (pollError) {
        if (active) setError(pollError instanceof Error ? pollError.message : 'No se pudo consultar el progreso de vinculación');
        if (active) timer = window.setTimeout(poll, 2000);
      }
    };
    void poll();
    return () => {
      active = false;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [linking, selected?.id, selected?.type]);
  useEffect(() => {
    if (selectedId !== 'global:global') return;
    const controller = new AbortController();
    const params = new URLSearchParams({
      offset: String(globalPage * globalPageSize),
      limit: String(globalPageSize),
      search,
    });
    setGlobalSongsLoading(true);
    fetch(`/web/admin/playlists/global/songs?${params}`, {
      credentials: 'include',
      signal: controller.signal,
    }).then(async response => {
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'No se pudieron cargar las canciones globales');
      return result as { songs: Song[]; total: number };
    }).then(result => {
      setGlobalSongs(result.songs);
      setGlobalResultCount(result.total);
    }).catch(loadError => {
      if (loadError instanceof Error && loadError.name !== 'AbortError') {
        setError(loadError.message || 'No se pudieron cargar las canciones globales');
      }
    }).finally(() => {
      if (!controller.signal.aborted) setGlobalSongsLoading(false);
    });
    return () => controller.abort();
  }, [selectedId, search, globalPage, globalRefreshKey, scanStatus?.status]);
  useEffect(() => {
    if (scanStatus?.status !== 'running') return;
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const statusResponse = await fetch('/web/admin/playlists/scan-status', { credentials: 'include' });
        if (!statusResponse.ok) throw new Error('No se pudo consultar el estado del catálogo');
        const nextStatus: SongScanStatus = await statusResponse.json();
        if (!active) return;
        if (nextStatus.status === 'complete') {
          const playlistsResponse = await fetch('/web/admin/playlists', { credentials: 'include' });
          if (!playlistsResponse.ok) throw new Error('No se pudo actualizar la biblioteca global');
          const updatedPlaylists: Playlist[] = await playlistsResponse.json();
          if (!active) return;
          setPlaylists(updatedPlaylists);
          setScanStatus(nextStatus);
        } else if (nextStatus.status === 'error') {
          setScanStatus(nextStatus);
        } else {
          setScanStatus(nextStatus);
        }
      } catch (statusError) {
        if (active) {
          setError(statusError instanceof Error ? statusError.message : 'Error consultando la sincronización');
          setScanStatus({
            status: 'error',
            phase: null,
            totalFiles: null,
            processedFiles: null,
            elapsedSeconds: 0,
            etaSeconds: null,
            totalSongs: null,
          });
        }
      }
    }, 2000);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [scanStatus]);
  useEffect(() => { if (selected) setName(selected.name); }, [selected]);

  const notify = (text: string) => {
    setMessage(text);
    window.setTimeout(() => setMessage(''), 3500);
  };

  const exportMp3Filenames = async () => {
    if (!selected || exportingFilenames) return;
    setExportingFilenames(true);
    setError('');
    try {
      const response = await fetch(
        `/web/admin/playlists/${encodeURIComponent(selected.type)}/${encodeURIComponent(selected.id)}/mp3-filenames.csv`,
        { credentials: 'include' }
      );
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        throw new Error(result.error || 'No se pudo generar el archivo CSV');
      }
      const blob = await response.blob();
      const downloadUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const safePlaylistName = selected.name
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ')
        .replace(/\s+/g, '-')
        .replace(/^-|-$/g, '') || 'playlist';
      link.href = downloadUrl;
      link.download = `${safePlaylistName}-mp3.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
      notify('Archivo CSV generado.');
    } catch (exportError) {
      setError(exportError instanceof Error ? exportError.message : 'No se pudo generar el archivo CSV');
    } finally {
      setExportingFilenames(false);
    }
  };

  const updatePlaylist = async () => {
    if (!selected || !name.trim()) return;
    setSaving(true);
    try {
      const response = await fetch(`/web/admin/playlists/${selected.type}/${selected.id}`, {
        method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }),
      });
      if (!response.ok) throw new Error((await response.json()).error || 'No se pudo guardar');
      const updated = await response.json();
      setPlaylists(current => current.map(item => item.type === selected.type && item.id === selected.id ? updated : item));
      notify('Playlist actualizada.');
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'No se pudo guardar');
    } finally {
      setSaving(false);
    }
  };

  const upload = async (url: string, file: File, success: string) => {
    if (!selected) return;
    const formData = new FormData();
    formData.append('cover', file);
    const response = await fetch(url, { method: 'POST', credentials: 'include', body: formData });
    if (!response.ok) throw new Error((await response.json()).error || 'No se pudo subir la imagen');
    const updated = await response.json();
    if (updated.songs) setPlaylists(current => current.map(item => item.type === selected.type && item.id === selected.id ? updated : item));
    else if (updated.id) {
      if (selected.type === 'global') {
        setGlobalSongs(current => current.map(song => song.id === updated.id ? updated : song));
      } else {
        setPlaylists(current => current.map(item => item.type === selected.type && item.id === selected.id
          ? { ...item, songs: item.songs.map(song => song.id === updated.id ? updated : song) }
          : item));
      }
    }
    notify(success);
  };

  const beginSongUpload = (file: File) => {
    if (!selected || selected.type === 'folder') return;
    setPendingUpload({ file, playlistId: selected.id, playlistType: selected.type });
    setUploadSongMetadata({
      title: file.name.replace(/\.[^.]+$/, '').trim() || 'Canción',
      artist: '',
      album: '',
      genre: '',
    });
    setError('');
  };

  const uploadSong = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!pendingUpload || !uploadSongMetadata.title.trim()) return;

    setUploadingSong(true);
    setError('');
    const formData = new FormData();
    formData.append('audio', pendingUpload.file);
    formData.append('title', uploadSongMetadata.title.trim());
    if (uploadSongMetadata.artist.trim()) formData.append('artist', uploadSongMetadata.artist.trim());
    if (uploadSongMetadata.album.trim()) formData.append('album', uploadSongMetadata.album.trim());
    if (uploadSongMetadata.genre.trim()) formData.append('genre', uploadSongMetadata.genre.trim());
    try {
      const response = await fetch(`/web/admin/playlists/${pendingUpload.playlistType}/${pendingUpload.playlistId}/songs`, {
        method: 'POST', credentials: 'include', body: formData,
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'No se pudo subir la canción');
      const song: Song = result;
      if (pendingUpload.playlistType === 'global') {
        setPlaylists(current => current.map(item => item.type === 'global'
          ? { ...item, songCount: (item.songCount || 0) + 1 }
          : item));
        setGlobalRefreshKey(current => current + 1);
      } else {
        setPlaylists(current => current.map(item => item.type === pendingUpload.playlistType && item.id === pendingUpload.playlistId
          ? { ...item, songs: [...item.songs, song] }
          : item));
      }
      setPendingUpload(null);
      notify(`Canción añadida. Archivo: ${song.filename}`);
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : 'No se pudo subir la canción');
    } finally {
      setUploadingSong(false);
    }
  };

  const startEditingSong = (song: Song) => {
    setEditingSong(song);
    setSongMetadata({
      title: song.title,
      artist: song.artist || '',
      album: song.album || '',
      genre: song.genre || '',
    });
  };

  const editSong = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selected) return;
    if (!editingSong || !songMetadata.title.trim()) return;
    const previousFilename = editingSong.filename;
    const response = await fetch(`/web/admin/playlists/${selected.type}/${selected.id}/songs/${editingSong.id}`, {
      method: 'PUT',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: songMetadata.title.trim(),
        artist: songMetadata.artist.trim(),
        album: songMetadata.album.trim(),
        genre: songMetadata.genre.trim(),
      }),
    });
    if (!response.ok) {
      const result = await response.json().catch(() => ({}));
      return setError(result.error || 'No se pudieron guardar los metadatos');
    }
    const updated = await response.json();
    if (selected.type === 'global') {
      setGlobalSongs(current => current.map(song => song.id === updated.id ? updated : song));
      setGlobalRefreshKey(current => current + 1);
    } else {
      setPlaylists(current => current.map(item => item.type === selected.type && item.id === selected.id
        ? { ...item, songs: item.songs.map(currentSong => currentSong.id === editingSong.id ? updated : currentSong) }
        : item));
    }
    setEditingSong(null);
    notify(updated.filename && updated.filename !== previousFilename
      ? `Metadatos guardados. Archivo renombrado a ${updated.filename}.`
      : 'Metadatos de la canción actualizados.');
  };

  const deleteSong = async (song: Song) => {
    const confirmation = selected?.type === 'global'
      ? `¿Eliminar "${song.title}" de la biblioteca global y de todas las playlists?`
      : `¿Quitar "${song.title}" de esta playlist?`;
    if (!selected || !window.confirm(confirmation)) return;
    const response = await fetch(`/web/admin/playlists/${selected.type}/${selected.id}/songs/${song.id}`, { method: 'DELETE', credentials: 'include' });
    if (!response.ok) return setError('No se pudo eliminar la canción');
    if (selected.type === 'global') {
      setGlobalSongs(current => current.filter(currentSong => currentSong.id !== song.id));
      setPlaylists(current => current.map(item => item.type === 'global'
        ? { ...item, songCount: Math.max(0, (item.songCount || 0) - 1) }
        : item));
      setGlobalRefreshKey(current => current + 1);
    } else {
      setPlaylists(current => current.map(item => item.type === selected.type && item.id === selected.id
        ? { ...item, songs: item.songs.filter(currentSong => currentSong.id !== song.id) }
        : item));
    }
    notify('Canción eliminada del servidor.');
  };

  const linkFolderPlaylist = async () => {
    if (!selected || selected.type !== 'folder') return;
    const alreadyLinked = Boolean(selected.importedPlaylistId);
    if (!alreadyLinked && !targetUserId) {
      setError('Selecciona el usuario que recibirá la playlist.');
      return;
    }

    const confirmation = alreadyLinked
      ? 'La playlist ya está vinculada. Se repararán sus canciones y portada si hace falta, y se conservará la carpeta física de respaldo. ¿Continuar?'
      : `Se conservarán las ${selected.songs.length} canciones ya verificadas en global, se convertirá la portada a WebP y se creará la playlist para ${users.find(user => user.id === targetUserId)?.username || 'el usuario seleccionado'}. La carpeta física original se mantendrá como copia de seguridad. ¿Continuar?`;
    if (!window.confirm(confirmation)) return;

    setLinking(true);
    setLinkProgress({
      status: 'running',
      phase: 'link-preparing',
      totalFiles: 1,
      processedFiles: 0,
      elapsedSeconds: 0,
      etaSeconds: null,
    });
    setError('');
    try {
      const response = await fetch(`/web/admin/playlists/folder/${selected.id}/link`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(alreadyLinked ? {} : { userId: targetUserId, visibility }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'No se pudo vincular la playlist');
      setLinkProgress(current => current ? { ...current, status: 'complete', phase: 'complete', processedFiles: current.totalFiles, etaSeconds: 0 } : current);
      await load();
      setSelectedId(`manual:${result.playlist.id}`);
      notify(alreadyLinked
        ? 'Playlist vinculada reparada. La carpeta física original se conserva como copia de seguridad.'
        : 'Playlist virtual vinculada. La carpeta física original se conserva como copia de seguridad.');
    } catch (linkError) {
      setLinkProgress(current => current ? { ...current, status: 'error' } : current);
      setError(linkError instanceof Error ? linkError.message : 'No se pudo vincular la playlist');
    } finally {
      setLinking(false);
    }
  };

  const unlinkFolderPlaylist = async () => {
    if (!selected || selected.type !== 'folder' || !selected.importedPlaylistId) return;
    const confirmed = window.confirm(
      'Se eliminará la playlist virtual vinculada, su visibilidad y sus colaboradores para poder volver a vincularla. Se conservarán la colección de carpeta, los MP3 físicos y las canciones globales. Los cambios hechos solo en la playlist virtual se perderán. ¿Continuar?'
    );
    if (!confirmed) return;

    setUnlinking(true);
    setError('');
    try {
      const response = await fetch(`/web/admin/playlists/folder/${selected.id}/link`, {
        method: 'DELETE',
        credentials: 'include',
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'No se pudo eliminar el vínculo');
      await load();
      notify('Vínculo eliminado. La carpeta física y sus MP3 siguen conservados; ya puedes volver a vincularla.');
    } catch (unlinkError) {
      setError(unlinkError instanceof Error ? unlinkError.message : 'No se pudo eliminar el vínculo');
    } finally {
      setUnlinking(false);
    }
  };

  if (loading) return <div className="loading"><div className="spinner" />Cargando playlists...</div>;

  return (
    <div className="admin-playlists">
      <div className="admin-section-heading"><div><h2>Playlists</h2><p>Organiza nombres, portadas y canciones del catálogo.</p></div><div className="admin-count">{playlists.length} colecciones</div></div>
      {scanStatus?.status === 'running' && <div className="alert admin-scan-progress">
        <div className="admin-scan-progress-heading">
          <strong>{scanPhaseLabels[scanStatus.phase || ''] || 'Sincronizando biblioteca global'}</strong>
          <span>{scanStatus.processedFiles ?? 0} / {scanStatus.totalFiles ?? '…'} archivos{scanPercent !== null ? ` · ${scanPercent}%` : ''}</span>
        </div>
        <progress max={100} value={scanPercent ?? undefined} aria-label="Progreso de sincronización de biblioteca" />
        <small>Transcurrido: {formatDuration(scanStatus.elapsedSeconds)} · Restante aprox.: {formatDuration(scanStatus.etaSeconds)}</small>
      </div>}
      {scanStatus?.status === 'error' && <div className="alert alert-error">No se pudo terminar de sincronizar la biblioteca global{scanStatus.totalFiles !== null ? `: ${scanStatus.processedFiles ?? 0} de ${scanStatus.totalFiles} archivos procesados` : ''}. Revisa los registros del servidor. <button className="btn btn-secondary" onClick={load}>Reintentar</button></div>}
      {message && <div className="alert alert-success">{message}</div>}
      {error && <div className="alert alert-error">{error}</div>}
      <div className="playlist-workspace">
        <aside className="playlist-list">
          {playlists.map(playlist => {
            const key = `${playlist.type}:${playlist.id}`;
            return <button key={key} className={`playlist-list-item ${selectedId === key ? 'active' : ''}`} onClick={() => { setSelectedId(key); setName(playlist.name); setSearch(''); setGlobalPage(0); }}>
              <div className="playlist-thumb">{playlist.coverUrl ? <img src={playlist.coverUrl} alt="" loading="lazy" /> : <span>{playlist.type === 'folder' ? '▦' : '♪'}</span>}</div>
              <div><strong>{playlist.name}</strong><small>{playlist.type === 'global' ? 'Catálogo compartido' : playlist.type === 'folder' ? 'Colección antigua de carpeta' : 'Playlist manual'} · {playlist.songCount ?? playlist.songs.length} canciones</small></div>
            </button>;
          })}
          {!playlists.length && <div className="empty">No hay playlists todavía.</div>}
        </aside>
        {selected ? <section className="playlist-detail">
          <div className="playlist-detail-header">
            <div className="playlist-cover-large">{selected.coverUrl ? <img src={selected.coverUrl} alt="" /> : <span>♪</span>}</div>
            <div className="playlist-title-block"><h3>{selected.name}</h3><span>{selectedSongCount} canciones</span></div>
            <div className="playlist-actions">
              <button className="btn btn-secondary" onClick={exportMp3Filenames} disabled={exportingFilenames}>{exportingFilenames ? 'Generando CSV...' : 'Nombres MP3 (.csv)'}</button>
              {selected.type !== 'folder' && <label className="btn btn-primary upload-control">Subir canción<input type="file" accept=".mp3,.m4a,.wav,.flac,.ogg" onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) beginSongUpload(file); }} /></label>}
              {selected.type !== 'global' && <label className="btn btn-secondary upload-control">Cambiar portada<input type="file" accept="image/png,image/jpeg,image/webp" onChange={event => { const file = event.target.files?.[0]; if (file) upload(`/web/admin/playlists/${selected.type}/${selected.id}/cover`, file, 'Portada actualizada.').catch(error => setError(error.message)); }} /></label>}
            </div>
          </div>
          {selected.type !== 'global' && <div className="playlist-edit-row"><input className="input" value={name} onChange={event => setName(event.target.value)} /><button className="btn btn-primary" onClick={updatePlaylist} disabled={saving}>{saving ? 'Guardando...' : 'Guardar nombre'}</button></div>}
          {selected.type === 'folder' && <div className="folder-playlist-link">
            {selected.importedPlaylistId ? <>
              <div>
                <strong>Playlist ya vinculada</strong>
                <p>Asignada a {users.find(user => user.id === selected.importedUserId)?.username || 'un usuario'}. La carpeta física y sus MP3 se conservan como copia de seguridad.</p>
              </div>
              <button className="btn btn-primary" onClick={linkFolderPlaylist} disabled={linking || unlinking || scanStatus?.status !== 'complete'}>{linking ? 'Reparando...' : 'Reparar playlist'}</button>
              <button className="btn btn-secondary" onClick={unlinkFolderPlaylist} disabled={linking || unlinking}>{unlinking ? 'Eliminando vínculo...' : 'Eliminar vínculo y volver a vincular'}</button>
            </> : <>
              <div>
                <strong>Convertir playlist de carpeta en playlist de usuario</strong>
                <p>Se verificará cada audio contra global y se conservarán sus MP3 en la carpeta física como copia de seguridad.</p>
              </div>
              <label>Usuario
                <select className="input" value={targetUserId} onChange={event => setTargetUserId(event.target.value)}>
                  <option value="">Selecciona un usuario</option>
                  {users.map(user => <option key={user.id} value={user.id}>{user.username}</option>)}
                </select>
              </label>
              <label>Visibilidad
                <select className="input" value={visibility} onChange={event => setVisibility(event.target.value as 'private' | 'public')}>
                  <option value="private">Privada</option>
                  <option value="public">Pública</option>
                </select>
              </label>
              <button className="btn btn-primary" onClick={linkFolderPlaylist} disabled={linking || unlinking || !users.length || scanStatus?.status !== 'complete'}>{linking ? 'Vinculando...' : 'Vincular con usuario'}</button>
            </>}
            {(linking || linkProgress?.status === 'error') && <div className="admin-scan-progress folder-link-progress" role="status" aria-live="polite">
              <div className="admin-scan-progress-heading">
                <strong>{scanPhaseLabels[linkProgress?.phase || ''] || 'Vinculando playlist'}</strong>
                <span>{linkProgress?.processedFiles ?? 0} / {linkProgress?.totalFiles ?? '…'} archivos{linkPercent !== null ? ` · ${linkPercent}%` : ''}</span>
              </div>
              <progress max={100} value={linkPercent ?? undefined} aria-label="Progreso de vinculación de playlist" />
              <small>Transcurrido: {formatDuration(linkProgress?.elapsedSeconds ?? 0)} · Restante aprox.: {formatDuration(linkProgress?.etaSeconds ?? null)}</small>
            </div>}
          </div>}
          <div className="playlist-songs-toolbar"><strong>Canciones</strong><input className="input" placeholder="Filtrar canciones..." value={search} onChange={event => { setSearch(event.target.value); setGlobalPage(0); }} /></div>
          <div className="admin-song-list">
            {visibleSongs.map(song => <div className="admin-song-row" key={song.id}>
              <div className="song-cover-small">{song.coverUrl ? <img src={song.coverUrl} alt="" loading="lazy" /> : <span>♪</span>}</div>
              <div className="admin-song-info"><strong>{song.title}</strong><span>{song.artist || 'Artista desconocido'}{song.album ? ` · ${song.album}` : ''}{song.genre ? ` · ${song.genre}` : ''}</span></div>
              <label className="icon-action" title="Subir portada"><span>▧</span><input type="file" accept="image/png,image/jpeg,image/webp" onChange={event => { const file = event.target.files?.[0]; if (file) upload(`/web/admin/playlists/${selected.type}/${selected.id}/songs/${song.id}/cover`, file, 'Portada de canción actualizada.').catch(error => setError(error.message)); }} /></label>
              <button className="icon-action" title="Editar metadatos" onClick={() => startEditingSong(song)}>✎</button>
              <button className="icon-action danger" title="Eliminar canción" onClick={() => deleteSong(song)}>×</button>
            </div>)}
            {selected.type === 'global' && globalSongsLoading && !visibleSongs.length && <div className="empty">Cargando canciones globales...</div>}
            {selected.type !== 'global' && !visibleSongs.length && <div className="empty">No hay canciones que mostrar.</div>}
            {selected.type === 'global' && !globalSongsLoading && !visibleSongs.length && <div className="empty">No hay canciones que mostrar.</div>}
          </div>
          {selected.type === 'global' && <div className="admin-song-pagination">
            <span>{globalResultCount.toLocaleString('es')} resultados · página {globalPage + 1} de {Math.max(1, Math.ceil(globalResultCount / globalPageSize))}</span>
            <div>
              <button className="btn btn-secondary" onClick={() => setGlobalPage(page => Math.max(0, page - 1))} disabled={globalPage === 0 || globalSongsLoading}>Anterior</button>
              <button className="btn btn-secondary" onClick={() => setGlobalPage(page => page + 1)} disabled={(globalPage + 1) * globalPageSize >= globalResultCount || globalSongsLoading}>Siguiente</button>
            </div>
          </div>}
        </section> : <div className="empty playlist-empty">Selecciona una playlist para comenzar.</div>}
      </div>
      {pendingUpload && <div className="admin-modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget && !uploadingSong) setPendingUpload(null); }}>
        <form className="admin-metadata-modal" onSubmit={uploadSong} aria-labelledby="admin-upload-title">
          <h3 id="admin-upload-title">Datos de la canción</h3>
          <p className="admin-muted">Se guardarán en la biblioteca. Los campos opcionales vacíos conservan los metadatos incluidos en el audio cuando existan. Si es MP3, el archivo se renombrará como artista - título.mp3.</p>
          <label>Título<input className="input" autoFocus maxLength={500} value={uploadSongMetadata.title} onChange={event => setUploadSongMetadata(current => ({ ...current, title: event.target.value }))} required /></label>
          <label>Artista<input className="input" maxLength={255} value={uploadSongMetadata.artist} onChange={event => setUploadSongMetadata(current => ({ ...current, artist: event.target.value }))} /></label>
          <label>Álbum<input className="input" maxLength={255} value={uploadSongMetadata.album} onChange={event => setUploadSongMetadata(current => ({ ...current, album: event.target.value }))} /></label>
          <label>Género<input className="input" maxLength={255} placeholder="Reggaetón, trap" value={uploadSongMetadata.genre} onChange={event => setUploadSongMetadata(current => ({ ...current, genre: event.target.value }))} /></label>
          <div className="admin-metadata-actions">
            <button type="button" className="btn btn-secondary" onClick={() => setPendingUpload(null)} disabled={uploadingSong}>Cancelar</button>
            <button type="submit" className="btn btn-primary" disabled={uploadingSong}>{uploadingSong ? 'Subiendo...' : 'Subir canción'}</button>
          </div>
        </form>
      </div>}
      {editingSong && <div className="admin-modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setEditingSong(null); }}>
        <form className="admin-metadata-modal" onSubmit={editSong} aria-labelledby="admin-metadata-title">
          <h3 id="admin-metadata-title">Editar canción</h3>
          <label>Título<input className="input" autoFocus maxLength={500} value={songMetadata.title} onChange={event => setSongMetadata(current => ({ ...current, title: event.target.value }))} required /></label>
          <label>Artista<input className="input" maxLength={255} value={songMetadata.artist} onChange={event => setSongMetadata(current => ({ ...current, artist: event.target.value }))} /></label>
          <label>Álbum<input className="input" maxLength={255} value={songMetadata.album} onChange={event => setSongMetadata(current => ({ ...current, album: event.target.value }))} /></label>
          <label>Género<input className="input" maxLength={255} placeholder="Reggaetón, trap" value={songMetadata.genre} onChange={event => setSongMetadata(current => ({ ...current, genre: event.target.value }))} /></label>
          <div className="admin-metadata-actions">
            <button type="button" className="btn btn-secondary" onClick={() => setEditingSong(null)}>Cancelar</button>
            <button type="submit" className="btn btn-primary">Guardar cambios</button>
          </div>
        </form>
      </div>}
    </div>
  );
}

export default function AdminPanelPage({ user, onLogin, onLogout }: { user: AdminUser | null; onLogin: (user: AdminUser) => void; onLogout: () => void }) {
  const navigate = useNavigate();
  const { section: sectionSlug } = useParams();

  const tabs: Array<{ id: Section; label: string; slug: string }> = [
    { id: 'overview', label: 'Resumen', slug: '' },
    { id: 'playlists', label: 'Playlists', slug: 'playlists' },
    { id: 'stats', label: 'Stats totales', slug: 'estadisticas' },
    { id: 'users', label: 'Usuarios', slug: 'usuarios' },
    { id: 'apis', label: 'APIs de bots', slug: 'apis' },
    { id: 'achievements', label: 'Logros', slug: 'logros' },
    { id: 'version', label: 'Versiones', slug: 'versiones' },
    { id: 'notices', label: 'Avisos de estado', slug: 'avisos' },
    { id: 'tasks', label: 'Tareas', slug: 'tareas' },
    { id: 'wrapped', label: 'Wrapped', slug: 'wrapped' },
  ];
  const section = tabs.find(tab => tab.slug === sectionSlug)?.id ?? 'overview';

  useEffect(() => {
    if (user?.role === 'superadmin' && sectionSlug && !tabs.some(tab => tab.slug === sectionSlug)) {
      navigate('/panel-admin', { replace: true });
    }
  }, [navigate, sectionSlug, user]);

  if (!user) return <AdminLogin onLogin={onLogin} />;
  if (user.role !== 'superadmin') return <div className="admin-denied"><h1>Acceso restringido</h1><p>Esta zona sólo está disponible para el super administrador.</p><button className="btn btn-secondary" onClick={() => { onLogout(); navigate('/login'); }}>Volver</button></div>;

  return <div className="admin-shell">
    <aside className="admin-sidebar">
      <div className="admin-sidebar-brand"><img className="admin-brand-mark" src="/logo.png" alt="YFitops" /><span>Administración</span></div>
      <div className="admin-sidebar-rule" />
      <nav aria-label="Secciones de administración">{tabs.map(tab => <button key={tab.id} type="button" aria-current={section === tab.id ? 'page' : undefined} className={section === tab.id ? 'active' : ''} onClick={() => navigate(tab.slug ? `/panel-admin/${tab.slug}` : '/panel-admin')}>{tab.label}</button>)}</nav>
      <button className="admin-exit" onClick={() => { onLogout(); navigate('/login'); }}>Cerrar sesión</button>
    </aside>
    <main className="admin-main">
      <header className="admin-topbar"><h1>{tabs.find(tab => tab.id === section)?.label}</h1><div className="admin-user-chip">{user.username}</div></header>
      {section === 'overview' && <div className="admin-overview"><div className="admin-hero"><h2>Administración de YFitops</h2><p>Gestiona la biblioteca, las cuentas y la configuración del servicio.</p><button className="btn btn-primary" onClick={() => navigate('/panel-admin/playlists')}>Abrir playlists</button></div><nav className="admin-quick-grid" aria-label="Accesos de administración">{tabs.slice(1).map(tab => <button key={tab.id} className="admin-quick-card" onClick={() => navigate(`/panel-admin/${tab.slug}`)}>{tab.label}<span>Abrir sección</span></button>)}</nav></div>}
      {section === 'playlists' && <PlaylistManager />}
      {section === 'stats' && <StatsPage user={user} scope="global" />}
      {section === 'users' && <UsersPage user={user} />}
      {section === 'apis' && <ApiKeysPage user={user} />}
      {section === 'achievements' && <AchievementsPage user={user} />}
      {section === 'version' && <VersionPage />}
      {section === 'notices' && <NoticeManager />}
      {section === 'tasks' && <TaskManager />}
      {section === 'wrapped' && <WrappedAdminPage />}
    </main>
  </div>;
}
