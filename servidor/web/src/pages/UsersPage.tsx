import { useState, useEffect } from 'react';

interface UsersPageProps {
  user: { username: string; role: 'superadmin' | 'user' };
}

interface User {
  id: string;
  username: string;
}

interface UserStats {
  totalListeningSeconds: number;
  totalHours: number;
  totalSongsPlayed: number;
  currentStreak: number;
  mostPlayedSong: { id: string; title: string; artist: string; playCount: number } | null;
  mostPlayedPlaylist: { id: string; type: string; name: string; playCount: number } | null;
  achievementsUnlocked: number;
  achievementsTotal: number;
}

export default function UsersPage({ user }: UsersPageProps) {
  const [users, setUsers] = useState<User[]>([]);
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

  useEffect(() => {
    if (!deleteTarget) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !deleting) setDeleteTarget(null);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [deleteTarget, deleting]);

  useEffect(() => {
    fetch('/web/users')
      .then(r => r.ok ? r.json() : Promise.reject('Error'))
      .then(setUsers)
      .catch(() => setError('No se pudieron cargar los usuarios'))
      .finally(() => setLoading(false));
  }, []);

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
      setUsers(prev => [...prev, newUser]);
      setNewUsername('');
      setTemporaryCredential({ username: newUser.username, password: newUser.temporaryPassword });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error desconocido');
    } finally {
      setCreating(false);
    }
  };

  const resetPassword = async (target: User) => {
    if (!window.confirm(`¿Generar una contraseña temporal nueva para ${target.username}? Las sesiones abiertas se cerrarán.`)) return;
    setError('');
    try {
      const response = await fetch(`/web/users/${encodeURIComponent(target.id)}/reset-password`, {
        method: 'POST',
        credentials: 'include',
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'No se pudo restablecer la contraseña');
      setTemporaryCredential({ username: data.username, password: data.temporaryPassword });
    } catch (resetError) {
      setError(resetError instanceof Error ? resetError.message : 'No se pudo restablecer la contraseña');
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

  return (
    <div className="page">
      <div className="page-header">
        <div className="page-title">Usuarios</div>
        <div className="page-subtitle">{users.length} usuarios registrados</div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}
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
                  <div className="stat-label">Horas escuchadas</div>
                  <div className="stat-value">{stats.totalHours}</div>
                </div>
                <div className="stat-card">
                  <div className="stat-label">Canciones reproducidas</div>
                  <div className="stat-value">{stats.totalSongsPlayed}</div>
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
                <th>ID</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {users.map(u => (
                <tr key={u.id}>
                  <td style={{ fontWeight: 500 }}>{u.username}</td>
                  <td className="td-mono">{u.id}</td>
                  <td style={{ textAlign: 'right' }}>
                    <button
                      className="btn btn-secondary"
                      onClick={() => resetPassword(u)}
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
      {temporaryCredential && (
        <div className="admin-modal-backdrop" role="presentation" onMouseDown={event => {
          if (event.target === event.currentTarget) setTemporaryCredential(null);
        }}>
          <section className="admin-metadata-modal" role="dialog" aria-modal="true" aria-labelledby="temporary-password-title">
            <h3 id="temporary-password-title">Acceso de {temporaryCredential.username}</h3>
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