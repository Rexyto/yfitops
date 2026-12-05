import { getConnection } from './mysql.js';

const wrappedYearStatsCache = new Map();
const wrappedYearStatsCacheMs = 30_000;

// ── Utilidades de fecha ─────────────────────────────────────
function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

function isWeekend(date = new Date()) {
  const day = date.getDay(); // 0 = domingo, 6 = sábado
  return day === 0 || day === 6;
}

function isNight(date = new Date()) {
  const h = date.getHours();
  return h >= 0 && h < 6;
}

async function acceptsWrappedYearStats(connection, year) {
  const now = Date.now();
  const cached = wrappedYearStatsCache.get(year);
  if (cached && now - cached.checkedAt < wrappedYearStatsCacheMs) return now < cached.expiresAt;
  const [rows] = await connection.execute(
    `SELECT DATE_FORMAT(release_at_utc, '%Y-%m-%dT%H:%i:%s.000Z') AS releaseAt,
            availability_days AS availabilityDays
     FROM wrapped_release_schedule WHERE year = ? LIMIT 1`,
    [year]
  );
  const releaseAt = rows[0]?.releaseAt || null;
  const releaseTime = releaseAt ? Date.parse(releaseAt) : null;
  const yearEnd = Date.UTC(year + 1, 0, 1);
  const availabilityDays = Number(rows[0]?.availabilityDays) || 365;
  const expiresAt = Math.min(
    releaseTime === null ? yearEnd : releaseTime + availabilityDays * 86400000,
    yearEnd,
  );
  wrappedYearStatsCache.set(year, { checkedAt: now, expiresAt });
  return now < expiresAt;
}

// REGISTRO DE ESCUCHA

// Suma segundos escuchados al total del usuario, al día de hoy,
// y a los contadores de noche/fin de semana según la hora del
// servidor en el momento de la llamada.
export async function addListeningSeconds(userId, seconds) {
  if (!userId || !seconds || seconds <= 0) return;
  const connection = await getConnection();
  const now = new Date();
  const year = now.getUTCFullYear();
  const nightSecs = isNight(now) ? seconds : 0;
  const weekendSecs = isWeekend(now) ? seconds : 0;

  try {
    await connection.execute(
      `INSERT INTO user_listening_stats (user_id, total_listening_seconds, total_songs_played, night_seconds, weekend_seconds)
       VALUES (?, ?, 0, ?, ?)
       ON DUPLICATE KEY UPDATE
         total_listening_seconds = total_listening_seconds + VALUES(total_listening_seconds),
         night_seconds = night_seconds + VALUES(night_seconds),
         weekend_seconds = weekend_seconds + VALUES(weekend_seconds)`,
      [userId, seconds, nightSecs, weekendSecs]
    );

    await connection.execute(
      `INSERT INTO user_daily_listening (user_id, day, seconds)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE seconds = seconds + VALUES(seconds)`,
      [userId, todayStr(), seconds]
    );

    if (await acceptsWrappedYearStats(connection, year)) {
      await connection.execute(
        `INSERT INTO user_yearly_listening_stats
          (user_id, year, total_listening_seconds)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE
           total_listening_seconds = total_listening_seconds + VALUES(total_listening_seconds)`,
        [userId, year, seconds]
      );
    }
  } catch (error) {
    console.error('[USERSTATS] Error registrando segundos de escucha:', error.message);
  }
}

// Marca el inicio de reproducción de una canción
export async function recordSongPlay(userId, song) {
  if (!userId || !song?.id) return;
  const connection = await getConnection();
  const year = new Date().getUTCFullYear();
  try {
    await connection.execute(
      `INSERT INTO user_listening_stats (user_id, total_listening_seconds, total_songs_played)
       VALUES (?, 0, 1)
       ON DUPLICATE KEY UPDATE total_songs_played = total_songs_played + 1`,
      [userId]
    );

    await connection.execute(
      `INSERT INTO user_song_plays (user_id, song_id, song_title, song_artist, song_genre, play_count, last_played_at)
       VALUES (?, ?, ?, ?, ?, 1, NOW())
       ON DUPLICATE KEY UPDATE
         play_count = play_count + 1,
         song_title = VALUES(song_title),
         song_artist = VALUES(song_artist),
         song_genre = VALUES(song_genre),
         last_played_at = NOW()`,
      [userId, song.id, song.title || 'Desconocido', song.artist || 'Desconocido', song.genre || '']
    );

    if (await acceptsWrappedYearStats(connection, year)) {
      await connection.execute(
        `INSERT INTO user_yearly_listening_stats
          (user_id, year, total_songs_played)
         VALUES (?, ?, 1)
         ON DUPLICATE KEY UPDATE total_songs_played = total_songs_played + 1`,
        [userId, year]
      );
      await connection.execute(
        `INSERT INTO user_yearly_song_plays
          (user_id, year, song_id, song_title, song_artist, song_genre, play_count, last_played_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, NOW())
         ON DUPLICATE KEY UPDATE
           play_count = play_count + 1,
           song_title = VALUES(song_title),
           song_artist = VALUES(song_artist),
           song_genre = VALUES(song_genre),
           last_played_at = NOW()`,
        [userId, year, song.id, song.title || 'Desconocido', song.artist || 'Desconocido', song.genre || '']
      );
    }

    await connection.execute(
      `INSERT INTO user_play_history (user_id, song_id, song_title, song_artist)
       VALUES (?, ?, ?, ?)`,
      [userId, song.id, song.title || 'Desconocido', song.artist || 'Desconocido']
    );
    await connection.execute(
      `DELETE FROM user_play_history
       WHERE user_id = ?
         AND id NOT IN (
           SELECT id FROM (
             SELECT id FROM user_play_history
             WHERE user_id = ?
             ORDER BY played_at DESC, id DESC
             LIMIT 10
           ) AS recent_plays
         )`,
      [userId, userId]
    );
  } catch (error) {
    console.error('[USERSTATS] Error registrando reproducción de canción:', error.message);
  }
}

export async function getRecentSongPlays(userId) {
  const connection = await getConnection();
  try {
    const [rows] = await connection.execute(
      `SELECT song_id, song_title, song_artist, played_at
       FROM user_play_history
       WHERE user_id = ?
       ORDER BY played_at DESC, id DESC
       LIMIT 10`,
      [userId]
    );
    return rows.map(row => ({
      id: row.song_id,
      title: row.song_title,
      artist: row.song_artist,
      playedAt: row.played_at,
    }));
  } catch (error) {
    console.error('[USERSTATS] Error leyendo historial reciente:', error.message);
    throw error;
  }
}

// Marca el inicio de reproducción de una playlist/colección.
export async function recordPlaylistPlay(userId, playlist) {
  if (!userId || !playlist?.id) return;
  const connection = await getConnection();
  const type = playlist.type === 'folder' ? 'folder' : 'manual';
  try {
    await connection.execute(
      `INSERT INTO user_playlist_plays (user_id, playlist_id, playlist_type, playlist_name, play_count, last_played_at)
       VALUES (?, ?, ?, ?, 1, NOW())
       ON DUPLICATE KEY UPDATE
         play_count = play_count + 1,
         playlist_name = VALUES(playlist_name),
         last_played_at = NOW()`,
      [userId, playlist.id, type, playlist.name || 'Playlist']
    );
  } catch (error) {
    console.error('[USERSTATS] Error registrando reproducción de playlist:', error.message);
  }
}

// LECTURA DE ESTADÍSTICAS

export async function getUserListeningStats(userId) {
  const connection = await getConnection();
  try {
    const [rows] = await connection.execute(
      'SELECT * FROM user_listening_stats WHERE user_id = ?',
      [userId]
    );
    const row = rows[0];
    return {
      totalListeningSeconds: row?.total_listening_seconds || 0,
      totalSongsPlayed: row?.total_songs_played || 0,
      nightSeconds: row?.night_seconds || 0,
      weekendSeconds: row?.weekend_seconds || 0,
    };
  } catch (error) {
    console.error('[USERSTATS] Error leyendo estadísticas de usuario:', error.message);
    return { totalListeningSeconds: 0, totalSongsPlayed: 0, nightSeconds: 0, weekendSeconds: 0 };
  }
}

export async function getUserDailyListening(userId, days = 30) {
  const connection = await getConnection();
  try {
    const [rows] = await connection.execute(
      `SELECT day, seconds FROM user_daily_listening
       WHERE user_id = ? AND day >= DATE_SUB(CURDATE(), INTERVAL ? DAY)
       ORDER BY day ASC`,
      [userId, days]
    );
    return rows.map(r => ({
      date: r.day instanceof Date ? r.day.toISOString().slice(0, 10) : String(r.day).slice(0, 10),
      seconds: r.seconds,
    }));
  } catch (error) {
    console.error('[USERSTATS] Error leyendo escucha diaria:', error.message);
    return [];
  }
}

export async function getMostPlayedSong(userId) {
  const connection = await getConnection();
  try {
    const [rows] = await connection.execute(
      `SELECT song_id, song_title, song_artist, play_count, last_played_at
       FROM user_song_plays WHERE user_id = ?
       ORDER BY play_count DESC, last_played_at DESC LIMIT 1`,
      [userId]
    );
    if (!rows[0]) return null;
    return {
      id: rows[0].song_id,
      title: rows[0].song_title,
      artist: rows[0].song_artist,
      playCount: rows[0].play_count,
    };
  } catch (error) {
    console.error('[USERSTATS] Error leyendo canción más escuchada:', error.message);
    return null;
  }
}

export async function getMostPlayedPlaylist(userId) {
  const connection = await getConnection();
  try {
    const [rows] = await connection.execute(
      `SELECT playlist_id, MAX(playlist_name) AS playlist_name,
              SUM(play_count) AS play_count
       FROM (
         SELECT history.playlist_id, playlist.name AS playlist_name,
                history.play_count, history.last_played_at
         FROM user_playlist_plays AS history
         JOIN playlists AS playlist ON playlist.id = history.playlist_id
         WHERE history.user_id = ? AND history.playlist_type = 'manual'

         UNION ALL

         SELECT imported.playlist_id, playlist.name AS playlist_name,
                history.play_count, history.last_played_at
         FROM user_playlist_plays AS history
         JOIN folder_playlist_imports AS imported
           ON imported.folder_playlist_id = history.playlist_id
          AND imported.user_id = history.user_id
         JOIN playlists AS playlist ON playlist.id = imported.playlist_id
         WHERE history.user_id = ? AND history.playlist_type = 'folder'
       ) AS virtual_playlist_plays
       GROUP BY playlist_id
       ORDER BY SUM(play_count) DESC, MAX(last_played_at) DESC
       LIMIT 1`,
      [userId, userId]
    );
    if (!rows[0]) return null;
    return {
      id: rows[0].playlist_id,
      name: rows[0].playlist_name,
      playCount: rows[0].play_count,
      type: 'manual',
    };
  } catch (error) {
    console.error('[USERSTATS] Error leyendo playlist más escuchada:', error.message);
    return null;
  }
}

export async function getMostPlayedArtist(userId) {
  const connection = await getConnection();
  try {
    const [rows] = await connection.execute(
      `SELECT MAX(TRIM(song_artist)) AS name, SUM(play_count) AS play_count
       FROM user_song_plays
       WHERE user_id = ?
         AND TRIM(song_artist) <> ''
         AND LOWER(TRIM(song_artist)) <> 'desconocido'
       GROUP BY LOWER(TRIM(song_artist))
       ORDER BY SUM(play_count) DESC, MAX(last_played_at) DESC
       LIMIT 1`,
      [userId]
    );
    if (!rows[0]) return null;
    return { name: rows[0].name, playCount: Number(rows[0].play_count) || 0 };
  } catch (error) {
    console.error('[USERSTATS] Error leyendo artista más escuchado:', error.message);
    return null;
  }
}

export async function getMostPlayedGenre(userId) {
  const connection = await getConnection();
  try {
    const [rows] = await connection.execute(
      `SELECT song_genre, play_count, last_played_at
       FROM user_song_plays
       WHERE user_id = ? AND TRIM(song_genre) <> ''`,
      [userId]
    );
    const totals = new Map();
    for (const row of rows) {
      const plays = Number(row.play_count) || 0;
      const names = new Set(
        String(row.song_genre || '')
          .split(/[,;|]/)
          .map(name => name.trim())
          .filter(Boolean)
      );
      for (const name of names) {
        const key = name.toLocaleLowerCase();
        const current = totals.get(key) || { name, playCount: 0, lastPlayedAt: '' };
        current.playCount += plays;
        current.lastPlayedAt = String(row.last_played_at) > current.lastPlayedAt
          ? String(row.last_played_at)
          : current.lastPlayedAt;
        totals.set(key, current);
      }
    }
    const mostPlayed = [...totals.values()].sort((a, b) =>
      b.playCount - a.playCount
      || b.lastPlayedAt.localeCompare(a.lastPlayedAt)
      || a.name.localeCompare(b.name)
    )[0];
    if (!mostPlayed) return null;
    return { name: mostPlayed.name, playCount: mostPlayed.playCount };
  } catch (error) {
    console.error('[USERSTATS] Error leyendo género más escuchado:', error.message);
    return null;
  }
}

// Racha de días consecutivos escuchando música 
export async function getCurrentStreak(userId) {
  const connection = await getConnection();
  try {
    const [rows] = await connection.execute(
      `SELECT day FROM user_daily_listening
       WHERE user_id = ? AND seconds > 0
       ORDER BY day DESC LIMIT 400`,
      [userId]
    );
    if (!rows.length) return 0;

    const days = rows.map(r => (r.day instanceof Date ? r.day.toISOString().slice(0, 10) : String(r.day).slice(0, 10)));
    const daySet = new Set(days);

    let cursor = new Date();
    cursor.setHours(0, 0, 0, 0);
    // Si hoy no hay escucha todavía, la racha se cuenta desde ayer
    if (!daySet.has(cursor.toISOString().slice(0, 10))) {
      cursor.setDate(cursor.getDate() - 1);
    }

    let streak = 0;
    while (daySet.has(cursor.toISOString().slice(0, 10))) {
      streak++;
      cursor.setDate(cursor.getDate() - 1);
    }
    return streak;
  } catch (error) {
    console.error('[USERSTATS] Error calculando racha:', error.message);
    return 0;
  }
}

export async function getMaxDailySeconds(userId) {
  const connection = await getConnection();
  try {
    const [rows] = await connection.execute(
      'SELECT MAX(seconds) as m FROM user_daily_listening WHERE user_id = ?',
      [userId]
    );
    return rows[0]?.m || 0;
  } catch (error) {
    console.error('[USERSTATS] Error leyendo máximo diario:', error.message);
    return 0;
  }
}

export async function getUniqueSongsPlayedCount(userId) {
  const connection = await getConnection();
  try {
    const [rows] = await connection.execute(
      'SELECT COUNT(*) as c FROM user_song_plays WHERE user_id = ?',
      [userId]
    );
    return rows[0]?.c || 0;
  } catch (error) {
    return 0;
  }
}

export async function getUniquePlaylistsPlayedCount(userId) {
  const connection = await getConnection();
  try {
    const [rows] = await connection.execute(
      'SELECT COUNT(*) as c FROM user_playlist_plays WHERE user_id = ?',
      [userId]
    );
    return rows[0]?.c || 0;
  } catch (error) {
    return 0;
  }
}

export async function getMaxSongPlayCount(userId) {
  const connection = await getConnection();
  try {
    const [rows] = await connection.execute(
      'SELECT MAX(play_count) as m FROM user_song_plays WHERE user_id = ?',
      [userId]
    );
    return rows[0]?.m || 0;
  } catch (error) {
    return 0;
  }
}

export async function getMaxPlaylistPlayCount(userId) {
  const connection = await getConnection();
  try {
    const [rows] = await connection.execute(
      'SELECT MAX(play_count) as m FROM user_playlist_plays WHERE user_id = ?',
      [userId]
    );
    return rows[0]?.m || 0;
  } catch (error) {
    return 0;
  }
}
