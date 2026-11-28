import fs from 'fs';
import path from 'path';
import { DIST_DIR, ROOT_DIR } from '../lib/config.js';
import { checkReadiness } from '../lib/health.js';
import { listPublicNotices } from '../lib/serviceNotices.js';

export default function globalRoutes(app) {
  app.get('/health', (req, res) => res.json({ status: 'OK' }));
  app.get('/health/live', (req, res) => res.json({ status: 'alive' }));

  app.get('/health/ready', async (req, res) => {
    const result = await checkReadiness();
    res.status(result.ready ? 200 : 503).json({
      status: result.ready ? 'ready' : 'unavailable',
      ...result,
    });
  });

  app.get('/status/public', async (req, res) => {
    res.set('Cache-Control', 'public, max-age=60');
    res.json(await listPublicNotices());
  });
  
  app.get('/status', async (req, res) => {
    if (req.headers.accept?.includes('text/html')) {
      const distIndex = path.join(DIST_DIR, 'index.html');
      const fallbackIndex = path.join(ROOT_DIR, 'index.html');
      if (fs.existsSync(distIndex)) return res.sendFile(distIndex);
      if (fs.existsSync(fallbackIndex)) return res.sendFile(fallbackIndex);
      return res.status(503).send('Página de estado no disponible.');
    }
    const { readData, readDataPl, readUsers } = await import('../lib/storage.js');
    const { activeListeners } = await import('../lib/activeListeners.js');
    const data = await readData();
    const dataPl = await readDataPl();
    const users = await readUsers();
    const now = Date.now();
    const activeCount = [...activeListeners.values()].filter(d => d.songId && now - d.timestamp < 120000).length;
    const folderSongCount = dataPl.playlists.reduce((acc, p) => acc + (p.songs?.length || 0), 0);
    res.json({ 
      songs: data.songs.length + folderSongCount, 
      playlists: (data.playlists || []).length + dataPl.playlists.length, 
      users: users.length, 
      activeListeners: activeCount, 
      status: 'OK' 
    });
  });
}
