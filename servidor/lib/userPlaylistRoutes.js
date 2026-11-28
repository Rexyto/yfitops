import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { readData } from './storage.js';
import { getConnection } from './mysql.js';
import { PLAYLIST_COVERS_DIR, PUBLIC_WEB_URL } from './config.js';
import { uploadMemoryImage } from './upload.js';
import { convertImageToWebp } from './covers.js';
import {
  canViewPlaylist,
  createPlaylistShareToken,
  findSharedPlaylist,
  removePlaylistCollaborator,
  setPlaylistCollaborator,
} from './playlistAccess.js';

const asyncRoute = handler => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);

function isOwner(playlist, user) {
  return String(playlist.userId) === String(user.id);
}

function playlistResponse(playlist) {
  const { shareToken, ...safePlaylist } = playlist;
  return safePlaylist;
}

export function registerUserPlaylistRoutes(app, prefix, middleware, getUser) {
  const userFor = req => getUser(req);

  app.get(`${prefix}/playlists`, middleware, asyncRoute(async (req, res) => {
    const user = userFor(req);
    const { playlists } = await readData();
    res.json(playlists.filter(playlist =>
      isOwner(playlist, user)
      || playlist.collaborators.some(collaborator => collaborator.userId === user.id)
    ).map(playlistResponse));
  }));

  app.get(`${prefix}/playlists/public`, middleware, asyncRoute(async (req, res) => {
    const { playlists } = await readData();
    res.json(playlists.filter(playlist => playlist.visibility === 'public').map(playlistResponse));
  }));

  app.get(`${prefix}/playlists/shared/:token`, asyncRoute(async (req, res) => {
    const { playlists } = await readData();
    const playlist = await findSharedPlaylist(playlists, req.params.token);
    if (!playlist) return res.status(404).json({ error: 'Enlace de playlist no válido' });
    res.set('Cache-Control', 'no-store');
    res.json(playlistResponse(playlist));
  }));

  app.post(`${prefix}/playlists/shared/:token/import`, middleware, asyncRoute(async (req, res) => {
    const user = userFor(req);
    const { playlists } = await readData();
    const source = await findSharedPlaylist(playlists, req.params.token);
    if (!source) return res.status(404).json({ error: 'Enlace de playlist no válido' });
    if (String(source.userId) === String(user.id)) return res.json({ playlist: playlistResponse(source), created: false });

    const pool = await getConnection();
    const connection = await pool.getConnection();
    await connection.beginTransaction();
    let createdPlaylistId = null;
    let clonedCoverPath = null;
    let created = true;
    try {
      const [existingImports] = await connection.execute(
        'SELECT playlist_id FROM playlist_shared_imports WHERE share_token = ? AND user_id = ? FOR UPDATE',
        [req.params.token, user.id]
      );
      if (existingImports.length) {
        const [rows] = await connection.execute(
          `SELECT p.*, a.visibility, a.share_token
           FROM playlists p LEFT JOIN playlist_access a ON a.playlist_id = p.id
           WHERE p.id = ? LIMIT 1`,
          [existingImports[0].playlist_id]
        );
        if (rows[0]) {
          await connection.commit();
          const current = (await readData()).playlists.find(item => item.id === rows[0].id);
          if (!current) return res.status(500).json({ error: 'No se pudo recuperar la copia de la playlist' });
          return res.json({ playlist: playlistResponse(current), created: false });
        }
        await connection.execute(
          'DELETE FROM playlist_shared_imports WHERE share_token = ? AND user_id = ?',
          [req.params.token, user.id]
        );
      }

      createdPlaylistId = crypto.randomUUID();
      let clonedCoverUrl = source.coverUrl;
      const sourceCoverUrl = `/portadas/portadas_playlist/${encodeURIComponent(source.id)}.webp`;
      if (source.coverUrl === sourceCoverUrl) {
        const sourceCoverPath = path.join(PLAYLIST_COVERS_DIR, `${source.id}.webp`);
        clonedCoverPath = path.join(PLAYLIST_COVERS_DIR, `${createdPlaylistId}.webp`);
        await fs.copyFile(sourceCoverPath, clonedCoverPath);
        clonedCoverUrl = `/portadas/portadas_playlist/${encodeURIComponent(createdPlaylistId)}.webp`;
      }
      await connection.execute(
        `INSERT INTO playlists (id, name, songs, cover_color, cover_url, user_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`,
        [createdPlaylistId, source.name, JSON.stringify(source.songs), source.coverColor, clonedCoverUrl, user.id]
      );
      await connection.execute(
        'INSERT INTO playlist_access (playlist_id, visibility, share_token) VALUES (?, ?, NULL)',
        [createdPlaylistId, 'private']
      );
      await connection.execute(
        `INSERT INTO playlist_shared_imports (share_token, user_id, playlist_id)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE playlist_id = playlist_id`,
        [req.params.token, user.id, createdPlaylistId]
      );
      const [imports] = await connection.execute(
        'SELECT playlist_id FROM playlist_shared_imports WHERE share_token = ? AND user_id = ?',
        [req.params.token, user.id]
      );
      if (imports[0]?.playlist_id !== createdPlaylistId) {
        await connection.execute('DELETE FROM playlist_access WHERE playlist_id = ?', [createdPlaylistId]);
        await connection.execute('DELETE FROM playlists WHERE id = ?', [createdPlaylistId]);
        if (clonedCoverPath) {
          await fs.rm(clonedCoverPath, { force: true });
          clonedCoverPath = null;
        }
        createdPlaylistId = imports[0]?.playlist_id;
        created = false;
      }
      await connection.commit();
      clonedCoverPath = null;
    } catch (error) {
      await connection.rollback();
      if (clonedCoverPath) {
        await fs.rm(clonedCoverPath, { force: true }).catch(cleanupError => {
          console.error('[PLAYLIST] No se pudo limpiar una portada importada:', cleanupError.message);
        });
      }
      throw error;
    } finally {
      connection.release();
    }

    const imported = (await readData()).playlists.find(item => item.id === createdPlaylistId);
    if (!imported) return res.status(500).json({ error: 'No se pudo recuperar la copia de la playlist' });
    return res.status(created ? 201 : 200).json({
      playlist: playlistResponse(imported),
      created,
    });
  }));

  app.get(`${prefix}/playlists/collaborator-invites/:token`, asyncRoute(async (req, res) => {
    const connection = await getConnection();
    const [rows] = await connection.execute(
      `SELECT i.permission, p.name, u.username AS owner_username
       FROM playlist_collaborator_invites i
       JOIN playlists p ON p.id = i.playlist_id
       JOIN users u ON u.id = p.user_id
       WHERE i.token = ? AND i.active = 1 LIMIT 1`,
      [req.params.token]
    );
    if (!rows[0]) return res.status(404).json({ error: 'La invitación no es válida o ha sido revocada' });
    res.set('Cache-Control', 'no-store');
    res.json({
      playlistName: rows[0].name,
      ownerUsername: rows[0].owner_username,
      permission: rows[0].permission,
    });
  }));

  app.post(`${prefix}/playlists/collaborator-invites/:token/accept`, middleware, asyncRoute(async (req, res) => {
    const user = userFor(req);
    const connection = await getConnection();
    const [rows] = await connection.execute(
      `SELECT i.playlist_id, i.permission, p.user_id
       FROM playlist_collaborator_invites i
       JOIN playlists p ON p.id = i.playlist_id
       WHERE i.token = ? AND i.active = 1 LIMIT 1`,
      [req.params.token]
    );
    const invite = rows[0];
    if (!invite) return res.status(404).json({ error: 'La invitación no es válida o ha sido revocada' });
    if (String(invite.user_id) === String(user.id)) return res.status(409).json({ error: 'Ya eres el propietario de esta playlist' });
    await connection.execute(
      `INSERT INTO playlist_collaborators (playlist_id, user_id, permission)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE permission = VALUES(permission)`,
      [invite.playlist_id, user.id, invite.permission]
    );
    const playlist = (await readData()).playlists.find(item => item.id === invite.playlist_id);
    if (!playlist) return res.status(404).json({ error: 'La playlist ya no está disponible' });
    res.status(200).json(playlistResponse(playlist));
  }));

  app.get(`${prefix}/playlists/:id`, middleware, asyncRoute(async (req, res) => {
    const user = userFor(req);
    const { playlists } = await readData();
    const playlist = playlists.find(item => item.id === req.params.id);
    if (!playlist || !(await canViewPlaylist(playlist, user.id))) {
      return res.status(404).json({ error: 'Playlist no encontrada' });
    }
    res.json(playlistResponse(playlist));
  }));

  app.post(`${prefix}/playlists`, middleware, asyncRoute(async (req, res) => {
    const user = userFor(req);
    const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
    if (!name || name.length > 255) return res.status(400).json({ error: 'Nombre de playlist no válido' });
    const songIds = req.body.songs ?? [];
    if (!Array.isArray(songIds) || songIds.some(id => typeof id !== 'string')) {
      return res.status(400).json({ error: 'La lista contiene canciones no válidas' });
    }
    const playlist = {
      id: crypto.randomUUID(),
      name,
      songs: songIds,
      coverColor: /^#[0-9a-f]{6}$/i.test(req.body.coverColor || '') ? req.body.coverColor : '#1DB954',
      coverUrl: null,
      userId: user.id,
      createdAt: new Date().toISOString(),
      visibility: req.body.visibility === 'public' ? 'public' : 'private',
      shareToken: null,
      collaborators: [],
    };
    const pool = await getConnection();
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [globalSongs] = await connection.execute('SELECT id FROM songs');
      const availableIds = new Set(globalSongs.map(song => String(song.id)));
      if (songIds.some(id => !availableIds.has(id))) {
        await connection.rollback();
        return res.status(400).json({ error: 'La lista contiene canciones que ya no están en global' });
      }
      await connection.execute(
        `INSERT INTO playlists (id, name, songs, cover_color, cover_url, user_id, created_at)
         VALUES (?, ?, ?, ?, NULL, ?, CURRENT_TIMESTAMP)`,
        [playlist.id, playlist.name, JSON.stringify(playlist.songs), playlist.coverColor, user.id]
      );
      await connection.execute(
        'INSERT INTO playlist_access (playlist_id, visibility) VALUES (?, ?)',
        [playlist.id, playlist.visibility]
      );
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
    res.status(201).json(playlistResponse(playlist));
  }));

  app.put(`${prefix}/playlists/:id`, middleware, asyncRoute(async (req, res) => {
    const user = userFor(req);
    const pool = await getConnection();
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [rows] = await connection.execute(
        'SELECT id, name, songs, cover_color, cover_url, user_id FROM playlists WHERE id = ? LIMIT 1 FOR UPDATE',
        [req.params.id]
      );
      const row = rows[0];
      if (!row) {
        await connection.rollback();
        return res.status(404).json({ error: 'Playlist no encontrada' });
      }

      const owner = String(row.user_id) === String(user.id);
      if (!owner) {
        const [accessRows] = await connection.execute(
          `SELECT 1 FROM playlist_collaborators
           WHERE playlist_id = ? AND user_id = ? AND permission = 'edit' LIMIT 1`,
          [row.id, user.id]
        );
        if (!accessRows.length) {
          await connection.rollback();
          return res.status(404).json({ error: 'Playlist no encontrada' });
        }
      }

      const updates = [];
      const values = [];
      if (req.body.songs !== undefined) {
        if (!Array.isArray(req.body.songs) || req.body.songs.some(id => typeof id !== 'string')) {
          await connection.rollback();
          return res.status(400).json({ error: 'La lista contiene canciones no válidas' });
        }
        const [globalSongs] = await connection.execute('SELECT id FROM songs');
        const availableIds = new Set(globalSongs.map(song => String(song.id)));
        if (req.body.songs.some(id => !availableIds.has(id))) {
          await connection.rollback();
          return res.status(400).json({ error: 'La lista contiene canciones que ya no están en global' });
        }
        updates.push('songs = ?');
        values.push(JSON.stringify(req.body.songs));
      }
      if (owner && req.body.name !== undefined) {
        const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
        if (!name || name.length > 255) {
          await connection.rollback();
          return res.status(400).json({ error: 'Nombre de playlist no válido' });
        }
        updates.push('name = ?');
        values.push(name);
      }
      if (owner && req.body.coverColor !== undefined) {
        if (!/^#[0-9a-f]{6}$/i.test(req.body.coverColor)) {
          await connection.rollback();
          return res.status(400).json({ error: 'Color de portada no válido' });
        }
        updates.push('cover_color = ?');
        values.push(req.body.coverColor);
      }
      if (owner && req.body.visibility !== undefined) {
        if (!['private', 'public'].includes(req.body.visibility)) {
          await connection.rollback();
          return res.status(400).json({ error: 'Privacidad no válida' });
        }
        await connection.execute(
          `INSERT INTO playlist_access (playlist_id, visibility)
           VALUES (?, ?)
           ON DUPLICATE KEY UPDATE visibility = VALUES(visibility)`,
          [row.id, req.body.visibility]
        );
      }
      if (updates.length) {
        await connection.execute(`UPDATE playlists SET ${updates.join(', ')} WHERE id = ?`, [...values, row.id]);
      }
      await connection.commit();
      const updated = (await readData()).playlists.find(item => item.id === row.id);
      if (!updated) return res.status(500).json({ error: 'No se pudo recuperar la playlist actualizada' });
      return res.json(playlistResponse(updated));
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }));

  app.post(`${prefix}/playlists/:id/cover`, middleware, uploadMemoryImage.single('cover'), asyncRoute(async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'Imagen requerida' });
    const user = userFor(req);
    const pool = await getConnection();
    const [rows] = await pool.execute('SELECT id, user_id FROM playlists WHERE id = ? LIMIT 1', [req.params.id]);
    if (!rows[0] || String(rows[0].user_id) !== String(user.id)) return res.status(404).json({ error: 'Playlist no encontrada' });
    const filename = `${req.params.id}.webp`;
    const coverUrl = `/portadas/portadas_playlist/${encodeURIComponent(filename)}`;
    try {
      const webpBuffer = await convertImageToWebp(req.file.buffer, req.file.originalname);
      await fs.mkdir(PLAYLIST_COVERS_DIR, { recursive: true });
      await fs.writeFile(path.join(PLAYLIST_COVERS_DIR, filename), webpBuffer);
    } catch (error) {
      console.error('[PLAYLIST] No se pudo convertir la portada a WebP:', error.message);
      return res.status(500).json({ error: 'No se pudo convertir la portada a WebP' });
    }
    await pool.execute('UPDATE playlists SET cover_url = ? WHERE id = ?', [coverUrl, req.params.id]);
    res.json({ coverUrl });
  }));

  app.post(`${prefix}/playlists/:id/share`, middleware, asyncRoute(async (req, res) => {
    const user = userFor(req);
    const { playlists } = await readData();
    const playlist = playlists.find(item => item.id === req.params.id);
    if (!playlist || !isOwner(playlist, user)) return res.status(404).json({ error: 'Playlist no encontrada' });
    const token = await createPlaylistShareToken(playlist.id);
    res.json({
      shareToken: token,
      shareUrl: `${PUBLIC_WEB_URL}/share/playlist/${encodeURIComponent(token)}`,
      apiUrl: `${PUBLIC_WEB_URL}${prefix}/playlists/shared/${encodeURIComponent(token)}`,
    });
  }));

  app.post(`${prefix}/playlists/:id/collaborators`, middleware, asyncRoute(async (req, res) => {
    const user = userFor(req);
    const { playlists } = await readData();
    const playlist = playlists.find(item => item.id === req.params.id);
    if (!playlist || !isOwner(playlist, user)) return res.status(404).json({ error: 'Playlist no encontrada' });
    const username = typeof req.body.username === 'string' ? req.body.username.trim() : '';
    if (!username || username === user.username) return res.status(400).json({ error: 'Usuario colaborador no válido' });
    const permission = req.body.permission || 'view';
    const added = await setPlaylistCollaborator(playlist.id, username, permission);
    if (!added) return res.status(404).json({ error: 'Usuario no encontrado o permiso no válido' });
    const updated = (await readData()).playlists.find(item => item.id === playlist.id);
    res.json(updated.collaborators);
  }));

  app.post(`${prefix}/playlists/:id/collaborator-invites`, middleware, asyncRoute(async (req, res) => {
    const user = userFor(req);
    const { playlists } = await readData();
    const playlist = playlists.find(item => item.id === req.params.id);
    if (!playlist || !isOwner(playlist, user)) return res.status(404).json({ error: 'Playlist no encontrada' });
    const permission = req.body.permission;
    if (!['view', 'edit'].includes(permission)) return res.status(400).json({ error: 'Permiso no válido' });
    const token = crypto.randomBytes(32).toString('hex');
    const connection = await getConnection();
    await connection.execute(
      'INSERT INTO playlist_collaborator_invites (token, playlist_id, created_by, permission) VALUES (?, ?, ?, ?)',
      [token, playlist.id, user.id, permission]
    );
    res.status(201).json({
      token,
      permission,
      inviteUrl: `${PUBLIC_WEB_URL}/share/collaborator/${encodeURIComponent(token)}`,
    });
  }));

  app.delete(`${prefix}/playlists/:id/collaborator-invites/:token`, middleware, asyncRoute(async (req, res) => {
    const user = userFor(req);
    const { playlists } = await readData();
    const playlist = playlists.find(item => item.id === req.params.id);
    if (!playlist || !isOwner(playlist, user)) return res.status(404).json({ error: 'Playlist no encontrada' });
    const connection = await getConnection();
    const [result] = await connection.execute(
      'UPDATE playlist_collaborator_invites SET active = 0 WHERE token = ? AND playlist_id = ? AND active = 1',
      [req.params.token, playlist.id]
    );
    if (!result.affectedRows) return res.status(404).json({ error: 'Invitación no encontrada' });
    res.json({ success: true });
  }));

  app.delete(`${prefix}/playlists/:id/collaborators/:username`, middleware, asyncRoute(async (req, res) => {
    const user = userFor(req);
    const { playlists } = await readData();
    const playlist = playlists.find(item => item.id === req.params.id);
    if (!playlist || !isOwner(playlist, user)) return res.status(404).json({ error: 'Playlist no encontrada' });
    const collaborator = playlist.collaborators.find(item => item.username === req.params.username);
    if (!collaborator) return res.status(404).json({ error: 'Colaborador no encontrado' });
    await removePlaylistCollaborator(playlist.id, collaborator.userId);
    res.json({ success: true });
  }));

  app.delete(`${prefix}/playlists/:id`, middleware, asyncRoute(async (req, res) => {
    const user = userFor(req);
    const pool = await getConnection();
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [rows] = await connection.execute(
        'SELECT id FROM playlists WHERE id = ? AND user_id = ? LIMIT 1 FOR UPDATE',
        [req.params.id, user.id]
      );
      if (!rows[0]) {
        await connection.rollback();
        return res.status(404).json({ error: 'Playlist no encontrada' });
      }
      await connection.execute('DELETE FROM spotify_playlist_imports WHERE user_id = ? AND yfitops_playlist_id = ?', [user.id, rows[0].id]);
      await connection.execute('DELETE FROM playlist_collaborators WHERE playlist_id = ?', [rows[0].id]);
      await connection.execute('DELETE FROM playlist_access WHERE playlist_id = ?', [rows[0].id]);
      await connection.execute('DELETE FROM playlist_shared_imports WHERE playlist_id = ?', [rows[0].id]);
      await connection.execute('DELETE FROM playlist_collaborator_invites WHERE playlist_id = ?', [rows[0].id]);
      await connection.execute('DELETE FROM playlists WHERE id = ?', [rows[0].id]);
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
    res.json({ success: true });
  }));
}
