import { AUDIO_EXTS } from './config.js';
import { getConnection } from './mysql.js';

const platforms = new Set(['android', 'pc', 'tv', 'web', 'unknown']);

function normalizedPlatform(value) {
  return platforms.has(value) ? value : 'unknown';
}

export async function recordPerformanceMetric({ metricType, platform, durationMs, bytes = null, success = true }) {
  if (!['upload', 'download', 'playback_start'].includes(metricType)) {
    throw new Error('Tipo de métrica de rendimiento no válido');
  }
  if (!Number.isInteger(durationMs) || durationMs < 0 || durationMs > 24 * 60 * 60 * 1000) {
    throw new Error('Duración de métrica fuera de rango');
  }
  const safeBytes = Number.isSafeInteger(bytes) && bytes >= 0 ? bytes : null;
  const pool = await getConnection();
  await pool.execute(
    `INSERT INTO performance_metrics (metric_type, platform, duration_ms, bytes, success)
     VALUES (?, ?, ?, ?, ?)`,
    [metricType, normalizedPlatform(platform), durationMs, safeBytes, success ? 1 : 0]
  );
}

export async function cleanupExpiredPerformanceMetrics() {
  const pool = await getConnection();
  await pool.execute('DELETE FROM performance_metrics WHERE created_at < DATE_SUB(NOW(), INTERVAL 30 DAY)');
}

export function measureRequest(metricType, platform) {
  return (req, res, next) => {
    const startedAt = performance.now();
    const requestBytes = Number.parseInt(req.headers['content-length'] || '', 10);
    res.once('finish', () => {
      const durationMs = Math.max(0, Math.round(performance.now() - startedAt));
      recordPerformanceMetric({
        metricType,
        platform: typeof platform === 'function' ? platform(req) : platform,
        durationMs,
        bytes: Number.isSafeInteger(requestBytes) ? requestBytes : null,
        success: res.statusCode >= 200 && res.statusCode < 400,
      }).catch(error => console.error('[METRICS] No se pudo guardar una medición de solicitud:', error.message));
    });
    next();
  };
}

export function measureAudioDownload(req, res, next) {
  const extension = req.path.slice(req.path.lastIndexOf('.')).toLowerCase();
  if (!AUDIO_EXTS.includes(extension)) return next();
  const startedAt = performance.now();
  res.once('finish', () => {
    if (res.statusCode < 200 || res.statusCode >= 400) return;
    const durationMs = Math.max(0, Math.round(performance.now() - startedAt));
    const responseBytes = Number.parseInt(res.getHeader('content-length') || '', 10);
    const userAgent = req.headers['user-agent'] || '';
    const requestedPlatform = req.headers['x-yfitops-client'] || req.query.yfitops_client;
    const normalizedRequestedPlatform = String(requestedPlatform || '').trim().toLowerCase();
    const platform = platforms.has(normalizedRequestedPlatform)
      ? normalizedRequestedPlatform
      : /YFitops-TV|Tizen|Smart-TV|HbbTV/i.test(userAgent)
        ? 'tv'
        : /Electron/i.test(userAgent)
          ? 'pc'
          : /Android|ExoPlayer|okhttp/i.test(userAgent)
            ? 'android'
            : /YFitops-PC|Windows|Linux/i.test(userAgent)
              ? 'pc'
              : /Mozilla|Chrome|Safari|Firefox|Edge/i.test(userAgent)
                ? 'web'
                : 'unknown';
    recordPerformanceMetric({
      metricType: 'download',
      platform,
      durationMs,
      bytes: Number.isSafeInteger(responseBytes) ? responseBytes : null,
    }).catch(error => console.error('[METRICS] No se pudo guardar una medición de descarga:', error.message));
  });
  next();
}

export async function getPerformanceMetrics(days = 30) {
  const boundedDays = [7, 30].includes(Number(days)) ? Number(days) : 30;
  const pool = await getConnection();
  const [rows] = await pool.execute(
    `SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS date,
            metric_type AS metricType,
            platform,
            COUNT(*) AS sampleCount,
            ROUND(AVG(duration_ms)) AS averageMs,
            MIN(duration_ms) AS minMs,
            MAX(duration_ms) AS maxMs,
            ROUND(AVG(success) * 100) AS successRate,
            SUM(COALESCE(bytes, 0)) AS bytes
     FROM performance_metrics
     WHERE created_at >= DATE_SUB(NOW(), INTERVAL ${boundedDays} DAY)
     GROUP BY DATE_FORMAT(created_at, '%Y-%m-%d'), metric_type, platform
     ORDER BY date ASC, metric_type ASC, platform ASC`
  );
  return {
    days: boundedDays,
    retentionDays: 30,
    metrics: rows.map(row => ({
      ...row,
      sampleCount: Number(row.sampleCount),
      averageMs: Number(row.averageMs),
      minMs: Number(row.minMs),
      maxMs: Number(row.maxMs),
      successRate: Number(row.successRate),
      bytes: Number(row.bytes),
    })),
  };
}
