import { useState, useEffect } from 'react';

interface UsersPageProps {
  user: { username: string; role: 'superadmin' | 'user' };
}

interface User {
  id: string;
  username: string;
  suspended: boolean;
  suspendedAt?: string | null;
}

type PendingUserAction =
  | { type: 'reset-password'; target: User }
  | { type: 'creator-permission'; target: User; enabled: boolean }
  | { type: 'suspension'; target: User; suspended: boolean };

interface UserStats {
  totalListeningSeconds: number;
  totalHours: number;
  year: number;
  yearListeningSeconds: number;
  yearListeningHours: number;
  totalSongsPlayed: number;
  favoritesCount: number;
  currentStreak: number;
  mostPlayedSong: { id: string; title: string; artist: string; playCount: number } | null;
  mostPlayedPlaylist: { id: string; type: string; name: string; playCount: number } | null;
  mostPlayedArtist: { name: string; playCount: number } | null;
  mostPlayedGenre: { name: string; playCount: number } | null;
  achievementsUnlocked: number;
  achievementsTotal: number;
}

export default function UsersPage({ user }: UsersPageProps) {
  const [users, setUsers] = useState<User[]>([]);
  const [creatorUserIds, setCreatorUserIds] = useState<string[]>([]);
  const [creatorPermissionSaving, setCreatorPermissionSaving] = useState<string | null>(null);
  const [suspensionSavingId, setSuspensionSavingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [newUsername, setNewUsername] = useState('');
  const [creating, setCreating] = useState(false);
  const [temporaryCredential, setTemporaryCredential] = useState<{ username: string; password: string } | null>(null);
  const [statsFor, setStatsFor] = useState<User | null>(null);
  const [stats, setStats] = useState<UserStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<User | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteWarning, setDeleteWarning] = useState('');
  const [pendingAction, setPendingAction] = useState<PendingUserAction | null>(null);
  const [actionSaving, setActionSaving] = useState(false);

  useEffect(() => {
    if (!deleteTarget) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !deleting) setDeleteTarget(null);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [deleteTarget, deleting]);

  useEffect(() => {
    if (!pendingAction) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !actionSaving) setPendingAction(null);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [pendingAction, actionSaving]);

  useEffect(() => {
    Promise.all([
      fetch('/web/users', { credentials: 'include' }),
      fetch('/web/admin/creators/permissions', { credentials: 'include' }),
    ])
      .then(async ([usersResponse, permissionsResponse]) => {
        const [userData, permissionData] = await Promise.all([
          usersResponse.ok ? usersResponse.json() : Promise.reject(new Error('Error al cargar usuarios')),
          permissionsResponse.ok ? permissionsResponse.json() : Promise.reject(new Error('Error al cargar permisos de creador')),
        ]);
        setUsers(userData);
        setCreatorUserIds(permissionData.userIds || []);
      })
      .catch(() => setError('No se pudieron cargar los usuarios'))
      .finally(() => setLoading(false));
  }, []);

  const toggleCreatorPermission = async (target: User, enabled: boolean) => {
    setCreatorPermissionSaving(target.id);
    setError('');
    try {
      const response = await fetch(`/web/admin/users/${encodeURIComponent(target.id)}/creator-permission`, {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'No se pudo cambiar el permiso de creador');
      setCreatorUserIds(previous => enabled
        ? [...new Set([...previous, target.id])]
        : previous.filter(id => id !== target.id));
      return true;
    } catch (permissionError) {
      setError(permissionError instanceof Error ? permissionError.message : 'No se pudo cambiar el permiso de creador');
      return false;
    } finally {
      setCreatorPermissionSaving(null);
    }
  };

  const toggleSuspension = async (target: User, suspended: boolean) => {
    const action = suspended ? 'suspend' : 'unsuspend';
    const verb = suspended ? 'suspender' : 'reactivar';
    setSuspensionSavingId(target.id);
    setError('');
    try {
      const response = await fetch(`/web/users/${encodeURIComponent(target.id)}/${action}`, {
        method: 'POST',
        credentials: 'include',
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || `No se pudo ${verb} la cuenta`);
      setUsers(previous => previous.map(item => item.id === target.id
        ? { ...item, suspended, suspendedAt: suspended ? data.suspendedAt || new Date().toISOString() : null }
        : item));
      return true;
    } catch (suspensionError) {
      setError(suspensionError instanceof Error ? suspensionError.message : `No se pudo ${verb} la cuenta`);
      return false;
    } finally {
      setSuspensionSavingId(null);
    }
  };

  const handleAddUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setError('');
    try {
      const res = await fetch('/web/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: newUsername })
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Error al crear usuario');
      }
      const newUser = await res.json();
      setUsers(prev => [...prev, { ...newUser, suspended: false }]);
      setNewUsername('');
      setTemporaryCredential({ username: newUser.username, password: newUser.temporaryPassword });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error desconocido');
    } finally {
      setCreating(false);
    }
  };

  const resetPassword = async (target: User) => {
    setError('');
    try {
      const response = await fetch(`/web/users/${encodeURIComponent(target.id)}/reset-password`, {
        method: 'POST',
        credentials: 'include',
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'No se pudo restablecer la contraseña');
      setTemporaryCredential({ username: data.username, password: data.temporaryPassword });
      return true;
    } catch (resetError) {
      setError(resetError instanceof Error ? resetError.message : 'No se pudo restablecer la contraseña');
      return false;
    }
  };

  const requestUserAction = (action: PendingUserAction) => {
    setError('');
    setPendingAction(action);
  };

  const confirmUserAction = async () => {
    if (!pendingAction || actionSaving) return;
    setActionSaving(true);
    let succeeded = false;
    try {
      if (pendingAction.type === 'reset-password') {
        succeeded = await resetPassword(pendingAction.target);
      } else if (pendingAction.type === 'creator-permission') {
        succeeded = await toggleCreatorPermission(pendingAction.target, pendingAction.enabled);
      } else {
        succeeded = await toggleSuspension(pendingAction.target, pendingAction.suspended);
      }
      if (succeeded) setPendingAction(null);
    } finally {
      setActionSaving(false);
    }
  };

  const copyTemporaryPassword = async () => {
    if (!temporaryCredential) return;
    try {
      await navigator.clipboard.writeText(temporaryCredential.password);
    } catch {
      setError('No se pudo copiar la contraseña. Selecciónala y cópiala manualmente.');
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setError('');
    setDeleteWarning('');
    try {
      const response = await fetch(`/web/users/${encodeURIComponent(deleteTarget.id)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'No se pudo eliminar el usuario');
      setUsers(prev => prev.filter(item => item.id !== deleteTarget.id));
      setDeleteTarget(null);
      if (Array.isArray(data.cleanupWarnings) && data.cleanupWarnings.length > 0) {
        setDeleteWarning('La cuenta se eliminó, pero no se pudieron borrar algunos archivos asociados. Revisa los registros del servidor.');
      }
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : 'Error al eliminar usuario');
    } finally {
      setDeleting(false);
    }
  };

  const viewStats = async (u: User) => {
    setStatsFor(u);
    setStats(null);
    setStatsLoading(true);
    try {
      const res = await fetch(`/web/users/${u.id}/stats`, { credentials: 'include' });
      if (!res.ok) throw new Error('No se pudieron cargar las estadísticas');
      setStats(await res.json());
    } catch {
      setError('No se pudieron cargar las estadísticas de este usuario');
      setStatsFor(null);
    } finally {
      setStatsLoading(false);
    }
  };

  if (loading) return <div className="loading"><div className="spinner" />Cargando usuarios...</div>;

  const actionDetails = pendingAction?.type === 'reset-password'
    ? {
      title: 'Restablecer contraseña',
      description: `Se generará una contraseña temporal nueva para ${pendingAction.target.username} y se cerrarán sus sesiones abiertas.`,
      confirmLabel: 'Generar contraseña',
      danger: false,
    }
    : pendingAction?.type === 'creator-permission'
      ? {
        title: pendingAction.enabled ? 'Dar permiso de Creator' : 'Revocar permiso de Creator',
        description: pendingAction.enabled
          ? `${pendingAction.target.username} podrá subir canciones a YFitops Creators.`
          : `Se quitará a ${pendingAction.target.username} el permiso para subir canciones en YFitops Creators.`,
        confirmLabel: pendingAction.enabled ? 'Dar permiso' : 'Revocar permiso',
        danger: !pendingAction.enabled,
      }
      : pendingAction
        ? {
          title: pendingAction.suspended ? 'Suspender cuenta' : 'Reactivar cuenta',
          description: pendingAction.suspended
            ? `La cuenta de ${pendingAction.target.username} quedará suspendida y se cerrarán sus sesiones abiertas.`
            : `La cuenta de ${pendingAction.target.username} volverá a estar activa.`,
          confirmLabel: pendingAction.suspended ? 'Suspender cuenta' : 'Reactivar cuenta',
          danger: pendingAction.suspended,
        }
        : null;

  return (
    <div className="page">
      <div className="page-header">
        <div className="page-title">Usuarios</div>
        <div className="page-subtitle">{users.length} usuarios registrados</div>
      </div>

      {error && !pendingAction && !temporaryCredential && !deleteTarget && <div className="alert alert-error" role="alert">{error}</div>}
      {deleteWarning && <div className="alert alert-error" role="status">{deleteWarning}</div>}

      <div className="card" style={{ marginBottom: '1.5rem' }}>
        <div className="card-title">Nuevo usuario</div>
        <form onSubmit={handleAddUser} className="form-row" style={{ marginTop: '0.75rem' }}>
          <input
            className="input"
            type="text"
            placeholder="Nombre de usuario"
            value={newUsername}
            onChange={e => setNewUsername(e.target.value)}
            required
          />
          <button className="btn btn-primary" type="submit" disabled={creating}>
            {creating ? 'Creando...' : 'Crear y generar clave temporal'}
          </button>
        </form>
        <p className="page-subtitle" style={{ marginTop: '0.75rem' }}>La clave temporal se muestra una sola vez. El usuario tendrá que cambiarla al entrar desde cualquier app.</p>
      </div>

      {statsFor && (
        <div className="card" style={{ marginBottom: '1.5rem' }}>
          <div className="card-title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span>Estadísticas de {statsFor.username}</span>
            <button className="btn btn-secondary" onClick={() => setStatsFor(null)} style={{ padding: '0.35rem 0.8rem', fontSize: '0.78rem' }}>
              Cerrar
            </button>
          </div>
          {statsLoading || !stats ? (
            <div className="loading" style={{ padding: '1.5rem 0' }}><div className="spinner" />Cargando...</div>
          ) : (
            <>
              <div className="stat-grid" style={{ marginTop: '1rem' }}>
                <div className="stat-card">
                  <div className="stat-label">Horas escuchadas · histórico</div>
                  <div className="stat-value">{stats.totalHours}</div>
                </div>
                <div className="stat-card">
                  <div className="stat-label">Horas escuchadas · {stats.year}</div>
                  <div className="stat-value">{stats.yearListeningHours}</div>
                </div>
                <div className="stat-card">
                  <div className="stat-label">Canciones reproducidas</div>
                  <div className="stat-value">{stats.totalSongsPlayed}</div>
                </div>
                <div className="stat-card">
                  <div className="stat-label">Canciones favoritas</div>
                  <div className="stat-value">{stats.favoritesCount.toLocaleString('es')}</div>
                </div>
                <div className="stat-card">
                  <div className="stat-label">Racha actual</div>
                  <div className="stat-value">{stats.currentStreak}<span className="stat-unit"> días</span></div>
                </div>
                <div className="stat-card">
                  <div className="stat-label">Logros desbloqueados</div>
                  <div className="stat-value">{stats.achievementsUnlocked}<span className="stat-unit">/{stats.achievementsTotal}</span></div>
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem', marginTop: '1rem' }}>
                <div className="card" style={{ background: 'var(--bg-2)' }}>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-3)', marginBottom: 4 }}>Canción más escuchada</div>
                  {stats.mostPlayedSong ? (
                    <div>
                      <div style={{ fontWeight: 600 }}>{stats.mostPlayedSong.title}</div>
                      <div style={{ fontSize: '0.82rem', color: 'var(--text-2)' }}>
                        {stats.mostPlayedSong.artist} · {stats.mostPlayedSong.playCount} reproducciones
                      </div>
                    </div>
                  ) : <div style={{ color: 'var(--text-3)' }}>Sin datos todavía</div>}
                </div>
                <div className="card" style={{ background: 'var(--bg-2)' }}>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-3)', marginBottom: 4 }}>Playlist más escuchada</div>
                  {stats.mostPlayedPlaylist ? (
                    <div>
                      <div style={{ fontWeight: 600 }}>{stats.mostPlayedPlaylist.name}</div>
                      <div style={{ fontSize: '0.82rem', color: 'var(--text-2)' }}>
                        {stats.mostPlayedPlaylist.playCount} reproducciones
                      </div>
                    </div>
                  ) : <div style={{ color: 'var(--text-3)' }}>Sin datos todavía</div>}
                </div>
                <div className="card" style={{ background: 'var(--bg-2)' }}>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-3)', marginBottom: 4 }}>Artista más escuchado</div>
                  {stats.mostPlayedArtist ? (
                    <div>
                      <div style={{ fontWeight: 600 }}>{stats.mostPlayedArtist.name}</div>
                      <div style={{ fontSize: '0.82rem', color: 'var(--text-2)' }}>
                        {stats.mostPlayedArtist.playCount.toLocaleString('es')} reproducciones
                      </div>
                    </div>
                  ) : <div style={{ color: 'var(--text-3)' }}>Sin datos todavía</div>}
                </div>
                <div className="card" style={{ background: 'var(--bg-2)' }}>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-3)', marginBottom: 4 }}>Género más escuchado</div>
                  {stats.mostPlayedGenre ? (
                    <div>
                      <div style={{ fontWeight: 600 }}>{stats.mostPlayedGenre.name}</div>
                      <div style={{ fontSize: '0.82rem', color: 'var(--text-2)' }}>
                        {stats.mostPlayedGenre.playCount.toLocaleString('es')} reproducciones
                      </div>
                    </div>
                  ) : <div style={{ color: 'var(--text-3)' }}>Sin datos todavía</div>}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {users.length === 0 ? (
        <div className="empty">No hay usuarios registrados</div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Usuario</th>
                <th>Estado</th>
                <th>ID</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {users.map(u => (
                <tr key={u.id}>
                  <td style={{ fontWeight: 500 }}>{u.username}</td>
                  <td>
                    <span style={{
                      color: u.suspended ? 'var(--red)' : 'var(--accent)',
                      fontWeight: 600,
                    }}>
                      {u.suspended ? 'Suspendida' : 'Activa'}
                    </span>
                    {u.suspendedAt && (
                      <small style={{ display: 'block', color: 'var(--text-3)', marginTop: 3 }}>
                        Desde {new Date(u.suspendedAt).toLocaleDateString('es')}
                      </small>
                    )}
                  </td>
                  <td className="td-mono">{u.id}</td>
                  <td style={{ textAlign: 'right' }}>
                    <button
                      className="btn btn-secondary"
                      onClick={() => requestUserAction({ type: 'reset-password', target: u })}
                      style={{ padding: '0.4rem 0.9rem', fontSize: '0.78rem', marginRight: 6 }}
                    >
                      Restablecer contraseña
                    </button>
                    <button
                      className="btn btn-secondary"
                      onClick={() => viewStats(u)}
                      style={{ padding: '0.4rem 0.9rem', fontSize: '0.78rem', marginRight: 6 }}
                    >
                      Ver stats
                    </button>
                    <button
                      className="btn btn-secondary"
                      onClick={() => requestUserAction({
                        type: 'creator-permission',
                        target: u,
                        enabled: !creatorUserIds.includes(u.id),
                      })}
                      disabled={creatorPermissionSaving === u.id}
                      style={{ padding: '0.4rem 0.9rem', fontSize: '0.78rem', marginRight: 6 }}
                    >
                      {creatorPermissionSaving === u.id
                        ? 'Guardando...'
                        : creatorUserIds.includes(u.id) ? 'Revocar Creator' : 'Dar permiso Creator'}
                    </button>
                    <button
                      className={u.suspended ? 'btn btn-primary' : 'btn btn-secondary'}
                      onClick={() => requestUserAction({ type: 'suspension', target: u, suspended: !u.suspended })}
                      disabled={suspensionSavingId === u.id
                        || (!u.suspended && u.username.toLocaleLowerCase() === user.username.toLocaleLowerCase())}
                      title={u.username.toLocaleLowerCase() === user.username.toLocaleLowerCase() && !u.suspended
                        ? 'No puedes suspender tu propia cuenta'
                        : undefined}
                      style={{ padding: '0.4rem 0.9rem', fontSize: '0.78rem', marginRight: 6 }}
                    >
                      {suspensionSavingId === u.id
                        ? 'Guardando...'
                        : u.suspended ? 'Reactivar cuenta' : 'Suspender cuenta'}
                    </button>
                    <button
                      className="btn btn-danger"
                      onClick={() => setDeleteTarget(u)}
                      disabled={u.username.toLocaleLowerCase() === user.username.toLocaleLowerCase()}
                      title={u.username.toLocaleLowerCase() === user.username.toLocaleLowerCase() ? 'No puedes eliminar tu propia cuenta' : undefined}
                      style={{ padding: '0.4rem 0.9rem', fontSize: '0.78rem' }}
                    >
                      Eliminar
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {pendingAction && actionDetails && (
        <div
          className="admin-modal-backdrop"
          role="presentation"
          onMouseDown={event => {
            if (event.target === event.currentTarget && !actionSaving) setPendingAction(null);
          }}
        >
          <section className="admin-metadata-modal" role="dialog" aria-modal="true" aria-labelledby="user-action-title" aria-describedby="user-action-description">
            <h3 id="user-action-title">{actionDetails.title}</h3>
            <p className="admin-muted" id="user-action-description">{actionDetails.description}</p>
            {error && <div className="alert alert-error" role="alert">{error}</div>}
            <div className="admin-metadata-actions">
              <button
                type="button"
                className="btn btn-secondary"
                autoFocus
                disabled={actionSaving}
                onClick={() => setPendingAction(null)}
              >
                Cancelar
              </button>
              <button
                type="button"
                className={actionDetails.danger ? 'btn btn-danger' : 'btn btn-primary'}
                disabled={actionSaving}
                onClick={confirmUserAction}
              >
                {actionSaving ? 'Procesando...' : actionDetails.confirmLabel}
              </button>
            </div>
          </section>
        </div>
      )}
      {temporaryCredential && (
        <div className="admin-modal-backdrop" role="presentation" onMouseDown={event => {
          if (event.target === event.currentTarget) setTemporaryCredential(null);
        }}>
          <section className="admin-metadata-modal" role="dialog" aria-modal="true" aria-labelledby="temporary-password-title">
            <h3 id="temporary-password-title">Acceso de {temporaryCredential.username}</h3>
            {error && <div className="alert alert-error" role="alert">{error}</div>}
            <p className="admin-muted">Esta clave temporal solo se muestra una vez.</p>
            <p>Entrégale esta clave al usuario por un canal seguro. Al iniciar sesión se le pedirá crear una contraseña nueva.</p>
            <input className="input" type="text" readOnly value={temporaryCredential.password} onFocus={event => event.currentTarget.select()} />
            <div className="admin-metadata-actions">
              <button type="button" className="btn btn-secondary" onClick={copyTemporaryPassword}>Copiar</button>
              <button type="button" className="btn btn-primary" onClick={() => setTemporaryCredential(null)}>Hecho</button>
            </div>
          </section>
        </div>
      )}
      {deleteTarget && (
        <div
          className="admin-modal-backdrop"
          role="presentation"
          onMouseDown={event => {
            if (event.target === event.currentTarget && !deleting) setDeleteTarget(null);
          }}
        >
          <section className="admin-metadata-modal account-delete-modal" role="dialog" aria-modal="true" aria-labelledby="delete-account-title">
            <div className="account-delete-eyebrow">YFITOPS · ACCIÓN IRREVERSIBLE</div>
            <div className="account-delete-icon" aria-hidden="true">!</div>
            <h3 id="delete-account-title">¿Estás seguro?</h3>
            {error && <div className="alert alert-error" role="alert">{error}</div>}
            <p>
              Al aceptar eliminarás toda la información de este usuario
              (<strong>{deleteTarget.username}</strong>), incluidas sus playlists,
              favoritos, historial, estadísticas y perfil. Esta acción no se puede deshacer.
            </p>
            <div className="admin-metadata-actions">
              <button
                type="button"
                className="btn btn-secondary"
                autoFocus
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
              >
                Cancelar
              </button>
              <button type="button" className="btn btn-danger" disabled={deleting} onClick={handleDelete}>
                {deleting ? 'Eliminando...' : 'Sí, estoy seguro'}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}