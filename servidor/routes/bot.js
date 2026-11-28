import { botAuthMiddleware } from '../lib/auth.js';
import { readDataPl, readData, writeDataPl } from '../lib/storage.js';
import { syncPlaylistDir } from '../lib/watchers.js';
import { findSharedPlaylist } from '../lib/playlistAccess.js';

export default function botRoutes(app) {
  app.get('/bot/songs', botAuthMiddleware, async (req, res) => {
    const data = await readData();
    const { search } = req.query;
    let songs = data.songs;
    if (search) {
      const s = String(search).toLowerCase();
      songs = songs.filter(song =>
        String(song.title || '').toLowerCase().includes(s)
        || String(song.artist || '').toLowerCase().includes(s)
        || String(song.genre || '').toLowerCase().includes(s)
      );
    }
    res.json(songs);
  });

  app.get('/bot/playlists', botAuthMiddleware, async (req, res) => {
    const data = await readDataPl();
    res.json(data.playlists.map(p => ({ id: p.id, name: p.name, songCount: p.songs.length, coverUrl: p.coverUrl })));
  });

  app.get('/bot/playlists/:name/songs', botAuthMiddleware, async (req, res) => {
    const data = await readDataPl();
    const playlist = data.playlists.find(p => p.name.toLowerCase() === req.params.name.toLowerCase());
    if (!playlist) return res.status(404).json({ error: 'Playlist no encontrada' });
    res.json(playlist.songs);
  });

  app.get('/bot/playlists/shared/:token', botAuthMiddleware, async (req, res) => {
    const data = await readData();
    const playlist = await findSharedPlaylist(data.playlists, req.params.token);
    if (!playlist) return res.status(404).json({ error: 'Enlace de playlist no válido' });
    const songsById = new Map(data.songs.map(song => [String(song.id), song]));
    const songs = playlist.songs.map(songId => songsById.get(String(songId)));
    if (songs.some(song => !song)) {
      return res.status(409).json({ error: 'La playlist contiene canciones que ya no están en global' });
    }
    res.set('Cache-Control', 'no-store');
    res.json({
      id: playlist.id,
      name: playlist.name,
      coverUrl: playlist.coverUrl || null,
      songs,
    });
  });

  app.get('/bot/random-playlist', botAuthMiddleware, async (req, res) => {
    const data = await readDataPl();
    if (!data.playlists.length) return res.status(404).json({ error: 'No hay playlists' });
    const playlist = data.playlists[Math.floor(Math.random() * data.playlists.length)];
    res.json(playlist);
  });

  app.post('/bot/sync', botAuthMiddleware, async (req, res) => {
    await syncPlaylistDir({ fetchMissingCovers: false });
    const data = await readDataPl();
    res.json({ success: true, count: data.playlists.length });
  });

  app.get('/bot/stats', botAuthMiddleware, async (req, res) => {
    const data = await readData();
    const dataPl = await readDataPl();
    const totalSongs = data.songs.length + dataPl.playlists.reduce((acc, p) => acc + (p.songs?.length || 0), 0);
    res.json({ totalSongs, totalPlaylists: dataPl.playlists.length });
  });
}
