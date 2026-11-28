import { useCallback, useEffect, useState } from 'react';

type Service = { id: string; name: string; status: string };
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
type PublicStatus = { updatedAt: string; services: Service[]; notices: Notice[] };
type OverallStatus = 'operational' | 'degraded' | 'unavailable' | 'unknown';

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function statusLabel(status: string) {
  const labels: Record<string, string> = {
    operational: 'Operativo',
    unavailable: 'No disponible',
    degraded: 'Rendimiento degradado',
    degraded_performance: 'Rendimiento degradado',
    maintenance: 'Mantenimiento',
    planned: 'Programado',
    investigating: 'Investigando',
    identified: 'Identificado',
    monitoring: 'En seguimiento',
    resolved: 'Resuelto',
    minor: 'Impacto menor',
    major: 'Impacto importante',
    high: 'Impacto alto',
    critical: 'Crítico',
    outage: 'Interrupción',
    partial_outage: 'Interrupción parcial',
  };
  const normalized = status.toLowerCase();
  return labels[normalized] || normalized.replace(/[-_]/g, ' ');
}

function serviceName(id: string, fallback: string) {
  const names: Record<string, string> = {
    platform: 'Plataforma YFitops',
    api: 'API',
    streaming: 'Reproducción de audio',
    web: 'Panel web',
    mobile: 'Aplicaciones móviles',
    desktop: 'Aplicaciones de escritorio',
  };
  return names[id] || fallback;
}

function statusClass(status: string) {
  const normalized = status.toLowerCase();
  if (['operational', 'operativo', 'resolved', 'resuelto'].includes(normalized)) return 'status-good';
  if (['maintenance', 'mantenimiento', 'monitoring', 'monitoreo', 'minor', 'degraded', 'degraded_performance'].includes(normalized)) return 'status-warning';
  if (['unavailable', 'outage', 'major_outage', 'partial_outage', 'critical', 'major', 'high', 'investigating', 'identified', 'interrupted'].includes(normalized)) return 'status-bad';
  return 'status-neutral';
}

function overallStatus(data: PublicStatus): OverallStatus {
  const activeNotices = data.notices.filter(notice => notice.status.toLowerCase() !== 'resolved');
  const hasOutage = data.services.some(service =>
    ['unavailable', 'outage', 'major_outage', 'partial_outage', 'critical'].includes(service.status.toLowerCase())
  ) || activeNotices.some(notice => notice.severity.toLowerCase() === 'outage');

  if (hasOutage) return 'unavailable';

  const hasDegradation = data.services.some(service =>
    ['degraded', 'degraded_performance', 'maintenance'].includes(service.status.toLowerCase())
  ) || activeNotices.length > 0;

  if (hasDegradation) return 'degraded';
  return data.services.length > 0 ? 'operational' : 'unknown';
}

const overallLabels: Record<OverallStatus, { title: string; detail: string }> = {
  operational: {
    title: 'Todos los sistemas operativos',
    detail: 'No hay incidencias activas comunicadas.',
  },
  degraded: {
    title: 'Servicio parcialmente afectado',
    detail: 'Hay una incidencia o mantenimiento en curso.',
  },
  unavailable: {
    title: 'Interrupción del servicio',
    detail: 'Al menos un servicio está afectado.',
  },
  unknown: {
    title: 'Estado no disponible',
    detail: 'Todavía no hay servicios publicados para consultar.',
  },
};

function RefreshIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none">
      <path d="M16.2 8A6.5 6.5 0 0 0 4.7 5.2L3.5 6.5" />
      <path d="M3.5 3.8v2.7h2.7M3.8 12a6.5 6.5 0 0 0 11.5 2.8l1.2-1.3" />
      <path d="M16.5 16.2v-2.7h-2.7" />
    </svg>
  );
}

export default function StatusPage() {
  const [data, setData] = useState<PublicStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    setRefreshing(true);
    try {
      const response = await fetch('/status/public');
      if (!response.ok) throw new Error('No se pudo consultar el estado del servicio.');
      if (!response.headers.get('content-type')?.includes('application/json')) {
        throw new Error('El servidor devolvió una respuesta de estado no válida.');
      }
      setData(await response.json());
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Error al cargar el estado.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const previousTitle = document.title;
    document.title = 'Estado del servicio | YFitops';
    void load();
    const timer = window.setInterval(() => { void load(); }, 60_000);
    return () => {
      document.title = previousTitle;
      window.clearInterval(timer);
    };
  }, [load]);

  const currentOverallStatus = data ? overallStatus(data) : 'unknown';
  const summary = data ? overallLabels[currentOverallStatus] : null;
  const summaryClass = `status-${currentOverallStatus}`;
  const activeNoticeCount = data?.notices.filter(notice => notice.status.toLowerCase() !== 'resolved').length || 0;

  return (
    <div className="public-status-page">
      <header className="status-hero">
        <div className="status-hero-copy">
          <span className="status-eyebrow">TRANSPARENCIA DEL SERVICIO</span>
          <h1>Estado de YFitops</h1>
          <p>
            Consulta la disponibilidad de la plataforma, el seguimiento de las
            incidencias y los mantenimientos anunciados.
          </p>
        </div>
        {summary && (
          <div className={`status-overview ${summaryClass}`} role="status" aria-live="polite">
            <span className="status-overview-mark" aria-hidden="true">
              {currentOverallStatus === 'operational' ? '✓' : currentOverallStatus === 'degraded' ? '!' : currentOverallStatus === 'unavailable' ? '×' : '—'}
            </span>
            <div>
              <span className="status-overview-label">ESTADO GENERAL</span>
              <h2>{summary.title}</h2>
              <p>{summary.detail}</p>
            </div>
          </div>
        )}
      </header>

      <div className="status-toolbar">
        <div className="status-update-info">
          <span className="status-live-dot" aria-hidden="true" />
          <span>
            {data?.updatedAt
              ? <>Última actualización <time dateTime={data.updatedAt}>{formatDate(data.updatedAt)}</time></>
              : 'Los datos se actualizan automáticamente cada minuto'}
          </span>
        </div>
        <button
          type="button"
          className="status-refresh-button"
          onClick={() => void load()}
          disabled={refreshing}
        >
          <span className={refreshing ? 'status-refresh-icon is-refreshing' : 'status-refresh-icon'}>
            <RefreshIcon />
          </span>
          {refreshing ? 'Actualizando…' : 'Actualizar'}
        </button>
      </div>

      {error && (
        <div className="status-error" role="alert">
          <span>{error}{data ? ' Se muestran los últimos datos disponibles.' : ''}</span>
          {!data && <button type="button" onClick={() => void load()}>Reintentar</button>}
        </div>
      )}
      {loading && !data && (
        <div className="status-loading" role="status" aria-busy="true">
          <span className="status-loading-mark" aria-hidden="true" />
          <span><strong>Consultando el servicio</strong><small>Estamos cargando el estado más reciente.</small></span>
        </div>
      )}
      {!loading && !data && !error && (
        <div className="status-loading" role="status">
          <span><strong>Estado no disponible</strong><small>No hay información de estado para mostrar.</small></span>
        </div>
      )}

      {data && (
        <>
          <section className="status-section" aria-labelledby="services-heading">
            <div className="status-section-heading">
              <div>
                <span className="status-eyebrow">COMPONENTES</span>
                <h2 id="services-heading">Disponibilidad de servicios</h2>
              </div>
              <span className="status-count">
                {data.services.length} {data.services.length === 1 ? 'servicio' : 'servicios'}
              </span>
            </div>
            {data.services.length > 0 ? (
              <div className="status-service-grid">
                {data.services.map(service => (
                  <article className="status-service-card" key={service.id}>
                    <span className={`status-indicator ${statusClass(service.status)}`} aria-hidden="true" />
                    <h3>{serviceName(service.id, service.name)}</h3>
                    <span className={`status-badge ${statusClass(service.status)}`}>
                      {statusLabel(service.status)}
                    </span>
                  </article>
                ))}
              </div>
            ) : (
              <p className="status-empty">Todavía no se han publicado servicios individuales.</p>
            )}
          </section>

          <section className="status-section" aria-labelledby="notices-heading">
            <div className="status-section-heading">
              <div>
                <span className="status-eyebrow">COMUNICACIONES</span>
                <h2 id="notices-heading">Incidencias y mantenimientos</h2>
              </div>
              <span className="status-count">
                {activeNoticeCount > 0
                  ? `${activeNoticeCount} ${activeNoticeCount === 1 ? 'activo' : 'activos'}`
                  : 'Sin incidencias activas'}
              </span>
            </div>
            <div className="status-notices">
              {data.notices.map(notice => (
                <article className="status-notice-card" key={notice.id}>
                  <div className="status-notice-header">
                    <div className="status-notice-title">
                      <span className="status-notice-service">{serviceName(notice.service, notice.serviceName)}</span>
                      <h3>{notice.title}</h3>
                    </div>
                    <div className="status-badges">
                      <span className={`status-badge ${statusClass(notice.severity)}`}>{statusLabel(notice.severity)}</span>
                      <span className={`status-badge ${statusClass(notice.status)}`}>{statusLabel(notice.status)}</span>
                    </div>
                  </div>
                  <p className="status-notice-date">
                    Actualizada <time dateTime={notice.updatedAt}>{formatDate(notice.updatedAt)}</time>
                  </p>
                  {notice.updates?.length > 0 && (
                    <ol className="status-timeline" aria-label={`Actualizaciones de ${notice.title}`}>
                      {notice.updates.map((update, index) => (
                        <li key={`${update.createdAt}-${index}`}>
                          <div className="status-timeline-meta">
                            <span className={`status-badge ${statusClass(update.status)}`}>{statusLabel(update.status)}</span>
                            <time dateTime={update.createdAt}>{formatDate(update.createdAt)}</time>
                          </div>
                          <p>{update.message}</p>
                        </li>
                      ))}
                    </ol>
                  )}
                </article>
              ))}
              {!data.notices.length && (
                <div className="status-empty-card">
                  <span className="status-empty-check" aria-hidden="true">✓</span>
                  <div>
                    <strong>No hay avisos publicados</strong>
                    <p>Si se produce una incidencia o se programa un mantenimiento, aparecerá aquí.</p>
                  </div>
                </div>
              )}
            </div>
          </section>
          <p className="status-auto-note">La página se actualiza automáticamente cada minuto.</p>
        </>
      )}
    </div>
  );
}
