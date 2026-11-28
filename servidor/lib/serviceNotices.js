import crypto from 'crypto';
import { getConnection } from './mysql.js';

const SERVICES = new Map([
  ['platform', 'Yfitops platform'],
  ['api', 'API'],
  ['streaming', 'Audio streaming'],
  ['web', 'Web panel'],
  ['mobile', 'Mobile apps'],
  ['desktop', 'Desktop apps'],
]);
const STATUSES = new Set(['planned', 'investigating', 'identified', 'monitoring', 'resolved']);
const SEVERITIES = new Set(['maintenance', 'degraded', 'outage']);
const PRIVATE_TEXT_PATTERNS = [
  /https?:\/\//i,
  /\b(?:\d{1,3}\.){3}\d{1,3}\b/,
  /\b[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}\b/i,
  /\b[a-z0-9-]+\.[a-z]{2,}\b/i,
  /\b(?:password|passwd|secret|token|credential|authorization|bearer|api[-_ ]?key|user[-_ ]?id|mysql|database|internal|localhost)\b/i,
  /[a-z]:\\/i,
  /\/(?:etc|var|home|users|root)\//i,
  /\beyJ[a-z0-9_-]{10,}\.[a-z0-9_-]{10,}\.[a-z0-9_-]{10,}\b|\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b/i,
];

export function isSafePublicText(value, maxLength) {
  if (typeof value !== 'string') return false;
  const text = value.trim();
  if (!text || text.length > maxLength) return false;
  return !PRIVATE_TEXT_PATTERNS.some(pattern => pattern.test(text));
}

export async function listPublicNotices() {
  const connection = await getConnection();
  const [noticeRows] = await connection.execute(
    `SELECT id, title, service, severity, status, created_at, updated_at
     FROM service_notices ORDER BY updated_at DESC LIMIT 50`
  );
  const ids = noticeRows.map(row => row.id);
  let updates = [];
  if (ids.length) {
    const [rows] = await connection.query(
      `SELECT notice_id, status, message, created_at FROM service_notice_updates
       WHERE notice_id IN (${ids.map(() => '?').join(',')})
       ORDER BY created_at ASC`,
      ids
    );
    updates = rows;
  }
  const services = [...SERVICES].map(([id, name]) => {
    const current = noticeRows.find(row => row.service === id && row.status !== 'resolved');
    let status = 'operational';
    if (current?.severity === 'outage') status = 'unavailable';
    else if (current) status = 'degraded';
    return { id, name, status };
  });
  return {
    updatedAt: new Date().toISOString(),
    services,
    notices: noticeRows.map(row => ({
      id: row.id,
      title: row.title,
      service: row.service,
      serviceName: SERVICES.get(row.service) || 'Yfitops platform',
      severity: row.severity,
      status: row.status,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      updates: updates.filter(update => update.notice_id === row.id).map(update => ({
        status: update.status,
        message: update.message,
        createdAt: update.created_at,
      })),
    })),
  };
}

export async function listAdminNotices() {
  const publicData = await listPublicNotices();
  return publicData.notices;
}

export async function createServiceNotice(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  if (!isSafePublicText(input.title, 180) ||
      !SERVICES.has(input.service) ||
      !SEVERITIES.has(input.severity) ||
      !STATUSES.has(input.status) || input.status === 'resolved' ||
      !isSafePublicText(input.message, 1000)) return null;

  const id = crypto.randomUUID();
  const connection = await getConnection();
  await connection.beginTransaction();
  try {
    await connection.execute(
      `INSERT INTO service_notices (id, title, service, severity, status)
       VALUES (?, ?, ?, ?, ?)`,
      [id, input.title.trim(), input.service, input.severity, input.status]
    );
    await connection.execute(
      'INSERT INTO service_notice_updates (notice_id, status, message) VALUES (?, ?, ?)',
      [id, input.status, input.message.trim()]
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  }
  return id;
}

export async function updateServiceNotice(id, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const connection = await getConnection();
  const [rows] = await connection.execute('SELECT id FROM service_notices WHERE id = ?', [id]);
  if (!rows.length) return false;
  const sets = [];
  const values = [];
  if (input.title !== undefined) {
    if (!isSafePublicText(input.title, 180)) return null;
    sets.push('title = ?');
    values.push(input.title.trim());
  }
  if (input.service !== undefined) {
    if (!SERVICES.has(input.service)) return null;
    sets.push('service = ?');
    values.push(input.service);
  }
  if (input.severity !== undefined) {
    if (!SEVERITIES.has(input.severity)) return null;
    sets.push('severity = ?');
    values.push(input.severity);
  }
  if (!sets.length) return null;
  await connection.execute(`UPDATE service_notices SET ${sets.join(', ')} WHERE id = ?`, [...values, id]);
  return true;
}

export async function appendNoticeUpdate(id, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  if (!STATUSES.has(input.status) || !isSafePublicText(input.message, 1000)) return null;
  const connection = await getConnection();
  await connection.beginTransaction();
  try {
    const [rows] = await connection.execute('SELECT id FROM service_notices WHERE id = ? FOR UPDATE', [id]);
    if (!rows.length) {
      await connection.rollback();
      return false;
    }
    await connection.execute('UPDATE service_notices SET status = ? WHERE id = ?', [input.status, id]);
    await connection.execute(
      'INSERT INTO service_notice_updates (notice_id, status, message) VALUES (?, ?, ?)',
      [id, input.status, input.message.trim()]
    );
    await connection.commit();
    return true;
  } catch (error) {
    await connection.rollback();
    throw error;
  }
}

export async function deleteServiceNotice(id) {
  const connection = await getConnection();
  const [result] = await connection.execute('DELETE FROM service_notices WHERE id = ?', [id]);
  return result.affectedRows > 0;
}

export function serviceNoticeServices() {
  return [...SERVICES].map(([id, name]) => ({ id, name }));
}
