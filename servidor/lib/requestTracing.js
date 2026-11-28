import { randomUUID } from 'crypto';

const ERROR_CODES = {
  400: 'BAD_REQUEST',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  413: 'PAYLOAD_TOO_LARGE',
  429: 'RATE_LIMITED',
};

function safeLogValue(value, maximumLength = 160) {
  return String(value || '').replace(/[\r\n\t"]/g, ' ').slice(0, maximumLength);
}

function errorMessage(payload, status) {
  if (status >= 500) return 'Error interno del servidor.';
  if (typeof payload === 'string') return payload;
  if (typeof payload?.error === 'string') return payload.error;
  if (typeof payload?.error?.message === 'string') return payload.error.message;
  if (typeof payload?.message === 'string') return payload.message;
  return 'La solicitud no se pudo completar.';
}

export function formatErrorResponse(payload, status, requestId) {
  const message = errorMessage(payload, status);
  return {
    error: message,
    code: status >= 500 ? 'INTERNAL_ERROR' : ERROR_CODES[status] || 'REQUEST_FAILED',
    message,
    requestId,
  };
}

export function installRequestTracing(app) {
  app.use((req, res, next) => {
    const requestId = randomUUID();
    const startedAt = Date.now();
    req.requestId = requestId;
    res.setHeader('X-Request-Id', requestId);

    const sendJson = res.json.bind(res);
    res.json = (payload) => sendJson(
      res.statusCode >= 400
        ? formatErrorResponse(payload, res.statusCode, requestId)
        : payload
    );

    res.on('finish', () => {
      if (res.statusCode === 304 || (req.path === '/web/admin/playlists/scan-status' && res.statusCode < 400)) return;
      const mediaPath = req.path.startsWith('/canciones/')
        || req.path.startsWith('/playlist/')
        || req.path.startsWith('/Colection/');
      const range = mediaPath ? safeLogValue(req.headers.range, 120) : '';
      const contentRange = mediaPath ? safeLogValue(res.getHeader('Content-Range'), 120) : '';
      const mediaTrace = range || contentRange || res.statusCode === 206 || res.statusCode === 416
        ? ` range="${range}" contentRange="${contentRange}"`
        : '';
      console.info(`[REQUEST] id=${requestId} method=${req.method} path=${safeLogValue(req.path)} status=${res.statusCode} durationMs=${Date.now() - startedAt}${mediaTrace}`);
    });
    next();
  });

  for (const method of ['get', 'post', 'put', 'patch', 'delete', 'all']) {
    const register = app[method].bind(app);
    app[method] = (...args) => {
      if (typeof args[0] !== 'string') return register(...args);
      const handlers = args.slice(1).map((handler) => {
        if (typeof handler !== 'function') return handler;
        return (req, res, next) => {
          try {
            const result = handler(req, res, next);
            if (result && typeof result.then === 'function') {
              result.catch(next);
            }
          } catch (error) {
            next(error);
          }
        };
      });
      return register(args[0], ...handlers);
    };
  }
}

export function requestErrorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);
  const errorType = safeLogValue(error?.code || error?.name || 'Error');
  const uploadLimit = typeof error?.code === 'string' && error.code.startsWith('LIMIT_');
  const status = error?.code === 'LIMIT_FILE_SIZE'
    ? 413
    : uploadLimit || error?.status === 400
      ? 400
      : Number.isInteger(error?.status) && error.status >= 400 && error.status < 600
        ? error.status
        : 500;
  const publicMessage = status < 500 && error?.publicMessage === true
    ? safeLogValue(error.message, 300)
    : '';
  const detail = publicMessage ? ` message="${publicMessage}"` : '';
  console.error(`[REQUEST-ERROR] id=${req.requestId} method=${req.method} path=${req.path} status=${status} error=${errorType}${detail}`);
  res.status(status).json(formatErrorResponse(publicMessage || null, status, req.requestId));
}
