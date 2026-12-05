import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { getConnection } from './mysql.js';
import { PC_JWT_SECRET } from './config.js';
import { getUserRole } from './serviceState.js';
import {
  createDeviceSession,
  normalizeDeviceName,
  validateOptionalLocation,
} from './deviceSessions.js';

const QR_REQUEST_TTL_SECONDS = 120;

function hashSecret(secret) {
  return crypto.createHash('sha256').update(secret).digest('hex');
}

function secretMatches(secret, expectedHash) {
  if (typeof secret !== 'string' || typeof expectedHash !== 'string') return false;
  const actual = Buffer.from(hashSecret(secret), 'hex');
  const expected = Buffer.from(expectedHash, 'hex');
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

function requestFailure(res, error, message) {
  console.error(`[SECURITY] ${message}:`, error.message);
  return res.status(500).json({ error: message });
}

function qrRequestId(value) {
  return typeof value === 'string'
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

async function lockQrRequest(connection, requestId, secret) {
  if (!qrRequestId(requestId) || typeof secret !== 'string' || secret.length < 32 || secret.length > 128) {
    return null;
  }
  const [rows] = await connection.execute(
    `SELECT request_id, secret_hash, device_type, device_name, status, user_id,
            session_id, token_delivered_at, expires_at, expires_at <= UTC_TIMESTAMP() AS is_expired,
            approval_auth_version,
            DATE_FORMAT(expires_at, '%Y-%m-%dT%H:%i:%s.000Z') AS expires_at_iso
     FROM qr_login_requests WHERE request_id = ? FOR UPDATE`,
    [requestId]
  );
  const request = rows[0];
  if (!request || !secretMatches(secret, request.secret_hash)) return null;
  return request;
}

async function expireQrRequest(connection, request) {
  const undelivered = request.status === 'pending'
    || (request.status === 'approved' && !request.token_delivered_at);
  if (undelivered && Number(request.is_expired)) {
    await connection.execute(
      `UPDATE qr_login_requests SET status = 'expired'
       WHERE request_id = ? AND status IN ('pending', 'approved') AND token_delivered_at IS NULL`,
      [request.request_id]
    );
    if (request.session_id) {
      await connection.execute(
        `UPDATE device_sessions SET revoked_at = UTC_TIMESTAMP()
         WHERE id = ? AND revoked_at IS NULL`,
        [request.session_id]
      );
    }
    request.status = 'expired';
  }
}

export function registerQrRequestRoutes(app) {
  app.post('/auth/qr/requests', async (req, res) => {
    const { deviceType, deviceName } = req.body || {};
    if (!['pc', 'tv'].includes(deviceType)) {
      return res.status(400).json({ error: "deviceType debe ser 'pc' o 'tv'" });
    }
    if (typeof deviceName !== 'string' || !deviceName.trim()) {
      return res.status(400).json({ error: 'Falta el nombre del dispositivo' });
    }
    const requestId = crypto.randomUUID();
    const requestSecret = crypto.randomBytes(32).toString('base64url');
    const secretHash = hashSecret(requestSecret);
    try {
      const pool = await getConnection();
      const [result] = await pool.execute(
        `INSERT INTO qr_login_requests
           (request_id, secret_hash, device_type, device_name, expires_at)
         VALUES (?, ?, ?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL ${QR_REQUEST_TTL_SECONDS} SECOND))`,
        [requestId, secretHash, deviceType, normalizeDeviceName(deviceName, deviceType)]
      );
      if (!result.affectedRows) throw new Error('No se pudo crear la solicitud QR');
      const [rows] = await pool.execute(
        `SELECT DATE_FORMAT(expires_at, '%Y-%m-%dT%H:%i:%s.000Z') AS expires_at
         FROM qr_login_requests WHERE request_id = ?`,
        [requestId]
      );
      if (!rows[0]) throw new Error('No se pudo leer la expiración de la solicitud QR');
      res.set('Cache-Control', 'no-store');
      return res.status(201).json({
        requestId,
        requestSecret,
        qrPayload: JSON.stringify({ requestId, requestSecret }),
        expiresAt: rows[0].expires_at,
      });
    } catch (error) {
      return requestFailure(res, error, 'No se pudo crear la solicitud QR');
    }
  });

  app.get('/auth/qr/requests/:requestId', async (req, res) => {
    const { requestId } = req.params;
    const { secret } = req.query;
    if (!qrRequestId(requestId) || typeof secret !== 'string') {
      return res.status(400).json({ error: 'Solicitud QR no válida' });
    }
    let connection;
    try {
      const pool = await getConnection();
      connection = await pool.getConnection();
      await connection.beginTransaction();
      const request = await lockQrRequest(connection, requestId, secret);
      if (!request) {
        await connection.rollback();
        return res.status(404).json({ error: 'Solicitud QR no encontrada' });
      }
      await expireQrRequest(connection, request);
      const response = { status: request.status };
      if (request.status === 'approved' && !request.token_delivered_at) {
        const [sessions] = await connection.execute(
          `SELECT ds.id AS session_id, ds.revoked_at, u.username, u.auth_version
           FROM device_sessions ds
           JOIN users u ON u.id = ds.user_id
           WHERE ds.id = ? AND ds.user_id = ?`,
          [request.session_id, request.user_id]
        );
        const session = sessions[0];
        if (session && !session.revoked_at) {
          if (Number(session.auth_version || 0) !== Number(request.approval_auth_version)) {
            await connection.execute(
              `UPDATE qr_login_requests SET status = 'expired'
               WHERE request_id = ? AND status = 'approved' AND token_delivered_at IS NULL`,
              [requestId]
            );
            await connection.execute(
              `UPDATE device_sessions SET revoked_at = UTC_TIMESTAMP()
               WHERE id = ? AND revoked_at IS NULL`,
              [session.session_id]
            );
            request.status = 'expired';
            response.status = 'expired';
          } else {
            const token = jwt.sign(
              {
                username: session.username,
                id: request.user_id,
                role: getUserRole({ username: session.username }),
                authVersion: request.approval_auth_version,
                sessionId: session.session_id,
              },
              PC_JWT_SECRET,
              { expiresIn: '30d' }
            );
            const [delivery] = await connection.execute(
              `UPDATE qr_login_requests SET token_delivered_at = UTC_TIMESTAMP()
               WHERE request_id = ? AND token_delivered_at IS NULL AND expires_at > UTC_TIMESTAMP()`,
              [requestId]
            );
            if (delivery.affectedRows === 1) {
              response.token = token;
              response.username = session.username;
              response.role = getUserRole({ username: session.username });
            } else {
              request.is_expired = 1;
              await expireQrRequest(connection, request);
              response.status = request.status;
            }
          }
        }
      }
      await connection.commit();
      res.set('Cache-Control', 'no-store');
      return res.json(response);
    } catch (error) {
      if (connection) await connection.rollback();
      return requestFailure(res, error, 'No se pudo consultar la solicitud QR');
    } finally {
      if (connection) connection.release();
    }
  });
}

export function registerSecurityRoutes(app, prefix, middleware, getUser) {
  const base = `${prefix}/security`;

  app.post(`${base}/qr/inspect`, middleware, async (req, res) => {
    const { requestId, requestSecret } = req.body || {};
    if (!qrRequestId(requestId) || typeof requestSecret !== 'string') {
      return res.status(400).json({ error: 'Solicitud QR no válida' });
    }
    let connection;
    try {
      const pool = await getConnection();
      connection = await pool.getConnection();
      await connection.beginTransaction();
      const request = await lockQrRequest(connection, requestId, requestSecret);
      if (!request) {
        await connection.rollback();
        return res.status(404).json({ error: 'Solicitud QR no encontrada' });
      }
      await expireQrRequest(connection, request);
      if (request.status !== 'pending') {
        await connection.commit();
        return res.status(409).json({ error: 'La solicitud QR ya no está pendiente' });
      }
      await connection.commit();
      res.set('Cache-Control', 'no-store');
      return res.json({
        deviceType: request.device_type,
        deviceName: request.device_name,
        expiresAt: request.expires_at_iso,
      });
    } catch (error) {
      if (connection) await connection.rollback();
      return requestFailure(res, error, 'No se pudo inspeccionar la solicitud QR');
    } finally {
      if (connection) connection.release();
    }
  });

  app.post(`${base}/qr/approve`, middleware, async (req, res) => {
    const { requestId, requestSecret, location } = req.body || {};
    if (!qrRequestId(requestId) || typeof requestSecret !== 'string') {
      return res.status(400).json({ error: 'Solicitud QR no válida' });
    }
    const coordinates = validateOptionalLocation(location);
    if (coordinates?.error) return res.status(400).json({ error: coordinates.error });
    const user = getUser(req);
    let connection;
    try {
      const pool = await getConnection();
      connection = await pool.getConnection();
      await connection.beginTransaction();
      const request = await lockQrRequest(connection, requestId, requestSecret);
      if (!request) {
        await connection.rollback();
        return res.status(404).json({ error: 'Solicitud QR no encontrada' });
      }
      await expireQrRequest(connection, request);
      if (request.status !== 'pending') {
        await connection.commit();
        return res.status(409).json({ error: 'La solicitud QR ya no está pendiente' });
      }
      const [users] = await connection.execute(
        'SELECT id, auth_version FROM users WHERE id = ?',
        [user.id]
      );
      if (!users[0]) {
        await connection.rollback();
        return res.status(401).json({ error: 'La cuenta ya no está disponible' });
      }
      if (Number(users[0].auth_version || 0) !== Number(user.authVersion || 0)) {
        await connection.rollback();
        return res.status(401).json({ error: 'La sesión ya no está activa' });
      }
      const sessionId = await createDeviceSession(
        user.id,
        request.device_type,
        request.device_name,
        connection
      );
      if (coordinates) {
        await connection.execute(
          `UPDATE device_sessions
           SET location_latitude = ?, location_longitude = ?, location_updated_at = UTC_TIMESTAMP()
           WHERE id = ? AND user_id = ?`,
          [coordinates.latitude, coordinates.longitude, sessionId, user.id]
        );
      }
      const [result] = await connection.execute(
        `UPDATE qr_login_requests
         SET status = 'approved', user_id = ?, session_id = ?, approval_auth_version = ?,
             approved_at = UTC_TIMESTAMP()
         WHERE request_id = ? AND status = 'pending' AND expires_at > UTC_TIMESTAMP()`,
        [user.id, sessionId, users[0].auth_version, requestId]
      );
      if (result.affectedRows !== 1) {
        await connection.rollback();
        return res.status(409).json({ error: 'La solicitud QR ya no está pendiente' });
      }
      await connection.commit();
      return res.json({ approved: true });
    } catch (error) {
      if (connection) await connection.rollback();
      return requestFailure(res, error, 'No se pudo aprobar la solicitud QR');
    } finally {
      if (connection) connection.release();
    }
  });

  app.post(`${base}/qr/reject`, middleware, async (req, res) => {
    const { requestId, requestSecret } = req.body || {};
    if (!qrRequestId(requestId) || typeof requestSecret !== 'string') {
      return res.status(400).json({ error: 'Solicitud QR no válida' });
    }
    let connection;
    try {
      const pool = await getConnection();
      connection = await pool.getConnection();
      await connection.beginTransaction();
      const request = await lockQrRequest(connection, requestId, requestSecret);
      if (!request) {
        await connection.rollback();
        return res.status(404).json({ error: 'Solicitud QR no encontrada' });
      }
      await expireQrRequest(connection, request);
      if (request.status !== 'pending') {
        await connection.commit();
        return res.status(409).json({ error: 'La solicitud QR ya no está pendiente' });
      }
      const [result] = await connection.execute(
        `UPDATE qr_login_requests SET status = 'rejected', rejected_at = UTC_TIMESTAMP()
         WHERE request_id = ? AND status = 'pending' AND expires_at > UTC_TIMESTAMP()`,
        [requestId]
      );
      if (result.affectedRows !== 1) {
        await connection.rollback();
        return res.status(409).json({ error: 'La solicitud QR ya no está pendiente' });
      }
      await connection.commit();
      return res.json({ rejected: true });
    } catch (error) {
      if (connection) await connection.rollback();
      return requestFailure(res, error, 'No se pudo rechazar la solicitud QR');
    } finally {
      if (connection) connection.release();
    }
  });

  app.get(`${base}/sessions`, middleware, async (req, res) => {
    try {
      const user = getUser(req);
      const pool = await getConnection();
      const [rows] = await pool.execute(
        `SELECT id, device_type, device_name, created_at, last_seen_at, revoked_at,
                location_latitude, location_longitude, location_updated_at
         FROM device_sessions WHERE user_id = ? ORDER BY created_at DESC`,
        [user.id]
      );
      res.set('Cache-Control', 'no-store');
      return res.json({
        sessions: rows.map(session => ({
          sessionId: session.id,
          isCurrent: String(session.id) === String(user.sessionId),
          deviceType: session.device_type,
          deviceName: session.device_name,
          createdAt: session.created_at,
          lastSeenAt: session.last_seen_at,
          active: !session.revoked_at,
          revokedAt: session.revoked_at,
          location: session.location_latitude === null || session.location_longitude === null
            ? { available: false }
            : {
              available: true,
              latitude: Number(session.location_latitude),
              longitude: Number(session.location_longitude),
              updatedAt: session.location_updated_at,
            },
        })),
      });
    } catch (error) {
      return requestFailure(res, error, 'No se pudieron consultar las sesiones');
    }
  });

  app.delete(`${base}/sessions/:sessionId`, middleware, async (req, res) => {
    if (!qrRequestId(req.params.sessionId)) {
      return res.status(400).json({ error: 'Sesión no válida' });
    }
    if (String(req.params.sessionId) === String(getUser(req).sessionId)) {
      return res.status(409).json({ error: 'No puedes revocar la sesión actual desde este dispositivo' });
    }
    try {
      const user = getUser(req);
      const pool = await getConnection();
      const [result] = await pool.execute(
        `UPDATE device_sessions SET revoked_at = UTC_TIMESTAMP()
         WHERE id = ? AND user_id = ? AND revoked_at IS NULL`,
        [req.params.sessionId, user.id]
      );
      if (!result.affectedRows) {
        const [rows] = await pool.execute(
          'SELECT id FROM device_sessions WHERE id = ? AND user_id = ?',
          [req.params.sessionId, user.id]
        );
        return res.status(rows.length ? 409 : 404).json({
          error: rows.length ? 'La sesión ya está revocada' : 'Sesión no encontrada',
        });
      }
      return res.json({ revoked: true });
    } catch (error) {
      return requestFailure(res, error, 'No se pudo revocar la sesión');
    }
  });

  app.patch(`${base}/location`, middleware, async (req, res) => {
    const coordinates = validateOptionalLocation(req.body);
    if (coordinates?.error) return res.status(400).json({ error: coordinates.error });
    if (!coordinates) return res.status(400).json({ error: 'Debes enviar latitud y longitud explícitamente' });
    const user = getUser(req);
    if (typeof user.sessionId !== 'string' || !qrRequestId(user.sessionId)) {
      return res.status(409).json({ error: 'Esta sesión no admite ubicación; inicia sesión de nuevo' });
    }
    try {
      const pool = await getConnection();
      const [result] = await pool.execute(
        `UPDATE device_sessions
         SET location_latitude = ?, location_longitude = ?, location_updated_at = UTC_TIMESTAMP()
         WHERE id = ? AND user_id = ? AND revoked_at IS NULL`,
        [coordinates.latitude, coordinates.longitude, user.sessionId, user.id]
      );
      if (!result.affectedRows) return res.status(401).json({ error: 'La sesión ya no está activa' });
      return res.json({ available: true, ...coordinates });
    } catch (error) {
      return requestFailure(res, error, 'No se pudo actualizar la ubicación');
    }
  });

  app.delete(`${base}/location`, middleware, async (req, res) => {
    const user = getUser(req);
    if (!user.sessionId) {
      return res.status(409).json({ error: 'Esta sesión no admite ubicación; inicia sesión de nuevo' });
    }
    try {
      const pool = await getConnection();
      const [result] = await pool.execute(
        `UPDATE device_sessions
         SET location_latitude = NULL, location_longitude = NULL, location_updated_at = NULL
         WHERE id = ? AND user_id = ? AND revoked_at IS NULL`,
        [user.sessionId, user.id]
      );
      if (!result.affectedRows) return res.status(401).json({ error: 'La sesión ya no está activa' });
      return res.json({ available: false });
    } catch (error) {
      return requestFailure(res, error, 'No se pudo borrar la ubicación de esta sesión');
    }
  });
}
