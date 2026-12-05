const { app, BrowserWindow, ipcMain, session, shell, clipboard, globalShortcut } = require('electron');
const https = require('https');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const os = require('os');
const { once } = require('events');
const { setNowPlaying, clearPresence } = require('./discordRpc');
const localData = require('./localData');
const autostart = require('./autostart');
const packageMetadata = require('./package.json');

const isDev = !app.isPackaged;
const updateDownloads = new Map();
const PLAYBACK_SHORTCUT_ACTIONS = ['playPause', 'next', 'previous', 'volumeUp', 'volumeDown'];
let activePlaybackShortcuts = {};
let pendingDeepLink = process.argv.find(argument => argument.startsWith('yfitops://')) || null;

// ── Instancia única ──────────────────────────────────────────
// Sin esto, cada vez que algo lanza la app (doble clic, inicio
// automático, un acceso directo viejo...) se abre una ventana nueva
// en vez de reutilizar la que ya está abierta. Es la causa de que
// aparezcan varias ventanas duplicadas al encender el PC.
const gotSingleInstanceLock = app.requestSingleInstanceLock();

if (!gotSingleInstanceLock) {
  app.quit();
} else {

const tokenPath = path.join(app.getPath('userData'), 'session.json');

// En Windows, sin esto la app puede identificarse como "Electron" en
// notificaciones, agrupación de la barra de tareas y accesos directos
// (incluido el de inicio automático). Debe fijarse lo antes posible.
if (process.platform === 'win32') {
  app.setAppUserModelId('com.yfitops.pc');
}

if (process.defaultApp && process.argv.length >= 2) {
  app.setAsDefaultProtocolClient('yfitops', process.execPath, [path.resolve(process.argv[1])]);
} else {
  app.setAsDefaultProtocolClient('yfitops');
}

function dispatchDeepLink(win, url) {
  if (!win || win.webContents.isLoading()) {
    pendingDeepLink = url;
    return;
  }
  win.webContents.send('deep-link', url);
}

function flushPendingDeepLink(win) {
  if (!pendingDeepLink) return;
  const url = pendingDeepLink;
  pendingDeepLink = null;
  win.webContents.send('deep-link', url);
}

function validatePlaybackShortcuts(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError('La configuración de atajos no es válida');
  }

  const normalized = {};
  const used = new Set();
  for (const action of PLAYBACK_SHORTCUT_ACTIONS) {
    const shortcut = value[action];
    if (shortcut === null || shortcut === undefined || shortcut === '') {
      normalized[action] = null;
      continue;
    }
    if (typeof shortcut !== 'string' || shortcut.length > 80) {
      throw new TypeError('El atajo no es válido');
    }

    const parts = shortcut.split('+');
    const key = parts.pop();
    const modifiers = parts;
    const allowedModifiers = new Set(['CommandOrControl', 'Control', 'Command', 'Alt', 'Shift', 'Super']);
    const allowedKeys = new Set(['Space', 'Left', 'Right', 'Up', 'Down', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789']);
    if (
      !key
      || !allowedKeys.has(key)
      || modifiers.length === 0
      || modifiers.some(modifier => !allowedModifiers.has(modifier))
      || new Set(modifiers).size !== modifiers.length
      || !modifiers.some(modifier => ['CommandOrControl', 'Control', 'Command', 'Alt', 'Super'].includes(modifier))
    ) {
      throw new TypeError('Usa un atajo con modificador y una tecla compatible');
    }

    const canonical = [...modifiers].sort().join('+') + '+' + key;
    if (used.has(canonical)) {
      throw new Error('Dos acciones no pueden compartir el mismo atajo');
    }
    used.add(canonical);
    normalized[action] = shortcut;
  }
  return normalized;
}

function registerPlaybackShortcuts(shortcuts) {
  const next = validatePlaybackShortcuts(shortcuts);
  const previous = activePlaybackShortcuts;
  Object.values(previous).filter(Boolean).forEach(shortcut => globalShortcut.unregister(shortcut));
  const registered = [];

  try {
    for (const action of PLAYBACK_SHORTCUT_ACTIONS) {
      const accelerator = next[action];
      if (!accelerator) continue;
      const succeeded = globalShortcut.register(accelerator, () => {
        const win = BrowserWindow.getAllWindows()[0];
        if (win && !win.isDestroyed()) win.webContents.send('global-playback-shortcut', action);
      });
      if (!succeeded) {
        const error = new Error(`El atajo ${accelerator} ya está en uso`);
        error.code = 'SHORTCUT_CONFLICT';
        throw error;
      }
      registered.push(accelerator);
    }
  } catch (error) {
    registered.forEach(shortcut => globalShortcut.unregister(shortcut));
    const rollbackFailures = [];
    for (const [action, accelerator] of Object.entries(previous)) {
      if (!accelerator) continue;
      const restored = globalShortcut.register(accelerator, () => {
        const win = BrowserWindow.getAllWindows()[0];
        if (win && !win.isDestroyed()) win.webContents.send('global-playback-shortcut', action);
      });
      if (!restored) rollbackFailures.push(accelerator);
    }
    if (rollbackFailures.length) {
      const rollbackError = new Error(`No se pudieron restaurar los atajos anteriores: ${rollbackFailures.join(', ')}`);
      rollbackError.cause = error;
      throw rollbackError;
    }
    throw error;
  }

  activePlaybackShortcuts = next;
  return { success: true, shortcuts: next };
}

function getConnectionType() {
  const interfaces = os.networkInterfaces();
  const wifiInterface = Object.entries(interfaces).find(([name, addresses]) =>
    /wi-?fi|wireless|wlan|^wl[a-z0-9]/i.test(name)
    && (addresses || []).some(address =>
      (address.family === 'IPv4' || address.family === 4)
      && !address.internal
      && !address.address.startsWith('169.254.')
    )
  );
  return wifiInterface ? 'wifi' : 'unknown';
}

// Icono según plataforma: .ico solo lo renderiza bien Windows,
// en Linux (barra de tareas, dock, alt-tab) hace falta un .png.
const iconPath = process.platform === 'win32'
  ? path.join(__dirname, 'assets', 'icon.ico')
  : path.join(__dirname, 'assets', 'icon.png');

function readPersistedToken() {
  try {
    const data = JSON.parse(fs.readFileSync(tokenPath, 'utf-8'));
    return data;
  } catch { return { token: null, username: null }; }
}

function writePersistedToken(token, username) {
  try { fs.writeFileSync(tokenPath, JSON.stringify({ token, username })); } catch {}
}

function clearPersistedToken() {
  try { fs.writeFileSync(tokenPath, JSON.stringify({ token: null, username: null })); } catch {}
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1200,
    height: 780,
    minWidth: 900,
    minHeight: 600,
    title: 'YFitops',
    backgroundColor: '#0a0a0a',
    show: false,
    // Sin titlebar nativa — usamos nuestra propia drag region en CSS
    titleBarStyle: 'hidden',
    titleBarOverlay: false,
    frame: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      // Reduce CPU cuando la ventana está minimizada/oculta (timers y
      // renderizado se limitan automáticamente).
      backgroundThrottling: true,
    },
    icon: iconPath,
  });

  win.loadFile(path.join(__dirname, 'dist', 'index.html'));
  win.webContents.once('did-finish-load', () => flushPendingDeepLink(win));

  win.once('ready-to-show', () => {
    win.show();
  });

  if (isDev) {
    win.webContents.openDevTools({ mode: 'detach' });
  }
}

// Si se intenta abrir una segunda instancia (doble clic de nuevo, acceso
// directo de inicio automático, etc.), en vez de abrir otra ventana
// simplemente se enfoca la que ya existe.
app.on('second-instance', (_, commandLine) => {
  const deepLink = commandLine.find(argument => argument.startsWith('yfitops://'));
  const win = BrowserWindow.getAllWindows()[0];
  if (win) {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    if (deepLink) dispatchDeepLink(win, deepLink);
  } else if (deepLink) {
    pendingDeepLink = deepLink;
  }
});

app.on('open-url', (event, url) => {
  event.preventDefault();
  const win = BrowserWindow.getAllWindows()[0];
  if (win) dispatchDeepLink(win, url);
  else pendingDeepLink = url;
});

app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
    if (permission === 'media') return callback(true);
    callback(false);
  });

  autostart.initAutostart();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  globalShortcut.unregisterAll();
  clearPresence();
});

// ── IPC: ventana ─────────────────────────────────────────────
ipcMain.handle('window-minimize', () => BrowserWindow.getFocusedWindow()?.minimize());
ipcMain.handle('window-maximize', () => {
  const w = BrowserWindow.getFocusedWindow();
  w?.isMaximized() ? w.unmaximize() : w?.maximize();
});
ipcMain.handle('window-close', () => BrowserWindow.getFocusedWindow()?.close());
ipcMain.handle('get-app-version', () => app.getVersion());
ipcMain.handle('get-app-build-number', () => packageMetadata.buildNumber || 1);
ipcMain.handle('get-device-name', () => {
  if (process.platform === 'win32') {
    const [major, , build] = os.release().split('.').map(Number);
    if (major === 10 && build >= 22000) return 'Windows 11';
    if (major === 10) return 'Windows 10';
    return `Windows ${os.release()}`;
  }
  if (process.platform === 'darwin') return 'macOS';
  if (process.platform === 'linux') return 'Linux PC';
  return 'YFitops PC';
});
ipcMain.handle('set-global-playback-shortcuts', (_, shortcuts) => registerPlaybackShortcuts(shortcuts));
ipcMain.handle('get-network-type', () => getConnectionType());
ipcMain.handle('open-external', (_, url) => shell.openExternal(url));
ipcMain.handle('clipboard-write-text', (_, text) => {
  if (typeof text !== 'string') throw new TypeError('Clipboard content must be a string');
  clipboard.writeText(text);
  return true;
});
ipcMain.handle('cancel-update-download', event => {
  updateDownloads.get(event.sender.id)?.destroy(new Error('Descarga cancelada'));
});
ipcMain.handle('download-install-update', async (event, urlValue, expectedSha256) => {
  if (process.platform !== 'win32') {
    throw new Error('Las actualizaciones integradas solo están disponibles en Windows');
  }

  let url;
  try {
    url = new URL(urlValue);
  } catch {
    throw new Error('URL de actualización inválida');
  }
  if (url.protocol !== 'https:' || url.hostname !== 'yfitops.duckdns.org' || url.port || url.username || url.password) {
    throw new Error('La URL de actualización no es de confianza');
  }
  if (typeof expectedSha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(expectedSha256)) {
    throw new Error('El servidor no proporcionó un SHA-256 válido para el instalador');
  }

  const installerPath = path.join(app.getPath('temp'), `yfitops-update-${crypto.randomUUID()}.exe`);
  const output = fs.createWriteStream(installerPath, { flags: 'wx' });
  const request = https.get(url, { timeout: 30000 }, response => {
    if (response.statusCode !== 200) {
      response.resume();
      request.destroy(new Error(`Descarga HTTP ${response.statusCode || 'sin respuesta'}`));
    }
  });
  updateDownloads.set(event.sender.id, request);

  try {
    const response = await new Promise((resolve, reject) => {
      request.once('response', resolve);
      request.once('error', reject);
      request.setTimeout(30000, () => request.destroy(new Error('Tiempo de espera agotado')));
    });
    if (response.statusCode !== 200) throw new Error(`Descarga HTTP ${response.statusCode || 'sin respuesta'}`);

    const contentLength = Number(response.headers['content-length']);
    if (Number.isFinite(contentLength) && (contentLength < 1024 * 1024 || contentLength > 2 * 1024 * 1024 * 1024)) {
      throw new Error('Tamaño de instalador no válido');
    }

    const hash = crypto.createHash('sha256');
    let received = 0;
    for await (const chunk of response) {
      received += chunk.length;
      if (received > 2 * 1024 * 1024 * 1024) throw new Error('El instalador supera el tamaño permitido');
      hash.update(chunk);
      if (!output.write(chunk)) await once(output, 'drain');
      if (!event.sender.isDestroyed()) {
        event.sender.send('update-download-progress', {
          received,
          total: Number.isFinite(contentLength) && contentLength > 0 ? contentLength : null,
          percent: Number.isFinite(contentLength) && contentLength > 0
            ? Math.min(100, Math.floor(received / contentLength * 100))
            : null,
        });
      }
    }
    await new Promise((resolve, reject) => {
      output.once('error', reject);
      output.end(resolve);
    });

    if (received < 1024 * 1024) throw new Error('El instalador descargado está incompleto');
    if (hash.digest('hex').toLowerCase() !== expectedSha256.toLowerCase()) {
      throw new Error('La comprobación SHA-256 del instalador no coincide');
    }

    const openError = await shell.openPath(installerPath);
    if (openError) throw new Error(`No se pudo abrir el instalador: ${openError}`);
    app.quit();
    return { started: true };
  } catch (error) {
    output.destroy();
    await fs.promises.rm(installerPath, { force: true }).catch(() => {});
    throw error;
  } finally {
    updateDownloads.delete(event.sender.id);
  }
});

// ── IPC: sesión persistida ────────────────────────────────────
ipcMain.handle('get-session',   () => readPersistedToken());
ipcMain.handle('set-session',   (_, token, username) => writePersistedToken(token, username));
ipcMain.handle('clear-session', () => clearPersistedToken());

// ── IPC: Discord Rich Presence ────────────────────────────────
ipcMain.handle('discord-now-playing', (_, payload) => {
  setNowPlaying(payload);
});

ipcMain.handle('discord-clear-presence', () => {
  clearPresence();
});

// ── IPC: foto de perfil (solo local, nunca al servidor) ────────
ipcMain.handle('save-profile-picture',  (_, dataUrl) => localData.saveProfilePicture(dataUrl));
ipcMain.handle('get-profile-picture',   () => localData.getProfilePicture());
ipcMain.handle('clear-profile-picture', () => localData.clearProfilePicture());

// ── IPC: descargas offline (canciones y playlists) ─────────────
ipcMain.handle('download-song',        (_, songId, url) => localData.downloadSong(songId, url));
ipcMain.handle('delete-song-file',     (_, songId) => localData.deleteSongFile(songId));
ipcMain.handle('is-song-downloaded',   (_, songId) => localData.isSongDownloaded(songId));
ipcMain.handle('get-local-song-path',  (_, songId) => localData.getLocalSongPath(songId));
ipcMain.handle('get-downloads-info',   () => localData.getDownloadsInfo());

ipcMain.handle('save-offline-playlist',   (_, playlist) => localData.saveOfflinePlaylist(playlist));
ipcMain.handle('get-offline-playlists',   () => localData.getOfflinePlaylists());
ipcMain.handle('delete-offline-playlist', (_, playlistId) => localData.deleteOfflinePlaylist(playlistId));

// ── IPC: gestión de caché ───────────────────────────────────────
ipcMain.handle('get-cache-size',  () => localData.getCacheSize());
ipcMain.handle('clear-song-cache', () => localData.clearSongCache());

// ── IPC: inicio automático con el sistema ───────────────────────
ipcMain.handle('get-launch-on-startup', () => autostart.getLaunchOnStartup());
ipcMain.handle('set-launch-on-startup', (_, enabled) => autostart.setLaunchOnStartup(enabled));

} // fin del bloque de instancia única