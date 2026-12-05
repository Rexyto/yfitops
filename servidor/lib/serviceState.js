import { getConnection } from './mysql.js';
import { CONTACTO } from './config.js';

function formatMaintenanceRow(row) {
  return {
    active: Number(row.active) === 1,
    reason: row.reason || '',
    scheduledAt: row.scheduled_at || null,
  };
}

export async function getMaintenanceStatus() {
  const pool = await getConnection();
  const [rows] = await pool.execute(
    `SELECT active, reason,
            DATE_FORMAT(scheduled_at, '%Y-%m-%dT%H:%i:%s.000Z') AS scheduled_at
     FROM service_maintenance WHERE id = 1`
  );
  if (!rows[0]) throw new Error('No existe el estado de mantenimiento global');
  return formatMaintenanceRow(rows[0]);
}

export function validateMaintenanceUpdate(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || typeof body.active !== 'boolean') {
    return { error: 'active debe ser un booleano' };
  }
  if (typeof body.reason !== 'string' || body.reason.trim().length > 500) {
    return { error: 'reason debe ser un texto de hasta 500 caracteres' };
  }
  let scheduledAt = null;
  if (body.scheduledAt !== null && body.scheduledAt !== undefined) {
    if (typeof body.scheduledAt !== 'string' || !/(?:Z|[+-]\d{2}:\d{2})$/i.test(body.scheduledAt)) {
      return { error: 'scheduledAt debe ser una fecha ISO con zona horaria o null' };
    }
    const time = Date.parse(body.scheduledAt);
    if (!Number.isFinite(time)) return { error: 'scheduledAt no es una fecha válida' };
    scheduledAt = new Date(time).toISOString().slice(0, 19).replace('T', ' ');
  }
  return { value: { active: body.active, reason: body.reason.trim(), scheduledAt } };
}

export async function updateMaintenanceStatus(status) {
  const pool = await getConnection();
  await pool.execute(
    `INSERT INTO service_maintenance (id, active, reason, scheduled_at, updated_at)
     VALUES (1, ?, ?, ?, UTC_TIMESTAMP())
     ON DUPLICATE KEY UPDATE
       active = VALUES(active),
       reason = VALUES(reason),
       scheduled_at = VALUES(scheduled_at),
       updated_at = UTC_TIMESTAMP()`,
    [status.active ? 1 : 0, status.reason, status.scheduledAt]
  );
  return getMaintenanceStatus();
}

export async function setUserSuspended(userId, suspended) {
  const pool = await getConnection();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [users] = await connection.execute(
      'SELECT id, username, suspended_at FROM users WHERE id = ? FOR UPDATE',
      [userId]
    );
    const user = users[0];
    if (!user) {
      await connection.rollback();
      return { notFound: true };
    }
    if (suspended && user.username === 'rexy') {
      await connection.rollback();
      return { forbidden: true };
    }
    if (suspended) {
      if (!user.suspended_at) {
        await connection.execute(
          'UPDATE users SET suspended_at = UTC_TIMESTAMP(), auth_version = auth_version + 1 WHERE id = ?',
          [userId]
        );
      }
      await connection.execute(
        'UPDATE device_sessions SET revoked_at = UTC_TIMESTAMP() WHERE user_id = ? AND revoked_at IS NULL',
        [userId]
      );
    } else {
      await connection.execute('UPDATE users SET suspended_at = NULL WHERE id = ?', [userId]);
    }
    await connection.commit();
    return { id: user.id, suspended };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export function getUserRole(user) {
  return user?.role === 'superadmin' || user?.username === 'rexy' ? 'superadmin' : 'user';
}

export async function rejectUnavailableLogin(user, res) {
  if (user.suspendedAt) {
    res.status(403).json({
      error: 'Esta cuenta ha sido suspendida',
      code: 'ACCOUNT_SUSPENDED',
      contact: CONTACTO,
    });
    return true;
  }
  return rejectMaintenanceUse({ ...user, role: getUserRole(user) }, res, true);
}

export async function rejectMaintenanceUse(user, res, allowSuperadmin = false) {
  if (allowSuperadmin && getUserRole(user) === 'superadmin') return false;
  const maintenance = await getMaintenanceStatus();
  if (maintenance.active) {
    res.status(503).json({
      error: 'El servicio está en mantenimiento',
      code: 'SERVICE_MAINTENANCE',
      maintenance: { active: true, reason: maintenance.reason },
    });
    return true;
  }
  return false;
}
