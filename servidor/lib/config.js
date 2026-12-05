import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const ROOT_DIR = path.join(__dirname, '..');
export const WEB_DIR = path.join(ROOT_DIR, 'web');
export const DIST_DIR = path.join(WEB_DIR, 'dist');
export const DATA_DIR = path.join(ROOT_DIR, 'data');
export const USERS_FILE = path.join(DATA_DIR, 'users.json');
export const DATA_FILE = path.join(DATA_DIR, 'data.json');
export const DATAPL_FILE = path.join(DATA_DIR, 'dataplaylist.json');
export const UPDATES_FILE = path.join(DATA_DIR, 'updates.json');
export const LEGACY_APP_VERSION_FILE = path.join(DATA_DIR, 'version.json');
export const LEGACY_CHANGELOG_FILE = path.join(DATA_DIR, 'actualizacion.json');
export const STATS_FILE = path.join(DATA_DIR, 'stats.json');
export const PLAYLIST_DIR = path.join(ROOT_DIR, 'playlist');
export const GLOBAL_SONGS_DIR = path.join(PLAYLIST_DIR, 'global');
export const CANCIONES_DIR = GLOBAL_SONGS_DIR;
export const PORTADAS_DIR = path.join(ROOT_DIR, 'portadas');
export const PLAYLIST_COVERS_DIR = path.join(PORTADAS_DIR, 'portadas_playlist');
export const PROFILE_COVERS_DIR = path.join(PORTADAS_DIR, 'portadas_perfil');
export const CONTACTO = process.env.CONTACTO || 'example@example.com';
export const SERVER_URL = (process.env.SERVER_URL || 'https://yfitops.duckdns.org').replace(/\/+$/, '');
export const PUBLIC_WEB_URL = 'https://yfitops.duckdns.org';
export const SPOTIFY_ENABLED = process.env.SPOTIFY_ENABLED === 'true';
export const SPOTIFY_CLIENT_ID = process.env.SPOTIFY_CLIENT_ID || '';
export const SPOTIFY_CLIENT_SECRET = process.env.SPOTIFY_CLIENT_SECRET || '';
export const SPOTIFY_REDIRECT_URI = process.env.SPOTIFY_REDIRECT_URI || `${SERVER_URL}/api/spotify/callback`;
export const SPOTIFY_TOKEN_ENCRYPTION_KEY = process.env.SPOTIFY_TOKEN_ENCRYPTION_KEY || '';
export const AUDIO_EXTS = ['.mp3', '.m4a', '.wav', '.flac', '.ogg'];
export const IMAGE_EXTS = ['.png', '.jpg', '.jpeg', '.webp'];
export const JWT_SECRET = process.env.JWT_SECRET || 'yfitops_super_secret_key_2026';
export const WEB_JWT_SECRET = process.env.WEB_JWT_SECRET || 'yfitops_web_secret_2026';
export const PC_JWT_SECRET = process.env.PC_JWT_SECRET || 'yfitops_pc_secret_2026';
export const HOST = '0.0.0.0';
export const PORT = process.env.SERVER_PORT || 6666;
export const DEFAULT_STATS = {
  totalListeningSeconds: 0,
  totalSongsPlayed: 0,
  latencySamples: [],
  processingTimes: [],
  dailyListening: {}
};
export const DEFAULT_DATA = { songs: [], playlists: [] };
export const DEFAULT_DATAPL = { playlists: [] };
export const DEFAULT_UPDATES = {
  version: '1.6.7',
  versionCode: 27,
  packageName: 'com.musicapp',
  apkUrl: 'https://yfitops.duckdns.org/downloads/yfitopsapp-1.6.7.apk',
  apkSha256: 'ECC308277A02C80B125755AD3329F237FBCA29AD24D94FE61D6CE46F2658D6C0',
  notes: 'Wrapped termina con el perfil del usuario y sus estadísticas finales\nAl terminar solo aparecen Compartir y Descargar\nLas estadísticas personales se consultan mediante Wrapped; se mantienen los logros\nLa versión es 1.6.7 (versionCode 27)',
  pc: {
    version: '1.5.7',
    buildNumber: 9,
    legacyVersion: '1.5.2',
    exeUrl: 'https://yfitops.duckdns.org/downloads/yfitopspc-1.5.7.exe',
    exeSha256: 'A85419095D96171F120EB63D28078727FE75F4F2A94CAF164729177D8CA03C3D',
    notes: 'Wrapped termina con el perfil del usuario y sus estadísticas finales\nAl terminar solo aparecen Compartir y Descargar\nLas estadísticas personales se consultan mediante Wrapped; se mantienen los logros\nLa versión es 1.5.7 (build 9)',
  },
};