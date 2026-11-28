import fs from 'fs/promises';
import path from 'path';
import { getConnection } from './mysql.js';
import { CONTACTO, PROFILE_COVERS_DIR, PUBLIC_WEB_URL } from './config.js';
import { uploadMemoryImage } from './upload.js';
import { convertImageToWebp } from './covers.js';
import { getRecentSongPlays, getUserListeningStats } from './userStats.js';

const asyncRoute = handler => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);

export function registerUserAccountRoutes(app, prefix, middleware, getUser) {
  app.get(`${prefix}/profile`, middleware, asyncRoute(async (req, res) => {
    const user = getUser(req);
    const connection = await getConnection();
    const [rows] = await connection.execute(
      'SELECT avatar_url, bio, is_public, share_stats FROM user_profiles WHERE user_id = ?',
      [user.id]
    );
    res.json({
      id: user.id,
      username: user.username,
      avatarUrl: rows[0]?.avatar_url || null,
      bio: rows[0]?.bio || '',
      isPublic: Boolean(rows[0]?.is_public),
      shareStats: Boolean(rows[0]?.share_stats),
      contactEmail: CONTACTO,
    });
  }));

  app.put(`${prefix}/profile`, middleware, asyncRoute(async (req, res) => {
    const { bio, isPublic, shareStats } = req.body || {};
    if (typeof bio !== 'string' || typeof isPublic !== 'boolean' || typeof shareStats !== 'boolean') {
      return res.status(400).json({ error: 'Los datos de privacidad del perfil no son válidos' });
    }
    if (bio.length > 500) return res.status(400).json({ error: 'La biografía no puede superar 500 caracteres' });
    if (shareStats && !isPublic) {
      return res.status(400).json({ error: 'El perfil debe ser público para compartir las estadísticas' });
    }

    const user = getUser(req);
    const connection = await getConnection();
    const normalizedBio = bio.trim() || null;
    await connection.execute(
      `INSERT INTO user_profiles (user_id, bio, is_public, share_stats) VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE bio = VALUES(bio), is_public = VALUES(is_public), share_stats = VALUES(share_stats)`,
      [user.id, normalizedBio, isPublic ? 1 : 0, shareStats ? 1 : 0]
    );
    res.json({
      username: user.username,
      bio: normalizedBio || '',
      isPublic,
      shareStats,
      shareUrl: isPublic ? `${PUBLIC_WEB_URL}/profile/${encodeURIComponent(user.username)}` : null,
    });
  }));

  if (prefix === '/api') {
    app.get('/api/public-profile/:username', asyncRoute(async (req, res) => {
      const connection = await getConnection();
      const [rows] = await connection.execute(
        `SELECT u.id, u.username, p.avatar_url, p.bio, p.is_public, p.share_stats
         FROM users u
         LEFT JOIN user_profiles p ON p.user_id = u.id
         WHERE u.username = ? LIMIT 1`,
        [req.params.username]
      );
      const profile = rows[0];
      if (!profile || !profile.is_public) return res.status(404).json({ error: 'Perfil no encontrado' });

      const result = {
        username: profile.username,
        avatarUrl: profile.avatar_url || null,
        bio: profile.bio || '',
      };
      if (profile.share_stats) result.stats = await getUserListeningStats(profile.id);
      res.set('Cache-Control', 'no-store');
      res.json(result);
    }));
  }

  app.post(`${prefix}/profile/avatar`, middleware, uploadMemoryImage.single('avatar'), asyncRoute(async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'Imagen requerida' });
    const user = getUser(req);
    const filename = `${user.id}.webp`;
    const avatarUrl = `/portadas/portadas_perfil/${encodeURIComponent(filename)}?v=${Date.now()}`;
    try {
      const webpBuffer = await convertImageToWebp(req.file.buffer, req.file.originalname);
      await fs.mkdir(PROFILE_COVERS_DIR, { recursive: true });
      await fs.writeFile(path.join(PROFILE_COVERS_DIR, filename), webpBuffer);
    } catch (error) {
      console.error('[PERFIL] No se pudo convertir la foto de perfil a WebP:', error.message);
      return res.status(500).json({ error: 'No se pudo convertir la foto a WebP' });
    }
    const connection = await getConnection();
    await connection.execute(
      `INSERT INTO user_profiles (user_id, avatar_url) VALUES (?, ?)
       ON DUPLICATE KEY UPDATE avatar_url = VALUES(avatar_url)`,
      [user.id, avatarUrl]
    );
    res.json({ avatarUrl });
  }));

  app.delete(`${prefix}/profile/avatar`, middleware, asyncRoute(async (req, res) => {
    const user = getUser(req);
    const connection = await getConnection();
    await connection.execute('UPDATE user_profiles SET avatar_url = NULL WHERE user_id = ?', [user.id]);
    await fs.rm(path.join(PROFILE_COVERS_DIR, `${user.id}.webp`), { force: true });
    res.json({ success: true });
  }));

  app.get(`${prefix}/history`, middleware, asyncRoute(async (req, res) => {
    res.json(await getRecentSongPlays(getUser(req).id));
  }));
}
