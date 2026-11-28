import fs from 'fs/promises';
import { constants } from 'fs';
import { getConnection } from './mysql.js';
import { CANCIONES_DIR, DATA_DIR, PLAYLIST_DIR, PORTADAS_DIR } from './config.js';

const REQUIRED_STORAGE_PATHS = [CANCIONES_DIR, DATA_DIR, PLAYLIST_DIR, PORTADAS_DIR];

async function probeDatabase() {
  const pool = await getConnection();
  await pool.execute('SELECT 1');
}

async function probeStorage() {
  await Promise.all(REQUIRED_STORAGE_PATHS.map(async (directory) => {
    const info = await fs.stat(directory);
    if (!info.isDirectory()) throw new Error('Storage unavailable');
    await fs.access(directory, constants.R_OK | constants.W_OK);
  }));
}

export async function checkReadiness({
  databaseProbe = probeDatabase,
  storageProbe = probeStorage,
} = {}) {
  const [database, storage] = await Promise.all([
    databaseProbe().then(() => true, () => false),
    storageProbe().then(() => true, () => false),
  ]);
  return {
    ready: database && storage,
    checks: {
      database: database ? 'available' : 'unavailable',
      storage: storage ? 'available' : 'unavailable',
    },
  };
}
