import { useEffect, useState } from 'react';

interface UpdateData {
  version: string;
  versionCode: number;
  packageName: string;
  apkUrl?: string;
  apkSha256?: string;
  notes: string;
  pc?: {
    version: string;
    buildNumber?: number;
    exeUrl?: string;
    exeSha256?: string;
    notes: string;
  };
}

function DownloadIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 3v12m-5-5 5 5 5-5M4 17v3h16v-3" />
    </svg>
  );
}

function PlatformIcon({ platform }: { platform: 'android' | 'pc' }) {
  return platform === 'android' ? (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M7 8h10a3 3 0 0 1 3 3v6a2 2 0 0 1-2 2h-1v2h-2v-2H9v2H7v-2H6a2 2 0 0 1-2-2v-6a3 3 0 0 1 3-3Z" />
      <path d="m7 5-1.5-2M17 5l1.5-2M8 12h.01M16 12h.01" />
    </svg>
  ) : (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3" y="4" width="18" height="13" rx="2" />
      <path d="M8 21h8m-4-4v4" />
    </svg>
  );
}

export default function VersionPage() {
  const [updates, setUpdates] = useState<UpdateData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    fetch('/web/updates', { credentials: 'include' })
      .then(response => {
        if (!response.ok) throw new Error('No se pudieron cargar las descargas');
        return response.json();
      })
      .then(data => {
        if (active) setUpdates(data);
      })
      .catch(() => {
        if (active) setError('No pudimos cargar los instaladores. Vuelve a intentarlo más tarde.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  if (loading) {
    return <div className="page"><div className="loading"><div className="spinner" />Preparando descargas...</div></div>;
  }
  if (error || !updates) {
    return <div className="page"><div className="alert alert-error" role="alert">{error || 'No hay información de descarga disponible.'}</div></div>;
  }

  const platforms = [
    {
      id: 'android',
      name: 'Android',
      description: 'Lleva tu biblioteca y tus playlists contigo.',
      version: updates.version,
      notes: updates.notes,
      url: updates.apkUrl || `/downloads/yfitopsapp-${updates.version}.apk`,
      checksum: updates.apkSha256,
      file: `APK · ${updates.packageName}`,
      icon: <PlatformIcon platform="android" />,
      className: 'download-card-android',
    },
    {
      id: 'pc',
      name: 'Windows',
      description: 'Tu experiencia completa de YFitops en el escritorio.',
      version: updates.pc
        ? `${updates.pc.version}${updates.pc.buildNumber ? ` · compilación ${updates.pc.buildNumber}` : ''}`
        : undefined,
      notes: updates.pc?.notes,
      url: updates.pc?.exeUrl || (updates.pc?.version ? `/downloads/yfitopspc-${updates.pc.version}.exe` : ''),
      checksum: updates.pc?.exeSha256,
      file: 'Instalador · EXE',
      icon: <PlatformIcon platform="pc" />,
      className: 'download-card-windows',
    },
  ];

  return (
    <div className="page downloads-page">
      <header className="downloads-heading">
        <span className="home-section-kicker">DESCARGAS OFICIALES</span>
        <h1>YFitops en tus dispositivos</h1>
        <p>Instala la aplicación y sigue escuchando desde donde quieras.</p>
      </header>

      <section className="downloads-grid" aria-label="Aplicaciones disponibles">
        {platforms.map(platform => (
          <article className={`download-card ${platform.className}`} key={platform.id}>
            <div className="download-card-top">
              <span className="download-platform-icon">{platform.icon}</span>
              <span className="download-current">DESCARGA OFICIAL</span>
            </div>
            <div className="download-card-copy">
              <span>{platform.file}</span>
              <h2>{platform.name}</h2>
              <p>{platform.description}</p>
            </div>
            <div className="download-version-line">
              <strong>v{platform.version || '—'}</strong>
              <span>{platform.id === 'android' ? 'Teléfonos y tablets' : 'Windows 10 y posteriores'}</span>
            </div>
            {platform.notes && <details className="download-notes">
              <summary>Qué incluye esta versión</summary>
              <p>{platform.notes}</p>
            </details>}
            <a className="download-action" href={platform.url} download>
              <DownloadIcon />
              Descargar para {platform.name}
            </a>
            {platform.checksum && <details className="download-checksum">
              <summary>Verificar archivo (SHA-256)</summary>
              <code>{platform.checksum}</code>
            </details>}
          </article>
        ))}
      </section>

      <aside className="downloads-help">
        <span aria-hidden="true">i</span>
        <p>Descarga solo instaladores desde esta página. Android puede pedir permiso para instalar aplicaciones obtenidas fuera de Play Store; Windows puede mostrar una confirmación antes de abrir el instalador.</p>
      </aside>
    </div>
  );
}
