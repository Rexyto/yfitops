import crypto from 'node:crypto';
import path from 'node:path';
import { getConnection } from './mysql.js';
import { PUBLIC_WEB_URL } from './config.js';

function parseSnapshot(value) {
  let snapshot = typeof value === 'string' ? JSON.parse(value) : value;
  if (snapshot && typeof snapshot === 'object') {
    snapshot = { ...snapshot, username: displayUsername(snapshot.username) };
  }
  return snapshot;
}

function displayUsername(username) {
  const value = String(username ?? '').trim();
  if (!value) return '';
  const chars = Array.from(value);
  if (!/[\p{L}\p{N}]/u.test(chars[0])) return value;
  chars[0] = chars[0].toLocaleUpperCase();
  return chars.join('');
}

function getWrappedExpiry(year, releaseAt, availabilityDays) {
  const releaseTime = releaseAt ? Date.parse(releaseAt) : null;
  const yearEnd = Date.UTC(year + 1, 0, 1);
  return Math.min(
    releaseTime === null ? yearEnd : releaseTime + availabilityDays * 86400000,
    yearEnd,
  );
}

export function hasWrappedActivity(snapshot) {
  return Number(snapshot?.totalListeningSeconds) > 0
    || Number(snapshot?.totalSongsPlayed) > 0
    || (Array.isArray(snapshot?.songRanking) && snapshot.songRanking.some(song => Number(song.playCount) > 0));
}

function buildGenreRanking(songRows) {
  const totals = new Map();
  for (const row of songRows) {
    const plays = Number(row.play_count) || 0;
    const names = new Set(String(row.song_genre || '').split(/[,;|]/).map(name => name.trim()).filter(Boolean));
    for (const name of names) {
      const key = name.toLocaleLowerCase();
      const current = totals.get(key) || { name, playCount: 0, songId: null, filename: null, url: null, coverUrl: null };
      current.playCount += plays;
      if (!current.songId) {
        current.songId = row.song_id;
        current.filename = row.filename || null;
        current.url = row.url || null;
        current.coverUrl = row.cover_url || null;
      }
      totals.set(key, current);
    }
  }
  return [...totals.values()].sort((a, b) =>
    b.playCount - a.playCount || a.name.localeCompare(b.name)
  );
}

export async function buildWrappedSnapshot(connection, userId, year) {
  const [[userRows], [statsRows], [songRows]] = await Promise.all([
    connection.execute('SELECT username FROM users WHERE id = ? LIMIT 1', [userId]),
    connection.execute(
      `SELECT total_listening_seconds, total_songs_played, estimated_baseline
       FROM user_yearly_listening_stats WHERE user_id = ? AND year = ?`,
      [userId, year]
    ),
    connection.execute(
      `SELECT yearly.song_id, yearly.song_title, yearly.song_artist, yearly.song_genre,
              yearly.play_count, yearly.estimated_baseline, songs.cover_url, songs.filename, songs.url
       FROM user_yearly_song_plays AS yearly
       LEFT JOIN songs ON songs.id = yearly.song_id
       WHERE yearly.user_id = ? AND yearly.year = ?
       ORDER BY yearly.play_count DESC, yearly.last_played_at DESC, yearly.song_title ASC, yearly.song_id ASC`,
      [userId, year]
    ),
  ]);
  if (!userRows[0]) return null;

  const listeningSeconds = Number(statsRows[0]?.total_listening_seconds) || 0;
  const songRanking = songRows.map(row => ({
    id: row.song_id,
    title: row.song_title,
    artist: row.song_artist,
    genre: row.song_genre,
    coverUrl: row.cover_url || null,
    filename: row.filename || null,
    url: row.url || null,
    playCount: Number(row.play_count) || 0,
  }));
  const totalSongsPlayed = Number(statsRows[0]?.total_songs_played) || 0;

  return {
    year,
    username: displayUsername(userRows[0].username),
    estimated: Boolean(statsRows[0]?.estimated_baseline || songRows.some(row => row.estimated_baseline)),
    totalListeningSeconds: listeningSeconds,
    totalMinutes: Math.round(listeningSeconds / 60),
    daysRounded: Math.round(listeningSeconds / 86400),
    totalSongsPlayed,
    songRanking,
    genres: buildGenreRanking(songRows),
    mostPlayedSong: songRanking[0] || null,
  };
}

export async function getWrappedForUser(userId, year) {
  const connection = await getConnection();
  const currentYear = new Date().getUTCFullYear();
  if (year < currentYear) {
    const [savedRows] = await connection.execute(
      'SELECT snapshot_json FROM wrapped_recaps WHERE user_id = ? AND year = ?',
      [userId, year]
    );
    if (savedRows[0]) return parseSnapshot(savedRows[0].snapshot_json);
  }
  return buildWrappedSnapshot(connection, userId, year);
}

export async function getPrecompiledWrapped(userId, year) {
  const pool = await getConnection();
  const [rows] = await pool.execute(
    `SELECT snapshot_json, video_filename,
            DATE_FORMAT(expires_at, '%Y-%m-%dT%H:%i:%s.000Z') AS expiresAt
     FROM wrapped_precompilations
     WHERE user_id = ? AND year = ? AND expires_at > UTC_TIMESTAMP()
     LIMIT 1`,
    [userId, year]
  );
  if (!rows[0]) return null;
  return {
    snapshot: parseSnapshot(rows[0].snapshot_json),
    videoFilename: rows[0].video_filename,
    expiresAt: rows[0].expiresAt,
  };
}

export async function getPublishedWrappedForUser(userId, year) {
  const schedule = await getWrappedReleaseSchedule(year);
  if (!schedule.available) return null;
  const precompiled = await getPrecompiledWrapped(userId, year);
  if (precompiled?.expiresAt === schedule.expiresAt) return precompiled.snapshot;
  return getWrappedForUser(userId, year);
}

export async function saveWrappedPrecompilation(userId, year, snapshot, videoFilename, expiresAt) {
  if (path.basename(videoFilename) !== videoFilename || !videoFilename.endsWith('.mp4')) {
    throw new Error('El nombre del archivo precompilado no es válido');
  }
  const expiryDate = new Date(expiresAt);
  if (!Number.isFinite(expiryDate.getTime())) throw new Error('La caducidad de Wrapped no es válida');
  const publicSnapshot = { ...snapshot };
  delete publicSnapshot.allSongs;
  const mysqlExpiry = expiryDate.toISOString().slice(0, 19).replace('T', ' ');
  const pool = await getConnection();
  const [existingRows] = await pool.execute(
    'SELECT video_filename FROM wrapped_precompilations WHERE user_id = ? AND year = ? LIMIT 1',
    [userId, year]
  );
  await pool.execute(
    `INSERT INTO wrapped_precompilations
      (user_id, year, snapshot_json, video_filename, expires_at)
     VALUES (?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       snapshot_json = VALUES(snapshot_json),
       video_filename = VALUES(video_filename),
       expires_at = VALUES(expires_at),
       updated_at = CURRENT_TIMESTAMP`,
    [userId, year, JSON.stringify(publicSnapshot), videoFilename, mysqlExpiry]
  );
  return existingRows[0]?.video_filename || null;
}

export async function deleteWrappedPrecompilations(year, keepUserIds = null) {
  const pool = await getConnection();
  const [rows] = await pool.execute(
    'SELECT user_id, video_filename FROM wrapped_precompilations WHERE year = ?',
    [year]
  );
  const keep = keepUserIds ? new Set(keepUserIds.map(String)) : null;
  const removed = rows.filter(row => !keep || !keep.has(String(row.user_id)));
  for (const row of removed) {
    await pool.execute(
      'DELETE FROM wrapped_precompilations WHERE user_id = ? AND year = ?',
      [row.user_id, year]
    );
  }
  return removed;
}

export async function getWrappedVideoSnapshot(userId, year) {
  const snapshot = await getWrappedForUser(userId, year);
  if (!snapshot) return null;

  return addAudioCatalog(snapshot);
}

export async function getWrappedVideoSnapshotFromSummary(snapshot) {
  if (!snapshot) return null;
  return addAudioCatalog(snapshot);
}

export async function getSharedWrappedVideoSnapshot(shareToken) {
  const snapshot = await getSharedWrapped(shareToken);
  if (!snapshot) return null;

  return addAudioCatalog(snapshot);
}

async function addAudioCatalog(snapshot) {
  const connection = await getConnection();
  const [songs] = await connection.execute(
    'SELECT id, title, artist, genre, filename, url FROM songs ORDER BY title, id'
  );
  return {
    ...snapshot,
    allSongs: songs.map(song => ({
      id: song.id,
      title: song.title,
      artist: song.artist,
      genre: song.genre,
      filename: song.filename,
      url: song.url,
    })),
  };
}

export async function publishWrappedForUser(userId, year, { finalize = false } = {}) {
  const savedSchedule = await getWrappedReleaseSchedule(year);
  if (savedSchedule.cancelled) return null;
  const releaseSchedule = finalize ? null : savedSchedule;
  const pool = await getConnection();
  const connection = await pool.getConnection();
  const currentYear = new Date().getUTCFullYear();
  let transactionStarted = false;
  try {
    await connection.beginTransaction();
    transactionStarted = true;
    const [existingRows] = await connection.execute(
      `SELECT share_token, snapshot_json
       FROM wrapped_recaps WHERE user_id = ? AND year = ? FOR UPDATE`,
      [userId, year]
    );
    const existing = existingRows[0];
    let snapshot;
    if (year < currentYear && existing?.snapshot_json && !finalize) {
      snapshot = parseSnapshot(existing.snapshot_json);
    } else {
      let precompiledSnapshot = null;
      if (releaseSchedule?.available) {
        const [precompiledRows] = await connection.execute(
          `SELECT snapshot_json, DATE_FORMAT(expires_at, '%Y-%m-%dT%H:%i:%s.000Z') AS expiresAt
           FROM wrapped_precompilations
           WHERE user_id = ? AND year = ? AND expires_at > UTC_TIMESTAMP()
           LIMIT 1`,
          [userId, year]
        );
        if (precompiledRows[0]?.expiresAt === releaseSchedule.expiresAt) {
          precompiledSnapshot = parseSnapshot(precompiledRows[0].snapshot_json);
        }
      }
      snapshot = precompiledSnapshot || await buildWrappedSnapshot(connection, userId, year);
    }
    if (!snapshot || !hasWrappedActivity(snapshot)) {
      await connection.rollback();
      transactionStarted = false;
      return null;
    }

    const shareToken = existing?.share_token || crypto.randomBytes(32).toString('base64url');
    await connection.execute(
      `INSERT INTO wrapped_recaps (user_id, year, share_token, snapshot_json, published_at)
       VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
       ON DUPLICATE KEY UPDATE
         share_token = VALUES(share_token),
         snapshot_json = VALUES(snapshot_json),
         published_at = CURRENT_TIMESTAMP`,
      [userId, year, shareToken, JSON.stringify(snapshot)]
    );
    await connection.commit();
    transactionStarted = false;
    return {
      ...snapshot,
      shareUrl: `${PUBLIC_WEB_URL}/share/wrapped/${shareToken}`,
      posterUrl: `${PUBLIC_WEB_URL}/api/wrapped/shared/${shareToken}/poster.svg`,
    };
  } catch (error) {
    if (transactionStarted) await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function getSharedWrapped(shareToken) {
  const pool = await getConnection();
  const [rows] = await pool.execute(
    `SELECT recap.snapshot_json, recap.year,
            DATE_FORMAT(schedule.release_at_utc, '%Y-%m-%dT%H:%i:%s.000Z') AS releaseAt,
           schedule.availability_days, schedule.is_cancelled AS isCancelled
     FROM wrapped_recaps AS recap
     LEFT JOIN wrapped_release_schedule AS schedule ON schedule.year = recap.year
     WHERE recap.share_token = ? LIMIT 1`,
    [shareToken]
  );
  if (!rows[0]) return null;
  if (Number(rows[0].isCancelled) === 1) return null;
  const releaseTime = rows[0].releaseAt ? Date.parse(rows[0].releaseAt) : null;
  const expiresAt = getWrappedExpiry(
    Number(rows[0].year),
    rows[0].releaseAt,
    Number(rows[0].availability_days) || 365,
  );
  const released = releaseTime !== null
    ? releaseTime <= Date.now()
    : Number(rows[0].year) < new Date().getUTCFullYear();
  return released && Date.now() < expiresAt ? parseSnapshot(rows[0].snapshot_json) : null;
}

export async function getWrappedReleaseSchedule(year = new Date().getUTCFullYear()) {
  const pool = await getConnection();
  const [rows] = await pool.execute(
    `SELECT DATE_FORMAT(release_at_utc, '%Y-%m-%dT%H:%i:%s.000Z') AS releaseAt,
            availability_days AS availabilityDays, is_cancelled AS cancelled
     FROM wrapped_release_schedule WHERE year = ? LIMIT 1`,
    [year]
  );
  const releaseAt = rows[0]?.releaseAt || null;
  const availabilityDays = Number(rows[0]?.availabilityDays) || 365;
  const cancelled = Number(rows[0]?.cancelled) === 1;
  const expiresAt = new Date(getWrappedExpiry(year, releaseAt, availabilityDays)).toISOString();
  const releaseTime = releaseAt ? Date.parse(releaseAt) : null;
  const released = !cancelled && (releaseTime !== null
    ? releaseTime <= Date.now()
    : year < new Date().getUTCFullYear());
  const expired = !cancelled && Date.now() >= Date.parse(expiresAt);
  return {
    year,
    releaseAt,
    availabilityDays,
    expiresAt,
    cancelled,
    released,
    expired,
    available: !cancelled && released && !expired,
  };
}

export async function getUpcomingWrappedReleases() {
  const pool = await getConnection();
  const [rows] = await pool.execute(
    `SELECT year, DATE_FORMAT(release_at_utc, '%Y-%m-%dT%H:%i:%s.000Z') AS releaseAt
     FROM wrapped_release_schedule
     WHERE is_cancelled = 0
       AND release_at_utc > UTC_TIMESTAMP()
       AND release_at_utc <= DATE_ADD(UTC_TIMESTAMP(), INTERVAL 3 HOUR)
     ORDER BY release_at_utc ASC`
  );
  return rows.map(row => ({ year: Number(row.year), releaseAt: row.releaseAt }));
}

export async function setWrappedReleaseSchedule(year, releaseAt, availabilityDays, updatedBy) {
  const releaseDate = new Date(releaseAt);
  if (!Number.isFinite(releaseDate.getTime())) throw new Error('Fecha de lanzamiento no válida');
  if (releaseDate.getUTCFullYear() !== year) throw new Error('La fecha debe pertenecer al año de Wrapped seleccionado');
  if (!Number.isInteger(availabilityDays) || availabilityDays < 5) {
    throw new Error('Wrapped debe estar disponible durante al menos 5 días');
  }
  const maxDays = Math.floor((Date.UTC(year + 1, 0, 1) - releaseDate.getTime()) / 86400000);
  if (availabilityDays > maxDays) {
    throw new Error(`La disponibilidad máxima para esta fecha es de ${Math.max(0, maxDays)} días`);
  }
  const mysqlDate = releaseDate.toISOString().slice(0, 19).replace('T', ' ');
  const pool = await getConnection();
  await pool.execute(
    `INSERT INTO wrapped_release_schedule (year, release_at_utc, availability_days, updated_by, is_cancelled)
     VALUES (?, ?, ?, ?, 0)
     ON DUPLICATE KEY UPDATE
       release_at_utc = VALUES(release_at_utc),
       availability_days = VALUES(availability_days),
       updated_by = VALUES(updated_by),
       is_cancelled = 0,
       updated_at = CURRENT_TIMESTAMP`,
    [year, mysqlDate, availabilityDays, updatedBy]
  );
  return getWrappedReleaseSchedule(year);
}

export async function cancelWrappedReleaseSchedule(year) {
  const pool = await getConnection();
  await pool.execute(
    'UPDATE wrapped_release_schedule SET is_cancelled = 1 WHERE year = ?',
    [year]
  );
  return getWrappedReleaseSchedule(year);
}

export function createWrappedPosterSvg(snapshot) {
  const escapeXml = value => String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&apos;',
  })[character]);
  const shorten = (value, length) => Array.from(String(value ?? '')).slice(0, length).join('');
  const number = value => (Number(value) || 0).toLocaleString('es-ES');
  const topSong = snapshot.mostPlayedSong;
  const genres = (snapshot.genres || []).slice(0, 3);
  const songs = (snapshot.songRanking || []).slice(0, 5);
  const songLines = songs.map((song, index) => {
    const y = 1315 + index * 74;
    return `<text x="88" y="${y}" fill="#f3f5f4" font-size="31" font-weight="700">${index + 1}. ${escapeXml(shorten(song.title, 28))}</text><text x="988" y="${y}" text-anchor="end" fill="#b4bbc6" font-size="27">${number(song.playCount)} reproducciones</text>`;
  }).join('');
  const genreLines = genres.map((genre, index) => {
    const y = 1020 + index * 70;
    return `<text x="88" y="${y}" fill="#d5c7ff" font-size="29" font-weight="650">${escapeXml(shorten(genre.name, 32))}</text><text x="988" y="${y}" text-anchor="end" fill="#b4bbc6" font-size="26">${number(genre.playCount)} reproducciones</text>`;
  }).join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920">
  <defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#08110c"/><stop offset="1" stop-color="#17102a"/></linearGradient><linearGradient id="accent" x1="0" y1="0" x2="1" y2="0"><stop stop-color="#1ed760"/><stop offset="1" stop-color="#a78bfa"/></linearGradient></defs>
  <rect width="1080" height="1920" fill="url(#bg)"/><circle cx="950" cy="170" r="220" fill="#1ed760" opacity=".08"/><circle cx="80" cy="1470" r="280" fill="#8b5cf6" opacity=".1"/>
  <text x="88" y="130" fill="#a5f3c1" font-family="Arial,sans-serif" font-size="31" font-weight="800" letter-spacing="5">YFITOPS WRAPPED ${snapshot.year}</text>
  <text x="88" y="225" fill="#ffffff" font-family="Arial,sans-serif" font-size="54" font-weight="800">${escapeXml(shorten(snapshot.username, 26))} · TU AÑO EN MÚSICA</text>
  <rect x="88" y="285" width="904" height="320" rx="28" fill="#101c19" stroke="#1ed760" stroke-opacity=".42" stroke-width="2"/>
  <text x="130" y="365" fill="#91a49a" font-family="Arial,sans-serif" font-size="26" font-weight="700" letter-spacing="3">MINUTOS ESCUCHADOS</text>
  <text x="130" y="495" fill="#22d873" font-family="Arial,sans-serif" font-size="112" font-weight="800">${number(snapshot.totalMinutes)}</text>
  <text x="130" y="558" fill="#d0d8d2" font-family="Arial,sans-serif" font-size="29">Eso son ${number(snapshot.daysRounded)} días redondeando.</text>
  <rect x="88" y="650" width="904" height="270" rx="28" fill="#171329" stroke="#8b5cf6" stroke-opacity=".55" stroke-width="2"/>
  <text x="130" y="725" fill="#b9a5ff" font-family="Arial,sans-serif" font-size="26" font-weight="700" letter-spacing="3">LA CANCIÓN QUE MÁS TE ACOMPAÑÓ</text>
  <text x="130" y="805" fill="#ffffff" font-family="Arial,sans-serif" font-size="46" font-weight="800">${escapeXml(shorten(topSong?.title || 'Tu año está empezando', 27))}</text>
  <text x="130" y="858" fill="#c6bfdc" font-family="Arial,sans-serif" font-size="27">${escapeXml(shorten(topSong?.artist || 'Sigue escuchando música', 42))}</text>
  <text x="130" y="900" fill="#b9a5ff" font-family="Arial,sans-serif" font-size="24">${number(topSong?.playCount)} reproducciones</text>
  <text x="88" y="980" fill="#ffffff" font-family="Arial,sans-serif" font-size="35" font-weight="800">TUS GÉNEROS</text>
  ${genreLines}
  <text x="88" y="1260" fill="#ffffff" font-family="Arial,sans-serif" font-size="35" font-weight="800">CANCIONES MÁS ESCUCHADAS</text>
  ${songLines}
  <rect x="88" y="1745" width="904" height="8" rx="4" fill="url(#accent)"/>
  <text x="88" y="1815" fill="#aeb6b1" font-family="Arial,sans-serif" font-size="25">Una banda sonora hecha a tu medida.</text>
  <text x="88" y="1860" fill="#6d7b72" font-family="Arial,sans-serif" font-size="21">yfitops.duckdns.org</text>
</svg>`;
}

export async function finalizeCompletedWrappedYears() {
  const connection = await getConnection();
  const [rows] = await connection.execute(
    `SELECT user_id, year FROM user_yearly_listening_stats
     WHERE year < YEAR(UTC_DATE()) ORDER BY year ASC, user_id ASC`
  );
  for (const row of rows) {
    await publishWrappedForUser(row.user_id, Number(row.year), { finalize: true });
  }
  return rows.length;
}

export async function cleanupExpiredWrappedYears() {
  const pool = await getConnection();
  const [yearRows] = await pool.execute(
    `SELECT year FROM user_yearly_listening_stats
     UNION SELECT year FROM user_yearly_song_plays
     UNION SELECT year FROM wrapped_recaps
     UNION SELECT year FROM wrapped_precompilations
     ORDER BY year ASC`
  );
  const expiredYears = [];
  for (const row of yearRows) {
    const year = Number(row.year);
    if (!Number.isInteger(year) || year < 2000 || year > new Date().getUTCFullYear()) continue;
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [scheduleRows] = await connection.execute(
        `SELECT DATE_FORMAT(release_at_utc, '%Y-%m-%dT%H:%i:%s.000Z') AS releaseAt,
                availability_days AS availabilityDays
         FROM wrapped_release_schedule WHERE year = ? FOR UPDATE`,
        [year]
      );
      const expiresAt = getWrappedExpiry(
        year,
        scheduleRows[0]?.releaseAt || null,
        Number(scheduleRows[0]?.availabilityDays) || 365,
      );
      if (expiresAt > Date.now()) {
        await connection.rollback();
        continue;
      }
      const [precompilations] = await connection.execute(
        'SELECT video_filename FROM wrapped_precompilations WHERE year = ?',
        [year]
      );
      await connection.execute('DELETE FROM wrapped_recaps WHERE year = ?', [year]);
      await connection.execute('DELETE FROM user_yearly_song_plays WHERE year = ?', [year]);
      await connection.execute('DELETE FROM user_yearly_listening_stats WHERE year = ?', [year]);
      await connection.commit();
      expiredYears.push({
        year,
        videoFilenames: precompilations.map(entry => entry.video_filename),
      });
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }
  return expiredYears;
}

export async function deleteExpiredWrappedPrecompilations(year) {
  const pool = await getConnection();
  const [result] = await pool.execute(
    'DELETE FROM wrapped_precompilations WHERE year = ? AND expires_at <= UTC_TIMESTAMP()',
    [year]
  );
  return result.affectedRows;
}
