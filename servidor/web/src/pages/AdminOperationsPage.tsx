import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';

type Service = { id: string; name: string };
type NoticeUpdate = { status: string; message: string; createdAt: string };
type Notice = {
  id: string;
  title: string;
  service: string;
  serviceName: string;
  severity: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  updates: NoticeUpdate[];
};
type Task = {
  id: string;
  type: 'library-sync' | 'folder-playlist-sync' | 'artwork-refresh' | 'missing-cover-fill' | 'wrapped-precompile-all' | 'batch-upload' | 'mp3-rename-import';
  state: string;
  progress?: { current: number; total: number };
  details?: unknown;
  startedAt?: string | null;
  completedAt?: string | null;
};
type NoticeForm = { title: string; service: string; severity: string; status: string; message: string };
type PlaylistCsvPreview = {
  total: number;
  matched: number;
  canLink: boolean;
  unresolved: Array<{ rowNumber: number; title: string; artist: string; reason: string; matches: Array<{ title: string; artist: string }> }>;
};

const emptyForm: NoticeForm = { title: '', service: '', severity: 'minor', status: 'investigating', message: '' };
const taskTypes: Array<{ value: Task['type']; label: string; description: string }> = [
  { value: 'library-sync', label: 'Sincronizar biblioteca', description: 'Actualiza el catálogo musical.' },
  { value: 'folder-playlist-sync', label: 'Sincronizar playlists de carpetas', description: 'Actualiza las playlists vinculadas a carpetas.' },
  { value: 'artwork-refresh', label: 'Actualizar portadas', description: 'Vuelve a procesar las portadas del catálogo.' },
  { value: 'missing-cover-fill', label: 'Completar portadas faltantes', description: 'Busca y asigna portadas solo a canciones sin imagen. Se pausa automáticamente si un proveedor limita las consultas.' },
];

async function responseError(response: Response, fallback: string) {
  const body = await response.json().catch(() => ({}));
  return body.error || fallback;
}

function dateLabel(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function durationLabel(seconds: number | null) {
  if (seconds === null) return 'calculando…';
  const total = Math.max(0, Math.round(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const remainder = total % 60;
  if (hours) return `${hours} h ${minutes} min`;
  if (minutes) return `${minutes} min ${remainder} s`;
  return `${remainder} s`;
}

function taskLabel(type: Task['type']) {
  if (type === 'batch-upload') return 'Carga por lotes';
  if (type === 'mp3-rename-import') return 'Actualización de nombres y géneros';
  if (type === 'wrapped-precompile-all') return 'Precompilación de Wrapped';
  return taskTypes.find(task => task.value === type)?.label || type;
}

function isTaskActive(state: string) {
  return !['completed', 'complete', 'failed', 'cancelled', 'canceled', 'resolved', 'done', 'success', 'succeeded'].includes(state.toLowerCase());
}

function taskStateLabel(state: string) {
  const labels: Record<string, string> = {
    queued: 'En cola',
    running: 'En curso',
    pausing: 'Pausando',
    paused: 'Pausada',
    cancelling: 'Deteniendo',
    cancelled: 'Detenida',
    completed: 'Completada',
    failed: 'Error',
  };
  return labels[state.toLowerCase()] || state;
}

export function NoticeManager() {
  const [services, setServices] = useState<Service[]>([]);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [form, setForm] = useState<NoticeForm>(emptyForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [updateId, setUpdateId] = useState('');
  const [updateMessage, setUpdateMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    try {
      const response = await fetch('/web/admin/notices', { credentials: 'include' });
      if (!response.ok) throw new Error(await responseError(response, 'No se pudieron cargar los avisos.'));
      const data = await response.json();
      setServices(data.services || []);
      setNotices(data.notices || []);
      setError('');
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Error al cargar los avisos.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const notify = (text: string) => {
    setMessage(text);
    window.setTimeout(() => setMessage(''), 4000);
  };

  const startEdit = (notice: Notice) => {
    setEditingId(notice.id);
    setForm({ title: notice.title, service: notice.service, severity: notice.severity, status: notice.status, message: '' });
    setError('');
  };

  const cancelEdit = () => {
    setEditingId(null);
    setForm({ ...emptyForm, service: services[0]?.id || '' });
  };

  const submitNotice = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      const editing = editingId !== null;
      const response = await fetch(editing ? `/web/admin/notices/${encodeURIComponent(editingId)}` : '/web/admin/notices', {
        method: editing ? 'PUT' : 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editing
          ? { title: form.title.trim(), service: form.service, severity: form.severity }
          : { title: form.title.trim(), service: form.service, severity: form.severity, status: form.status, message: form.message.trim() }),
      });
      if (!response.ok) throw new Error(await responseError(response, 'No se pudo guardar el aviso.'));
      notify(editing ? 'Aviso actualizado.' : 'Aviso publicado.');
      cancelEdit();
      await load();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'No se pudo guardar el aviso.');
    } finally {
      setSaving(false);
    }
  };

  const postUpdate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!updateId || !updateMessage.trim()) return;
    setSaving(true);
    setError('');
    try {
      const response = await fetch(`/web/admin/notices/${encodeURIComponent(updateId)}/updates`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: form.status, message: updateMessage.trim() }),
      });
      if (!response.ok) throw new Error(await responseError(response, 'No se pudo publicar la actualización.'));
      setUpdateMessage('');
      setUpdateId('');
      notify(form.status === 'resolved' ? 'Incidencia resuelta.' : 'Actualización publicada.');
      await load();
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : 'No se pudo publicar la actualización.');
    } finally {
      setSaving(false);
    }
  };

  const deleteNotice = async (notice: Notice) => {
    if (!window.confirm(`¿Eliminar el aviso “${notice.title}”?`)) return;
    setError('');
    try {
      const response = await fetch(`/web/admin/notices/${encodeURIComponent(notice.id)}`, { method: 'DELETE', credentials: 'include' });
      if (!response.ok) throw new Error(await responseError(response, 'No se pudo eliminar el aviso.'));
      if (editingId === notice.id) cancelEdit();
      notify('Aviso eliminado.');
      await load();
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : 'No se pudo eliminar el aviso.');
    }
  };

  useEffect(() => {
    if (!form.service && services[0]) setForm(current => ({ ...current, service: services[0].id }));
  }, [form.service, services]);

  return <section className="ops-workspace" aria-labelledby="notice-manager-title">
    <div className="admin-section-heading">
      <div><h2 id="notice-manager-title">Avisos de estado</h2><p>Publica incidencias y mantenimientos visibles en la página de estado.</p></div>
      <button type="button" className="btn btn-secondary" onClick={() => void load()} disabled={loading}>Actualizar lista</button>
    </div>
    {error && <div className="alert alert-error" role="alert">{error}</div>}
    {message && <div className="ops-success" role="status">{message}</div>}
    <div className="ops-notice-layout">
      <form className="ops-form ops-panel" onSubmit={submitNotice} aria-labelledby="notice-form-title">
        <h3 id="notice-form-title">{editingId ? 'Editar aviso' : 'Publicar aviso'}</h3>
        <label htmlFor="notice-title">Título</label>
        <input id="notice-title" className="input" value={form.title} maxLength={200} required onChange={event => setForm(current => ({ ...current, title: event.target.value }))} />
        <label htmlFor="notice-service">Servicio</label>
        <select id="notice-service" className="input" value={form.service} required onChange={event => setForm(current => ({ ...current, service: event.target.value }))}>
          <option value="" disabled>Selecciona un servicio</option>
          {services.map(service => <option key={service.id} value={service.id}>{service.name}</option>)}
        </select>
        <label htmlFor="notice-severity">Severidad</label>
        <select id="notice-severity" className="input" value={form.severity} onChange={event => setForm(current => ({ ...current, severity: event.target.value }))}>
          <option value="critical">Crítica</option><option value="major">Alta</option><option value="minor">Menor</option><option value="maintenance">Mantenimiento</option>
        </select>
        {!editingId && <>
          <label htmlFor="notice-status">Estado inicial</label>
          <select id="notice-status" className="input" value={form.status} onChange={event => setForm(current => ({ ...current, status: event.target.value }))}>
            <option value="investigating">Investigando</option><option value="identified">Identificada</option><option value="monitoring">En seguimiento</option>
          </select>
          <label htmlFor="notice-message">Mensaje inicial</label>
          <textarea id="notice-message" className="input ops-textarea" value={form.message} required maxLength={4000} onChange={event => setForm(current => ({ ...current, message: event.target.value }))} />
        </>}
        <div className="ops-form-actions">
          {editingId && <button type="button" className="btn btn-secondary" onClick={cancelEdit}>Cancelar</button>}
          <button type="submit" className="btn btn-primary" disabled={saving || !services.length}>{saving ? 'Guardando…' : editingId ? 'Guardar cambios' : 'Publicar aviso'}</button>
        </div>
        {!services.length && !loading && <p className="admin-muted">No hay servicios disponibles para asociar.</p>}
      </form>

      <div className="ops-notice-list" aria-label="Avisos publicados">
        {loading && <p className="admin-muted" role="status">Cargando avisos…</p>}
        {!loading && notices.length === 0 && <p className="ops-empty">Aún no hay avisos publicados.</p>}
        {notices.map(notice => <article className="ops-notice-item" key={notice.id}>
          <div className="ops-notice-item-heading"><div><span className="ops-notice-service">{notice.serviceName}</span><h3>{notice.title}</h3></div><span className="ops-state">{notice.status}</span></div>
          <p className="admin-muted">Severidad: {notice.severity} · Actualizado: {dateLabel(notice.updatedAt)}</p>
          {notice.updates?.length > 0 && <p className="ops-update-preview">{notice.updates[notice.updates.length - 1].message}</p>}
          <div className="ops-item-actions">
            <button type="button" className="btn btn-secondary" onClick={() => startEdit(notice)}>Editar</button>
            {notice.status !== 'resolved' && <button type="button" className="btn btn-secondary" onClick={() => { setUpdateId(notice.id); setForm(current => ({ ...current, status: 'resolved' })); setUpdateMessage('El servicio se ha restablecido.'); }}>Resolver</button>}
            <button type="button" className="btn btn-danger" onClick={() => void deleteNotice(notice)}>Eliminar</button>
          </div>
        </article>)}
      </div>
    </div>

    {updateId && <form className="ops-update-form ops-panel" onSubmit={postUpdate} aria-labelledby="notice-update-title">
      <div><h3 id="notice-update-title">Publicar actualización</h3><p className="admin-muted">{notices.find(notice => notice.id === updateId)?.title}</p></div>
      <label htmlFor="update-status">Nuevo estado</label>
      <select id="update-status" className="input" value={form.status} onChange={event => setForm(current => ({ ...current, status: event.target.value }))}>
        <option value="investigating">Investigando</option><option value="identified">Identificada</option><option value="monitoring">En seguimiento</option><option value="resolved">Resuelta</option>
      </select>
      <label htmlFor="update-message">Mensaje de actualización</label>
      <textarea id="update-message" className="input ops-textarea" value={updateMessage} required maxLength={4000} onChange={event => setUpdateMessage(event.target.value)} />
      <div className="ops-form-actions"><button type="button" className="btn btn-secondary" onClick={() => setUpdateId('')}>Cancelar</button><button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Publicando…' : 'Publicar actualización'}</button></div>
    </form>}
  </section>;
}

type MaintenanceStatus = { active: boolean; reason: string; scheduledAt: string | null };

function localDateTimeValue(value: string | null) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export function MaintenanceManager() {
  const [status, setStatus] = useState<MaintenanceStatus>({ active: false, reason: '', scheduledAt: null });
  const [scheduledAtInput, setScheduledAtInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    try {
      const response = await fetch('/web/admin/maintenance', { credentials: 'include' });
      if (!response.ok) throw new Error(await responseError(response, 'No se pudo cargar la configuración de mantenimiento.'));
      const data = await response.json() as MaintenanceStatus;
      setStatus(data);
      setScheduledAtInput(localDateTimeValue(data.scheduledAt));
      setError('');
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'No se pudo cargar la configuración de mantenimiento.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const persist = async (nextStatus: MaintenanceStatus, successMessage: string) => {
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const response = await fetch('/web/admin/maintenance', {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(nextStatus),
      });
      if (!response.ok) throw new Error(await responseError(response, 'No se pudo guardar el mantenimiento.'));
      const updated = await response.json() as MaintenanceStatus;
      setStatus(updated);
      setScheduledAtInput(localDateTimeValue(updated.scheduledAt));
      setMessage(successMessage);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'No se pudo guardar el mantenimiento.');
    } finally {
      setSaving(false);
    }
  };

  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setMessage('');
    const scheduledDate = scheduledAtInput ? new Date(scheduledAtInput) : null;
    if (scheduledDate && Number.isNaN(scheduledDate.getTime())) {
      setError('La fecha programada no es válida.');
      return;
    }
    void persist({
      ...status,
      scheduledAt: scheduledDate ? scheduledDate.toISOString() : null,
    }, 'Configuración de mantenimiento guardada.');
  };

  const disableMaintenance = () => {
    void persist({ ...status, active: false }, 'Modo mantenimiento desactivado; el aviso programado se conserva.');
  };

  const cancelScheduledMaintenance = () => {
    void persist({ ...status, scheduledAt: null }, 'Aviso de mantenimiento programado cancelado.');
  };

  return <section className="ops-workspace" aria-labelledby="maintenance-manager-title">
    <div className="admin-section-heading">
      <div>
        <h2 id="maintenance-manager-title">Mantenimiento del servicio</h2>
        <p>El modo activo bloquea el uso de las aplicaciones para las cuentas normales. Un aviso programado solo informa de la fecha y permite seguir usando el servicio.</p>
      </div>
      <button type="button" className="btn btn-secondary" onClick={() => void load()} disabled={loading || saving}>Actualizar</button>
    </div>
    {error && <div className="alert alert-error" role="alert">{error}</div>}
    {message && <div className="ops-success" role="status">{message}</div>}
    <form className="ops-form ops-panel" onSubmit={save} aria-label="Configuración de mantenimiento">
      <label className="ops-toggle-row">
        <input
          type="checkbox"
          checked={status.active}
          disabled={loading || saving}
          onChange={event => setStatus(current => ({ ...current, active: event.target.checked }))}
        />
        <span><strong>Activar modo mantenimiento</strong><small>Impide que las cuentas normales inicien sesión o usen las aplicaciones.</small></span>
      </label>
      <label htmlFor="maintenance-reason">Motivo (opcional)</label>
      <textarea
        id="maintenance-reason"
        className="input ops-textarea"
        value={status.reason}
        maxLength={500}
        disabled={loading || saving}
        onChange={event => setStatus(current => ({ ...current, reason: event.target.value }))}
      />
      <label htmlFor="maintenance-scheduled-at">Fecha y hora del aviso programado (opcional)</label>
      <input
        id="maintenance-scheduled-at"
        className="input"
        type="datetime-local"
        value={scheduledAtInput}
        disabled={loading || saving}
        onChange={event => setScheduledAtInput(event.target.value)}
      />
      {status.scheduledAt && <p className="admin-muted">Aviso actual: {dateLabel(status.scheduledAt)}. El aviso programado no activa el modo mantenimiento automáticamente.</p>}
      <div className="ops-form-actions">
        <button type="submit" className="btn btn-primary" disabled={loading || saving}>
          {saving ? 'Guardando…' : 'Guardar configuración'}
        </button>
        {status.active && <button
          type="button"
          className="btn btn-secondary"
          disabled={loading || saving}
          onClick={disableMaintenance}
        >
          Desactivar mantenimiento
        </button>}
        {(status.scheduledAt || scheduledAtInput) && <button
          type="button"
          className="btn btn-secondary"
          disabled={loading || saving}
          onClick={cancelScheduledMaintenance}
        >
          Cancelar aviso programado
        </button>}
      </div>
      {status.active && <p className="ops-upload-error" role="status">El servicio está en mantenimiento para las cuentas normales.</p>}
    </form>
  </section>;
}

export function TaskManager() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const tasksRef = useRef<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState<Task['type'] | null>(null);
  const [uploadFiles, setUploadFiles] = useState<File[]>([]);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [uploadError, setUploadError] = useState('');
  const [uploadMessage, setUploadMessage] = useState('');
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const [renameCsv, setRenameCsv] = useState<File | null>(null);
  const [renameUploadProgress, setRenameUploadProgress] = useState<number | null>(null);
  const [renameUploadError, setRenameUploadError] = useState('');
  const [renameUploadMessage, setRenameUploadMessage] = useState('');
  const [renameTaskId, setRenameTaskId] = useState<string | null>(null);
  const renameCsvInputRef = useRef<HTMLInputElement>(null);
  const [playlistCsv, setPlaylistCsv] = useState<File | null>(null);
  const [playlistCsvPreview, setPlaylistCsvPreview] = useState<PlaylistCsvPreview | null>(null);
  const [playlistCsvUsers, setPlaylistCsvUsers] = useState<Array<{ id: string; username: string }>>([]);
  const [playlistCsvUserId, setPlaylistCsvUserId] = useState('');
  const [playlistCsvName, setPlaylistCsvName] = useState('');
  const [playlistCsvBusy, setPlaylistCsvBusy] = useState(false);
  const [playlistCsvError, setPlaylistCsvError] = useState('');
  const [playlistCsvMessage, setPlaylistCsvMessage] = useState('');
  const playlistCsvInputRef = useRef<HTMLInputElement>(null);
  const taskListRef = useRef<HTMLDivElement>(null);
  const [controllingTaskId, setControllingTaskId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const loadTasks = useCallback(async () => {
    try {
      const response = await fetch('/web/admin/tasks', { credentials: 'include' });
      if (!response.ok) throw new Error(await responseError(response, 'No se pudieron cargar las tareas.'));
      const data = await response.json();
      const taskList: Task[] = Array.isArray(data) ? data : data.tasks || [];
      tasksRef.current = taskList;
      setTasks(taskList);
      setError('');
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Error al cargar las tareas.');
    } finally {
      setLoading(false);
    }
  }, []);

  const pollActiveTasks = useCallback(async () => {
    const activeTasks = tasksRef.current.filter(task => isTaskActive(task.state));
    const updates = await Promise.all(activeTasks.map(async task => {
      try {
        const response = await fetch(`/web/admin/tasks/${encodeURIComponent(task.id)}`, { credentials: 'include' });
        return response.ok ? await response.json() as Task : null;
      } catch {
        return null;
      }
    }));
    const updatedById = new Map(updates.filter((task): task is Task => task !== null).map(task => [task.id, task]));
    if (updatedById.size) {
      setTasks(current => {
        const next = current.map(task => updatedById.get(task.id) || task);
        tasksRef.current = next;
        return next;
      });
    }
  }, []);

  const controlTask = async (task: Task, action: 'pause' | 'resume' | 'stop') => {
    if (action === 'stop' && !window.confirm('¿Detener esta tarea? Los cambios ya aplicados se conservarán y no se revertirán.')) return;
    setControllingTaskId(task.id);
    setError('');
    try {
      const response = await fetch(`/web/admin/tasks/${encodeURIComponent(task.id)}/control`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      if (!response.ok) throw new Error(await responseError(response, 'No se pudo controlar la tarea.'));
      const updatedTask: Task = await response.json();
      setTasks(current => {
        const next = current.map(item => item.id === updatedTask.id ? updatedTask : item);
        tasksRef.current = next;
        return next;
      });
    } catch (controlError) {
      setError(controlError instanceof Error ? controlError.message : 'No se pudo controlar la tarea.');
    } finally {
      setControllingTaskId(null);
    }
  };

  useEffect(() => {
    void loadTasks();
    const timer = window.setInterval(() => { void pollActiveTasks(); }, 5000);
    return () => window.clearInterval(timer);
  }, [loadTasks, pollActiveTasks]);

  useEffect(() => {
    let active = true;
    fetch('/web/users', { credentials: 'include' })
      .then(async response => {
        if (!response.ok) throw new Error(await responseError(response, 'No se pudieron cargar los usuarios.'));
        return response.json() as Promise<Array<{ id: string; username: string }>>;
      })
      .then(users => {
        if (!active) return;
        setPlaylistCsvUsers(users);
        setPlaylistCsvUserId(current => current || users[0]?.id || '');
      })
      .catch(loadError => {
        if (active) setPlaylistCsvError(loadError instanceof Error ? loadError.message : 'No se pudieron cargar los usuarios.');
      });
    return () => { active = false; };
  }, []);

  const startTask = async (type: Task['type']) => {
    setStarting(type);
    setError('');
    setMessage('');
    try {
      const response = await fetch('/web/admin/tasks', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type }),
      });
      if (!response.ok) throw new Error(await responseError(response, 'No se pudo iniciar la tarea.'));
      const task: Task = await response.json();
      setTasks(current => {
        const next = [task, ...current.filter(item => item.id !== task.id)];
        tasksRef.current = next;
        return next;
      });
      setMessage(`${taskLabel(task.type)} iniciada.`);
      await loadTasks();
    } catch (startError) {
      setError(startError instanceof Error ? startError.message : 'No se pudo iniciar la tarea.');
    } finally {
      setStarting(null);
    }
  };

  const selectUploadFiles = (files: FileList | null) => {
    const selected = files ? Array.from(files) : [];
    setUploadError('');
    setUploadMessage('');
    if (selected.length > 20) {
      setUploadFiles([]);
      setUploadError('Selecciona como máximo 20 archivos de audio por lote.');
      return;
    }
    if (selected.some(file => file.type && !file.type.startsWith('audio/'))) {
      setUploadFiles([]);
      setUploadError('Todos los archivos seleccionados deben ser archivos de audio.');
      return;
    }
    setUploadFiles(selected);
  };

  const uploadBatch = async () => {
    if (uploadFiles.length < 1 || uploadFiles.length > 20) {
      setUploadError('Selecciona entre 1 y 20 archivos de audio.');
      return;
    }

    setStarting('batch-upload');
    setUploadError('');
    setUploadMessage('');
    setUploadProgress(0);
    setError('');
    setMessage('');
    try {
      const body = new FormData();
      uploadFiles.forEach(file => body.append('audio', file));
      const task = await new Promise<Task>((resolve, reject) => {
        const request = new XMLHttpRequest();
        request.open('POST', '/web/admin/tasks/uploads');
        request.withCredentials = true;
        request.upload.addEventListener('progress', event => {
          if (event.lengthComputable) setUploadProgress(Math.round((event.loaded / event.total) * 100));
        });
        request.addEventListener('load', () => {
          if (request.status < 200 || request.status >= 300) {
            let responseErrorMessage = 'No se pudo subir el lote.';
            try {
              const response = JSON.parse(request.responseText);
              responseErrorMessage = response.error || responseErrorMessage;
            } catch {
              // Keep the readable fallback when the server response is not JSON.
            }
            reject(new Error(responseErrorMessage));
            return;
          }
          try {
            resolve(JSON.parse(request.responseText) as Task);
          } catch {
            reject(new Error('El servidor devolvió una respuesta de tarea no válida.'));
          }
        });
        request.addEventListener('error', () => reject(new Error('Error de red durante la carga. Comprueba tu conexión e inténtalo de nuevo.')));
        request.addEventListener('abort', () => reject(new Error('La carga se interrumpió antes de completarse.')));
        request.send(body);
      });
      setUploadProgress(100);
      setTasks(current => {
        const next = [task, ...current.filter(item => item.id !== task.id)];
        tasksRef.current = next;
        return next;
      });
      setUploadFiles([]);
      if (uploadInputRef.current) uploadInputRef.current.value = '';
      setUploadMessage(`${uploadFiles.length} archivos recibidos. La tarea ya está en seguimiento.`);
      await loadTasks();
    } catch (uploadFailure) {
      setUploadError(uploadFailure instanceof Error ? uploadFailure.message : 'No se pudo completar la carga.');
      setUploadProgress(null);
    } finally {
      setStarting(null);
    }
  };

  const selectRenameCsv = (file: File | null) => {
    setRenameUploadError('');
    setRenameUploadMessage('');
    if (file && (!file.name.toLowerCase().endsWith('.csv') || file.size > 2 * 1024 * 1024)) {
      setRenameCsv(null);
      setRenameUploadError('Selecciona un CSV de hasta 2 MB.');
      return;
    }
    setRenameCsv(file);
  };

  const uploadRenameCsv = async () => {
    if (!renameCsv) {
      setRenameUploadError('Selecciona el CSV de corrección.');
      return;
    }

    setStarting('mp3-rename-import');
    setRenameUploadError('');
    setRenameUploadMessage('');
    setRenameUploadProgress(0);
    setError('');
    setMessage('');
    try {
      const body = new FormData();
      body.append('csv', renameCsv);
      const task = await new Promise<Task>((resolve, reject) => {
        const request = new XMLHttpRequest();
        request.open('POST', '/web/admin/tasks/mp3-renames');
        request.withCredentials = true;
        request.upload.addEventListener('progress', event => {
          if (event.lengthComputable) setRenameUploadProgress(Math.round((event.loaded / event.total) * 100));
        });
        request.addEventListener('load', () => {
          if (request.status < 200 || request.status >= 300) {
            let requestError = 'No se pudo procesar el CSV.';
            try {
              const response = JSON.parse(request.responseText);
              requestError = response.error || requestError;
            } catch {
              // Keep the readable fallback when the server response is not JSON.
            }
            reject(new Error(requestError));
            return;
          }
          try {
            resolve(JSON.parse(request.responseText) as Task);
          } catch {
            reject(new Error('El servidor devolvió una respuesta de tarea no válida.'));
          }
        });
        request.addEventListener('error', () => reject(new Error('Error de red durante la carga. Comprueba tu conexión e inténtalo de nuevo.')));
        request.addEventListener('abort', () => reject(new Error('La carga se interrumpió antes de completarse.')));
        request.send(body);
      });
      setRenameUploadProgress(100);
      setTasks(current => {
        const next = [task, ...current.filter(item => item.id !== task.id)];
        tasksRef.current = next;
        return next;
      });
      setRenameTaskId(task.id);
      setRenameCsv(null);
      if (renameCsvInputRef.current) renameCsvInputRef.current.value = '';
      setRenameUploadMessage('CSV recibido. Te llevo a Actividad de tareas para que veas el progreso.');
      await loadTasks();
      window.setTimeout(() => scrollToTaskProgress(task.id), 0);
    } catch (uploadFailure) {
      setRenameUploadError(uploadFailure instanceof Error ? uploadFailure.message : 'No se pudo procesar el CSV.');
      setRenameUploadProgress(null);
    } finally {
      setStarting(null);
    }
  };

  const selectPlaylistCsv = (file: File | null) => {
    setPlaylistCsvError('');
    setPlaylistCsvMessage('');
    setPlaylistCsvPreview(null);
    if (file && (!file.name.toLowerCase().endsWith('.csv') || file.size > 2 * 1024 * 1024)) {
      setPlaylistCsv(null);
      setPlaylistCsvError('Selecciona un CSV de hasta 2 MB.');
      return;
    }
    setPlaylistCsv(file);
    if (file) setPlaylistCsvName(file.name.replace(/\.csv$/i, '').trim());
  };

  const previewPlaylistCsv = async () => {
    if (!playlistCsv) return;
    setPlaylistCsvBusy(true);
    setPlaylistCsvError('');
    setPlaylistCsvMessage('');
    setPlaylistCsvPreview(null);
    try {
      const body = new FormData();
      body.append('csv', playlistCsv);
      const response = await fetch('/web/admin/tasks/playlist-user-link/preview', {
        method: 'POST',
        credentials: 'include',
        body,
      });
      if (!response.ok) throw new Error(await responseError(response, 'No se pudo analizar el CSV.'));
      setPlaylistCsvPreview(await response.json() as PlaylistCsvPreview);
    } catch (previewError) {
      setPlaylistCsvError(previewError instanceof Error ? previewError.message : 'No se pudo analizar el CSV.');
    } finally {
      setPlaylistCsvBusy(false);
    }
  };

  const linkPlaylistCsv = async () => {
    if (!playlistCsv || !playlistCsvPreview?.canLink || !playlistCsvUserId || !playlistCsvName.trim()) return;
    setPlaylistCsvBusy(true);
    setPlaylistCsvError('');
    setPlaylistCsvMessage('');
    try {
      const body = new FormData();
      body.append('csv', playlistCsv);
      body.append('userId', playlistCsvUserId);
      body.append('name', playlistCsvName.trim());
      const response = await fetch('/web/admin/tasks/playlist-user-link', {
        method: 'POST',
        credentials: 'include',
        body,
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'No se pudo vincular la playlist.');
      const omitted = result.omittedCount ? `; se omitieron ${result.omittedCount} filas sin coincidencia única` : '';
      setPlaylistCsvMessage(`Playlist «${result.name}» creada con ${result.songCount} canciones${omitted}.`);
      setPlaylistCsv(null);
      setPlaylistCsvPreview(null);
      if (playlistCsvInputRef.current) playlistCsvInputRef.current.value = '';
    } catch (linkError) {
      setPlaylistCsvError(linkError instanceof Error ? linkError.message : 'No se pudo vincular la playlist.');
    } finally {
      setPlaylistCsvBusy(false);
    }
  };

  const scrollToTaskProgress = (taskId: string | null = renameTaskId) => {
    taskListRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    if (taskId) {
      window.setTimeout(() => {
        document.getElementById(`admin-task-${taskId}`)?.focus({ preventScroll: true });
      }, 250);
    }
  };

  return <div className="ops-workspace">
    <MaintenanceManager />
    <section aria-labelledby="task-manager-title">
    <div className="admin-section-heading">
      <div><h2 id="task-manager-title">Tareas</h2><p>Inicia procesos del servidor y consulta su avance. El estado se actualiza automáticamente.</p></div>
      <button type="button" className="btn btn-secondary" onClick={() => void loadTasks()} disabled={loading}>Actualizar</button>
    </div>
    {error && <div className="alert alert-error" role="alert">{error}</div>}
    {message && <div className="ops-success" role="status">{message}</div>}
    <section className="ops-upload-panel ops-panel" aria-labelledby="playlist-user-link-title">
      <div>
        <h3 id="playlist-user-link-title">Vinculación de playlist con usuario</h3>
        <p className="admin-muted">Importa las canciones identificadas de la biblioteca global y crea una playlist virtual en la cuenta elegida. No copia los MP3; las filas sin coincidencia única se omiten.</p>
        <p className="ops-upload-hint">CSV UTF-8 separado por punto y coma: <code>canciones;artistas</code>, seguido de una fila por canción. Se comprueba título y artista sin distinguir mayúsculas, tildes ni espacios repetidos.</p>
      </div>
      <label htmlFor="playlist-user-link-csv">CSV de canciones (máximo 2 MB)</label>
      <input
        id="playlist-user-link-csv"
        ref={playlistCsvInputRef}
        className="input ops-file-input"
        type="file"
        accept=".csv,text/csv"
        disabled={playlistCsvBusy}
        onChange={event => selectPlaylistCsv(event.target.files?.[0] || null)}
      />
      {playlistCsv && <p className="ops-file-summary">{playlistCsv.name} · {(playlistCsv.size / 1024).toFixed(1)} KB</p>}
      <label htmlFor="playlist-user-link-name">Nombre de la playlist</label>
      <input id="playlist-user-link-name" className="input" value={playlistCsvName} maxLength={255} onChange={event => setPlaylistCsvName(event.target.value)} />
      <label htmlFor="playlist-user-link-user">Usuario</label>
      <select id="playlist-user-link-user" className="input" value={playlistCsvUserId} onChange={event => setPlaylistCsvUserId(event.target.value)}>
        {playlistCsvUsers.map(user => <option key={user.id} value={user.id}>{user.username}</option>)}
      </select>
      {playlistCsvError && <p className="ops-upload-error" role="alert">{playlistCsvError}</p>}
      {playlistCsvMessage && <p className="ops-upload-message" role="status">{playlistCsvMessage}</p>}
      {playlistCsvPreview && <div className="ops-upload-hint" role="status">
        <strong>{playlistCsvPreview.matched} de {playlistCsvPreview.total} canciones identificadas.</strong>
        {playlistCsvPreview.unresolved.length > 0 && <p>Se añadirán las canciones identificadas y se omitirán las {playlistCsvPreview.unresolved.length} filas que requieren revisión.</p>}
        {playlistCsvPreview.unresolved.length > 0 && <details open>
          <summary>Revisar {playlistCsvPreview.unresolved.length} filas sin coincidencia única</summary>
          <ul>{playlistCsvPreview.unresolved.map(row => <li key={`${row.rowNumber}-${row.title}`}>
            Fila {row.rowNumber}: {row.title} — {row.artist}
            {row.reason === 'ambiguous' ? ` (${row.matches.map(song => `${song.title} — ${song.artist}`).join('; ')})` : ' (no encontrada en global)'}
          </li>)}</ul>
        </details>}
      </div>}
      <div className="ops-form-actions">
        <button type="button" className="btn btn-secondary" onClick={() => void previewPlaylistCsv()} disabled={playlistCsvBusy || !playlistCsv}>
          {playlistCsvBusy && !playlistCsvPreview ? 'Analizando…' : 'Comprobar CSV'}
        </button>
        <button type="button" className="btn btn-primary" onClick={() => void linkPlaylistCsv()} disabled={playlistCsvBusy || !playlistCsvPreview?.canLink || !playlistCsvUserId || !playlistCsvName.trim()}>
          {playlistCsvBusy && playlistCsvPreview ? 'Vinculando…' : 'Vincular playlist'}
        </button>
      </div>
    </section>
    <section className="ops-upload-panel ops-panel" aria-labelledby="mp3-rename-title">
      <div>
        <h3 id="mp3-rename-title">Actualizar nombres y géneros MP3</h3>
        <p className="admin-muted">
          Sube <strong>correccion_mp3.csv</strong>. El servidor renombra los archivos, actualiza el género en la
          base de datos y elimina al final los archivos indicados en <strong>eliminar</strong>. No se modifican
          los nombres ni los archivos en las filas que solo actualizan el género.
        </p>
        <p className="ops-upload-hint">
          La primera fila debe ser <code>nombreantiguo;nombrenuevo;generoantiguo;generonuevo;eliminar</code> o
          <code>generoantiguo;generonuevo</code>. Para cambiar solo
          el género, rellena nombre antiguo y género nuevo; el género antiguo es opcional y sirve para comprobar
          el valor actual. Para renombrar, rellena también nombre nuevo; para borrar, solo <code>eliminar</code>.
          Para unificar un género en toda la biblioteca, sube un CSV de dos columnas
          <code>generoantiguo;generonuevo</code>; cada alias se reemplaza en todas las canciones y sus playlists.
        </p>
      </div>
      <label htmlFor="mp3-rename-csv">CSV de corrección (máximo 2 MB)</label>
      <input
        id="mp3-rename-csv"
        ref={renameCsvInputRef}
        className="input ops-file-input"
        type="file"
        accept=".csv,text/csv"
        disabled={starting !== null}
        onChange={event => selectRenameCsv(event.target.files?.[0] || null)}
      />
      {renameCsv && <p className="ops-file-summary" aria-live="polite">
        {renameCsv.name} · {(renameCsv.size / 1024).toFixed(1)} KB
      </p>}
      {renameUploadError && <p className="ops-upload-error" role="alert">{renameUploadError}</p>}
      {renameUploadProgress !== null && <div className="ops-upload-progress" role="status" aria-live="polite">
        <div className="ops-progress-label">
          <span>{renameUploadProgress < 100 ? 'Subiendo CSV…' : 'CSV recibido'}</span><span>{renameUploadProgress}%</span>
        </div>
        <progress value={renameUploadProgress} max={100} aria-label="Progreso de carga del CSV" />
      </div>}
      {renameUploadMessage && <>
        <p className="ops-upload-message" role="status">{renameUploadMessage}</p>
        <button type="button" className="btn btn-secondary" onClick={() => scrollToTaskProgress()}>
          Ver progreso de la tarea
        </button>
      </>}
      <button type="button" className="btn btn-primary" onClick={() => void uploadRenameCsv()} disabled={starting !== null || !renameCsv}>
        {starting === 'mp3-rename-import' ? 'Subiendo CSV…' : 'Procesar correcciones'}
      </button>
    </section>
    <section className="ops-upload-panel ops-panel" aria-labelledby="batch-upload-title">
      <div>
        <h3 id="batch-upload-title">Añadir canciones a la biblioteca</h3>
        <p className="admin-muted">
          Elige de 1 a 20 archivos de audio (MP3, M4A, WAV, FLAC u OGG).
          Se envían al servidor y una tarea los procesa para incorporarlos al
          catálogo. No se crea ninguna playlist.
        </p>
        <p className="ops-upload-hint">
          La barra indica cuánto falta para enviar los archivos; después,
          consulta «Actividad de tareas» para seguir su procesamiento.
        </p>
      </div>
      <label htmlFor="batch-audio-files">Archivos que quieres añadir</label>
      <input
        id="batch-audio-files"
        ref={uploadInputRef}
        className="input ops-file-input"
        type="file"
        accept="audio/*"
        multiple
        disabled={starting !== null}
        onChange={event => selectUploadFiles(event.target.files)}
      />
      {uploadFiles.length > 0 && <p className="ops-file-summary" aria-live="polite">
        {uploadFiles.length} de 20 archivos seleccionados · {(uploadFiles.reduce((sum, file) => sum + file.size, 0) / (1024 * 1024)).toFixed(1)} MB
      </p>}
      {uploadError && <p className="ops-upload-error" role="alert">{uploadError}</p>}
      {uploadProgress !== null && <div className="ops-upload-progress" role="status" aria-live="polite">
        <div className="ops-progress-label"><span>{uploadProgress < 100 ? 'Subiendo archivos…' : 'Carga completada'}</span><span>{uploadProgress}%</span></div>
        <progress value={uploadProgress} max={100} aria-label="Progreso de carga de archivos" />
      </div>}
      {uploadMessage && <p className="ops-upload-message" role="status">{uploadMessage}</p>}
      <button type="button" className="btn btn-primary" onClick={() => void uploadBatch()} disabled={starting !== null || uploadFiles.length === 0}>
        {starting === 'batch-upload' ? 'Enviando canciones…' : 'Enviar canciones'}
      </button>
    </section>
    <div className="ops-task-actions">
      {taskTypes.map(task => <article className="ops-task-action ops-panel" key={task.value}>
        <h3>{task.label}</h3><p className="admin-muted">{task.description}</p>
        <button type="button" className="btn btn-primary" onClick={() => void startTask(task.value)} disabled={starting !== null}>
          {starting === task.value ? 'Iniciando…' : 'Iniciar tarea'}
        </button>
      </article>)}
    </div>
    <div className="ops-task-list" id="admin-task-activity" ref={taskListRef}>
      <h3>Actividad de tareas</h3>
      {renameTaskId && <p className="ops-upload-hint">El progreso del CSV se muestra aquí y se actualiza automáticamente.</p>}
      {loading && <p className="admin-muted" role="status">Cargando tareas…</p>}
      {!loading && tasks.length === 0 && <p className="ops-empty">Todavía no hay tareas registradas.</p>}
      {tasks.map(task => {
        const current = Math.max(0, task.progress?.current || 0);
        const total = Math.max(0, task.progress?.total || 0);
        const percent = total ? Math.min(100, Math.round((current / total) * 100)) : 0;
        const active = isTaskActive(task.state);
        const details = task.details && typeof task.details === 'object' && !Array.isArray(task.details)
          ? task.details as Record<string, unknown>
          : {};
        const deleted = typeof details.deleted === 'number' ? details.deleted : 0;
        const alreadyDeleted = typeof details.alreadyDeleted === 'number' ? details.alreadyDeleted : 0;
        const renamed = typeof details.renamed === 'number' ? details.renamed : 0;
        const alreadyRenamed = typeof details.alreadyRenamed === 'number' ? details.alreadyRenamed : 0;
        const genreUpdated = typeof details.genreUpdated === 'number' ? details.genreUpdated : 0;
        const genreMappingsProcessed = typeof details.genreMappingsProcessed === 'number' ? details.genreMappingsProcessed : 0;
        const alreadyGenre = typeof details.alreadyGenre === 'number' ? details.alreadyGenre : 0;
        const protectedSongs = typeof details.protectedSongs === 'number' ? details.protectedSongs : 0;
        const failed = typeof details.failed === 'number' ? details.failed : 0;
        const remaining = typeof details.remaining === 'number' ? details.remaining : Math.max(0, total - current);
        const startedAt = task.startedAt ? Date.parse(task.startedAt) : Number.NaN;
        const endedAt = task.completedAt ? Date.parse(task.completedAt) : Date.now();
        const pausedDurationMs = typeof details.pausedDurationMs === 'number' ? details.pausedDurationMs : 0;
        const pausedAt = typeof details.pausedAt === 'string' ? Date.parse(details.pausedAt) : Number.NaN;
        const currentPausedMs = task.state.toLowerCase() === 'paused' && Number.isFinite(pausedAt) ? Date.now() - pausedAt : 0;
        const elapsedSeconds = Number.isFinite(startedAt)
          ? Math.max(0, (endedAt - startedAt - pausedDurationMs - currentPausedMs) / 1000)
          : 0;
        const remainingSeconds = current >= total
          ? 0
          : current > 0 && elapsedSeconds > 0 && isTaskActive(task.state) && task.state.toLowerCase() !== 'paused'
            ? Math.ceil(((total - current) * elapsedSeconds) / current)
            : null;
        const taskErrors = Array.isArray(details.errors)
          ? details.errors.filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === 'object' && !Array.isArray(entry))
          : [];
        const taskState = task.state.toLowerCase();
        const canControl = ['mp3-rename-import', 'missing-cover-fill'].includes(task.type) && isTaskActive(task.state);
        const coversUpdated = typeof details.updated === 'number' ? details.updated : 0;
        const noCoverFound = typeof details.noCoverFound === 'number' ? details.noCoverFound : 0;
        const coversAlreadySet = typeof details.alreadyCovered === 'number' ? details.alreadyCovered : 0;
        const rateLimitProvider = typeof details.rateLimitProvider === 'string' ? details.rateLimitProvider : 'proveedor de portadas';
        const rateLimitStatus = typeof details.rateLimitStatus === 'number' ? details.rateLimitStatus : 429;
        const retryAfterMs = typeof details.retryAfterMs === 'number' ? details.retryAfterMs : null;
        return <article className="ops-task-item" key={task.id} id={`admin-task-${task.id}`} tabIndex={-1}>
          <div className="ops-task-item-heading"><div><h4>{taskLabel(task.type)}</h4><span className="ops-task-id">ID: {task.id}</span></div><span className={`status-badge ${active ? 'status-warning' : taskState === 'failed' ? 'status-bad' : 'status-good'}`}>{taskStateLabel(task.state)}</span></div>
          {task.progress && <div className="ops-progress">
            <div className="ops-progress-label"><span>Progreso</span><span>{current} / {total}{total ? ` · ${percent}%` : ''}</span></div>
            <progress value={total ? Math.min(current, total) : 0} max={total || 1} aria-label={`Progreso de ${taskLabel(task.type)}`} />
          </div>}
          {task.type === 'mp3-rename-import' && <p className="ops-upload-hint" aria-live="polite">
            {renamed} renombrados · {genreUpdated} canciones con género actualizado · {genreMappingsProcessed} alias unificados · {alreadyGenre} géneros ya actualizados · {alreadyRenamed} ya renombrados/sincronizados · {deleted} eliminados · {alreadyDeleted} ya eliminados · {protectedSongs} protegidos · {failed} incidencias · {remaining} pendientes
          </p>}
          {task.type === 'mp3-rename-import' && <p className="ops-upload-hint">
            Tiempo transcurrido: {durationLabel(elapsedSeconds)} · Tiempo aproximado restante: {taskState === 'paused' ? 'pausado' : taskState === 'pausing' ? 'pausando…' : taskState === 'cancelling' ? 'deteniendo…' : durationLabel(remainingSeconds)}
          </p>}
          {task.type === 'missing-cover-fill' && <p className="ops-upload-hint" aria-live="polite">
            {coversUpdated} portadas asignadas · {noCoverFound} sin resultados · {coversAlreadySet} ya completadas · {failed} incidencias · {remaining} pendientes
          </p>}
          {task.type === 'missing-cover-fill' && details.phase === 'rate-limited' && <p className="ops-upload-error" role="status">
            {rateLimitProvider} respondió HTTP {rateLimitStatus}; la tarea se pausó para no seguir consultándolo.
            {retryAfterMs !== null ? ` Espera aproximadamente ${durationLabel(Math.ceil(retryAfterMs / 1000))} y pulsa Reanudar.` : ' Espera un poco y pulsa Reanudar.'}
          </p>}
          {task.type === 'missing-cover-fill' && typeof details.currentSong === 'string' && <p className="ops-upload-hint">
            Buscando portada: {details.currentSong}
          </p>}
          {task.type === 'wrapped-precompile-all' && <p className="ops-upload-hint" aria-live="polite">
            {typeof details.generated === 'number' ? details.generated : 0} vídeos generados · {typeof details.reused === 'number' ? details.reused : 0} ya disponibles · {typeof details.failed === 'number' ? details.failed : 0} errores
          </p>}
          {task.type === 'wrapped-precompile-all' && typeof details.currentUsername === 'string' && isTaskActive(task.state) && <p className="ops-upload-hint">
            Precompilando Wrapped para {details.currentUsername}…
          </p>}
          {canControl && <div className="ops-item-actions" aria-label="Controles de la tarea">
            {['queued', 'running'].includes(taskState) && <button type="button" className="btn btn-secondary" disabled={controllingTaskId === task.id} onClick={() => void controlTask(task, 'pause')}>Pausar</button>}
            {['paused', 'pausing'].includes(taskState) && <button type="button" className="btn btn-secondary" disabled={controllingTaskId === task.id} onClick={() => void controlTask(task, 'resume')}>Reanudar</button>}
            {taskState !== 'cancelling' && <button type="button" className="btn btn-danger" disabled={controllingTaskId === task.id} onClick={() => void controlTask(task, 'stop')}>Detener</button>}
          </div>}
          {task.type === 'mp3-rename-import' && details.phase === 'renaming-mp3-files'
            && typeof details.currentOriginal === 'string' && typeof details.currentNuevo === 'string'
            && <p className="ops-upload-hint">
              Renombrando: <code>{details.currentOriginal}</code> → <code>{details.currentNuevo}</code>
            </p>}
          {task.type === 'mp3-rename-import' && details.phase === 'updating-song-genres'
            && typeof details.currentOriginal === 'string' && <p className="ops-upload-hint">
              Actualizando género: <code>{details.currentOriginal}</code>
            </p>}
          {task.type === 'mp3-rename-import' && details.phase === 'deleting-duplicates'
            && typeof details.currentFile === 'string' && <p className="ops-upload-hint">
              Eliminando: <code>{details.currentFile}</code>
            </p>}
          {task.type === 'mp3-rename-import' && taskErrors.length > 0 && <details className="ops-task-details" open={task.state.toLowerCase() === 'failed'}>
            <summary>Archivos no procesados ({taskErrors.length})</summary>
            <ul>{taskErrors.map((entry, index) => {
              const label = String(entry.filename || entry.original || entry.scope || 'Elemento');
              const target = entry.nuevo ? ` → ${String(entry.nuevo)}` : '';
              const action = entry.action ? `${String(entry.action)}: ` : '';
              return <li key={`${label}-${index}`}>{action}{label}{target} — {String(entry.error || 'Error sin detalle')}</li>;
            })}</ul>
          </details>}
          {task.type !== 'mp3-rename-import' && task.details !== undefined && task.details !== null && <details className="ops-task-details"><summary>Ver detalles</summary><pre>{typeof task.details === 'string' ? task.details : JSON.stringify(task.details, null, 2)}</pre></details>}
        </article>;
      })}
    </div>
    </section>
  </div>;
}
