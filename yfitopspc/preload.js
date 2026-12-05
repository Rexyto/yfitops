const { contextBridge, ipcRenderer } = require('electron');
let pendingDeepLink = null;
const deepLinkListeners = new Set();

ipcRenderer.on('deep-link', (_, url) => {
  if (!deepLinkListeners.size) {
    pendingDeepLink = url;
    return;
  }
  deepLinkListeners.forEach(listener => listener(url));
});

contextBridge.exposeInMainWorld('electronAPI', {
  platform: process.platform,
  // Ventana
  minimize:  () => ipcRenderer.invoke('window-minimize'),
  maximize:  () => ipcRenderer.invoke('window-maximize'),
  close:     () => ipcRenderer.invoke('window-close'),
  // Sesión persistida en disco
  getSession:   ()               => ipcRenderer.invoke('get-session'),
  setSession:   (token, user)    => ipcRenderer.invoke('set-session', token, user),
  clearSession: ()               => ipcRenderer.invoke('clear-session'),
  getAppVersion: ()              => ipcRenderer.invoke('get-app-version'),
  getAppBuildNumber: ()           => ipcRenderer.invoke('get-app-build-number'),
  getDeviceName: ()              => ipcRenderer.invoke('get-device-name'),
  getNetworkType: ()             => ipcRenderer.invoke('get-network-type'),
  setGlobalPlaybackShortcuts: shortcuts => ipcRenderer.invoke('set-global-playback-shortcuts', shortcuts),
  onGlobalPlaybackShortcut: callback => {
    const listener = (_, action) => callback(action);
    ipcRenderer.on('global-playback-shortcut', listener);
    return () => ipcRenderer.removeListener('global-playback-shortcut', listener);
  },
  openExternal: (url)            => ipcRenderer.invoke('open-external', url),
  writeClipboardText: text       => ipcRenderer.invoke('clipboard-write-text', text),
  downloadInstallUpdate: (url, sha256) => ipcRenderer.invoke('download-install-update', url, sha256),
  cancelUpdateDownload: () => ipcRenderer.invoke('cancel-update-download'),
  onUpdateDownloadProgress: callback => {
    const listener = (_, progress) => callback(progress);
    ipcRenderer.on('update-download-progress', listener);
    return () => ipcRenderer.removeListener('update-download-progress', listener);
  },
  onDeepLink: callback => {
    deepLinkListeners.add(callback);
    if (pendingDeepLink) {
      callback(pendingDeepLink);
      pendingDeepLink = null;
    }
    return () => deepLinkListeners.delete(callback);
  },
  // Discord Rich Presence
  discordUpdate: (payload)       => ipcRenderer.invoke('discord-now-playing', payload),
  discordClear:  ()               => ipcRenderer.invoke('discord-clear-presence'),
  // Foto de perfil (guardada solo en este dispositivo)
  saveProfilePicture:  (dataUrl) => ipcRenderer.invoke('save-profile-picture', dataUrl),
  getProfilePicture:   ()        => ipcRenderer.invoke('get-profile-picture'),
  clearProfilePicture: ()        => ipcRenderer.invoke('clear-profile-picture'),
  // Descargas offline
  downloadSong:        (songId, url) => ipcRenderer.invoke('download-song', songId, url),
  deleteSongFile:      (songId)      => ipcRenderer.invoke('delete-song-file', songId),
  isSongDownloaded:    (songId)      => ipcRenderer.invoke('is-song-downloaded', songId),
  getLocalSongPath:    (songId)      => ipcRenderer.invoke('get-local-song-path', songId),
  getDownloadsInfo:    ()            => ipcRenderer.invoke('get-downloads-info'),
  saveOfflinePlaylist:   (playlist)    => ipcRenderer.invoke('save-offline-playlist', playlist),
  getOfflinePlaylists:   ()            => ipcRenderer.invoke('get-offline-playlists'),
  deleteOfflinePlaylist: (playlistId)  => ipcRenderer.invoke('delete-offline-playlist', playlistId),
  // Caché
  getCacheSize:   () => ipcRenderer.invoke('get-cache-size'),
  clearSongCache: () => ipcRenderer.invoke('clear-song-cache'),
  // Inicio automático con el sistema
  getLaunchOnStartup: ()          => ipcRenderer.invoke('get-launch-on-startup'),
  setLaunchOnStartup: (enabled)   => ipcRenderer.invoke('set-launch-on-startup', enabled),
});