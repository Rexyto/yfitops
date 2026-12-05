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
  const r = await fetch(`${SERVER_URL}/pc/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password, deviceType: 'tv', deviceName: 'Samsung TV' }),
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
  const response = await fetch(`${SERVER_URL}/pc/password/change`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username, currentPassword, newPassword, confirmPassword,
      deviceType: 'tv', deviceName: 'Samsung TV',
    }),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'No se pudo cambiar la contraseña');
  return data;
}

export async function pcReportPlaybackStart(token, durationMs, platform = 'tv') {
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
  if (!r.ok) throw new Error(data.error || 'Error actualizando playlist');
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

export async function pcUploadPlaylistCover(token, playlistId, file) {
  const form = new FormData();
  form.append('cover', file);
  const r = await fetch(`${SERVER_URL}/pc/playlists/${encodeURIComponent(playlistId)}/cover`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: form,
  });
  if (!r.ok) throw new Error('Error subiendo la portada de la playlist');
  return r.json();
}

// ─── Telemetría ──────────────────────────────────────────────────────────────

export async function pcHeartbeat(token, { songId = null, isPlaying, elapsedMs = 0 } = {}) {
  const r = await fetch(`${SERVER_URL}/pc/heartbeat`, {
    method: 'POST',
    headers: headers(token),
    body: JSON.stringify({ songId, isPlaying, elapsedMs }),
  });
  if (!r.ok) return { activeListeners: 0 };
  return r.json(); // { activeListeners: number }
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