import mysql from 'mysql2/promise';
import { ACHIEVEMENTS_CATALOG } from './achievementsCatalog.js';
import { runMigrations } from './migrations.js';

let pool;
const mysqlDebug = process.env.MYSQL_DEBUG === 'true' || process.env.DEBUG_MYSQL === 'true';

const DATABASE_CONNECTION_ERROR_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'PROTOCOL_CONNECTION_LOST',
  'PROTOCOL_ENQUEUE_AFTER_FATAL_ERROR',
]);

export function isDatabaseConnectionError(error) {
  return DATABASE_CONNECTION_ERROR_CODES.has(error?.code);
}

function getDbConfig() {
  return {
    host: process.env.MYSQL_HOST || '192.168.1.64',
    port: parseInt(process.env.MYSQL_PORT) || 3306,
    user: process.env.MYSQL_USER || 'root',
    password: process.env.MYSQL_PASSWORD || 'RexAgamEs44',
    database: process.env.MYSQL_DATABASE || 'yfitops',
    waitForConnections: true,
    connectionLimit: 10,
    maxIdle: 10,
    idleTimeout: 60000,
    connectTimeout: 10000,
    enableKeepAlive: true,
    keepAliveInitialDelay: 0,
    queueLimit: 50,
  };
}

function logMySQL(...args) {
  if (mysqlDebug) console.log(...args);
}

export async function getConnection() {
  if (!pool) {
    try {
      pool = mysql.createPool(getDbConfig());
      logMySQL('[MYSQL] Pool de conexiones creado');
    } catch (error) {
      console.error('[MYSQL] Error creando pool:', error.message);
      throw error;
    }
  }
  return pool;
}

export async function initializeDatabase() {
  const connection = await getConnection();

  try {
    logMySQL('[MYSQL] Verificando conexión a base de datos...');
    await connection.execute('SELECT 1');
    await runMigrations(connection);
    await connection.execute(
      "UPDATE admin_tasks SET state = 'failed', completed_at = CURRENT_TIMESTAMP, details = JSON_OBJECT('message', 'El servidor se reinició antes de completar la tarea') WHERE state IN ('queued', 'running', 'pausing', 'paused', 'cancelling')"
    );
    await seedAchievements(connection);
    logMySQL('[MYSQL] Base de datos conectada correctamente');
  } catch (error) {
    console.error('[MYSQL] Error conectando a base de datos:', error.message);
    throw error;
  }
}

async function seedAchievements(connection) {
  try {
    for (const achievement of ACHIEVEMENTS_CATALOG) {
      await connection.execute(
        `INSERT IGNORE INTO achievements
          (id, icon, title, description, category, metric, threshold, client_reported, active, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
        [
          achievement.id,
          achievement.icon,
          achievement.title,
          achievement.description,
          achievement.category,
          achievement.metric,
          achievement.threshold,
          achievement.client_reported,
          achievement.sort_order,
        ]
      );
    }
    logMySQL(`[MYSQL] Catálogo de logros sembrado (${ACHIEVEMENTS_CATALOG.length} logros base)`);
  } catch (error) {
    console.error('[MYSQL] Error sembrando catálogo de logros:', error.message);
  }
}

export async function closeConnection() {
  if (pool) {
    await pool.end();
    console.log('[MYSQL] Conexión cerrada');
  }
}
