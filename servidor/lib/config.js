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
  version: '1.5.0',
  versionCode: 15,
  packageName: 'com.musicapp',
  apkUrl: 'https://yfitops.duckdns.org/downloads/yfitopsapp.apk',
  apkSha256: '8A63AF2643AD141B4D8C0867B02228469B5625AE26551E1911406327BC37F0D0',
  notes: 'Rediseño Android con Inicio, Buscar y Tu biblioteca\nFavoritos como playlist virtual privada con botón por canción para añadirla a la cola; al terminar, continúa la playlist que ya sonaba\nBuscar Todo muestra canciones exactas antes de artistas y filtros con texto\nPerfil y estadísticas como pantalla principal; Ajustes en una sección separada\nAvatares sincronizados con reemplazo y caché actualizada\nIconos nativos visibles, navegación y reproductor multimedia mejorados\nLa canción empieza antes de preparar la cola\nBúfer nativo de solo tres pistas próximas, repuesto al avanzar y sin cargar playlists enteras\nModo aleatorio sin repetir durante cada vuelta, con nueva mezcla al terminar; modo secuencial vuelve al principio\nControles de reproducción más ágiles y pista anterior disponible al retroceder\nLos enlaces compartidos abren la playlist en Yfitops; si no está instalada, se mantiene la página web',
  pc: {
    version: '1.4.0',
    exeUrl: 'https://yfitops.duckdns.org/downloads/yfitopspc.exe',
    exeSha256: 'E75E10116A59ED255B0451B57D9E819AD5585DA91DFFFD3D8A72C1A93F24C851',
    notes: 'Inicio con reproducciones recientes y playlists reales\nBarra superior con búsqueda global, navegación e inicio de sesión rediseñado\nBiblioteca lateral con favoritos, filtros y búsqueda de playlists\nReproductor inferior y panel de cola; se conserva la funcionalidad y la API\nCompartir playlist ahora muestra un diálogo integrado con enlace y confirmación de copia\nLos enlaces compartidos abren playlists en YFitops PC',
  },
};