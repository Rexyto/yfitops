import crypto from 'node:crypto';
import { getConnection } from './mysql.js';

const DEVICE_TYPES = new Set(['android', 'pc', 'tv', 'web']);

export function normalizeDeviceName(value, fallback) {
  if (typeof value !== 'string') return fallback;
  const name = value.trim().replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 120);
  return name || fallback;
}

export async function createDeviceSession(userId, deviceType, deviceName, connection = null) {
  if (!DEVICE_TYPES.has(deviceType)) throw new TypeError('Tipo de dispositivo no válido');
  const sessionId = crypto.randomUUID();
  const db = connection || await getConnection();
  await db.execute(
    `INSERT INTO device_sessions
       (id, user_id, device_type, device_name, created_at, last_seen_at)
     VALUES (?, ?, ?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())`,
    [sessionId, userId, deviceType, normalizeDeviceName(deviceName, deviceType)]
  );
  return sessionId;
}

export function validateOptionalLocation(location) {
  if (location === undefined) return null;
  if (!location || typeof location !== 'object' || Array.isArray(location)) {
    return { error: 'La ubicación no es válida' };
  }
  const { latitude, longitude } = location;
  if (
    typeof latitude !== 'number'
    || !Number.isFinite(latitude)
    || latitude < -90
    || latitude > 90
    || typeof longitude !== 'number'
    || !Number.isFinite(longitude)
    || longitude < -180
    || longitude > 180
  ) {
    return { error: 'La latitud y longitud no son válidas' };
  }
  return {
    latitude: Number(latitude.toFixed(2)),
    longitude: Number(longitude.toFixed(2)),
  };
}
