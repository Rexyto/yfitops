import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import multer from 'multer';
import { webAuthMiddleware } from '../lib/auth.js';
import { convertImageToWebp } from '../lib/covers.js';
import { AUDIO_EXTS, CANCIONES_DIR, PORTADAS_DIR } from '../lib/config.js';
import { getConnection } from '../lib/mysql.js';
import { formatDateForMySQL } from '../lib/storage.js';
import { processAudioFile } from '../lib/audio.js';

const MAX_AUDIO_SIZE = 100 * 1024 * 1024;
const MAX_COVER_SIZE = 8 * 1024 * 1024;
const IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp'];
const audioDiskStorage = multer.diskStorage({
  destination: (_req, _file, callback) => {
    fs.mkdir(CANCIONES_DIR, { recursive: true })
      .then(() => callback(null, CANCIONES_DIR))
      .catch(callback);
  },
  filename: (_req, file, callback) => {
    callback(null, `creator-${crypto.randomUUID()}${path.extname(file.originalname).toLowerCase()}`);
  },
});
const memoryStorage = multer.memoryStorage();
const creatorStorage = {
  _handleFile(req, file, callback) {
    if (file.fieldname === 'audio') {
      return audioDiskStorage._handleFile(req, file, callback);
    }

    let size = 0;
    let finished = false;
    const chunks = [];
    file.stream.on('data', chunk => {
      size += chunk.length;
      if (size > MAX_COVER_SIZE) {
        chunks.length = 0;
        if (!finished) {
          finished = true;
          callback(Object.assign(new Error('La portada no puede superar los 8 MB'), { status: 413 }));
        }
        return;
      }
      if (!finished) chunks.push(chunk);
    });
    file.stream.on('error', error => {
      if (!finished) {
        finished = true;
        callback(error);
      }
    });
    file.stream.on('end', () => {
      if (!finished) {
        finished = true;
        callback(null, { buffer: Buffer.concat(chunks), size });
      }
    });
  },
  _removeFile(req, file, callback) {
    if (file.fieldname === 'audio') return audioDiskStorage._removeFile(req, file, callback);
    delete file.buffer;
    delete file.size;
    callback(null);
  },
};
const creatorUpload = multer({
  storage: creatorStorage,
  limits: { fileSize: MAX_AUDIO_SIZE, files: 2, fields: 3, parts: 5 },
  fileFilter: (_req, file, callback) => {
    const extension = path.extname(file.originalname).toLowerCase();
    if (file.fieldname === 'audio' && AUDIO_EXTS.includes(extension)) return callback(null, true);
    if (file.fieldname === 'cover' && IMAGE_EXTENSIONS.includes(extension)) return callback(null, true);
    callback(Object.assign(
      new Error(file.fieldname === 'audio' ? 'Formato de audio no compatible' : 'Formato de imagen no compatible'),
      { status: 400 }
    ));
  },
});

function uploadFiles(req, res, next) {
  creatorUpload.fields([{ name: 'audio', maxCount: 1 }, { name: 'cover', maxCount: 1 }])(req, res, error => {
    if (!error) return next();
    const status = error.status || (error.code === 'LIMIT_FILE_SIZE' ? 413 : 400);
    return res.status(status).json({ error: error.message || 'No se pudieron recibir los archivos' });
  });
}

function requireSuperadmin(req, res) {
  if (req.webUser.role === 'superadmin') return true;
  res.status(403).json({ error: 'Sin permisos' });
  return false;
}

async function hasCreatorPermission(userId) {
  const pool = await getConnection();
  const [rows] = await pool.execute(
    'SELECT user_id FROM creator_permissions WHERE user_id = ? LIMIT 1',
    [userId]
  );
  return rows.length > 0;
}

async function requireCreator(req, res, next) {
  try {
    if (!(await hasCreatorPermission(req.webUser.id))) {
      return res.status(403).json({ error: 'No tienes permiso para usar YFitops Creators' });
    }
    return next();
  } catch (error) {
    console.error('[CREATORS] Error comprobando permisos:', error.message);
    return res.status(503).json({ error: 'No se pudieron comprobar los permisos de creador' });
  }
}

async function validateAudioFile(filePath, extension) {
  const handle = await fs.open(filePath, 'r');
  try {
    const header = Buffer.alloc(12);
    const { bytesRead } = await handle.read(header, 0, header.length, 0);
    if (bytesRead === 0) return false;
    const bytes = header.subarray(0, bytesRead);
    if (extension === '.mp3') {
      return bytes.length >= 2 && (
        bytes.subarray(0, 3).toString() === 'ID3'
        || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)
      );
    }
    if (extension === '.wav') return bytes.length >= 12 && bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WAVE';
    if (extension === '.flac') return bytes.subarray(0, 4).toString() === 'fLaC';
    if (extension === '.ogg') return bytes.subarray(0, 4).toString() === 'OggS';
    if (extension === '.m4a') return bytes.length >= 8 && bytes.subarray(4, 8).toString() === 'ftyp';
    return false;
  } finally {
    await handle.close();
  }
}

function validateSongFields(body) {
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  const rawArtists = typeof body.artists === 'string' ? body.artists : '';
  const artists = rawArtists.split(',').map(artist => artist.trim()).filter(Boolean);
  const genre = typeof body.genre === 'string' ? body.genre.trim() : '';
  if (!title || title.length > 500) return { error: 'El título es obligatorio y no puede superar los 500 caracteres' };
  if (artists.length === 0 || artists.length > 20 || artists.some(artist => artist.length > 100)) {
    return { error: 'Indica entre 1 y 20 artistas, con un máximo de 100 caracteres por nombre' };
  }
  if (artists.join(', ').length > 255) return { error: 'La lista de artistas no puede superar los 255 caracteres' };
  if (!genre || genre.length > 255) return { error: 'El género es obligatorio y no puede superar los 255 caracteres' };
  return { title, artist: artists.join(', '), genre };
}

export default function registerCreatorRoutes(app) {
  app.get('/web/creators/status', webAuthMiddleware, async (req, res) => {
    try {
      res.set('Cache-Control', 'no-store');
      res.json({ enabled: await hasCreatorPermission(req.webUser.id) });
    } catch (error) {
      console.error('[CREATORS] Error consultando el permiso:', error.message);
      res.status(503).json({ error: 'No se pudo consultar el permiso de creador' });
    }
  });

  app.get('/web/creators', webAuthMiddleware, requireCreator, async (req, res) => {
    try {
      const pool = await getConnection();
      const [rows] = await pool.execute(
        `SELECT s.id, s.title, s.artist, s.genre, s.album, s.duration, s.filename,
                s.url, s.cover_url AS coverUrl, s.upload_date AS uploadDate
         FROM creator_song_uploads c
         JOIN songs s ON s.id = c.song_id
         WHERE c.uploader_user_id = ?
         ORDER BY c.created_at DESC, s.id DESC`,
        [req.webUser.id]
      );
      res.set('Cache-Control', 'no-store');
      res.json(rows);
    } catch (error) {
      console.error('[CREATORS] Error listando canciones:', error.message);
      res.status(500).json({ error: 'No se pudieron cargar tus canciones' });
    }
  });

  app.post('/web/creators', webAuthMiddleware, requireCreator, uploadFiles, async (req, res) => {
    const audio = req.files?.audio?.[0];
    const cover = req.files?.cover?.[0];
    const fields = validateSongFields(req.body || {});
    if (!audio) return res.status(400).json({ error: 'Selecciona un archivo de audio' });
    if (fields.error) {
      await fs.rm(audio.path, { force: true }).catch(() => {});
      return res.status(400).json({ error: fields.error });
    }

    const extension = path.extname(audio.originalname).toLowerCase();
    let songId;
    let coverPath;
    let connection;
    let committed = false;
    try {
      if (!(await validateAudioFile(audio.path, extension))) {
        await fs.rm(audio.path, { force: true });
        return res.status(400).json({ error: 'El archivo no contiene audio válido para el formato seleccionado' });
      }

      songId = crypto.randomUUID();
      const processed = await processAudioFile(audio.filename, songId, { quiet: true });
      let coverUrl = processed.coverUrl || null;
      if (cover) {
        const webp = await convertImageToWebp(cover.buffer, cover.originalname);
        const coverFilename = `creator-${crypto.randomUUID()}.webp`;
        coverPath = path.join(PORTADAS_DIR, coverFilename);
        await fs.mkdir(PORTADAS_DIR, { recursive: true });
        await fs.writeFile(coverPath, webp, { flag: 'wx' });
        coverUrl = `/portadas/${coverFilename}`;
        await fs.rm(path.join(CANCIONES_DIR, `${songId}.jpg`), { force: true });
      }

      const song = {
        ...processed,
        title: fields.title,
        artist: fields.artist,
        genre: fields.genre,
        coverUrl,
      };
      const pool = await getConnection();
      connection = await pool.getConnection();
      await connection.beginTransaction();
      await connection.execute(
        `INSERT INTO songs
          (id, title, artist, genre, album, duration, filename, url, cover_url, upload_date)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          song.id,
          song.title,
          song.artist,
          song.genre,
          song.album || 'Desconocido',
          song.duration || 0,
          song.filename,
          song.url,
          song.coverUrl,
          formatDateForMySQL(song.uploadDate),
        ]
      );
      await connection.execute(
        'INSERT INTO creator_song_uploads (song_id, uploader_user_id) VALUES (?, ?)',
        [song.id, req.webUser.id]
      );
      await connection.commit();
      committed = true;
      res.status(201).json(song);
    } catch (error) {
      if (connection) await connection.rollback().catch(() => {});
      console.error('[CREATORS] Error subiendo canción:', error.message);
      const message = error.message.includes('WebP')
        ? error.message
        : 'No se pudo procesar ni guardar la canción';
      res.status(500).json({ error: message });
    } finally {
      if (connection) connection.release();
      if (!committed) {
        await fs.rm(audio.path, { force: true }).catch(() => {});
        if (songId) {
          for (const extension of ['.jpg', '.png', '.webp', '.jpeg']) {
            await fs.rm(path.join(CANCIONES_DIR, `${songId}${extension}`), { force: true }).catch(() => {});
          }
        }
        if (coverPath) await fs.rm(coverPath, { force: true }).catch(() => {});
      }
    }
  });

  app.get('/web/admin/creators/permissions', webAuthMiddleware, async (req, res) => {
    if (!requireSuperadmin(req, res)) return;
    try {
      const pool = await getConnection();
      const [rows] = await pool.execute('SELECT user_id FROM creator_permissions ORDER BY granted_at DESC');
      res.json({ userIds: rows.map(row => row.user_id) });
    } catch (error) {
      console.error('[CREATORS] Error cargando permisos:', error.message);
      res.status(500).json({ error: 'No se pudieron cargar los permisos de creador' });
    }
  });

  app.put('/web/admin/users/:id/creator-permission', webAuthMiddleware, async (req, res) => {
    if (!requireSuperadmin(req, res)) return;
    if (typeof req.body?.enabled !== 'boolean') {
      return res.status(400).json({ error: 'El campo enabled debe ser booleano' });
    }
    try {
      const pool = await getConnection();
      const [users] = await pool.execute('SELECT id FROM users WHERE id = ? LIMIT 1', [req.params.id]);
      if (!users.length) return res.status(404).json({ error: 'Usuario no encontrado' });
      if (req.body.enabled) {
        await pool.execute(
          `INSERT INTO creator_permissions (user_id, granted_by)
           VALUES (?, ?) ON DUPLICATE KEY UPDATE granted_by = VALUES(granted_by), granted_at = CURRENT_TIMESTAMP`,
          [req.params.id, req.webUser.id]
        );
      } else {
        await pool.execute('DELETE FROM creator_permissions WHERE user_id = ?', [req.params.id]);
      }
      res.json({ userId: req.params.id, enabled: req.body.enabled });
    } catch (error) {
      console.error('[CREATORS] Error actualizando permisos:', error.message);
      res.status(500).json({ error: 'No se pudo actualizar el permiso de creador' });
    }
  });
}
