import crypto from 'crypto';
import { getConnection } from './mysql.js';
import { readData, readDataPl } from './storage.js';

const RULE_TYPES = new Set(['favorites', 'recentlyPlayed', 'mostPlayed', 'notPlayedRecently']);
const SORT_FIELDS = new Set(['title', 'artist', 'addedAt', 'recentlyPlayed', 'playCount']);

function boundedInteger(value, minimum, maximum, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= minimum && parsed <= maximum ? parsed : null;
}

export function normalizeSmartRules(rules) {
  if (!Array.isArray(rules) || rules.length < 1 || rules.length > 4) return null;
  const normalized = [];
  for (const rule of rules) {
    if (!rule || !RULE_TYPES.has(rule.type)) return null;
    if (rule.type === 'favorites') {
      normalized.push({ type: rule.type });
      continue;
    }
    if (rule.type === 'mostPlayed') {
      const minPlays = boundedInteger(rule.minPlays, 1, 1000000, 1);
      if (minPlays === null) return null;
      normalized.push({ type: rule.type, minPlays });
      continue;
    }
    const days = boundedInteger(rule.days, 1, 3650, rule.type === 'recentlyPlayed' ? 30 : 90);
    if (days === null) return null;
    normalized.push({
      type: rule.type,
      days,
    });
  }
  return normalized;
}

export function matchesSmartPlaylistRules(songId, rules, favorites, plays, now = Date.now()) {
  const id = String(songId);
  return rules.every(rule => {
    const play = plays.get(id);
    if (rule.type === 'favorites') return favorites.has(id);
    if (rule.type === 'mostPlayed') return (play?.count || 0) >= rule.minPlays;
    const cutoff = now - rule.days * 24 * 60 * 60 * 1000;
    if (rule.type === 'recentlyPlayed') return !!play && play.lastPlayed >= cutoff;
    return !play || play.lastPlayed < cutoff;
  });
}

function normalizeDefinition(row) {
  return {
    id: row.id,
    name: row.name,
    rules: typeof row.rules === 'string' ? JSON.parse(row.rules) : row.rules,
    sortBy: row.sort_by,
    sortDirection: row.sort_direction,
    resultLimit: row.result_limit,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function normalizeTimestamp(value) {
  if (!value) return 0;
  const timestamp = new Date(value).getTime();
  return Number.isFinite(timestamp) ? timestamp : 0;
}

function parseArray(value) {
  if (Array.isArray(value)) return value;
  if (typeof value !== 'string') return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function listSmartPlaylists(userId) {
  const connection = await getConnection();
  const [rows] = await connection.execute(
    'SELECT * FROM smart_playlists WHERE user_id = ? ORDER BY created_at DESC',
    [userId]
  );
  return rows.map(normalizeDefinition);
}

export async function saveSmartPlaylist(userId, input, id = crypto.randomUUID()) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const rules = normalizeSmartRules(input.rules);
  const sortBy = input.sortBy === undefined ? 'title' : input.sortBy;
  const sortDirection = input.sortDirection === undefined ? 'asc' : input.sortDirection;
  const resultLimit = boundedInteger(input.resultLimit, 1, 500, 100);
  if (!name || name.length > 100 || !rules || !SORT_FIELDS.has(sortBy) ||
      !['asc', 'desc'].includes(sortDirection) || resultLimit === null) return null;

  const connection = await getConnection();
  if (input.id) {
    const [existing] = await connection.execute(
      'SELECT id FROM smart_playlists WHERE id = ? AND user_id = ?',
      [id, userId]
    );
    if (!existing.length) return null;
    await connection.execute(
      `UPDATE smart_playlists
       SET name = ?, rules = ?, sort_by = ?, sort_direction = ?, result_limit = ?
       WHERE id = ? AND user_id = ?`,
      [name, JSON.stringify(rules), sortBy, sortDirection, resultLimit, id, userId]
    );
  } else {
    await connection.execute(
      `INSERT INTO smart_playlists
       (id, user_id, name, rules, sort_by, sort_direction, result_limit)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [id, userId, name, JSON.stringify(rules), sortBy, sortDirection, resultLimit]
    );
  }
  const [rows] = await connection.execute(
    'SELECT * FROM smart_playlists WHERE id = ? AND user_id = ?',
    [id, userId]
  );
  return normalizeDefinition(rows[0]);
}

export async function updateSmartPlaylist(userId, id, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false;
  const connection = await getConnection();
  const [rows] = await connection.execute(
    'SELECT * FROM smart_playlists WHERE id = ? AND user_id = ?',
    [id, userId]
  );
  if (!rows[0]) return null;
  const current = normalizeDefinition(rows[0]);
  const updated = await saveSmartPlaylist(userId, {
    name: input.name ?? current.name,
    rules: input.rules ?? current.rules,
    sortBy: input.sortBy ?? current.sortBy,
    sortDirection: input.sortDirection ?? current.sortDirection,
    resultLimit: input.resultLimit ?? current.resultLimit,
    id,
  }, id);
  return updated || false;
}

export async function deleteSmartPlaylist(userId, id) {
  const connection = await getConnection();
  const [result] = await connection.execute(
    'DELETE FROM smart_playlists WHERE id = ? AND user_id = ?',
    [id, userId]
  );
  return result.affectedRows > 0;
}

export async function getSmartPlaylistSongs(userId, id) {
  const connection = await getConnection();
  const [[playlistRows], [userRows], [playRows]] = await Promise.all([
    connection.execute('SELECT * FROM smart_playlists WHERE id = ? AND user_id = ?', [id, userId]),
    connection.execute('SELECT favorites FROM users WHERE id = ?', [userId]),
    connection.execute(
      'SELECT song_id, play_count, last_played_at FROM user_song_plays WHERE user_id = ?',
      [userId]
    ),
  ]);
  if (!playlistRows[0]) return null;

  const playlist = normalizeDefinition(playlistRows[0]);
  const data = await readData({ throwOnError: true });
  const folderData = await readDataPl({ throwOnError: true });
  const catalog = new Map();
  for (const song of data.songs || []) catalog.set(String(song.id), song);
  for (const folder of folderData.playlists || []) {
    for (const song of folder.songs || []) {
      if (!catalog.has(String(song.id))) catalog.set(String(song.id), song);
    }
  }
  const favoriteIds = new Set(parseArray(userRows[0]?.favorites).map(String));
  const plays = new Map(playRows.map(row => [String(row.song_id), {
    count: Number(row.play_count) || 0,
    lastPlayed: normalizeTimestamp(row.last_played_at),
  }]));
  const now = Date.now();

  let songs = [...catalog.values()].filter(song =>
    matchesSmartPlaylistRules(song.id, playlist.rules, favoriteIds, plays, now)
  );

  const direction = playlist.sortDirection === 'desc' ? -1 : 1;
  songs.sort((left, right) => {
    const leftPlay = plays.get(String(left.id));
    const rightPlay = plays.get(String(right.id));
    let comparison = 0;
    if (playlist.sortBy === 'playCount') comparison = (leftPlay?.count || 0) - (rightPlay?.count || 0);
    else if (playlist.sortBy === 'recentlyPlayed') comparison = (leftPlay?.lastPlayed || 0) - (rightPlay?.lastPlayed || 0);
    else if (playlist.sortBy === 'addedAt') comparison = normalizeTimestamp(left.uploadDate) - normalizeTimestamp(right.uploadDate);
    else comparison = String(left[playlist.sortBy] || '').localeCompare(String(right[playlist.sortBy] || ''), undefined, { sensitivity: 'base' });
    return comparison * direction || String(left.id).localeCompare(String(right.id));
  });
  songs = songs.slice(0, playlist.resultLimit);

  return {
    ...playlist,
    songs: songs.map(song => song.id),
    tracks: songs,
    refreshedAt: new Date().toISOString(),
  };
}

export function registerSmartPlaylistRoutes(app, prefix, authMiddleware, userFromRequest) {
  const base = `${prefix}/smart-playlists`;
  app.get(base, authMiddleware, async (req, res) => {
    res.json(await listSmartPlaylists(userFromRequest(req).id));
  });
  app.post(base, authMiddleware, async (req, res) => {
    const playlist = await saveSmartPlaylist(userFromRequest(req).id, req.body);
    if (!playlist) return res.status(400).json({ error: 'Reglas o nombre de playlist no válidos' });
    res.status(201).json(playlist);
  });
  app.put(`${base}/:id`, authMiddleware, async (req, res) => {
    const playlist = await updateSmartPlaylist(userFromRequest(req).id, req.params.id, req.body);
    if (playlist === false) return res.status(400).json({ error: 'Reglas o nombre de playlist no válidos' });
    if (!playlist) return res.status(404).json({ error: 'Playlist inteligente no encontrada' });
    res.json(playlist);
  });
  app.delete(`${base}/:id`, authMiddleware, async (req, res) => {
    const deleted = await deleteSmartPlaylist(userFromRequest(req).id, req.params.id);
    if (!deleted) return res.status(404).json({ error: 'Playlist inteligente no encontrada' });
    res.json({ success: true });
  });
  app.get(`${base}/:id/songs`, authMiddleware, async (req, res) => {
    const playlist = await getSmartPlaylistSongs(userFromRequest(req).id, req.params.id);
    if (!playlist) return res.status(404).json({ error: 'Playlist inteligente no encontrada' });
    res.json(playlist);
  });
}
