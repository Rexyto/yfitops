import crypto from 'crypto';
import { getConnection } from './mysql.js';

export async function canViewPlaylist(playlist, userId) {
  if (String(playlist.userId) === String(userId) || playlist.visibility === 'public') return true;
  const connection = await getConnection();
  const [rows] = await connection.execute(
    'SELECT 1 FROM playlist_collaborators WHERE playlist_id = ? AND user_id = ?',
    [playlist.id, userId]
  );
  return rows.length > 0;
}

export async function canEditPlaylist(playlist, userId) {
  if (String(playlist.userId) === String(userId)) return true;
  const connection = await getConnection();
  const [rows] = await connection.execute(
    `SELECT 1 FROM playlist_collaborators
     WHERE playlist_id = ? AND user_id = ? AND permission = 'edit'`,
    [playlist.id, userId]
  );
  return rows.length > 0;
}

export async function setPlaylistAccess(playlistId, { visibility, shareToken } = {}) {
  const connection = await getConnection();
  const [existing] = await connection.execute(
    'SELECT visibility, share_token FROM playlist_access WHERE playlist_id = ?',
    [playlistId]
  );
  const current = existing[0] || { visibility: 'private', share_token: null };
  const nextVisibility = visibility === 'public' || visibility === 'private'
    ? visibility
    : current.visibility;
  const nextToken = shareToken === undefined ? current.share_token : shareToken;
  await connection.execute(
    `INSERT INTO playlist_access (playlist_id, visibility, share_token)
     VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE visibility = VALUES(visibility), share_token = VALUES(share_token)`,
    [playlistId, nextVisibility, nextToken]
  );
  return { visibility: nextVisibility, shareToken: nextToken };
}

export async function createPlaylistShareToken(playlistId) {
  const connection = await getConnection();
  const [rows] = await connection.execute(
    'SELECT share_token FROM playlist_access WHERE playlist_id = ?',
    [playlistId]
  );
  const token = rows[0]?.share_token || crypto.randomBytes(32).toString('hex');
  await setPlaylistAccess(playlistId, { shareToken: token });
  return token;
}

export async function findSharedPlaylist(playlists, token) {
  return playlists.find(playlist => playlist.shareToken && playlist.shareToken === token) || null;
}

export async function setPlaylistCollaborator(playlistId, username, permission) {
  if (!['view', 'edit'].includes(permission)) return false;
  const connection = await getConnection();
  const [users] = await connection.execute('SELECT id FROM users WHERE username = ?', [username]);
  if (!users[0]) return false;
  await connection.execute(
    `INSERT INTO playlist_collaborators (playlist_id, user_id, permission)
     VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE permission = VALUES(permission)`,
    [playlistId, users[0].id, permission]
  );
  return true;
}

export async function removePlaylistCollaborator(playlistId, userId) {
  const connection = await getConnection();
  await connection.execute(
    'DELETE FROM playlist_collaborators WHERE playlist_id = ? AND user_id = ?',
    [playlistId, userId]
  );
}

export async function deletePlaylistAccess(playlistId) {
  const connection = await getConnection();
  await connection.execute('DELETE FROM playlist_collaborators WHERE playlist_id = ?', [playlistId]);
  await connection.execute('DELETE FROM playlist_access WHERE playlist_id = ?', [playlistId]);
}
