import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ debug: false, override: true, path: path.join(scriptDirectory, '..', '.env') });

const { getConnection, closeConnection } = await import('../lib/mysql.js');
const { runMigrations } = await import('../lib/migrations.js');

try {
  const connection = await getConnection();
  await connection.execute('SELECT 1');
  await runMigrations(connection);
  console.log('[MYSQL] Migraciones pendientes aplicadas correctamente.');
} catch (error) {
  console.error('[MYSQL] No se pudieron aplicar las migraciones:', error.message);
  process.exitCode = 1;
} finally {
  await closeConnection();
}
