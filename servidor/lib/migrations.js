import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const STARTUP_MIGRATIONS = [
  '2026-11-21-server-schema.sql',
  '2026-11-22-spotify-integration.sql',
  '2026-11-23-profile-privacy.sql',
  '2026-11-24-spotify-profile-optional.sql',
  '2026-11-25-playlist-sharing-links.sql',
  '2026-11-25-song-genres.sql',
  '2026-11-28-user-listening-genres.sql',
  '2026-11-30-device-sessions-qr.sql',
  '2026-11-30-user-suspension-maintenance.sql',
  '2026-11-30-creators.sql',
  '2026-11-30-song-share-links.sql',
  '2026-12-01-song-share-owners.sql',
  '2026-12-01-user-wrapped.sql',
  '2026-12-02-wrapped-availability.sql',
  '2026-12-03-wrapped-precompilations.sql',
  '2026-12-04-wrapped-release-cancellation.sql',
].map(id => ({
  id,
  path: fileURLToPath(new URL(`../migrations/${id}`, import.meta.url)),
}));

function splitSqlStatements(sql) {
  return sql.split(';').map(statement => statement.trim()).filter(Boolean);
}

function isAlreadyAppliedColumn(error, statement) {
  const executableSql = statement.replace(/^(?:\s*--.*(?:\r?\n|$)\s*)+/, '');
  return error.code === 'ER_DUP_FIELDNAME'
    && /^ALTER\s+TABLE\s+(users|playlists|user_profiles|songs|user_song_plays|wrapped_release_schedule)\s+ADD\s+COLUMN\s+(must_change_password|auth_version|suspended_at|cover_url|bio|is_public|share_stats|genre|song_genre|availability_days|is_cancelled)\b/i.test(executableSql);
}

export async function runMigrations(connection) {
  await connection.execute(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      migration_id VARCHAR(255) PRIMARY KEY,
      applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);

  for (const migration of STARTUP_MIGRATIONS) {
    const [applied] = await connection.execute(
      'SELECT migration_id FROM schema_migrations WHERE migration_id = ?',
      [migration.id]
    );
    if (applied.length > 0) continue;

    const sql = await readFile(migration.path, 'utf8');
    for (const statement of splitSqlStatements(sql)) {
      try {
        await connection.query(statement);
      } catch (error) {
        if (isAlreadyAppliedColumn(error, statement)) continue;
        const migrationError = new Error(
          `[MYSQL] No se pudo aplicar ${migration.id}: ${error.message}`
        );
        migrationError.cause = error;
        throw migrationError;
      }
    }

    await connection.execute(
      'INSERT IGNORE INTO schema_migrations (migration_id) VALUES (?)',
      [migration.id]
    );
    console.log(`[MYSQL] Migración aplicada: ${migration.id}`);
  }
}
