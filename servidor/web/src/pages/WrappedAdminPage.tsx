import { useEffect, useState, type FormEvent } from 'react';

type WrappedAdminData = {
  users: Array<{ id: string; username: string }>;
  schedule: { year: number; releaseAt: string | null; availabilityDays: number; expiresAt: string; cancelled: boolean; released: boolean; available: boolean; expired: boolean };
  precompiledCount: number;
};
type WrappedPrecompileTask = {
  id: string;
  type?: string;
  state: string;
  progress?: { current: number; total: number };
  details?: unknown;
  startedAt?: string | null;
};
type WrappedConfirmation = 'cancel-publication' | 'delete-precompiled';

function toLocalDateTime(value: string | null) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function elapsedLabel(seconds: number) {
  if (seconds < 60) return `${seconds} s`;
  return `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

function precompilePhaseLabel(phase: string) {
  const labels: Record<string, string> = {
    preparing: 'Preparando cuentas',
    collecting: 'Recopilando datos',
    queued: 'En cola para render',
    rendering: 'Renderizando vídeo',
    finalizing: 'Finalizando vídeo',
    saving: 'Guardando MP4 y resumen',
    ready: 'Render completado',
    'account-complete': 'Cuenta completada',
    cleaning: 'Limpiando versiones anteriores',
    failed: 'Error de render',
  };
  return labels[phase] || phase || 'Preparando';
}

export default function WrappedAdminPage() {
  const [year, setYear] = useState(new Date().getUTCFullYear());
  const [data, setData] = useState<WrappedAdminData | null>(null);
  const [selectedUser, setSelectedUser] = useState('');
  const [releaseAt, setReleaseAt] = useState('');
  const [availabilityDays, setAvailabilityDays] = useState(365);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [cancelingSchedule, setCancelingSchedule] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [generationSeconds, setGenerationSeconds] = useState(0);
  const [generationProgress, setGenerationProgress] = useState(0);
  const [generationPhase, setGenerationPhase] = useState('queued');
  const [precompileStarting, setPrecompileStarting] = useState(false);
  const [precompileTaskId, setPrecompileTaskId] = useState<string | null>(null);
  const [precompileTask, setPrecompileTask] = useState<WrappedPrecompileTask | null>(null);
  const [deletingPrecompilations, setDeletingPrecompilations] = useState(false);
  const [precompileError, setPrecompileError] = useState('');
  const [precompileNotice, setPrecompileNotice] = useState('');
  const [confirmation, setConfirmation] = useState<WrappedConfirmation | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!generating) {
      setGenerationSeconds(0);
      return undefined;
    }
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setGenerationSeconds(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [generating]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    fetch(`/web/admin/wrapped?year=${year}`, { credentials: 'include', cache: 'no-store' })
      .then(async response => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'No se pudo cargar Wrapped.');
        return result as WrappedAdminData;
      })
      .then(result => {
        if (!active) return;
        setData(result);
        setSelectedUser(current => result.users.some(user => user.id === current) ? current : result.users[0]?.id || '');
        setReleaseAt(toLocalDateTime(result.schedule.releaseAt));
        setAvailabilityDays(result.schedule.availabilityDays || 365);
      })
      .catch(reason => {
        if (active) setError(reason instanceof Error ? reason.message : 'No se pudo cargar Wrapped.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [year, reloadKey]);

  useEffect(() => {
    let active = true;
    fetch('/web/admin/tasks', { credentials: 'include', cache: 'no-store' })
      .then(async response => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'No se pudo consultar la precompilación.');
        return (Array.isArray(result) ? result : result.tasks || []) as WrappedPrecompileTask[];
      })
      .then(tasks => {
        if (!active) return;
        const task = tasks.find(candidate =>
          candidate.type === 'wrapped-precompile-all'
          && Number((candidate.details as Record<string, unknown> | undefined)?.year) === year
        );
        if (!task) {
          setPrecompileTask(null);
          setPrecompileTaskId(null);
          return;
        }
        const terminal = ['completed', 'failed', 'cancelled', 'canceled'].includes(task.state.toLowerCase());
        if (terminal && !data?.precompiledCount) {
          setPrecompileTask(null);
          setPrecompileTaskId(null);
          return;
        }
        setPrecompileTask(task);
        setPrecompileTaskId(terminal ? null : task.id);
        const details = task.details && typeof task.details === 'object'
          ? task.details as Record<string, unknown>
          : {};
        if (terminal && task.state.toLowerCase() === 'failed') {
          setPrecompileError(typeof details.message === 'string' ? details.message : 'La última precompilación terminó con errores.');
        }
      })
      .catch(reason => {
        if (active) setPrecompileError(reason instanceof Error ? reason.message : 'No se pudo consultar la precompilación.');
      });
    return () => { active = false; };
  }, [year, reloadKey, data?.precompiledCount]);

  useEffect(() => {
    setPrecompileTask(null);
    setPrecompileError('');
    setPrecompileNotice('');
  }, [year]);

  useEffect(() => {
    if (!precompileTaskId) return undefined;
    let active = true;
    let checking = false;
    const pollTask = async () => {
      if (checking) return;
      checking = true;
      try {
        const response = await fetch(`/web/admin/tasks/${encodeURIComponent(precompileTaskId)}`, {
          credentials: 'include',
          cache: 'no-store',
        });
        const task = await response.json();
        if (!response.ok) throw new Error(task.error || 'No se pudo consultar la precompilación.');
        if (!active) return;
        const updatedTask = task as WrappedPrecompileTask;
        setPrecompileTask(updatedTask);
        const state = updatedTask.state.toLowerCase();
        if (['completed', 'failed', 'cancelled', 'canceled'].includes(state)) {
          setPrecompileTaskId(null);
          const details = updatedTask.details && typeof updatedTask.details === 'object'
            ? updatedTask.details as Record<string, unknown>
            : {};
          if (state === 'completed') {
            setPrecompileNotice(typeof details.message === 'string' ? details.message : 'Precompilación completada.');
            setPrecompileError('');
          } else {
            setPrecompileError(typeof details.error === 'string' ? details.error : 'La precompilación terminó con errores. Revisa la actividad de tareas.');
            setPrecompileNotice('');
          }
          setReloadKey(value => value + 1);
        }
      } catch (reason) {
        if (active) setPrecompileError(reason instanceof Error ? reason.message : 'No se pudo consultar la precompilación.');
      } finally {
        checking = false;
      }
    };
    void pollTask();
    const timer = window.setInterval(() => { void pollTask(); }, 2000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [precompileTaskId]);

  useEffect(() => {
    if (!confirmation) return undefined;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !cancelingSchedule && !deletingPrecompilations) setConfirmation(null);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [confirmation, cancelingSchedule, deletingPrecompilations]);

  const releaseDate = releaseAt ? new Date(releaseAt) : null;
  const calculatedMaxAvailabilityDays = releaseDate && !Number.isNaN(releaseDate.getTime())
    ? Math.max(0, Math.floor((Date.UTC(year + 1, 0, 1) - releaseDate.getTime()) / 86400000))
    : 0;
  const savedReleaseAt = toLocalDateTime(data?.schedule.releaseAt || null);
  const scheduleMatchesDraft = releaseAt === savedReleaseAt
    && availabilityDays === data?.schedule.availabilityDays;
  const maxAvailabilityDays = scheduleMatchesDraft
    ? Math.max(calculatedMaxAvailabilityDays, data?.schedule.availabilityDays || 0)
    : calculatedMaxAvailabilityDays;

  const saveSchedule = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/web/admin/wrapped/release', {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ year, releaseAt: new Date(releaseAt).toISOString(), availabilityDays }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'No se pudo programar el lanzamiento.');
      setData(current => current ? { ...current, schedule: result } : current);
      setReleaseAt(toLocalDateTime(result.releaseAt));
      setNotice('Fecha de lanzamiento guardada.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'No se pudo programar el lanzamiento.');
    } finally {
      setSaving(false);
    }
  };

  const cancelSchedule = async () => {
    setCancelingSchedule(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/web/admin/wrapped/release', {
        method: 'DELETE',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ year }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'No se pudo cancelar la publicación.');
      setData(current => current ? {
        ...current,
        schedule: result.schedule,
        precompiledCount: 0,
      } : current);
      setReleaseAt(toLocalDateTime(result.schedule.releaseAt));
      setAvailabilityDays(result.schedule.availabilityDays);
      setPrecompileTask(null);
      setPrecompileTaskId(null);
      setNotice(`Se canceló la publicación de Wrapped ${year} y se eliminaron sus precompilados.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'No se pudo cancelar la publicación.');
    } finally {
      setCancelingSchedule(false);
    }
  };

  const generateDemo = async () => {
    if (!selectedUser) return;
    setGenerating(true);
    setGenerationProgress(0);
    setGenerationPhase('queued');
    setError('');
    setNotice('');
    try {
      const response = await fetch('/web/admin/wrapped/demo', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: selectedUser, year }),
      });
      const start = await response.json();
      if (!response.ok) throw new Error(start.error || 'No se pudo iniciar la demo.');
      if (typeof start.jobId !== 'string' || !start.jobId) throw new Error('El servidor no devolvió el identificador de la demo.');

      const deadline = Date.now() + 30 * 60 * 1000;
      let completed = false;
      while (!completed) {
        if (Date.now() >= deadline) throw new Error('La generación tardó demasiado. Vuelve a intentarlo.');
        await new Promise(resolve => window.setTimeout(resolve, 1500));
        const statusResponse = await fetch(`/web/admin/wrapped/demo/${encodeURIComponent(start.jobId)}`, {
          credentials: 'include',
          cache: 'no-store',
        });
        const status = await statusResponse.json();
        if (!statusResponse.ok) throw new Error(status.error || 'No se pudo consultar el progreso de la demo.');
        setGenerationProgress(Math.min(100, Math.max(0, Number(status.progress) || 0)));
        setGenerationPhase(typeof status.phase === 'string' ? status.phase : status.status);
        if (status.status === 'failed') throw new Error(status.error || 'No se pudo generar la demo.');
        completed = status.status === 'completed';
      }

      const videoResponse = await fetch(`/web/admin/wrapped/demo/${encodeURIComponent(start.jobId)}/download`, {
        credentials: 'include',
        cache: 'no-store',
      });
      if (!videoResponse.ok) {
        const result = await videoResponse.json().catch(() => ({}));
        throw new Error(result.error || 'No se pudo descargar la demo.');
      }
      const blob = await videoResponse.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `YFitops-Wrapped-${year}-demo.mp4`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setGenerationProgress(100);
      setGenerationPhase('completed');
      setNotice('Demo MP4 descargada. Solo genera un archivo de prueba; no crea un enlace público ni cambia las estadísticas.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'No se pudo generar la demo.');
    } finally {
      setGenerating(false);
    }
  };

  const startPrecompile = async () => {
    setPrecompileStarting(true);
    setPrecompileError('');
    setPrecompileNotice('');
    setPrecompileTask(null);
    try {
      const response = await fetch('/web/admin/tasks', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'wrapped-precompile-all', year }),
      });
      const task = await response.json();
      if (!response.ok) throw new Error(task.error || 'No se pudo iniciar la precompilación.');
      const startedTask = task as WrappedPrecompileTask;
      setPrecompileTask(startedTask);
      if (['completed', 'failed', 'cancelled', 'canceled'].includes(startedTask.state.toLowerCase())) {
        const details = startedTask.details && typeof startedTask.details === 'object'
          ? startedTask.details as Record<string, unknown>
          : {};
        if (startedTask.state.toLowerCase() === 'completed') {
          setPrecompileNotice(typeof details.message === 'string' ? details.message : 'Precompilación completada.');
        } else {
          setPrecompileError(typeof details.error === 'string' ? details.error : 'La precompilación terminó con errores.');
        }
        return;
      }
      setPrecompileTaskId(startedTask.id);
    } catch (reason) {
      setPrecompileError(reason instanceof Error ? reason.message : 'No se pudo iniciar la precompilación.');
    } finally {
      setPrecompileStarting(false);
    }
  };

  const deletePrecompilations = async () => {
    setDeletingPrecompilations(true);
    setPrecompileError('');
    setPrecompileNotice('');
    try {
      const response = await fetch('/web/admin/wrapped/precompiled', {
        method: 'DELETE',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ year }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'No se pudieron eliminar las precompilaciones.');
      setPrecompileTask(null);
      setData(current => current ? { ...current, precompiledCount: 0 } : current);
      setPrecompileNotice(result.message || `Se eliminaron ${result.removed || 0} precompilaciones.`);
    } catch (reason) {
      setPrecompileError(reason instanceof Error ? reason.message : 'No se pudieron eliminar las precompilaciones.');
    } finally {
      setDeletingPrecompilations(false);
    }
  };

  const precompileDetails = precompileTask?.details && typeof precompileTask.details === 'object'
    ? precompileTask.details as Record<string, unknown>
    : {};
  const precompileCurrent = Math.max(0, precompileTask?.progress?.current || 0);
  const precompileTotal = Math.max(0, precompileTask?.progress?.total || 0);
  const currentRenderProgress = Math.min(100, Math.max(0, Number(precompileDetails.currentRenderProgress) || 0));
  const currentPrecompilePhase = typeof precompileDetails.currentRenderPhase === 'string'
    ? precompileDetails.currentRenderPhase
    : typeof precompileDetails.phase === 'string' ? precompileDetails.phase : '';
  const precompilePercent = precompileTotal
    ? Math.min(100, Math.round(((precompileCurrent + currentRenderProgress / 100) / precompileTotal) * 100))
    : 0;
  const precompileStartedAt = precompileTask?.startedAt ? Date.parse(precompileTask.startedAt) : Number.NaN;
  const precompileElapsedSeconds = Number.isFinite(precompileStartedAt)
    ? Math.max(0, Math.floor((Date.now() - precompileStartedAt) / 1000))
    : 0;
  const precompileErrors = Array.isArray(precompileDetails.errors)
    ? precompileDetails.errors.filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === 'object' && !Array.isArray(entry))
    : [];

  const scheduleStatus = data?.schedule.cancelled
    ? 'Cancelado'
    : data?.schedule.expired
      ? 'Caducado'
      : data?.schedule.available
        ? 'Publicado'
        : data?.schedule.releaseAt
          ? 'Programado'
          : 'Sin programar';

  const scheduleDescription = data?.schedule.cancelled
    ? 'La publicación se canceló. Wrapped no aparecerá a los usuarios y sus enlaces compartidos están desactivados.'
    : data?.schedule.expired
      ? `La disponibilidad terminó el ${new Date(data.schedule.expiresAt).toLocaleString()}.`
      : data?.schedule.available
        ? `Está disponible hasta el ${new Date(data.schedule.expiresAt).toLocaleString()}.`
        : data?.schedule.releaseAt
          ? `Se publicará el ${new Date(data.schedule.releaseAt).toLocaleString()} y estará disponible ${data.schedule.availabilityDays} días, hasta el ${new Date(data.schedule.expiresAt).toLocaleString()}.`
          : 'Todavía no hay una fecha de publicación para este año.';

  return (
    <section className="ops-workspace wrapped-admin" aria-labelledby="wrapped-admin-title">
      <header className="admin-section-heading wrapped-admin-heading">
        <div>
          <span className="ops-notice-service">MÚSICA · RESUMEN ANUAL</span>
          <h2 id="wrapped-admin-title">YFitops Wrapped</h2>
          <p>Programa la publicación para todos y prepara una vista previa con los datos de cualquier cuenta.</p>
        </div>
        <div className="wrapped-admin-toolbar">
          <label className="wrapped-admin-field wrapped-admin-year" htmlFor="wrapped-year">
            Año
            <input id="wrapped-year" className="input" type="number" min="2000" max="2100" value={year} disabled={Boolean(precompileTaskId)} onChange={event => setYear(Number(event.target.value))} />
          </label>
          <button className="btn btn-secondary" type="button" onClick={() => setReloadKey(value => value + 1)} disabled={loading || saving || generating || Boolean(precompileTaskId)}>
            Actualizar
          </button>
        </div>
      </header>

      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {notice && <div className="ops-success" role="status">{notice}</div>}
      {precompileError && <div className="alert alert-error" role="alert">{precompileError}</div>}
      {precompileNotice && <div className="ops-success" role="status">{precompileNotice}</div>}

      {loading ? (
        <div className="loading" role="status"><div className="spinner" />Cargando Wrapped…</div>
      ) : data && <>
        <div className="wrapped-admin-grid">
          <form className="ops-form ops-panel wrapped-admin-panel" onSubmit={saveSchedule} aria-labelledby="wrapped-release-title">
            <div className="wrapped-admin-panel-heading">
              <div>
                <span className={`wrapped-admin-status ${data.schedule.available ? 'is-available' : data.schedule.cancelled || data.schedule.expired ? 'is-expired' : ''}`}>{scheduleStatus}</span>
                <h3 id="wrapped-release-title">Publicación global</h3>
              </div>
              <span className="wrapped-admin-year-tag">{year}</span>
            </div>
            <p className="admin-muted" aria-live="polite">{scheduleDescription}</p>
            <div className="wrapped-admin-fields">
              <label className="wrapped-admin-field" htmlFor="wrapped-release-at">
                Fecha y hora local
                <input id="wrapped-release-at" className="input" type="datetime-local" required value={releaseAt} onChange={event => {
                  const nextValue = event.target.value;
                  setReleaseAt(nextValue);
                  const date = nextValue ? new Date(nextValue) : null;
                  const maximum = date && !Number.isNaN(date.getTime())
                    ? Math.max(0, Math.floor((Date.UTC(year + 1, 0, 1) - date.getTime()) / 86400000))
                    : 0;
                  if (maximum >= 5) setAvailabilityDays(current => Math.min(current, maximum));
                }} />
              </label>
              <label className="wrapped-admin-field" htmlFor="wrapped-availability">
                Disponible durante
                <span className="wrapped-admin-input-suffix">
                  <input id="wrapped-availability" className="input" type="number" min="5" max={maxAvailabilityDays} step="1" required value={availabilityDays} onChange={event => setAvailabilityDays(Number(event.target.value))} />
                  <span>días</span>
                </span>
              </label>
            </div>

            <div className="wrapped-admin-hint">
              <strong>Caducidad automática</strong>
              <span>La fecha final no puede superar el 1 de enero de {year + 1}. Mínimo: 5 días.</span>
            </div>
            <p className="admin-muted">El servidor empezará a precompilar los vídeos de las cuentas unas 3 horas antes de la publicación para reducir la espera. También puedes iniciarlo manualmente en esta sección.</p>
            {releaseAt && maxAvailabilityDays < 5
              ? <p className="wrapped-admin-inline-error" role="alert">Elige una fecha con al menos 5 días disponibles antes del 1 de enero.</p>
              : availabilityDays > maxAvailabilityDays && <p className="wrapped-admin-inline-error" role="alert">Reduce la disponibilidad a un máximo de {maxAvailabilityDays} días para esta fecha.</p>}
            <div className="ops-form-actions">
              <button className="btn btn-primary" type="submit" disabled={saving || cancelingSchedule || !releaseAt || maxAvailabilityDays < 5 || availabilityDays < 5 || availabilityDays > maxAvailabilityDays}>
                {saving ? 'Guardando…' : 'Guardar programación'}
              </button>
              {data.schedule.releaseAt && !data.schedule.cancelled && <button className="btn btn-danger" type="button" onClick={() => setConfirmation('cancel-publication')} disabled={saving || cancelingSchedule || Boolean(precompileTaskId)}>
                {cancelingSchedule ? 'Cancelando…' : 'Cancelar Wrapped'}
              </button>}
            </div>
          </form>

          <section className="ops-panel wrapped-admin-panel" aria-labelledby="wrapped-precompile-title">
            <div className="wrapped-admin-panel-heading">
              <div>
                <span className="ops-notice-service">PREPARACIÓN</span>
                <h3 id="wrapped-precompile-title">Precompilar Wrapped {year}</h3>
              </div>
              <span className="wrapped-admin-demo-icon" aria-hidden="true">⚡</span>
            </div>
            <p className="admin-muted">Genera ahora el MP4 de cada cuenta y lo guarda en la misma caché privada que usa la reproducción. Cuando alguien pulse «Ver», se utilizará este vídeo y su resumen, sin recompilarlo. Si vuelves a precompilar, se actualiza la versión que verá cada cuenta.</p>
            {precompileTask && <div className="wrapped-demo-progress" role="status" aria-label="Progreso de precompilación de Wrapped">
              <div className="wrapped-demo-progress-heading">
                <strong>{precompileTaskId
                  ? precompileTask.state === 'queued'
                    ? 'Precompilación en cola'
                    : precompileDetails.phase === 'cleaning' ? 'Limpiando versiones anteriores' : `Precompilando ${precompilePercent}%`
                  : precompileTask.state === 'completed' ? 'Precompilación completada' : `Precompilación ${precompileTask.state}`}</strong>
                <span>{precompileTotal
                  ? typeof precompileDetails.currentUsername === 'string'
                    ? `Cuenta ${Number(precompileDetails.currentAccountIndex) || precompileCurrent + 1} / ${precompileTotal} · ${precompileCurrent} completadas`
                    : `${precompileCurrent} / ${precompileTotal} cuentas`
                  : 'Sin cuentas con datos'} · {elapsedLabel(precompileElapsedSeconds)}
                </span>
              </div>
              <div className="wrapped-demo-progress-track" role="progressbar" aria-label="Progreso de precompilación" aria-valuemin={0} aria-valuemax={100} aria-valuenow={precompilePercent} aria-valuetext={`Precompilación ${precompilePercent}% · ${precompileCurrent} de ${precompileTotal} cuentas completadas`}>
                <span style={{ width: `${precompilePercent}%` }} />
              </div>
              {typeof precompileDetails.message === 'string' && <p aria-live="polite">{precompileDetails.message}</p>}
              {typeof precompileDetails.currentUsername === 'string' && <p>
                Cuenta actual: {precompileDetails.currentUsername}
                {currentPrecompilePhase && ` · ${precompilePhaseLabel(currentPrecompilePhase)}`}
                {currentRenderProgress > 0 && ` · ${currentRenderProgress}%`}
                {typeof precompileDetails.currentAccountElapsedSeconds === 'number' && ` · ${elapsedLabel(precompileDetails.currentAccountElapsedSeconds)} en esta cuenta`}
              </p>}
              <p>{typeof precompileDetails.generated === 'number' ? precompileDetails.generated : 0} generados · {typeof precompileDetails.reused === 'number' ? precompileDetails.reused : 0} reutilizados · {typeof precompileDetails.skipped === 'number' ? precompileDetails.skipped : 0} omitidos · {typeof precompileDetails.failed === 'number' ? precompileDetails.failed : 0} errores</p>
              {precompileErrors.length > 0 && <details>
                <summary>Ver errores de cuentas ({precompileErrors.length})</summary>
                <ul>{precompileErrors.map((entry, index) => <li key={`${String(entry.username || entry.userId || index)}-${index}`}>
                  {String(entry.username || entry.userId || 'Cuenta')}: {String(entry.error || 'Error desconocido')}
                </li>)}</ul>
              </details>}
            </div>}
            <div className="ops-form-actions">
              <button
                className="btn btn-primary"
                type="button"
                onClick={startPrecompile}
                disabled={precompileStarting || deletingPrecompilations || Boolean(precompileTaskId) || generating || saving || !data.schedule.releaseAt || data.schedule.expired}
              >
                {precompileStarting ? 'Iniciando…' : precompileTaskId ? 'Precompilando…' : 'Precompilar todas las cuentas'}
              </button>
              <button
                className="btn btn-danger"
                type="button"
                onClick={() => setConfirmation('delete-precompiled')}
                disabled={precompileStarting || deletingPrecompilations || Boolean(precompileTaskId)}
              >
                {deletingPrecompilations ? 'Eliminando…' : `Eliminar precompilados de ${year}`}
              </button>
            </div>
          </section>

          <section className="ops-panel wrapped-admin-panel" aria-labelledby="wrapped-demo-title">
            <div className="wrapped-admin-panel-heading">
              <div>
                <span className="ops-notice-service">VISTA PREVIA</span>
                <h3 id="wrapped-demo-title">Generar demo MP4</h3>
              </div>
              <span className="wrapped-admin-demo-icon" aria-hidden="true">▶</span>
            </div>
            <p className="admin-muted">Genera un MP4 de prueba con los datos de la cuenta seleccionada. No crea un enlace público ni modifica sus estadísticas.</p>
            <label className="wrapped-admin-field" htmlFor="wrapped-demo-user">
              Usuario
              <select id="wrapped-demo-user" className="input" value={selectedUser} onChange={event => setSelectedUser(event.target.value)} disabled={!data.users.length}>
                {data.users.map(user => <option key={user.id} value={user.id}>{user.username}</option>)}
              </select>
            </label>
            {!data.users.length && <p className="admin-muted">No hay cuentas disponibles para generar una demo.</p>}
            {generating && <div className="wrapped-demo-progress" role="status" aria-label="Generando vídeo Wrapped">
              <div className="wrapped-demo-progress-heading">
                <strong>{generationPhase === 'queued' ? 'En cola para render' : `${precompilePhaseLabel(generationPhase)} ${generationProgress}%`}</strong>
                <span aria-live="off">{elapsedLabel(generationSeconds)}</span>
              </div>
              <div className="wrapped-demo-progress-track" role="progressbar" aria-label="Renderizando vídeo" aria-valuemin={0} aria-valuemax={100} aria-valuenow={generationProgress} aria-valuetext={`${precompilePhaseLabel(generationPhase)} ${generationProgress}% · ${elapsedLabel(generationSeconds)}`}>
                <span style={{ width: `${generationProgress}%` }} />
              </div>
              <p>Se están dibujando las escenas y codificando el MP4. El porcentaje refleja el renderizado real.</p>
            </div>}
            <div className="ops-form-actions">
              <button className="btn btn-primary" type="button" onClick={generateDemo} disabled={generating || !selectedUser}>
                {generating ? 'Generando vídeo…' : 'Generar y descargar MP4'}
              </button>
            </div>
          </section>
        </div>
      </>}
      {confirmation && (
        <div
          className="admin-modal-backdrop"
          role="presentation"
          onMouseDown={event => {
            if (event.target === event.currentTarget && !cancelingSchedule && !deletingPrecompilations) setConfirmation(null);
          }}
        >
          <section className="admin-metadata-modal" role="dialog" aria-modal="true" aria-labelledby="wrapped-confirm-title" aria-describedby="wrapped-confirm-description">
            <h3 id="wrapped-confirm-title">
              {confirmation === 'cancel-publication' ? 'Cancelar Wrapped' : 'Eliminar precompilados'}
            </h3>
            <p className="admin-muted" id="wrapped-confirm-description">
              {confirmation === 'cancel-publication'
                ? `¿Cancelar la publicación de Wrapped ${year}? Dejará de aparecer a los usuarios y se eliminarán sus vídeos precompilados.`
                : `¿Eliminar los vídeos precompilados de Wrapped ${year}? Si alguien lo abre después, se generará bajo demanda.`}
            </p>
            <div className="admin-metadata-actions">
              <button
                type="button"
                className="btn btn-secondary"
                autoFocus
                disabled={cancelingSchedule || deletingPrecompilations}
                onClick={() => setConfirmation(null)}
              >
                Volver
              </button>
              <button
                type="button"
                className="btn btn-danger"
                disabled={cancelingSchedule || deletingPrecompilations}
                onClick={() => {
                  const action = confirmation;
                  setConfirmation(null);
                  if (action === 'cancel-publication') void cancelSchedule();
                  else void deletePrecompilations();
                }}
              >
                {confirmation === 'cancel-publication' ? 'Cancelar Wrapped' : 'Eliminar vídeos'}
              </button>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}
