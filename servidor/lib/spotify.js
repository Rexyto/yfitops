import crypto from 'node:crypto';
import {
  CONTACTO,
  SERVER_URL,
  SPOTIFY_CLIENT_ID,
  SPOTIFY_CLIENT_SECRET,
  SPOTIFY_ENABLED,
  SPOTIFY_REDIRECT_URI,
  SPOTIFY_TOKEN_ENCRYPTION_KEY,
} from './config.js';
import { getConnection } from './mysql.js';
import { readData } from './storage.js';

const STATE_TTL_MINUTES = 10;
const MAX_PLAYLIST_TRACKS = 5000;
const SPOTIFY_SCOPES = ['playlist-read-private', 'playlist-read-collaborative'];

const asyncRoute = handler => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);

function spotifyConfigurationError() {
  if (!SPOTIFY_ENABLED) return 'Spotify no está habilitado por el administrador. Contacta con ' + CONTACTO;
  if (!SPOTIFY_CLIENT_ID || !SPOTIFY_CLIENT_SECRET) return 'Spotify está habilitado, pero el administrador aún no ha configurado sus credenciales. Contacta con ' + CONTACTO;
  if (!/^[a-f\d]{64}$/i.test(SPOTIFY_TOKEN_ENCRYPTION_KEY)) {
    return 'Spotify está habilitado, pero falta una clave válida para proteger las cuentas. Contacta con ' + CONTACTO;
  }
  try {
    const redirect = new URL(SPOTIFY_REDIRECT_URI);
    if (redirect.protocol !== 'https:' && redirect.hostname !== 'localhost') throw new Error('HTTPS requerido');
  } catch {
    return 'La URI de redirección de Spotify no está configurada correctamente. Contacta con ' + CONTACTO;
  }
  return null;
}

function tokenEncryptionKey() {
  const error = spotifyConfigurationError();
  if (error) throw Object.assign(new Error(error), { status: 503 });
  return Buffer.from(SPOTIFY_TOKEN_ENCRYPTION_KEY, 'hex');
}

function encryptRefreshToken(refreshToken) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', tokenEncryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(refreshToken, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), ciphertext.toString('base64url')].join('.');
}

function decryptRefreshToken(encryptedToken) {
  const [version, ivValue, tagValue, ciphertextValue] = String(encryptedToken || '').split('.');
  if (version !== 'v1' || !ivValue || !tagValue || !ciphertextValue) {
    throw new Error('El token de Spotify guardado no tiene un formato válido');
  }
  const decipher = crypto.createDecipheriv('aes-256-gcm', tokenEncryptionKey(), Buffer.from(ivValue, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagValue, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertextValue, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
}

function createSpotifyError(message, status = 502) {
  return Object.assign(new Error(message), { status, publicMessage: true });
}

async function spotifyTokenRequest(body) {
  const response = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${SPOTIFY_CLIENT_ID}:${SPOTIFY_CLIENT_SECRET}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams(body),
    signal: AbortSignal.timeout(20000),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = response.status === 401
      ? 'Spotify rechazó las credenciales configuradas. Revisa Client ID y Client Secret.'
      : 'Spotify no pudo completar la autorización. Inténtalo de nuevo más tarde.';
    throw createSpotifyError(message, response.status === 401 ? 502 : 502);
  }
  return result;
}

async function spotifyApiRequest(url, accessToken) {
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(20000),
  });
  if (response.status === 401) throw createSpotifyError('La autorización de Spotify ha caducado. Vuelve a vincular la cuenta.', 401);
  if (response.status === 403) {
    const body = await response.json().catch(() => ({}));
    const providerMessage = typeof body?.error?.message === 'string'
      ? body.error.message.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 300)
      : '';
    const message = 'Spotify denegó el acceso a las playlists. Si la app está en modo de desarrollo, añade esta cuenta en Spotify Developer Dashboard → Settings → Users Management y comprueba que la cuenta propietaria tenga Premium. No hace falta hacer pública la playlist.';
    const detail = providerMessage ? ` Detalle de Spotify: ${providerMessage}` : '';
    throw createSpotifyError(`${message}${detail}`, 403);
  }
  if (!response.ok) throw createSpotifyError(`Spotify respondió con un error (${response.status}).`, 502);
  return response.json();
}

async function getAccount(userId) {
  const connection = await getConnection();
  const [rows] = await connection.execute(
    'SELECT spotify_user_id, spotify_display_name, refresh_token_encrypted FROM spotify_accounts WHERE user_id = ?',
    [userId]
  );
  return rows[0] || null;
}

async function getAccessToken(userId) {
  const account = await getAccount(userId);
  if (!account) throw createSpotifyError('Primero vincula tu cuenta de Spotify.', 409);

  const refreshToken = decryptRefreshToken(account.refresh_token_encrypted);
  const tokenData = await spotifyTokenRequest({
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
  });
  if (!tokenData.access_token) throw createSpotifyError('Spotify no devolvió un token de acceso válido.');

  if (tokenData.refresh_token) {
    const connection = await getConnection();
    await connection.execute(
      'UPDATE spotify_accounts SET refresh_token_encrypted = ? WHERE user_id = ?',
      [encryptRefreshToken(tokenData.refresh_token), userId]
    );
  }
  return tokenData.access_token;
}

function spotifyStatusMessage() {
  return spotifyConfigurationError();
}

function normalizeTrackPart(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLocaleLowerCase()
    .replace(/[^\p{Letter}\p{Number}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function trackKey(title, artist) {
  const normalizedTitle = normalizeTrackPart(title);
  const normalizedArtist = normalizeTrackPart(artist);
  return normalizedTitle && normalizedArtist ? `${normalizedTitle}\u0000${normalizedArtist}` : '';
}

function findMatchingSong(songIndex, track) {
  const title = normalizeTrackPart(track?.name);
  if (!title) return null;
  for (const artist of track.artists || []) {
    const match = songIndex.get(trackKey(title, artist.name));
    if (match) return match;
  }
  return null;
}

async function fetchAllSpotifyPages(firstUrl, accessToken, maximumItems = Infinity) {
  const items = [];
  let url = firstUrl;
  while (url && items.length < maximumItems) {
    const parsedUrl = new URL(url);
    if (parsedUrl.origin !== 'https://api.spotify.com') throw createSpotifyError('Spotify devolvió una URL de paginación no válida.');
    const page = await spotifyApiRequest(parsedUrl, accessToken);
    const pageItems = Array.isArray(page.items) ? page.items : [];
    items.push(...pageItems.slice(0, maximumItems - items.length));
    url = page.next || null;
  }
  return items;
}

async function createOrUpdateImportedPlaylist({ userId, spotifyPlaylist, songIds }) {
  const pool = await getConnection();
  const connection = await pool.getConnection();
  const spotifyName = String(spotifyPlaylist.name || 'Playlist importada').slice(0, 255);
  try {
    await connection.beginTransaction();
    const [imports] = await connection.execute(
      `SELECT yfitops_playlist_id FROM spotify_playlist_imports
       WHERE user_id = ? AND spotify_playlist_id = ? FOR UPDATE`,
      [userId, spotifyPlaylist.id]
    );
    if (imports[0]) {
      const [existingPlaylists] = await connection.execute(
        'SELECT id FROM playlists WHERE id = ? AND user_id = ? LIMIT 1 FOR UPDATE',
        [imports[0].yfitops_playlist_id, userId]
      );
      if (existingPlaylists[0]) {
        await connection.execute(
          'UPDATE playlists SET songs = ? WHERE id = ? AND user_id = ?',
          [JSON.stringify(songIds), imports[0].yfitops_playlist_id, userId]
        );
        await connection.execute(
          `UPDATE spotify_playlist_imports SET spotify_playlist_name = ?, imported_at = CURRENT_TIMESTAMP
           WHERE user_id = ? AND spotify_playlist_id = ?`,
          [spotifyName, userId, spotifyPlaylist.id]
        );
        await connection.commit();
        return { playlistId: imports[0].yfitops_playlist_id, created: false };
      }
      await connection.execute(
        'DELETE FROM spotify_playlist_imports WHERE user_id = ? AND spotify_playlist_id = ?',
        [userId, spotifyPlaylist.id]
      );
    }

    const playlistId = crypto.randomUUID();
    const playlistName = `Spotify · ${spotifyName.slice(0, 230)}`;
    await connection.execute(
      `INSERT INTO playlists (id, name, songs, cover_color, cover_url, user_id, created_at)
       VALUES (?, ?, ?, '#1DB954', ?, ?, CURRENT_TIMESTAMP)`,
      [playlistId, playlistName, JSON.stringify(songIds), spotifyPlaylist.images?.[0]?.url || null, userId]
    );
    await connection.execute(
      'INSERT INTO playlist_access (playlist_id, visibility) VALUES (?, ?)',
      [playlistId, 'private']
    );
    await connection.execute(
      `INSERT INTO spotify_playlist_imports (user_id, spotify_playlist_id, spotify_playlist_name, yfitops_playlist_id)
       VALUES (?, ?, ?, ?)`,
      [userId, spotifyPlaylist.id, spotifyName, playlistId]
    );
    await connection.commit();
    return { playlistId, created: true };
  } catch (error) {
    await connection.rollback().catch(rollbackError => {
      console.error('[SPOTIFY] No se pudo revertir la importación:', rollbackError.message);
    });
    throw error;
  } finally {
    connection.release();
  }
}

function redirectFromCallback(res, result) {
  const destination = new URL('/spotify', SERVER_URL);
  destination.searchParams.set('spotify', result);
  res.redirect(303, destination.toString());
}

export function registerSpotifyCallback(app) {
  app.get('/api/spotify/callback', asyncRoute(async (req, res) => {
    const { state, code, error: authorizationError } = req.query;
    if (!SPOTIFY_ENABLED) return redirectFromCallback(res, 'disabled');
    if (authorizationError || typeof state !== 'string' || typeof code !== 'string') {
      return redirectFromCallback(res, 'denied');
    }

    const stateHash = crypto.createHash('sha256').update(state).digest('hex');
    const pool = await getConnection();
    const [states] = await pool.execute(
      'SELECT user_id, code_verifier FROM spotify_oauth_states WHERE state_hash = ? AND expires_at > CURRENT_TIMESTAMP LIMIT 1',
      [stateHash]
    );
    await pool.execute('DELETE FROM spotify_oauth_states WHERE state_hash = ?', [stateHash]);
    if (!states[0]) return redirectFromCallback(res, 'expired');

    try {
      const tokenData = await spotifyTokenRequest({
        grant_type: 'authorization_code',
        code,
        redirect_uri: SPOTIFY_REDIRECT_URI,
        code_verifier: states[0].code_verifier,
      });
      if (!tokenData.refresh_token) throw createSpotifyError('Spotify no devolvió permiso de conexión duradera.');
      await pool.execute(
        `INSERT INTO spotify_accounts (user_id, spotify_user_id, spotify_display_name, refresh_token_encrypted, scopes)
         VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE spotify_user_id = VALUES(spotify_user_id),
           spotify_display_name = VALUES(spotify_display_name),
           refresh_token_encrypted = VALUES(refresh_token_encrypted),
           scopes = VALUES(scopes)`,
        [
          states[0].user_id,
          null,
          '',
          encryptRefreshToken(tokenData.refresh_token),
          String(tokenData.scope || SPOTIFY_SCOPES.join(' ')).slice(0, 500),
        ]
      );
      redirectFromCallback(res, 'connected');
    } catch (error) {
      console.error('[SPOTIFY] Falló el callback OAuth:', error.message);
      redirectFromCallback(res, 'error');
    }
  }));
}

export function registerSpotifyRoutes(app, prefix, middleware, getUser) {
  app.get(`${prefix}/spotify/status`, middleware, asyncRoute(async (req, res) => {
    const user = getUser(req);
    const error = spotifyStatusMessage();
    const account = !error ? await getAccount(user.id) : null;
    res.set('Cache-Control', 'no-store');
    res.json({
      enabled: SPOTIFY_ENABLED,
      configured: !error,
      connected: Boolean(account),
      spotifyDisplayName: account?.spotify_display_name || null,
      contactEmail: CONTACTO,
      message: error,
    });
  }));

  app.post(`${prefix}/spotify/connect`, middleware, asyncRoute(async (req, res) => {
    const error = spotifyConfigurationError();
    if (error) return res.status(503).json({ error });

    const user = getUser(req);
    const state = crypto.randomBytes(32).toString('base64url');
    const stateHash = crypto.createHash('sha256').update(state).digest('hex');
    const codeVerifier = crypto.randomBytes(32).toString('base64url');
    const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
    const pool = await getConnection();
    await pool.execute('DELETE FROM spotify_oauth_states WHERE expires_at <= CURRENT_TIMESTAMP');
    await pool.execute(
      `INSERT INTO spotify_oauth_states (state_hash, user_id, code_verifier, expires_at)
       VALUES (?, ?, ?, ?)`,
      [stateHash, user.id, codeVerifier, new Date(Date.now() + STATE_TTL_MINUTES * 60 * 1000)]
    );

    const authorizationUrl = new URL('https://accounts.spotify.com/authorize');
    authorizationUrl.search = new URLSearchParams({
      client_id: SPOTIFY_CLIENT_ID,
      response_type: 'code',
      redirect_uri: SPOTIFY_REDIRECT_URI,
      state,
      code_challenge_method: 'S256',
      code_challenge: codeChallenge,
      scope: SPOTIFY_SCOPES.join(' '),
    }).toString();
    res.set('Cache-Control', 'no-store');
    res.json({ authorizationUrl: authorizationUrl.toString() });
  }));

  app.get(`${prefix}/spotify/playlists`, middleware, asyncRoute(async (req, res) => {
    if (spotifyConfigurationError()) return res.status(503).json({ error: spotifyConfigurationError() });
    const accessToken = await getAccessToken(getUser(req).id);
    const playlists = await fetchAllSpotifyPages(
      'https://api.spotify.com/v1/me/playlists?limit=50',
      accessToken
    );
    res.set('Cache-Control', 'no-store');
    res.json(playlists.map(playlist => ({
      id: playlist.id,
      name: playlist.name,
      imageUrl: playlist.images?.[0]?.url || null,
      trackCount: Number(playlist.tracks?.total) || 0,
      owner: playlist.owner?.display_name || playlist.owner?.id || '',
      collaborative: Boolean(playlist.collaborative),
    })));
  }));

  app.post(`${prefix}/spotify/import`, middleware, asyncRoute(async (req, res) => {
    if (spotifyConfigurationError()) return res.status(503).json({ error: spotifyConfigurationError() });
    const playlistId = typeof req.body?.playlistId === 'string' ? req.body.playlistId : '';
    if (!/^[A-Za-z0-9]{1,128}$/.test(playlistId)) {
      return res.status(400).json({ error: 'Identificador de playlist Spotify no válido.' });
    }

    const userId = getUser(req).id;
    const accessToken = await getAccessToken(userId);
    const spotifyPlaylist = await spotifyApiRequest(
      `https://api.spotify.com/v1/playlists/${encodeURIComponent(playlistId)}?fields=id,name,images,tracks(total)`,
      accessToken
    );
    const playlistItems = await fetchAllSpotifyPages(
      `https://api.spotify.com/v1/playlists/${encodeURIComponent(playlistId)}/tracks?limit=100&fields=items(track(id,name,artists(name),is_local)),next`,
      accessToken,
      MAX_PLAYLIST_TRACKS
    );

    const { songs: catalog } = await readData({ throwOnError: true });
    const songIndex = new Map();
    for (const song of catalog) {
      const key = trackKey(song.title, song.artist);
      if (key && !songIndex.has(key)) songIndex.set(key, song);
    }

    const matchedSongIds = [];
    const missingSongs = [];
    for (const item of playlistItems) {
      const track = item?.track;
      if (!track || track.is_local) {
        missingSongs.push({
          title: track?.name || 'Canción local o no disponible',
          artist: (track?.artists || []).map(artist => artist.name).filter(Boolean).join(', '),
        });
        continue;
      }
      const matchedSong = findMatchingSong(songIndex, track);
      if (matchedSong) matchedSongIds.push(matchedSong.id);
      else missingSongs.push({
        title: track.name || 'Canción sin título',
        artist: (track.artists || []).map(artist => artist.name).filter(Boolean).join(', '),
      });
    }

    const imported = await createOrUpdateImportedPlaylist({
      userId,
      spotifyPlaylist,
      songIds: matchedSongIds,
    });
    res.status(imported.created ? 201 : 200).json({
      playlistId: imported.playlistId,
      playlistName: spotifyPlaylist.name,
      importedSongs: matchedSongIds.length,
      totalTracks: playlistItems.length,
      truncated: playlistItems.length >= MAX_PLAYLIST_TRACKS,
      missingSongs,
      contactEmail: CONTACTO,
      created: imported.created,
    });
  }));

  app.delete(`${prefix}/spotify/disconnect`, middleware, asyncRoute(async (req, res) => {
    const pool = await getConnection();
    const user = getUser(req);
    await pool.execute('DELETE FROM spotify_accounts WHERE user_id = ?', [user.id]);
    await pool.execute('DELETE FROM spotify_oauth_states WHERE user_id = ?', [user.id]);
    res.json({ success: true });
  }));
}
