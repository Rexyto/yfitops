import multer from 'multer';
import path from 'path';
import crypto from 'crypto';
import { CANCIONES_DIR, AUDIO_EXTS } from './config.js';

const audioStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, CANCIONES_DIR),
  filename: (req, file, cb) => {
    const decodedName = decodeURIComponent(file.originalname);
    cb(null, `${crypto.randomUUID()}-${Date.now()}-${decodedName}`);
  }
});

export const upload = multer({
  storage: audioStorage,
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (AUDIO_EXTS.includes(ext)) return cb(null, true);
    const error = new Error('Solo audio');
    error.status = 400;
    return cb(error);
  }
});

const imageStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, CANCIONES_DIR),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase() || '.jpg';
    cb(null, `${req.params.id}${ext}`);
  }
});

export const uploadImage = multer({ storage: imageStorage });

export const uploadMemoryImage = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    ['.png', '.jpg', '.jpeg', '.webp'].includes(ext)
      ? cb(null, true)
      : cb(new Error('Solo imágenes'));
  },
});

export const uploadMemoryCsv = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    if (path.extname(file.originalname).toLowerCase() === '.csv') return cb(null, true);
    const error = new Error('El archivo debe ser un CSV.');
    error.status = 400;
    return cb(error);
  },
});
