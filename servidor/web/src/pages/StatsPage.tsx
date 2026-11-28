import { useState, useEffect, useRef } from 'react';

interface StatsPageProps {
  user: { username: string; role: 'superadmin' | 'user' };
  scope?: 'personal' | 'global';
}

interface ServerStats {
  totalListeningSeconds: number;
  totalSongsPlayed: number;
  avgLatencyMs: number | null;
  avgProcessingMs: number | null;
  dailyChart: Array<{ date: string; seconds: number }>;
  latencySamples: number[];
  processingTimes: number[];
  activeListeners?: number;
  uptime?: number; // seconds
  peakListeners?: number;
  topSongs?: Array<{ title: string; artist: string; plays: number }>;
}

interface PerformanceSample {
  date: string;
  metricType: 'upload' | 'download' | 'playback_start';
  platform: 'android' | 'pc' | 'tv' | 'web' | 'unknown';
  sampleCount: number;
  averageMs: number;
  minMs: number;
  maxMs: number;
  successRate: number;
  bytes: number;
}

interface PerformanceData {
  days: number;
  retentionDays: number;
  metrics: PerformanceSample[];
}

/* ─── helpers ─────────────────────────────── */
function fmtHours(secs: number): string {
  if (!secs || secs < 1) return '0 seg';
  if (secs < 60) return `${secs} seg`;
  if (secs < 3600) {
    const m = Math.floor(secs / 60), s = secs % 60;
    return s > 0 ? `${m} min ${s} seg` : `${m} min`;
  }
  const h = Math.floor(secs / 3600), m = Math.floor((secs % 3600) / 60);
  return m > 0 ? `${h}h ${m} min` : `${h}h`;
}

function fmtUptime(secs: number): string {
  if (!secs) return '—';
  const d = Math.floor(secs / 86400);
  const h = Math.floor((secs % 86400) / 3600);
  const m = Math.floor((secs % 3600) / 60);
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

function latencyColor(ms: number): string {
  if (ms < 100) return '#1ed760';
  if (ms < 500) return '#f59e0b';
  return '#ef4444';
}

/* ─── sub-components ──────────────────────── */
function MetricCard({
  value, label, sub,
}: { value: string; label: string; sub?: string }) {
  return (
    <div style={{
      borderBottom: '1px solid #353832',
      padding: '14px 0',
      display: 'flex',
      flexDirection: 'column',
      gap: 6,
    }}>
      <div style={{
        fontSize: 25, fontWeight: 600, color: '#e7e8e1',
        lineHeight: 1.15, letterSpacing: '-0.5px',
      }}>
        {value}
      </div>
      <div style={{
        color: '#c0c2ba', fontSize: 13,
        fontWeight: 550,
      }}>
        {label}
      </div>
      {sub && (
        <div style={{ color: '#92968d', fontSize: 12 }}>{sub}</div>
      )}
    </div>
  );
}

function SectionCard({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) {
  return (
    <div style={{
      borderBottom: '1px solid #353832',
      padding: '22px 0',
      ...style,
    }}>
      {children}
    </div>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <div style={{
      fontSize: 16, fontWeight: 600, color: '#e7e8e1',
      marginBottom: 14, letterSpacing: '-0.2px',
    }}>
      {children}
    </div>
  );
}

function RowLabel({ left, right }: { left: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div style={{
      color: '#c0c2ba', fontSize: 13, fontWeight: 550,
      marginBottom: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'center',
    }}>
      <span>{left}</span>
      {right && <span style={{ color: '#92968d' }}>{right}</span>}
    </div>
  );
}

function Timeline({ samples, unit = 'ms' }: { samples: number[]; unit?: string }) {
  const [hovered, setHovered] = useState<number | null>(null);
  if (!samples || samples.length === 0) {
    return <span style={{ color: '#92968d', fontSize: 12 }}>Sin datos aún</span>;
  }
  const max = Math.max(...samples, 1);
  return (
    <div style={{ display: 'flex', alignItems: 'flex-end', gap: 3, height: 60, position: 'relative' }}>
      {samples.map((v, i) => (
        <div
          key={i}
          onMouseEnter={() => setHovered(i)}
          onMouseLeave={() => setHovered(null)}
          title={`${v}${unit}`}
          style={{
            flex: 1, borderRadius: '3px 3px 0 0', minHeight: 4,
            height: `${Math.max((v / max) * 100, 4)}%`,
            background: latencyColor(v),
            opacity: hovered === null || hovered === i ? 1 : 0.4,
            transition: 'opacity 0.15s, height 0.3s',
            cursor: 'default',
            position: 'relative',
          }}
        >
          {hovered === i && (
            <div style={{
              position: 'absolute', bottom: 'calc(100% + 6px)',
              left: '50%', transform: 'translateX(-50%)',
              background: '#1a1a1a', border: '1px solid #2a2a2a',
              borderRadius: 6, padding: '3px 8px',
              fontSize: 11, color: '#fff', whiteSpace: 'nowrap',
              zIndex: 10, pointerEvents: 'none',
            }}>
              {v}{unit}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function DailyChart({ data }: { data: Array<{ date: string; seconds: number }> }) {
  const [hovered, setHovered] = useState<number | null>(null);
  const maxSecs = Math.max(...data.map(d => d.seconds), 1);

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8, height: 80, marginBottom: 8 }}>
        {data.map((day, i) => {
          const pct = Math.max((day.seconds / maxSecs) * 100, 3);
          return (
            <div
              key={day.date}
              style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', height: '100%' }}
              onMouseEnter={() => setHovered(i)}
              onMouseLeave={() => setHovered(null)}
            >
              {hovered === i && (
                <div style={{
                  background: '#1a1a1a', border: '1px solid #2a2a2a',
                  borderRadius: 6, padding: '3px 8px',
                  fontSize: 11, color: '#fff', whiteSpace: 'nowrap',
                  alignSelf: 'center', marginBottom: 6,
                }}>
                  {fmtHours(day.seconds)}
                </div>
              )}
              <div style={{
                height: `${pct}%`, minHeight: 3,
                borderRadius: '4px 4px 0 0',
                background: hovered === i ? '#c4c6b8' : '#74796e',
                transition: 'background 0.2s, height 0.4s',
                cursor: 'default',
              }} />
            </div>
          );
        })}
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        {data.map(day => (
          <div key={day.date} style={{
            flex: 1, textAlign: 'center', fontSize: 10,
            color: '#92968d', fontWeight: 500,
          }}>
            {new Date(day.date + 'T12:00:00').toLocaleDateString('es', { weekday: 'short' })}
          </div>
        ))}
      </div>
    </div>
  );
}

function PerformanceCharts({ data }: { data: PerformanceData | null }) {
  const definitions = [
    { key: 'upload', title: 'Subidas', detail: 'Desde que llega el archivo hasta que termina su procesamiento.' },
    { key: 'download', title: 'Descargas de audio', detail: 'Tiempo de respuesta del servidor al entregar audio.' },
    { key: 'playback_start', title: 'Tiempo hasta escuchar', detail: 'Desde que se solicita reproducir hasta que empieza el audio.' },
  ] as const;
  const platforms = [
    { key: 'android', label: 'Android', color: '#1ed760' },
    { key: 'pc', label: 'PC', color: '#5865f2' },
    { key: 'tv', label: 'TV', color: '#f59e0b' },
    { key: 'web', label: 'Panel web', color: '#38bdf8' },
    { key: 'unknown', label: 'Sin identificar', color: '#a1a1aa' },
  ] as const;

  return (
    <div style={{ display: 'grid', gap: 14, marginBottom: 18 }}>
      {definitions.map(definition => {
        const samples = data?.metrics.filter(sample => sample.metricType === definition.key) || [];
        const total = samples.reduce((sum, sample) => sum + sample.sampleCount, 0);
        const average = total
          ? Math.round(samples.reduce((sum, sample) => sum + sample.averageMs * sample.sampleCount, 0) / total)
          : null;
        const totalBytes = samples.reduce((sum, sample) => sum + sample.bytes, 0);
        return (
          <SectionCard key={definition.key}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
              <div>
                <SectionTitle>{definition.title}</SectionTitle>
                <div style={{ color: '#a0a39b', fontSize: 12, marginTop: -8 }}>{definition.detail}</div>
              </div>
              <div style={{ color: '#aaa', fontSize: 12, textAlign: 'right' }}>
                <strong style={{ color: '#e7e8e1', fontSize: 18, fontWeight: 600 }}>{average === null ? '—' : `${average} ms`}</strong>
                <div>{total.toLocaleString('es')} muestras · {totalBytes ? `${(totalBytes / 1024 / 1024).toFixed(1)} MB` : 'sin datos de tamaño'}</div>
              </div>
            </div>
            {!samples.length ? (
              <div style={{ color: '#92968d', fontSize: 12, marginTop: 16 }}>Sin mediciones en este periodo.</div>
            ) : (
              <div style={{ display: 'grid', gap: 12, marginTop: 18 }}>
                {platforms.map(platform => {
                  const points = samples
                    .filter(sample => sample.platform === platform.key)
                    .sort((a, b) => a.date.localeCompare(b.date));
                  if (!points.length) return null;
                  const maximum = Math.max(...points.map(point => point.averageMs), 1);
                  return (
                    <div key={platform.key} style={{ display: 'grid', gridTemplateColumns: '90px 1fr auto', gap: 12, alignItems: 'center' }}>
                      <span style={{ color: platform.color, fontSize: 12, fontWeight: 700 }}>{platform.label}</span>
                      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 3, height: 28 }}>
                        {points.map(point => (
                          <div
                            key={point.date}
                            title={`${point.date}: ${point.averageMs} ms; ${point.sampleCount} muestras`}
                            style={{
                              flex: 1,
                              height: `${Math.max((point.averageMs / maximum) * 100, 6)}%`,
                              minWidth: 3,
                              background: platform.color,
                              opacity: 0.8,
                              borderRadius: 0,
                            }}
                          />
                        ))}
                      </div>
                      <span style={{ color: '#777', fontSize: 11 }}>{points.reduce((sum, point) => sum + point.sampleCount, 0)} muestras</span>
                    </div>
                  );
                })}
              </div>
            )}
          </SectionCard>
        );
      })}
      <div style={{ color: '#92968d', fontSize: 11 }}>
        Muestras agregadas por día y plataforma; no se guardan usuario, IP ni canción. Retención máxima: {data?.retentionDays ?? 30} días.
      </div>
    </div>
  );
}

/* ─── main component ──────────────────────── */
function GlobalStatsPage({ user }: StatsPageProps) {
  const [stats, setStats] = useState<ServerStats | null>(null);
  const [performanceData, setPerformanceData] = useState<PerformanceData | null>(null);
  const [performanceDays, setPerformanceDays] = useState<7 | 30>(30);
  const [performanceError, setPerformanceError] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const load = () => {
    fetch('/api/stats', { credentials: 'include' })
      .then(r => (r.ok ? r.json() : Promise.reject('Error')))
      .then(d => { setStats(d); setLastUpdated(new Date()); })
      .catch(() => setError('No se pudieron cargar las estadísticas'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
    intervalRef.current = setInterval(load, 30_000);
    return () => { if (intervalRef.current) clearInterval(intervalRef.current); };
  }, []);

  useEffect(() => {
    let active = true;
    const loadPerformance = async () => {
      try {
        const response = await fetch(`/web/admin/performance?days=${performanceDays}`, { credentials: 'include' });
        if (!response.ok) throw new Error('No se pudieron cargar las métricas de rendimiento');
        const data = await response.json();
        if (active) {
          setPerformanceData(data);
          setPerformanceError('');
        }
      } catch {
        if (active) setPerformanceError('No se pudieron cargar las métricas de rendimiento');
      }
    };
    loadPerformance();
    const interval = setInterval(loadPerformance, 30_000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [performanceDays]);

  if (loading) return (
    <div className="loading">
      <div className="spinner" />
      Cargando estadísticas...
    </div>
  );

  if (error) return (
    <div className="page">
      <div className="alert alert-error">{error}</div>
    </div>
  );

  const latMin = stats?.latencySamples?.length ? Math.min(...stats.latencySamples) : null;
  const latMax = stats?.latencySamples?.length ? Math.max(...stats.latencySamples) : null;
  const procMin = stats?.processingTimes?.length ? Math.min(...stats.processingTimes) : null;
  const procMax = stats?.processingTimes?.length ? Math.max(...stats.processingTimes) : null;
  const maxSecs = stats?.dailyChart?.length ? Math.max(...stats.dailyChart.map(d => d.seconds), 1) : 1;

  // Latency health indicator
  const avgLat = stats?.avgLatencyMs ?? null;
  const latencyHealth = avgLat === null ? null : avgLat < 100 ? 'Excelente' : avgLat < 500 ? 'Normal' : 'Elevada';
  const latencyHealthColor = avgLat === null ? '#555' : avgLat < 100 ? '#1ed760' : avgLat < 500 ? '#f59e0b' : '#ef4444';

  return (
    <div className="page" style={{ maxWidth: 1100 }}>
      <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <div className="page-title">Estadísticas</div>
          <div className="page-subtitle">Actividad del servidor</div>
        </div>
        {lastUpdated && (
          <div style={{ color: '#92968d', fontSize: 12 }}>
            Actualizado {lastUpdated.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
          </div>
        )}
      </div>

      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
        columnGap: 28, marginBottom: 18,
      }}>
        <MetricCard
          value={fmtHours(stats?.totalListeningSeconds ?? 0)}
          label="Horas escuchadas"
          sub="entre todos los usuarios"
        />
        <MetricCard
          value={(stats?.totalSongsPlayed ?? 0).toLocaleString('es')}
          label="Canciones reproducidas"
          sub="total histórico"
        />
        <MetricCard
          value={stats?.avgLatencyMs != null ? `${stats.avgLatencyMs} ms` : '— ms'}
          label="Latencia media"
          sub="entre cliente y servidor"
        />
        <MetricCard
          value={stats?.avgProcessingMs != null ? `${stats.avgProcessingMs} ms` : '— ms'}
          label="Procesado medio"
          sub="por subida de canción"
        />
      </div>

      <SectionCard style={{ marginBottom: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <SectionTitle>Tiempos de uso y rendimiento</SectionTitle>
            <div style={{ color: '#92968d', fontSize: 12, marginTop: -8 }}>Subidas, descargas de audio y comienzo de reproducción por plataforma.</div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            {[7, 30].map(days => (
              <button
                key={days}
                type="button"
                className={performanceDays === days ? 'btn btn-primary' : 'btn btn-secondary'}
                onClick={() => setPerformanceDays(days as 7 | 30)}
              >
                {days} días
              </button>
            ))}
          </div>
        </div>
      </SectionCard>
      {performanceError && <div className="alert alert-error">{performanceError}</div>}
      <PerformanceCharts data={performanceData} />

      <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 14, marginBottom: 18, flexWrap: 'wrap' }}>
        <SectionCard>
          <SectionTitle>Estado del servidor</SectionTitle>
          <div style={{ color: '#aeb1a8', fontSize: 13, marginBottom: 16 }}>
            Estadísticas recibidas desde <strong style={{ color: '#e1e2db', fontWeight: 550 }}>{window.location.host}</strong>
          </div>

          <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap' }}>
            {stats?.uptime != null && (
              <div>
                <div style={{ color: '#e7e8e1', fontSize: 20, fontWeight: 600 }}>{fmtUptime(stats.uptime)}</div>
                <div style={{ color: '#92968d', fontSize: 12, marginTop: 2 }}>Tiempo activo</div>
              </div>
            )}
            {stats?.activeListeners != null && (
              <div>
                <div style={{ color: '#e7e8e1', fontSize: 20, fontWeight: 600 }}>{stats.activeListeners}</div>
                <div style={{ color: '#92968d', fontSize: 12, marginTop: 2 }}>Oyentes ahora</div>
              </div>
            )}
            {stats?.peakListeners != null && (
              <div>
                <div style={{ color: '#e7e8e1', fontSize: 20, fontWeight: 600 }}>{stats.peakListeners}</div>
                <div style={{ color: '#92968d', fontSize: 12, marginTop: 2 }}>Máximo de oyentes</div>
              </div>
            )}
          </div>
        </SectionCard>

        {latencyHealth && (
          <SectionCard style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', minWidth: 140, gap: 4 }}>
            <div style={{ color: latencyHealthColor, fontSize: 18, fontWeight: 600 }}>
              {latencyHealth}
            </div>
            <div style={{ color: '#92968d', fontSize: 12 }}>
              Estado de latencia
            </div>
          </SectionCard>
        )}
      </div>

      {/* ── Daily chart ── */}
      {stats?.dailyChart && stats.dailyChart.length > 0 && (
        <SectionCard style={{ marginBottom: 18 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 }}>
            <SectionTitle>Escucha diaria — últimos 7 días</SectionTitle>
            <span style={{ color: '#bfc2b8', fontSize: 12 }}>
              Máximo: {fmtHours(maxSecs)}
            </span>
          </div>
          <DailyChart data={stats.dailyChart} />
        </SectionCard>
      )}

      {/* ── Latency + Processing timelines side by side ── */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginBottom: 18 }}>
        <SectionCard>
          <RowLabel
            left="Latencia — últimas muestras"
            right={latMin !== null && latMax !== null ? `${latMin}–${latMax} ms` : undefined}
          />
          <Timeline samples={stats?.latencySamples ?? []} unit="ms" />
          <div style={{ display: 'flex', gap: 16, marginTop: 12 }}>
            {[['#1ed760', '< 100ms'], ['#f59e0b', '< 500ms'], ['#ef4444', '≥ 500ms']].map(([c, l]) => (
              <div key={l} style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                <span style={{ width: 8, height: 8, borderRadius: 2, background: c, display: 'inline-block' }} />
                <span style={{ color: '#92968d', fontSize: 11 }}>{l}</span>
              </div>
            ))}
          </div>
        </SectionCard>

        <SectionCard>
          <RowLabel
            left="Procesado — últimas subidas"
            right={procMin !== null && procMax !== null ? `${procMin}–${procMax} ms` : undefined}
          />
          <Timeline samples={stats?.processingTimes ?? []} unit="ms" />
          <div style={{ marginTop: 12, color: '#92968d', fontSize: 11 }}>
            {stats?.processingTimes?.length
              ? `${stats.processingTimes.length} muestras registradas`
              : 'Sin subidas recientes'}
          </div>
        </SectionCard>
      </div>

      {/* ── Top songs (si viene del API) ── */}
      {stats?.topSongs && stats.topSongs.length > 0 && (
        <SectionCard>
          <SectionTitle>Canciones más reproducidas</SectionTitle>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
            {stats.topSongs.map((song, i) => {
              const maxPlays = Math.max(...stats.topSongs!.map(s => s.plays), 1);
              return (
                <div key={i} style={{
                  display: 'grid',
                  gridTemplateColumns: '24px 1fr auto',
                  alignItems: 'center',
                  gap: 14,
                  padding: '12px 0',
                  borderBottom: i < stats.topSongs!.length - 1 ? '1px solid #353832' : 'none',
                }}>
                  <span style={{ color: '#92968d', fontSize: 13, fontWeight: 500 }}>
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  <div style={{ overflow: 'hidden' }}>
                    <div style={{ color: '#ccc', fontSize: 14, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {song.title}
                    </div>
                    <div style={{ color: '#a0a39b', fontSize: 12, marginTop: 2 }}>{song.artist}</div>
                    <div style={{
                      marginTop: 6, height: 2, background: '#353832', overflow: 'hidden',
                    }}>
                      <div style={{
                        height: '100%',
                        width: `${(song.plays / maxPlays) * 100}%`,
                        background: '#aeb1a8',
                        transition: 'width 0.5s',
                      }} />
                    </div>
                  </div>
                  <span style={{ color: '#1ed760', fontSize: 13, fontWeight: 700 }}>
                    {song.plays.toLocaleString('es')}
                  </span>
                </div>
              );
            })}
          </div>
        </SectionCard>
      )}
    </div>
  );
}

function PersonalStatsPage() {
  const [stats, setStats] = useState<{
    totalHours: number;
    totalSongsPlayed: number;
    currentStreak: number;
    dailyListening: Array<{ date: string; seconds: number }>;
    mostPlayedSong: { title: string; artist: string; playCount: number } | null;
    mostPlayedPlaylist: { name: string; playCount: number; type: string } | null;
    mostPlayedArtist: { name: string; playCount: number } | null;
    mostPlayedGenre: { name: string; playCount: number } | null;
  } | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    fetch('/web/stats/me', { credentials: 'include' })
      .then(response => response.ok ? response.json() : Promise.reject(new Error('Error')))
      .then(setStats)
      .catch(() => setError('No se pudieron cargar tus estadísticas'));
  }, []);

  if (error) return <div className="page"><div className="alert alert-error">{error}</div></div>;
  if (!stats) return <div className="loading"><div className="spinner" />Cargando tus estadísticas...</div>;

  const highlights = [
    {
      icon: '♫',
      label: 'CANCIÓN MÁS ESCUCHADA',
      name: stats.mostPlayedSong?.title,
      detail: stats.mostPlayedSong?.artist,
      plays: stats.mostPlayedSong?.playCount,
      tone: 'song',
    },
    {
      icon: '▤',
      label: 'PLAYLIST VIRTUAL MÁS ESCUCHADA',
      name: stats.mostPlayedPlaylist?.name,
      detail: 'Tu colección personal',
      plays: stats.mostPlayedPlaylist?.playCount,
      tone: 'playlist',
    },
    {
      icon: '✦',
      label: 'ARTISTA MÁS ESCUCHADO',
      name: stats.mostPlayedArtist?.name,
      detail: 'En todas tus canciones',
      plays: stats.mostPlayedArtist?.playCount,
      tone: 'artist',
    },
    {
      icon: '◈',
      label: 'GÉNERO MÁS ESCUCHADO',
      name: stats.mostPlayedGenre?.name,
      detail: 'Según tu historial de escucha',
      plays: stats.mostPlayedGenre?.playCount,
      tone: 'genre',
    },
  ];

  return (
    <div className="page personal-stats-page">
      <header className="personal-stats-heading">
        <div>
          <span className="home-section-kicker">TU ACTIVIDAD</span>
          <h1>Mis estadísticas</h1>
          <p>Una mirada a la música que forma parte de tus días.</p>
        </div>
        <span className="personal-stats-period">HISTORIAL DE TU CUENTA</span>
      </header>

      <div className="personal-stats-summary">
        <article>
          <span className="personal-summary-icon">◷</span>
          <div><small>TIEMPO DE ESCUCHA</small><strong>{stats.totalHours.toLocaleString('es')} h</strong></div>
          <p>Total acumulado</p>
        </article>
        <article>
          <span className="personal-summary-icon personal-summary-icon-blue">♫</span>
          <div><small>CANCIONES</small><strong>{stats.totalSongsPlayed.toLocaleString('es')}</strong></div>
          <p>Reproducciones registradas</p>
        </article>
        <article>
          <span className="personal-summary-icon personal-summary-icon-warm">✳</span>
          <div><small>RACHA ACTUAL</small><strong>{stats.currentStreak} días</strong></div>
          <p>Volviendo a escuchar</p>
        </article>
      </div>

      <section className="personal-highlights-section">
        <div className="personal-section-heading">
          <div><span className="home-section-kicker">TUS FAVORITOS</span><h2>Lo que más has escuchado</h2></div>
          <span>Ordenado por reproducciones</span>
        </div>
        <div className="personal-stats-highlights">
          {highlights.map(highlight => (
            <article className={`personal-highlight-card personal-highlight-${highlight.tone}`} key={highlight.tone}>
              <span className="personal-highlight-icon" aria-hidden="true">{highlight.icon}</span>
              <div className="personal-highlight-label">{highlight.label}</div>
              <strong title={highlight.name || undefined}>{highlight.name || 'Sin datos todavía'}</strong>
              <p>{highlight.name ? `${highlight.detail} · ${highlight.plays?.toLocaleString('es')} reproducciones` : 'Sigue escuchando para crear tu resumen.'}</p>
            </article>
          ))}
        </div>
        <p className="personal-stats-footnote">Las playlists mostradas corresponden a tus colecciones virtuales; el historial antiguo se conserva.</p>
      </section>

      <section className="personal-stats-chart">
        <div className="personal-section-heading">
          <div><span className="home-section-kicker">CONSTANCIA</span><h2>Escucha de los últimos 30 días</h2></div>
          <span>Minutos por día</span>
        </div>
        <DailyChart data={stats.dailyListening} />
      </section>
    </div>
  );
}

export default function StatsPage({ user, scope = 'personal' }: StatsPageProps) {
  return scope === 'global' ? <GlobalStatsPage user={user} /> : <PersonalStatsPage />;
}