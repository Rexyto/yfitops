import { getPcDeviceName } from './deviceInfo';

const SERVER_URL = 'https://yfitops.duckdns.org';
export const PUBLIC_WEB_URL = 'https://yfitops.duckdns.org';

export { SERVER_URL };

function headers(token) {
  const authToken = typeof token === 'string' ? token.trim() : '';
  const headers = { 'Content-Type': 'application/json' };
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
    console.log('🔐 Authorization header:', `Bearer ${authToken.substring(0, 20)}...`);
  }
  return headers;
}

// ─── Auth ────────────────────────────────────────────────────────────────────

export async function pcLogin(username, password) {
  const deviceName = await getPcDeviceName();
  const r = await fetch(`${SERVER_URL}/pc/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password, deviceType: 'pc', deviceName }),
  });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || 'Credenciales incorrectas');
  return {
    token: data.token || data.accessToken || data.access_token || data.authToken || data.auth_token,
    username: data.username || data.user || data.name || '',
    ...data,
  };
}

export async function pcChangeTemporaryPassword(username, currentPassword, newPassword, confirmPassword) {
  const deviceName = await getPcDeviceName();
  const response = await fetch(`${SERVER_URL}/pc/password/change`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, currentPassword, newPassword, confirmPassword, deviceType: 'pc', deviceName }),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'No se pudo cambiar la contraseña');
  return data;
}

export async function pcReportPlaybackStart(token, durationMs, platform = 'pc') {
  const response = await fetch(`${SERVER_URL}/pc/performance`, {
    method: 'POST',
    headers: headers(token),
    body: JSON.stringify({ metricType: 'playback_start', durationMs, platform }),
  });
  if (!response.ok) throw new Error('No se pudo registrar la medición de reproducción');
}

export async function pcVerify(token) {
  const r = await fetch(`${SERVER_URL}/pc/verify`, { headers: headers(token) });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || 'Token inválido');
  return data; // { valid, username, id }
}

// ─── Versión / Changelog ─────────────────────────────────────────────────────

export async function pcVersion(token, buildNumber = 1) {
  const r = await fetch(`${SERVER_URL}/pc/version?buildNumber=${encodeURIComponent(buildNumber)}`, { headers: headers(token) });
  if (!r.ok) return null;
  return r.json(); // { version, exeUrl, exeSha256 }
}

export async function pcChangelog(token) {
  const r = await fetch(`${SERVER_URL}/pc/changelog`, { headers: headers(token) });
  if (!r.ok) return null;
  return r.json(); // { version, notes }
}

// ─── Canciones ───────────────────────────────────────────────────────────────

export async function pcFetchSongs(token, search = '') {
  const url = search
    ? `${SERVER_URL}/pc/songs?search=${encodeURIComponent(search)}`
    : `${SERVER_URL}/pc/songs`;
  console.log('📀 Fetching songs from:', url);
  const r = await fetch(url, { headers: headers(token) });
  if (!r.ok) {
    console.error('❌ Error cargando canciones:', r.status, r.statusText);
    throw new Error('Error cargando canciones');
  }
  const data = await r.json();
  console.log('✅ Canciones cargadas:', data.length);
  return data; // Song[]
}

export async function pcFetchRadioSong(token, excludeSongId = null) {
  const params = new URLSearchParams();
  if (excludeSongId !== null && excludeSongId !== undefined) {
    params.set('excludeId', String(excludeSongId));
  }
  const query = params.toString();
  const response = await fetch(`${SERVER_URL}/pc/radio/next${query ? `?${query}` : ''}`, {
    headers: headers(token),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'No se pudo obtener la siguiente canción de Radio');
  return data;
}

export async function pcFetchMySongs(token) {
  const r = await fetch(`${SERVER_URL}/pc/mysongs`, { headers: headers(token) });
  if (!r.ok) return [];
  return r.json(); // Song[]
}

// ─── Favoritos ───────────────────────────────────────────────────────────────

export async function pcFetchFavorites(token) {
  console.log('❤️ Fetching favorites from:', `${SERVER_URL}/pc/favorites`);
  const r = await fetch(`${SERVER_URL}/pc/favorites`, { headers: headers(token) });
  if (!r.ok) {
    console.error('❌ Error cargando favoritos:', r.status, r.statusText);
    return [];
  }
  const data = await r.json();
  console.log('✅ Favoritos cargados:', data.length);
  return data; // string[] de IDs
}

export async function pcToggleFavorite(token, songId, isFav) {
  await fetch(`${SERVER_URL}/pc/favorites/${songId}`, {
    method: isFav ? 'DELETE' : 'POST',
    headers: headers(token),
  });
  return pcFetchFavorites(token);
}

// ─── Playlists ───────────────────────────────────────────────────────────────

export async function pcFetchPlaylists(token) {
  console.log('📋 Fetching playlists from:', `${SERVER_URL}/pc/playlists`);
  const r = await fetch(`${SERVER_URL}/pc/playlists`, { headers: headers(token) });
  if (!r.ok) {
    console.error('❌ Error cargando playlists:', r.status, r.statusText);
    return [];
  }
  const data = await r.json();
  console.log('✅ Playlists cargadas:', data.length);
  return data;
}

export async function pcFetchRecentHistory(token) {
  const r = await fetch(`${SERVER_URL}/pc/history`, { headers: headers(token) });
  if (!r.ok) throw new Error('Error cargando el historial');
  return r.json();
}

export async function pcFetchProfile(token) {
  const r = await fetch(`${SERVER_URL}/pc/profile`, { headers: headers(token) });
  if (!r.ok) throw new Error('Error cargando el perfil');
  return r.json();
}

export async function pcUploadProfileAvatar(token, file) {
  const form = new FormData();
  form.append('avatar', file);
  const r = await fetch(`${SERVER_URL}/pc/profile/avatar`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: form,
  });
  if (!r.ok) throw new Error('Error subiendo la foto de perfil');
  return r.json();
}

export async function pcDeleteProfileAvatar(token) {
  const r = await fetch(`${SERVER_URL}/pc/profile/avatar`, {
    method: 'DELETE',
    headers: headers(token),
  });
  if (!r.ok) throw new Error('Error eliminando la foto de perfil');
}

export async function pcFetchFolderPlaylists(token) {
  const url = `${SERVER_URL}/pc/folderplaylists?includeSongs=false`;
  console.log('📂 Fetching folderPlaylists from:', url);
  const r = await fetch(url, { headers: headers(token) });
  if (!r.ok) {
    console.error('❌ Error cargando folderPlaylists:', r.status, r.statusText);
    return [];
  }
  const data = await r.json();
  console.log('✅ FolderPlaylists cargadas:', data.length);
  return data;
}

export async function pcFetchFolderPlaylistSongs(token, playlistId, { offset = 0, limit = 100, search = '' } = {}) {
  const params = new URLSearchParams({ offset: String(offset), limit: String(limit) });
  if (search.trim()) params.set('search', search.trim());
  const url = `${SERVER_URL}/pc/folderplaylists/${encodeURIComponent(playlistId)}/songs?${params}`;
  const r = await fetch(url, { headers: headers(token) });
  if (!r.ok) throw new Error('Error cargando canciones de la colección');
  return r.json(); // { songs, total, offset, limit, nextOffset, hasMore }
}

export async function pcFetchAllFolderPlaylistSongs(token, playlistId, { search = '' } = {}) {
  const songs = [];
  let offset = 0;
  let hasMore = true;
  while (hasMore) {
    const page = await pcFetchFolderPlaylistSongs(token, playlistId, { offset, limit: 100, search });
    songs.push(...(page.songs || []));
    const nextOffset = Number.isFinite(page.nextOffset) ? page.nextOffset : offset + (page.songs || []).length;
    hasMore = Boolean(page.hasMore) && nextOffset > offset;
    offset = nextOffset;
  }
  return songs;
}

export async function pcCreatePlaylist(token, name, songs = [], coverColor = '#1DB954', visibility = 'private') {
  const r = await fetch(`${SERVER_URL}/pc/playlists`, {
    method: 'POST',
    headers: headers(token),
    body: JSON.stringify({ name, songs, coverColor, visibility }),
  });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || 'Error creando playlist');
  return data;
}

export async function pcUpdatePlaylist(token, playlistId, updates) {
  const r = await fetch(`${SERVER_URL}/pc/playlists/${playlistId}`, {
    method: 'PUT',
    headers: headers(token),
    body: JSON.stringify(updates),
  });
  const data = await r.json();
  if (!r.ok) {
    const error = new Error(data.error || 'Error actualizando playlist');
    error.status = r.status;
    error.code = data.code;
    error.latestPlaylist = data.latestPlaylist;
    throw error;
  }
  return data;
}

export async function pcDeletePlaylist(token, playlistId) {
  const r = await fetch(`${SERVER_URL}/pc/playlists/${playlistId}`, {
    method: 'DELETE',
    headers: headers(token),
  });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || 'Error eliminando playlist');
  return data;
}

export async function pcSharePlaylist(token, playlistId) {
  const r = await fetch(`${SERVER_URL}/pc/playlists/${encodeURIComponent(playlistId)}/share`, {
    method: 'POST',
    headers: headers(token),
  });
  if (!r.ok) throw new Error('Error creando el enlace');
  return r.json();
}

export async function pcCreateSongShare(token, songId) {
  const response = await fetch(`${SERVER_URL}/pc/songs/${encodeURIComponent(songId)}/share`, {
    method: 'POST',
    headers: headers(token),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'No se pudo compartir la canción');
  return data;
}

export async function pcFetchSharedSong(shareToken) {
  const response = await fetch(`${SERVER_URL}/pc/songs/shared/${encodeURIComponent(shareToken)}`);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'No se pudo abrir la canción compartida');
  return data;
}

export async function pcFetchSharedPlaylist(shareToken) {
  const response = await fetch(`${SERVER_URL}/api/playlists/shared/${encodeURIComponent(shareToken)}`);
  const playlist = await response.json();
  if (!response.ok) throw new Error(playlist.error || 'No se pudo abrir la playlist compartida');
  return playlist;
}

export async function pcImportSharedPlaylist(token, shareToken) {
  const response = await fetch(`${SERVER_URL}/pc/playlists/shared/${encodeURIComponent(shareToken)}/import`, {
    method: 'POST',
    headers: headers(token),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'No se pudo añadir la playlist compartida');
  return result;
}

export async function pcAcceptCollaboratorInvite(token, inviteToken) {
  const response = await fetch(`${SERVER_URL}/pc/playlists/collaborator-invites/${encodeURIComponent(inviteToken)}/accept`, {
    method: 'POST',
    headers: headers(token),
  });
  const playlist = await response.json();
  if (!response.ok) throw new Error(playlist.error || 'No se pudo aceptar la invitación');
  return playlist;
}

export async function pcAddPlaylistCollaborator(token, playlistId, username, permission) {
  const r = await fetch(`${SERVER_URL}/pc/playlists/${encodeURIComponent(playlistId)}/collaborators`, {
    method: 'POST',
    headers: headers(token),
    body: JSON.stringify({ username, permission }),
  });
  if (!r.ok) throw new Error('No se pudo añadir al colaborador');
  return r.json();
}

export async function pcCreateCollaboratorInvite(token, playlistId, permission) {
  const response = await fetch(`${SERVER_URL}/pc/playlists/${encodeURIComponent(playlistId)}/collaborator-invites`, {
    method: 'POST',
    headers: headers(token),
    body: JSON.stringify({ permission }),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'No se pudo crear el enlace de invitación');
  return data;
}

export async function pcRemovePlaylistCollaborator(token, playlistId, username) {
  const r = await fetch(`${SERVER_URL}/pc/playlists/${encodeURIComponent(playlistId)}/collaborators/${encodeURIComponent(username)}`, {
    method: 'DELETE',
    headers: headers(token),
  });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || 'No se pudo quitar al colaborador');
  return data;
}

export async function pcUploadPlaylistCover(token, playlistId, file, revision) {
  const form = new FormData();
  form.append('cover', file);
  form.append('revision', revision || '');
  const r = await fetch(`${SERVER_URL}/pc/playlists/${encodeURIComponent(playlistId)}/cover`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: form,
  });
  const data = await r.json();
  if (!r.ok) {
    const error = new Error(data.error || 'Error subiendo la portada de la playlist');
    error.status = r.status;
    error.code = data.code;
    error.latestPlaylist = data.latestPlaylist;
    throw error;
  }
  return data;
}

// ─── Smart playlists ─────────────────────────────────────────────────────────

async function pcSmartPlaylistJson(response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Error en playlist inteligente');
  return data;
}

export async function pcFetchSmartPlaylists(token) {
  const r = await fetch(`${SERVER_URL}/pc/smart-playlists`, { headers: headers(token) });
  return pcSmartPlaylistJson(r);
}

export async function pcFetchSmartPlaylistSongs(token, playlistId) {
  const r = await fetch(`${SERVER_URL}/pc/smart-playlists/${encodeURIComponent(playlistId)}/songs`, {
    headers: headers(token),
  });
  return pcSmartPlaylistJson(r);
}

export async function pcCreateSmartPlaylist(token, definition) {
  const r = await fetch(`${SERVER_URL}/pc/smart-playlists`, {
    method: 'POST',
    headers: headers(token),
    body: JSON.stringify(definition),
  });
  return pcSmartPlaylistJson(r);
}

export async function pcUpdateSmartPlaylist(token, playlistId, definition) {
  const r = await fetch(`${SERVER_URL}/pc/smart-playlists/${encodeURIComponent(playlistId)}`, {
    method: 'PUT',
    headers: headers(token),
    body: JSON.stringify(definition),
  });
  return pcSmartPlaylistJson(r);
}

export async function pcDeleteSmartPlaylist(token, playlistId) {
  const r = await fetch(`${SERVER_URL}/pc/smart-playlists/${encodeURIComponent(playlistId)}`, {
    method: 'DELETE',
    headers: headers(token),
  });
  return pcSmartPlaylistJson(r);
}

// ─── Telemetría ──────────────────────────────────────────────────────────────

export async function pcHeartbeat(token, {
  songId = null, isPlaying, elapsedMs = 0, playlistId = null, playlistType = null,
  deviceId, positionMs = 0, durationMs = 0, song = null,
} = {}) {
  const r = await fetch(`${SERVER_URL}/pc/heartbeat`, {
    method: 'POST',
    headers: headers(token),
    body: JSON.stringify({ songId, isPlaying, elapsedMs, playlistId, playlistType, deviceId, positionMs, durationMs, song }),
  });
  if (!r.ok) return { activeListeners: 0, newAchievements: [] };
  return r.json(); // { activeListeners: number, newAchievements: Achievement[] }
}

export async function pcFetchPlayback(token, deviceId) {
  const response = await fetch(`${SERVER_URL}/pc/playback?deviceId=${encodeURIComponent(deviceId)}`, {
    headers: headers(token),
  });
  if (!response.ok) {
    const error = new Error('No se pudo consultar la reproducción en otros dispositivos');
    error.status = response.status;
    throw error;
  }
  return response.json();
}

export async function pcControlPlayback(token, { sourceDeviceId, targetDeviceId, action }) {
  const response = await fetch(`${SERVER_URL}/pc/playback/control`, {
    method: 'POST',
    headers: headers(token),
    body: JSON.stringify({ sourceDeviceId, targetDeviceId, action }),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'No se pudo controlar la reproducción');
  return data;
}

export async function pcSendLatency(token, latencyMs) {
  await fetch(`${SERVER_URL}/pc/latency`, {
    method: 'POST',
    headers: headers(token),
    body: JSON.stringify({ latencyMs }),
  });
}

export async function pcFetchListeners(token) {
  const status = await pcFetchStatus(token);
  return status?.activeListeners ?? 0;
}

export async function pcUpdateSong(token, songId, updates) {
  const r = await fetch(`${SERVER_URL}/pc/songs/${songId}`, {
    method: 'PUT',
    headers: headers(token),
    body: JSON.stringify(updates),
  });
  if (!r.ok) throw new Error('Error actualizando canción');
  return r.json();
}

export async function pcUploadCover(token, songId, file) {
  const form = new FormData();
  form.append('cover', file);
  const r = await fetch(`${SERVER_URL}/pc/songs/${songId}/cover`, {
    method: 'POST',
    headers: headers(token),
    body: form,
  });
  if (!r.ok) throw new Error('Error subiendo portada');
  return r.json();
}

// ─── Estado / Conectividad ───────────────────────────────────────────────────

export async function pcFetchStatus(token) {
  const r = await fetch(`${SERVER_URL}/pc/status`, { headers: headers(token) });
  if (!r.ok) return null;
  return r.json(); // { songs, playlists, users, activeListeners, status }
}

export async function pcPing(token) {
  const r = await fetch(`${SERVER_URL}/pc/ping`, { headers: headers(token) });
  if (!r.ok) return null;
  return r.json(); // { pong: timestamp }
}

// ─── Logros y estadísticas personales ────────────────────────────────────────
// El catálogo de logros y las estadísticas viven en el servidor (MySQL), no
// hay nada hardcodeado en el cliente: si se crea un logro nuevo desde el
// panel web, aparece aquí solo con recargar.

export async function pcFetchAchievements(token) {
  const r = await fetch(`${SERVER_URL}/pc/achievements`, { headers: headers(token) });
  if (!r.ok) return [];
  return r.json(); // Achievement[] con { id, icon, title, description, category, threshold, clientReported, unlocked, unlockedAt, progress }
}

// Reclama un logro "clientReported" (cosas que solo sabe el cliente, como
// una descarga offline). El servidor valida que sea reclamable; no sirve
// para desbloquear logros normales a mano.
export async function pcClaimAchievement(token, achievementId) {
  const r = await fetch(`${SERVER_URL}/pc/achievements/${achievementId}/claim`, {
    method: 'POST',
    headers: headers(token),
  });
  const data = await r.json();
  if (!r.ok || !data.ok) return null;
  return data; // { ok, alreadyUnlocked, achievement }
}

export async function pcFetchWrappedRelease(token, year = new Date().getUTCFullYear()) {
  const response = await fetch(`${SERVER_URL}/pc/wrapped/release?year=${encodeURIComponent(year)}`, {
    headers: headers(token),
    cache: 'no-store',
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'No se pudo consultar la fecha de Wrapped');
  return data;
}

export async function pcFetchWrapped(token, year = new Date().getUTCFullYear()) {
  const response = await fetch(`${SERVER_URL}/pc/wrapped/${encodeURIComponent(year)}`, {
    headers: headers(token),
    cache: 'no-store',
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'No se pudo cargar Wrapped');
  return data;
}

export async function pcShareWrapped(token, year = new Date().getUTCFullYear()) {
  const response = await fetch(`${SERVER_URL}/pc/wrapped/${encodeURIComponent(year)}/share`, {
    method: 'POST',
    headers: headers(token),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'No se pudo compartir Wrapped');
  return data;
}

export async function pcFetchWrappedVideoStatus(token, year = new Date().getUTCFullYear()) {
  const response = await fetch(`${SERVER_URL}/pc/wrapped/${encodeURIComponent(year)}/video/status`, {
    headers: headers(token),
    cache: 'no-store',
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'No se pudo consultar el progreso del vídeo');
  return data;
}

async function readWrappedVideo(response, onProgress) {
  if (!response.ok) {
    const data = await response.json();
    throw new Error(data.error || 'No se pudo descargar el vídeo de Wrapped');
  }
  const reader = response.body?.getReader();
  if (!reader) {
    const blob = await response.blob();
    onProgress(100);
    return blob;
  }
  const total = Number(response.headers.get('content-length')) || 0;
  const chunks = [];
  let received = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.byteLength;
    onProgress(total > 0 ? Math.min(100, Math.floor(received / total * 100)) : null);
  }
  onProgress(100);
  return new Blob(chunks, { type: 'video/mp4' });
}

export async function pcDownloadWrappedVideo(token, year = new Date().getUTCFullYear(), onProgress = () => {}, signal) {
  const response = await fetch(`${SERVER_URL}/pc/wrapped/${encodeURIComponent(year)}/video`, {
    headers: headers(token),
    signal,
  });
  return readWrappedVideo(response, onProgress);
}

export async function pcFetchSharedWrappedVideoStatus(shareToken) {
  const response = await fetch(`${SERVER_URL}/api/wrapped/shared/${encodeURIComponent(shareToken)}/video/status`, {
    cache: 'no-store',
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'No se pudo consultar el progreso del vídeo');
  return data;
}

export async function pcDownloadSharedWrappedVideo(shareToken, onProgress = () => {}, signal) {
  const response = await fetch(`${SERVER_URL}/api/wrapped/shared/${encodeURIComponent(shareToken)}/video`, { signal });
  return readWrappedVideo(response, onProgress);
}