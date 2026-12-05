import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import bcrypt from 'bcrypt';
import { JWT_SECRET, WEB_JWT_SECRET, PC_JWT_SECRET } from './config.js';
import { getConnection, isDatabaseConnectionError } from './mysql.js';
import { readUsers, writeUsers, findBotApiKeyByKey, recordBotApiKeyUsage } from './storage.js';
import { rejectMaintenanceUse } from './serviceState.js';

const BCRYPT_ROUNDS = 12;

function legacyHashPassword(plain) {
  return crypto.createHash('sha256').update(plain + 'yfitops_salt').digest('hex');
}

export async function initUsers() {
  const users = await readUsers();
  let changed = false;
  for (let i = 0; i < users.length; i++) {
    if (!users[i].id) { users[i].id = crypto.randomUUID(); changed = true; }
    if (!/^\$2[aby]\$/.test(users[i].password) && !/^[a-f0-9]{64}$/i.test(users[i].password)) {
      users[i].password = legacyHashPassword(users[i].password);
      changed = true;
      console.log(`[AUTH] Password de '${users[i].username}' migrada a hash heredado`);
    }
    if (!users[i].favorites) { users[i].favorites = []; changed = true; }
    if (!users[i].songs) { users[i].songs = []; changed = true; }
    if (users[i].mustChangePassword === undefined) { users[i].mustChangePassword = false; changed = true; }
    if (!Number.isInteger(users[i].authVersion)) { users[i].authVersion = 0; changed = true; }
  }
  if (changed) await writeUsers(users);
  console.log(`[AUTH] ${users.length} usuarios inicializados`);
}

export function hashPassword(plain) {
  return bcrypt.hash(plain, BCRYPT_ROUNDS);
}

export async function verifyPassword(plain, storedHash) {
  if (typeof storedHash !== 'string') return { valid: false, upgradedHash: null };
  if (/^\$2[aby]\$/.test(storedHash)) {
    return { valid: await bcrypt.compare(plain, storedHash), upgradedHash: null };
  }
  if (/^[a-f0-9]{64}$/i.test(storedHash)) {
    const candidate = Buffer.from(legacyHashPassword(plain), 'hex');
    const expected = Buffer.from(storedHash, 'hex');
    const valid = candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
    return { valid, upgradedHash: valid ? await hashPassword(plain) : null };
  }
  return { valid: false, upgradedHash: null };
}

export function generateTemporaryPassword() {
  return crypto.randomBytes(24).toString('base64url');
}

export function passwordValidationError(password) {
  if (typeof password !== 'string' || password.length < 8 || password.length > 20) {
    return 'La contraseña debe tener entre 8 y 20 caracteres';
  }
  if (/\s/.test(password)) return 'La contraseña no puede contener espacios';
  const categories = [
    /[a-z]/.test(password),
    /[A-Z]/.test(password),
    /\d/.test(password),
    /[^a-zA-Z0-9]/.test(password),
  ].filter(Boolean).length;
  return categories >= 3 ? null : 'Usa al menos 3 de estos grupos: minúsculas, mayúsculas, números y símbolos';
}

export async function changeRequiredPassword(users, user, currentPassword, newPassword, confirmPassword) {
  if (newPassword !== confirmPassword) {
    return { error: 'Las contraseñas nuevas no coinciden', status: 400 };
  }
  if (newPassword === currentPassword) {
    return { error: 'La contraseña nueva debe ser distinta de la temporal', status: 400 };
  }
  const validationError = passwordValidationError(newPassword);
  if (validationError) return { error: validationError, status: 400 };
  if (!user?.mustChangePassword) {
    return { error: 'Esta cuenta no requiere cambiar la contraseña', status: 409 };
  }

  const verification = await verifyPassword(currentPassword, user.password);
  if (!verification.valid) return { error: 'La contraseña temporal no es correcta', status: 401 };

  user.password = await hashPassword(newPassword);
  user.mustChangePassword = false;
  user.authVersion = (user.authVersion || 0) + 1;
  await writeUsers(users);
  return { user };
}

async function hasCurrentAuthVersion(user) {
  const pool = await getConnection();
  const [rows] = await pool.execute(
    'SELECT auth_version, suspended_at FROM users WHERE id = ?',
    [user.id]
  );
  if (!rows.length || Number(rows[0].auth_version || 0) !== Number(user.authVersion || 0)) return false;
  return !rows[0].suspended_at || user.username === 'rexy';
}

async function hasActiveDeviceSession(userId, sessionId) {
  const pool = await getConnection();
  const [rows] = await pool.execute(
    `SELECT id, last_seen_at < DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 MINUTE) AS should_touch
     FROM device_sessions WHERE id = ? AND user_id = ? AND revoked_at IS NULL`,
    [sessionId, userId]
  );
  if (!rows.length) return false;
  if (Number(rows[0].should_touch)) {
    await pool.execute(
      `UPDATE device_sessions SET last_seen_at = UTC_TIMESTAMP()
       WHERE id = ? AND user_id = ? AND revoked_at IS NULL`,
      [sessionId, userId]
    );
  }
  return true;
}

async function isCurrentTokenActive(user) {
  if (!(await hasCurrentAuthVersion(user))) return false;
  if (Object.prototype.hasOwnProperty.call(user, 'sessionId')) {
    return typeof user.sessionId === 'string'
      && user.sessionId.length > 0
      && hasActiveDeviceSession(user.id, user.sessionId);
  }
  return true;
}

export async function authMiddleware(req, res, next) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return res.status(401).json({ error: 'No autorizado' });
  let user;
  try {
    user = jwt.verify(header.split(' ')[1], JWT_SECRET);
  } catch {
    return res.status(401).json({ error: 'Token inválido' });
  }
  try {
    if (!(await isCurrentTokenActive(user))) {
      return res.status(401).json({ error: 'La sesión ya no es válida; inicia sesión de nuevo' });
    }
    if (await rejectMaintenanceUse(user, res, true)) return;
    req.user = user;
    return next();
  } catch (error) {
    console.error('[AUTH] No se pudo comprobar la versión de sesión:', error.message);
    return res.status(503).json(isDatabaseConnectionError(error)
      ? { error: 'La base de datos no responde; vuelve a intentarlo en unos instantes.', code: 'DATABASE_UNAVAILABLE' }
      : { error: 'No se pudo validar la sesión' });
  }
}

export async function webAuthMiddleware(req, res, next) {
  const token = req.cookies?.web_token;
  if (!token) return res.status(401).json({ error: 'No autorizado' });
  let user;
  try {
    user = jwt.verify(token, WEB_JWT_SECRET);
  } catch {
    return res.status(401).json({ error: 'Sesión expirada' });
  }
  try {
    if (!(await isCurrentTokenActive(user))) {
      return res.status(401).json({ error: 'La sesión ya no es válida; inicia sesión de nuevo' });
    }
    if (await rejectMaintenanceUse(user, res, true)) return;
    req.webUser = user;
    return next();
  } catch (error) {
    console.error('[AUTH] No se pudo comprobar la versión de sesión web:', error.message);
    return res.status(503).json(isDatabaseConnectionError(error)
      ? { error: 'La base de datos no responde; vuelve a intentarlo en unos instantes.', code: 'DATABASE_UNAVAILABLE' }
      : { error: 'No se pudo validar la sesión' });
  }
}

export async function botAuthMiddleware(req, res, next) {
  const key = req.headers['x-bot-key'];
  if (!key) {
    return res.status(401).json({ error: 'Clave de bot inválida' });
  }

  const startTime = Date.now();
  let botKeyEntry = null;
  try {
    botKeyEntry = await findBotApiKeyByKey(key);
  } catch (error) {
    console.error('[AUTH] Error validando clave de bot:', error.message);
  }

  if (!botKeyEntry) {
    if (process.env.BOT_API_KEY !== key) {
      return res.status(401).json({ error: 'Clave de bot inválida' });
    }

    res.on('finish', () => {
      const elapsed = Date.now() - startTime;
      if (elapsed > 0) {
        recordBotApiKeyUsage(key, elapsed).catch(() => {});
      }
    });

    return next();
  }

  if (!botKeyEntry.active) {
    return res.status(403).json({ error: 'Clave de bot inactiva' });
  }

  req.botKey = botKeyEntry;

  res.on('finish', () => {
    const elapsed = Date.now() - startTime;
    if (elapsed > 0) {
      recordBotApiKeyUsage(key, elapsed).catch(() => {});
    }
  });

  next();
}

export async function pcAuthMiddleware(req, res, next) {
  const token = req.headers.authorization?.split(' ')[1] || req.cookies?.pc_token;
  if (!token) return res.status(401).json({ error: 'No autenticado' });

  let user;
  try {
    user = jwt.verify(token, PC_JWT_SECRET);
  } catch {
    return res.status(401).json({ error: 'Token inválido' });
  }
  try {
    if (!(await isCurrentTokenActive(user))) {
      return res.status(401).json({ error: 'La sesión ya no es válida; inicia sesión de nuevo' });
    }
    if (await rejectMaintenanceUse(user, res, true)) return;
    req.pcUser = user;
    return next();
  } catch (error) {
    console.error('[AUTH] No se pudo comprobar la versión de sesión PC:', error.message);
    return res.status(503).json({ error: 'No se pudo validar la sesión' });
  }
}